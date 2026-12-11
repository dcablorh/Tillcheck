# Tillcheck
**Long Tail · Consumer Apps · Local development preview**

Give a customer a price in your currency, then let them inspect a Solana-token estimate and see reported token risks before they make a decision. This is an independent web product, not Porps or the Seeker entry.

## Run

Node 22 or later. The prototype is a dependency-free browser UI and a server-side Node HTTP app. No wallet or API key is needed for the default demo.

```sh
npm start
# Open http://127.0.0.1:3103
npm test
npm run smoke:live   # fail-closed without COINGECKO_API_KEY; writes artifacts/live-smoke/
```

Use **Create preview link** for the default ₦5,000 booking, open the checkout preview, and select **BONK example**. The demo computes a **125,000 BONK** indicative estimate. Choose **Thin pool example** to see why an estimate can be withheld, or **Sparse data example** to see how missing evidence is handled. All figures and token implications in demo mode are invented test fixtures. A copy of the link works from another browser that can reach the same running app; localhost is only reachable on the same device.

## CoinGecko and Solana

Copy `.env.example` to `.env`, set `DATA_MODE=live`, and supply a CoinGecko Pro/Analyst key with the required endpoint access. Keep the key in `.env` or a server secret store. Optional `COINGECKO_BASE_URL` must be an allowlisted CoinGecko root (`pro-api` default; `api.coingecko.com` also allowed). The app does not return the key or replace failed live responses with fixture values. `GET /api/config` reports `hasCoinGeckoKey` only.

- [Simple Price](https://docs.coingecko.com/reference/simple-price): same-anchor SOL prices in USD and the selected fiat produce **implied**, not bank-executable, FX. Merchant prices support NGN, USD, EUR, GBP, and GHS.
- [Onchain Token Price](https://docs.coingecko.com/reference/onchain-simple-price): supplies price, aggregate reported reserves and, when available, last-trade time for the requested Solana token.
- [Token Info](https://docs.coingecko.com/reference/token-info-contract-address): checks controls and reported holder concentration for the same full mint. A structurally valid Solana address still needs provider evidence; it is not automatically an SPL mint.
- Live results cite endpoint plus retrieval time. Estimates are withheld when timestamps are stale/missing or any required safety evidence is unknown or blocked. Even “No major flags in this check” does not mean a token is safe or routable. Rules are prototype policy, not a risk certification.
- The adapter was tested against documented response shapes with mocked responses, including upstream rate limits. **No authenticated provider request has been verified.**

## What is and is not built

- **Built:** shareable request with local fiat price; phone-sized customer preview; independent risk page; conservative thin liquidity and missing data handling; rational decimal arithmetic for indicative pricing; CoinGecko adapter with request-time citations, 30-second cache and concurrency limit.
- **Not built:** wallet balances, Jupiter executable quote or routing, Solana Actions/Blinks, wallet signing, funds transfer, merchant USDC settlement, confirmed receipt, hosted URL or video. There is no transaction endpoint or fake receipt. Aggregate reserves are not proof of execution, and the estimate omits network fees and slippage.
- Uses memory storage with a 24-hour TTL. Links disappear on server restart and notes are visible to anyone with the link. The prototype binds to loopback by default; add durable storage, authorization and production quota controls before making it public.

See [the short walkthrough](docs/demo-script.md) for the current preview. Product requirements: [track 03](https://github.com/RicheySon/ideas/tree/9e24dd4f56162eb106230d18ebe5fa57dfd7eab8/tracks/03-consumer-pay-and-check).

## Fixed-invoice route checks (fixture only)

For a separate example from the market estimate, create a **USD 10.00** request, choose **BONK example**, and run the **Fixed-invoice route check**. The three fixtures are:

| Case | Expected USDC | Minimum USDC | Demo behavior |
| --- | ---: | ---: | --- |
| Minimum falls short | 10.03 | 9.98 | Possible underpayment, review disabled |
| Minimum covers the invoice | 10.08 | 10.00 | Review the example, no funds move |
| Minimum is unknown | n/a | unknown | Review disabled |

[Jupiter Swap V2 Order documentation](https://developers.jup.ag/docs/api-reference/swap/order) describes an ExactIn order, with separate expected output and slippage-adjusted minimum output (`otherAmountThreshold`). Tillcheck models that shape without calling Jupiter. It compares whole USDC atomic units (6 decimals). It does not use rounded display numbers, the indicative CoinGecko market estimate, or the expected output to decide coverage. An unverified, expired, malformed, mismatched, or incomplete route cannot be reviewed. The fixture binds the USD price snapshot, request ID and expiry, BONK input mint, USDC output mint, and exact input units. Cases expire after 30 seconds or at the invoice expiry, whichever comes first; changing token or practice route removes the earlier result. A review never implies a payment, actual routing, or settlement, and there is no live-mode route endpoint. These checks are local fixture QA, not proof of eligibility or an executable quote.

### Preview freshness

Quotes are never returned after the request expires, including across an in-flight pricing lookup. An indicative market estimate is removed at the earliest invoice, FX, or token-price expiration; token observations remain visible as observations. Refreshing obtains a new estimate only if the payment request is still active. The browser uses time remaining from the server rather than assuming its local clock matches the server. Display copy does not round a positive sub-cent USD estimate down to “USD 0.00.”

### Interface and motion

Merchant, checkout, token safety, fixed-invoice review, and recovery screens share a warm paper/coral palette and an editorial hierarchy. The checkout keeps the merchant’s fiat amount and customer token estimate distinct; route results label insufficient, unknown, covered or expired without treating any as settlement.

The three-dot wave only appears while its task is actually pending (configuration, link creation, copy, token lookup, or route check). Business states are legible without motion. Control feedback uses 180 ms and 2 px, new panels use 240 ms and 6 px, and the wait motif moves 4 px. Reduced-motion preference removes animations and transitions while preserving all status text, focus and functions.
