// OPAX Guard dashboard server: serves the static dashboard + JSON API +
// a chat panel. Chat commands (Indonesian) change vault parameters on-chain
// using the OWNER key from the environment (testnet demo wallet only).
// The vault itself enforces every cap, so a chat command can never push a
// trade past the on-chain limits.
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEther, parseUnits } from "viem";
import {
  VAULT,
  POOL,
  OUSDT,
  WHSK,
  STRATEGY,
  HTTP_PORT,
  OWNER_KEY,
  AGENT_ID,
  DATA_DIR,
} from "./config.js";
import { getSpotPrice, getOnChainTwap, getHourlyCloses } from "./market.js";
import { decideSignal } from "./signals.js";
import { readVaultState } from "./risk.js";
import { ownerSetCaps, ownerPause } from "./executor.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = join(__dirname, "..", "..", "dashboard");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res: ServerResponse, code: number, obj: unknown) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  // BigInt-safe: viem returns bigints in places; never let one crash the API.
  res.end(JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

async function statusPayload() {
  const pool = POOL;
  let market = null as null | { spot: number; twap: number; deviationBps: number; action: string; reason: string };
  if (pool && OUSDT) {
    try {
      const [spotInfo, twapOnChain, closes] = await Promise.all([
        getSpotPrice(pool, WHSK, OUSDT),
        getOnChainTwap(pool, WHSK, STRATEGY.twapHours * 3600),
        getHourlyCloses(pool, WHSK, 48),
      ]);
      const closePrices = closes.map((c) => c.close);
      const twap = twapOnChain ?? (closePrices.length
        ? closePrices.slice(-STRATEGY.twapHours).reduce((a, b) => a + b, 0) / Math.min(STRATEGY.twapHours, closePrices.length)
        : spotInfo.price);
      const signal = decideSignal({
        spot: spotInfo.price,
        twap,
        closes: closePrices,
        thresholdBps: STRATEGY.deviationThresholdBps,
      });
      market = { spot: signal.spot, twap: signal.twap, deviationBps: signal.deviationBps, action: signal.action, reason: signal.reason };
    } catch (e) {
      market = null;
    }
  }
  const vault = await readVaultState().catch(() => null);
  let trades: unknown[] = [];
  const tradesFile = join(DATA_DIR, "trades.json");
  if (existsSync(tradesFile)) {
    try {
      trades = JSON.parse(readFileSync(tradesFile, "utf8")) as unknown[];
    } catch { /* ignore */ }
  }
  return {
    agent: AGENT_ID,
    network: "HSK Chain testnet (133) — test tokens only, bukan uang asli",
    vault: VAULT ?? null,
    pool: POOL ?? null,
    market,
    vaultState: vault,
    trades: (trades as unknown[]).slice(-50).reverse(),
    strategy: STRATEGY,
  };
}

/** Parse an Indonesian chat command. Returns a reply + optional action. */
async function handleChat(text: string): Promise<{ reply: string }> {
  const t = text.toLowerCase().trim();
  const num = (re: RegExp): number | null => {
    const m = t.match(re);
    return m ? Number(m[1].replace(",", ".")) : null;
  };

  if (/^(status|posisi|pnl|keadaan)/.test(t) || t.includes("status")) {
    const s = await statusPayload();
    const m = s.market;
    const v = s.vaultState;
    return {
      reply: [
        `Agen ${AGENT_ID} — HSK testnet.`,
        m ? `Harga WHSK: ${m.spot.toFixed(4)} oUSDT, TWAP: ${m.twap.toFixed(4)}, sinyal: ${m.action} (${m.reason})` : "Harga belum terbaca (pool belum ter-deploy).",
        v ? `Vault: ${v.whskBalance.toFixed(2)} WHSK + ${v.ousdtBalance.toFixed(2)} oUSDT, nilai ${v.value.toFixed(2)} oUSDT, cap/trade ${v.maxTradeWhsk} WHSK, cap/hari ${v.dailyCapWhsk} WHSK.` : "Vault belum ter-deploy.",
        `Semua angka di atas memakai token test — bukan uang asli.`,
      ].join("\n"),
    };
  }

  if (/jeda|pause|berhenti/.test(t)) {
    if (!OWNER_KEY) return { reply: "Perintah jeda butuh OWNER_KEY di server (demo testnet). Minta operator menyetelnya." };
    const hash = await ownerPause(OWNER_KEY, true);
    return { reply: `Vault dijeda. Trade agen diblokir sampai owner melanjutkan. Tx: ${hash}` };
  }
  if (/lanjutkan|unpause|mulai lagi/.test(t)) {
    if (!OWNER_KEY) return { reply: "Perintah lanjutkan butuh OWNER_KEY di server (demo testnet)." };
    const hash = await ownerPause(OWNER_KEY, false);
    return { reply: `Vault dilanjutkan. Agen boleh trade lagi. Tx: ${hash}` };
  }

  const tradeSize = num(/(?:ukuran trade|trade size|ukuran)[^\d]*(\d+(?:[.,]\d+)?)/);
  if (tradeSize !== null && /ukuran|trade size/.test(t)) {
    if (!OWNER_KEY || !VAULT) return { reply: "Ubah ukuran trade butuh OWNER_KEY dan alamat vault di server." };
    const hash = await ownerSetCaps(OWNER_KEY, WHSK, parseEther(String(tradeSize)), parseEther("5"));
    return { reply: `Ukuran trade diubah jadi ${tradeSize} WHSK per trade (cap harian tetap 5 WHSK). Tx: ${hash}` };
  }

  const dailyCap = num(/(?:cap harian|batas harian)[^\d]*(\d+(?:[.,]\d+)?)/);
  if (dailyCap !== null && /cap harian|batas harian/.test(t)) {
    if (!OWNER_KEY || !VAULT) return { reply: "Ubah cap harian butuh OWNER_KEY dan alamat vault di server." };
    const state = await readVaultState();
    const cur = state?.maxTradeWhsk ?? 2;
    const hash = await ownerSetCaps(OWNER_KEY, WHSK, parseEther(String(cur)), parseEther(String(dailyCap)));
    return { reply: `Cap harian diubah jadi ${dailyCap} WHSK (ukuran trade tetap ${cur} WHSK). Tx: ${hash}` };
  }

  if (/beli|jual/.test(t)) {
    return { reply: "Trade manual tidak dijalankan dari chat — agen hanya mengeksekusi sinyal yang lolos cek vault. Lihat sinyal terakhir di panel Status." };
  }

  return {
    reply: [
      "Perintah yang saya pahami:",
      "• status — posisi, PnL, dan sinyal terakhir",
      "• ubah ukuran trade jadi X — set cap per trade ke X WHSK",
      "• ubah cap harian jadi X — set cap harian ke X WHSK",
      "• jeda — pause vault (trade berhenti)",
      "• lanjutkan — unpause vault",
    ].join("\n"),
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname === "/api/status" && req.method === "GET") {
      sendJson(res, 200, await statusPayload());
      return;
    }
    if (url.pathname === "/api/chat" && req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { text?: string };
      const out = await handleChat(body.text ?? "");
      sendJson(res, 200, out);
      return;
    }
    if (url.pathname === "/api/params" && req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { maxTradeWhsk?: number; dailyCapWhsk?: number };
      if (!OWNER_KEY || !VAULT) {
        sendJson(res, 400, { error: "OWNER_KEY / VAULT belum dikonfigurasi di server" });
        return;
      }
      const state = await readVaultState();
      const maxTrade = body.maxTradeWhsk ?? state?.maxTradeWhsk ?? 2;
      const daily = body.dailyCapWhsk ?? state?.dailyCapWhsk ?? 5;
      const hash = await ownerSetCaps(OWNER_KEY, WHSK, parseEther(String(maxTrade)), parseEther(String(daily)));
      sendJson(res, 200, { ok: true, tx: hash, maxTradeWhsk: maxTrade, dailyCapWhsk: daily });
      return;
    }
    // Static dashboard files.
    let file = url.pathname === "/" ? "/index.html" : url.pathname;
    const path = join(DASHBOARD_DIR, file);
    if (!path.startsWith(DASHBOARD_DIR) || !existsSync(path)) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(readFileSync(path));
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(HTTP_PORT, () => {
  console.log(`OPAX Guard dashboard: http://localhost:${HTTP_PORT} (agent ${AGENT_ID})`);
});
