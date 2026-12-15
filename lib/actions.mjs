// Solana Actions (Blinks) for Devnet rehearsal checkouts: native SOL transfer + Solana Pay reference.
// The server builds an unsigned legacy transaction; the payer's wallet signs and sends it.
import { createHash } from 'node:crypto';
import { base58, USDC_MINT } from './solana-pay.mjs';
import { DEVNET_SOLANA_RPC } from './settlement.mjs';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const DEVNET_CHAIN_ID = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
export const MAINNET_CHAIN_ID = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
export const chainIdFor = (cluster) => (cluster === 'devnet' ? DEVNET_CHAIN_ID : MAINNET_CHAIN_ID);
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
      : 'Pays ' + amountLabel + ' on Solana mainnet. USDC is a digital dollar. The amount was locked from the CoinGecko fiat rate when the request was created. Data by CoinGecko API.',
    label: 'Pay ' + amountLabel,
  };
}

// Mainnet USDC: SPL transfer_checked into the merchant's associated token account.
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const P = (1n << 255n) - 19n;
function modPow(b, e, m) { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
const modInv = (a) => modPow(((a % P) + P) % P, P - 2n, P);
const D = (P - 121665n) * modInv(121666n) % P;
/** True when the 32 bytes decode to a point on the ed25519 curve (such a value can never be a program derived address). */
export function isOnCurve(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = y * y % P;
  const u = (y2 - 1n + P) % P;
  const v = (D * y2 + 1n) % P;
  const w = u * modInv(v) % P;
  return w === 0n || modPow(w, (P - 1n) / 2n, P) === 1n;
}
export function findProgramAddress(seeds, programId) {
  const program = base58Decode(programId);
  for (let bump = 255; bump >= 0; bump--) {
    const hash = createHash('sha256');
    for (const seed of seeds) hash.update(seed);
    hash.update(Uint8Array.of(bump)).update(program).update('ProgramDerivedAddress');
    const out = new Uint8Array(hash.digest());
    if (!isOnCurve(out)) return base58(out);
  }
  throw new Error('No program address found.');
}
export const ataFor = (owner, mint = USDC_MINT) => findProgramAddress([base58Decode(owner), base58Decode(TOKEN_PROGRAM), base58Decode(mint)], ATA_PROGRAM);

/**
 * Unsigned legacy transaction: create the merchant's USDC token account if it is missing (the payer funds its rent),
 * then transfer_checked payer -> merchant with the Solana Pay reference as an extra read-only key.
 */
export function buildUsdcTransfer({ payer, recipient, reference, usdcAtomic, recentBlockhash, mint = USDC_MINT, decimals = 6 }) {
  const amount = BigInt(usdcAtomic);
  if (amount <= 0n || amount >= 1n << 64n) throw new Error('Invalid amount.');
  // 0 payer (signer, writable) | 1 payer USDC account, 2 merchant USDC account (writable) | 3 merchant, 4 mint, 5 system, 6 token program, 7 reference, 8 ATA program (read-only)
  const keys = [payer, ataFor(payer, mint), ataFor(recipient, mint), recipient, mint, '11111111111111111111111111111111', TOKEN_PROGRAM, reference, ATA_PROGRAM, recentBlockhash].map(base58Decode);
  if (keys.some((k) => !k)) throw new Error('Invalid public key or blockhash.');
  const transfer = new Uint8Array(10);
  transfer[0] = 12;
  new DataView(transfer.buffer).setBigUint64(1, amount, true);
  transfer[9] = decimals;
  const message = [
    1, 0, 6, // 1 signer; 0 read-only signers; 6 read-only non-signers
    9, ...keys.slice(0, 9).flatMap((k) => [...k]),
    ...keys[9],
    2,
    8, 6, 0, 2, 3, 4, 5, 6, 1, 1, // create-idempotent: payer, merchant USDC account, merchant, mint, system, token program
    6, 5, 1, 4, 2, 0, 7, transfer.length, ...transfer, // transfer_checked: source, mint, merchant USDC account, payer (owner), reference
  ];
  return Uint8Array.from([1, ...new Uint8Array(64), ...message]);
}

const fmt6 = (n) => { const s = String(n).padStart(7, '0'); return (s.slice(0, -6) + '.' + s.slice(-6)).replace(/0+$/, '').replace(/\.$/, '.00').replace(/\.(\d)$/, '.$10'); };
/**
 * Plain-language pre-check for a mainnet payment: does the paying wallet hold the USDC and a little SOL for fees?
 * Returns a message, or null when it looks fine or the RPC could not answer (the wallet still has the final say).
 */
export async function mainnetPayerShortfall({ fetcher = fetch, rpcUrl, payer, usdcAtomic, merchant }) {
  const call = async (method, params) => {
    const res = await fetcher(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(6_000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const body = await res.json();
    if (body?.error && /could not find account/i.test(String(body.error.message))) return { value: null, missing: true };
    return body?.result;
  };
  try {
    const [sol, usdc, merchantAccount] = await Promise.all([
      call('getBalance', [payer, { commitment: 'confirmed' }]),
      call('getTokenAccountBalance', [ataFor(payer), { commitment: 'confirmed' }]),
      merchant ? call('getAccountInfo', [ataFor(merchant), { commitment: 'confirmed', encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]) : null,
    ]);
    if (usdc === undefined || sol === undefined) return null;
    const have = BigInt(usdc?.value?.amount ?? '0');
    const due = BigInt(usdcAtomic);
    if (have === 0n) return 'This wallet has no USDC on Solana yet. Add USDC to the wallet, then try again.';
    if (have < due) return 'This wallet has ' + fmt6(have) + ' USDC, but this checkout needs ' + fmt6(due) + ' USDC. Add a little more USDC and try again.';
    const needsRent = merchant && merchantAccount && merchantAccount.value === null;
    const minSol = needsRent ? 2_100_000n : 10_000n;
    if (BigInt(sol?.value ?? 0) < minSol) return 'This wallet needs a little SOL to cover the Solana network fee (about ' + (needsRent ? '0.003' : '0.00001') + ' SOL). Add some SOL and try again.';
  } catch { return null; }
  return null;
}

export async function latestBlockhash(fetcher = fetch, rpcUrl = DEVNET_SOLANA_RPC, label = 'Devnet') {
  const r = await fetcher(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] }) });
  const j = await r.json();
  const hash = j?.result?.value?.blockhash;
  if (!base58Decode(hash)) throw new Error(label + ' RPC did not return a blockhash.');
  return hash;
}

export const latestDevnetBlockhash = (fetcher, rpcUrl) => latestBlockhash(fetcher, rpcUrl, 'Devnet');
export { base58 };
