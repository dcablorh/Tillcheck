import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { BONK, SOL, merchantPrice, isMint, classify, indicativeQuote, tokenEvidence, fmtUnits } from '../lib/model.mjs';
import { buildServer } from '../server.mjs';

const time = new Date('2026-12-10T10:00:00Z').getTime();
const seconds = time / 1000;
const bonk = { decimals: 5, tokenUsd: '0.000025', reserve: 80_000, topTen: 27, mintAuthority: false, freezeAuthority: false, honeypot: false, lastTradeAt: seconds };
describe('amounts and evidence', () => {
  it('parses local currency into minor units and rejects malformed decimals', () => {
    assert.deepEqual(merchantPrice({ amount: '5000.25', currency: 'NGN' }), { currency:'NGN', minor:500025, note:'' });
    for (const amount of ['0','1.234','-3','3e2','1,000','1000000.01', 80]) assert.throws(() => merchantPrice({ amount, currency: 'USD' }));
    assert.throws(() => merchantPrice({ amount: '50', currency:'BTC' }));
  });
  it('validates Solana address byte length and alphabet', () => {
    assert.equal(isMint(SOL), true);
    assert.equal(isMint(BONK), true);
    assert.equal(isMint('1'.repeat(32)), true); // System program is structurally valid; upstream resolves whether it is a token.
    for (const v of ['abc','0'.repeat(32),'z'.repeat(44),'1'.repeat(33),BONK+'/foo']) assert.equal(isMint(v), false);
  });
  it('uses exact fractions, rounding token quantities up to allowed decimals', () => {
    const fx = { usd:180, ngn:288000, last_updated_at:seconds };
    const q = indicativeQuote(merchantPrice({ amount:'5000',currency:'NGN' }), fx, bonk, classify(bonk), { live:true, now:time });
    assert.deepEqual(q, { usd:'3.13', token:'125000', tokenAtomic:'12500000000' });
    const stepped = { ...bonk, decimals: 6, tokenUsd:'3' };
    assert.equal(indicativeQuote({ currency:'USD', minor:100 }, fx, stepped, classify(stepped)).token, '0.333334');
    assert.equal(fmtUnits(1000n, 2), '10');
  });
  it('does not turn missing evidence into a no-flags result or stale timestamps into a quote', () => {
    assert.equal(classify({ ...bonk, freezeAuthority:null }).state,'unknown');
    assert.equal(classify({ ...bonk, reserve:38, honeypot:null }).state,'block');
    assert.equal(classify({ ...bonk, topTen:85 }).state,'caution');
    const fx = { usd:180, last_updated_at:seconds-700 };
    assert.match(indicativeQuote({ currency:'USD', minor:50 }, fx, bonk, classify(bonk), { live:true, now:time }).reason,/stale/);
    assert.match(indicativeQuote({ currency:'USD', minor:50 }, fx, bonk, classify({ ...bonk, reserve:null })).reason,/incomplete/);
    assert.throws(() => tokenEvidence(BONK, { data:{ attributes:{ address:SOL }}}, {}), /did not match/);
  });
});
async function run(serverFactory, fn) {
  const server = serverFactory().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); }
  finally { await new Promise(r => server.close(r)); }
}
const create = (base, value) => fetch(base + '/api/payments', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(value) });
describe('preview server', () => {
  it('creates only a shareable fiat preview, computes an estimate and distinguishes blocked/unknown', async () => {
    let clock = time;
    await run(() => buildServer({ now:() => clock }), async base => {
      const res = await create(base,{amount:'5000',currency:'NGN',note:'Studio booking'});
      assert.equal(res.status,201);
      const { id } = await res.json();
      const page = await fetch(base+'/pay/'+id);
      assert.equal(page.status,200);
      assert.match(await page.text(),/<title>Tillform/);
      const payment = await (await fetch(base+'/api/payments/'+id)).json();
      assert.equal(payment.note,'Studio booking');
      const quote = await (await fetch(base+'/api/payments/'+id+'/quote?mint=demo-bonk')).json();
      assert.equal(quote.mode,'demo');
      assert.equal(quote.quote.token,'125000');
      assert.deepEqual(quote.cites,[]);
      for (const [mint, status] of [['demo-thin','block'],['demo-unknown','unknown']]) {
        const q = await (await fetch(base+'/api/payments/'+id+'/quote?mint='+mint)).json();
        assert.equal(q.safety.state,status);
        assert.equal(q.quote.token,undefined);
      }
      const settle = await fetch(base+'/api/payments/'+id+'/settle',{method:'POST'});
      assert.equal(settle.status,404);
      clock += 25 * 3600 * 1000;
      assert.equal((await fetch(base+'/api/payments/'+id)).status,404);
    });
  });
  it('exposes neither a key nor deceptive fixture data in live mode', async () => {
    await run(() => buildServer({mode:'live'}), async base => {
      const config = await (await fetch(base+'/api/config')).json();
      assert.equal(config.mode,'live');
      assert.equal(config.key,undefined);
      assert.equal(config.hasCoinGeckoKey,false);
      assert.equal(config.coingeckoHost,'pro-api.coingecko.com');
      assert.deepEqual(config.allowlist.map(({ symbol }) => symbol), ['BONK', 'WSOL', 'USDC', 'USDT', 'JUP', 'JitoSOL', 'PYUSD']);
      assert.ok(config.allowlist.every(({ mint }) => isMint(mint)));
      const safety = await fetch(base+'/api/safety?mint='+BONK);
      assert.equal(safety.status,503);
      assert.match(await safety.text(),/server-side CoinGecko Analyst key/);
      assert.equal((await fetch(base+'/api/safety?mint=demo-bonk')).status,400);
    });
  });
  it('normalizes documented price, info and FX responses from server-only fetch and reuses cache', async () => {
    const urls = [];
    const fetcher = async (url, opts) => {
      assert.equal(opts.headers['x-cg-pro-api-key'],'unit-fixture-key');
      assert.equal(new URL(url).origin,'https://pro-api.coingecko.com');
      urls.push(url);
      if (url.includes('/info')) return Response.json({ data:{ attributes:{
        address:BONK, name:'Bonk', symbol:'BONK', decimals:5, mint_authority:'no', freeze_authority:'no', is_honeypot:'no',
        holders:{ distribution_percentage:{ top_10:'27' }},
      }}});
      if (url.includes('/token_price/')) {
        assert.match(url,/include_last_trade_timestamp=true/);
        assert.match(url,/include_total_reserve_in_usd=true/);
        return Response.json({ data:{ attributes:{
          token_prices:{[BONK]:'0.000025'}, total_reserve_in_usd:{[BONK]:'80000'}, last_trade_timestamp:{[BONK]:String(seconds)},
        }}});
      }
      return Response.json({ solana:{ usd:180, ngn:288000, last_updated_at:seconds } });
    };
    await run(() => buildServer({ mode:'live', key:'unit-fixture-key', fetcher, now:() => time }), async base => {
      const config = await (await fetch(base + '/api/config')).json();
      assert.equal(config.hasCoinGeckoKey,true);
      const { id } = await (await create(base,{ amount:'5000',currency:'NGN' })).json();
      const path = base+'/api/payments/'+id+'/quote?mint='+BONK;
      const q = await (await fetch(path)).json();
      assert.equal(q.quote.token,'125000');
      assert.equal(q.cites.length,3);
      assert.equal(q.cites[0].fetchedAt,new Date(time).toISOString());
      assert.doesNotMatch(JSON.stringify(q),/unit-fixture-key/);
      const check = await (await fetch(base+'/api/safety?mint='+BONK)).json();
      assert.equal(check.safety.state,'okay');
      assert.equal(check.cites.length,2);
      assert.equal(urls.length,3);
    });
  });
  it('does not replace an upstream error with a fixture', async () => {
    await run(() => buildServer({mode:'live',key:'unit-fixture-key',fetcher:async () => new Response(null,{status:429})}), async base => {
      const res = await fetch(base+'/api/safety?mint='+BONK);
      assert.equal(res.status,503);
      assert.doesNotMatch(await res.text(),/example/);
    });
  });
  it('rejects non-allowlisted CoinGecko bases and maps credential failures clearly', async () => {
    assert.throws(() => buildServer({ mode:'live', key:'k', baseUrl:'https://evil.example/api/v3' }), /allowlisted/);
    await run(() => buildServer({
      mode:'live', key:'unit-fixture-key', baseUrl:'https://api.coingecko.com/api/v3',
      fetcher: async (url, opts) => {
        assert.equal(opts.headers['x-cg-demo-api-key'],'unit-fixture-key');
        assert.equal(opts.headers['x-cg-pro-api-key'],undefined);
        assert.equal(new URL(url).origin,'https://api.coingecko.com');
        return new Response(null,{ status:401 });
      },
    }), async base => {
      const res = await fetch(base+'/api/safety?mint='+BONK);
      assert.equal(res.status,503);
      assert.match(await res.text(),/rejected the API credentials/);
    });
  });
});
