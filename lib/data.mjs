import { BONK, SOL, USDC, USDT, tokenEvidence, InputError } from './model.mjs';

export const DEFAULT_COINGECKO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const ALLOWED_COINGECKO_BASE_URLS = new Set([
  DEFAULT_COINGECKO_BASE_URL,
  'https://api.coingecko.com/api/v3',
]);

export function resolveCoinGeckoBaseUrl(value = DEFAULT_COINGECKO_BASE_URL) {
  if (typeof value !== 'string') throw new Error('COINGECKO_BASE_URL must be an allowlisted CoinGecko API root.');
  const root = value.replace(/\/$/, '');
  if (!ALLOWED_COINGECKO_BASE_URLS.has(root)) {
    throw new Error('COINGECKO_BASE_URL must be an allowlisted CoinGecko API root.');
  }
  return root;
}

function authHeaderName(root) {
  return root.includes('pro-api.coingecko.com') ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
}

/** Verified Solana mints for live checkout demos. Hints are expectations, not fabricated outcomes. */
export const LIVE_ALLOWLIST = Object.freeze([
  Object.freeze({
    mint: BONK,
    symbol: 'BONK',
    label: 'BONK',
    hint: 'Allowlist mint for live safety + indicative FX quote when CoinGecko Token Info, reserves, and fresh prices are complete.',
  }),
  Object.freeze({
    mint: SOL,
    symbol: 'WSOL',
    label: 'Wrapped SOL',
    hint: 'Allowlist mint for live safety checks; treat incomplete/stale upstream fields as unavailable, not clear.',
  }),
  Object.freeze({ mint: USDC, symbol: 'USDC', label: 'USDC' }),
  Object.freeze({ mint: USDT, symbol: 'USDT', label: 'USDT' }),
  Object.freeze({ mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP', label: 'JUP' }),
  Object.freeze({ mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', symbol: 'JitoSOL', label: 'JitoSOL' }),
  Object.freeze({ mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', symbol: 'PYUSD', label: 'PYUSD' }),
]);

const refs = {
  fx: 'https://docs.coingecko.com/reference/simple-price',
  info: 'https://docs.coingecko.com/reference/token-info-contract-address',
  price: 'https://docs.coingecko.com/reference/onchain-simple-price',
};
const fixture = {
  'demo-bonk': { name: 'BONK example', symbol: 'BONK', tokenUsd: '0.000025', reserve: 12_400_000, mintAuthority: false, freezeAuthority: false, topTen: 43.8, honeypot: false, decimals: 5 },
  'demo-sol': { name: 'Wrapped SOL example', symbol: 'SOL', tokenUsd: '180.00', reserve: 86_000_000, mintAuthority: false, freezeAuthority: false, topTen: 25.1, honeypot: false, decimals: 9 },
  'demo-thin': { name: 'Thin pool example', symbol: 'THIN', tokenUsd: '0.31', reserve: 870, mintAuthority: true, freezeAuthority: true, topTen: 72, honeypot: null, decimals: 6 },
  'demo-unknown': { name: 'Sparse data example', symbol: 'SPRS', tokenUsd: '1.81', reserve: null, mintAuthority: null, freezeAuthority: null, topTen: null, honeypot: null, decimals: 6 },
};
export const sampleTokens = (mode) => mode === 'live'
  ? LIVE_ALLOWLIST.map((row) => [row.mint, row.label])
  : Object.entries(fixture).map(([key, token]) => [key, token.name]);
const DEMO_FX = Object.freeze({ usd: 180, ngn: 288_000, eur: 165.60, gbp: 140.40, ghs: 2160 });
export const fixtureSymbols = new Set(Object.keys(fixture));
const fxPath = '/simple/price?ids=solana&vs_currencies=usd,ngn,eur,gbp,ghs&include_last_updated_at=true';
export function makeData({ mode, key, baseUrl = DEFAULT_COINGECKO_BASE_URL, fetcher = fetch, now = Date.now }) {
  const root = resolveCoinGeckoBaseUrl(baseUrl);
  const headerName = authHeaderName(root);
  const cache = new Map();
  let active = 0;
  function load(path) {
    const existing = cache.get(path);
    if (existing?.until > now()) return existing.value;
    if (active >= 16) throw new InputError('The data service is busy. Try again shortly.', 503);
    if (cache.size >= 1000) cache.delete(cache.keys().next().value);
    active++;
    const value = (async () => {
      const res = await fetcher(root + path, {
        signal: AbortSignal.timeout(6_000), redirect: 'error',
        headers: { [headerName]: key, accept: 'application/json' },
      });
      if (res.status === 404) throw new InputError('CoinGecko has no data for this mint.', 404);
      if (res.status === 401 || res.status === 403) {
        throw new InputError('CoinGecko rejected the API credentials. No estimate was generated.', 503);
      }
      if (!res.ok) throw new InputError('CoinGecko data is unavailable. No estimate was generated.', res.status === 429 ? 503 : 502);
      return { data: await res.json(), fetchedAt: new Date(now()).toISOString(), fetchedMs: now() };
    })().catch(error => {
      if (cache.get(path)?.value === value) cache.delete(path);
      throw error;
    }).finally(() => active--);
    cache.set(path, { value, until: now() + 30_000 });
    return value;
  }
  async function forMint(mint, withFx) {
    if (mode === 'demo') {
      const local = fixture[mint];
      if (!local || !fixtureSymbols.has(mint)) throw new InputError('Choose a demo sample or configure live data to check a Solana mint.', 404);
      return { evidence: { mint, ...local }, fx: withFx ? DEMO_FX : null, cites: [] };
    }
    if (!key) throw new InputError('Live data needs a server-side CoinGecko Analyst key.', 503);
    const infoPath = `/onchain/networks/solana/tokens/${mint}/info`;
    const pricePath = `/onchain/simple/networks/solana/token_price/${mint}?include_total_reserve_in_usd=true&include_last_trade_timestamp=true`;
    const [info, price, fx] = await Promise.all([load(infoPath), load(pricePath), withFx ? load(fxPath) : null]);
    return {
      evidence: tokenEvidence(mint, info.data, price.data, price.fetchedMs), fx: fx?.data?.solana ?? null,
      cites: [
        { label: 'Token Info (controls and holders)', url: refs.info, endpoint: infoPath, fetchedAt: info.fetchedAt },
        { label: 'Onchain price (price and reserve)', url: refs.price, endpoint: pricePath, fetchedAt: price.fetchedAt },
        ...(fx ? [{ label: 'SOL in USD and fiat (implied FX)', url: refs.fx, endpoint: fxPath, fetchedAt: fx.fetchedAt }] : []),
      ],
    };
  }
  /** SOL cross rates for USD and the supported fiats (used to lock an invoice to USDC). */
  forMint.fx = async function fxRates() {
    if (mode === 'demo') return { fx: DEMO_FX, cite: null };
    if (!key) throw new InputError('Live data needs a server-side CoinGecko Analyst key.', 503);
    const fx = await load(fxPath);
    return { fx: fx.data?.solana ?? null, cite: { label: 'SOL in USD and fiat (implied FX)', url: refs.fx, endpoint: fxPath, fetchedAt: fx.fetchedAt } };
  };
  return forMint;
}

