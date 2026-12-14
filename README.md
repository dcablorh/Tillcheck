# Tillform (formerly Tillcheck)

**Submission description:** Let merchants invoice in local currency and receive USDC. Tillform gives customers a checkout link with a locked amount, live token evidence and a check that catches routes whose minimum output would underpay.

**Track:** [Consumer Apps](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)

## Why this matters

A merchant pricing a booking at GH₵150 needs to know how much they will receive. A customer holding JUP or another Solana token needs to know whether a proposed route can cover that amount. Tillform puts the local price, locked USDC amount, recipient and route check together before the customer opens a wallet.

| What the judge can check | How to verify |
|---|---|
| Local price becomes a shareable invoice | Create a request in GHS. Reopen the signed checkout link in a second tab and compare the local price and locked USDC total. |
| A market estimate is distinct from a route | Select a token, review the evidence, then run the live route check. Compare Jupiter's guaranteed minimum output with the invoice amount. |
| Settlement needs on-chain evidence | Review the Solana Pay QR and the reference-based status check. A created invoice or route preview does not count as payment. |

### Proof: one confirmed payment through the app (Solana Devnet)

A GH₵5.00 request was created on the live app with **Devnet rehearsal** on, paid with a Solana Pay transfer built from the checkout's QR URL (native devnet SOL plus the checkout's reference key, signed by a test script), and the app's own **Check settlement** found it and reported *Settled on Devnet*.

| | |
|---|---|
| Transaction (finalized) | [`4TeC9Q…Vo7E` on Solscan (Devnet)](https://solscan.io/tx/4TeC9Q52k74RjXjp37FKvSKzoZB8XgGNay5AmtvpK3nVra1vjFvc9zzAdaRVPWC1Jsz54XaY7o3AyWTw3jX9Vo7E?cluster=devnet) |
| Amount | 0.007350239 devnet SOL = GH₵5.00 at the CoinGecko SOL/GHS price when the request was created |
| Merchant (demo wallet) | `Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS` |
| Payer | a fresh Devnet test wallet funded from a public devnet faucet |
| Screenshot | [`05-devnet-settlement-confirmed.png`](docs/screenshots/05-devnet-settlement-confirmed.png) |

Devnet SOL has no value. Mainnet requests are unchanged: they settle in USDC and the same reference check confirms them. Devnet USDC needs a captcha faucet, which is why the rehearsal uses devnet SOL; that way anyone with faucet SOL and a wallet set to Devnet can repeat it.

**If the demo is unavailable:** Use the [walkthrough](docs/demo-script.md) and the repository screenshots below. Run `npm test` for signed invoices, quote freshness, route bounds and settlement behavior. Review the [CoinGecko adapter](lib/data.mjs), [route guard](lib/live-route.mjs) and [settlement verifier](lib/settlement.mjs).

### Live browser evidence

These captures show the hosted app with live data at the time of testing. Market values can change.

[Live checkout](docs/screenshots/judge-live-checkout.jpg) · [Live route guard](docs/screenshots/judge-live-route-guard.jpg)

### How CoinGecko API is used

CoinGecko drives the local-fiat conversion, token estimate and risk evidence.

### How Solana is used

Jupiter's route minimum is compared with the USDC amount locked into the signed invoice. Solana Pay encodes the recipient, amount and reference, and Solana RPC checks whether that reference delivered sufficient USDC. A wallet is required to send funds.

**Deployed program used by the project:** SPL Token on Solana mainnet, `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`, processes the USDC transfer. The [USDC mint](https://explorer.solana.com/address/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v) identifies the asset. Both are existing Solana integrations. [Token Program on mainnet Explorer](https://explorer.solana.com/address/TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA)

### Built during the December 1–15 window

Local-currency invoices locked to USDC, stateless signed checkout links, live token estimates, the minimum-output guard and the Solana Pay reference check.

**Judging focus:** Use plain checkout language. Show the merchant’s total, why the short route is blocked and how the receipt identifies payment status.

**Pitch:** “The merchant prices in the currency their customer understands. Tillform locks what the merchant must receive and catches an underpaying route before the wallet opens.”

**Long Tail · Consumer Apps** · Any-token local-fiat checkout with a pre-swap safety check ("Pay & Check")

A merchant prices in local fiat (GHS, NGN, USD, EUR, GBP). Tillcheck locks the invoice to USDC at the live CoinGecko rate, gives the customer a Solana Pay QR, and before they swap any Solana token it shows plain-language risk evidence, a live market estimate, and a live route check that blocks swaps whose guaranteed minimum would underpay the merchant.

**Hosted demo:** https://tillcheck.vercel.app (`DATA_MODE=live`; the CoinGecko key stays server-side in Vercel env vars). This host now serves the Tillform redesign from `main`; start at `/` or `/create`. To run it yourself, use the local setup below. Data by CoinGecko API.

---

## Try it (live)

1. Open https://tillcheck.vercel.app → amount **150**, currency **GHS**, optional note, and a **Settlement wallet** (any Solana address you control) → **Create checkout link**. The link card shows the locked USDC amount and a Solana Pay QR.
2. Open the checkout link → **Use BONK** → **Preview token estimate**. You get a live estimate (e.g. ~6.6M BONK for GH₵150) plus evidence rows with CoinGecko citations.
3. In **03 / Live route guard**, choose **Short by 3% (underpay test)** or **Exact market estimate** → **Check live route** → *Blocked: possible underpayment* (Jupiter's guaranteed minimum after 0.5% slippage is below the invoice). Choose **Estimate + 2% buffer** → the minimum covers the invoice.
4. Paste USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) → issuer controls are shown as a **regulated stablecoin issuer authority** note, and the route check says no swap is needed.
5. **Connect Solana wallet** (Phantom or Solflare extension) shows the connected address and an unsigned settlement preview. Scan the QR or use **Open in wallet** to pay; **Check settlement** looks the payment up on Solana by its reference.
6. **Rehearse a real payment for free:** on the create page tick **Devnet rehearsal** (needs a settlement wallet). The QR then asks for the same price in devnet SOL. Pay it from a wallet set to Devnet (get SOL from faucet.solana.com), then press **Check settlement**: it reports *Settled on Devnet* with a Solscan link.

The `/pay/...` link is a signed token, so it opens on any serverless instance (no cold-start "expired" pages) for 24 hours.

---

## Setup

Node.js **22+**. No packages to install (the QR encoder is vendored in `lib/vendor/qrcode.mjs`, MIT). The app uses live CoinGecko data by default. Configure the server-side API key before starting it.

```sh
cp .env.example .env   # set DATA_MODE=live and configure the server-side API key
npm test               # 39 tests
npm start              # http://127.0.0.1:3103
npm run smoke:live     # fail-closed without COINGECKO_API_KEY; writes artifacts/live-smoke/
```

Optional env: `TILLCHECK_LINK_SECRET` (HMAC secret for checkout links; if unset, one is derived server-side from the CoinGecko key), `SOLANA_RPC_URL` (settlement lookups; default mainnet-beta public RPC).

An explicit local `DATA_MODE=demo` remains available for isolated testing. The hosted app uses live data.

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
| Devnet rehearsal | Optional per request. Solana Pay asks for native devnet SOL (`solana:<merchant>?amount=<SOL>&reference=…`), priced from the CoinGecko SOL price in the invoice currency; settlement checks the merchant's SOL balance change on Devnet and links the Solscan tx |

---

## Screenshots

These archived 1440×900 screenshots show the earlier Tillcheck interface on the hosted demo (December 12, 2026), not the Tillform redesign.

1. **Merchant create:** GH₵150.00 locked to USDC, signed link + Solana Pay QR — [`01-merchant-create.png`](docs/screenshots/01-merchant-create.png)
2. **Checkout estimate:** live BONK estimate with evidence rows — [`02-checkout-estimate.png`](docs/screenshots/02-checkout-estimate.png)
3. **Route blocked:** "Short by 3%" live Jupiter route; the guaranteed minimum is below the invoice → blocked — [`03-safety-blocked-or-unknown.png`](docs/screenshots/03-safety-blocked-or-unknown.png)
4. **USDC checkout:** regulated stablecoin issuer authority + sell restriction unverified by upstream (caution, estimate shown) — [`04-live-fail-closed.png`](docs/screenshots/04-live-fail-closed.png)

5. **Devnet settlement confirmed (Tillform UI, Dec 14, 2026):** the app's settlement check finding a real Devnet payment — [`05-devnet-settlement-confirmed.png`](docs/screenshots/05-devnet-settlement-confirmed.png)

![Devnet settlement confirmed](docs/screenshots/05-devnet-settlement-confirmed.png)
![Merchant create](docs/screenshots/01-merchant-create.png)
![Checkout](docs/screenshots/02-checkout-estimate.png)
![Route blocked](docs/screenshots/03-safety-blocked-or-unknown.png)
![USDC checkout](docs/screenshots/04-live-fail-closed.png)

---

## Demo script

See [docs/demo-script.md](docs/demo-script.md).

Product contract: [track 03](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check).
