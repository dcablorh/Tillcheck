# Tillcheck ≤3 min demo script (fail-closed)

Judge-facing storyboard. **Do not claim settlement.** Demo figures are fixtures unless a live Analyst key is bound and citations show on camera.

## Primary path (demo fixtures, ~2:40)

| Time | Action | Say |
|------|--------|-----|
| **0:00–0:20** | Merchant page | Merchants price in naira; customers hold random Solana tokens. Tillcheck quotes and warns before anyone pays. |
| **0:20–0:50** | Amount 5000 NGN, note “Studio booking” → **Create preview link** → open checkout | Shareable local-fiat request. No wallet yet. |
| **0:50–1:30** | **BONK example** → Preview token estimate | Indicative amount + plain-language risk rows. Footer: **Data by CoinGecko API**. This is not an executable swap. |
| **1:30–2:00** | Switch to **Thin pool** → run check | Prior estimate clears; thin liquidity + freeze control → estimate withheld. |
| **2:00–2:20** | Open **Token safety** → **Sparse data** | Unknown evidence is neither “safe” nor a guaranteed honeypot. |
| **2:20–2:40** | Stay on preview (no Pay button that settles) | Settlement (Jupiter + merchant USDC) is **not built** in this build. No fake receipt. |
| **2:40–3:00** | Optional: `DATA_MODE=live` without key, or show `npm run smoke:live` summary | Live mode **fail-closes** without `COINGECKO_API_KEY` — no invented scores or quotes. |

## Optional: fixture route minimum (~30s, separate take)

1. New **USD 10.00** request → **BONK example**.
2. **Fixed-invoice route check** → **Minimum falls short** → review disabled.
3. Switch to **Minimum covers the invoice** → local review only; still no funds move.

## Optional: live adapter (only if key is bound)

1. `.env`: `DATA_MODE=live` + server-side `COINGECKO_API_KEY`.
2. `npm run smoke:live` → `liveCheckoutFetched: true` with cites.
3. On camera: NGN request → BONK mint → citations with endpoint + fetch time → withhold estimate if stale/partial.

If the key is deferred (current default), **skip live quote claims** and end on fail-closed honesty.
