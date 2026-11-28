// Market data: spot price from the pool (slot0) + history from the subgraph.
// Prices are oUSDT per WHSK (decimal-adjusted), i.e. "how many oUSDT is 1 WHSK worth".
import { createPublicClient, http, parseAbi } from "viem";
import { TESTNET_RPC, TESTNET_SUBGRAPH, POOL } from "./config.js";

const poolAbi = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function liquidity() view returns (uint128)",
  "function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)",
]);

const client = createPublicClient({ transport: http(TESTNET_RPC) });

export interface PoolMeta {
  token0: `0x${string}`;
  token1: `0x${string}`;
  liquidity: bigint;
}

export async function getPoolMeta(pool: `0x${string}`): Promise<PoolMeta> {
  const [token0, token1, liquidity] = await Promise.all([
    client.readContract({ address: pool, abi: poolAbi, functionName: "token0" }),
    client.readContract({ address: pool, abi: poolAbi, functionName: "token1" }),
    client.readContract({ address: pool, abi: poolAbi, functionName: "liquidity" }),
  ]);
  return { token0, token1, liquidity };
}

/** Spot price (oUSDT per WHSK) from slot0 sqrtPrice. */
export async function getSpotPrice(
  pool: `0x${string}`,
  whsk: `0x${string}`,
  ousdt: `0x${string}`,
): Promise<{ price: number; tick: number; liquidity: bigint }> {
  const [slot0, token0, token1, liquidity] = await Promise.all([
    client.readContract({ address: pool, abi: poolAbi, functionName: "slot0" }),
    client.readContract({ address: pool, abi: poolAbi, functionName: "token0" }),
    client.readContract({ address: pool, abi: poolAbi, functionName: "token1" }),
    client.readContract({ address: pool, abi: poolAbi, functionName: "liquidity" }),
  ]);
  const sqrt = Number(slot0[0]) / 2 ** 96;
  const raw = sqrt * sqrt; // token1 per token0, raw units
  // WHSK 18 dec, oUSDT 6 dec. raw = P * 1e-12 where P = oUSDT per WHSK,
  // so P = raw * 1e12 (verified against live slot0: 0.0792 oUSDT/WHSK).
  const price =
    token0.toLowerCase() === whsk.toLowerCase()
      ? raw * 10 ** 12 // token0=WHSK: raw = oUSDT/WHSK in raw units
      : 10 ** 12 / raw; // token0=oUSDT: raw = WHSK/oUSDT in raw units
  void token1;
  void ousdt;
  return { price, tick: slot0[1], liquidity };
}

/** 5-minute TWAP from on-chain observations (needs cardinality >= 2). */
export async function getOnChainTwap(
  pool: `0x${string}`,
  whsk: `0x${string}`,
  seconds = 300,
): Promise<number | null> {
  try {
    const [tickCumulatives] = await client.readContract({
      address: pool,
      abi: poolAbi,
      functionName: "observe",
      args: [[seconds, 0]],
    });
    const tickAvg = Number(tickCumulatives[1] - tickCumulatives[0]) / seconds;
    // tick -> price: price = 1.0001^tick (token1 per token0, raw).
    const raw = Math.pow(1.0001, tickAvg);
    const token0 = await client.readContract({ address: pool, abi: poolAbi, functionName: "token0" });
    return token0.toLowerCase() === whsk.toLowerCase()
      ? raw * 10 ** 12
      : 10 ** 12 / raw;
  } catch {
    return null; // pool too young / cardinality too low
  }
}

export interface HourCandle {
  timestamp: number;
  close: number; // oUSDT per WHSK, decimal-adjusted
}

/** Hourly closes from the testnet subgraph (poolHourData). */
export async function getHourlyCloses(
  pool: `0x${string}`,
  whsk: `0x${string}`,
  hours = 48,
): Promise<HourCandle[]> {
  const query = `{
    poolHourDatas(first: 1000, orderBy: periodStartUnix, orderDirection: desc,
      where: { pool: "${pool.toLowerCase()}" }) {
      periodStartUnix token0Price token1Price
    }
  }`;
  const res = await fetch(TESTNET_SUBGRAPH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const json = (await res.json()) as {
    data?: { poolHourDatas?: { periodStartUnix: number; token0Price: string; token1Price: string }[] };
  };
  const rows = json.data?.poolHourDatas ?? [];
  const meta = await getPoolMeta(pool);
  const whskIsToken0 = meta.token0.toLowerCase() === whsk.toLowerCase();
  const candles = rows
    .map((r) => ({
      timestamp: r.periodStartUnix,
      // Verified live: in these HSKSwap subgraphs the WHSK price in oUSDT
      // is token1Price when WHSK is token0 (token0Price is the inverse).
      close: Number(whskIsToken0 ? r.token1Price : r.token0Price),
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
  return candles.slice(-hours);
}

export function defaultPool(): `0x${string}` | undefined {
  return POOL;
}
