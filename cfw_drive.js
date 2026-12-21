// Drive the temp-account worker: pass workers.dev managed challenge (click Turnstile),
// then issue in-page fetches with the probe queries; also test cookie reuse from Node.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TARGET = process.env.TARGET;
const QFILE = process.env.QFILE || '../drive_queries.json';

async function passChallenge(page) {
  await page.goto(TARGET + '/?mode=ping', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 40; i++) {
    const txt = await page.evaluate(() => (document.body ? document.body.innerText : ''));
    if (/pong/.test(txt)) { console.log('CHALLENGE_PASSED at poll', i); return true; }
    if (i >= 2) {
      const tf = page.frames().find((f) => /challenges\.cloudflare\.com/.test(f.url()));
      if (tf) {
        try {
          const el = await tf.$('body');
          const box = el ? await el.boundingBox() : null;
          if (box && box.width > 0) {
            await page.mouse.click(box.x + Math.min(30, box.width / 2), box.y + Math.min(30, box.height / 2));
            console.log('CLICK_TS', i, JSON.stringify(box));
          }
        } catch (e) {}
      }
    }
    await sleep(1800);
  }
  return false;
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled', '--window-size=1366,900', '--lang=en-US',
      '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  console.log('BROWSER', await browser.version());
  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setViewport({ width: 1366, height: 900 });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  try {
    const ok = await passChallenge(page);
    console.log('PASS_OK', ok);
    if (!ok) { await browser.close().catch(() => {}); return; }

    let queries = [];
    if (fs.existsSync(QFILE)) queries = JSON.parse(fs.readFileSync(QFILE, 'utf8'));
    // in-page parallel fetch, batches of 6
    for (let i = 0; i < queries.length; i += 6) {
      const batch = queries.slice(i, i + 6);
      const t0 = Date.now();
      const res = await page.evaluate(async (items) => {
        return await Promise.all(items.map(async (it) => {
          try {
            const r = await fetch('/' + it.qs, { credentials: 'include', headers: { Accept: 'application/json' } });
            const t = await r.text();
            return { name: it.name, st: r.status, t: t.slice(0, 5000) };
          } catch (e) { return { name: it.name, st: 0, t: 'ERR ' + e.message }; }
        }));
      }, batch);
      console.log('BATCH_DT_MS', Date.now() - t0);
      for (const r of res) console.log('RESULT', r.name, r.st, r.t);
      await sleep(200);
    }

    // cookies via CDP + Node fetch test
    const cdp = await page.target().createCDPSession();
    const ck = await cdp.send('Network.getAllCookies');
    console.log('CDP_COOKIES', JSON.stringify(ck.cookies.map((c) => ({ n: c.name, d: c.domain, v: c.value.slice(0, 12) + '..' + c.value.length }))));
    const cookieHeader = ck.cookies.map((c) => c.name + '=' + c.value).join('; ');
    try {
      const h = { 'User-Agent': UA, 'Accept': 'application/json', 'Cookie': cookieHeader, 'Referer': TARGET + '/' };
      const r = await fetch(TARGET + '/?mode=ping', { headers: h });
      const t = await r.text();
      console.log('NODE_COOKIE_FETCH', r.status, 'cf-mitigated=' + r.headers.get('cf-mitigated'), t.slice(0, 200));
    } catch (e) { console.log('NODE_ERR', e.message); }
  } catch (e) { console.log('ERR', e.message); }
  await browser.close().catch(() => {});
})();
