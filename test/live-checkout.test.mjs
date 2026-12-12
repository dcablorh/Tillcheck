import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { BONK, SOL, USDC, USDT, classify, indicativeQuote, requiredUsdcAtomic, livePriceValidUntil } from '../lib/model.mjs';
import { openPayment, resolveLinkSecret, signPayment } from '../lib/link-token.mjs';
import { liveRouteReview, bufferedInput } from '../lib/live-route.mjs';
import { qrSvg, solanaPayUrl } from '../lib/solana-pay.mjs';
import { checkSettlement } from '../lib/settlement.mjs';
import { buildServer } from '../server.mjs';

const t = 1_800_000_000_000;
const s = t / 1000;
const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const live = { decimals:5, tokenUsd:'0.000025', reserve:1_200_000, topTen:40, mintAuthority:false, freezeAuthority:false, honeypot:null, lastTradeAt:null };

async function withServer(options, task) {
  const server = buildServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await task('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(r => server.close(r)); }
}
const post = (base, body) => fetch(base + '/api/payments', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body) });

/** CoinGecko-shaped fixtures mirroring the live payloads (is_honeypot 'unknown', no last_trade_timestamp). */
function cg(url, now, { jupiter } = {}) {
  if (url.startsWith('https://lite-api.jup.ag/')) return jupiter(new URL(url));
  const mint = /tokens\/([^/]+)\/info/.exec(url)?.[1] ?? /token_price\/([^?]+)/.exec(url)?.[1];
  const stable = mint === USDC;
  if (url.includes('/info')) return Response.json({ data:{ attributes:{
    address:mint, name:stable ? 'USD Coin' : 'Bonk', symbol:stable ? 'USDC' : 'Bonk', decimals:stable ? 6 : 5,
    mint_authority:stable ? 'yes' : 'no', freeze_authority:stable ? 'yes' : 'no', is_honeypot:'unknown',
    holders:{ distribution_percentage:{ top_10:'42.5' }},
  }}});
  if (url.includes('/token_price/')) return Response.json({ data:{ attributes:{
    token_prices:{ [mint]: stable ? '1.0' : '0.000025' }, total_reserve_in_usd:{ [mint]:'1200000' },
  }}});
  return Response.json({ solana:{ usd:180, ghs:2160, ngn:288000, last_updated_at:now/1000 } });
}

describe('stateless /pay links', () => {
  const secret = resolveLinkSecret({ key:'unit-fixture-key' });
  it('round-trips, rejects tampering and other secrets, and expires after 24 hours', () => {
    const id = signPayment({ currency:'GHS', minor:15000, note:'Kenkey', wallet:WALLET }, { secret, now:t, usdcAtomic:'12500000', nonce:'abc' });
    const p = openPayment(id, { secret, now:t });
    assert.deepEqual([p.currency, p.minor, p.note, p.wallet, p.usdcAtomic, p.expiresAt], ['GHS', 15000, 'Kenkey', WALLET, '12500000', t + 86_400_000]);
    const [body, sig] = id.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), m:1 })).toString('base64url') + '.' + sig;
    assert.throws(() => openPayment(forged, { secret, now:t }), /altered/);
    assert.throws(() => openPayment(id, { secret:resolveLinkSecret({ key:'other' }), now:t }), /altered/);
    assert.throws(() => openPayment(id, { secret, now:t + 86_400_000 }), /expired/);
    assert.notEqual(secret, 'unit-fixture-key');
    assert.equal(resolveLinkSecret({ secret:'x'.repeat(32), key:'k' }), 'x'.repeat(32));
  });
  it('opens a link on a fresh server instance (cold start) with zero 404s', async () => {
    let id;
    const opts = { mode:'live', key:'unit-fixture-key', now:() => t, fetcher:url => cg(url, t) };
    await withServer(opts, async base => {
      const res = await post(base, { currency:'GHS', amount:'150', wallet:WALLET });
      assert.equal(res.status, 201);
      const item = await res.json();
      id = item.id;
      assert.equal(item.usdcAtomic, '12500000'); // GHS 150 at 2160 GHS / 180 USD per SOL = 12.50 USDC
      assert.match(item.solanaPay.url, /^solana:9WzD.*amount=12\.5&spl-token=EPjF/);
      assert.match(item.solanaPay.svg, /^<svg[^>]+viewBox/);
    });
    for (let i = 0; i < 5; i++) {
      await withServer(opts, async base => {
        assert.equal((await fetch(base + '/pay/' + id)).status, 200);
        const p = await (await fetch(base + '/api/payments/' + id)).json();
        assert.equal(p.minor, 15000);
      });
    }
    await withServer({ ...opts, key:'another-deployment-key' }, async base => {
      assert.equal((await fetch(base + '/api/payments/' + id)).status, 404);
    });
  });
});

describe('safety policy', () => {
  it('turns an unreported sell-restriction flag into a caution, not a withheld quote', () => {
    const safety = classify({ mint:BONK, ...live });
    assert.equal(safety.state, 'caution');
    assert.match(safety.rows.find(r => r.label === 'Sell restrictions').text, /unverified by upstream/);
    const q = indicativeQuote({ currency:'USD', minor:1000 }, { usd:180, last_updated_at:s }, { ...live, priceFetchedAt:t }, safety, { live:true, now:t });
    assert.equal(q.token, '400000');
  });
  it('keeps hard blocks for explicit honeypots, extreme concentration, micro-liquidity and missing prices', () => {
    for (const bad of [{ honeypot:true }, { topTen:95 }, { reserve:900 }, { tokenUsd:'0' }, { tokenUsd:null }]) {
      assert.equal(classify({ mint:BONK, ...live, ...bad }).state, 'block', JSON.stringify(bad));
    }
  });
  it('treats USDC/USDT issuer authority as a disclosed regulated-stablecoin note, but blocks the same controls elsewhere', () => {
    const controls = { ...live, tokenUsd:'1.0', mintAuthority:true, freezeAuthority:true };
    for (const mint of [USDC, USDT]) {
      const safety = classify({ mint, ...controls });
      assert.equal(safety.state, 'caution');
      assert.match(safety.rows.find(r => r.label === 'Freeze controls').text, /Regulated stablecoin issuer authority/);
      assert.ok(safety.regulatedIssuer);
    }
    assert.equal(classify({ mint:SOL, ...controls }).state, 'block');
  });
  it('dates a price by its fetch time when CoinGecko omits last trade time, and fails closed when both are missing', () => {
    assert.equal(livePriceValidUntil({ last_updated_at:s }, { lastTradeAt:null, priceFetchedAt:t }, t), t + 120_000);
    assert.equal(livePriceValidUntil({ last_updated_at:s }, { lastTradeAt:null, priceFetchedAt:null }, t), null);
  });
  it('accepts CoinGecko onchain prices with 40+ fractional digits', async () => {
    const { tokenEvidence } = await import('../lib/model.mjs');
    const ev = tokenEvidence(BONK, { data:{ attributes:{ address:BONK, decimals:5 }}}, { data:{ attributes:{ token_prices:{ [BONK]:'0.00000191266730285172461132221011350909345794168884' }}}}, t);
    assert.equal(ev.tokenUsd, '0.000001912667302851724611322210');
    const q = indicativeQuote({ currency:'USD', minor:100, usdcAtomic:'1000000' }, { usd:180, last_updated_at:s }, { ...ev, decimals:5, lastTradeAt:null }, { state:'caution' }, { live:true, now:t });
    assert.ok(q.token && Number(q.token) > 500000);
  });
  it('locks fiat to USDC atomic units, rounding up', () => {
    assert.equal(requiredUsdcAtomic({ currency:'USD', minor:1000 }, { usd:180 }), '10000000');
    assert.equal(requiredUsdcAtomic({ currency:'GHS', minor:15000 }, { usd:180, ghs:2160 }), '12500000');
    assert.equal(requiredUsdcAtomic({ currency:'NGN', minor:100 }, { usd:180, ngn:288000 }), '625');
    assert.equal(requiredUsdcAtomic({ currency:'EUR', minor:100 }, { usd:180 }), null);
  });
});

describe('live min-output route guard', () => {
  const payment = { id:'inv', currency:'USD', minor:1000, usdcAtomic:'10000000', expiresAt:t + 3_600_000 };
  const quote = { token:'400000', tokenAtomic:'40000000000' };
  const jup = (out, min, patch = {}) => async url => Response.json({
    inputMint:new URL(url).searchParams.get('inputMint'), outputMint:USDC, inAmount:new URL(url).searchParams.get('amount'),
    outAmount:out, otherAmountThreshold:min, swapMode:'ExactIn', slippageBps:50, routePlan:[{ swapInfo:{ label:'Orca' }}], ...patch,
  });
  it('blocks a live route whose minimum output is below the USDC invoice', async () => {
    const r = await liveRouteReview({ payment, mint:BONK, quote, bufferBps:0, now:t, fetcher:jup('10010000', '9960000') });
    assert.deepEqual([r.state, r.reviewAllowed, r.minimumUsdcAtomic, r.requiredUsdcAtomic, r.source], ['underpayment', false, '9960000', '10000000', 'jupiter']);
    assert.match(r.reason, /Blocked: possible underpayment/);
  });
  it('allows review only when the guaranteed minimum covers the invoice', async () => {
    const r = await liveRouteReview({ payment, mint:BONK, quote, bufferBps:200, now:t, fetcher:jup('10210000', '10159000') });
    assert.equal(r.inAmount, bufferedInput('40000000000', 200));
    assert.equal(r.inAmount, '40800000000');
    assert.deepEqual([r.state, r.reviewAllowed, r.hops[0]], ['covers', true, 'Orca']);
  });
  it('fails closed on Jupiter outages and mismatched routes without inventing a minimum', async () => {
    const down = await liveRouteReview({ payment, mint:BONK, quote, bufferBps:0, now:t, fetcher:async () => new Response(null, { status:429 }) });
    assert.deepEqual([down.state, down.reviewAllowed, down.source, down.minimumUsdcAtomic], ['unknown', false, 'coingecko-rate', undefined]);
    const wrong = await liveRouteReview({ payment, mint:BONK, quote, bufferBps:0, now:t, fetcher:jup('10010000', '10000000', { inAmount:'1' }) });
    assert.equal(wrong.reviewAllowed, false);
  });
  it('needs no swap for USDC itself', async () => {
    const r = await liveRouteReview({ payment, mint:USDC, quote:null, bufferBps:0, now:t, fetcher:() => { throw new Error('no call'); } });
    assert.equal(r.state, 'direct');
  });
  it('serves the live route endpoint end to end with an underpay test size blocked', async () => {
    const fetcher = url => cg(url, t, { jupiter:u => {
      const amount = BigInt(u.searchParams.get('amount'));
      const out = (amount * 25n / 100_000n).toString(); // 0.000025 USD per BONK, 5 decimals -> 6 decimals
      const min = (BigInt(out) * 995n / 1000n).toString();
      return Response.json({ inputMint:u.searchParams.get('inputMint'), outputMint:USDC, inAmount:u.searchParams.get('amount'), outAmount:out, otherAmountThreshold:min, swapMode:'ExactIn', slippageBps:50, routePlan:[] });
    }});
    await withServer({ mode:'live', key:'unit-fixture-key', now:() => t, fetcher }, async base => {
      const { id } = await (await post(base, { currency:'USD', amount:'10.00' })).json();
      const route = async buffer => (await fetch(base + '/api/payments/' + id + '/route?mint=' + BONK + '&buffer=' + buffer)).json();
      assert.equal((await route('-300')).state, 'underpayment');
      assert.equal((await route('0')).state, 'underpayment'); // slippage alone makes the exact estimate short
      const ok = await route('200');
      assert.deepEqual([ok.state, ok.reviewAllowed], ['covers', true]);
      assert.equal((await fetch(base + '/api/payments/' + id + '/route?mint=' + BONK + '&buffer=999')).status, 400);
      const q = await (await fetch(base + '/api/payments/' + id + '/quote?mint=' + USDC)).json();
      assert.equal(q.safety.state, 'caution');
      assert.equal(q.quote.token, '10');
    });
  });
});

describe('Solana Pay + settlement', () => {
  it('builds a spec-shaped transfer request and an inline SVG QR', () => {
    const url = solanaPayUrl({ recipient:WALLET, usdcAtomic:'12500000', reference:WALLET, message:'Kenkey & fish' });
    assert.equal(url, 'solana:' + WALLET + '?amount=12.5&spl-token=' + USDC + '&reference=' + WALLET + '&label=Tillcheck%20merchant&message=Kenkey%20%26%20fish');
    const svg = qrSvg(url);
    assert.match(svg, /<path fill="#111111" d="M/);
    assert.doesNotMatch(svg, /style=|<script|href=/);
  });
  it('confirms settlement only when the merchant wallet receives the full USDC amount', async () => {
    const rpc = (received) => async (_url, opts) => {
      const { method } = JSON.parse(opts.body);
      if (method === 'getSignaturesForAddress') return Response.json({ result:[{ signature:'sig1', err:null, slot:1 }] });
      return Response.json({ result:{ meta:{ err:null,
        preTokenBalances:[{ owner:WALLET, mint:USDC, uiTokenAmount:{ amount:'0' }}],
        postTokenBalances:[{ owner:WALLET, mint:USDC, uiTokenAmount:{ amount:received }}] }}});
    };
    assert.equal((await checkSettlement({ fetcher:rpc('12500000'), reference:WALLET, recipient:WALLET, usdcAtomic:'12500000' })).state, 'confirmed');
    assert.equal((await checkSettlement({ fetcher:rpc('12499999'), reference:WALLET, recipient:WALLET, usdcAtomic:'12500000' })).state, 'short');
    const none = async () => Response.json({ result:[] });
    assert.equal((await checkSettlement({ fetcher:none, reference:WALLET, recipient:WALLET, usdcAtomic:'1' })).state, 'pending');
  });
});
