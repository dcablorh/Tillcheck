# Tillform (formerly Tillcheck)

**Pitch:** A merchant prices in cedis or naira; Tillform locks what they must receive in USDC, and checks that the customer's token route cannot underpay before the wallet opens.

**Track:** [Consumer Apps](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/) · **Live:** https://tillcheck.vercel.app · Data by CoinGecko API

## Problem

A small merchant pricing a booking at GH₵150 has to turn that into a crypto amount, and a customer paying with BONK or JUP has no way to see whether their swap will actually deliver it. Slippage, thin liquidity and risky tokens all land on the merchant as an underpayment. Tillform turns the local price into a signed, USDC-locked checkout link, shows plain-language token evidence, and blocks routes whose guaranteed minimum is below the invoice. A payment counts only when Solana confirms it.

## Judge quick start (60 seconds)

1. Open https://tillcheck.vercel.app/create → **150 GHS**, any note, settlement wallet `Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS`, tick **Devnet rehearsal** → **Create checkout link**. You get a signed link, a Solana Pay QR and a **Pay with a Blink (Solana Action)** button.
2. **Open checkout** → **Use BONK** → **Preview token estimate**: a live BONK amount with evidence rows (price, liquidity, freeze/mint authority, holder concentration, sell restriction), each cited to CoinGecko.
3. In **Live route guard**, pick **Short by 3%** → *blocked*; pick **Estimate + 2% buffer** → the Jupiter guaranteed minimum covers the invoice.
4. Pay the QR or the Blink from any wallet set to Devnet, then press **Check settlement**: *Settled on Devnet* with a Solscan link.

## How CoinGecko data drives it

All calls are server-side in [`lib/data.mjs`](lib/data.mjs); the key never reaches the browser.

| Endpoint | Used for | Code |
|---|---|---|
| `/simple/price?ids=solana&vs_currencies=usd,ngn,eur,gbp,ghs&include_last_updated_at=true` | Implied fiat→USD rate that locks the invoice to USDC; SOL price in the invoice currency for Devnet rehearsals | `lib/data.mjs` (`fxPath`) → `lib/model.mjs` `requiredUsdcAtomic`, `requiredLamports` → `server.mjs` `POST /api/payments` |
| `/onchain/simple/networks/solana/token_price/{mint}?include_total_reserve_in_usd=true&include_last_trade_timestamp=true` | Live token estimate, reserves (liquidity row), quote freshness | `lib/data.mjs` → `lib/model.mjs` `indicativeQuote`, `livePriceValidUntil` |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, honeypot flag, top-10 holder share | `lib/data.mjs` → `lib/model.mjs` `classify` |

"Data by CoinGecko API" is shown on the quote card, the checkout receipt and the footer.

## How Solana is used

- **Solana Pay:** `solana:<merchant>?amount=…&spl-token=<USDC>&reference=…` (mainnet) or native devnet SOL for rehearsals, rendered as an inline QR ([`lib/solana-pay.mjs`](lib/solana-pay.mjs)).
- **Solana Actions / Blink:** `/actions.json` maps `/pay/*` to `/api/actions/pay/*`. GET returns the action card; POST with the payer's account returns an unsigned SOL transfer that carries the checkout's reference key ([`lib/actions.mjs`](lib/actions.mjs)). Devnet rehearsal requests only.
- **Route guard:** live Jupiter quote token→USDC; blocked when `otherAmountThreshold` is below the invoice ([`lib/live-route.mjs`](lib/live-route.mjs)).
- **Settlement:** `getSignaturesForAddress(reference)` + `getTransaction` confirm the merchant's balance rose by at least the invoice ([`lib/settlement.mjs`](lib/settlement.mjs)).

### Devnet payments (8 finalized, all confirmed by the app's settlement check)

Merchant `Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS`. Each request was created on the live app with Devnet rehearsal on. Payments 1–6 were signed by a test script from the checkout's Solana Pay URL. Payments 7–8 used the transaction returned by the app's Solana Action. All were paid in devnet SOL, which has no value.

| # | Invoice | Devnet SOL | Path | Transaction |
|---|---|---|---|---|
| 1 | GHS 5.00 | 0.007350239 | Script, Solana Pay URL | [`4TeC9Q…Vo7E`](https://solscan.io/tx/4TeC9Q52k74RjXjp37FKvSKzoZB8XgGNay5AmtvpK3nVra1vjFvc9zzAdaRVPWC1Jsz54XaY7o3AyWTw3jX9Vo7E?cluster=devnet) |
| 2 | GHS 2.50 | 0.003700744 | Script, Solana Pay URL | [`4CznCE…hfBW`](https://solscan.io/tx/4CznCEyxQ3J7wtt5aLiKTaud5UCX7MiqNn18ueigqk16bMWLa7CscrBqi3yv8WfehcJcYGXfTFFPR8VdGquahfBW?cluster=devnet) |
| 3 | NGN 1,500.00 | 0.019243105 | Script, Solana Pay URL | [`45JjBQ…E9Dt`](https://solscan.io/tx/45JjBQQjVgeW2NM29Mroe7Hu62G3TnpzQxJnQWjVoNyENbKayvPMeSiyfk6vRh9rjq1rUSrUCmnutm2kwgP8E9Dt?cluster=devnet) |
| 4 | USD 1.25 | 0.02206921 | Script, Solana Pay URL | [`2CheWb…Psz3`](https://solscan.io/tx/2CheWbGCRTpobDL43tpYfTkwpB6Y1tNLujg6CnqR52vSbxtLPDbK2wz5Jc2Tz8uKAjvqbktTQwc8xXfmQNeDPsz3?cluster=devnet) |
| 5 | EUR 0.99 | 0.018778453 | Script, Solana Pay URL | [`5EBd4t…uxib`](https://solscan.io/tx/5EBd4tFisrqD5XB4cLQv8qoDZtMjBgfX8uqssD8fzNpHDVr8Gviw5h5CSxCizWWkGnPDt4N813xf52jbf7dmuxib?cluster=devnet) |
| 6 | GBP 1.10 | 0.024954628 | Script, Solana Pay URL | [`5pkoyk…e17B`](https://solscan.io/tx/5pkoykp4Wgmj9qNRcgYvH63gjMg9vQcKey9HAxZ9FsUELRVDk1YtT6frczpwNCWZZd2sj7NLyT59iuFfipcme17B?cluster=devnet) |
| 7 | GHS 5.00 | 0.007427324 | Blink: tx built by the app's Solana Action | [`2MsnfM…GJ84`](https://solscan.io/tx/2MsnfM5PzRsT7z1HjnzXHMvMGuJRgwV5JghHGfvkNqDj55z1adsneVJCaLMe29FXdFYHpVXzKaxjVQmEdpbCGJ84?cluster=devnet) |
| 8 | NGN 800.00 | 0.010336853 | Blink: tx built by the app's Solana Action | [`3FaUst…PvXK`](https://solscan.io/tx/3FaUstNFKTsBxsuHHuZUBLZ8dANqHcJNCCom5ABjuwWdEmRDy2up3GsNmH3fPg7rFtvRLKwmjorPFMYWRdoyPvXK?cluster=devnet) |

## Evidence

| Item | Result |
|---|---|
| Tests | `npm test`: 41/41 passing (signed links, FX lock, quote freshness, safety policy, route bounds, settlement, Devnet rehearsal, Solana Actions) |
| Devnet payments | 8 finalized, listed above |
| Screenshots (live, 14 Dec 2026) | [Devnet request with QR and Blink](docs/screenshots/tillform-01-devnet-request-blink.png) · [Checkout with attribution](docs/screenshots/tillform-02-checkout-attribution.png) · [BONK estimate and evidence](docs/screenshots/tillform-03-bonk-estimate.png) · [Live route guard](docs/screenshots/tillform-04-live-route-guard.png) · [Settled on Devnet](docs/screenshots/05-devnet-settlement-confirmed.png) |
| Secret scan (14 Dec 2026) | Full git history (all 22 commits at scan time) and tracked files searched for the live CoinGecko key and Vercel token values, common key patterns (CG-, gh*_, AKIA, PEM, sk-) and 64-byte keypair arrays: 0 matches |
| Cold start (14 Dec 2026) | Fresh `git clone` → `cp .env.example .env` → `npm test` (all passing) → start command → `GET /` returned 200, with no API key set |

## Built since December 1

Local-currency invoices locked to USDC, stateless signed checkout links, live token evidence and estimates, the Jupiter minimum-output guard, Solana Pay reference settlement, Devnet rehearsal mode, the Solana Action / Blink endpoint, and the Tillform redesign.

## Limitations

- Mainnet requests settle in USDC; Devnet rehearsals use devnet SOL because devnet USDC needs a captcha faucet.
- The Blink endpoint serves Devnet rehearsal requests only; mainnet USDC links use the Solana Pay QR.
- The test payments were signed by a script with test keys, not through a browser wallet extension.
- The token estimate is indicative; only the Jupiter route minimum is a bound, and it can move before the customer signs.

---

## Setup

Node.js **22+**. No packages to install (the QR encoder is vendored in `lib/vendor/qrcode.mjs`, MIT). The app uses live CoinGecko data by default. Configure the server-side API key before starting it.

```sh
cp .env.example .env   # set DATA_MODE=live and configure the server-side API key
npm test               # 41 tests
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
| Wallet | Phantom / Solflare connect shows the payer address and an unsigned settlement preview. Tillform never holds keys or signs; the customer signs in their own wallet |
| Solana Actions | `GET /actions.json`, `GET/POST /api/actions/pay/<token>` (CORS, `X-Action-Version: 2.4`, `X-Blockchain-Ids` Devnet). POST returns an unsigned transfer with the reference key; Devnet rehearsal requests only |
| Settlement | `getSignaturesForAddress(reference)` + `getTransaction` confirm the merchant's USDC balance rose by at least the invoice. It is only called paid after that check |
| Devnet rehearsal | Optional per request. Solana Pay asks for native devnet SOL (`solana:<merchant>?amount=<SOL>&reference=…`), priced from the CoinGecko SOL price in the invoice currency; settlement checks the merchant's SOL balance change on Devnet and links the Solscan tx |

---

## Screenshots

Current Tillform captures are linked in the Evidence table above. The list below is archived: the earlier Tillcheck interface on the hosted demo (December 12, 2026).

1. **Merchant create:** GH₵150.00 locked to USDC, signed link + Solana Pay QR — [`01-merchant-create.png`](docs/screenshots/01-merchant-create.png)
2. **Checkout estimate:** live BONK estimate with evidence rows — [`02-checkout-estimate.png`](docs/screenshots/02-checkout-estimate.png)
3. **Route blocked:** "Short by 3%" live Jupiter route; the guaranteed minimum is below the invoice → blocked — [`03-safety-blocked-or-unknown.png`](docs/screenshots/03-safety-blocked-or-unknown.png)
4. **USDC checkout:** regulated stablecoin issuer authority + sell restriction unverified by upstream (caution, estimate shown) — [`04-live-fail-closed.png`](docs/screenshots/04-live-fail-closed.png)

5. **Devnet settlement confirmed (Tillform UI, Dec 14, 2026):** the app's settlement check finding a real Devnet payment — [`05-devnet-settlement-confirmed.png`](docs/screenshots/05-devnet-settlement-confirmed.png)

![Devnet request with Blink](docs/screenshots/tillform-01-devnet-request-blink.png)
![Devnet settlement confirmed](docs/screenshots/05-devnet-settlement-confirmed.png)
![Merchant create](docs/screenshots/01-merchant-create.png)
![Checkout](docs/screenshots/02-checkout-estimate.png)
![Route blocked](docs/screenshots/03-safety-blocked-or-unknown.png)
![USDC checkout](docs/screenshots/04-live-fail-closed.png)

---

## Demo script

See [docs/demo-script.md](docs/demo-script.md).

Product contract: [track 03](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check).
