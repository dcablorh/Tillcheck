const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { resolve } = require("node:path");
const { once } = require("node:events");

const W = 390;
const snapshots = process.env.TILLFORM_SCREENSHOTS ? resolve(process.env.TILLFORM_SCREENSHOTS) : "";
const takes = (page, name) => snapshots ? page.screenshot({ path: resolve(snapshots, name + ".png"), fullPage: true, animations: "disabled" }) : undefined;
async function binder(options) {
  const { buildServer } = await import("../server.mjs");
  const server = buildServer(options).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, url: "http://127.0.0.1:" + server.address().port };
}
async function verifyNoOverflow(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
(async () => {
  if (snapshots) await mkdir(snapshots, { recursive: true });
  let now = Date.now();
  const demo = await binder({ mode: "demo", now: () => now });
  const live = await binder({ mode: "live", fetcher: async () => { throw new Error("Unexpected external network"); } });
  const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROMIUM_PATH,
    args:["--no-sandbox"],ignoreDefaultArgs:process.env.TILLFORM_QA_USE_SHM ? ["--disable-dev-shm-usage"] : [] });
  const owner = await browser.newContext({ viewport:{width:1440,height:1000}, permissions:["clipboard-read","clipboard-write"] });
  const guest = await browser.newContext({ viewport:{width:W,height:860}, isMobile:true, hasTouch:true, deviceScaleFactor:1, reducedMotion:"reduce" });
  const errors = [], outside = [];
  let walletInvoked = false;
  for (const group of [owner,guest]) {
    await group.route("**/*", route => {
      const origin=new URL(route.request().url()).origin;
      if ([demo.url,live.url].includes(origin)) return route.continue();
      outside.push(origin); return route.abort();
    });
  }
  await guest.addInitScript(() => {
    window.phantom={solana:{isPhantom:true,connect(){window.qaWalletInvoked=true;throw new Error("Demo wallet invoked");}}};
  });
  try {
    const landing=await owner.newPage();
    landing.on("pageerror",error=>errors.push(error.message));
    landing.on("console",message=>{if (/content security policy/i.test(message.text())) errors.push("CSP violation");});
    await landing.goto(demo.url);
    await landing.getByRole("heading",{name:"Tillform",exact:true}).waitFor();
    await landing.getByText("Demo fixtures · No funds move",{exact:true}).waitFor();
    await landing.waitForFunction(()=>document.querySelector(".skyline img")?.naturalWidth===1536);
    assert.equal(await landing.title(),"Tillform · Local prices. Clear checkout.");
    assert.equal(await landing.getByRole("link",{name:"Data by CoinGecko API"}).count(),0);
    assert.equal(await landing.getByRole("link",{name:"Tillform home"}).getAttribute("aria-current"),"page");
    await landing.keyboard.press("Tab");
    assert.equal(await landing.evaluate(()=>document.activeElement.textContent.trim()),"Skip to content");
    await landing.keyboard.press("Enter");
    assert.equal(await landing.evaluate(()=>document.activeElement.id),"main");
    await landing.locator("#main").evaluate(el=>el.blur());
    await verifyNoOverflow(landing);
    await takes(landing,"01-Tillform-Landing-Desktop");

    const mobile = await guest.newPage();
    mobile.on("pageerror",error=>errors.push(error.message));
    await mobile.goto(demo.url);
    await mobile.getByRole("heading",{name:"Tillform",exact:true}).waitFor();
    await mobile.waitForFunction(()=>document.querySelector(".skyline img")?.naturalWidth===720);
    assert(await mobile.getByRole("link",{name:"Create a request",exact:true}).isVisible());
    assert.equal(await mobile.locator(".landing-hero").evaluate(e=>getComputedStyle(e).animationName),"none");
    await verifyNoOverflow(mobile);
    await takes(mobile,"02-Tillform-Landing-Mobile");

    await landing.getByRole("link",{name:"Create a request",exact:true}).click();
    await landing.getByRole("heading",{name:"Create a payment request"}).waitFor();
    assert.equal(new URL(landing.url()).pathname,"/create");
    await landing.getByLabel("Amount",{exact:true}).fill("0");
    await landing.getByRole("button",{name:"Create checkout link"}).click();
    await landing.locator("#err").filter({hasText:/price|amount/i}).waitFor();
    assert.equal(await landing.getByLabel("Amount",{exact:true}).getAttribute("aria-invalid"),"true");
    assert.equal(await landing.evaluate(()=>document.activeElement.id),"amount");
    await landing.getByLabel("Amount",{exact:true}).fill("150");
    await landing.getByLabel("Currency",{exact:true}).selectOption("GHS");
    await landing.getByLabel(/Note/).fill("Editorial booking (demo)");
    await landing.getByLabel(/Settlement wallet/).fill("11111111111111111111111111111111");
    let release;
    const paused = new Promise((done) => { release = done; });
    await landing.route("**/api/payments",async route=>{await paused; await route.continue();},{times:1});
    const created = landing.waitForResponse(res=>res.url()===demo.url+"/api/payments" && res.request().method()==="POST");
    await landing.getByRole("button",{name:"Create checkout link"}).click();
    await landing.getByRole("status").filter({hasText:"Creating link…"}).waitFor();
    assert.equal(await landing.locator("#create").getAttribute("aria-busy"),"true");
    assert(await landing.getByRole("button",{name:"Create checkout link"}).isDisabled());
    release();
    const result = await created;
    assert.equal(result.status(),201);
    const payment = await result.json();
    assert.equal(payment.minor,15000);
    assert.equal(payment.currency,"GHS");
    assert.equal(payment.usdcAmount,"12.5");
    const checkout = landing.getByRole("link",{name:"Open checkout"});
    const href = await checkout.getAttribute("href");
    assert.equal(href,"/pay/"+payment.id);
    assert.equal(await landing.evaluate(()=>document.activeElement.id),"checkout-link");
    await landing.getByRole("button",{name:"Copy link",exact:true}).click();
    await landing.getByRole("status").filter({hasText:"Link copied."}).waitFor();
    assert.equal(await landing.evaluate(()=>navigator.clipboard.readText()),demo.url+href);
    assert.equal(await landing.getByRole("link",{name:"Open in wallet"}).count(),0);
    await verifyNoOverflow(landing);
    await takes(landing,"03-Tillform-Merchant-Desktop");

    await mobile.goto(demo.url+href);
    await mobile.getByRole("heading",{name:"Review your checkout."}).waitFor();
    await mobile.getByText("Editorial booking (demo)",{exact:true}).waitFor();
    assert.match(await mobile.locator(".receipt .amount").textContent(),/150\.00.*GHS/);
    assert.match(await mobile.locator(".receipt .lock-line").textContent(),/12\.5 USDC/);
    assert.equal(await mobile.getByRole("button",{name:"Connect Solana wallet"}).count(),0);
    assert.equal(await mobile.getByRole("link",{name:"Open in wallet"}).count(),0);
    assert.equal(await mobile.locator('a[href^="solana:"]').count(),0);
    let continuation;
    const hold = new Promise((resolve) => { continuation = resolve; });
    await mobile.route("**/quote?mint=demo-bonk",async route=>{await hold; await route.continue();},{times:1});
    await mobile.getByRole("button",{name:"Preview token estimate"}).click();
    await mobile.getByRole("status").filter({hasText:"Checking token…"}).waitFor();
    continuation();
    await mobile.getByRole("heading",{name:"Indicative market estimate"}).waitFor();
    await mobile.getByText("500,000 BONK",{exact:true}).waitFor();
    await mobile.getByText("This example includes a fictional market price.",{exact:true}).waitFor();
    assert.equal(await mobile.getByText("A live market price was reported.",{exact:true}).count(),0);
    await verifyNoOverflow(mobile);
    await takes(mobile,"04-Tillform-Checkout-Mobile");
    await mobile.route("**/quote?mint=demo-bonk",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"Preview temporarily unavailable."})}),{times:1});
    await mobile.getByRole("button",{name:"Preview token estimate"}).click();
    await mobile.getByRole("alert").filter({hasText:"Preview temporarily unavailable."}).waitFor();
    assert(await mobile.getByRole("button",{name:"Preview token estimate"}).isEnabled());
    await mobile.getByRole("button",{name:"Preview token estimate"}).click();
    await mobile.getByText("500,000 BONK",{exact:true}).waitFor();
    assert.equal(await mobile.getByRole("alert").count(),0);

    await mobile.getByLabel("Example token").selectOption("demo-thin");
    await mobile.getByRole("button",{name:"Preview token estimate"}).click();
    await mobile.getByText("Preview blocked",{exact:true}).waitFor();
    assert.equal(await mobile.getByText("500,000 BONK",{exact:true}).count(),0);
    await mobile.getByLabel("Example token").selectOption("demo-unknown");
    await mobile.getByRole("button",{name:"Preview token estimate"}).click();
    await mobile.getByText("Not enough data",{exact:true}).waitFor();
    walletInvoked ||= Boolean(await mobile.evaluate(()=>window.qaWalletInvoked));
    await mobile.getByRole("link",{name:"Token safety",exact:true}).click();
    await mobile.getByRole("heading",{name:"Know the token first."}).waitFor();
    await mobile.getByLabel("Example token").selectOption("demo-thin");
    await mobile.getByRole("button",{name:"Check token",exact:true}).click();
    await mobile.getByText("Preview blocked",{exact:true}).waitFor();
    await mobile.getByText("The fixture does not include enough evidence to check sell restrictions.",{exact:true}).waitFor();
    assert.equal(await mobile.getByText(/CoinGecko did not report/).count(),0);
    await verifyNoOverflow(mobile);
    await takes(mobile,"05-Tillform-Token-Safety-Mobile");

    const recovery = await guest.newPage();
    await recovery.route("**/api/config",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"Connection temporarily unavailable."})}),{times:1});
    await recovery.goto(demo.url+"/create");
    await recovery.getByRole("heading",{name:"Can’t open this page."}).waitFor();
    assert.equal(await recovery.evaluate(()=>document.activeElement.tagName),"H1");
    await recovery.getByRole("button",{name:"Try again"}).press("Enter");
    await recovery.getByRole("heading",{name:"Create a payment request"}).waitFor();
    await recovery.close();

    const desktopCheck = await owner.newPage();
    desktopCheck.on("pageerror",error=>errors.push(error.message));
    await desktopCheck.goto(demo.url+href);
    await desktopCheck.getByRole("heading",{name:"Review your checkout."}).waitFor();
    await verifyNoOverflow(desktopCheck);
    await desktopCheck.goto(demo.url+"/safety");
    await desktopCheck.getByRole("heading",{name:"Know the token first."}).waitFor();
    await verifyNoOverflow(desktopCheck);
    await desktopCheck.close();

    const small = await guest.newPage();
    small.on("pageerror",error=>errors.push(error.message));
    await small.setViewportSize({width:320,height:730});
    for (const [page, heading] of [["/","Tillform"],["/create","Create a payment request"],[href,"Review your checkout."],["/safety","Know the token first."]]) {
      await small.goto(demo.url+page);
      await small.getByRole("heading",{name:heading,exact:true}).waitFor();
      await verifyNoOverflow(small);
      if (page === href) {
        assert(!await small.locator("details.practice").evaluate(el=>el.open));
        assert(await small.locator(".receipt .lock-line").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
        assert(await small.getByText("Demo fixtures · No funds move",{exact:true}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      }
    }
    await small.close();

    const fixed = await (await fetch(demo.url+"/api/payments",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({amount:"10.00",currency:"USD"})})).json();
    await mobile.goto(demo.url+"/pay/"+fixed.id);
    await mobile.getByText("Practice a route check",{exact:true}).click();
    const route=mobile.locator("#route-form");
    await route.getByRole("button",{name:"Check example route"}).click();
    await mobile.locator("#route-status[data-state='underpayment']").waitFor();
    assert(await mobile.getByRole("button",{name:"Review example"}).isDisabled());
    await mobile.getByLabel("Practice route").selectOption("covers");
    await route.getByRole("button",{name:"Check example route"}).click();
    await mobile.locator("#route-status[data-state='covers']").waitFor();
    await mobile.getByRole("button",{name:"Review example"}).click();
    await mobile.getByText("Example reviewed. No funds moved.",{exact:true}).waitFor();
    await mobile.getByLabel("Practice route").selectOption("unknown");
    await route.getByRole("button",{name:"Check example route"}).click();
    await mobile.locator("#route-status[data-state='unknown']").waitFor();
    assert(await mobile.getByRole("button",{name:"Review example"}).isDisabled());

    now += 25*60*60*1000;
    await mobile.goto(demo.url+href);
    await mobile.getByRole("heading",{name:"This request expired."}).waitFor();
    assert.equal(await mobile.getByRole("button",{name:"Preview token estimate"}).count(),0);
    await mobile.getByText("Ask the sender for a new checkout link.",{exact:true}).waitFor();
    await takes(mobile,"06-Tillform-Expired-Mobile");
    const missing = await mobile.goto(demo.url+"/unknown");
    assert.equal(missing.status(),404);
    await mobile.getByRole("heading",{name:"Can’t open this page."}).waitFor();
    await mobile.goto(live.url+"/safety");
    await mobile.getByText("Live mode · CoinGecko access not configured",{exact:true}).waitFor();
    const config=(await (await fetch(live.url+"/api/config")).json());
    await mobile.getByLabel("Solana mint address").fill(config.samples[0][0]);
    await mobile.getByRole("button",{name:"Check token",exact:true}).click();
    await mobile.locator("#err").filter({hasText:"server-side CoinGecko Analyst key"}).waitFor();
    assert.equal(await mobile.getByText("Illustrative test fixtures, not live CoinGecko data.").count(),0);
    await verifyNoOverflow(mobile);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    assert.equal(walletInvoked,false);
    console.log("Tillform browser smoke passed: landing 1440/390; real loopback merchant/checkout with exact amounts, blocking/unknown/practice route, forbidden live fallback, expiry, clipboard, focus, reduced-motion and no wallet/network action.");
  } finally {
    await browser.close();
    for (const target of [demo,live]) await new Promise((done)=>target.server.close(done));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
