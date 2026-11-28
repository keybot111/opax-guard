# Naskah Demo Video — OPAX Guard (2–3 menit)

> Rekam dari run testnet nyata (bukan mockup). Narasi Indonesia, teks layar Inggris bila perlu.
> Target rekam: 1 Des, setelah deploy testnet live + 1 trade nyata tereksekusi.

## 0:00–0:20 — Masalah + solusi
- Tampilkan dashboard (identitas `opax11.ai`, label TESTNET).
- Narasi: "Bot trading biasa hanya berjanji soal risiko di kode off-chain. OPAX Guard mengunci dana di vault pintar — setiap trade harus lolos pemeriksaan on-chain sebelum dieksekusi."

## 0:20–0:50 — Vault & parameter
- Tampilkan kartu Vault (saldo WHSK + oUSDT, nilai, cap per trade, cap harian).
- Buka testnet explorer di alamat vault (kontrak terverifikasi).
- Narasi: "Cap per trade, cap harian, stop-loss drawdown, dan batas slippage — semuanya diperiksa kontrak, bukan janji."

## 0:50–1:30 — Trade nyata
- Tampilkan sinyal muncul (harga menyimpang dari TWAP) → agen mengajukan trade → vault memeriksa → swap tereksekusi di HSKSwap testnet.
- Tampilkan tx hash di explorer testnet + saldo vault berubah + baris baru di riwayat trade.
- Narasi: "Agen mendeteksi harga WHSK menyimpang dari TWAP, mengeksekusi pembelian lewat vault, dan hasilnya tercatat on-chain."

## 1:30–2:00 — Bukti kontrol risiko bekerja (penolakan)
- Coba trade di atas cap (via perintah atau skrip) → transaksi revert `TradeTooLarge`, dana tidak bergerak.
- Narasi: "Dan ini buktinya: trade di atas cap ditolak kontrak — dana tidak bergerak."

## 2:00–2:30 — Panel chat
- Ketik di chat: "ubah ukuran trade jadi 1" → parameter berubah on-chain → trade berikutnya mengikuti cap baru.
- Ketik: "status" → agen menjawab posisi + PnL.
- Narasi: "User mengendalikan agen lewat percakapan, dan setiap perubahan parameter tercatat on-chain."

## 2:30–3:00 — Backtest jujur + penutup
- Tampilkan grafik `docs/backtest-equity.svg`: strategi -15,37% vs buy-and-hold -51,63% di pasar turun 52% (data mainnet nyata, 90 hari).
- Narasi penutup (jujur): "Kami tidak mengklaim profit testnet — pool testnet hampir tanpa aktivitas. Yang kami buktikan: strategi ini menahan kerugian jauh lebih baik daripada buy-and-hold di data mainnet nyata, dan vault menjamin tidak ada trade yang bisa melanggar batas risiko."
- Teks akhir: repo GitHub, alamat kontrak testnet, "test tokens only — bukan uang asli".

## Checklist rekaman
- [ ] Dashboard live (server jalan, data nyata dari testnet)
- [ ] 1 trade tereksekusi + tx hash terlihat di explorer
- [ ] 1 penolakan over-cap terekam (revert terlihat)
- [ ] 1 perintah chat mengubah parameter (tx terlihat)
- [ ] Grafik backtest tampil
- [ ] Tidak ada klaim profit testnet di narasi
