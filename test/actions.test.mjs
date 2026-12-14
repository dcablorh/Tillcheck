import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { buildServer } from '../server.mjs';
import { merchantPrice } from '../lib/model.mjs';
import { signPayment } from '../lib/link-token.mjs';
import { referenceFor, base58 } from '../lib/solana-pay.mjs';
import { buildSolTransfer, base58Decode } from '../lib/actions.mjs';

const secret = 'test-secret-0123456789abcdef';
const wallet = 'Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS';
const payer = 'J5iaYE9q1R7DviTtGotnmvPVzApVQJSV5JMkvdTLuMBV';
const blockhash = 'EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k';

describe('Solana Actions (Devnet rehearsal Blink)', () => {
  it('builds a one-signer SOL transfer that carries the reference key', () => {
    const reference = '11111111111111111111111111111112';
    const tx = buildSolTransfer({ payer, recipient: wallet, reference, lamports: '7350239', recentBlockhash: blockhash });
    assert.equal(tx[0], 1);
    assert.ok(tx.subarray(1, 65).every((b) => b === 0));
    const msg = tx.subarray(65);
    assert.deepEqual([...msg.subarray(0, 4)], [1, 0, 2, 4]);
    const key = (i) => base58(msg.subarray(4 + 32 * i, 36 + 32 * i));
    assert.equal(key(0), payer); assert.equal(key(1), wallet); assert.equal(key(2), reference);
    assert.equal(key(3), '11111111111111111111111111111111');
    assert.equal(base58(msg.subarray(132, 164)), blockhash);
    const ix = msg.subarray(164);
    assert.deepEqual([...ix.subarray(0, 6)], [1, 3, 3, 0, 1, 2]);
    const data = new DataView(ix.buffer, ix.byteOffset + 7, 12);
    assert.equal(data.getUint32(0, true), 2);
    assert.equal(data.getBigUint64(4, true), 7350239n);
    assert.equal(base58Decode('not-a-key'), null);
  });

  it('serves actions.json, GET metadata with CORS, and an unsigned transaction on POST', async () => {
    const fetcher = async (url, init) => {
      const { method } = JSON.parse(init.body);
      assert.equal(method, 'getLatestBlockhash');
      assert.match(String(url), /devnet/);
      return Response.json({ result: { value: { blockhash } } });
    };
    const server = buildServer({ linkSecret: secret, fetcher }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
      const rules = await fetch(base + '/actions.json');
      assert.equal(rules.headers.get('access-control-allow-origin'), '*');
      assert.deepEqual((await rules.json()).rules[0], { pathPattern: '/pay/*', apiPath: '/api/actions/pay/*' });
      const token = signPayment(merchantPrice({ currency: 'GHS', amount: '5.00', wallet, cluster: 'devnet', note: 'Kenkey' }), { secret, usdcAtomic: '450000', lamports: '7350239' });
      const meta = await (await fetch(base + '/api/actions/pay/' + token)).json();
      assert.equal(meta.type, 'action');
      assert.match(meta.label, /^Pay 0\.007350239 SOL \(GHS 5\.00\)$/);
      assert.match(meta.description, /Data by CoinGecko API/);
      const post = await fetch(base + '/api/actions/pay/' + token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: payer }) });
      assert.equal(post.status, 200);
      const { transaction, type } = await post.json();
      assert.equal(type, 'transaction');
      const tx = Buffer.from(transaction, 'base64');
      assert.equal(base58(tx.subarray(65 + 4 + 64, 65 + 4 + 96)), referenceFor(token, secret));
      const bad = await fetch(base + '/api/actions/pay/' + token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: 'nope' }) });
      assert.equal(bad.status, 400);
      const mainnet = signPayment(merchantPrice({ currency: 'USD', amount: '1.00', wallet }), { secret, usdcAtomic: '1000000' });
      const mmeta = await (await fetch(base + '/api/actions/pay/' + mainnet)).json();
      assert.equal(mmeta.disabled, true);
      assert.equal((await fetch(base + '/api/actions/pay/' + mainnet, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: payer }) })).status, 400);
    } finally { server.close(); }
  });
});
