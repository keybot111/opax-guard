// Backtest: OPAX Guard mean-reversion + EMA filter on REAL HSKSwap mainnet
// data (WHSK/USDT pool 0x4ff51...905dc, hourly closes from the mainnet
// subgraph). Testnet PnL is NOT presented as proof — this backtest is the
// honest evidence for the strategy. Run: npm run backtest
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MAINNET_SUBGRAPH } from "./config.js";
import { ema } from "./signals.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const MAINNET_POOL = "0x4ff515761864e7838b0adb8b5b2b8b7a068905dc";
const FEE_BPS = 30; // 0.30% HSKSwap fee
const SLIPPAGE_BPS = 10; // 0.10% assumed slippage
const TRADE_FRACTION = 0.25; // 25% of the side being sold per signal
const COOLDOWN_HOURS = 6;
const THRESHOLD_BPS = 80; // 0.8% deviation from TWAP-5h

interface Candle {
  t: number;
  close: number;
}

async function fetchCloses(days: number): Promise<Candle[]> {
  const need = days * 24;
  const out: Candle[] = [];
  let skip = 0;
  while (out.length < need) {
    const query = `{
      poolHourDatas(first: 1000, skip: ${skip}, orderBy: periodStartUnix, orderDirection: desc,
        where: { pool: "${MAINNET_POOL}" }) {
        periodStartUnix token1Price
      }
    }`;
    const res = await fetch(MAINNET_SUBGRAPH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const json = (await res.json()) as {
      data?: { poolHourDatas?: { periodStartUnix: number; token1Price: string }[] };
    };
    const rows = json.data?.poolHourDatas ?? [];
    if (rows.length === 0) break;
    // Verified live against slot0: token1Price = USDT per WHSK here
    // (token0Price is the inverse, ~12.6 WHSK per USDT).
    for (const r of rows) {
      const c = Number(r.token1Price);
      if (Number.isFinite(c) && c > 0) out.push({ t: r.periodStartUnix, close: c });
    }
    skip += rows.length;
  }
  return out.sort((a, b) => a.t - b.t).slice(-need);
}

interface Trade {
  t: number;
  side: "BUY" | "SELL";
  price: number;
  whsk: number;
  usdt: number;
  reason: string;
}

function runBacktest(candles: Candle[]) {
  const closes = candles.map((c) => c.close);
  const emaFast = ema(closes, 10);
  const emaSlow = ema(closes, 30);
  let cash = 500; // USDT
  let whsk = 500 / closes[0]; // WHSK, so we start 50/50
  const trades: Trade[] = [];
  const equityCurve: { t: number; equity: number; bh: number }[] = [];
  let lastTradeIdx = -COOLDOWN_HOURS - 1;
  let peak = 1000;
  let maxDd = 0;

  for (let i = 30; i < candles.length; i++) {
    const price = closes[i];
    const twap = closes.slice(i - 5, i).reduce((a, b) => a + b, 0) / 5;
    const devBps = ((price - twap) / twap) * 10_000;
    const equity = cash + whsk * price;
    if (equity > peak) peak = equity;
    maxDd = Math.max(maxDd, (peak - equity) / peak);
    equityCurve.push({ t: candles[i].t, equity, bh: 1000 * (price / closes[0]) });
    if (i - lastTradeIdx < COOLDOWN_HOURS) continue;

    const cost = (amt: number) => amt * (1 - (FEE_BPS + SLIPPAGE_BPS) / 10_000);
    if (devBps > THRESHOLD_BPS && emaFast[i] < emaSlow[i] && whsk > 0) {
      // SELL 25% of WHSK holdings.
      const sellWhsk = whsk * TRADE_FRACTION;
      const got = cost(sellWhsk * price);
      whsk -= sellWhsk;
      cash += got;
      trades.push({
        t: candles[i].t, side: "SELL", price, whsk: sellWhsk, usdt: got,
        reason: `dev +${devBps.toFixed(0)} bps vs TWAP-5h, EMA10 < EMA30`,
      });
      lastTradeIdx = i;
    } else if (devBps < -THRESHOLD_BPS && emaFast[i] > emaSlow[i] && cash > 0) {
      // BUY WHSK with 25% of cash.
      const spend = cash * TRADE_FRACTION;
      const gotWhsk = cost(spend) / price;
      cash -= spend;
      whsk += gotWhsk;
      trades.push({
        t: candles[i].t, side: "BUY", price, whsk: gotWhsk, usdt: spend,
        reason: `dev ${devBps.toFixed(0)} bps vs TWAP-5h, EMA10 > EMA30`,
      });
      lastTradeIdx = i;
    }
  }
  const finalPrice = closes[closes.length - 1];
  const finalEquity = cash + whsk * finalPrice;
  const bhEquity = 1000 * (finalPrice / closes[0]);
  const wins = trades.filter((t, idx) => {
    if (t.side !== "SELL") return false;
    const prevBuy = [...trades.slice(0, idx)].reverse().find((x) => x.side === "BUY");
    return prevBuy ? t.price > prevBuy.price : false;
  }).length;
  const sells = trades.filter((t) => t.side === "SELL").length;
  return { finalEquity, bhEquity, maxDd, trades, equityCurve, wins, sells, startPrice: closes[0], finalPrice };
}

function svgChart(curve: { t: number; equity: number; bh: number }[], file: string) {
  const W = 900, H = 320, P = 40;
  const xs = curve.map((_, i) => i);
  const all = curve.flatMap((c) => [c.equity, c.bh]);
  const min = Math.min(...all) * 0.98;
  const max = Math.max(...all) * 1.02;
  const X = (i: number) => P + (i / Math.max(1, xs.length - 1)) * (W - 2 * P);
  const Y = (v: number) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const line = (key: "equity" | "bh") =>
    curve.map((c, i) => `${i === 0 ? "M" : "L"}${X(i).toFixed(1)},${Y(c[key]).toFixed(1)}`).join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#0b1020"/>
<text x="${P}" y="22" fill="#e8ecf4" font-family="sans-serif" font-size="15" font-weight="bold">OPAX Guard backtest — equity (USDT) vs buy-and-hold, WHSK/USDT mainnet hourly</text>
<path d="${line("equity")}" fill="none" stroke="#22c55e" stroke-width="2"/>
<path d="${line("bh")}" fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="5 4"/>
<text x="${P}" y="${H - 12}" fill="#22c55e" font-family="sans-serif" font-size="12">— OPAX Guard strategy</text>
<text x="${P + 190}" y="${H - 12}" fill="#94a3b8" font-family="sans-serif" font-size="12">- - Buy &amp; hold WHSK</text>
<text x="${W - P}" y="${H - 12}" fill="#94a3b8" font-family="sans-serif" font-size="12" text-anchor="end">fees 0.3% + slippage 0.1% per trade</text>
</svg>`;
  writeFileSync(file, svg);
}

async function main() {
  const days = Number(process.argv[2] ?? 90);
  console.log(`Fetching ${days} days of WHSK/USDT hourly closes from the mainnet subgraph…`);
  const candles = await fetchCloses(days);
  console.log(`Got ${candles.length} hourly candles, ${new Date(candles[0].t * 1000).toISOString()} → ${new Date(candles[candles.length - 1].t * 1000).toISOString()}`);
  const r = runBacktest(candles);
  const ret = ((r.finalEquity - 1000) / 1000) * 100;
  const bhRet = ((r.bhEquity - 1000) / 1000) * 100;
  const buys = r.trades.filter((t) => t.side === "BUY").length;
  console.log(`Trades: ${r.trades.length} (${buys} BUY / ${r.sells} SELL), round-trip wins: ${r.wins}/${r.sells}`);
  console.log(`Final equity: $${r.finalEquity.toFixed(2)} (${ret >= 0 ? "+" : ""}${ret.toFixed(2)}%) vs buy-and-hold $${r.bhEquity.toFixed(2)} (${bhRet >= 0 ? "+" : ""}${bhRet.toFixed(2)}%)`);
  console.log(`Max drawdown: ${(r.maxDd * 100).toFixed(2)}%. WHSK price: $${r.startPrice.toFixed(4)} → $${r.finalPrice.toFixed(4)}`);
  svgChart(r.equityCurve, join(ROOT, "docs", "backtest-equity.svg"));
  writeFileSync(join(ROOT, "agent", "data", "backtest-report.json"), JSON.stringify({
    days, candles: candles.length, trades: r.trades.length, buys, sells: r.sells,
    wins: r.wins, finalEquity: r.finalEquity, buyHoldEquity: r.bhEquity,
    maxDrawdown: r.maxDd, startPrice: r.startPrice, finalPrice: r.finalPrice,
    generatedAt: new Date().toISOString(),
  }, null, 2));
  const md = `# Backtest — OPAX Guard (data mainnet nyata)\n\n- **Pool:** WHSK/USDT HSKSwap mainnet (0x4ff51…905dc), harga per jam dari subgraph mainnet.\n- **Periode:** ${days} hari, ${candles.length} candle per jam, ${new Date(candles[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(candles[candles.length - 1].t * 1000).toISOString().slice(0, 10)}.\n- **Strategi:** mean-reversion vs TWAP-5 jam (±0,8%), filter EMA-10/30, 25% dari sisi yang dijual per sinyal, cooldown 6 jam, fee 0,3% + slippage 0,1% per trade. Modal awal $1.000 (50/50 USDT/WHSK).\n- **Hasil:** ekuitas akhir **$${r.finalEquity.toFixed(2)} (${ret >= 0 ? "+" : ""}${ret.toFixed(2)}%)** vs buy-and-hold **$${r.bhEquity.toFixed(2)} (${bhRet >= 0 ? "+" : ""}${bhRet.toFixed(2)}%)**.\n- **Trade:** ${r.trades.length} (${buys} BUY / ${r.sells} SELL), round-trip menang ${r.wins}/${r.sells}. Max drawdown **${(r.maxDd * 100).toFixed(2)}%**.\n- **Harga WHSK:** $${r.startPrice.toFixed(4)} → $${r.finalPrice.toFixed(4)}.\n\n![Ekuitas](backtest-equity.svg)\n\n## Kejujuran dan batasan\n\n- Ini backtest pada data mainnet nyata, BUKAN bukti profit di testnet. Pool testnet hampir tanpa aktivitas, jadi PnL testnet tidak bisa dipakai sebagai bukti profitabilitas.\n- Backtest tidak menjamin hasil di masa depan; fee dan slippage diasumsikan, bukan diukur.\n- Strategi ini lebih berfungsi sebagai penghindar kerugian besar (mean-reversion + filter tren) daripada mesin profit — nilai utamanya adalah kontrol risiko on-chain di vault.\n`;
  writeFileSync(join(ROOT, "docs", "BACKTEST.md"), md);
  console.log("Wrote docs/BACKTEST.md, docs/backtest-equity.svg, agent/data/backtest-report.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
