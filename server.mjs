import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CURRENCIES, InputError, merchantPrice, isMint, classify, indicativeQuote, livePriceValidUntil } from './lib/model.mjs';
import {
  DEFAULT_COINGECKO_BASE_URL,
  fixtureSymbols,
  LIVE_ALLOWLIST,
  makeData,
  resolveCoinGeckoBaseUrl,
  sampleTokens,
} from './lib/data.mjs';
import { reviewExample, ROUTE_CASES } from './lib/route-review.mjs';

const assets = new Map([
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);
const paymentPath = /^\/pay\/[0-9a-f-]{36}$/;
const apiPaymentPath = /^\/api\/payments\/([0-9a-f-]{36})(?:\/(quote|route-review))?$/;
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
};

/** Status for smoke/UI — never includes the secret. */
export function liveStatus(env = process.env) {
  const key = typeof env.COINGECKO_API_KEY === 'string' ? env.COINGECKO_API_KEY.trim() : '';
  let baseUrl = DEFAULT_COINGECKO_BASE_URL;
  let baseOk = true;
  try {
    baseUrl = resolveCoinGeckoBaseUrl(env.COINGECKO_BASE_URL || DEFAULT_COINGECKO_BASE_URL);
  } catch {
    baseOk = false;
  }
  return {
    mode: env.DATA_MODE === 'live' ? 'live' : 'demo',
    hasCoinGeckoKey: Boolean(key),
    baseOk,
    coingeckoHost: baseOk ? new URL(baseUrl).host : null,
    allowlist: LIVE_ALLOWLIST.map(({ mint, symbol, label }) => ({ mint, symbol, label })),
  };
}

async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new InputError('Send JSON.', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 2048) chunks.push(chunk);
  }
  if (size > 2048) throw new InputError('Request too large.', 413);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new InputError('Invalid request.'); }
}
export function buildServer({ mode = 'demo', key, baseUrl = DEFAULT_COINGECKO_BASE_URL, now = Date.now, fetcher } = {}) {
  if (!['live', 'demo'].includes(mode)) throw new Error('Use DATA_MODE=demo or DATA_MODE=live.');
  const resolvedBase = resolveCoinGeckoBaseUrl(baseUrl);
  const apiKey = typeof key === 'string' ? key.trim() : '';
  const requests = new Map();
  const rate = new Map();
  const getEvidence = makeData({ mode, key: apiKey || undefined, baseUrl: resolvedBase, now, fetcher });
  const live = mode === 'live';
  const hasCoinGeckoKey = Boolean(apiKey);
  const ttl = 24 * 3600 * 1000;
  const clock = () => new Date(now()).toISOString();
  return createServer(async (req, res) => {
    function reply(status, value, type = 'application/json; charset=utf-8') {
      res.writeHead(status, { ...headers, 'content-type': type });
      res.end(type.startsWith('application/json') ? JSON.stringify(value) : value);
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname: path } = url;
      const method = req.method;
      if (path.startsWith('/api/')) {
        const ip = req.socket.remoteAddress ?? 'local';
        if (rate.size >= 1000) rate.delete(rate.keys().next().value);
        const window = rate.get(ip) ?? { count: 0, expires: 0 };
        if (window.expires <= now()) { window.count = 0; window.expires = now() + 60_000; }
        window.count++;
        rate.set(ip, window);
        if (window.count > 100) throw new InputError('Too many requests. Try again shortly.', 429);
      }
      if (method === 'GET' && path === '/api/config') {
        return reply(200, {
          mode,
          currencies: CURRENCIES,
          samples: sampleTokens(mode),
          hasCoinGeckoKey: live ? hasCoinGeckoKey : false,
          coingeckoHost: live ? new URL(resolvedBase).host : null,
          allowlist: live ? LIVE_ALLOWLIST.map(({ mint, symbol, label }) => ({ mint, symbol, label })) : [],
        });
      }
      if (method === 'POST' && path === '/api/payments') {
        const price = merchantPrice(await body(req));
        for (const [id, item] of requests) if (item.expiresAt <= now()) requests.delete(id);
        if (requests.size >= 5000) throw new InputError('The demo has reached its request limit.', 503);
        const id = randomUUID();
        const item = { ...price, id, createdAt: clock(), expiresAt: now() + ttl };
        requests.set(id, item);
        return reply(201, item);
      }
      const paymentMatch = apiPaymentPath.exec(path);
      if (method === 'GET' && paymentMatch && !paymentMatch[2]) {
        const item = requests.get(paymentMatch[1]);
        if (!item || item.expiresAt <= now()) throw new InputError('This request expired or does not exist. Ask the merchant for a new one.', 404);
        return reply(200, item);
      }
      if (method === 'GET' && paymentMatch?.[2] === 'route-review' && !live) {
        const item = requests.get(paymentMatch[1]);
        const at = now();
        if (!item || item.expiresAt <= at) throw new InputError('This request expired or does not exist.', 404);
        const mint = url.searchParams.get('mint');
        const scenario = url.searchParams.get('scenario');
        if (!fixtureSymbols.has(mint) || !ROUTE_CASES.includes(scenario)) throw new InputError('Choose an example token and practice route.');
        const result = reviewExample(item, mint, scenario, at);
        return reply(200, { ...result, mode:'fixture', validForMs:result.expiresAt ? result.expiresAt - at : 0 });
      }
      if (method === 'GET' && (path === '/api/safety' || paymentMatch?.[2] === 'quote')) {
        const payment = paymentMatch ? requests.get(paymentMatch[1]) : null;
        if (paymentMatch && (!payment || payment.expiresAt <= now())) throw new InputError('This request expired or does not exist.', 404);
        const mint = url.searchParams.get('mint')?.trim() ?? '';
        if (live ? !isMint(mint) : !fixtureSymbols.has(mint)) {
          throw new InputError(live ? 'Enter a valid Solana mint address.' : 'Choose an example token. Demo mode does not look up real mints.');
        }
        const { evidence, fx, cites } = await getEvidence(mint, !!payment);
        const checkedAt = now();
        if (payment && payment.expiresAt <= checkedAt) {
          throw new InputError('This request expired while checking the token. Ask the merchant for a new one.', 404);
        }
        const safety = classify(evidence);
        const quote = payment ? indicativeQuote(payment, fx, evidence, safety, { live, now: checkedAt }) : null;
        let quoteValidForMs = 0;
        if (quote?.token) {
          const freshnessLimit = live ? livePriceValidUntil(fx, evidence, checkedAt) : payment.expiresAt;
          quoteValidForMs = Math.max(0, Math.floor(Math.min(payment.expiresAt, freshnessLimit) - checkedAt));
        }
        return reply(200, {
          mode, mint, checkedAt: new Date(checkedAt).toISOString(), name: evidence.name, symbol: evidence.symbol, safety, cites,
          ...(quote ? { quote, quoteValidForMs } : {}),
        });
      }
      if (method === 'GET' && (path === '/' || path === '/safety' || paymentPath.test(path) || assets.has(path))) {
        const [file, type] = assets.get(path) ?? ['index.html', 'text/html; charset=utf-8'];
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        return reply(200, content, type);
      }
      return reply(404, { error: 'Page not found.' });
    } catch (error) {
      return reply(error instanceof InputError ? error.status : 502, {
        error: error instanceof InputError ? error.message : 'Could not retrieve the data. Try again shortly.',
      });
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST
    || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT ?? 3103);
  const mode = process.env.DATA_MODE ?? 'demo';
  const baseFromEnv = typeof process.env.COINGECKO_BASE_URL === 'string'
    ? process.env.COINGECKO_BASE_URL.trim()
    : '';
  buildServer({
    mode,
    key: process.env.COINGECKO_API_KEY,
    baseUrl: baseFromEnv || DEFAULT_COINGECKO_BASE_URL,
  }).listen(port, host, () => console.log(`Tillcheck preview at http://${host}:${port}`));
}
