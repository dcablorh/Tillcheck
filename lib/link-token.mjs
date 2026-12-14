// Stateless, tamper-evident checkout links.
// A merchant request is encoded as base64url(JSON) and signed with HMAC-SHA256, so any
// serverless instance can open /pay/<token> without shared memory or a database.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CURRENCIES, InputError, isMint } from './model.mjs';

export const LINK_TTL_MS = 24 * 3600 * 1000;
const TOKEN = /^([A-Za-z0-9_-]{16,900})\.([A-Za-z0-9_-]{22})$/;

/** Resolve the signing secret: explicit env secret, else a deterministic value derived server-side. */
export function resolveLinkSecret({ secret, key } = {}) {
  const explicit = typeof secret === 'string' ? secret.trim() : '';
  if (explicit.length >= 16) return explicit;
  const apiKey = typeof key === 'string' ? key.trim() : '';
  // Derived (never the key itself), so links survive cold starts on every instance.
  return createHash('sha256').update('tillcheck-link-v1|' + (apiKey || 'local-demo-only')).digest('hex');
}
const mac = (secret, body) => createHmac('sha256', secret).update(body).digest().subarray(0, 16).toString('base64url');

export function signPayment(price, { secret, now = Date.now(), usdcAtomic = null, lamports = null, fxAt = null, nonce } = {}) {
  const issued = Math.floor(now / 1000);
  const payload = {
    v: 1, c: price.currency, m: price.minor, n: price.note || undefined, w: price.wallet || undefined,
    u: usdcAtomic ?? undefined, f: fxAt ?? undefined,
    d: price.cluster === 'devnet' ? 1 : undefined, l: price.cluster === 'devnet' ? (lamports ?? undefined) : undefined,
    i: issued, e: issued + LINK_TTL_MS / 1000, k: nonce ?? randomBytes(6).toString('base64url'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + mac(secret, body);
}

/** Verify a token and return the payment it describes, or throw a 404 InputError. */
export function openPayment(token, { secret, now = Date.now() } = {}) {
  const match = TOKEN.exec(typeof token === 'string' ? token : '');
  if (!match) throw new InputError('This request link is invalid. Ask the merchant for a new one.', 404);
  const expected = Buffer.from(mac(secret, match[1]));
  const given = Buffer.from(match[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new InputError('This request link is invalid or was altered. Ask the merchant for a new one.', 404);
  }
  let p;
  try { p = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8')); } catch { p = null; }
  if (!p || p.v !== 1 || !CURRENCIES.includes(p.c) || !Number.isSafeInteger(p.m) || p.m < 1
      || !Number.isSafeInteger(p.e) || (p.w !== undefined && !isMint(p.w))
      || (p.u !== undefined && !/^[1-9][0-9]{0,18}$/.test(p.u))
      || (p.d !== undefined && (p.d !== 1 || p.w === undefined))
      || (p.l !== undefined && (p.d !== 1 || !/^[1-9][0-9]{0,18}$/.test(p.l)))) {
    throw new InputError('This request link is invalid. Ask the merchant for a new one.', 404);
  }
  const expiresAt = p.e * 1000;
  if (expiresAt <= now) throw new InputError('This request expired or does not exist. Ask the merchant for a new one.', 404);
  return {
    id: token, minor: p.m, currency: p.c, note: typeof p.n === 'string' ? p.n : '',
    wallet: p.w ?? null, usdcAtomic: p.u ?? null, fxAt: p.f ?? null,
    cluster: p.d === 1 ? 'devnet' : 'mainnet-beta', lamports: p.l ?? null,
    createdAt: new Date(p.i * 1000).toISOString(), expiresAt,
  };
}
