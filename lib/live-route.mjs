// Live swap-route guard: does the route's guaranteed minimum output cover the USDC invoice?
import { InputError, fmtUnits, USDC } from './model.mjs';
import { evaluateRoute } from './route-review.mjs';

export const JUPITER_QUOTE_URL = 'https://lite-api.jup.ag/swap/v1/quote';
export const ROUTE_SLIPPAGE_BPS = 50;
export const LIVE_ROUTE_TTL = 30_000;
/** Payer-chosen input sizes relative to the indicative estimate (basis points). Negative = deliberate short-pay test. */
export const ROUTE_BUFFERS = Object.freeze({ '200': 'Estimate + 2% buffer', '0': 'Exact market estimate', '-300': 'Short by 3% (underpay test)' });

export function bufferedInput(tokenAtomic, bufferBps) {
  const units = BigInt(tokenAtomic);
  const scaled = units * BigInt(10_000 + bufferBps);
  return ((scaled + 9_999n) / 10_000n).toString();
}

export async function jupiterQuote({ fetcher = fetch, inputMint, amount, slippageBps = ROUTE_SLIPPAGE_BPS }) {
  const q = new URLSearchParams({ inputMint, outputMint: USDC, amount, slippageBps: String(slippageBps), swapMode: 'ExactIn', restrictIntermediateTokens: 'true' });
  const res = await fetcher(JUPITER_QUOTE_URL + '?' + q, { signal: AbortSignal.timeout(6_000), redirect: 'error', headers: { accept: 'application/json' } });
  if (!res.ok) throw new InputError('Jupiter quote unavailable (HTTP ' + res.status + ').', 503);
  const body = await res.json();
  if (!body || typeof body !== 'object') throw new InputError('Jupiter returned an unreadable quote.', 502);
  return body;
}

/**
 * Build the invoice snapshot, fetch a live ExactIn route and evaluate its minimum output.
 * Never fabricates a route: if Jupiter is unavailable the result is 'unknown' with a CoinGecko-rate reference only.
 */
export async function liveRouteReview({ payment, mint, quote, bufferBps, now, fetcher }) {
  const due = payment.usdcAtomic;
  if (!due) return { state: 'unknown', reviewAllowed: false, reason: 'This request has no locked USDC amount. Ask the merchant for a new link.' };
  if (mint === USDC) {
    return { state: 'direct', reviewAllowed: true, requiredUsdcAtomic: due, source: 'none',
      reason: 'Paying in USDC needs no swap. Send exactly the invoice amount with the Solana Pay QR.' };
  }
  if (!quote?.tokenAtomic) return { state: 'unknown', reviewAllowed: false, reason: quote?.reason ?? 'No live estimate is available for this token, so no route was requested.' };
  const inAmount = bufferedInput(quote.tokenAtomic, bufferBps);
  const invoice = {
    invoiceId: payment.id, currency: payment.currency, fiatMinor: payment.minor, invoiceExpiresAt: payment.expiresAt,
    inputMint: mint, outputMint: USDC, inAmount, requiredUsdcAtomic: due,
  };
  let route;
  try {
    route = await jupiterQuote({ fetcher, inputMint: mint, amount: inAmount });
  } catch (error) {
    return { state: 'unknown', reviewAllowed: false, requiredUsdcAtomic: due, inAmount, source: 'coingecko-rate',
      reason: 'Live route unavailable (' + (error instanceof InputError ? error.message : 'Jupiter did not respond') + '). '
        + 'CoinGecko-rate estimate only: about ' + quote.token + ' needed. Without a route minimum, settlement stays blocked.' };
  }
  if (route.inputMint !== mint || route.outputMint !== USDC || route.inAmount !== inAmount) {
    return { state: 'unknown', reviewAllowed: false, requiredUsdcAtomic: due, inAmount, source: 'jupiter',
      reason: 'The live route did not match this token, USDC, or the exact input amount.' };
  }
  const candidate = { ...invoice, swapMode: route.swapMode, outAmount: route.outAmount, otherAmountThreshold: route.otherAmountThreshold,
    expiresAt: Math.min(payment.expiresAt, now + LIVE_ROUTE_TTL) };
  const result = evaluateRoute(invoice, candidate, now);
  const hops = Array.isArray(route.routePlan) ? route.routePlan.map(step => step?.swapInfo?.label).filter(l => typeof l === 'string').slice(0, 4) : [];
  const base = { ...result, inAmount, source: 'jupiter', slippageBps: route.slippageBps ?? ROUTE_SLIPPAGE_BPS, hops,
    priceImpactPct: typeof route.priceImpactPct === 'string' ? route.priceImpactPct : null, validForMs: result.expiresAt ? result.expiresAt - now : 0 };
  if (result.state === 'underpayment') {
    return { ...base, reason: 'Blocked: possible underpayment. The route’s guaranteed minimum (' + fmtUnits(BigInt(result.minimumUsdcAtomic), 6)
      + ' USDC after slippage) is below the invoice (' + fmtUnits(BigInt(due), 6) + ' USDC).' };
  }
  if (result.state === 'covers') {
    return { ...base, reason: 'The live route’s guaranteed minimum covers the invoice. Not paid until the USDC transfer is confirmed on Solana.' };
  }
  return base;
}
