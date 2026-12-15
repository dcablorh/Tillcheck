# Tillform redesign review

Tillform is the product name for the Tillcheck repository. The repository, deployment and
hackathon identifiers keep the original `Tillcheck` slug. No trademark clearance is claimed.

| Route | Review |
| --- | --- |
| `/` | New landing with original skyline, model disclosures and routes into the product |
| `/create` | Merchant amount/currency and optional note, signed checkout link, clipboard and expiry |
| `/pay/{signed-id}` | Separate buyer view: original currency, locked USDC, token evidence and route-review states |
| `/safety` | Independent token check with explicit blocked, unknown, pending and missing-data states |

The skyline image and corner-signal brandmark are new assets. The system uses
device grotesk and mono fonts, white and stone backgrounds, graphite receipt and
black end panels, 8px corners, and a tiny cobalt gradient marker. No external
fonts or images are fetched. The three-dot loading state, entry motion, and focus
retain their meaning with reduced motion. Artwork is decorative; amounts and
source labels remain real text.

The existing backend computes all amounts, holds the signed link expiry, and
provides the live-versus-fixture distinction. This redesign only adds browser
route/asset handling to the server. Demo data cannot connect a wallet, show
an actionable QR, request settlement, or become a substitute for missing live data.
Live wallet handoffs and backend checks remain explicit and unchanged. The design review itself
used no live CoinGecko, Jupiter or Solana traffic and no real wallet; live checks and Devnet
payments are documented in the README evidence section.

Local check: run `npm test` and `npm start`. With Chromium and Playwright available,
run `node scripts/smoke-tillform.cjs` (overrides: `PLAYWRIGHT_MODULE`,
`CHROMIUM_PATH`; set `TILLFORM_SCREENSHOTS` to save synthetic review captures).
