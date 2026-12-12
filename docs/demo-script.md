# Tillcheck ≤3 min demo script (live)

Use https://tillcheck.vercel.app. Keep **Data by CoinGecko API** visible. Only say "paid" if **Check settlement** returns *Settled*.

| Time | Action | Say |
|------|--------|-----|
| 0:00–0:20 | Merchant page | Merchants in Accra price in cedis; customers hold random Solana tokens. |
| 0:20–0:50 | GHS 150, note, settlement wallet → **Create checkout link** | The invoice is locked to USDC at the live CoinGecko rate and signed into the link. Solana Pay QR is ready. |
| 0:50–1:30 | Open link → **Use BONK** → estimate | Live estimate + plain-language evidence. Sell restriction unverified by upstream is a caution, not a pass. |
| 1:30–2:05 | Live route guard → **Short by 3%** → blocked; **+2% buffer** → covers | Jupiter's guaranteed minimum after slippage must cover the invoice, or Tillcheck blocks it. |
| 2:05–2:30 | Paste USDC mint | Regulated issuer controls are disclosed, not hidden; no swap needed. |
| 2:30–3:00 | **Connect Solana wallet** → unsigned preview; **Check settlement** | You sign in your wallet; Tillcheck confirms settlement on-chain by reference. |

Demo mode (`DATA_MODE=demo`) still offers fixture tokens and the fixed-invoice route practice panel for offline takes.
