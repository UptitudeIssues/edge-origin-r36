// Access test for workers.dev temp-account worker: pass managed challenge with real Chrome,
// then reuse cf_clearance cookie from Node fetch.
const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TARGET = process.env.TARGET;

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
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  let cookies = [];
  try {
    const resp = await page.goto(TARGET + '/?mode=ping', { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('GOTO status', resp && resp.status());
    for (let i = 0; i < 30; i++) {
      const info = await page.evaluate(() => ({ title: document.title, txt: document.body ? document.body.innerText.slice(0, 200) : '' }));
      console.log('POLL', i, JSON.stringify(info).slice(0, 300));
      if (/pong/.test(info.txt)) break;
      await sleep(1200);
    }
    cookies = await page.cookies();
    console.log('COOKIES', JSON.stringify(cookies));
    const r1 = await page.evaluate(async (u) => {
      try { const x = await fetch(u, { credentials: 'include', headers: { Accept: 'application/json' } }); return { st: x.status, t: (await x.text()).slice(0, 600) }; }
      catch (e) { return { st: 0, t: 'ERR ' + e.message }; }
    }, TARGET + '/?mode=ping');
    console.log('INPAGE_PING', JSON.stringify(r1));
  } catch (e) {
    console.log('ERR', e.message);
  }
  // Node fetch with cookie
  try {
    const ck = cookies.map((c) => c.name + '=' + c.value).join('; ');
    const h = {
      'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9',
      'Cookie': ck, 'Referer': TARGET + '/',
    };
    const r = await fetch(TARGET + '/?mode=ping', { headers: h });
    const t = await r.text();
    console.log('NODE_FETCH', r.status, 'cf-mitigated=' + r.headers.get('cf-mitigated'), t.slice(0, 300));
    const r2 = await fetch(TARGET + '/?mode=one&ip=49.12.4.167&host=p2pb2b.com&path=/', { headers: h });
    const t2 = await r2.text();
    console.log('NODE_ONE', r2.status, t2.slice(0, 2500));
  } catch (e) {
    console.log('NODE_ERR', e.message);
  }
  await browser.close().catch(() => {});
})();
