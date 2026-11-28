# Laporan Verifikasi — OPAX Guard

**Tanggal:** 28 Nov 2026 (fork test ~21:16 WIB; semua waktu di bawah WIB)
**Ruang lingkup:** semua yang dites, hasil, dan bukti. Yang BELUM terverifikasi dicantumkan di akhir — tidak disembunyikan.

## 1. Alamat HSKSwap testnet — terkonfirmasi dari package npm resmi

Sumber: `@hskswap/sdk-core@1.0.3` (`CHAIN_TO_ADDRESSES_MAP`, chain 133) + `@hskswap/smart-order-router@1.0.1`.
Nilai mainnet (chain 177) dari package yang sama cocok persis dengan brief riset — sumbernya dapat dipercaya.

| Kontrak | Alamat testnet (133) | Kode on-chain |
|---|---|---|
| V3 Factory | `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0` | ada (49.073 byte) |
| SwapRouter02 | `0xa6914E66690c6794244B5f66a09eAEbf66254237` | ada |
| QuoterV2 | `0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC` | ada |
| NonfungiblePositionManager | `0x73dEc6bfa6751509b08480bd97f54b874E3b20e8` | ada |
| WHSK | `0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6` | ada |

RPC testnet `https://testnet.hsk.xyz`: chainId `0x85` (133) ✓, gas 1 gwei. Subgraph testnet + mainnet merespons query GraphQL ✓.

## 2. Test kontrak — Foundry

### 2.1 Unit test (tanpa fork): **12/12 lolos**
`forge test --match-contract OpaxGuardVaultTest`
- trade dalam cap berhasil; trade di atas cap per trade revert `TradeTooLarge`
- cap harian revert pada trade ke-3; rollover hari baru mengembalikan cap
- hanya agen boleh trade (`NotAgent`); token di luar allowlist revert
- batas slippage revert bila `minAmountOut` >1% di bawah harga quoter
- pause memblokir trade; agen boleh pause, hanya owner boleh unpause
- drawdown: tarik 10 WHSK dari vault → nilai jatuh >5% di bawah HWM → trade revert `DrawdownBreached`
- fuzz: trade acak tidak pernah melewati cap per trade

### 2.2 Fork test (fork HSK testnet, kontrak HSKSwap asli): **1/1 lolos**
`forge test --fork-url https://testnet.hsk.xyz --match-contract OpaxGuardForkTest`
- Pool WHSK/oUSDT dibuat + diinisialisasi di 1 WHSK = 0,08 oUSDT, likuiditas full-range terbentuk (liquidity 2.828.427.124.746, position tokenId terbentuk)
- Trade nyata via vault + SwapRouter02 asli: jual 1 WHSK → terima oUSDT (hasil dalam rentang 0,07–0,08 oUSDT sesuai harga + fee 0,3%)
- Trade 3 WHSK (di atas cap 2) revert `TradeTooLarge`, saldo vault tidak berubah

## 3. End-to-end di fork Anvil (fork testnet, block ~36.313.700)

| Langkah | Bukti |
|---|---|
| Deploy MockUSDT + Vault | oUSDT `0x3dA14443EAD32246f9FC07d904571c67FF000220`, vault `0x05F0bF14D5E135e2474242263663822aD8F74fec` (broadcast `contracts/broadcast/Deploy.s.sol/133/run-latest.json`) |
| Setup pool + likuiditas | Pool `0x32f8251a1194070B0c246b132C64053129320b85`, position tokenId 102, liquidity 2.828.427.124.746 |
| Danai vault | 5 WHSK + 5 oUSDT (saldo terverifikasi via `cast call balanceOf`) |
| Baseline agen | Spot 0,0800 oUSDT/WHSK, TWAP 0,0800, HOLD (2 run) |
| Gerakkan pasar (owner jual 4 WHSK langsung via router) | Tx `0x326cc38a1c68c9a0e14108b170565d5977cdc1cabddbeee55305efbe29bebfc3` — harga jatuh ke 0,0409 |
| Agen mendeteksi + eksekusi BUY | Deviasi −4.889 bps vs TWAP → BUY tereksekusi, tx `0x14cf77b507b7330ecc5b62a27985897e6e42f2f337877ae793889a0519393b73` |
| Saldo vault sesudah BUY | 5,93 WHSK (dari 5,0) + 4,959 oUSDT (dari 5,0) — konsisten dengan harga pasca-move |
| Over-cap revert (kunci agen) | `trade(WHSK, 3 ether)` → revert `TradeTooLarge` (0x04213078) |
| Server `/api/status` | Market + vault state + 3 trade terekam, JSON valid |
| Chat `status` | Jawaban posisi + PnL + label token test |
| Chat `ubah ukuran trade jadi 1.5` | Cap berubah on-chain, tx `0xa47ef6ff3345c50bc79c4d2054881f74e2fa3e012777e5994bc1dcfb0b7f8ad1` |
| Dashboard | HTTP 200, `index.html` tersaji |

Artefak fork diarsipkan di `docs/evidence-fork/` (alamat, pool, trade, histori spot). File `contracts/deployments/` dikosongkan lagi sesudah tes supaya tidak tertukar dengan deploy live.

## 4. Backtest — data mainnet nyata (bukan testnet)

Pool WHSK/USDT mainnet `0x4ff51…905dc`, 2.160 candle per jam, 6 Apr → 27 Nov 2026 (90 hari).
Strategi: mean-reversion vs TWAP-5 jam (±0,8%), filter EMA-10/30, 25% per sinyal, cooldown 6 jam, fee 0,3% + slippage 0,1%. Modal $1.000.

| | OPAX Guard | Buy-and-hold |
|---|---|---|
| Ekuitas akhir | **$846,27 (−15,37%)** | $483,68 (−51,63%) |
| Trade | 70 (32 BUY / 38 SELL), round-trip menang 3/38 | — |
| Max drawdown | 19,48% | — |
| Harga WHSK | $0,1641 → $0,0794 (−52%) | sama |

**Bacaan jujur:** di pasar yang turun 52%, strategi ini merugi juga (−15%) — hanya saja jauh lebih kecil daripada buy-and-hold. Nilainya adalah menahan kerugian (mean-reversion + filter tren), bukan mencetak profit. Detail + grafik: `docs/BACKTEST.md`, `docs/backtest-equity.svg`.

## 5. Verifikasi matematika harga (2 bug ketemu di sini)

- **Harga slot0:** pool testnet `0x2d13c9…` → slot0 memberi **0,07919** oUSDT/WHSK; subgraph `token1Price` memberi **0,0791** — cocok. (Rumus awal salah faktor 10^24; sudah diperbaiki di `market.ts`.)
- **Subgraph terbalik:** di subgraph HSKSwap, `token0Price` = invers harga (≈12,6 WHSK per USDT), `token1Price` = harga benar (0,0794 USDT per WHSK) — diverifikasi vs slot0 live di mainnet DAN testnet. Backtest + agen memakai `token1Price`.

## 6. Bug yang ditemukan & diperbaiki selama build

| # | Bug | Dampak | Perbaikan |
|---|---|---|---|
| 1 | QuoterV2 dipanggil dengan ABI 5-arg (QuoterV1) | Quote revert → vault tidak bisa menilai/trade sama sekali | ABI struct `quoteExactInputSingle((address,address,uint256,uint24,uint160))` di vault, mock, dan fork test |
| 2 | Faktor desimal harga salah (`1e-12` bukan `1e12`) | Harga tampil 10^24 kali lebih kecil | Diperbaiki di `getSpotPrice` + `getOnChainTwap`, diverifikasi vs slot0 live |
| 3 | Subgraph `token0Price` dipakai sebagai harga | Backtest pertama terbalik (mengira harga naik 107%, padahal turun 52%) | Pakai `token1Price`, diverifikasi vs slot0 |
| 4 | `cast wallet new --json` memakai field `private_key` (snake_case) | `.env` pertama terisi `undefined` | Ditulis ulang dari field yang benar; kunci tidak pernah tercetak |
| 5 | `vm.writeJson` ditolak (fs_permissions) | Script deploy revert di akhir → broadcast tidak terjadi | `fs_permissions` di `foundry.toml` |
| 6 | BigInt bocor ke `JSON.stringify` di `/api/status` | Server crash saat vault live | `maxDrawdownBps` → Number + replacer BigInt-safe di `sendJson` |
| 7 | Filter EMA memblokir semua trade di pool baru (histori < 30) | Agen tidak akan pernah trade di pool fresh | Filter di-skip eksplisit bila histori kurang, alasan dicatat di log |

## 7. Deploy testnet LIVE + trade testnet nyata — SELESAI 28 Nov 2026 ~05:21 WIB

Faucet ternyata hanya memberi **0,1 HSK** (tombol bilang "1 HSK", tx masuk 0,1 HSK). Semua langkah di bawah dieksekusi live di chain 133 dengan anggaran itu. Bukti mentah diarsipkan di `docs/evidence-live/` (testnet.json, pool.json, trades.json, spot-history.json, broadcast JSON).

### 7.1 Alamat live (chain 133)

| Kontrak | Alamat | Kode on-chain |
|---|---|---|
| MockUSDT (oUSDT) | `0x05F0bF14D5E135e2474242263663822aD8F74fec` | 4.403 byte |
| OpaxGuardVault | `0xCC9a739459283CC0D621068BeBf5AAf3dAfB1568` | 12.129 byte |
| Pool WHSK/oUSDT | `0x5A75902c085FB16220823a29FbE15442d49a8e4D` | 44.287 byte |
| Position (likuiditas) | tokenId 102, liquidity 14.142.135.623 | — |

### 7.2 Urutan eksekusi + tx hash (semua status success)

| Langkah | Tx hash | Blok |
|---|---|---|
| Danai agen (0,005 HSK untuk gas) | `0xe9385dba3d87f5c1b1d702e2277747c752a3fd450179df79724e88489743da5b` | — |
| Deploy MockUSDT | `0x3e92fc0934afb76548887e4b72e8440c7cecfc5726007072b6cb718f676d13ed` | 36315666 |
| Deploy Vault | `0x5992013486dcbd6f6e8e16ae0d46a15e98b19730232821f1a44646a436ca7ae2` | 36315666 |
| Set caps + risk params (4 tx) | `0x0adbafaa…`, `0xa95933bb…`, `0xeda023f7…`, `0x02257eee…` | 36315666 |
| Wrap 0,06 tHSK → WHSK | `0x7bea267532910cd18654dd5819ab51c5240ccc4722722d8a7eca7b57068f27e4` | — |
| Create pool | `0x71d67ed8a58f37c67979906724d99abcc6710ed00633bf0649857d41e771d710` | 36315685 |
| Initialize + observasi + mint likuiditas | `0x45083bd1…`, `0x793ae78a…`, `0x73fb79f62258332bd8e8037be6b814e260517d590703862bc64d4f34f98724a4` | 36315685 |
| Deposit WHSK 0,008 ke vault | `0xab100b219ebb2f48becec4fdbc79c6117a81b0ac6a29f433b7419d15d8200b84` | 36315703 |
| Deposit oUSDT 0,01 ke vault | `0xae4e15e14c173aac85874b7bb89e2a9ecd777b6827298949e91cec98afef913a` | 36315709 |
| Gerakkan pasar: owner jual 0,002 WHSK via router | `0x5d7f6f6f2d554e5717b050c873670d13944784a43124ae7bf74a4ffb88b3fbda` | 36315732 |
| **Trade pertama agen: BUY 0,002 WHSK** | **`0x0e48fbebebc97e83b3c94be282355a14c6b9daddd992246f9d83b84f9e4990f0`** | **36315741** |

### 7.3 Trade pertama — harga sebelum/sesudah

- Baseline agen (2 run `--once`): spot **0,0800** oUSDT/WHSK, TWAP lokal **0,0800**, HOLD.
- Owner jual 0,002 WHSK langsung via router → terima 153 unit oUSDT (sesuai quote) → harga jatuh ke **0,0740** (deviasi −752 bps vs TWAP).
- Agen run ke-3 mendeteksi deviasi −752 bps → **BUY**: belanja **148 unit oUSDT** → terima **0,0019138 WHSK** (event `TradeExecuted` di tx, gas 445.737).
- Harga sesudah trade: **~0,0797** (pool kembali mendekati TWAP — mean reversion terlihat on-chain).
- Saldo vault sesudah trade: **0,0099138 WHSK** (dari 0,008) + **9.852 unit oUSDT** (dari 10.000; terpakai 148, tercatat di `spentToday`). High-water mark tetap 10.550 unit (valuasi quoter atas seluruh saldo WHSK sudah termasuk dampak harga, jadi tidak naik — valuasi konservatif, bukan bug).

### 7.4 Anggaran gas — before/after (owner 0x2654…DB8)

| Pos | HSK |
|---|---|
| Saldo awal (faucet, tx `0xabd98fdf…`) | **0,100000000000000000** |
| Danai agen 0,005 + gas | −0,005021041090579151 |
| Deploy (gas 2.436.284) | −0,002438760553019023 |
| SetupPool (gas 6.487.430 + wrap 0,06) | −0,066487755244586873 |
| Danai vault (2 approve + 2 deposit) | −0,000497436843459449 |
| Gerakkan pasar (approve + swap) | −0,000172625767839944 |
| **Sisa owner** | **0,025382381004941562** |
| Sisa agen (dari 0,005; trade 445.737 gas) | 0,004553780942343921 |

Total gas semua langkah owner ≈ 0,0096 HSK. Sisa 0,0254 HSK cukup untuk beberapa trade/uji lagi, tapi **tidak cukup untuk klaim faucet ulang** (1 klaim/24 jam — klaim berikutnya baru besok).

### 7.5 Penyesuaian skala (jujur — dicatat karena menyimpang dari skrip fork)

Faucet hanya memberi 0,1 HSK, bukan ±30 HSK seperti diperkirakan. Yang diubah:
- `SetupPool.s.sol`: wrap **0,06 HSK** (was 20), seed pool **0,05 WHSK + 0,004 oUSDT** (was 10 WHSK + 1.000 oUSDT). Harga init tetap 1 WHSK = 0,08 oUSDT, jalur kode sama.
- Ukuran trade agen: **`TRADE_SIZE_WHSK=0.002`** via env saat run (default 1 WHSK tidak muat di pool 0,05 WHSK). Cap vault TIDAK diubah: tetap 2 WHSK/trade, 5 WHSK/hari.
- Danai vault: **0,008 WHSK + 0,01 oUSDT** (was 5 + 5 di fork).
- Konsekuensi: pool sangat tipis — trade 0,002 WHSK ≈ 4% dari pool, dampak harga per trade besar (±4–7%). Ini wajar untuk demo testnet beranggaran 0,1 HSK dan dinyatakan terbuka; bukan bukti likuiditas pasar nyata.

### 7.6 Verifikasi kontrak di Blockscout testnet — BELUM BERHASIL (kendala akses, bukan kontrak)

- Explorer mainnet `hsk.blockscout.com` terjangkau tapi itu chain 177 — API-nya mengembalikan "No transactions found" untuk vault (sesuai harapan: vault hidup di testnet 133).
- Explorer testnet `testnet.hsk.blockscout.com` **tidak terjangkau dari VM ini**: curl TLS tersambung lalu server menutup koneksi tanpa respons; `browser.open` gagal (network error). Karena itu `forge verify-contract` tidak dijalankan — endpoint-nya sama dan akan gagal dengan cara yang sama.
- Yang SUDAH terverifikasi sebagai pengganti: `cast code` menunjukkan bytecode ada di ketiga alamat (vault 12.129 byte, oUSDT 4.403 byte, pool 44.287 byte); semua tx success di RPC testnet; saldo + event `TradeExecuted` cocok dengan perhitungan.
- **Percobaan lanjutan 28 Nov 05:25–05:37 WIB (Muse):** verifikasi lewat browser cloud juga gagal di KEDUA lingkungan — halaman tidak pernah termuat, Chrome menampilkan ERR_QUIC_PROTOCOL_ERROR / ERR_SSL_VERSION_OR_CIPHER_MISMATCH (kegagalan handshake TLS/QUIC di tingkat transport, bukan blokir/CAPTCHA/login). Formulir "Verify & Publish" tidak pernah tampil. File flattened (1.201 baris, `docs/evidence-live/OpaxGuardVault.flattened.sol`) + pengaturan (solc 0.8.24, optimizer 200 runs, EVM cancun, MIT, 7 argumen konstruktor dari broadcast run-latest.json) sudah disiapkan dan tinggal dipakai begitu explorer bisa dijangkau.
- **Rute alternatif — Sourcify (28 Nov ~05:57 WIB, Muse):** Sourcify MENDUKUNG HSK Chain Testnet (chain 133, `supported: true`, dari `https://sourcify.dev/server/chains`). Percobaan verifikasi via `forge verify-contract --verifier sourcify` (constructor-args di-encode dari broadcast): server terjangkau, tapi pengiriman timeout ×3 lalu **429 Too Many Requests** — batas laju Sourcify tercapai oleh retry forge.
- **HASIL — TERVERIFIKASI di Sourcify (28 Nov ~06:01 WIB):** percobaan ulang satu kali (forge verify yang sama) menjawab **"already verified. Skipping verification."** — ternyata verifikasi SUDAH masuk pada percobaan pertama (di jendela timeout), dan 429 tadi adalah retry yang kehabisan batas. **Dikonfirmasi independen via API Sourcify v2** (`GET /v2/contract/133/0xCC9a739459283CC0D621068BeBf5AAf3dAfB1568`): `match: exact_match`, `creationMatch: exact_match`, `runtimeMatch: exact_match`, `verifiedAt: 2026-11-27T23:00:40Z`, `matchId: 60108337`. **Vault terverifikasi penuh (exact match, creation + runtime) di Sourcify.** Blockscout testnet sendiri tetap tidak terjangkau — Sourcify adalah bukti verifikasi publiknya.
- **Tindak lanjut:** verifikasi source di Blockscout testnet perlu dicoba dari browser user / jaringan lain (mis. HP user), atau diulang nanti — situsnya mungkin sedang bermasalah. Bukan blocker untuk demo video.

## 8. YANG BELUM TERVERIFIKASI / MASIH KURANG (jujur)

1. ~~**Deploy testnet LIVE + trade testnet nyata — BLOKIR: butuh tHSK dari faucet.**~~ **SELESAI 28 Nov 2026 ~05:22 WIB — lihat §7.** Faucet memberi 0,1 HSK (bukan 1 HSK seperti label tombol). Deploy + pool + pendanaan vault + trade pertama agen semua live dan terverifikasi on-chain.
2. **Verifikasi kontrak** — **SELESAI 28 Nov ~06:01 WIB: vault terverifikasi exact_match di Sourcify** (creation + runtime, matchId 60108337, verifiedAt 2026-11-27T23:00:40Z; lihat §7.6). Blockscout testnet sendiri tetap tidak terjangkau dari jaringan Muse — Sourcify adalah bukti verifikasi publiknya.
3. **Video demo** — naskah siap (`docs/DEMO_SCRIPT.md`); rekaman butuh run testnet live (butir 1).
4. **Repo GitHub `keybot111/opax-guard`** — belum dibuat (langkah user: buat repo kosong; Muse tidak membuat repo).
5. **Submisi DoraHacks** — TIDAK dilakukan (sesuai instruksi: user review dulu).
6. **Observasi TWAP on-chain jangka panjang** — pool baru belum punya observasi 5 jam; agen memakai fallback riwayat spot lokal sampai observasi cukup umur (sudah diimplementasikan + dicatat).
7. **KYC/identitas pemenang** — bila menang, klaim hadiah butuh alamat wallet + kemungkinan KYC (langkah user).
8. **Deploy mainnet** — hanya bila terpilih demo/menang; butuh HSK asli (keputusan + dana user, estimasi <$5). Bukan bagian submisi.
3. **Video demo** — naskah siap (`docs/DEMO_SCRIPT.md`); rekaman butuh run testnet live (butir 1).
4. **Repo GitHub `keybot111/opax-guard`** — belum dibuat (langkah user: buat repo kosong; Muse tidak membuat repo).
5. **Submisi DoraHacks** — TIDAK dilakukan (sesuai instruksi: user review dulu).
6. **Observasi TWAP on-chain jangka panjang** — pool baru belum punya observasi 5 jam; agen memakai fallback riwayat spot lokal sampai observasi cukup umur (sudah diimplementasikan + dicatat).
7. **KYC/identitas pemenang** — bila menang, klaim hadiah butuh alamat wallet + kemungkinan KYC (langkah user).
8. **Deploy mainnet** — hanya bila terpilih demo/menang; butuh HSK asli (keputusan + dana user, estimasi <$5). Bukan bagian submisi.
