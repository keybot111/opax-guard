# Draf Submisi DoraHacks — OPAX Guard (HSK Chain Horizon)

**Status draf — BELUM di-submit. Repo SUDAH ADA dan terisi (29 Nov 2026 ~02:08 WIB).**

- **Repo:** https://github.com/keybot111/opax-guard — commit `5be4fb85` (59 file: vault, agent, dashboard, docs; video mp4 + frame PNG tidak ikut push karena GitHub push hanya teks — video submisi tetap via YouTube/Loom)
- **Demo video:** maks 3 menit, WAJIB di-host di YouTube atau Loom (mp4 di repo ini hanya sumber; bukan link submisi)
- **Live:** vault testnet `0xCC9a739459283CC0D621068BeBf5AAf3dAfB1568` (chain 133); pool WHSK/oUSDT `0x5A75902c085FB16220823a29FbE15442d49a8e4D`

## Syarat form (recon 29 Nov 2026, dari halaman detail)

1. Judul proyek; 2. Deskripsi singkat; 3. README detail (overview, arsitektur, setup); 4. Link repo GitHub publik; 5. Video demo (maks 3 mnt, YouTube/Loom); 6. Alamat kontrak + link explorer di **HSK Chain mainnet**; 7. Live demo URL / hosted app; 8. Pitch Deck (PDF).
- **⚠️ ATURAN MAINNET — penentu hadiah:** "deploy your smart contracts on HSK Chain mainnet (chain 177)... The contracts must be verifiable on the HSK Chain explorer. Projects without on-chain deployment are not eligible for prizes." Vault kita HANYA di testnet (chain 133). Artinya: submit dengan testnet saja kemungkinan besar tidak eligible hadiah. Deploy mainnet butuh HSK asli (beli di CEX KYC, gas diperkirakan <$5) — langkah USER, diputuskan setelah review. Gas mainnet tidak disediakan umum; Q&A peserta soal ini belum dijawab penyelenggara.
- **Kriteria (tanpa bobot persen):** completeness (live agent trading + settlement di mainnet), technical maturity, innovation. Track 1 dinilai dari completeness, innovation, market potential. Hadiah Track 1: 1st $3.000 / 2nd $2.000 / 3rd $1.000 (USDT).

## Deskripsi (untuk form)

OPAX Guard adalah agen trading otonom di HSK Chain testnet yang berdagang hanya lewat sebuah vault on-chain — agen tidak pernah memegang dana. Vault menegakkan cap per-trade (2 WHSK), cap harian (5 WHSK), stop-loss drawdown 5% dari high-water mark, allowlist router/pool HSKSwap, dan batas slippage 1% — semua di kontrak, bukan janji di kode off-chain.

Agen membaca harga spot + TWAP dari pool HSKSwap, memakai sinyal mean-reversion vs TWAP ±0,8% dengan filter EMA-10/30, dan mengeksekusi lewat vault. Semua komponen sudah dibuktikan live di testnet: deploy vault + pool, pendanaan vault, dan trade pertama agen (BUY 0,002 WHSK, tx 0x0e48fbeb…4990f0) — semuanya terverifikasi on-chain. Kontrak vault terverifikasi exact_match di Sourcify (creation + runtime).

Jujur soal hasil: backtest 90 hari menunjukkan strategi ini membatasi kerugian (−15,37% vs buy-and-hold −51,63%), bukan mesin profit. Pool demo tipis (0,05 WHSK) karena faucet hanya memberi 0,1 tHSK — dinyatakan terbuka di dokumen.

## Checklist sebelum submit

- [ ] Repo `opax-guard` dibuat, kode di-push — SELESAI 29 Nov 02:08 WIB (commit `5be4fb85`)
- [ ] Demo video diunggah ke YouTube/Loom (link video)
- [ ] README + docs/ARCHITECTURE.md + docs/BACKTEST.md + VERIFICATION.md di repo
- [ ] Pitch Deck (PDF) dibuat — SELESAI 29 Nov 02:11 WIB (`docs/OPAX-Guard-Pitch-Deck.pdf`, 9 slide, 151.723 byte; sumber HTML `docs/pitch-deck.html` bisa diedit; belum di-push ke GitHub karena push hanya teks — PDF dilampirkan/diunggah saat submit)
- [ ] Live demo URL: dashboard statis di-host (GitHub Pages dari repo)
- [ ] KEPUTUSAN USER: deploy mainnet (HSK asli, ~<$5) atau submit testnet-only dengan risiko tidak eligible hadiah
- [ ] User review draf ini
