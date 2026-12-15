import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { buildServer } from '../server.mjs';
import { merchantPrice } from '../lib/model.mjs';
import { signPayment } from '../lib/link-token.mjs';
import { referenceFor, base58 } from '../lib/solana-pay.mjs';
import { buildSolTransfer, buildUsdcTransfer, ataFor, isOnCurve, base58Decode, mainnetPayerShortfall, TOKEN_PROGRAM, ATA_PROGRAM, MAINNET_CHAIN_ID } from '../lib/actions.mjs';
import { USDC_MINT } from '../lib/solana-pay.mjs';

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
      const mmeta = await fetch(base + '/api/actions/pay/' + mainnet);
      assert.equal(mmeta.headers.get('x-blockchain-ids'), MAINNET_CHAIN_ID);
      const mbody = await mmeta.json();
      assert.equal(mbody.disabled, undefined);
      assert.equal(mbody.label, 'Pay 1 USDC (USD 1.00)');
      assert.match(mbody.description, /Data by CoinGecko API/);
    } finally { server.close(); }
  });

  it('serves a mainnet USDC transaction and explains a short wallet in plain words', async () => {
    const calls = [];
    let usdc = '5000000';
    const fetcher = async (url, init) => {
      const { method, params } = JSON.parse(init.body);
      calls.push(method);
      assert.doesNotMatch(String(url), /devnet/);
      if (method === 'getLatestBlockhash') return Response.json({ result: { value: { blockhash } } });
      if (method === 'getBalance') return Response.json({ result: { value: 5_000_000 } });
      if (method === 'getTokenAccountBalance') return usdc === null ? Response.json({ error: { code: -32602, message: 'Invalid param: could not find account' } }) : Response.json({ result: { value: { amount: usdc } } });
      if (method === 'getAccountInfo') return Response.json({ result: { value: null } });
      throw new Error('unexpected ' + method);
    };
    const server = buildServer({ linkSecret: secret, fetcher }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const post = (token) => fetch(base + '/api/actions/pay/' + token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: payer }) });
    try {
      const token = signPayment(merchantPrice({ currency: 'USD', amount: '1.00', wallet }), { secret, usdcAtomic: '1000000' });
      const ok = await post(token);
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get('x-blockchain-ids'), MAINNET_CHAIN_ID);
      const { transaction, type } = await ok.json();
      assert.equal(type, 'transaction');
      const tx = Buffer.from(transaction, 'base64');
      assert.ok(tx.length < 1232);
      assert.equal(base58(tx.subarray(65 + 4 + 32 * 7, 65 + 4 + 32 * 8)), referenceFor(token, secret));
      usdc = '200000';
      const low = await post(token);
      assert.equal(low.status, 400);
      assert.match((await low.json()).message, /has 0\.20 USDC, but this checkout needs 1\.00 USDC/);
      usdc = '0';
      assert.match((await (await post(token)).json()).message, /no USDC on Solana yet/);
      usdc = null;
      assert.match((await (await post(token)).json()).message, /no USDC on Solana yet/);
      const none = signPayment(merchantPrice({ currency: 'USD', amount: '1.00' }), { secret, usdcAtomic: '1000000' });
      assert.equal((await post(none)).status, 400);
    } finally { server.close(); }
  });

  it('builds the mainnet USDC transfer: derived token accounts, create-if-missing, transfer_checked and the reference key', () => {
    // A real mainnet wallet and its USDC associated token account (read from chain).
    assert.equal(ataFor('CsVdJ8WH8Q9eHSTRpwtwN3TYApm24QnLKYUMNxJ3DaED'), 'BZP7eTQqi4M7XXWci3rVcM3kJsTCHqdpBewLa6aCyZVu');
    assert.equal(isOnCurve(base58Decode(wallet)), true);
    assert.equal(isOnCurve(base58Decode(ataFor(wallet))), false);
    const reference = '11111111111111111111111111111112';
    const tx = buildUsdcTransfer({ payer, recipient: wallet, reference, usdcAtomic: '1234567', recentBlockhash: blockhash });
    assert.equal(tx[0], 1);
    const msg = tx.subarray(65);
    assert.deepEqual([...msg.subarray(0, 4)], [1, 0, 6, 9]);
    const key = (i) => base58(msg.subarray(4 + 32 * i, 36 + 32 * i));
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(key),
      [payer, ataFor(payer), ataFor(wallet), wallet, USDC_MINT, '11111111111111111111111111111111', TOKEN_PROGRAM, reference, ATA_PROGRAM]);
    const rest = msg.subarray(4 + 32 * 9);
    assert.equal(base58(rest.subarray(0, 32)), blockhash);
    assert.deepEqual([...rest.subarray(32, 32 + 19)], [2, 8, 6, 0, 2, 3, 4, 5, 6, 1, 1, 6, 5, 1, 4, 2, 0, 7, 10]);
    const data = new DataView(rest.buffer, rest.byteOffset + 32 + 19 + 0, 10);
    assert.equal(data.getUint8(0), 12);
    assert.equal(data.getBigUint64(1, true), 1234567n);
    assert.equal(data.getUint8(9), 6);
    assert.throws(() => buildUsdcTransfer({ payer, recipient: wallet, reference, usdcAtomic: '0', recentBlockhash: blockhash }), /Invalid amount/);
  });

  it('fails open when the RPC cannot answer, so the wallet keeps the final say', async () => {
    const down = async () => { throw new Error('offline'); };
    assert.equal(await mainnetPayerShortfall({ fetcher: down, rpcUrl: 'https://rpc.example', payer, usdcAtomic: '1000000', merchant: wallet }), null);
  });
});
