<div align="center">

# Tillform

**Price an invoice in cedis, get paid in USDC on Solana, and see whether the customer's route covers it before they sign.**

[![live demo: tillcheck.vercel.app](https://img.shields.io/badge/live%20demo-tillcheck.vercel.app-2ea44f?style=flat-square)](https://tillcheck.vercel.app/)
[![demo video: YouTube](https://img.shields.io/badge/demo%20video-YouTube-d73a49?style=flat-square)](https://youtu.be/nNuHIgvlzFk)
[![track: Consumer Apps](https://img.shields.io/badge/track-Consumer%20Apps-5a4fcf?style=flat-square)](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)
[![tests: 44 passing](https://img.shields.io/badge/tests-44%20passing-brightgreen?style=flat-square)](#evidence)
[![network: Solana Devnet](https://img.shields.io/badge/network-Solana%20Devnet-9945ff?style=flat-square)](#devnet-payment-evidence)
[![data by: CoinGecko API](https://img.shields.io/badge/data%20by-CoinGecko%20API-8cc351?style=flat-square)](https://www.coingecko.com/en/api)

<a href="https://youtu.be/nNuHIgvlzFk"><img src="https://img.youtube.com/vi/nNuHIgvlzFk/hqdefault.jpg" alt="Watch the Tillform demo video" width="480"></a>

[**Live demo**](https://tillcheck.vercel.app/) · [**Watch the demo video**](https://youtu.be/nNuHIgvlzFk) · [**Consumer Apps track**](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)

</div>

Tillform lets a merchant **price an invoice in cedis or another supported currency and ask to receive a fixed amount of USDC on Solana**. It creates a shareable checkout link and QR, checks whether a customer's proposed token route would deliver enough, and looks for the actual payment on-chain before marking the invoice paid.

Tillform is the product name. The repository and the Vercel project keep the original `Tillcheck` slug.

Submitted to the Superteam Earn **Long Tail** hackathon (Superteam x CoinGecko). Data by CoinGecko API.

## Why it matters

If you charge GH₵150 for a booking, you shouldn't have to recalculate the price every time a customer chooses a different token. A quote can look like it covers the invoice while the route's minimum output falls short. Tillform shows that gap before the customer signs, so the merchant can distinguish a promising quote from a confirmed payment.

## What judges can verify

| Criterion | What Tillform does | Where to look |
|---|---|---|
| **Usefulness** | A merchant prices in GHS, NGN, USD, EUR or GBP and gets one checkout link and QR. The customer sees the amount due, and the page only shows a receipt after the payment is found on-chain. A quote that looks sufficient but whose route minimum falls short is blocked before the customer signs. | [Try it](#try-it) |
| **CoinGecko API** | Three server-side endpoints: `/simple/price` locks the fiat-to-USD rate, the onchain token price endpoint gives the live estimate, reserves and quote freshness, and the token `info` endpoint feeds the safety policy (mint and freeze authority, honeypot flag, top-10 holder share). Stale or missing data fails closed. | [How CoinGecko data drives it](#how-coingecko-data-drives-it) |
| **Solana integration** | Solana Pay URLs and QR, a Solana Action (Blink) that returns an unsigned transaction carrying the checkout reference, an in-browser **Pay with connected wallet** button, a Jupiter route guard, and settlement checks through `getSignaturesForAddress` and `getTransaction`. | [How Solana is used](#how-solana-is-used) |
| **Technical depth** | HMAC-signed checkout links, a locked FX rate, quote freshness windows, a token safety policy, route bounds from Jupiter's `otherAmountThreshold`, and 44 passing tests. 10 confirmed Devnet payments, including one approved in the real Phantom extension. | [Evidence](#evidence) · [Token safety policy](#token-safety-policy) |

## Architecture

```mermaid
flowchart LR
  M["Merchant: price in GHS, NGN, USD, EUR or GBP"] --> S["Tillform server"]
  S -->|"fiat rate, token price, token info"| CG["CoinGecko API"]
  S -->|"signed checkout link, QR, Blink"| C["Customer"]
  C -->|"proposed token route"| S
  S -->|"live quote, minimum output"| J["Jupiter route guard"]
  C -->|"Pay with connected wallet, Solana Pay or Blink"| W["Solana: transfer carrying the checkout reference"]
  S -->|"getSignaturesForAddress and getTransaction on the reference"| W
  S -->|"receipt once the balance rose by the invoice amount"| M
```

## Screenshots

Captured from the live deployment (Devnet rehearsal) with live CoinGecko data.

| | |
|---|---|
| <img src="docs/screenshots/tillform-01-devnet-request-blink.png" width="420" alt="Devnet checkout request with QR and Blink"> | <img src="docs/screenshots/tillform-02-checkout-attribution.png" width="420" alt="Checkout with CoinGecko attribution"> |
| <sub>Devnet checkout request with QR and Blink</sub> | <sub>Checkout with CoinGecko attribution</sub> |
| <img src="docs/screenshots/tillform-03-bonk-estimate.png" width="420" alt="BONK estimate with its evidence"> | <img src="docs/screenshots/tillform-04-live-route-guard.png" width="420" alt="Live route guard"> |
| <sub>BONK estimate with its evidence</sub> | <sub>Live route guard</sub> |
| <img src="docs/screenshots/phantom-02-approve-devnet.png" width="420" alt="Phantom extension: confirm the Devnet transaction"> | <img src="docs/screenshots/phantom-03-receipt-settled-devnet.png" width="420" alt="Paid receipt: settled on Devnet"> |
| <sub>Phantom extension: confirm the Devnet transaction</sub> | <sub>Paid receipt: settled on Devnet</sub> |

## Try it

1. Open [Create a checkout](https://tillcheck.vercel.app/create), enter a price such as **150 GHS**, and enter a recipient address you control. For an end-to-end rehearsal, use your Devnet wallet and select **Devnet rehearsal**.
2. Open the checkout link to see the amount due and payment QR. Preview a token such as BONK to see its price and the available risk checks.
3. Compare the examples in **Live route guard**. A route whose minimum output is less than the invoice is blocked. If a route can't be verified, the app says so.
4. In a rehearsal, use test SOL only. Press **1. Connect wallet**, then **2. Pay**, approve in your wallet, and the page shows a receipt once Solana confirms it. **Check payment status** looks again at any time.

More detail: [demo walkthrough](docs/demo-script.md).

## Evidence

| Item | Result |
|---|---|
| Tests | `npm test`: 44/44 passing (signed links, FX lock, quote freshness, safety policy, route bounds, settlement, Devnet rehearsal, Solana Actions, USDC transaction builder) |
| Devnet payments | 10 confirmed on Devnet, listed below (6 script-signed, 2 through the Blink transaction, 1 with an injected test wallet, **1 approved inside the real Phantom browser extension**) |
| Phantom extension payment (live, 15 Dec 2026) | [Phantom asks to connect](docs/screenshots/phantom-01-connect.png) · [Phantom confirm transaction](docs/screenshots/phantom-02-approve-devnet.png) · [Paid receipt and Settled on Devnet](docs/screenshots/phantom-03-receipt-settled-devnet.png) · [Transaction on Solscan](https://solscan.io/tx/545qFEXXgCKGzB7aDB4NNtvtVgWxnHtu54hM3ddN8MKmS3ogAfnRyZBpbkR5z1GMPxbCKeoxaUghTNKUKnC3jTM6?cluster=devnet) |

## How each payment path was verified

| Path | Status |
|---|---|
| Devnet rehearsal paid from the Solana Pay URL, signed by a script with test keys | Tested on Devnet (payments 1–6) |
| Devnet rehearsal paid with the transaction from the app's Solana Action (Blink) | Tested on Devnet (payments 7–8) |
| **Pay with connected wallet (Devnet)** in the browser: connect, build the transfer, ask the wallet to sign and send, then auto-check settlement | **Tested end to end in the Phantom browser extension** on Devnet (payment 10): Connect, Confirm Transaction, then "Settled on Devnet" and a receipt on the page. Also run in headless Chrome with an injected test wallet that implements Phantom's provider API (payment 9). Solflare extension not run. |
| USDC settlement mode: checkout QR, signed link, settlement lookup | Unit-tested |
| USDC **Pay with connected wallet** (SPL `transfer_checked` into the merchant's USDC account, with the checkout reference) | Transaction builder unit-tested and dry-run against Solana RPC without signing or sending (`node scripts/simulate-mainnet.mjs`): the program log shows the idempotent token-account creation and the transfer succeeding |
| Live route guard (Jupiter) and token evidence (CoinGecko) | Run against live data |

## Devnet payment evidence

Merchant `Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS`. Each request was created on the live app with Devnet rehearsal on. Payments 1–6 were signed by a test script from the checkout's Solana Pay URL. Payments 7–8 used the transaction returned by the app's Solana Action. Payment 9 used the in-browser **Pay with connected wallet** button with an injected test wallet (see above). All were paid in devnet SOL, which has no value.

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
| 9 | GHS 1.00 | 0.001485863 | Browser: **Pay with connected wallet**, injected test wallet (15 Dec 2026) | [`4ewSE3…kT7g`](https://solscan.io/tx/4ewSE3iwt7X5iX5iaVsAygxLPmA7NXRg5Cp7xkbLcr4c7wZsEubhBewHAgQyP46gnzJLGHLP5rTUtQ8Gy3zZkT7g?cluster=devnet) |
| 10 | GHS 1.00 | 0.001488672 | Browser: **Pay with connected wallet**, approved in the **Phantom extension** (15 Dec 2026) | [`545qFE…jTM6`](https://solscan.io/tx/545qFEXXgCKGzB7aDB4NNtvtVgWxnHtu54hM3ddN8MKmS3ogAfnRyZBpbkR5z1GMPxbCKeoxaUghTNKUKnC3jTM6?cluster=devnet) |

Payment 10 was paid from Phantom wallet `EY6Z5CT5Jd5SJXxMBSC3Bd9Cj3qSBXWhEzVt5X2NZ9CJ`, a new test wallet created for this check, on Devnet with free test SOL.

Screenshots of this payment: [Phantom confirm transaction](docs/screenshots/phantom-02-approve-devnet.png) · [paid receipt, settled on Devnet](docs/screenshots/phantom-03-receipt-settled-devnet.png).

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
- **Solana Actions / Blink and wallet button:** `/actions.json` maps `/pay/*` to `/api/actions/pay/*`. GET returns the action card; POST with the payer's account returns an unsigned transaction that carries the checkout's reference key: a SOL transfer for Devnet rehearsals, or for mainnet an idempotent USDC account creation plus `transfer_checked` ([`lib/actions.mjs`](lib/actions.mjs)). Before building a mainnet transfer the server checks, in plain words, that the payer holds enough USDC and a little SOL.
- **Route guard:** live Jupiter quote token→USDC; blocked when `otherAmountThreshold` is below the invoice ([`lib/live-route.mjs`](lib/live-route.mjs)).
- **Settlement:** `getSignaturesForAddress(reference)` + `getTransaction` confirm the merchant's balance rose by at least the invoice ([`lib/settlement.mjs`](lib/settlement.mjs)).

## Token safety policy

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

## Limitations

- The hosted demo is a Devnet rehearsal: payments use test SOL, which has no value. USDC settlement mode shares the same checkout, signed link and settlement lookup.
- Devnet test payments were signed by a script, through the Blink transaction, by an injected test wallet, and once inside the Phantom extension. The Solflare extension has not been run.
- The token estimate is indicative; only the Jupiter route minimum is a bound, and it can move before the customer signs.

## Run locally

Node.js **22+**. No packages to install (the QR encoder is vendored in `lib/vendor/qrcode.mjs`, MIT). The app uses live CoinGecko data by default. Configure the server-side API key before starting it.

```sh
git clone https://github.com/dcablorh/Tillcheck.git
cd Tillcheck
cp .env.example .env   # set DATA_MODE=live and configure the server-side API key
npm test
npm start              # http://127.0.0.1:3103
npm run smoke:live     # fail-closed without COINGECKO_API_KEY; writes artifacts/live-smoke/
```

Optional env: `TILLCHECK_LINK_SECRET` (HMAC secret for checkout links; if unset, one is derived server-side from the CoinGecko key), `SOLANA_RPC_URL` (settlement lookups; default mainnet-beta public RPC).

An explicit local `DATA_MODE=demo` remains available for isolated testing. The hosted app uses live data.

## Team and track

- **Track:** [Consumer Apps](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/), Long Tail hackathon (Superteam x CoinGecko).
- **Built by:** Godrich Armah ([RicheySon](https://github.com/RicheySon)) and [dcablorh](https://github.com/dcablorh), as the [commit history](https://github.com/dcablorh/Tillcheck/commits/main) shows.
- **Track specification:** [github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check)
- **Data attribution:** Data by CoinGecko API.
