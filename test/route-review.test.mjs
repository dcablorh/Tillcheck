import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { BONK, SOL } from '../lib/model.mjs';
import { DEMO_TTL, OUTPUT_USDC, evaluateRoute, fixtureInvoice, reviewExample } from '../lib/route-review.mjs';
import { buildServer } from '../server.mjs';

const t = 1_800_000_000_000;
const payment = { id:'example-id', currency:'USD', minor:1000, expiresAt:t+120_000 };
const snapshot = fixtureInvoice(payment, 'demo-bonk');
const route = { ...snapshot, swapMode:'ExactIn', expiresAt:t+DEMO_TTL, outAmount:'10030000', otherAmountThreshold:'9980000' };

describe('fixed invoice arithmetic', () => {
  it('blocks when expected 10.03 USDC clears 10.00 but minimum 9.98 falls short', () => {
    assert.equal(snapshot.outputMint, OUTPUT_USDC);
    assert.equal(snapshot.inputMint, BONK);
    const result = evaluateRoute(snapshot, route, t);
    assert.deepEqual(
      [result.state, result.reviewAllowed, result.requiredUsdcAtomic, result.expectedUsdcAtomic, result.minimumUsdcAtomic],
      ['underpayment', false, '10000000','10030000','9980000'],
    );
  });
  it('accepts an exact atomic boundary and blocks a one-unit shortfall', () => {
    for (const [minimum, canReview] of [['10000001',true],['10000000',true],['9999999',false]]) {
      assert.equal(evaluateRoute(snapshot, {...route, otherAmountThreshold:minimum}, t).reviewAllowed, canReview);
    }
  });
  it('fails closed for incomplete, malformed and contradictory route amounts', () => {
    for (const value of [null, '', 'NaN', '1e7', '10.0', '-10', 10000000, '18446744073709551616','10030001']) {
      const result = evaluateRoute(snapshot, {...route, otherAmountThreshold:value}, t);
      assert.equal(result.state,'unknown');
      assert.equal(result.reviewAllowed,false);
      assert.equal(result.minimumUsdcAtomic,undefined);
    }
  });
  it('rejects every stale or mismatched identity component', () => {
    const mismatches = [
      {invoiceId:'other-id'}, {currency:'NGN'}, {fiatMinor:1001}, {invoiceExpiresAt:t+130_000},
      {inputMint:SOL}, {outputMint:SOL}, {inAmount:'40000000001'}, {requiredUsdcAtomic:'10000001'},
      {swapMode:'ExactOut'}, {expiresAt:t-1}, {expiresAt:t}, {expiresAt:payment.expiresAt+1},
    ];
    for (const mismatch of mismatches) {
      assert.equal(evaluateRoute(snapshot, {...route, ...mismatch}, t).state,'unknown',JSON.stringify(mismatch));
    }
    assert.equal(evaluateRoute(snapshot,route,t+DEMO_TTL).reviewAllowed,false);
  });
  it('only supplies fixtures for USD 10.00 and the BONK example token mint binding', () => {
    assert.equal(reviewExample(payment,'demo-sol','covers',t).state,'unknown');
    assert.equal(reviewExample({...payment,minor:160000,currency:'NGN'},'demo-bonk','covers',t).state,'unknown');
    assert.equal(reviewExample(payment,'demo-bonk','unknown',t).state,'unknown');
    assert.equal(reviewExample({...payment,expiresAt:t+5},'demo-bonk','covers',t).expiresAt,t+5);
  });
});

describe('local route review HTTP', () => {
  async function withServer(options, doTest) {
    const server = buildServer(options).listen(0,'127.0.0.1');
    await once(server,'listening');
    try { await doTest(`http://127.0.0.1:${server.address().port}`); }
    finally { await new Promise(resolve=>server.close(resolve)); }
  }
  const create = async base => {
    const r = await fetch(base+'/api/payments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({currency:'USD',amount:'10.00'})});
    assert.equal(r.status,201);
    return r.json();
  };
  it('serves all fixture states separately from the market quote and rejects expired invoice', async () => {
    let now=t;
    await withServer({now:()=>now},async base=>{
      const invoice=await create(base);
      const pay=base+'/api/payments/'+invoice.id;
      const get=async scenario=>(await fetch(pay+'/route-review?mint=demo-bonk&scenario='+scenario)).json();
      const short=await get('short');
      assert.equal(short.mode,'fixture');
      assert.equal(short.validForMs,DEMO_TTL);
      assert.equal(short.state,'underpayment');
      assert.equal((await get('covers')).reviewAllowed,true);
      assert.equal((await get('unknown')).state,'unknown');
      const market=await (await fetch(pay+'/quote?mint=demo-bonk')).json();
      assert.equal(market.quote.token,'400000');
      assert.equal(market.minimumUsdcAtomic,undefined);
      assert.equal((await fetch(pay+'/settle',{method:'POST'})).status,404);
      now=invoice.expiresAt;
      assert.equal((await fetch(pay+'/route-review?mint=demo-bonk&scenario=covers')).status,404);
    });
  });
  it('has no route fixture endpoint in live-data mode', async () => {
    const fx = async () => Response.json({ solana:{ usd:180, last_updated_at:Math.floor(Date.now()/1000) } });
    await withServer({mode:'live',key:'unit-fixture-key',fetcher:fx},async base=>{
      const invoice=await create(base);
      assert.equal((await fetch(base+'/api/payments/'+invoice.id+'/route-review?mint=demo-bonk&scenario=covers')).status,404);
    });
  });
});
