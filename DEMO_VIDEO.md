# Demo video — OPAX Guard

File: `demo-video.mp4` — 1280×720, 30 fps, H.264, **2:21 (141 s)**, 1.88 MB.
No audio narration; title cards + on-screen text (English, some Indonesian UI labels).
Source frames (PNG + HTML) in `demo-frames/`. Built 28 Nov 2026 from the recorded
live run (VERIFICATION.md §7) — no new on-chain transactions were made for the video.

## Scenes (timestamps)

| t | Scene | Source |
|---|---|---|
| 0:00–0:08 | Title — OPAX Guard, opax11.ai, HSK testnet | — |
| 0:08–0:28 | Dashboard snapshot: spot 0.0740, TWAP 0.0800, dev −752 bps, BUY signal, vault 0.0099138 WHSK + 9,852 oUSDT, caps 2/5 WHSK, trade history | `docs/evidence-live/trades.json`, VERIFICATION.md §7.3 |
| 0:28–0:46 | Vault parameters: 2 WHSK/trade, 5 WHSK/day, 5% drawdown, 1% slippage, router/pool allowlist | Contract params, VERIFICATION.md §7.2 |
| 0:46–1:16 | First real trade: price chart 0.0800 → 0.0740 → ~0.0797; BUY 148 oUSDT → 0.0019138 WHSK; tx 0x0e48fbeb…4990f0, block 36315741 | `trades.json`, `spot-history.json`, VERIFICATION.md §7.3 |
| 1:16–1:36 | Risk control: over-cap trade reverts `TradeTooLarge` | Anvil fork test (VERIFICATION.md §4/§5) — **labelled on-slide as fork-verified, not a live tx** |
| 1:36–1:51 | Chat control: documented commands + example exchange | Dashboard `app.js` commands; **labelled on-slide: example exchange, not a recorded live session**; setCaps txs from deploy (§7.2) |
| 1:51–2:11 | Honest backtest: strategy −15.37% vs buy-and-hold −51.63%, 90 days real mainnet data | `docs/backtest-equity.svg` |
| 2:11–2:21 | Close: vault + pool addresses, repo link, "test tokens only" | — |

## Honest limitations

- The over-cap revert was verified on an Anvil fork, not in a live testnet
  transaction (the live vault carries identical bytecode and caps).
- The chat session was not run live; the slide shows the documented commands
  with an example exchange whose values match the recorded vault state.
- The pool is very thin (0.05 WHSK seed) — one trade moves the price ±4–7%.
  Stated in VERIFICATION.md §7.5, not hidden.
- Contract source verification on Blockscout testnet is still pending
  (explorer unreachable from this VM and both cloud browsers, 28 Nov).
- Nothing was uploaded or posted; the video is for user review only.
