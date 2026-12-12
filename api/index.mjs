// Vercel serverless adapter: routes every request into the existing node:http handler.
// Secrets stay server-side in Vercel env vars (never NEXT_PUBLIC_*).
import { buildServer } from '../server.mjs';
import { DEFAULT_COINGECKO_BASE_URL } from '../lib/data.mjs';

const baseFromEnv = (process.env.COINGECKO_BASE_URL ?? '').trim();
const server = buildServer({
  mode: process.env.DATA_MODE ?? 'demo',
  key: process.env.COINGECKO_API_KEY,
  linkSecret: process.env.TILLCHECK_LINK_SECRET,
  solanaRpcUrl: process.env.SOLANA_RPC_URL,
  baseUrl: baseFromEnv || DEFAULT_COINGECKO_BASE_URL,
});
export default function handler(req, res) {
  server.emit('request', req, res);
}
