// Read-only check of the mainnet USDC transaction builder: simulates the unsigned transaction on Solana mainnet
// (sigVerify off, fresh blockhash) from a USDC-holding account, so no funds move and nothing is signed or sent.
// Usage: node scripts/simulate-mainnet.mjs <payer-with-usdc> <merchant> [usdcAtomic]
import { buildUsdcTransfer, ataFor, latestBlockhash } from '../lib/actions.mjs';
import { DEFAULT_SOLANA_RPC } from '../lib/settlement.mjs';
const [payer, merchant, atomic = '10000'] = process.argv.slice(2);
if (!payer || !merchant) { console.error('Usage: node scripts/simulate-mainnet.mjs <payer-with-usdc> <merchant> [usdcAtomic]'); process.exit(2); }
const rpc = async (method, params) => (await (await fetch(DEFAULT_SOLANA_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json());
const blockhash = await latestBlockhash(fetch, DEFAULT_SOLANA_RPC, 'Mainnet');
const reference = '11111111111111111111111111111112';
const tx = buildUsdcTransfer({ payer, recipient: merchant, reference, usdcAtomic: atomic, recentBlockhash: blockhash });
console.log('payer USDC account', ataFor(payer), '| merchant USDC account', ataFor(merchant));
const sim = await rpc('simulateTransaction', [Buffer.from(tx).toString('base64'), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
console.log(JSON.stringify({ err: sim.result?.value?.err ?? sim.error ?? null, unitsConsumed: sim.result?.value?.unitsConsumed, logs: sim.result?.value?.logs }, null, 1));
