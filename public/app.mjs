const main = document.querySelector('main');
const states = { okay: 'No major flags in this check', caution: 'Review the flags', block: 'Preview blocked', unknown: 'Not enough data' };
const rowLabels = { okay: 'No flag', caution: 'Review', block: 'Flagged', unknown: 'Unverified' };
let config;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (amount, currency) => new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(amount);
const expiryText = (unix) => Number.isFinite(unix) ? new Intl.DateTimeFormat('en', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
}).format(new Date(unix)) : '';
const tokenFormat = (raw) => {
  const [whole, part] = raw.split('.');
  return BigInt(whole).toLocaleString('en-US') + (part ? '.' + part : '');
};
// Use duration from the server, not comparisons to a possibly skewed client wall clock.
const stamp = () => ({ mono: performance.now(), wall: Date.now() });
const elapsed = (started) => Math.max(performance.now() - started.mono, Date.now() - started.wall, 0);
const left = (started, duration) => Number.isFinite(duration) ? Math.max(0, duration - elapsed(started)) : 0;
const sourceLine = () => config.mode === 'demo'
  ? 'Demo fixtures · No funds move'
  : config.hasCoinGeckoKey ? 'Live mode · CoinGecko data'
    : 'Live mode · CoinGecko access not configured';
const tokenField = () => config.mode === 'demo'
  ? `<div class="field"><label for="mint">Example token</label><select id="mint" name="mint">${config.samples.map(([mint, label]) => `<option value="${esc(mint)}">${esc(label)}</option>`).join('')}</select></div>`
  : `<div class="field"><label for="mint">Solana mint address</label><input id="mint" name="mint" required minlength="32" maxlength="44" autocomplete="off" spellcheck="false" placeholder="Paste the full mint address"></div>
     <div class="action-row">${config.samples.map(([mint, label]) => `<button type="button" class="ghost sml" data-mint="${esc(mint)}">Use ${esc(label)}</button>`).join('')}</div>`;
const wave = '<span class="wait-wave" aria-hidden="true"><b></b><b></b><b></b></span>';
const pending = (node, label, waiting = false) => {
  node.textContent = label;
  if (waiting) node.insertAdjacentHTML('afterbegin', wave);
};
const heading = (title, detail, id) => `<div class="lead reveal"><h1 id="${id}">${title}</h1><p class="lede">${detail}</p><p class="data-mode">${sourceLine()}</p></div>`;
const unavailable = (error) => {
  document.body.dataset.page = 'error';
  document.title = 'Request unavailable · Tillform';
  const expired = /expired/i.test(error.message);
  const recovery = expired
    ? '<p class="sub">Ask the sender for a new checkout link.</p>'
    : '<div class="action-row"><button type="button" id="retry-page" class="ghost">Try again</button><a href="/">Back to Tillform</a></div>';
  main.innerHTML = `<div class="card narrow reveal"><h1 tabindex="-1">${expired ? 'This request expired.' : 'Can’t open this page.'}</h1><p class="sub" role="alert">${esc(error.message)}</p>${recovery}</div>`;
  document.querySelector('#retry-page')?.addEventListener('click', () => window.location.reload());
  main.querySelector('h1').focus();
};
function landing() {
  document.title = 'Tillform · Local prices. Clear checkout.';
  document.body.dataset.page = 'landing';
  main.innerHTML = `<section class="landing-hero" aria-labelledby="landing-title">
    <div class="landing-copy">
      <h1 id="landing-title">Quote in your currency. Settle in USDC.</h1>
      <p class="hero-promise">Send a checkout link that shows your customer the original price and the locked USDC amount before they pay. USDC is a digital dollar, so the amount doesn’t swing with the crypto market.</p>
    </div>
    <form class="counter" id="quick-request" action="/create" method="get">
      <h2>Start a payment request</h2>
      <div class="counter-fields">
        <div class="field"><label for="quick-amount">Amount</label><input name="amount" id="quick-amount" inputmode="decimal" autocomplete="off" maxlength="10" pattern="[0-9]{1,7}([.][0-9]{1,2})?" title="Enter up to seven digits and two decimal places" required></div>
        <div class="field"><label for="quick-currency">Currency</label><select name="currency" id="quick-currency" aria-describedby="counter-status" required disabled></select></div>
      </div>
      <button type="submit" disabled>Continue to checkout setup <span class="arrow-icon" aria-hidden="true"></span></button>
      <p class="data-mode" id="counter-status" data-landing-mode role="status">Checking data mode…</p>
    </form>
  </section>
  <section class="system" aria-labelledby="system-title">
    <div class="system-heading"><span class="eyebrow"><i class="signal" aria-hidden="true"></i>HOW IT WORKS</span><h2 id="system-title">See what the checkout asks for.</h2></div>
    <ol class="system-steps">
      <li><span class="eyebrow">01 / MERCHANT</span><h3>Create a request</h3><p>Set the original currency, amount, and an optional note. Share the signed checkout link yourself.</p></li>
      <li><span class="eyebrow">02 / CUSTOMER</span><h3>Review the amounts</h3><p>Read the original price and locked USDC amount. Token market estimates are indicative, not swap quotes.</p></li>
      <li><span class="eyebrow">03 / TOKEN SAFETY</span><h3>Check before paying</h3><p>Look at the evidence before proceeding. A token check can flag risk; it cannot prove a token is safe.</p></li>
    </ol>
  </section>
  <figure class="skyline"><picture><source media="(max-width: 600px)" srcset="/tillform-skyline-mobile.webp" width="720" height="480">
    <img src="/tillform-skyline.webp" width="1536" height="1024" alt="" loading="lazy">
  </picture></figure>`;
}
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
const lockSource = () => config.mode === 'live' ? 'CoinGecko SOL cross rate' : 'demo fixture rate';
const attributionLine = () => '<p class="data-attribution"><a href="https://www.coingecko.com/en/api" rel="noreferrer">Data by CoinGecko API</a></p>';
const blinkLink = (pay, id) => pay.cluster === 'devnet' && id
  ? `<a class="button ghost sml" href="https://dial.to/?action=${encodeURIComponent('solana-action:' + location.origin + '/api/actions/pay/' + id)}&cluster=devnet" rel="noreferrer">Pay with a Blink (Solana Action)</a>`
  : '';
const qrBlock = (pay, amount, id) => config.mode === 'demo'
  ? '<p class="mode-note">Demo request · Wallet handoff and QR are disabled.</p>'
  : `<figure class="qr-card"><div class="qr">${pay.svg}</div><figcaption><strong>Solana Pay · ${esc(amount)} ${pay.cluster === 'devnet' ? 'devnet SOL (rehearsal)' : 'USDC'}</strong><span class="sub break">To ${esc(pay.recipient)}</span><a class="button ghost sml" href="${esc(pay.url)}">Open in wallet</a>${blinkLink(pay, id)}</figcaption></figure>`;
const short = (a) => a ? a.slice(0, 4) + '…' + a.slice(-4) : '';
const units = (raw, places) => {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isInteger(places)) return '—';
  const s = raw.padStart(places + 1, '0');
  const whole = BigInt(s.slice(0, s.length - places || undefined)).toLocaleString('en-US');
  const frac = places ? s.slice(-places).replace(/0+$/, '') : '';
  return whole + (frac ? '.' + frac : '');
};
const currencyOptions = (selected) => config.currencies.map(currency =>
  `<option value="${esc(currency)}"${currency === selected ? ' selected' : ''}>${esc(currency)}</option>`
).join('');
function merchant() {
  const params = new URLSearchParams(window.location.search);
  const incomingAmount = params.get('amount') ?? '150';
  const initialAmount = /^[0-9]{1,7}(?:\.[0-9]{1,2})?$/.test(incomingAmount) ? incomingAmount : '';
  const initialCurrency = params.get('currency') ?? 'GHS';
  document.title = 'Create a request · Tillform';
  document.body.dataset.page = 'merchant';
  main.innerHTML = `<div class="layout">
    ${heading('Create a payment request', 'Get a checkout link with a locked USDC amount. Creating it doesn’t charge anyone.', 'create-title')}
    <section class="card reveal" aria-labelledby="create-title">
      <form id="create"><div class="grid">
        <div class="field"><label for="amount">Amount</label><input inputmode="decimal" id="amount" name="amount" aria-describedby="err" type="text" value="${esc(initialAmount)}" required maxlength="10" autocomplete="off"></div>
        <div class="field"><label for="currency">Currency</label><select id="currency" name="currency">${currencyOptions(initialCurrency)}</select></div>
      </div>
      <div class="field"><label for="note">Note <span class="sub">(optional)</span></label><input id="note" name="note" maxlength="120" placeholder="e.g. Studio booking" aria-describedby="note-hint"><small id="note-hint" class="sub">Visible to anyone with the link. Don’t include personal information.</small></div>
      <div class="field"><label for="wallet">Settlement wallet <span class="sub">(optional)</span></label><input id="wallet" name="wallet" maxlength="44" autocomplete="off" spellcheck="false" placeholder="Solana address that receives USDC" aria-describedby="wallet-hint"><small id="wallet-hint" class="sub">${config.mode === 'demo' ? 'Demo wallet actions are disabled.' : 'Adds a Solana Pay QR for the locked USDC amount.'}</small></div>
      ${config.mode === 'live' ? '<div class="field"><label class="check-row"><input type="checkbox" name="cluster" value="devnet"> Devnet rehearsal <span class="sub">(optional)</span></label><small class="sub">Practice the whole flow on Solana Devnet: the QR asks for the same price in devnet SOL, which has no real value. Needs a settlement wallet.</small></div>' : ''}
      <button class="full" type="submit">Create checkout link <span class="arrow-icon" aria-hidden="true"></span></button></form><p class="error" id="err" role="alert"></p><p class="status sub" id="create-progress" role="status"></p>
      <div class="share-card reveal" id="link-card" hidden><h3>Checkout link ready</h3><p class="lock-line" id="lock-line"></p><div id="link-qr"></div><p class="break"><a id="checkout-link" href="/">Open checkout</a></p><div class="action-row"><button class="ghost" type="button" id="copy">Copy link</button></div><p role="status" class="status sub" id="copy-status"></p><p class="sub" id="issued-expiry">The signed link expires after 24 hours.</p></div>
    </section></div>`;
  const form = document.querySelector('#create');
  const err = document.querySelector('#err');
  const link = document.querySelector('#checkout-link');
  const share = document.querySelector('#link-card');
  const copyStatus = document.querySelector('#copy-status');
  const copy = document.querySelector('#copy');
  const createProgress = document.querySelector('#create-progress');
  const amount = form.elements.namedItem('amount');
  form.addEventListener('input', () => {
    share.hidden = true; err.textContent = ''; copyStatus.textContent = '';
    amount.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true; btn.dataset.waiting = 'true';
    form.setAttribute('aria-busy', 'true');
    pending(createProgress, 'Creating link…', true);
    err.textContent = ''; share.hidden = true; copyStatus.textContent = '';
    amount.removeAttribute('aria-invalid');
    const input = Object.fromEntries(new FormData(form));
    const fields = Array.from(form.querySelectorAll('input,select'));
    fields.forEach(field => field.disabled = true);
    try {
      const payment = await api('/api/payments', input);
      link.href = '/pay/' + encodeURIComponent(payment.id);
      document.querySelector('#lock-line').textContent = payment.solAmount && payment.cluster === 'devnet'
        ? `Devnet rehearsal: ${payment.solAmount} devnet SOL (${lockSource()}). No real value moves.`
        : payment.usdcAmount ? `Locked at ${payment.usdcAmount} USDC (${lockSource()})` : '';
      const expiry = expiryText(payment.expiresAt);
      if (expiry) document.querySelector('#issued-expiry').textContent = 'Expires ' + expiry + '. Share only with the intended recipient.';
      document.querySelector('#link-qr').innerHTML = payment.solanaPay ? qrBlock(payment.solanaPay, payment.cluster === 'devnet' ? payment.solAmount : payment.usdcAmount, payment.id) : '';
      share.hidden = false;
      link.focus();
    } catch (error) {
      err.textContent = error.message;
      if (/amount|price/i.test(error.message)) {
        amount.setAttribute('aria-invalid', 'true');
        amount.disabled = false;
        amount.focus();
      }
    } finally {
      fields.forEach(field => field.disabled = false);
      btn.disabled = false;
      delete btn.dataset.waiting;
      form.removeAttribute('aria-busy');
      pending(createProgress, '');
    }
  });
  copy.addEventListener('click', async () => {
    const target = link.href;
    copy.disabled = true; copy.dataset.waiting = 'true';
    pending(copyStatus, 'Copying link…', true);
    try {
      await navigator.clipboard.writeText(target);
      if (!share.hidden && link.href === target) pending(copyStatus, 'Link copied.');
    } catch {
      if (!share.hidden && link.href === target) pending(copyStatus, 'Copy isn’t available here. Open the preview and copy the address instead.');
    } finally {
      copy.disabled = false;
      delete copy.dataset.waiting;
    }
  });
}
function tokenResults(result) {
  const badge = `<span class="pill" data-state="${esc(result.safety.state)}">${esc(states[result.safety.state])}</span>`;
  const rows = `<ul class="evidence">${result.safety.rows.map(row => {
    let description = row.text;
    if (result.mode === 'demo') {
      if (row.text === 'A live market price was reported.') description = 'This example includes a fictional market price.';
      else if (row.label === 'Sell restrictions' && row.text.includes('CoinGecko')) description = 'The fixture does not include enough evidence to check sell restrictions.';
    }
    return `<li><h3>${esc(row.label)}</h3><span class="pill" data-state="${esc(row.status)}">${esc(rowLabels[row.status])}</span><p>${esc(description)}</p></li>`;
  }).join('')}</ul>`;
  const quote = result.quote ? `<div class="money-estimate" id="market-estimate"><h3>Indicative market estimate</h3><div id="market-estimate-value">${result.quote.token
    ? `<p class="amount">${esc(tokenFormat(result.quote.token))} ${esc(result.symbol)}</p><p class="sub">${result.quote.usd === '0.00' ? 'Less than USD 0.01' : 'About USD ' + esc(result.quote.usd)}. Indicative only: this excludes network fees and slippage and is not a swap quote.</p>`
    : `<p>${esc(result.quote.reason)}</p>`}</div></div>` : '';
  const sources = result.cites.length
    ? `<details class="citations"><summary>Data by CoinGecko API · Sources</summary><ul>${result.cites.map(c => `<li><a href="${esc(c.url)}" rel="noreferrer">${esc(c.label)}</a><br><code>${esc(c.endpoint)}</code><br>Fetched ${esc(c.fetchedAt)}</li>`).join('')}</ul></details>`
    : '<p class="citations">Illustrative test fixtures, not live CoinGecko data.</p>';
  return `<div class="line reveal"><span class="eyebrow">Token evidence</span><h2 id="result-title" tabindex="-1">${esc(result.name)}</h2>
    ${result.mode === 'live' ? `<p class="sub break">Solana mint: ${esc(result.mint)}</p>` : ''}
    <p>${badge}</p>${quote}${rows}<p class="sub">This check doesn’t prove that a token is safe or can be swapped.</p>${sources}</div>`;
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
    if (value) {
      value.className = 'sub';
      value.textContent = 'The market estimate expired. Check the token again for a new estimate.';
    }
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
    delete button.dataset.waiting;
    form.removeAttribute('aria-busy');
  }
  form.addEventListener('input', clear);
  form.querySelectorAll('[data-mint]').forEach(b => b.addEventListener('click', () => { form.mint.value = b.dataset.mint; clear(); form.mint.focus(); }));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    const run = new AbortController(); request = run;
    const mint = new FormData(form).get('mint');
    button.disabled = true; button.dataset.waiting = 'true';
    form.setAttribute('aria-busy', 'true');
    pending(status, 'Checking token…', true);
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
      if (request === run && !run.signal.aborted) {
        button.disabled = false;
        delete button.dataset.waiting;
        form.removeAttribute('aria-busy');
        pending(status, '');
      }
    }
  });
}
function routeReviewPanel() {
  return `<details class="line practice"><summary>Practice a route check</summary><div class="practice-content">
    <p class="sub">Try a USD 10.00 invoice with the BONK example. Unlike the market estimate, this practice check compares the route’s minimum output with the invoice amount.</p>
    <form id="route-form">
      <div class="field"><label for="route-case">Practice route</label><select id="route-case" name="scenario">
        <option value="short">Minimum falls short</option>
        <option value="covers">Minimum covers the invoice</option>
        <option value="unknown">Minimum is unknown</option>
      </select></div>
      <button type="submit" class="ghost">Check example route</button>
    </form>
    <p class="status sub route-status" id="route-status" role="status">No route checked. Choose a practice route above.</p>
    <div id="route-amounts"></div>
    <button type="button" id="review-route" class="full" disabled>Review example</button>
    <p class="sub" id="route-summary" hidden>Review only. This did not send a payment. There is no wallet or transaction.</p>
  </div></details>`;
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
  function clear(message = '', state = '') {
    if (run) run.abort();
    run = null;
    clearTimeout(timer); expiry = null;
    amounts.replaceChildren();
    pending(status, message);
    status.dataset.state = state;
    summary.hidden = true;
    review.disabled = true;
    submit.disabled = false;
    delete submit.dataset.waiting;
    form.removeAttribute('aria-busy');
  }
  function expire() {
    clear('The example route expired. Check it again before review.', 'expired');
  }
  mintField.addEventListener('input', () => clear('Token changed. Check the route again.'));
  scenario.addEventListener('input', () => clear('Practice route changed. Check it again.'));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    pending(status, 'Checking the practice route…', true);
    const next = new AbortController();
    run = next; submit.disabled = true; submit.dataset.waiting = 'true';
    form.setAttribute('aria-busy', 'true');
    const started = stamp();
    const mint = mintField.value;
    const selected = scenario.value;
    try {
      const q = new URLSearchParams({mint, scenario:selected});
      const result = await api('/api/payments/' + encodeURIComponent(payment.id) + '/route-review?' + q, undefined, next.signal);
      if (next.signal.aborted || run !== next || mint !== mintField.value || selected !== scenario.value) return;
      pending(status, result.reason);
      status.dataset.state = result.state;
      if (!result.expiresAt) return;
      const remaining = left(started, result.validForMs);
      if (!remaining) return expire();
      expiry = { started, duration:result.validForMs };
      timer = setTimeout(expire, Math.ceil(remaining));
      amounts.innerHTML = `<dl class="route-amounts reveal">
        ${[['Invoice needs',result.requiredUsdcAtomic],['Expected route output',result.expectedUsdcAtomic],['Minimum route output',result.minimumUsdcAtomic]]
          .map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(atomicUsdc(value))}</dd></div>`).join('')}
      </dl>`;
      review.disabled = !(result.reviewAllowed && result.state === 'covers');
    } catch (error) {
      if (!next.signal.aborted && run === next) {
        pending(status, error.message);
        status.dataset.state = 'error';
      }
    } finally {
      if (run === next) {
        submit.disabled = false;
        delete submit.dataset.waiting;
        form.removeAttribute('aria-busy');
      }
    }
  });
  const checkExpiry = () => { if (expiry && !left(expiry.started, expiry.duration)) expire(); };
  document.addEventListener('visibilitychange', checkExpiry);
  window.addEventListener('pageshow', checkExpiry);
  review.addEventListener('click', () => {
    if (!expiry || !left(expiry.started, expiry.duration)) return expire();
    summary.hidden = false;
    pending(status, 'Example reviewed. No funds moved.');
    status.dataset.state = 'reviewed';
  });
}
function checker(payment) {
  document.title = payment ? 'Checkout · Tillform' : 'Token safety · Tillform';
  document.body.dataset.page = payment ? 'checkout' : 'safety';
  const title = payment
    ? '<h1 class="checkout-title">Review and pay.</h1>'
    : heading('Know the token first.', 'Review reported Solana token risks in plain language. This check is separate from any payment.', 'safety-title');
  const receipt = payment ? `<section class="receipt reveal" aria-labelledby="requested-label"><h2 id="requested-label" class="eyebrow">Amount due</h2>
    <p class="amount">${esc(money(payment.minor / 100, payment.currency))} <span class="sub">${esc(payment.currency)}</span></p>
    ${payment.cluster === 'devnet' && payment.solAmount ? `<p class="lock-line"><strong>Devnet rehearsal</strong> · Pays <strong>${esc(payment.solAmount)} devnet SOL</strong> · no real value · priced at ${lockSource()}</p>`
      : payment.usdcAmount ? `<p class="lock-line">You pay <strong>${esc(payment.usdcAmount)} USDC</strong> (a digital dollar) · price locked using ${lockSource()}</p>` : ''}
    ${config.mode === 'live' ? attributionLine() : ''}
    ${expiryText(payment.expiresAt) ? `<p class="sub">Expires ${esc(expiryText(payment.expiresAt))}.</p>` : ''}
    ${payment.note ? `<p class="break">${esc(payment.note)}</p>` : ''}
    ${config.mode === 'live' ? (payment.solanaPay ? qrBlock(payment.solanaPay, payment.cluster === 'devnet' ? payment.solAmount : payment.usdcAmount, payment.id) : '<p class="sub">No settlement wallet on this request, so there is no Solana Pay QR.</p>') : ''}
    ${config.mode === 'demo' ? '<p class="data-mode">Demo fixtures · No funds move</p>' : walletPanel(payment)}</section>` : '';
  main.innerHTML = `<div class="layout checkout-layout"><div>${title}${receipt}</div>
    <section class="card reveal" aria-labelledby="check-title">
      <h2 id="check-title">${payment ? 'Optional: paying with another token?' : 'Token risk check'}</h2>
      <p class="sub">${payment ? 'Most people pay with USDC and can skip this. If you hold a different token, you can preview roughly what it would cost. It is not a swap or a payment.' : 'A check can flag risk. It cannot prove a token is safe or tradable.'}</p>
      ${config.mode === 'live' ? attributionLine() : ''}
      <form id="check">${tokenField()}<button class="full" type="submit">${payment ? 'Preview token estimate' : 'Check token'}</button></form>
      <p class="error" id="err" role="alert"></p><p id="progress" class="status sub" role="status"></p>
      <div id="result"></div>
      ${payment && config.mode === 'demo' ? routeReviewPanel() : ''}
      ${payment && config.mode === 'live' ? liveRoutePanel() : ''}
    </section></div>`;
  attachCheck(payment ? '/api/payments/' + encodeURIComponent(payment.id) + '/quote' : '/api/safety');
  if (payment && config.mode === 'demo') attachRouteReview(payment);
  if (payment && config.mode === 'live') attachLiveRoute(payment);
  if (payment && config.mode === 'live') attachWallet(payment);
}
function walletPanel(payment) {
  const devnet = payment.cluster === 'devnet';
  const amount = devnet ? payment.solAmount + ' devnet SOL' : (payment.usdcAmount ?? '') + ' USDC';
  const canPay = Boolean(payment.solanaPay);
  return `<div class="wallet-box section-note"><h3>Pay from your wallet</h3>
    <ol class="how-to-pay"><li><strong>Connect</strong> your Phantom or Solflare wallet.</li><li><strong>Press Pay</strong> and approve it in your wallet.</li><li><strong>Get your receipt.</strong> It only counts as paid once Solana confirms it.</li></ol>
    <div class="action-row"><button type="button" class="ghost sml" id="connect-wallet">1. Connect wallet</button>${canPay ? '<button type="button" class="ghost sml" id="pay-wallet" disabled>2. Pay ' + esc(amount) + (devnet ? ' (Devnet)' : '') + '</button>' : ''}${canPay ? '<button type="button" class="ghost sml" id="check-settlement">Check payment status</button>' : ''}</div>
    ${devnet ? '<p class="sub">Practice mode: this uses free test SOL on Solana Devnet. In Phantom, turn on Settings → Developer Settings → Testnet Mode first.</p>' : '<p class="sub"><strong>Real money.</strong> This pays <strong>' + esc(payment.usdcAmount ?? '') + ' USDC</strong> (a digital dollar) on Solana. Check the amount and the merchant address in your wallet before you approve. You also need a few cents of SOL for the network fee.</p>'}
    <p class="status sub" id="wallet-status" role="status"></p><div id="settlement-preview"></div><p class="route-status sub" id="settle-status" role="status" hidden></p>
    <p class="sub">Tillform never asks for your keys or recovery phrase. You sign in your own wallet.${canPay ? '' : ' This request has no settlement wallet, so it can’t be paid from here.'}</p></div>`;
}
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out;
}
function walletProvider() {
  if (window.phantom?.solana?.isPhantom) return { name: 'Phantom', p: window.phantom.solana };
  if (window.solflare?.isSolflare) return { name: 'Solflare', p: window.solflare };
  if (window.solana?.connect) return { name: 'Solana wallet', p: window.solana };
  return null;
}
const walletMessage = (error, found) => {
  const text = String(error?.message ?? error ?? '');
  if (error?.code === 4001 || /reject|declin|denied|cancel|closed/i.test(text)) return 'You cancelled in your wallet, so nothing was sent. Press Pay when you’re ready to try again.';
  if (/insufficient|not enough|0x1\b|no record of a prior credit|attempt to debit/i.test(text)) return 'Your wallet doesn’t have enough funds for this payment plus the small network fee. Add funds, then press Pay again.';
  if (/blockhash|expired|timed out|timeout/i.test(text)) return 'The payment took too long to approve and timed out. Press Pay again to get a fresh one.';
  if (/network|cluster|genesis|devnet|testnet|mainnet/i.test(text)) return 'Your wallet looks to be on a different Solana network than this checkout. Switch the network in ' + found.name + ' and try again.';
  if (/simulat|revert|failed/i.test(text)) return found.name + ' couldn’t prepare this payment. Check that the wallet has enough funds and is on the right network, then try again.';
  return found.name + ' couldn’t send the payment' + (text ? ' (' + text.slice(0, 120) + ')' : '') + '. No payment was confirmed, so you haven’t paid yet. Try again.';
};
function attachWallet(payment) {
  const status = document.querySelector('#wallet-status');
  const preview = document.querySelector('#settlement-preview');
  const connect = document.querySelector('#connect-wallet');
  const pay = document.querySelector('#pay-wallet');
  const devnet = payment.cluster === 'devnet';
  const amountText = devnet && payment.solAmount ? payment.solAmount + ' devnet SOL' : payment.usdcAmount ? payment.usdcAmount + ' USDC' : '—';
  let connected = null;
  connect.addEventListener('click', async () => {
    const found = walletProvider();
    if (!found) { pending(status, 'We couldn’t find a Phantom or Solflare wallet in this browser. Install one (for example from phantom.com), reload this page, and try again. On a phone, scan the QR code with your wallet app instead.'); return; }
    connect.disabled = true; pending(status, 'Waiting for ' + found.name + '. Approve the connection in the wallet window…', true);
    try {
      const res = await found.p.connect();
      const address = (res?.publicKey ?? found.p.publicKey)?.toString();
      if (!address) throw new Error('No address returned.');
      pending(status, found.name + ' connected: ' + short(address) + '. Next, press Pay.');
      preview.innerHTML = `<dl class="route-amounts reveal"><div><dt>You pay from</dt><dd>${esc(short(address))}</dd></div>
        <div><dt>Merchant gets</dt><dd>${payment.wallet ? esc(short(payment.wallet)) : 'Not set'}</dd></div>
        <div><dt>Amount</dt><dd>${esc(amountText)}</dd></div>
        <div><dt>Status</dt><dd>Not paid yet</dd></div></dl>`;
      connect.textContent = 'Wallet connected';
      connected = { found, address };
      if (pay) pay.disabled = false;
    } catch (error) {
      connect.disabled = false;
      pending(status, error?.code === 4001 || /reject|declin|denied|cancel|closed/i.test(String(error?.message)) ? 'The wallet connection was cancelled. Press Connect wallet to try again.' : 'We couldn’t connect to ' + found.name + '. Unlock the wallet, then press Connect wallet again.');
    }
  });
  const settle = document.querySelector('#check-settlement');
  const settleStatus = document.querySelector('#settle-status');
  const renderReceipt = (r, address) => {
    preview.innerHTML = `<div class="receipt-box" role="status"><h3>Paid · receipt</h3><dl class="route-amounts reveal">
      <div><dt>Amount</dt><dd>${esc(amountText)}${payment.currency ? ' (' + esc(money(payment.minor / 100, payment.currency)) + ')' : ''}</dd></div>
      <div><dt>Paid to</dt><dd>${esc(short(payment.wallet))}</dd></div>
      ${address ? '<div><dt>Paid from</dt><dd>' + esc(short(address)) + '</dd></div>' : ''}
      <div><dt>Network</dt><dd>${devnet ? 'Solana Devnet (test money)' : 'Solana mainnet'}</dd></div>
      <div><dt>Confirmed</dt><dd>${esc(new Date(r.checkedAt ?? Date.now()).toUTCString())}</dd></div>
      <div><dt>Transaction</dt><dd>${r.solscan ? '<a href="' + esc(r.solscan) + '" rel="noreferrer">' + esc(short(r.signature)) + ' on Solscan</a>' : esc(short(r.signature))}</dd></div></dl>
      <p class="sub">Keep this page or the transaction link as your proof of payment.</p></div>`;
  };
  const checkSettlement = async () => {
    settleStatus.hidden = false; pending(settleStatus, 'Looking for your payment on Solana…', true);
    try {
      const r = await api('/api/payments/' + encodeURIComponent(payment.id) + '/settlement');
      const message = r.state === 'pending' ? 'No payment found yet. If you just paid, wait about 30 seconds and press Check payment status again.'
        : r.state === 'short' ? 'A payment arrived, but it is less than the amount due, so this checkout is not paid in full. Contact the merchant.'
        : r.state === 'unavailable' ? 'We couldn’t reach Solana to check right now. Your payment is not confirmed yet. Try again in a moment.'
        : r.reason;
      pending(settleStatus, message);
      if (r.state !== 'confirmed' && r.solscan) settleStatus.insertAdjacentHTML('beforeend', ` <a href="${esc(r.solscan)}" rel="noreferrer">View transaction ${esc(short(r.signature))} on Solscan${r.cluster === 'devnet' ? ' (Devnet)' : ''}</a>`);
      settleStatus.dataset.state = r.state === 'confirmed' ? 'covers' : r.state === 'short' ? 'underpayment' : 'unknown';
      if (r.state === 'confirmed') renderReceipt(r, connected?.address);
      return r.state;
    } catch (error) { pending(settleStatus, error.message); settleStatus.dataset.state = 'error'; return 'error'; }
  };
  settle?.addEventListener('click', async () => {
    settle.disabled = true;
    try { await checkSettlement(); } finally { settle.disabled = false; }
  });
  pay?.addEventListener('click', async () => {
    if (!connected) return;
    const { found, address } = connected;
    if (typeof found.p.request !== 'function') { pending(status, found.name + ' can’t take a payment request from this page. Scan the QR code with your wallet app instead.'); return; }
    pay.disabled = true; pending(status, 'Preparing your payment, then asking ' + found.name + ' to approve it…', true);
    try {
      const res = await fetch('/api/actions/pay/' + encodeURIComponent(payment.id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: address }) });
      const built = await res.json().catch(() => ({}));
      if (!res.ok || typeof built.transaction !== 'string') throw Object.assign(new Error(built.message || 'Could not build the transfer.'), { plain: Boolean(built.message) });
      const bytes = Uint8Array.from(atob(built.transaction), c => c.charCodeAt(0));
      pending(status, 'Approve the payment in ' + found.name + '. Check the amount and merchant address first.', true);
      const sent = await found.p.request({ method: 'signAndSendTransaction', params: { message: base58(bytes) } });
      const signature = String(sent?.signature ?? sent ?? '');
      if (!signature) throw new Error('The wallet did not return a signature.');
      pending(status, 'Sent from ' + found.name + ' (' + short(signature) + '). Waiting for Solana to confirm it…', true);
      let state = 'pending';
      for (let i = 0; i < 15; i++) {
        await new Promise(r => setTimeout(r, 3000));
        state = await checkSettlement();
        if (state === 'confirmed') break;
      }
      pending(status, state === 'confirmed' ? 'Payment confirmed. Your receipt is below.' : 'Sent, but Solana hasn’t confirmed it yet. Press Check payment status in a moment.');
    } catch (error) {
      pending(status, error?.plain ? error.message : walletMessage(error, found));
    } finally { pay.disabled = false; }
  });
}
function liveRoutePanel() {
  const options = Object.entries(config.routeBuffers ?? {}).sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
  return `<section class="line" aria-labelledby="live-route-title">
    <p class="eyebrow">03 / Live route guard</p><h2 id="live-route-title">Will the swap cover the invoice?</h2>
    <p class="sub">Gets a live Jupiter route from your token to USDC. If the quoted minimum after 0.5% slippage is below the invoice, the route is blocked.</p>
    <form id="live-route-form"><div class="field"><label for="route-buffer">Amount to swap</label><select id="route-buffer" name="buffer">${options}</select></div>
      <button type="submit" class="ghost">Check live route</button></form>
    <p class="status sub route-status" id="live-route-status" role="status">No route checked yet. Enter a token above first.</p>
    <div id="live-route-amounts"></div></section>`;
}
function attachLiveRoute(payment) {
  const form = document.querySelector('#live-route-form');
  const status = document.querySelector('#live-route-status');
  const amounts = document.querySelector('#live-route-amounts');
  const mintField = document.querySelector('#mint');
  let run;
  const reset = () => { if (run) run.abort(); amounts.replaceChildren(); status.dataset.state = ''; pending(status, 'Token changed. Check the route again.'); };
  mintField.addEventListener('input', reset);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const mint = mintField.value.trim();
    if (!mint) { pending(status, 'Enter a token mint above first.'); status.dataset.state = 'unknown'; return; }
    if (run) run.abort();
    const next = new AbortController(); run = next;
    const button = form.querySelector('button'); button.disabled = true; button.dataset.waiting = 'true';
    amounts.replaceChildren(); status.dataset.state = '';
    pending(status, 'Requesting a live route…', true);
    try {
      const q = new URLSearchParams({ mint, buffer: form.elements.namedItem('buffer').value });
      const r = await api('/api/payments/' + encodeURIComponent(payment.id) + '/route?' + q, undefined, next.signal);
      if (next.signal.aborted) return;
      pending(status, r.reason);
      status.dataset.state = r.state === 'direct' ? 'covers' : r.state === 'blocked' ? 'underpayment' : r.state;
      const rows = [['Invoice needs', r.requiredUsdcAtomic ? units(r.requiredUsdcAtomic, 6) + ' USDC' : null],
        ['You swap', r.inAmount ? units(r.inAmount, r.decimals) + ' ' + (r.symbol ?? '') : null],
        ['Expected output', r.expectedUsdcAtomic ? units(r.expectedUsdcAtomic, 6) + ' USDC' : null],
        ['Guaranteed minimum', r.minimumUsdcAtomic ? units(r.minimumUsdcAtomic, 6) + ' USDC' : null],
        ['Route', r.source === 'jupiter' ? 'Jupiter' + (r.hops?.length ? ' via ' + r.hops.join(' → ') : '') : r.source === 'coingecko-rate' ? 'Unavailable (CoinGecko rate only)' : null]]
        .filter(([, v]) => v);
      amounts.innerHTML = rows.length ? `<dl class="route-amounts reveal">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '';
    } catch (error) {
      if (!next.signal.aborted) { pending(status, error.message); status.dataset.state = 'error'; }
    } finally { if (run === next) { button.disabled = false; delete button.dataset.waiting; } }
  });
}
const path = window.location.pathname;
document.querySelectorAll('.top a[href]').forEach(a => { if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page'); });
if (path === '/') landing();
try {
  config = await api('/api/config');
  const attribution = document.querySelector('[data-footer-source]');
  // The footer line ships visible in the HTML; only demo fixtures (no CoinGecko data) hide it.
  if (config.mode !== 'live' || !config.hasCoinGeckoKey) attribution.hidden = true;
  if (path === '/') {
    const currency = document.querySelector('#quick-currency');
    currency.innerHTML = currencyOptions('GHS');
    const available = config.currencies.length > 0;
    currency.disabled = !available;
    document.querySelector('#quick-request button').disabled = !available;
    document.querySelector('[data-landing-mode]').textContent = available ? sourceLine() : 'No currencies are available.';
  }
  else if (path === '/create') merchant();
  else if (path === '/safety') checker(null);
  else if (path.startsWith('/pay/')) checker(await api('/api/payments/' + encodeURIComponent(path.split('/').pop())));
  else unavailable(new Error('This route isn’t available. Start a new request or open a valid checkout link.'));
} catch (error) {
  if (path === '/') document.querySelector('[data-landing-mode]').textContent = 'Data mode unavailable. Reload to try again.';
  else unavailable(error);
}
