import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { BONK, livePriceValidUntil } from '../lib/model.mjs';
import { buildServer } from '../server.mjs';

const baseline = 1_800_000_000_000;
async function withServer(options, task) {
  const server = buildServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await task('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
async function create(base, amount = '10.00', currency = 'USD') {
  const result = await fetch(base+'/api/payments', {method:'POST', headers:{'content-type':'application/json'},body:JSON.stringify({currency,amount})});
  assert.equal(result.status,201);
  return result.json();
}
function mockedSources(url, now, fxAgeSeconds = 0) {
  const s = now / 1000;
  if (url.endsWith('/info')) return Response.json({data:{attributes:{
    address:BONK,name:'BONK',symbol:'BONK',decimals:5,mint_authority:'no',freeze_authority:'no',
    is_honeypot:'no',holders:{distribution_percentage:{top_10:'25'}},
  }}});
  if (url.includes('/token_price/')) return Response.json({data:{attributes:{
    token_prices:{[BONK]:'0.000025'},total_reserve_in_usd:{[BONK]:'80000'},last_trade_timestamp:{[BONK]:s},
  }}});
  return Response.json({solana:{usd:180,ngn:288000,last_updated_at:s-fxAgeSeconds}});
}

test('a completed data lookup cannot generate a quote after the invoice expires', async () => {
  let t = baseline;
  let entered, release, gated = false;
  const started = new Promise(resolve => entered = resolve);
  const proceed = new Promise(resolve => release = resolve);
  // Creation locks the invoice to USDC with live FX first; only the later quote lookup is held open.
  const fetcher = async url => { if (gated) { entered(); await proceed; } return mockedSources(url,t); };
  await withServer({mode:'live', key:'local-test-fixture', now:()=>t, fetcher},async base=>{
    const item = await create(base);
    t = item.expiresAt - 100;
    gated = true;
    const pending = fetch(base+'/api/payments/'+item.id+'/quote?mint='+BONK);
    await started;
    t = item.expiresAt;
    release();
    const response = await pending;
    assert.equal(response.status,404);
    const body = await response.json();
    assert.match(body.error,/expired while checking/);
    assert.equal(body.quote,undefined);
  });
});

test('quote TTL is bounded by the oldest pricing leg or the invoice expiry', async () => {
  let t = baseline;
  await withServer({mode:'live', key:'local-test-fixture', now:()=>t, fetcher:url=>mockedSources(url,t,590)},async base=>{
    const item = await create(base);
    const quote = async () => (await fetch(base+'/api/payments/'+item.id+'/quote?mint='+BONK)).json();
    assert.equal((await quote()).quoteValidForMs,10_000);
    t += 10_000; // Same cached sources are now too old.
    const stale = await quote();
    assert.equal(stale.quoteValidForMs,0);
    assert.equal(stale.quote.token,undefined);
    assert.match(stale.quote.reason,/stale/);
    t = item.expiresAt - 1200;
    const nearInvoiceExpiry = await quote();
    assert.equal(nearInvoiceExpiry.quoteValidForMs,1200);
  });
});

test('market deadline fails closed for stale, missing and unreasonably future timestamps', () => {
  for (const invalid of [undefined, null, true, ' ', 'Infinity', baseline/1000+61, baseline/1000-600]) {
    assert.equal(livePriceValidUntil({last_updated_at:invalid},{lastTradeAt:baseline/1000},baseline),null);
  }
  assert.equal(livePriceValidUntil({last_updated_at:baseline/1000},{lastTradeAt:baseline/1000-899},baseline),baseline+1000);
});
