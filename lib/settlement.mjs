// Read-only settlement check: find the Solana Pay reference on-chain and confirm the USDC landed.
import { USDC } from './model.mjs';

export const DEFAULT_SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
export const DEVNET_SOLANA_RPC = 'https://api.devnet.solana.com';
export const solscanTx = (signature, cluster) => 'https://solscan.io/tx/' + signature + (cluster === 'devnet' ? '?cluster=devnet' : '');

/** Devnet rehearsal: find the reference on Devnet and confirm the merchant's SOL balance rose by at least the invoice lamports. */
export async function checkSolSettlement({ fetcher = fetch, rpcUrl = DEVNET_SOLANA_RPC, reference, recipient, lamports }) {
  if (!recipient || !lamports) return { state: 'unavailable', reason: 'This rehearsal has no settlement wallet, so there is nothing to confirm.' };
  let signatures;
  try {
    signatures = await rpc(fetcher, rpcUrl, 'getSignaturesForAddress', [reference, { limit: 10, commitment: 'confirmed' }]);
  } catch {
    return { state: 'unavailable', reason: 'Solana Devnet RPC did not respond. Settlement is not confirmed.' };
  }
  if (!Array.isArray(signatures) || signatures.length === 0) {
    return { state: 'pending', reason: 'No Devnet transaction with this checkout reference yet. Not paid.' };
  }
  const due = BigInt(lamports);
  for (const sig of signatures) {
    if (sig?.err) continue;
    let tx;
    try { tx = await rpc(fetcher, rpcUrl, 'getTransaction', [sig.signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]); }
    catch { continue; }
    if (!tx?.meta || tx.meta.err) continue;
    const keys = (tx.transaction?.message?.accountKeys ?? []).map(k => typeof k === 'string' ? k : k?.pubkey);
    const i = keys.indexOf(recipient);
    if (i < 0) continue;
    const received = BigInt(tx.meta.postBalances?.[i] ?? 0) - BigInt(tx.meta.preBalances?.[i] ?? 0);
    if (received >= due) {
      return { state: 'confirmed', signature: sig.signature, receivedLamports: received.toString(), slot: sig.slot ?? null,
        reason: 'Settled on Devnet: the merchant wallet received the rehearsal amount in devnet SOL (no real value) in a confirmed transaction.' };
    }
    if (received > 0n) {
      return { state: 'short', signature: sig.signature, receivedLamports: received.toString(),
        reason: 'A Devnet transfer with this reference arrived but is below the rehearsal amount. Not fully paid.' };
    }
  }
  return { state: 'pending', reason: 'Devnet transactions reference this checkout, but none delivered the rehearsal amount yet. Not paid.' };
}

async function rpc(fetcher, url, method, params) {
  const res = await fetcher(url, { method: 'POST', signal: AbortSignal.timeout(8_000), redirect: 'error',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (!res.ok) throw new Error('Solana RPC HTTP ' + res.status);
  const body = await res.json();
  if (body.error) throw new Error('Solana RPC error');
  return body.result;
}

export async function checkSettlement({ fetcher = fetch, rpcUrl = DEFAULT_SOLANA_RPC, reference, recipient, usdcAtomic }) {
  if (!recipient || !usdcAtomic) return { state: 'unavailable', reason: 'This request has no settlement wallet, so there is nothing to confirm.' };
  let signatures;
  try {
    signatures = await rpc(fetcher, rpcUrl, 'getSignaturesForAddress', [reference, { limit: 10, commitment: 'confirmed' }]);
  } catch {
    return { state: 'unavailable', reason: 'Solana RPC did not respond. Settlement is not confirmed.' };
  }
  if (!Array.isArray(signatures) || signatures.length === 0) {
    return { state: 'pending', reason: 'No transaction with this checkout reference yet. Not paid.' };
  }
  const due = BigInt(usdcAtomic);
  for (const sig of signatures) {
    if (sig?.err) continue;
    let tx;
    try { tx = await rpc(fetcher, rpcUrl, 'getTransaction', [sig.signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]); }
    catch { continue; }
    if (!tx?.meta || tx.meta.err) continue;
    const amount = (list) => (list ?? []).filter(b => b?.owner === recipient && b?.mint === USDC)
      .reduce((sum, b) => sum + BigInt(b.uiTokenAmount?.amount ?? '0'), 0n);
    const received = amount(tx.meta.postTokenBalances) - amount(tx.meta.preTokenBalances);
    if (received >= due) {
      return { state: 'confirmed', signature: sig.signature, receivedUsdcAtomic: received.toString(), slot: sig.slot ?? null,
        reason: 'Settled: the merchant wallet received the USDC invoice amount in a confirmed transaction.' };
    }
    if (received > 0n) {
      return { state: 'short', signature: sig.signature, receivedUsdcAtomic: received.toString(),
        reason: 'A transfer with this reference arrived but is below the invoice amount. Not fully paid.' };
    }
  }
  return { state: 'pending', reason: 'Transactions reference this checkout, but none delivered the USDC invoice amount yet. Not paid.' };
}
