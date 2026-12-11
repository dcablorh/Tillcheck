const main = document.querySelector('main');
const states = { okay: 'No major flags in this check', caution: 'Review the flags', block: 'Preview blocked', unknown: 'Not enough data' };
const rowLabels = { okay: 'No flag', caution: 'Review', block: 'Flagged', unknown: 'Unverified' };
let config;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (amount, currency) => new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(amount);
const tokenFormat = (raw) => {
  const [whole, part] = raw.split('.');
  return BigInt(whole).toLocaleString('en-US') + (part ? '.' + part : '');
};
// Use duration from the server, not comparisons to a possibly skewed client wall clock.
const stamp = () => ({ mono: performance.now(), wall: Date.now() });
const elapsed = (started) => Math.max(performance.now() - started.mono, Date.now() - started.wall, 0);
const left = (started, duration) => Number.isFinite(duration) ? Math.max(0, duration - elapsed(started)) : 0;
const sourceLine = () => config.mode === 'demo'
  ? 'Demo data · Fictional prices and safety signals'
  : 'Read-only data · No payments or wallet connections';
const tokenField = () => config.mode === 'demo'
  ? `<div class="field"><label for="mint">Example token</label><select id="mint" name="mint">${config.samples.map(([mint, label]) => `<option value="${esc(mint)}">${esc(label)}</option>`).join('')}</select></div>`
  : `<div class="field"><label for="mint">Solana mint address</label><input id="mint" name="mint" required minlength="32" maxlength="44" autocomplete="off" spellcheck="false" placeholder="Paste the full mint address"></div>
     <div class="action-row">${config.samples.map(([mint, label]) => `<button type="button" class="ghost sml" data-mint="${esc(mint)}">Use ${esc(label)}</button>`).join('')}</div>`;
const heading = (tag, title, detail) => `<div class="lead"><span class="eyebrow">${tag}</span><h1>${title}</h1><p>${detail}</p><p class="pill">${sourceLine()}</p></div>`;
async function api(path, params, signal) {
  const request = params === undefined ? { signal } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal,
  };
  try {
    const res = await fetch(path, request);
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Could not load the preview.');
    return result;
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('The preview could not connect. Try again.');
    throw error;
  }
}
function merchant() {
  document.title = 'Create a request · Tillcheck';
  main.innerHTML = `<div class="layout">
    ${heading('Merchant preview', 'Price it in your currency.', 'Set a local price for your customer. They can preview a Solana token estimate and see potential risks before any payment.')}
    <div class="card"><h2>Create a payment request</h2><p class="sub">This creates a preview link, not a bill or payment.</p>
      <form id="create"><div class="grid">
        <div class="field"><label for="amount">Amount</label><input inputmode="decimal" id="amount" name="amount" type="text" value="5000" required maxlength="10" autocomplete="off"></div>
        <div class="field"><label for="currency">Currency</label><select id="currency" name="currency">${config.currencies.map(c => `<option ${c === 'NGN' ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="note">Note <span class="sub">(optional)</span></label><input id="note" name="note" maxlength="120" placeholder="e.g. Studio booking" aria-describedby="note-hint"><small id="note-hint" class="sub">Visible to anyone with the link. Don’t include personal information.</small></div>
      <button class="full">Create preview link</button><p class="error" id="err" role="alert"></p></form>
      <div class="line" id="link-card" hidden><h3>Preview link ready</h3><p class="break"><a id="checkout-link" href="/">Open checkout preview</a></p><div class="action-row"><button class="ghost" type="button" id="copy">Copy link</button></div><p role="status" class="sub" id="copy-status"></p><p class="sub">Expires in 24 hours or when this demo server restarts.</p></div>
    </div></div>`;
  const form = document.querySelector('#create');
  const err = document.querySelector('#err');
  const link = document.querySelector('#checkout-link');
  const share = document.querySelector('#link-card');
  const copyStatus = document.querySelector('#copy-status');
  form.addEventListener('input', () => { share.hidden = true; err.textContent = ''; copyStatus.textContent = ''; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true; btn.textContent = 'Creating link…';
    err.textContent = ''; share.hidden = true; copyStatus.textContent = '';
    const input = Object.fromEntries(new FormData(form));
    const fields = Array.from(form.querySelectorAll('input,select'));
    fields.forEach(field => field.disabled = true);
    try {
      const payment = await api('/api/payments', input);
      link.href = '/pay/' + encodeURIComponent(payment.id);
      share.hidden = false;
      link.focus();
    } catch (error) { err.textContent = error.message; }
    finally { fields.forEach(field => field.disabled = false); btn.disabled = false; btn.textContent = 'Create preview link'; }
  });
  document.querySelector('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link.href); copyStatus.textContent = 'Link copied.'; }
    catch { copyStatus.textContent = 'Copy isn’t available here. Use the checkout link above.'; }
  });
}
function tokenResults(result) {
  const badge = `<span class="pill" data-state="${esc(result.safety.state)}">${esc(states[result.safety.state])}</span>`;
  const rows = `<ul class="evidence">${result.safety.rows.map(row => `<li><h3>${esc(row.label)}</h3><span class="pill" data-state="${esc(row.status)}">${esc(rowLabels[row.status])}</span><p>${esc(row.text)}</p></li>`).join('')}</ul>`;
  const quote = result.quote ? `<div class="line" id="market-estimate"><h3>Indicative market estimate</h3><div id="market-estimate-value">${result.quote.token
    ? `<p class="amount">${esc(tokenFormat(result.quote.token))} ${esc(result.symbol)}</p><p class="sub">${result.quote.usd === '0.00' ? 'Less than USD 0.01' : 'About USD ' + esc(result.quote.usd)}. Indicative only: this excludes network fees and slippage and is not a swap quote.</p>`
    : `<p>${esc(result.quote.reason)}</p>`}</div></div>` : '';
  const sources = result.cites.length
    ? `<details class="citations"><summary>Data by CoinGecko API · Sources</summary><ul>${result.cites.map(c => `<li><a href="${esc(c.url)}" rel="noreferrer">${esc(c.label)}</a><br><code>${esc(c.endpoint)}</code><br>Fetched ${esc(c.fetchedAt)}</li>`).join('')}</ul></details>`
    : '<p class="citations">Illustrative test fixtures, not live CoinGecko data.</p>';
  return `<div class="line"><h2 id="result-title" tabindex="-1">${esc(result.name)}</h2>
    ${result.mode === 'live' ? `<p class="sub break">Solana mint: ${esc(result.mint)}</p>` : ''}
    <p>${badge}</p>${rows}<p class="sub">This check doesn’t prove that a token is safe or can be swapped.</p>${quote}${sources}</div>`;
}
function attachCheck(path) {
  const form = document.querySelector('#check');
  const status = document.querySelector('#progress');
  const result = document.querySelector('#result');
  const button = form.querySelector('button[type=submit]');
  const err = document.querySelector('#err');
  let request, quoteTimer, quoteDeadline;
  function refreshExpiry() {
    if (!quoteDeadline || left(quoteDeadline.started, quoteDeadline.duration) > 0) return;
    quoteDeadline = null;
    clearTimeout(quoteTimer);
    const value = result.querySelector('#market-estimate-value');
    if (value) value.textContent = 'The market estimate expired. Check the token again for a new estimate.';
    status.textContent = 'Market estimate expired.';
  }
  document.addEventListener('visibilitychange', refreshExpiry);
  window.addEventListener('pageshow', refreshExpiry);
  function clear() {
    if (request) request.abort();
    quoteDeadline = null;
    clearTimeout(quoteTimer);
    status.textContent = '';
    result.replaceChildren();
    err.textContent = '';
    button.disabled = false;
  }
  form.addEventListener('input', clear);
  form.querySelectorAll('[data-mint]').forEach(b => b.addEventListener('click', () => { form.mint.value = b.dataset.mint; clear(); form.mint.focus(); }));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    const run = new AbortController(); request = run;
    const mint = new FormData(form).get('mint');
    button.disabled = true; status.textContent = 'Checking token…';
    const started = stamp();
    try {
      const checked = await api(path + '?mint=' + encodeURIComponent(mint), undefined, run.signal);
      if (request !== run || run.signal.aborted) return;
      if (checked.quote?.token) {
        const duration = checked.quoteValidForMs;
        const remaining = left(started, duration);
        if (!remaining) {
          checked.quote = { reason:'The market estimate expired before it could be shown. Check the token again.' };
        } else {
          quoteDeadline = { started, duration };
          quoteTimer = setTimeout(refreshExpiry, Math.ceil(remaining));
        }
      }
      result.innerHTML = tokenResults(checked);
      result.querySelector('h2').focus();
    } catch (error) {
      if (!run.signal.aborted && request === run) err.textContent = error.message;
    } finally {
      if (request === run && !run.signal.aborted) { button.disabled = false; status.textContent = ''; }
    }
  });
}
function routeReviewPanel() {
  return `<section class="line" aria-labelledby="route-title">
    <p class="eyebrow">Fixture only</p><h2 id="route-title">Fixed-invoice route check</h2>
    <p class="sub">Try a USD 10.00 invoice with the BONK example. Unlike the market estimate, this practice check compares the route’s minimum output with the invoice amount.</p>
    <form id="route-form">
      <div class="field"><label for="route-case">Practice route</label><select id="route-case" name="scenario">
        <option value="short">Minimum falls short</option>
        <option value="covers">Minimum covers the invoice</option>
        <option value="unknown">Minimum is unknown</option>
      </select></div>
      <button type="submit" class="ghost">Check example route</button>
    </form>
    <p class="sub route-status" id="route-status" role="status"></p>
    <div id="route-amounts"></div>
    <button type="button" id="review-route" class="full" disabled>Review example</button>
    <p class="sub" id="route-summary" hidden>Review only. This did not send a payment. There is no wallet or transaction.</p>
  </section>`;
}
const atomicUsdc = (value) => {
  const raw = value.padStart(7, '0');
  const precise = raw.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return raw.slice(0, -6) + '.' + precise + ' USDC';
};
function attachRouteReview(payment) {
  const mintField = document.querySelector('#mint');
  const form = document.querySelector('#route-form');
  const scenario = form.querySelector('#route-case');
  const status = document.querySelector('#route-status');
  const summary = document.querySelector('#route-summary');
  const amounts = document.querySelector('#route-amounts');
  const submit = form.querySelector('button');
  const review = document.querySelector('#review-route');
  let timer, run, expiry;
  function clear(message = '') {
    if (run) run.abort();
    run = null;
    clearTimeout(timer); expiry = null;
    amounts.replaceChildren();
    status.textContent = message;
    summary.hidden = true;
    review.disabled = true;
    submit.disabled = false;
  }
  function expire() {
    clear('The example route expired. Check it again before review.');
  }
  mintField.addEventListener('input', () => clear('Token changed. Check the route again.'));
  scenario.addEventListener('input', () => clear('Practice route changed. Check it again.'));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear('Checking the practice route…');
    const next = new AbortController();
    run = next; submit.disabled = true;
    const started = stamp();
    const mint = mintField.value;
    const selected = scenario.value;
    try {
      const q = new URLSearchParams({mint, scenario:selected});
      const result = await api('/api/payments/' + encodeURIComponent(payment.id) + '/route-review?' + q, undefined, next.signal);
      if (next.signal.aborted || run !== next || mint !== mintField.value || selected !== scenario.value) return;
      status.textContent = result.reason;
      if (!result.expiresAt) return;
      const remaining = left(started, result.validForMs);
      if (!remaining) return expire();
      expiry = { started, duration:result.validForMs };
      timer = setTimeout(expire, Math.ceil(remaining));
      amounts.innerHTML = `<dl class="route-amounts">
        ${[['Invoice needs',result.requiredUsdcAtomic],['Expected route output',result.expectedUsdcAtomic],['Minimum route output',result.minimumUsdcAtomic]]
          .map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(atomicUsdc(value))}</dd></div>`).join('')}
      </dl>`;
      review.disabled = !(result.reviewAllowed && result.state === 'covers');
    } catch (error) {
      if (!next.signal.aborted && run === next) status.textContent = error.message;
    } finally {
      if (run === next) submit.disabled = false;
    }
  });
  const checkExpiry = () => { if (expiry && !left(expiry.started, expiry.duration)) expire(); };
  document.addEventListener('visibilitychange', checkExpiry);
  window.addEventListener('pageshow', checkExpiry);
  review.addEventListener('click', () => {
    if (!expiry || !left(expiry.started, expiry.duration)) return expire();
    summary.hidden = false;
    status.textContent = 'Example reviewed. No funds moved.';
  });
}
function checker(payment) {
  document.title = payment ? 'Checkout preview · Tillcheck' : 'Token safety · Tillcheck';
  const title = payment
    ? heading('Customer preview', 'Review your checkout.', 'Preview the token amount and review available risk signals before proceeding elsewhere.')
    : heading('Independent check', 'Know the token first.', 'Check a Solana token before swapping. Tillcheck explains reported risks in plain language.');
  main.innerHTML = `<div class="narrow">${title}<div class="card">
   ${payment
    ? `<h2>Requested amount</h2><p class="amount">${esc(money(payment.minor / 100, payment.currency))} <span class="sub">${esc(payment.currency)}</span></p>${payment.note ? `<p>${esc(payment.note)}</p>` : ''}<div class="line"></div>`
    : '<h2>Token risk check</h2>'}
   <form id="check">${tokenField()}<button class="full" type="submit">${payment ? 'Preview token estimate' : 'Check token'}</button></form>
   <p class="error" id="err" role="alert"></p><p id="progress" class="sub" role="status"></p><div id="result"></div>
   ${payment && config.mode === 'demo' ? routeReviewPanel() : ''}
   ${payment ? '<div class="line"><p class="sub">Preview only. No wallet is connected, no funds can move, and no receipt is produced.</p></div>' : ''}
  </div></div>`;
  attachCheck(payment ? '/api/payments/' + encodeURIComponent(payment.id) + '/quote' : '/api/safety');
  if (payment && config.mode === 'demo') attachRouteReview(payment);
}
try {
  config = await api('/api/config');
  document.querySelector('.footer a').textContent = config.mode === 'live' ? 'Data by CoinGecko API' : 'CoinGecko API · live adapter';
  const path = window.location.pathname;
  document.querySelectorAll('nav a').forEach(a => { if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page'); });
  if (path === '/safety') checker(null);
  else if (path.startsWith('/pay/')) checker(await api('/api/payments/' + encodeURIComponent(path.split('/').pop())));
  else merchant();
} catch (error) {
  main.innerHTML = `<div class="card narrow"><h1>Can’t open this preview</h1><p role="alert">${esc(error.message)}</p><a href="/">Create a new request</a></div>`;
}
