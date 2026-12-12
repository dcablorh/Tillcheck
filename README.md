# Tillcheck

**Long Tail · Consumer Apps** · Any-token local-fiat checkout preview + pre-swap safety check

Merchant prices in local fiat; customer inspects a Solana-token estimate and plain-language risk rows before deciding. Independent greenfield product — not Porps, not the Seeker APK.

**Settlement status (honest):** wallet connect, Jupiter executable quote, Solana Pay / Blink settle, and merchant USDC receipt are **not built**. This submission ships the fiat request → safety check → indicative estimate path (demo fixtures + fail-closed live adapter). Do not narrate a payment.

**Live demo:** https://tillcheck.vercel.app (`DATA_MODE=live`; the CoinGecko key is held server-side in Vercel env vars). Payment preview links are kept in server memory, so a `/pay/...` link can show "expired" if a request lands on a different serverless instance. Use **Try again** or create a new request.

---

## Setup

Node.js **22+**. No packages to install. No API key needed for the default **demo** path.

```sh
cp .env.example .env   # optional; defaults are demo + empty secrets
npm test
npm start
# Open http://127.0.0.1:3103
npm run smoke:live     # fail-closed without COINGECKO_API_KEY; writes artifacts/live-smoke/
```

Quick demo path:

1. **Create preview link** with default ₦5,000 (or another supported fiat).
2. Open the checkout link → choose **BONK example** → see indicative **125,000 BONK** + risk rows.
3. Switch to **Thin pool** / **Sparse data** to see withheld estimates and unknown evidence.
4. Optional: **USD 10.00** request → **Fixed-invoice route check** fixtures (not Jupiter).

All demo figures are invented fixtures. Live mode never substitutes them when CoinGecko is missing or incomplete.

---

## How CoinGecko API is used

Server-only BFF in `lib/data.mjs` (key never in the browser / `NEXT_PUBLIC_` / `VITE_`).

| Need | Endpoint family | Checkout use |
|------|-----------------|--------------|
| Implied FX | [`/simple/price`](https://docs.coingecko.com/reference/simple-price) (`solana` → `usd,ngn,eur,gbp,ghs`) | Merchant fiat → USD for indicative estimate |
| Token spot + reserves | [Onchain token price](https://docs.coingecko.com/reference/onchain-simple-price) | Customer mint price, aggregate reserves, last-trade freshness |
| Controls / holders | [Token Info](https://docs.coingecko.com/reference/token-info-contract-address) | Mint/freeze, honeypot flag, top-10 concentration → plain-language safety rows |

**Live rules:** allowlisted `COINGECKO_BASE_URL` only; Pro uses `x-cg-pro-api-key`, demo host uses `x-cg-demo-api-key`; 30s cache; citations include endpoint + `fetchedAt`. Missing key, 401/403, rate limits, stale/missing timestamps, or incomplete safety evidence → **fail closed** (HTTP 503 or no estimate) — never invent scores or quotes.

`GET /api/config` reports `hasCoinGeckoKey` (boolean only). Attribution on screen: **Data by CoinGecko API**.

Without `COINGECKO_API_KEY`, `npm run smoke:live` proves credential fail-closed only. Authenticated live NGN/BONK quotes are deferred until a Pro/Analyst key is bound.

---

## How Solana is used

| Piece | Status |
|-------|--------|
| Mint validation | Full base58 32-byte address check before live lookup |
| Allowlist demos | BONK + Wrapped SOL mints for live UI shortcuts |
| Network | Read-only CoinGecko **solana** onchain paths (no RPC writes in this build) |
| Wallet / Jupiter / Solana Pay / Blinks | **Not built** — no signing, no swap tx, no settle |
| Fixed-invoice route panel | **Fixture-only** model of ExactIn min-out coverage (demo mode); not a Jupiter call |

Devnet / mainnet value is never implied. Preview links are memory-backed (24h TTL) and disappear on restart.

---

## Screenshots

Captured at 1440×900 from the live deploy (https://tillcheck.vercel.app) with live CoinGecko data.

1. **Merchant create:** GHS 150.00 request + shareable preview link
   [`01-merchant-create.png`](docs/screenshots/01-merchant-create.png)
2. **Customer checkout:** GH₵150.00 request, live BONK evidence; estimate withheld because sell restrictions could not be verified
   [`02-checkout-estimate.png`](docs/screenshots/02-checkout-estimate.png)
3. **Safety check:** live BONK rows (liquidity, freeze, supply, top-10 holders 40.4%, sell restrictions unverified) → "Not enough data"
   [`03-safety-blocked-or-unknown.png`](docs/screenshots/03-safety-blocked-or-unknown.png)
4. **Live fail-closed:** a valid address CoinGecko has no token data for → "CoinGecko has no data for this mint", no estimate
   [`04-live-fail-closed.png`](docs/screenshots/04-live-fail-closed.png)

![Merchant create](docs/screenshots/01-merchant-create.png)
![Checkout](docs/screenshots/02-checkout-estimate.png)
![Safety](docs/screenshots/03-safety-blocked-or-unknown.png)
![Fail-closed](docs/screenshots/04-live-fail-closed.png)

---

## ≤3 min demo script (fail-closed honest)

See [docs/demo-script.md](docs/demo-script.md). Summary:

| Time | Beat |
|------|------|
| 0:00–0:20 | Problem: merchant thinks in naira; customer holds random Solana tokens |
| 0:20–0:50 | Create ₦5,000 request → share link |
| 0:50–1:30 | Customer opens link → BONK example estimate + risk rows; **Data by CoinGecko API** footer |
| 1:30–2:10 | Thin pool / sparse data → estimate withheld; unknown ≠ safe |
| 2:10–2:40 | State settle is **not** built; live path fail-closes without Analyst key (optional `smoke:live` / live mode) |
| 2:40–3:00 | Recap: CoinGecko prices + guards the preview; Solana mint identity; no fake receipt |

---

## What is and is not built

- **Built:** shareable local-fiat request; phone-sized checkout; safety page; thin liquidity / missing-data handling; rational indicative pricing; CoinGecko live adapter (fail-closed); fixture route-min coverage QA; smoke:live evidence.
- **Not built:** wallet balances, Jupiter route, Actions/Blinks, signing, USDC settlement, confirmed receipt, public video, Earn form submit.

Product contract: [track 03](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check).

### Fixed-invoice route checks (fixture only)

Create a **USD 10.00** request, choose **BONK example**, run **Fixed-invoice route check**:

| Case | Expected USDC | Minimum USDC | Demo behavior |
| --- | ---: | ---: | --- |
| Minimum falls short | 10.03 | 9.98 | Possible underpayment, review disabled |
| Minimum covers the invoice | 10.08 | 10.00 | Review the example, no funds move |
| Minimum is unknown | n/a | unknown | Review disabled |

Models [Jupiter Swap V2 Order](https://developers.jup.ag/docs/api-reference/swap/order) ExactIn shape without calling Jupiter. Not proof of live routing.

### Preview freshness

Quotes never return after request expiry. Live estimates drop at the earliest invoice / FX / token-price deadline. Browser uses server-reported remaining time.
