// Solana Pay transfer-request URI + inline SVG QR (no external image service).
import { createHmac } from 'node:crypto';
import qrcode from './vendor/qrcode.mjs';
import { fmtUnits } from './model.mjs';

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}
/** Deterministic 32-byte reference key for this checkout, used to find the payment on-chain. */
export function referenceFor(token, secret) {
  return base58(createHmac('sha256', secret).update('reference|' + token).digest());
}
export function solanaPayUrl({ recipient, usdcAtomic, lamports, reference, label = 'Tillcheck merchant', message = 'Tillcheck checkout' }) {
  // Devnet rehearsal requests ask for native devnet SOL (no spl-token), so anyone with faucet SOL can rehearse the flow.
  const params = [
    ...(lamports ? ['amount=' + fmtUnits(BigInt(lamports), 9)] : ['amount=' + fmtUnits(BigInt(usdcAtomic), 6), 'spl-token=' + USDC_MINT]),
    'reference=' + reference,
    'label=' + encodeURIComponent(label),
    'message=' + encodeURIComponent(message.slice(0, 80) || 'Tillcheck checkout'),
  ];
  return 'solana:' + recipient + '?' + params.join('&');
}
/** Render text as a standalone SVG QR code (error correction M, 4-module quiet zone). */
export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const count = qr.getModuleCount();
  const size = count + 8;
  let d = '';
  for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) d += 'M' + (c + 4) + ' ' + (r + 4) + 'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Solana Pay QR code" shape-rendering="crispEdges">'
    + '<rect width="' + size + '" height="' + size + '" fill="#ffffff"/><path fill="#111111" d="' + d + '"/></svg>';
}
