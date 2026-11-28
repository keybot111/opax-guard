// Off-chain mirror of the vault's on-chain checks. The vault is the final
// authority (it reverts if a check fails); this module exists so the agent
// never wastes gas on a trade the vault would reject.
import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import { TESTNET_RPC, VAULT, WHSK, OUSDT, POOL_FEE } from "./config.js";

const vaultAbi = parseAbi([
  "function maxTradeSize(address token) view returns (uint256)",
  "function dailyCap(address token) view returns (uint256)",
  "function spentToday(address token) view returns (uint256)",
  "function paused() view returns (bool)",
  "function highWaterMark() view returns (uint256)",
  "function maxDrawdownBps() view returns (uint256)",
  "function maxSlippageBps() view returns (uint256)",
  "function agent() view returns (address)",
  // Declared view here: vaultValue() never writes state (it only quotes),
  // and it answers correctly under eth_call — verified live on the fork.
  "function vaultValue() view returns (uint256)",
]);

const erc20Abi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

const client = createPublicClient({ transport: http(TESTNET_RPC) });

export interface VaultState {
  paused: boolean;
  highWaterMark: number; // oUSDT units (6 dec)
  maxDrawdownBps: number;
  whskBalance: number;
  ousdtBalance: number;
  value: number; // oUSDT units
  maxTradeWhsk: number;
  dailyCapWhsk: number;
  spentWhskToday: number;
  maxTradeOusdt: number;
  dailyCapOusdt: number;
  spentOusdtToday: number;
}

export async function readVaultState(): Promise<VaultState | null> {
  if (!VAULT || !OUSDT) return null;
  const [
    paused, hwm, ddBps, whskBal, ousdtBal, value,
    maxTradeWhsk, dailyCapWhsk, spentWhsk, maxTradeOusdt, dailyCapOusdt, spentOusdt,
  ] = await Promise.all([
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "paused" }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "highWaterMark" }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "maxDrawdownBps" }),
    client.readContract({ address: WHSK, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] }),
    client.readContract({ address: OUSDT, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "vaultValue" }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "maxTradeSize", args: [WHSK] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "dailyCap", args: [WHSK] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "spentToday", args: [WHSK] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "maxTradeSize", args: [OUSDT] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "dailyCap", args: [OUSDT] }),
    client.readContract({ address: VAULT, abi: vaultAbi, functionName: "spentToday", args: [OUSDT] }),
  ]);
  return {
    paused,
    highWaterMark: Number(formatUnits(hwm, 6)),
    maxDrawdownBps: Number(ddBps),
    whskBalance: Number(formatUnits(whskBal, 18)),
    ousdtBalance: Number(formatUnits(ousdtBal, 6)),
    value: Number(formatUnits(value, 6)),
    maxTradeWhsk: Number(formatUnits(maxTradeWhsk, 18)),
    dailyCapWhsk: Number(formatUnits(dailyCapWhsk, 18)),
    spentWhskToday: Number(formatUnits(spentWhsk, 18)),
    maxTradeOusdt: Number(formatUnits(maxTradeOusdt, 6)),
    dailyCapOusdt: Number(formatUnits(dailyCapOusdt, 6)),
    spentOusdtToday: Number(formatUnits(spentOusdt, 6)),
  };
}

export interface RiskCheck {
  ok: boolean;
  reasons: string[];
}

/** Mirror of the vault's checks for a proposed trade. */
export function checkTrade(
  state: VaultState,
  tokenIn: "WHSK" | "oUSDT",
  amountIn: number,
): RiskCheck {
  const reasons: string[] = [];
  if (state.paused) reasons.push("vault is paused");
  const maxTrade = tokenIn === "WHSK" ? state.maxTradeWhsk : state.maxTradeOusdt;
  const dailyCap = tokenIn === "WHSK" ? state.dailyCapWhsk : state.dailyCapOusdt;
  const spent = tokenIn === "WHSK" ? state.spentWhskToday : state.spentOusdtToday;
  if (amountIn > maxTrade) reasons.push(`amount ${amountIn} exceeds per-trade cap ${maxTrade}`);
  if (spent + amountIn > dailyCap) {
    reasons.push(`daily total ${spent + amountIn} would exceed daily cap ${dailyCap}`);
  }
  if (state.highWaterMark > 0) {
    const floor = (state.highWaterMark * (10_000 - state.maxDrawdownBps)) / 10_000;
    if (state.value < floor) {
      reasons.push(`vault value ${state.value.toFixed(2)} is below the drawdown floor ${floor.toFixed(2)}`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/** Quote a swap via QuoterV2 (struct ABI) — used for minOut. */
export async function quoteSwap(
  tokenIn: `0x${string}`,
  tokenOut: `0x${string}`,
  amountIn: bigint,
): Promise<bigint | null> {
  const { QUOTER } = await import("./config.js");
  const quoterAbi = parseAbi([
    "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
  ]);
  try {
    const res = (await client.readContract({
      address: QUOTER,
      abi: quoterAbi,
      functionName: "quoteExactInputSingle",
      args: [{ tokenIn, tokenOut, amountIn, fee: POOL_FEE, sqrtPriceLimitX96: 0 }],
    })) as unknown as [bigint, bigint, number, bigint];
    return res[0];
  } catch {
    return null;
  }
}
