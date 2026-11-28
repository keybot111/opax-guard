# Rencana Deploy Mainnet — OPAX Guard (HSK Chain)

**Status: DRAF — belum ada dana yang bergerak. Deploy mainnet HANYA jalan setelah user menyetujui pendanaan di bawah ini secara eksplisit.**

## Kenapa perlu

Halaman DoraHacks HSK Chain Horizon menyatakan: *"deploy your smart contracts
on HSK Chain mainnet (chain 177)... The contracts must be verifiable on the
HSK Chain explorer. Projects without on-chain deployment are not eligible for
prizes."* Vault kita saat ini HANYA di testnet (chain 133). Submit testnet-only
kemungkinan besar tidak eligible hadiah. Keputusan ada di user.

## Yang sudah diverifikasi (29 Nov 2026 ~02:40 WIB, semua dari on-chain / SDK resmi)

- Mainnet RPC `https://mainnet.hsk.xyz` hidup — `eth_chainId` = `0xb1` (177).
- HSKSwap mainnet (dari `@hskswap/sdk-core`, peta resmi): Factory
  `0x972cA9D1662F5e029cD18327D29026532E84c742`, Router02
  `0x2c16f75b95Cf1390c328aB70e2CEE7f4b80bD8F3`, QuoterV2
  `0x603f70466fDdbE3F238220B9a74FFF419a2BbFDD`, NPM
  `0xDF0A9b833Db0E4CeEa103A4408f3B68e7FC0cad5`.
- USDT mainnet `0xF1B50eD67A9e2CC94Ad3c477779E2d4cBfFf9029` — terverifikasi
  on-chain: ada kode (10.155 byte), `symbol()` = USDT, `decimals()` = 6.
  Dua sumber independen menyebut alamat yang sama (Avow + registry
  farol-mcp): ini USDT bridged kanonis di HSK mainnet.
- WHSK mainnet `0xB210D2120d57b758EE163cFfb43e73728c471Cf1` — ada kode
  (6.289 byte), `symbol()` = WHSK.
- Pool USDT/WHSK (fee 3000) SUDAH ADA di mainnet:
  `0x4ff515761864e7838b0adb8b5b2b8b7a068905dc` (dicek via `Factory.getPool`
  on-chain). **Tidak perlu buat pool baru** — vault akan trading di pool
  yang sudah likuid ini. Ini menghemat ~2,28 HSK gas pembuatan pool.
- Harga gas mainnet saat dicek: **500 gwei** (`eth_gasPrice` = 500.001 gwei).
  Harga gas berubah-ubah — cek ulang saat deploy.
- Harga HSK: ~**$0,08** (DefiLlama/holder.io, 27–28 Nov 2026).
- Gas deploy di testnet (struk on-chain): vault 1.576.625 gas, pool-create
  4.558.980 gas (TIDAK diperlukan di mainnet), mint 594.984 gas, satu trade
  445.737 gas.

## Yang dibutuhkan (dana nyata — minta persetujuan user dulu)

| Kebutuhan | Jumlah | Perkiraan biaya |
|---|---|---|
| Gas deploy vault (1,58 jt gas × 500 gwei) | 0,79 HSK | ~$0,06 |
| Gas pendanaan vault + trade pertama + buffer 2–3 trade | ~0,7 HSK | ~$0,06 |
| HSK untuk di-wrap jadi WHSK (inventaris trading vault) | 2 HSK | ~$0,16 |
| HSK untuk gas key agen (yang mengirim trade) | 0,5 HSK | ~$0,04 |
| USDT inventaris vault (untuk beli WHSK saat harga turun) | 2 USDT | $2,00 |
| **Total yang diminta** | **~5 HSK + 2 USDT** | **kurang dari $3** |

## Ke mana dananya pergi

- Owner (deployer + pemilik vault): `0x265439bebbF678394eF41CBcB68c59c891007DB8`
  — EOA dev yang sama dengan testnet (kunci hanya di `.secrets/`, mode 600).
  Terima: 4 HSK + 2 USDT.
- Agen (yang mengeksekusi trade): `0xBCB39570eC5B649E4A189171Bccc9E6Dcd962ce9`.
  Terima: 0,5 HSK (gas trade).
- Cara mendapatkan USDT di HSK mainnet: withdraw USDT dari exchange yang
  mendukung jaringan HSK Chain (HashKey Global yang paling wajar — pastikan
  di form withdrawal), atau bridge. **Jalur ini belum diverifikasi** —
  konfirmasi di form withdrawal sebelum mengirim.

## Langkah deploy (setelah dana masuk)

1. Deploy vault mainnet (forge script, argumen mainnet: router, quoter,
   WHSK, USDT, fee 3000, agen, owner) — dari key owner.
2. Wrap 2 HSK → WHSK, danai vault (WHSK + USDT), set allowlist pool
   `0x4ff51576…8905dc`.
3. Jalankan agen 1 trade pertama di mainnet, verifikasi struk + event
   `TradeExecuted`.
4. Verifikasi source vault di Sourcify (chain 177) + Blockscout mainnet
   (Blockscout testnet sebelumnya tidak terjangkau dari jaringan kami —
   cek ulang untuk mainnet; Sourcify adalah bukti utama).
5. Perbarui README + SUBMISSION-DRAFT + draf submisi dengan alamat mainnet.

## Yang TIDAK berubah

- Caps vault tetap (2 WHSK/trade, 5 WHSK/hari, stop-loss 5%, slippage 1%).
- Strategi sama (mean-reversion vs TWAP ±0,8% + EMA-10/30). Backtest tetap
  jujur: loss-limiting, bukan mesin profit.
- Tidak ada dana user lain yang tersentuh; total risiko = dana di atas.
