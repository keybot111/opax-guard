// OPAX Guard agent loop: observe -> decide -> risk-check -> execute -> log.
// Run: npm start (loop) or npm run trade-once (single iteration).
// Without a deployed vault/pool it runs in OBSERVE mode: it still reads the
// market and logs the signal it WOULD have taken, but executes nothing.
import { mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { parseEther } from "viem";
import {
  VAULT,
  POOL,
  OUSDT,
  WHSK,
  STRATEGY,
  DATA_DIR,
  AGENT_ID,
} from "./config.js";
import { getSpotPrice, getOnChainTwap, getHourlyCloses } from "./market.js";
import { decideSignal } from "./signals.js";
import { readVaultState, checkTrade } from "./risk.js";
import { executeTrade } from "./executor.js";

mkdirSync(DATA_DIR, { recursive: true });
const TRADES_FILE = join(DATA_DIR, "trades.json");
const LOG_FILE = join(DATA_DIR, "agent-log.jsonl");
const SPOT_FILE = join(DATA_DIR, "spot-history.json");

function loadSpotHistory(): { t: number; price: number }[] {
  if (!existsSync(SPOT_FILE)) return [];
  try {
    return JSON.parse(readFileSync(SPOT_FILE, "utf8")) as { t: number; price: number }[];
  } catch {
    return [];
  }
}

function recordSpot(price: number) {
  const h = loadSpotHistory();
  h.push({ t: Date.now(), price });
  writeFileSync(SPOT_FILE, JSON.stringify(h.slice(-500)));
}

export interface TradeRecord {
  time: string;
  action: string;
  reason: string;
  spot: number;
  twap: number;
  deviationBps: number;
  txHash?: string;
  status: "EXECUTED" | "BLOCKED" | "OBSERVED" | "FAILED";
  detail?: string;
}

function loadTrades(): TradeRecord[] {
  if (!existsSync(TRADES_FILE)) return [];
  try {
    return JSON.parse(readFileSync(TRADES_FILE, "utf8")) as TradeRecord[];
  } catch {
    return [];
  }
}

function saveTrade(rec: TradeRecord) {
  const all = loadTrades();
  all.push(rec);
  writeFileSync(TRADES_FILE, JSON.stringify(all, null, 2));
  appendFileSync(LOG_FILE, JSON.stringify(rec) + "\n");
}

async function oneIteration(): Promise<void> {
  const now = new Date().toISOString();
  if (!POOL || !OUSDT) {
    console.log(`[${now}] OBSERVE mode: no POOL/VAULT deployed yet — nothing to trade.`);
    console.log(`[${now}] Deploy the contracts first (contracts/script/Deploy.s.sol + SetupPool.s.sol), then restart the agent.`);
    return;
  }
  const [spotInfo, twapOnChain, closes] = await Promise.all([
    getSpotPrice(POOL, WHSK, OUSDT),
    getOnChainTwap(POOL, WHSK, STRATEGY.twapHours * 3600),
    getHourlyCloses(POOL, WHSK, 48),
  ]);
  const closePrices = closes.map((c) => c.close);
  // TWAP source, in order: on-chain observations -> mean of the agent's own
  // recorded spot samples -> current spot (no history at all yet).
  const history = loadSpotHistory();
  const windowStart = Date.now() - STRATEGY.twapHours * 3600 * 1000;
  const recentSamples = history.filter((s) => s.t >= windowStart).map((s) => s.price);
  const localTwap = recentSamples.length >= 2
    ? recentSamples.reduce((a, b) => a + b, 0) / recentSamples.length
    : null;
  const twap = twapOnChain ?? localTwap ?? spotInfo.price;
  recordSpot(spotInfo.price);
  const signal = decideSignal({
    spot: spotInfo.price,
    twap,
    closes: closePrices,
    thresholdBps: STRATEGY.deviationThresholdBps,
  });
  console.log(`[${now}] spot ${signal.spot.toFixed(4)} oUSDT/WHSK, TWAP ${signal.twap.toFixed(4)}, dev ${signal.deviationBps.toFixed(0)} bps -> ${signal.action}: ${signal.reason}`);

  if (signal.action === "HOLD") {
    saveTrade({ time: now, action: "HOLD", reason: signal.reason, spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, status: "OBSERVED" });
    return;
  }

  // Cooldown: don't trade more often than configured.
  const trades = loadTrades();
  const lastExec = [...trades].reverse().find((t) => t.status === "EXECUTED");
  if (lastExec) {
    const gapS = (Date.now() - new Date(lastExec.time).getTime()) / 1000;
    if (gapS < STRATEGY.minSecondsBetweenTrades) {
      console.log(`[${now}] Cooldown: last trade ${Math.round(gapS)}s ago, min ${STRATEGY.minSecondsBetweenTrades}s — skipping.`);
      return;
    }
  }

  if (!VAULT) {
    saveTrade({ time: now, action: signal.action, reason: signal.reason, spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, status: "OBSERVED", detail: "no vault deployed" });
    return;
  }
  const state = await readVaultState();
  if (!state) {
    console.log(`[${now}] Cannot read vault state — skipping.`);
    return;
  }
  const amount = signal.action === "SELL"
    ? Number(STRATEGY.tradeSizeWhsk)
    : Number(STRATEGY.tradeSizeWhsk) * signal.spot; // BUY: spend oUSDT ~= tradeSize WHSK * price
  const check = checkTrade(state, signal.action === "SELL" ? "WHSK" : "oUSDT", amount);
  if (!check.ok) {
    console.log(`[${now}] BLOCKED by vault risk mirror: ${check.reasons.join("; ")}`);
    saveTrade({ time: now, action: signal.action, reason: signal.reason, spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, status: "BLOCKED", detail: check.reasons.join("; ") });
    return;
  }
  try {
    const res = await executeTrade(signal.action, signal.action === "SELL" ? STRATEGY.tradeSizeWhsk : String(amount));
    console.log(`[${now}] EXECUTED ${signal.action} ${STRATEGY.tradeSizeWhsk} WHSK, tx ${res.hash}`);
    saveTrade({ time: now, action: signal.action, reason: signal.reason, spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, status: "EXECUTED", txHash: res.hash });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`[${now}] FAILED: ${msg}`);
    saveTrade({ time: now, action: signal.action, reason: signal.reason, spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, status: "FAILED", detail: msg });
  }
}

async function main() {
  console.log(`OPAX Guard agent (${AGENT_ID}) — HSK Chain testnet only. Poll every ${STRATEGY.pollSeconds}s.`);
  const once = process.argv.includes("--once");
  await oneIteration();
  if (once) return;
  setInterval(() => {
    oneIteration().catch((e) => console.error("iteration error:", e));
  }, STRATEGY.pollSeconds * 1000);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export { parseEther };
