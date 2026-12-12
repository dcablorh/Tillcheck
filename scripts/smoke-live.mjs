#!/usr/bin/env node
/**
 * Live safety checkout smoke for Tillcheck.
 *
 * Without COINGECKO_API_KEY: proves fail-closed (HTTP 503, no fixture swap).
 * With a key: hits BONK safety + NGN quote and records observed citations only.
 * Never invents safety scores, prices, or checkout results.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { BONK } from '../lib/model.mjs';
import { LIVE_ALLOWLIST } from '../lib/data.mjs';
import { buildServer, liveStatus } from '../server.mjs';

const outDir = process.env.SMOKE_LIVE_OUT?.trim() || 'artifacts/live-smoke';
const startedAt = new Date().toISOString();
const key = typeof process.env.COINGECKO_API_KEY === 'string' ? process.env.COINGECKO_API_KEY.trim() : '';
const baseUrl = process.env.COINGECKO_BASE_URL;

function sanitize(value) {
  const text = JSON.stringify(value);
  if (/x-cg-(?:pro|demo)-api-key/iu.test(text) || /COINGECKO_API_KEY\s*[:=]/u.test(text)) {
    throw new Error('Refusing to write evidence that appears to contain API key material.');
  }
  if (key && text.includes(key)) {
    throw new Error('Refusing to write evidence that includes the CoinGecko key value.');
  }
  return value;
}

async function main() {
  const status = liveStatus({
    ...process.env,
    DATA_MODE: 'live',
    COINGECKO_API_KEY: key,
    ...(baseUrl ? { COINGECKO_BASE_URL: baseUrl } : {}),
  });

  const server = buildServer({
    mode: 'live',
    key: key || undefined,
    baseUrl: baseUrl || undefined,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  const evidence = {
    at: startedAt,
    repo: 'Tillcheck',
    track: '03-consumer-pay-and-check',
    status,
    allowlist: LIVE_ALLOWLIST.map(({ mint, symbol, label }) => ({ mint, symbol, label })),
    cases: [],
  };

  const configRes = await fetch(`${origin}/api/config`);
  const configBody = await configRes.json();
  evidence.cases.push({
    id: 'live-config',
    httpStatus: configRes.status,
    mode: configBody.mode,
    hasCoinGeckoKey: configBody.hasCoinGeckoKey === true,
    coingeckoHost: configBody.coingeckoHost ?? null,
    samples: configBody.samples,
    leaksKey: key ? JSON.stringify(configBody).includes(key) : false,
    passed:
      configRes.status === 200
      && configBody.mode === 'live'
      && configBody.hasCoinGeckoKey === Boolean(key)
      && configBody.key === undefined
      && !(key && JSON.stringify(configBody).includes(key)),
  });

  const safetyRes = await fetch(`${origin}/api/safety?mint=${BONK}`);
  const safetyBody = await safetyRes.json().catch(() => ({ error: 'unreadable' }));
  const noKeyFailClosed = !status.hasCoinGeckoKey
    && safetyRes.status === 503
    && typeof safetyBody.error === 'string'
    && /server-side CoinGecko Analyst key/iu.test(safetyBody.error)
    && safetyBody.safety === undefined
    && safetyBody.quote === undefined
    && safetyBody.mode !== 'demo';

  evidence.cases.push({
    id: 'no-key-fail-closed',
    attempted: !status.hasCoinGeckoKey,
    httpStatus: safetyRes.status,
    error: typeof safetyBody.error === 'string' ? safetyBody.error : null,
    passed: status.hasCoinGeckoKey ? null : noKeyFailClosed,
    note: status.hasCoinGeckoKey
      ? 'Skipped as fail-closed proof because a server key is present.'
      : 'Live safety refused without substituting demo fixtures or inventing scores.',
  });

  // Demo fixture mint must not work in live mode.
  const fixtureRes = await fetch(`${origin}/api/safety?mint=demo-bonk`);
  const fixtureBody = await fixtureRes.json().catch(() => ({}));
  evidence.cases.push({
    id: 'live-rejects-demo-mint',
    httpStatus: fixtureRes.status,
    error: typeof fixtureBody.error === 'string' ? fixtureBody.error : null,
    passed: fixtureRes.status === 400 && !fixtureBody.safety,
  });

  if (status.hasCoinGeckoKey && status.baseOk) {
    try {
      const paymentRes = await fetch(`${origin}/api/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amount: '5000', currency: 'NGN', note: 'Live smoke booking' }),
      });
      const payment = await paymentRes.json();
      if (paymentRes.status !== 201 || !payment.id) {
        evidence.cases.push({
          id: 'live-checkout',
          passed: false,
          error: typeof payment.error === 'string' ? payment.error : 'Could not create payment request.',
        });
      } else {
        const quoteRes = await fetch(`${origin}/api/payments/${payment.id}/quote?mint=${BONK}`);
        const quote = await quoteRes.json();
        const observed = {
          httpStatus: quoteRes.status,
          mode: quote.mode ?? null,
          name: quote.name ?? null,
          symbol: quote.symbol ?? null,
          safetyState: quote.safety?.state ?? null,
          safetyRows: Array.isArray(quote.safety?.rows)
            ? quote.safety.rows.map((row) => ({ label: row.label, status: row.status }))
            : null,
          quoteToken: quote.quote?.token ?? null,
          quoteUsd: quote.quote?.usd ?? null,
          quoteReason: quote.quote?.reason ?? null,
          quoteValidForMs: quote.quoteValidForMs ?? null,
          cites: Array.isArray(quote.cites)
            ? quote.cites.map((c) => ({ label: c.label, endpoint: c.endpoint, fetchedAt: c.fetchedAt }))
            : [],
          error: typeof quote.error === 'string' ? quote.error : null,
        };
        evidence.cases.push({
          id: 'live-checkout',
          paymentId: payment.id,
          passed: quoteRes.status === 200 && quote.mode === 'live' && Array.isArray(quote.cites) && quote.cites.length >= 2,
          observed,
          note: quote.quote?.token
            ? 'Observed live indicative estimate with CoinGecko citations. Not a settlement.'
            : 'Live path responded without inventing an estimate; incomplete/stale/blocked evidence stays unavailable.',
        });
      }
    } catch (error) {
      evidence.cases.push({
        id: 'live-checkout',
        passed: false,
        error: error instanceof Error ? error.message : 'Live checkout failed',
      });
    }
  } else {
    evidence.cases.push({
      id: 'live-checkout',
      passed: null,
      skipped: true,
      blocker: status.baseOk
        ? 'COINGECKO_API_KEY missing — live safety scores, prices, and checkout quotes not fetched; values not invented.'
        : 'COINGECKO_BASE_URL is not allowlisted.',
    });
  }

  // Demo mode still works independently (labeled fixtures).
  const demoServer = buildServer({ mode: 'demo' });
  demoServer.listen(0, '127.0.0.1');
  await once(demoServer, 'listening');
  const demoOrigin = `http://127.0.0.1:${demoServer.address().port}`;
  const demoPayment = await (await fetch(`${demoOrigin}/api/payments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: '5000', currency: 'NGN' }),
  })).json();
  const demoQuote = await (await fetch(`${demoOrigin}/api/payments/${demoPayment.id}/quote?mint=demo-bonk`)).json();
  evidence.cases.push({
    id: 'demo-still-labeled',
    mode: demoQuote.mode,
    citesEmpty: Array.isArray(demoQuote.cites) && demoQuote.cites.length === 0,
    passed: demoQuote.mode === 'demo' && demoQuote.quote?.token === '125000' && demoQuote.cites?.length === 0,
  });
  demoServer.close();
  server.close();

  const summary = {
    at: startedAt,
    hasCoinGeckoKey: status.hasCoinGeckoKey,
    failClosedProven: evidence.cases.some((c) => c.id === 'no-key-fail-closed' && c.passed === true),
    liveCheckoutFetched: evidence.cases.some((c) => c.id === 'live-checkout' && c.passed === true),
    blocker: status.hasCoinGeckoKey ? null : 'COINGECKO_API_KEY',
  };

  await mkdir(outDir, { recursive: true });
  const payload = sanitize({ summary, evidence });
  const stamp = startedAt.replace(/[:.]/gu, '-');
  await writeFile(`${outDir}/latest.json`, `${JSON.stringify(payload, null, 2)}\n`);
  await writeFile(`${outDir}/smoke-${stamp}.json`, `${JSON.stringify(payload, null, 2)}\n`);

  console.log(JSON.stringify(summary, null, 2));
  if (!status.hasCoinGeckoKey) {
    console.error('BLOCKER: COINGECKO_API_KEY is not set. Fail-closed path proven; live safety/checkout numbers not available.');
    process.exitCode = 0;
    return;
  }
  if (!evidence.cases.some((c) => c.id === 'live-checkout' && c.passed === true)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
