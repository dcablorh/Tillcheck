# Tillcheck ≤3 min demo script (live)

## 60-second judging cut

| Time | What to say and show |
|---|---|
| 0–10 seconds | A shop can price in cedis while a customer holds a different Solana token. The merchant still needs to receive the full amount. |
| 10–40 seconds | Create a GHS request, reopen the signed link and read the USDC amount. Preview a token and select the short route to trigger the guard. |
| 40–60 seconds | Read the route minimum and invoice amount out loud. Show the payment state separately so a quote or invoice cannot be mistaken for settlement. |

**If the live demo is down:** Use the saved checkout and route guard captures. The checked result is a blocked underpayment preview, without a payment broadcast.

Use https://tillcheck.vercel.app. Keep **Data by CoinGecko API** visible. Only say "paid" when the page shows the **Paid · receipt** box or **Check payment status** returns *Settled*. The full re-recorded wallet-payment shot list is kept with the project notes; the Phantom steps are: **1. Connect wallet**, **2. Pay**, approve in Phantom, then the receipt.

| Time | Action | Say |
|------|--------|-----|
| 0:00–0:20 | Merchant page | Merchants in Accra price in cedis; customers hold random Solana tokens. |
| 0:20–0:50 | GHS 150, note, settlement wallet → **Create checkout link** | The invoice is locked to USDC at the live CoinGecko rate and signed into the link. Solana Pay QR is ready. |
| 0:50–1:30 | Open link → **Use BONK** → estimate | Live estimate + plain-language evidence. Sell restriction unverified by upstream is a caution, not a pass. |
| 1:30–2:05 | Live route guard → **Short by 3%** → blocked; **+2% buffer** → covers | Jupiter's guaranteed minimum after slippage must cover the invoice, or Tillcheck blocks it. |
| 2:05–2:30 | Paste USDC mint | Regulated issuer controls are disclosed, not hidden; no swap needed. |
| 2:30–3:00 | **1. Connect wallet** → **2. Pay** → approve in Phantom → receipt | You sign in your own wallet; Tillform confirms settlement on-chain by reference and shows a receipt. |

Demo mode (`DATA_MODE=demo`) still offers fixture tokens and the fixed-invoice route practice panel for offline takes.
