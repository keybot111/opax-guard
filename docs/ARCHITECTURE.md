# Arsitektur — OPAX Guard

## Komponen

```
                    ┌─────────────────────┐
                    │  Dashboard (statis) │
                    │  chat + PnL + param │
                    └──────────┬──────────┘
                               │ HTTP /api/*
                    ┌──────────▼──────────┐
                    │  Agent server       │      ┌──────────────────┐
                    │  (Node + viem)      │─────▶│ HSKSwap testnet  │
                    │  market/signals/    │ RPC  │ Factory/Router/  │
                    │  risk/executor      │      │ Quoter/NPM/pool  │
                    └──────────┬──────────┘      └──────────────────┘
                               │ trade()
                    ┌──────────▼──────────┐
                    │  OpaxGuardVault     │──swap──▶ SwapRouter02
                    │  (Solidity)         │         (allowlist)
                    │  caps, drawdown,    │
                    │  slippage, pause    │
                    └─────────────────────┘
```

## Kontrak: OpaxGuardVault.sol

- **Peran:** `owner` (deployer — set parameter, deposit/withdraw, unpause), `agent` (hanya boleh `trade()`, boleh `pause()`).
- **Checks di `trade()` (semua sebelum swap, gagal = revert):**
  1. `onlyAgent` — hanya alamat agen.
  2. `whenNotPaused`.
  3. Token harus pasangan allowlist (WHSK ↔ oUSDT).
  4. `amountIn <= maxTradeSize[token]`.
  5. `spentToday + amountIn <= dailyCap[token]` (hari = UTC, `block.timestamp / 1 days`).
  6. **Stop-loss drawdown:** nilai vault (via QuoterV2) harus ≥ `highWaterMark × (10000 − maxDrawdownBps)/10000`.
  7. **Batas slippage on-chain:** `minAmountOut` agen harus ≥ 99% dari harga quoter (maxSlippageBps = 100).
- **High-water mark** naik (ratchet) setiap deposit dan setiap trade yang menaikkan nilai; tidak pernah turun.
- **Valuasi** memakai QuoterV2. Catatan implementasi penting: **QuoterV2 memakai ABI struct** — `quoteExactInputSingle((address,address,uint256,uint24,uint160))`. Versi 5-arg (QuoterV1) me-revert di HSKSwap; ini ditemukan saat fork test dan sudah diperbaiki (lihat VERIFICATION.md).
- **Gas:** 1 trade ≈ 3 panggilan quoter (valuasi awal, quote, valuasi akhir) — mahal tapi aman; di testnet gas 1 gwei, biayanya receh.

## Kontrak: MockUSDT.sol (oUSDT)

ERC-20 mock 6 desimal, `mint` hanya owner. Testnet saja; tidak pernah di-deploy ke mainnet.

## Agen off-chain (Node + TypeScript + viem)

| Modul | Tugas |
|---|---|
| `config.ts` | Alamat (dari npm hskswap resmi), parameter strategi, load `.env` + `deployments/*.json` |
| `market.ts` | Spot dari `slot0` (matematika sqrtPrice diverifikasi vs slot0 live: 0,07919 vs subgraph 0,0791), TWAP dari `observe()`, histori per jam dari subgraph testnet |
| `signals.ts` | Mean-reversion vs TWAP ±0,8% + filter EMA-10/30. Bila histori < 30 candle, filter EMA DI-SKIP secara eksplisit (tidak dipalsukan dengan padding) |
| `risk.ts` | Cermin off-chain dari cek vault (hemat gas gagal) + quote via QuoterV2 |
| `executor.ts` | Kirim `trade()` dari kunci agen; `setCaps`/`pause` dari kunci owner |
| `run.ts` | Loop: amati → putuskan → cek risiko → eksekusi → catat ke `data/trades.json` + `data/spot-history.json` (TWAP lokal bila observasi on-chain belum cukup umur) |
| `server.ts` | API `/api/status`, `/api/chat` (perintah Indonesia), `/api/params`, + serve dashboard statis |
| `backtest.ts` | Backtest data mainnet nyata (subgraph mainnet, pool WHSK/USDT) |

## Sinyal — detail

- **TWAP:** observasi on-chain (jendela 5 jam) → fallback rata-rata sampel spot lokal → fallback harga spot.
- **Deviasi:** `(spot − TWAP) / TWAP`. Ambang ±80 bps (0,8%).
- **Arah:** spot di atas TWAP + tren turun (EMA-10 < EMA-30) → SELL WHSK; spot di bawah TWAP + tren naik → BUY WHSK.
- **Cooldown:** minimal 1 jam antar trade tereksekusi (config `MIN_TRADE_INTERVAL_S`).
- **Ukuran trade default:** 1 WHSK per trade (BUY: belanja oUSDT senilai 1 WHSK).

## Dashboard

Statis (HTML/CSS/JS, tanpa build step), diserve server agen. Kartu: harga, sinyal, vault, cap. Panel chat (perintah Indonesia: `status`, `ubah ukuran trade jadi X`, `ubah cap harian jadi X`, `jeda`, `lanjutkan`). Tabel riwayat trade dengan link ke testnet explorer. Semua angka berlabel token test.

## Keamanan kunci

- Owner key + agent key: wallet dev khusus tugas ini (`.secrets/`, mode 600), BUKAN wallet utama user.
- Agent key: saldo minimal, tidak memegang dana.
- `.env` dan `.secrets/` di `.gitignore`.
