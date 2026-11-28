# Backtest — OPAX Guard (data mainnet nyata)

- **Pool:** WHSK/USDT HSKSwap mainnet (0x4ff51…905dc), harga per jam dari subgraph mainnet.
- **Periode:** 90 hari, 2160 candle per jam, 2026-04-06 → 2026-11-27.
- **Strategi:** mean-reversion vs TWAP-5 jam (±0,8%), filter EMA-10/30, 25% dari sisi yang dijual per sinyal, cooldown 6 jam, fee 0,3% + slippage 0,1% per trade. Modal awal $1.000 (50/50 USDT/WHSK).
- **Hasil:** ekuitas akhir **$846.27 (-15.37%)** vs buy-and-hold **$483.68 (-51.63%)**.
- **Trade:** 70 (32 BUY / 38 SELL), round-trip menang 3/38. Max drawdown **19.48%**.
- **Harga WHSK:** $0.1641 → $0.0794.

![Ekuitas](backtest-equity.svg)

## Kejujuran dan batasan

- Ini backtest pada data mainnet nyata, BUKAN bukti profit di testnet. Pool testnet hampir tanpa aktivitas, jadi PnL testnet tidak bisa dipakai sebagai bukti profitabilitas.
- Backtest tidak menjamin hasil di masa depan; fee dan slippage diasumsikan, bukan diukur.
- Strategi ini lebih berfungsi sebagai penghindar kerugian besar (mean-reversion + filter tren) daripada mesin profit — nilai utamanya adalah kontrol risiko on-chain di vault.
