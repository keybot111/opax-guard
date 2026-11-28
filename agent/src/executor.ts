// Executor: sends trade() to the vault from the agent key (minimal balance,
// no funds of its own — the vault holds everything).
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEther,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AGENT_KEY,
  TESTNET_RPC,
  VAULT,
  WHSK,
  OUSDT,
  POOL_FEE,
} from "./config.js";
import { quoteSwap } from "./risk.js";

const vaultAbi = parseAbi([
  "function trade(address tokenIn, uint256 amountIn, uint256 minAmountOut) returns (uint256 amountOut)",
  "function setCaps(address token, uint256 maxTradeSize, uint256 dailyCap)",
  "function setRiskParams(uint256 maxDrawdownBps, uint256 maxSlippageBps, uint24 poolFee)",
  "function pause()",
  "function unpause()",
]);

const hskTestnet = {
  id: 133,
  name: "HSK Chain Testnet",
  nativeCurrency: { name: "tHSK", symbol: "tHSK", decimals: 18 },
  rpcUrls: { default: { http: [TESTNET_RPC] } },
} as const;

export interface TradeResult {
  hash: `0x${string}`;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
}

function agentClient() {
  if (!AGENT_KEY) throw new Error("AGENT_KEY is not set");
  const account = privateKeyToAccount(AGENT_KEY);
  const publicClient = createPublicClient({ chain: hskTestnet, transport: http(TESTNET_RPC) });
  const wallet = createWalletClient({ account, chain: hskTestnet, transport: http(TESTNET_RPC) });
  return { account, publicClient, wallet };
}

function ownerClient(ownerKey: `0x${string}`) {
  const account = privateKeyToAccount(ownerKey);
  const wallet = createWalletClient({ account, chain: hskTestnet, transport: http(TESTNET_RPC) });
  const publicClient = createPublicClient({ chain: hskTestnet, transport: http(TESTNET_RPC) });
  return { account, publicClient, wallet };
}

/** Execute one vault trade. Returns the receipt hash + amounts. */
export async function executeTrade(
  action: "BUY" | "SELL",
  amountWhsk: string,
): Promise<TradeResult> {
  if (!VAULT || !OUSDT) throw new Error("VAULT / OUSDT address is not configured");
  const { account, publicClient, wallet } = agentClient();
  const tokenIn = action === "SELL" ? WHSK : OUSDT;
  const tokenOut = action === "SELL" ? OUSDT : WHSK;
  const amountIn = action === "SELL" ? parseEther(amountWhsk) : parseUnits(amountWhsk, 6);
  // For BUY, amountWhsk is the oUSDT amount to spend instead.
  const quoted = await quoteSwap(tokenIn, tokenOut, amountIn);
  if (quoted === null || quoted === 0n) throw new Error("quoter returned no price");
  const minOut = (quoted * 99n) / 100n; // 1% slippage, matches the vault bound
  const hash = await wallet.writeContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "trade",
    args: [tokenIn, amountIn, minOut],
    account,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`trade tx reverted: ${hash}`);
  return {
    hash,
    tokenIn: action === "SELL" ? "WHSK" : "oUSDT",
    tokenOut: action === "SELL" ? "oUSDT" : "WHSK",
    amountIn: amountIn.toString(),
    amountOut: quoted.toString(),
  };
}

/** Owner-only: change a cap on-chain (used by the dashboard/chat). */
export async function ownerSetCaps(
  ownerKey: `0x${string}`,
  token: `0x${string}`,
  maxTrade: bigint,
  dailyCap: bigint,
): Promise<`0x${string}`> {
  if (!VAULT) throw new Error("VAULT address is not configured");
  const { account, publicClient, wallet } = ownerClient(ownerKey);
  const hash = await wallet.writeContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "setCaps",
    args: [token, maxTrade, dailyCap],
    account,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function ownerPause(ownerKey: `0x${string}`, pause: boolean): Promise<`0x${string}`> {
  if (!VAULT) throw new Error("VAULT address is not configured");
  const { account, publicClient, wallet } = ownerClient(ownerKey);
  const hash = await wallet.writeContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: pause ? "pause" : "unpause",
    args: [],
    account,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export { POOL_FEE };
