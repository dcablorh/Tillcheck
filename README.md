# Tillform (formerly Tillcheck)

**Long Tail · Consumer Apps** · Any-token local-fiat checkout with a pre-swap safety check ("Pay & Check")

A merchant prices in local fiat (GHS, NGN, USD, EUR, GBP). Tillcheck locks the invoice to USDC at the live CoinGecko rate, gives the customer a Solana Pay QR, and before they swap any Solana token it shows plain-language risk evidence, a live market estimate, and a live route check that blocks swaps whose guaranteed minimum would underpay the merchant.

**Hosted demo:** https://tillcheck.vercel.app (`DATA_MODE=live`; the CoinGecko key stays server-side in Vercel env vars). This host may still display the earlier Tillcheck interface. To open the Tillform redesign on `main`, run the local setup below and start at `/` or `/create`. Data by CoinGecko API.

---

## Try it (live)

1. Open https://tillcheck.vercel.app → amount **150**, currency **GHS**, optional note, and a **Settlement wallet** (any Solana address you control) → **Create checkout link**. The link card shows the locked USDC amount and a Solana Pay QR.
2. Open the checkout link → **Use BONK** → **Preview token estimate**. You get a live estimate (e.g. ~6.6M BONK for GH₵150) plus evidence rows with CoinGecko citations.
3. In **03 / Live route guard**, choose **Short by 3% (underpay test)** or **Exact market estimate** → **Check live route** → *Blocked: possible underpayment* (Jupiter's guaranteed minimum after 0.5% slippage is below the invoice). Choose **Estimate + 2% buffer** → the minimum covers the invoice.
4. Paste USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) → issuer controls are shown as a **regulated stablecoin issuer authority** note, and the route check says no swap is needed.
5. **Connect Solana wallet** (Phantom or Solflare extension) shows the connected address and an unsigned settlement preview. Scan the QR or use **Open in wallet** to pay; **Check settlement** looks the payment up on Solana by its reference.

The `/pay/...` link is a signed token, so it opens on any serverless instance (no cold-start "expired" pages) for 24 hours.

---

## Setup

Node.js **22+**. No packages to install (the QR encoder is vendored in `lib/vendor/qrcode.mjs`, MIT). No API key needed for the default **demo** path.

```sh
cp .env.example .env   # optional; defaults are demo + empty secrets
npm test               # 34 tests
npm start              # http://127.0.0.1:3103
npm run smoke:live     # fail-closed without COINGECKO_API_KEY; writes artifacts/live-smoke/
```

Optional env: `TILLCHECK_LINK_SECRET` (HMAC secret for checkout links; if unset, one is derived server-side from the CoinGecko key), `SOLANA_RPC_URL` (settlement lookups; default mainnet-beta public RPC).

Demo mode uses invented fixtures (BONK / Wrapped SOL / Thin pool / Sparse data) and a fixed-invoice route practice panel. Live mode never substitutes fixtures.

---

## How CoinGecko API is used

Server-only BFF in `lib/data.mjs` (key never reaches the browser).

| Need | Endpoint | Checkout use |
|------|----------|--------------|
| Implied FX | [`/simple/price`](https://docs.coingecko.com/reference/simple-price) (`solana` → `usd,ngn,eur,gbp,ghs`) | Lock the fiat invoice to USDC at creation |
| Token price + reserves | [Onchain token price](https://docs.coingecko.com/reference/onchain-simple-price) | Live estimate, liquidity row |
| Controls / holders | [Token Info](https://docs.coingecko.com/reference/token-info-contract-address) | Mint/freeze authority, honeypot flag, top-10 concentration |

### Safety policy

| Evidence | Result |
|----------|--------|
| Explicit honeypot / sell restriction | **Block** |
| Reserves < $25k, top-10 holders ≥ 90%, missing or zero price | **Block** |
| Freeze authority (non-stablecoin) | **Block** |
| Missing reserves / freeze / mint data | **Unknown** → no estimate |
| CoinGecko reports no honeypot flag (`unknown`) | **Caution**: "Sell restriction unverified by upstream" (estimate still shown) |
| USDC / USDT mint + freeze authority | **Caution**: regulated stablecoin issuer authority (Circle / Tether) |
| Mint authority, top-10 ≥ 50% | **Caution** |

Prices are dated by CoinGecko's last trade time when present, otherwise by fetch time (2-minute window); stale data withholds the estimate. Missing key, 401/403, 429 or 404 → fail closed with a clear message. Citations list endpoint + fetch time.

---

## How Solana is used

| Piece | How |
|-------|-----|
| Invoice | Fiat locked to USDC (6 dp, rounded up) inside an HMAC-SHA256-signed `/pay/<token>` link |
| Solana Pay | Transfer request `solana:<merchant>?amount=…&spl-token=<USDC>&reference=…`, rendered as an inline SVG QR |
| Route guard | Live [Jupiter quote](https://dev.jup.ag/docs/swap-api/get-quote) (`lite-api.jup.ag/swap/v1/quote`, ExactIn, 50 bps) token → USDC; blocked when `otherAmountThreshold` < invoice. If Jupiter is unavailable the check is "unknown" with a CoinGecko-rate reference only, never a made-up minimum |
| Wallet | Phantom / Solflare connect shows the payer address and an unsigned settlement preview. Tillcheck never builds or holds signatures; the customer signs in their own wallet |
| Settlement | `getSignaturesForAddress(reference)` + `getTransaction` confirm the merchant's USDC balance rose by at least the invoice. It is only called paid after that check |

---

## Screenshots

These archived 1440×900 screenshots show the earlier Tillcheck interface on the hosted demo (December 12, 2026), not the Tillform redesign.

1. **Merchant create:** GH₵150.00 locked to USDC, signed link + Solana Pay QR — [`01-merchant-create.png`](docs/screenshots/01-merchant-create.png)
2. **Checkout estimate:** live BONK estimate with evidence rows — [`02-checkout-estimate.png`](docs/screenshots/02-checkout-estimate.png)
3. **Route blocked:** "Short by 3%" live Jupiter route; the guaranteed minimum is below the invoice → blocked — [`03-safety-blocked-or-unknown.png`](docs/screenshots/03-safety-blocked-or-unknown.png)
4. **USDC checkout:** regulated stablecoin issuer authority + sell restriction unverified by upstream (caution, estimate shown) — [`04-live-fail-closed.png`](docs/screenshots/04-live-fail-closed.png)

![Merchant create](docs/screenshots/01-merchant-create.png)
![Checkout](docs/screenshots/02-checkout-estimate.png)
![Route blocked](docs/screenshots/03-safety-blocked-or-unknown.png)
![USDC checkout](docs/screenshots/04-live-fail-closed.png)

---

## Demo script

See [docs/demo-script.md](docs/demo-script.md).

Product contract: [track 03](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check).
