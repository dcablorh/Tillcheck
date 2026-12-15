import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CURRENCIES, InputError, merchantPrice, isMint, classify, indicativeQuote, livePriceValidUntil, requiredUsdcAtomic, requiredLamports, fmtUnits } from './lib/model.mjs';
import { openPayment, resolveLinkSecret, signPayment } from './lib/link-token.mjs';
import { qrSvg, referenceFor, solanaPayUrl } from './lib/solana-pay.mjs';
import { liveRouteReview, ROUTE_BUFFERS } from './lib/live-route.mjs';
import { checkSettlement, checkSolSettlement, DEFAULT_SOLANA_RPC, DEVNET_SOLANA_RPC, solscanTx } from './lib/settlement.mjs';
import {
  DEFAULT_COINGECKO_BASE_URL,
  fixtureSymbols,
  LIVE_ALLOWLIST,
  makeData,
  resolveCoinGeckoBaseUrl,
  sampleTokens,
} from './lib/data.mjs';
import { reviewExample, ROUTE_CASES } from './lib/route-review.mjs';
import { ACTION_HEADERS, actionMetadata, ataFor, base58Decode, buildSolTransfer, buildUsdcTransfer, chainIdFor, latestBlockhash, mainnetPayerShortfall, latestDevnetBlockhash } from './lib/actions.mjs';

const assets = new Map([
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/tillform-mark.svg', ['tillform-mark.svg', 'image/svg+xml']],
  ['/tillform-skyline.webp', ['tillform-skyline.webp', 'image/webp']],
  ['/tillform-skyline-mobile.webp', ['tillform-skyline-mobile.webp', 'image/webp']],
]);
const TOKEN_PATTERN = '[A-Za-z0-9_-]{16,900}\\.[A-Za-z0-9_-]{22}';
const paymentPath = new RegExp('^/pay/' + TOKEN_PATTERN + '$');
const actionPath = new RegExp('^/api/actions/pay/(' + TOKEN_PATTERN + ')$');
const apiPaymentPath = new RegExp('^/api/payments/(' + TOKEN_PATTERN + ')(?:/(quote|route-review|route|settlement))?$');
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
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
    mode: env.DATA_MODE === 'demo' ? 'demo' : 'live',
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
export function buildServer({ mode = 'demo', key, baseUrl = DEFAULT_COINGECKO_BASE_URL, now = Date.now, fetcher, linkSecret, solanaRpcUrl } = {}) {
  if (!['live', 'demo'].includes(mode)) throw new Error('Use DATA_MODE=demo or DATA_MODE=live.');
  const resolvedBase = resolveCoinGeckoBaseUrl(baseUrl);
  const apiKey = typeof key === 'string' ? key.trim() : '';
  const rate = new Map();
  const secret = resolveLinkSecret({ secret: linkSecret, key: apiKey });
  const net = fetcher ?? fetch;
  const rpcUrl = typeof solanaRpcUrl === 'string' && /^https:\/\//.test(solanaRpcUrl.trim()) ? solanaRpcUrl.trim() : DEFAULT_SOLANA_RPC;
  const getEvidence = makeData({ mode, key: apiKey || undefined, baseUrl: resolvedBase, now, fetcher });
  const live = mode === 'live';
  const hasCoinGeckoKey = Boolean(apiKey);
  const open = (token) => openPayment(token, { secret, now: now() });
  function withPay(payment) {
    const usdcAmount = payment.usdcAtomic ? fmtUnits(BigInt(payment.usdcAtomic), 6) : null;
    const solAmount = payment.lamports ? fmtUnits(BigInt(payment.lamports), 9) : null;
    const devnet = payment.cluster === 'devnet';
    if (!payment.wallet || !(devnet ? payment.lamports : payment.usdcAtomic)) return { ...payment, usdcAmount, solAmount, solanaPay: null };
    const reference = referenceFor(payment.id, secret);
    const url = devnet
      ? solanaPayUrl({ recipient: payment.wallet, lamports: payment.lamports, reference, label: 'Tillform devnet rehearsal', message: payment.note || 'Tillform devnet rehearsal' })
      : solanaPayUrl({ recipient: payment.wallet, usdcAtomic: payment.usdcAtomic, reference, message: payment.note || 'Tillcheck checkout' });
    return { ...payment, usdcAmount, solAmount, solanaPay: { url, reference, recipient: payment.wallet, cluster: payment.cluster, svg: qrSvg(url) } };
  }
  return createServer(async (req, res) => {
    function reply(status, value, type = 'application/json; charset=utf-8') {
      res.writeHead(status, { ...headers, 'content-type': type });
      res.end(type.startsWith('application/json') ? JSON.stringify(value) : value);
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname: path } = url;
      const method = req.method;
      if (path === '/actions.json' || path.startsWith('/api/actions/')) {
        let chain = chainIdFor('devnet');
        const actionReply = (status, value) => {
          res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...ACTION_HEADERS, 'x-blockchain-ids': chain });
          res.end(value === null ? '' : JSON.stringify(value));
        };
        try {
          if (method === 'OPTIONS') return actionReply(204, null);
          if (method === 'GET' && path === '/actions.json') {
            return actionReply(200, { rules: [{ pathPattern: '/pay/*', apiPath: '/api/actions/pay/*' }] });
          }
          const match = actionPath.exec(path);
          if (!match) return actionReply(404, { message: 'Unknown action.' });
          const item = open(match[1]);
          chain = chainIdFor(item.cluster);
          const amountLabel = item.cluster === 'devnet'
            ? fmtUnits(BigInt(item.lamports), 9) + ' SOL (' + item.currency + ' ' + (item.minor / 100).toFixed(2) + ')'
            : fmtUnits(BigInt(item.usdcAtomic), 6) + ' USDC (' + item.currency + ' ' + (item.minor / 100).toFixed(2) + ')';
          const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost');
          const origin = (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http://' : 'https://') + host;
          if (method === 'GET') return actionReply(200, actionMetadata(item, { origin, amountLabel }));
          if (method === 'POST') {
            const { account } = await body(req);
            if (!base58Decode(account)) return actionReply(400, { message: 'Send the payer account as a base58 public key.' });
            const reference = referenceFor(item.id, secret);
            if (item.cluster === 'devnet') {
              const recentBlockhash = await latestDevnetBlockhash(net);
              const tx = buildSolTransfer({ payer: account, recipient: item.wallet, reference, lamports: item.lamports, recentBlockhash });
              return actionReply(200, { type: 'transaction', transaction: Buffer.from(tx).toString('base64'),
                message: 'Devnet rehearsal: ' + amountLabel + ' to the merchant. Settlement is checked by the reference key.' });
            }
            if (!item.wallet || !item.usdcAtomic) return actionReply(400, { message: 'This request has no settlement wallet, so it cannot be paid from a wallet. Ask the merchant for a new link.' });
            // Mainnet USDC: explain a short wallet in plain words before the wallet ever shows a failing transaction.
            const shortfall = await mainnetPayerShortfall({ fetcher: net, rpcUrl, payer: account, usdcAtomic: item.usdcAtomic, merchant: item.wallet });
            if (shortfall) return actionReply(400, { message: shortfall });
            const recentBlockhash = await latestBlockhash(net, rpcUrl, 'Mainnet');
            const tx = buildUsdcTransfer({ payer: account, recipient: item.wallet, reference, usdcAtomic: item.usdcAtomic, recentBlockhash });
            return actionReply(200, { type: 'transaction', transaction: Buffer.from(tx).toString('base64'),
              message: 'Pays ' + amountLabel + ' to the merchant. It only counts as paid once Solana confirms it.' });
          }
          return actionReply(405, { message: 'Method not allowed.' });
        } catch (error) {
          return actionReply(error?.status ?? 400, { message: error instanceof InputError ? error.message : 'This payment link is invalid or expired.' });
        }
      }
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
          routeBuffers: ROUTE_BUFFERS,
        });
      }
      if (method === 'POST' && path === '/api/payments') {
        const price = merchantPrice(await body(req));
        const { fx } = await getEvidence.fx();
        const at = now();
        if (live && livePriceValidUntil(fx, { lastTradeAt: at / 1000 }, at) === null) {
          throw new InputError('CoinGecko FX is stale or undated, so the invoice could not be locked to USDC. Try again shortly.', 503);
        }
        const usdcAtomic = requiredUsdcAtomic(price, fx);
        if (!usdcAtomic) throw new InputError('CoinGecko FX for this currency is unavailable. No request was created.', 503);
        const lamports = price.cluster === 'devnet' ? requiredLamports(price, fx) : null;
        if (price.cluster === 'devnet' && !lamports) throw new InputError('CoinGecko SOL price for this currency is unavailable. No rehearsal was created.', 503);
        const id = signPayment(price, { secret, now: at, usdcAtomic, lamports, fxAt: Number.isFinite(Number(fx?.last_updated_at)) ? Number(fx.last_updated_at) : undefined });
        return reply(201, withPay(open(id)));
      }
      const paymentMatch = apiPaymentPath.exec(path);
      if (method === 'GET' && paymentMatch && !paymentMatch[2]) {
        return reply(200, withPay(open(paymentMatch[1])));
      }
      if (method === 'GET' && paymentMatch?.[2] === 'route-review' && !live) {
        const item = open(paymentMatch[1]);
        const at = now();
        const mint = url.searchParams.get('mint');
        const scenario = url.searchParams.get('scenario');
        if (!fixtureSymbols.has(mint) || !ROUTE_CASES.includes(scenario)) throw new InputError('Choose an example token and practice route.');
        const result = reviewExample(item, mint, scenario, at);
        return reply(200, { ...result, mode:'fixture', validForMs:result.expiresAt ? result.expiresAt - at : 0 });
      }
      if (method === 'GET' && paymentMatch?.[2] === 'settlement') {
        const item = open(paymentMatch[1]);
        const reference = referenceFor(item.id, secret);
        const result = item.cluster === 'devnet'
          ? await checkSolSettlement({ fetcher: net, rpcUrl: DEVNET_SOLANA_RPC, reference, recipient: item.wallet, lamports: item.lamports })
          : await checkSettlement({ fetcher: net, rpcUrl, reference, recipient: item.wallet, usdcAtomic: item.usdcAtomic });
        return reply(200, { ...result, ...(result.signature ? { solscan: solscanTx(result.signature, item.cluster) } : {}), checkedAt: new Date(now()).toISOString(), cluster: item.cluster });
      }
      if (method === 'GET' && paymentMatch?.[2] === 'route' && live) {
        const item = open(paymentMatch[1]);
        const mint = url.searchParams.get('mint')?.trim() ?? '';
        if (!isMint(mint)) throw new InputError('Enter a valid Solana mint address.');
        const bufferKey = url.searchParams.get('buffer') ?? '200';
        if (!Object.hasOwn(ROUTE_BUFFERS, bufferKey)) throw new InputError('Choose a supported route size.');
        const { evidence, fx } = await getEvidence(mint, true);
        const at = now();
        if (item.expiresAt <= at) throw new InputError('This request expired while checking the route. Ask the merchant for a new one.', 404);
        const safety = classify(evidence);
        if (safety.state === 'block' || safety.state === 'unknown') {
          return reply(200, { mode, mint, state: 'blocked', reviewAllowed: false, safetyState: safety.state,
            reason: safety.state === 'block' ? 'The safety check flagged a risk, so no route was requested.' : 'The safety check is incomplete, so no route was requested.' });
        }
        const quote = indicativeQuote(item, fx, evidence, safety, { live, now: at });
        const result = await liveRouteReview({ payment: item, mint, quote, bufferBps: Number(bufferKey), now: now(), fetcher: net });
        return reply(200, { mode, mint, symbol: evidence.symbol, decimals: evidence.decimals, buffer: bufferKey, checkedAt: new Date(now()).toISOString(), ...result });
      }
      if (method === 'GET' && (path === '/api/safety' || paymentMatch?.[2] === 'quote')) {
        const payment = paymentMatch ? open(paymentMatch[1]) : null;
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
      if (method === 'GET' && (path === '/' || path === '/create' || path === '/safety' || paymentPath.test(path) || assets.has(path))) {
        const [file, type] = assets.get(path) ?? ['index.html', 'text/html; charset=utf-8'];
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        return reply(200, content, type);
      }
      if (method === 'GET' && !path.startsWith('/api/') && /(?:^|,)\s*text\/html(?:[;,]|$)/i.test(req.headers.accept ?? '')) {
        return reply(404, await readFile(new URL('./public/index.html', import.meta.url)), 'text/html; charset=utf-8');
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
  const mode = process.env.DATA_MODE ?? 'live';
  const baseFromEnv = typeof process.env.COINGECKO_BASE_URL === 'string'
    ? process.env.COINGECKO_BASE_URL.trim()
    : '';
  buildServer({
    mode,
    key: process.env.COINGECKO_API_KEY,
    linkSecret: process.env.TILLCHECK_LINK_SECRET,
    solanaRpcUrl: process.env.SOLANA_RPC_URL,
    baseUrl: baseFromEnv || DEFAULT_COINGECKO_BASE_URL,
  }).listen(port, host, () => console.log(`Tillcheck preview at http://${host}:${port}`));
}
