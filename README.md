# OPAX Guard — AI Trading Agent dengan On-Chain Risk Vault di HSKSwap

**Hackathon:** HSK Chain Horizon Hackathon · Seoul (DoraHacks) — **Track 1: AI Agent Trading**
**Deadline submisi:** 3 Des 2026, 11:00 WIB (target internal: 2 Des malam)
**Identitas agen:** `opax11.ai` (Binance Agent ID milik user)
**Status:** MVP lengkap, terverifikasi di fork testnet. **Deploy testnet LIVE + trade testnet nyata SELESAI 28 Nov 2026 ~05:22 WIB** (vault `0xCC9a739459283CC0D621068BeBf5AAf3dAfB1568`, pool `0x5A75902c085FB16220823a29FbE15442d49a8e4D`, trade pertama tx `0x0e48fbebebc97e83b3c94be282355a14c6b9daddd992246f9d83b84f9e4990f0` — bukti lengkap di `VERIFICATION.md` §7). Yang masih kurang sebelum submit: verifikasi source di Blockscout testnet (explorer tidak terjangkau dari VM), video demo, repo GitHub.

## Masalah

Bot trading biasa hanya *berjanji* soal kontrol risiko di kode off-chain. Kalau kunci agen dicuri atau prompt-nya dimanipulasi, dana bisa terkuras. OPAX Guard membalik itu: **dana dikunci di vault pintar, dan setiap trade harus lolos pemeriksaan on-chain** — cap per trade, cap harian, stop-loss drawdown, allowlist router/pool, dan batas slippage. Kunci agen yang bocor tidak bisa menguras lebih dari limit.

## Cara kerja (5 langkah)

1. **Amati** — agen membaca pool WHSK/oUSDT di HSKSwap testnet (harga spot dari `slot0`, TWAP dari observasi on-chain + riwayat harga lokal).
2. **Putuskan** — sinyal mean-reversion: harga menyimpang >0,8% dari TWAP-5 jam, dikonfirmasi filter tren EMA-10/30 (logika dipakai ulang dari bot paper-trading Binance yang sudah ada).
3. **Periksa** — vault on-chain memeriksa cap, drawdown, allowlist, dan slippage sebelum swap. Gagal cek = revert, dana aman.
4. **Eksekusi** — vault memanggil SwapRouter02 HSKSwap; hasil swap tetap di vault.
5. **Lapor & kendalikan** — dashboard + panel chat: posisi, PnL, riwayat trade; user mengubah parameter lewat chat → parameter vault diubah on-chain oleh owner.

## Struktur repo

```
contracts/        Foundry — OpaxGuardVault.sol, MockUSDT.sol (oUSDT), script deploy + setup pool, test (unit + fork)
agent/            Node + TypeScript + viem — market, signals, risk, executor, server (API + chat), backtest
dashboard/        Static HTML/CSS/JS — kartu posisi/PnL, panel chat, kontrol parameter, riwayat trade
docs/             ARCHITECTURE.md, BACKTEST.md (+ grafik), DEMO_SCRIPT.md, VERIFICATION.md, evidence-fork/
```

## Menjalankan (testnet HSK Chain, chain 133 — tanpa uang asli)

### 1. Dapatkan tHSK (LANGKAH USER — faucet butuh klik + captcha di browser)

Buka **https://faucet.hsk.xyz**, masukkan alamat owner `0x265439bebbF678394eF41CBcB68c59c891007DB8`, selesaikan captcha, klaim.
Butuh ±30 tHSK (deploy + pool + pendanaan vault). **Catatan 28 Nov 2026: klaim user hanya memberi 0,1 HSK (tombol bilang "1 HSK") — deploy live tetap berhasil dengan skala diperkecil (lihat `VERIFICATION.md` §7.5); klaim berikutnya baru bisa 24 jam setelah klaim pertama.** Saldo bisa dicek:

```
cast balance 0x265439bebbF678394eF41CBcB68c59c891007DB8 --rpc-url https://testnet.hsk.xyz
```

### 2. Deploy kontrak

```
cd contracts
export DEPLOYER_KEY=<kunci owner dari .secrets/owner.json>
export AGENT_ADDRESS=0xBCB39570eC5B649E4A189171Bccc9E6Dcd962ce9
forge script script/Deploy.s.sol --rpc-url https://testnet.hsk.xyz --broadcast
export OUSDT_ADDRESS=<alamat dari deployments/testnet.json>
forge script script/SetupPool.s.sol --rpc-url https://testnet.hsk.xyz --broadcast
```

### 3. Danai vault (owner)

```
cast send <WHSK> "deposit()" --value 10ether --rpc-url https://testnet.hsk.xyz --private-key $DEPLOYER_KEY
cast send <VAULT> "deposit(address,uint256)" <WHSK> 5000000000000000000 --rpc-url https://testnet.hsk.xyz --private-key $DEPLOYER_KEY
cast send <VAULT> "deposit(address,uint256)" <OUSDT> 5000000 --rpc-url https://testnet.hsk.xyz --private-key $DEPLOYER_KEY
```

### 4. Jalankan agen + dashboard

```
cd agent
cp .env.example .env   # isi AGENT_KEY + OWNER_KEY dari .secrets/*.json (mode 600)
npm install
npm run backtest       # backtest data mainnet (tanpa tHSK)
npm start              # loop agen tiap 60 detik
npm run server         # dashboard di http://localhost:8787 (jalan terpisah)
```

## Kejujuran data (penting)

- **Pool testnet hampir tanpa aktivitas.** Harga dan PnL testnet TIDAK diklaim sebagai bukti profit. Bukti strategi adalah **backtest pada data mainnet nyata** (pool WHSK/USDT HSKSwap, 90 hari, per jam): strategi **-15,37%** vs buy-and-hold **-51,63%** di pasar yang turun 52% — nilai strategi ini adalah menahan kerugian, bukan mencetak profit. Detail: `docs/BACKTEST.md`.
- **oUSDT adalah token mock** yang dibuat sendiri untuk demo (6 desimal, seperti USDT). Bukan stablecoin nyata, bukan uang asli.
- Pool demo dibuat dan diisi likuiditas sendiri (testnet, gratis) karena pool testnet yang ada tipis/kosong — dinyatakan terbuka di sini dan di demo.
- **Semua label PnL di dashboard: "token test, bukan uang asli".**

## Alamat (testnet, chain 133 — terverifikasi dari package npm resmi hskswap)

| Kontrak | Alamat |
|---|---|
| HSKSwap V3 Factory | `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0` |
| SwapRouter02 | `0xa6914E66690c6794244B5f66a09eAEbf66254237` |
| QuoterV2 | `0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC` |
| NonfungiblePositionManager | `0x73dEc6bfa6751509b08480bd97f54b874E3b20e8` |
| WHSK | `0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6` |

Alamat vault + oUSDT + pool ditulis ke `contracts/deployments/` oleh script deploy — **sudah ada (deploy live 28 Nov 2026)**: vault `0xCC9a739459283CC0D621068BeBf5AAf3dAfB1568`, oUSDT `0x05F0bF14D5E135e2474242263663822aD8F74fec`, pool `0x5A75902c085FB16220823a29FbE15442d49a8e4D`.

## Keamanan

- Kunci agen terpisah, saldo minimal, tidak memegang dana (dana di vault).
- Semua batas di-enforce on-chain di vault, bukan janji off-chain.
- Kunci TIDAK pernah di-commit: `.secrets/` dan `.env` ada di `.gitignore`, mode 600.
- Testnet saja. Deploy mainnet HANYA bila terpilih demo/menang — butuh HSK asli (keputusan + dana user, estimasi <$5).

## Lisensi

MIT. Dibangun selama HSK Chain Horizon Hackathon, 28 Nov – 3 Des 2026.
