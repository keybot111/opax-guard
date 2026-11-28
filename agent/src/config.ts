// OPAX Guard agent configuration — HSK Chain testnet (133) ONLY.
// No mainnet, no real money. All tokens are test tokens (tHSK, oUSDT mock).
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, "..", ".env") });
const ROOT = join(__dirname, "..", "..");

export const TESTNET_RPC = process.env.HSK_TESTNET_RPC ?? "https://testnet.hsk.xyz";
export const MAINNET_RPC = process.env.HSK_MAINNET_RPC ?? "https://mainnet.hsk.xyz";
export const TESTNET_SUBGRAPH =
  "https://graphnode-testnet.hashkeychain.net/subgraphs/name/uniswap-v3/hsk-test";
export const MAINNET_SUBGRAPH =
  "https://graphnode.hashkeychain.net/subgraphs/name/hskswap";

export const CHAIN_ID = 133;
export const ROUTER = "0xa6914E66690c6794244B5f66a09eAEbf66254237" as const;
export const QUOTER = "0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC" as const;
export const FACTORY = "0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0" as const;
export const NPM = "0x73dEc6bfa6751509b08480bd97f54b874E3b20e8" as const;
export const WHSK = "0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6" as const;
export const POOL_FEE = 3000;
export const AGENT_ID = "opax11.ai";

// Deployment addresses (written by contracts/script/Deploy.s.sol).
export interface Deployment {
  ousdt: `0x${string}`;
  vault: `0x${string}`;
  agent: `0x${string}`;
  owner: `0x${string}`;
  whsk: `0x${string}`;
  chainId: number;
  pool?: `0x${string}`;
}

function loadDeployment(): Deployment | null {
  const p = join(ROOT, "contracts", "deployments", "testnet.json");
  if (!existsSync(p)) return null;
  const d = JSON.parse(readFileSync(p, "utf8"));
  const poolPath = join(ROOT, "contracts", "deployments", "pool.json");
  if (existsSync(poolPath)) {
    const poolJson = JSON.parse(readFileSync(poolPath, "utf8"));
    d.pool = poolJson.pool;
  }
  return d as Deployment;
}

export const DEPLOYMENT = loadDeployment();

export const OUSDT = (process.env.OUSDT_ADDRESS as `0x${string}` | undefined) ??
  DEPLOYMENT?.ousdt;
export const VAULT = (process.env.VAULT_ADDRESS as `0x${string}` | undefined) ??
  DEPLOYMENT?.vault;
export const POOL = (process.env.POOL_ADDRESS as `0x${string}` | undefined) ??
  DEPLOYMENT?.pool;

// Strategy parameters (defaults; the dashboard/chat can change caps on-chain).
export const STRATEGY = {
  deviationThresholdBps: Number(process.env.DEVIATION_BPS ?? 80), // 0.8%
  twapHours: Number(process.env.TWAP_HOURS ?? 5),
  emaFast: 10,
  emaSlow: 30,
  tradeSizeWhsk: process.env.TRADE_SIZE_WHSK ?? "1", // WHSK per trade
  pollSeconds: Number(process.env.POLL_SECONDS ?? 60),
  minSecondsBetweenTrades: Number(process.env.MIN_TRADE_INTERVAL_S ?? 3600),
};

export const AGENT_KEY = process.env.AGENT_KEY as `0x${string}` | undefined;
export const OWNER_KEY = process.env.OWNER_KEY as `0x${string}` | undefined;
export const HTTP_PORT = Number(process.env.PORT ?? 8787);
export const DATA_DIR = join(__dirname, "..", "data");
