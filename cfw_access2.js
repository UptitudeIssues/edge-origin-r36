// managed challenge diagnostics: dump html, frames, network, console; try reload/click/wait.
const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TARGET = process.env.TARGET;

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: process.env.HEADFUL === '1' ? false : 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled', '--window-size=1366,900', '--lang=en-US',
      '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  console.log('BROWSER', await browser.version());
  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  page.on('console', (m) => console.log('CONSOLE', m.type(), (m.text() || '').slice(0, 200)));
  page.on('requestfailed', (r) => console.log('REQFAIL', r.url().slice(0, 160), r.failure() && r.failure().errorText));
  page.on('response', (r) => { const u = r.url(); if (/challenge|turnstile|cdn-cgi|workers\.dev/.test(u)) console.log('RESP', r.status(), u.slice(0, 180)); });
  try {
    const resp = await page.goto(TARGET + '/?mode=ping', { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('GOTO status', resp && resp.status());
    for (let i = 0; i < 6; i++) {
      await sleep(2500);
      const info = await page.evaluate(() => ({
        title: document.title, txt: (document.body ? document.body.innerText : '').slice(0, 160).replace(/\n/g, ' | '),
        frames: Array.from(document.querySelectorAll('iframe')).map((f) => (f.src || '').slice(0, 160)),
        email: !!document.querySelector('input[name=email], input[type=email]'),
      }));
      console.log('POLL', i, JSON.stringify(info).slice(0, 500));
      if (/pong/.test(info.txt)) break;
    }
    // try clicking center a few times
    for (let k = 0; k < 3; k++) { await page.mouse.click(683, 450).catch(() => {}); await sleep(1500); }
    const after = await page.evaluate(() => ({ title: document.title, txt: (document.body ? document.body.innerText : '').slice(0, 200).replace(/\n/g, ' | ') }));
    console.log('AFTER_CLICK', JSON.stringify(after).slice(0, 400));
    // reload once
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => console.log('RELOAD_ERR', e.message));
    for (let i = 0; i < 12; i++) {
      await sleep(2500);
      const info = await page.evaluate(() => ({ title: document.title, txt: (document.body ? document.body.innerText : '').slice(0, 200).replace(/\n/g, ' | ') }));
      console.log('RELOAD_POLL', i, JSON.stringify(info).slice(0, 400));
      if (/pong/.test(info.txt)) break;
    }
    const cookies = await page.cookies();
    console.log('COOKIES', JSON.stringify(cookies).slice(0, 1000));
    const html = await page.content();
    console.log('HTML_HEAD', html.slice(0, 1500).replace(/\s+/g, ' '));
  } catch (e) {
    console.log('ERR', e.message);
  }
  await browser.close().catch(() => {});
})();
