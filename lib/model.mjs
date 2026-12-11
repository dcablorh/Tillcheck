export const CURRENCIES = ['USD', 'NGN', 'EUR', 'GBP', 'GHS'];
export const SOL = 'So11111111111111111111111111111111111111112';
export const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const fmtUnits = (value, places) => {
  const s = value.toString().padStart(places + 1, '0');
  return places ? (s.slice(0, -places) + '.' + s.slice(-places)).replace(/\.?0+$/, '') : s;
};
export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function isMint(value) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return false;
  let number = 0n;
  for (const ch of value) {
    const n = BASE58.indexOf(ch);
    if (n < 0) return false;
    number = number * 58n + BigInt(n);
  }
  const prefixZeros = value.match(/^1*/)[0].length;
  const otherBytes = number === 0n ? 0 : Math.ceil(number.toString(16).length / 2);
  return prefixZeros + otherBytes === 32;
}
export function merchantPrice(input) {
  const { currency, amount, note = '' } = input ?? {};
  if (!CURRENCIES.includes(currency)) throw new InputError('Choose a supported currency.');
  if (typeof amount !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(amount))
    throw new InputError('Enter an amount with up to two decimal places.');
  const [whole, cents = ''] = amount.split('.');
  const minor = Number(whole) * 100 + Number(cents.padEnd(2, '0'));
  if (minor < 1 || minor > 100_000_000) throw new InputError('Enter a price from 0.01 to 1,000,000.');
  if (typeof note !== 'string' || note.length > 120) throw new InputError('Keep the note to 120 characters.');
  return { minor, currency, note: note.trim() };
}
const states = new Map([['yes', true], ['no', false], [true, true], [false, false]]);
const metric = (x) => ((typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) && Number.isFinite(Number(x))) ? Number(x) : null;
export function tokenEvidence(mint, info, price) {
  const attributes = info.data?.attributes;
  if (attributes?.address !== mint) throw new InputError('Token info did not match this mint.', 502);
  const details = price.data?.attributes;
  const reserve = metric(details?.total_reserve_in_usd?.[mint]);
  const distribution = metric(attributes?.holders?.distribution_percentage?.top_10);
  const decimals = attributes.decimals;
  return {
    name: typeof attributes.name === 'string' ? attributes.name.slice(0, 80) : 'Unknown token',
    symbol: typeof attributes.symbol === 'string' ? attributes.symbol.slice(0, 16) : 'Token',
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : null,
    tokenUsd: details?.token_prices?.[mint] ?? null,
    lastTradeAt: metric(details?.last_trade_timestamp?.[mint]),
    reserve: reserve !== null && reserve >= 0 ? reserve : null,
    topTen: distribution !== null && distribution >= 0 && distribution <= 100 ? distribution : null,
    mintAuthority: states.get(attributes.mint_authority) ?? null,
    freezeAuthority: states.get(attributes.freeze_authority) ?? null,
    honeypot: states.get(attributes.is_honeypot) ?? null,
  };
}
export function classify(evidence) {
  const rows = [
    ['Liquidity', evidence.reserve === null ? 'unknown' : evidence.reserve < 25_000 ? 'block' : 'okay',
      evidence.reserve === null ? 'No reserve estimate was available.' : evidence.reserve < 25_000 ? 'Not much liquidity. A trade could move the price sharply.' : 'The reported reserves clear this preview’s minimum. That does not establish a route.'],
    ['Freeze controls', evidence.freezeAuthority === null ? 'unknown' : evidence.freezeAuthority ? 'block' : 'okay',
      evidence.freezeAuthority === null ? 'Could not verify who can freeze balances.' : evidence.freezeAuthority ? 'Someone can freeze this token’s balances.' : 'The data reports no active freeze authority.'],
    ['New supply', evidence.mintAuthority === null ? 'unknown' : evidence.mintAuthority ? 'caution' : 'okay',
      evidence.mintAuthority === null ? 'Could not verify who can issue more tokens.' : evidence.mintAuthority ? 'Someone can still issue more tokens.' : 'The data reports no active mint authority.'],
    ['Holder concentration', evidence.topTen === null ? 'unknown' : evidence.topTen >= 50 ? 'caution' : 'okay',
      evidence.topTen === null ? 'Holder distribution was unavailable.' : `The ten largest reported holders control ${evidence.topTen.toFixed(1)}% of supply.`],
    ['Sell restrictions', evidence.honeypot === null ? 'unknown' : evidence.honeypot ? 'block' : 'okay',
      evidence.honeypot === null ? 'Could not verify sell restrictions.' : evidence.honeypot ? 'The data flags possible sell restrictions.' : 'The data does not flag sell restrictions.'],
  ].map(([label, status, text]) => ({ label, status, text }));
  const state = ['block', 'unknown', 'caution', 'okay'].find(status => rows.some(row => row.status === status));
  return { state, rows };
}
// Turn validated decimal strings (including JSON exponent notation) into exact rational values.
function rational(value) {
  if (!(typeof value === 'number' || typeof value === 'string')) return null;
  const m = String(value).match(/^(\d{1,24})(?:\.(\d{1,30}))?(?:e([+-]?\d{1,2}))?$/i);
  if (!m) return null;
  const fraction = m[2] ?? '';
  const shift = Number(m[3] ?? 0) - fraction.length;
  const numerator = BigInt(m[1] + fraction);
  if (!numerator || Math.abs(shift) > 36) return null;
  return shift >= 0 ? [numerator * 10n ** BigInt(shift), 1n] : [numerator, 10n ** BigInt(-shift)];
}
const roundedUp = (n, d) => (n + d - 1n) / d;
export function livePriceValidUntil(fx, evidence, now) {
  const sources = [[fx?.last_updated_at, 600], [evidence.lastTradeAt, 900]];
  if (!Number.isFinite(now) || sources.some(([t]) =>
      !(typeof t === 'number' || typeof t === 'string' && /^\d+(?:\.\d+)?$/.test(t))
      || !Number.isFinite(Number(t)) || Number(t) <= 0 || Number(t) * 1000 - now > 60_000)) return null;
  const limit = Math.min(...sources.map(([t, maxAge]) => (Number(t) + maxAge) * 1000));
  return limit > now ? limit : null;
}
export function indicativeQuote(payment, fx, evidence, safety, { live, now = Date.now() } = {}) {
  if (!['okay', 'caution'].includes(safety.state))
    return { reason: safety.state === 'block' ? 'The safety check flagged a risk. No estimate is shown.' : 'The safety check is incomplete. No estimate is shown.' };
  const a = rational(fx?.[payment.currency.toLowerCase()]);
  const b = rational(fx?.usd);
  const p = rational(evidence.tokenUsd);
  if (live && livePriceValidUntil(fx, evidence, now) === null) {
    return { reason: 'The price is stale or cannot be dated. Try again later.' };
  }
  if (!a || !b || !p || evidence.decimals === null)
    return { reason: 'Some pricing fields were unavailable. No estimate is shown.' };
  const usdNumerator = BigInt(payment.minor) * b[0] * a[1];
  const usdDenominator = 100n * b[1] * a[0];
  const tokenUnits = roundedUp(usdNumerator * p[1] * 10n ** BigInt(evidence.decimals), usdDenominator * p[0]);
  if (tokenUnits.toString().length > 32) return { reason: 'The estimate is outside the supported range.' };
  const usdCents = (2n * usdNumerator * 100n + usdDenominator) / (2n * usdDenominator);
  return { token: fmtUnits(tokenUnits, evidence.decimals), usd: (usdCents / 100n).toString() + '.' + (usdCents % 100n).toString().padStart(2,'0') };
}
