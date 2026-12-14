// Solana Actions (Blinks) for Devnet rehearsal checkouts: native SOL transfer + Solana Pay reference.
// The server builds an unsigned legacy transaction; the payer's wallet signs and sends it.
import { base58 } from './solana-pay.mjs';
import { DEVNET_SOLANA_RPC } from './settlement.mjs';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const DEVNET_CHAIN_ID = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
export const ACTION_HEADERS = Object.freeze({
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
  'access-control-allow-headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding',
  'access-control-expose-headers': 'X-Action-Version, X-Blockchain-Ids',
  'x-action-version': '2.4',
  'x-blockchain-ids': DEVNET_CHAIN_ID,
});

export function base58Decode(text) {
  if (typeof text !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return null;
  let n = 0n;
  for (const c of text) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  const out = [];
  while (n > 0n) { out.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of text) { if (c === '1') out.unshift(0); else break; }
  return out.length === 32 ? Uint8Array.from(out) : null;
}

/** Unsigned legacy transaction: SystemProgram.transfer(payer -> recipient, lamports) with the reference as a read-only key. */
export function buildSolTransfer({ payer, recipient, reference, lamports, recentBlockhash }) {
  const keys = [payer, recipient, reference, '11111111111111111111111111111111', recentBlockhash].map(base58Decode);
  if (keys.some((k) => !k)) throw new Error('Invalid public key or blockhash.');
  const amount = BigInt(lamports);
  if (amount <= 0n) throw new Error('Invalid amount.');
  const data = new Uint8Array(12);
  const view = new DataView(data.buffer);
  view.setUint32(0, 2, true);
  view.setBigUint64(4, amount, true);
  const message = [
    1, 0, 2, // 1 signer; 0 read-only signers; 2 read-only non-signers (reference, system program)
    4, ...keys[0], ...keys[1], ...keys[2], ...keys[3],
    ...keys[4],
    1, 3, 3, 0, 1, 2, data.length, ...data,
  ];
  return Uint8Array.from([1, ...new Uint8Array(64), ...message]);
}

export function actionMetadata(payment, { origin, amountLabel }) {
  const devnet = payment.cluster === 'devnet';
  return {
    type: 'action',
    icon: origin + '/tillform-mark.svg',
    title: 'Tillform checkout' + (payment.note ? ': ' + payment.note : ''),
    description: devnet
      ? 'Devnet rehearsal. Pays ' + amountLabel + ' in devnet SOL, priced from the CoinGecko SOL fiat rate. Data by CoinGecko API.'
      : 'This request settles in mainnet USDC. Open the link and scan the Solana Pay QR to pay.',
    label: devnet ? 'Pay ' + amountLabel : 'Open checkout',
    ...(devnet ? {} : { disabled: true, error: { message: 'Blink payment is available for Devnet rehearsal requests only.' } }),
  };
}

export async function latestDevnetBlockhash(fetcher = fetch, rpcUrl = DEVNET_SOLANA_RPC) {
  const r = await fetcher(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] }) });
  const j = await r.json();
  const hash = j?.result?.value?.blockhash;
  if (!base58Decode(hash)) throw new Error('Devnet RPC did not return a blockhash.');
  return hash;
}

export { base58 };
