import { BONK, isMint } from './model.mjs';
export const OUTPUT_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const DEMO_TTL = 30_000;
export const ROUTE_CASES = Object.freeze(['short', 'covers', 'unknown']);
// This prototype uses a fixed price, not an FX conversion, to keep the invoice target independent from market estimates.
export function fixtureInvoice(payment, mint) {
  if (payment.currency !== 'USD' || payment.minor !== 1000 || mint !== 'demo-bonk') return null;
  return {
    invoiceId: payment.id, currency: payment.currency, fiatMinor: payment.minor, invoiceExpiresAt: payment.expiresAt,
    inputMint: BONK, outputMint: OUTPUT_USDC, inAmount: '40000000000', requiredUsdcAtomic: '10000000',
  };
}
const raw = value => {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value)) return null;
  const units = BigInt(value);
  return units <= 18_446_744_073_709_551_615n ? units : null;
};
const unknown = reason => ({ state: 'unknown', reviewAllowed: false, reason });
const identityFields = ['invoiceId', 'currency', 'fiatMinor', 'invoiceExpiresAt', 'inputMint', 'outputMint', 'inAmount', 'requiredUsdcAtomic'];
export function evaluateRoute(invoice, candidate, now = Date.now()) {
  if (!invoice || !candidate) return unknown('No route could be verified for this invoice and token.');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(invoice.invoiceExpiresAt)
      || !Number.isSafeInteger(candidate.expiresAt) || candidate.expiresAt > invoice.invoiceExpiresAt
      || candidate.expiresAt <= now) return unknown('The example route expired or has no usable expiry.');
  if (typeof invoice.invoiceId !== 'string' || !invoice.invoiceId || typeof invoice.currency !== 'string'
      || !Number.isSafeInteger(invoice.fiatMinor) || invoice.fiatMinor < 1 || !isMint(invoice.inputMint) || invoice.outputMint !== OUTPUT_USDC || !raw(invoice.inAmount)
      || !identityFields.every(field => Object.hasOwn(invoice, field) && invoice[field] === candidate[field])
      || candidate.swapMode !== 'ExactIn') return unknown('The route did not match the invoice, selected token, or exact input amount.');
  const due = raw(invoice.requiredUsdcAtomic);
  const expected = raw(candidate.outAmount);
  const minimum = raw(candidate.otherAmountThreshold);
  if (!due || !expected || !minimum || minimum > expected) return unknown('The minimum output could not be verified.');
  const amounts = { requiredUsdcAtomic:due.toString(), expectedUsdcAtomic:expected.toString(), minimumUsdcAtomic:minimum.toString() };
  if (minimum < due) {
    return { state:'underpayment', reviewAllowed:false, ...amounts, expiresAt:candidate.expiresAt,
      reason:'Possible underpayment. The minimum output is below the invoice amount.' };
  }
  return { state:'covers', reviewAllowed:true, ...amounts, expiresAt:candidate.expiresAt,
    reason:'The simulated minimum covers the invoice. This is not settlement.' };
}
export function reviewExample(payment, mint, scenario, now = Date.now()) {
  const current = fixtureInvoice(payment, mint);
  if (!current) return unknown('This practice route is only available for a USD 10.00 invoice using the BONK example.');
  if (!ROUTE_CASES.includes(scenario)) return unknown('Select a supported fixture.');
  const data = { short: ['10030000','9980000'], covers: ['10080000','10000000'], unknown: ['10030000',null] }[scenario];
  const candidate = { ...current, swapMode:'ExactIn', outAmount:data[0], otherAmountThreshold:data[1], expiresAt:Math.min(current.invoiceExpiresAt, now + DEMO_TTL) };
  return evaluateRoute(current, candidate, now);
}
