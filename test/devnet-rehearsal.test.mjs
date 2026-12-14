import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { merchantPrice, requiredLamports } from '../lib/model.mjs';
import { signPayment, openPayment } from '../lib/link-token.mjs';
import { solanaPayUrl } from '../lib/solana-pay.mjs';
import { checkSolSettlement, solscanTx } from '../lib/settlement.mjs';

const secret = 'test-secret-0123456789abcdef';
const wallet = 'Brgnq1hnyB679MmeRqaNBziVpXWwaqnaQrBdKabkNoSS';
const reference = '11111111111111111111111111111112';

describe('Devnet rehearsal', () => {
  it('needs a settlement wallet and survives the signed link round trip', () => {
    assert.throws(() => merchantPrice({ currency: 'USD', amount: '1.00', cluster: 'devnet' }), /settlement wallet/);
    const price = merchantPrice({ currency: 'USD', amount: '1.00', wallet, cluster: 'devnet' });
    assert.equal(price.cluster, 'devnet');
    const lamports = requiredLamports(price, { usd: 125 });
    assert.equal(lamports, '8000000');
    const token = signPayment(price, { secret, usdcAtomic: '1000000', lamports });
    const p = openPayment(token, { secret });
    assert.equal(p.cluster, 'devnet');
    assert.equal(p.lamports, '8000000');
    const mainnet = openPayment(signPayment(merchantPrice({ currency: 'USD', amount: '1.00', wallet }), { secret, usdcAtomic: '1000000' }), { secret });
    assert.equal(mainnet.cluster, 'mainnet-beta');
    assert.equal(mainnet.lamports, null);
  });
  it('rounds lamports up so the merchant is never short', () => {
    assert.equal(requiredLamports({ minor: 1, currency: 'GHS' }, { ghs: 3 }), '3333334');
    assert.equal(requiredLamports({ minor: 100, currency: 'GHS' }, {}), null);
  });
  it('asks for native SOL with no spl-token on Devnet', () => {
    const url = solanaPayUrl({ recipient: wallet, lamports: '8000000', reference, label: 'Tillform devnet rehearsal' });
    assert.match(url, /^solana:Brgn[^?]+\?amount=0\.008&reference=/);
    assert.doesNotMatch(url, /spl-token/);
    assert.match(solanaPayUrl({ recipient: wallet, usdcAtomic: '1000000', reference }), /spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/);
  });
  it('confirms only when the merchant SOL balance rose by the rehearsal amount', async () => {
    const fake = (delta, err = null) => async (_url, init) => {
      const { method } = JSON.parse(init.body);
      if (method === 'getSignaturesForAddress') return Response.json({ result: [{ signature: 'Sig1', slot: 7, err: null }] });
      return Response.json({ result: { meta: { err, preBalances: [100, 0, 1], postBalances: [90, delta, 1] },
        transaction: { message: { accountKeys: [{ pubkey: 'Payer' }, { pubkey: wallet }, { pubkey: reference }] } } } });
    };
    assert.equal((await checkSolSettlement({ fetcher: fake(8000000), reference, recipient: wallet, lamports: '8000000' })).state, 'confirmed');
    assert.equal((await checkSolSettlement({ fetcher: fake(10), reference, recipient: wallet, lamports: '8000000' })).state, 'short');
    assert.equal((await checkSolSettlement({ fetcher: fake(8000000, { x: 1 }), reference, recipient: wallet, lamports: '8000000' })).state, 'pending');
    const none = async () => Response.json({ result: [] });
    assert.equal((await checkSolSettlement({ fetcher: none, reference, recipient: wallet, lamports: '8000000' })).state, 'pending');
    assert.equal(solscanTx('Sig1', 'devnet'), 'https://solscan.io/tx/Sig1?cluster=devnet');
  });
});
