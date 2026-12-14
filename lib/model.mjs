export const CURRENCIES = ['USD', 'NGN', 'EUR', 'GBP', 'GHS'];
export const SOL = 'So11111111111111111111111111111111111111112';
export const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
/** Regulated, issuer-administered Solana stablecoins whose mint/freeze authority is a disclosed compliance control. */
export const REGULATED_STABLECOINS = Object.freeze({ [USDC]: 'Circle (USDC)', [USDT]: 'Tether (USDT)' });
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
  const { currency, amount, note = '', wallet = '' } = input ?? {};
  if (!CURRENCIES.includes(currency)) throw new InputError('Choose a supported currency.');
  if (typeof amount !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(amount))
    throw new InputError('Enter an amount with up to two decimal places.');
  const [whole, cents = ''] = amount.split('.');
  const minor = Number(whole) * 100 + Number(cents.padEnd(2, '0'));
  if (minor < 1 || minor > 100_000_000) throw new InputError('Enter a price from 0.01 to 1,000,000.');
  if (typeof note !== 'string' || note.length > 120) throw new InputError('Keep the note to 120 characters.');
  const payout = typeof wallet === 'string' ? wallet.trim() : '';
  if (payout && !isMint(payout)) throw new InputError('Enter a valid Solana wallet address for USDC settlement, or leave it empty.');
  const devnet = input?.cluster === 'devnet';
  if (devnet && !payout) throw new InputError('A Devnet rehearsal needs a settlement wallet to receive the devnet SOL.');
  const base = payout ? { minor, currency, note: note.trim(), wallet: payout } : { minor, currency, note: note.trim() };
  return devnet ? { ...base, cluster: 'devnet' } : base;
}
const states = new Map([['yes', true], ['no', false], [true, true], [false, false]]);
const metric = (x) => ((typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) && Number.isFinite(Number(x))) ? Number(x) : null;
// CoinGecko onchain prices can carry 40-50 fractional digits; keep 30 (truncating only lowers the price,
// which raises the token amount, so the merchant is never short-changed by the rounding).
function tidyDecimal(value) {
  if (typeof value !== 'string') return value;
  const m = /^(\d{1,24})\.(\d{31,})$/.exec(value.trim());
  return m ? m[1] + '.' + m[2].slice(0, 30) : value;
}
export function tokenEvidence(mint, info, price, priceFetchedAt = null) {
  const attributes = info.data?.attributes;
  if (attributes?.address !== mint) throw new InputError('Token info did not match this mint.', 502);
  const details = price.data?.attributes;
  const reserve = metric(details?.total_reserve_in_usd?.[mint]);
  const distribution = metric(attributes?.holders?.distribution_percentage?.top_10);
  const decimals = attributes.decimals;
  return {
    mint,
    name: typeof attributes.name === 'string' ? attributes.name.slice(0, 80) : 'Unknown token',
    symbol: typeof attributes.symbol === 'string' ? attributes.symbol.slice(0, 16) : 'Token',
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : null,
    tokenUsd: tidyDecimal(details?.token_prices?.[mint] ?? null),
    lastTradeAt: metric(details?.last_trade_timestamp?.[mint]),
    priceFetchedAt: Number.isFinite(priceFetchedAt) ? priceFetchedAt : null,
    reserve: reserve !== null && reserve >= 0 ? reserve : null,
    topTen: distribution !== null && distribution >= 0 && distribution <= 100 ? distribution : null,
    mintAuthority: states.get(attributes.mint_authority) ?? null,
    freezeAuthority: states.get(attributes.freeze_authority) ?? null,
    honeypot: states.get(attributes.is_honeypot) ?? null,
  };
}
export function classify(evidence) {
  const issuer = REGULATED_STABLECOINS[evidence.mint] ?? null;
  const price = metric(evidence.tokenUsd);
  const rows = [
    ['Price', price === null || price <= 0 ? 'block' : 'okay',
      price === null || price <= 0 ? 'No usable market price was reported for this token.' : 'A live market price was reported.'],
    ['Liquidity', evidence.reserve === null ? 'unknown' : evidence.reserve < 25_000 ? 'block' : 'okay',
      evidence.reserve === null ? 'No reserve estimate was available.' : evidence.reserve < 25_000 ? 'Not much liquidity. A trade could move the price sharply.' : 'The reported reserves clear this preview’s minimum. That does not establish a route.'],
    ['Freeze controls', evidence.freezeAuthority === null ? 'unknown' : evidence.freezeAuthority ? (issuer ? 'caution' : 'block') : 'okay',
      evidence.freezeAuthority === null ? 'Could not verify who can freeze balances.'
        : evidence.freezeAuthority ? (issuer ? `Regulated stablecoin issuer authority: ${issuer} can freeze balances as a disclosed compliance control.` : 'Someone can freeze this token’s balances.')
        : 'The data reports no active freeze authority.'],
    ['New supply', evidence.mintAuthority === null ? 'unknown' : evidence.mintAuthority ? 'caution' : 'okay',
      evidence.mintAuthority === null ? 'Could not verify who can issue more tokens.'
        : evidence.mintAuthority ? (issuer ? `Regulated stablecoin issuer authority: ${issuer} mints and redeems supply.` : 'Someone can still issue more tokens.')
        : 'The data reports no active mint authority.'],
    ['Holder concentration', evidence.topTen === null ? 'unknown' : evidence.topTen >= 90 ? 'block' : evidence.topTen >= 50 ? 'caution' : 'okay',
      evidence.topTen === null ? 'Holder distribution was unavailable.'
        : `The ten largest reported holders control ${evidence.topTen.toFixed(1)}% of supply.${evidence.topTen >= 90 ? ' That is extreme concentration.' : ''}`],
    ['Sell restrictions', evidence.honeypot === null ? 'caution' : evidence.honeypot ? 'block' : 'okay',
      evidence.honeypot === null ? 'Sell restriction unverified by upstream. CoinGecko did not report a honeypot flag for this token.'
        : evidence.honeypot ? 'The data flags possible sell restrictions.' : 'The data does not flag sell restrictions.'],
  ].map(([label, status, text]) => ({ label, status, text }));
  const state = ['block', 'unknown', 'caution', 'okay'].find(status => rows.some(row => row.status === status));
  return { state, rows, ...(issuer ? { regulatedIssuer: issuer } : {}) };
}
// Turn validated decimal strings (including JSON exponent notation) into exact rational values.
export function rational(value) {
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
  // Prefer CoinGecko's last trade time; when upstream omits it, date the price by when it was fetched (short window).
  const tokenLeg = evidence.lastTradeAt != null ? [evidence.lastTradeAt, 900]
    : evidence.priceFetchedAt != null ? [evidence.priceFetchedAt / 1000, 120] : [undefined, 0];
  const sources = [[fx?.last_updated_at, 600], tokenLeg];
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
  const locked = typeof payment.usdcAtomic === 'string' && /^[1-9][0-9]{0,18}$/.test(payment.usdcAtomic);
  if ((!locked && (!a || !b)) || !p || evidence.decimals === null)
    return { reason: 'Some pricing fields were unavailable. No estimate is shown.' };
  const usdNumerator = locked ? BigInt(payment.usdcAtomic) : BigInt(payment.minor) * b[0] * a[1];
  const usdDenominator = locked ? 1_000_000n : 100n * b[1] * a[0];
  const tokenUnits = roundedUp(usdNumerator * p[1] * 10n ** BigInt(evidence.decimals), usdDenominator * p[0]);
  if (tokenUnits.toString().length > 32) return { reason: 'The estimate is outside the supported range.' };
  const usdCents = (2n * usdNumerator * 100n + usdDenominator) / (2n * usdDenominator);
  return { token: fmtUnits(tokenUnits, evidence.decimals), tokenAtomic: tokenUnits.toString(), usd: (usdCents / 100n).toString() + '.' + (usdCents % 100n).toString().padStart(2,'0') };
}

/** Lock a fiat invoice to USDC atomic units (6 dp) at a CoinGecko SOL cross rate, rounding up so the merchant is never short. */
/** Devnet rehearsal: the invoice converted to lamports at the CoinGecko SOL price in the invoice currency (rounded up). */
export function requiredLamports(price, fx) {
  const a = rational(fx?.[price.currency.toLowerCase()]);
  if (!a) return null;
  const units = roundedUp(BigInt(price.minor) * a[1] * 1_000_000_000n, 100n * a[0]);
  return units > 0n && units.toString().length <= 19 ? units.toString() : null;
}
export function requiredUsdcAtomic(price, fx) {
  const a = rational(fx?.[price.currency.toLowerCase()]);
  const b = rational(fx?.usd);
  if (!a || !b) return null;
  const n = BigInt(price.minor) * b[0] * a[1] * 1_000_000n;
  const d = 100n * b[1] * a[0];
  const units = roundedUp(n, d);
  return units > 0n && units.toString().length <= 19 ? units.toString() : null;
}
