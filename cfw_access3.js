// Chrome Turnstile challenge pass attempt with WebGL diagnostics, frame logging, click.
const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TARGET = process.env.TARGET;
const HEADFUL = process.env.HEADFUL === '1';

(async () => {
  const args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-blink-features=AutomationControlled', '--window-size=1366,900', '--lang=en-US'];
  if (process.env.GLFLAGS) args.push(...process.env.GLFLAGS.split(' ').filter(Boolean));
  else args.push('--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist');
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: HEADFUL ? false : 'new', args });
  console.log('BROWSER', await browser.version(), 'headful=' + HEADFUL, 'args=' + args.join(' '));
  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setViewport({ width: 1366, height: 900 });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  page.on('response', (r) => { const u = r.url(); if (/turnstile|challenge-platform|workers\.dev/.test(u)) console.log('RESP', r.status(), u.slice(0, 150)); });
  try {
    const resp = await page.goto(TARGET + '/?mode=ping', { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('GOTO status', resp && resp.status());
    const gl = await page.evaluate(() => {
      try {
        const c = document.createElement('canvas');
        const g = c.getContext('webgl') || c.getContext('experimental-webgl');
        if (!g) return 'no-webgl';
        const e = g.getExtension('WEBGL_debug_renderer_info');
        return (e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) + ' | ' + g.getParameter(g.VENDOR);
      } catch (e) { return 'ERR ' + e.message; }
    });
    console.log('WEBGL', gl);
    for (let i = 0; i < 16; i++) {
      await sleep(3000);
      const info = await page.evaluate(() => ({
        title: document.title, txt: (document.body ? document.body.innerText : '').slice(0, 120).replace(/\n/g, ' | '),
        ifr: Array.from(document.querySelectorAll('iframe')).map((f) => (f.src || '').slice(0, 120)),
      }));
      const frames = page.frames().map((f) => f.url().slice(0, 120));
      console.log('POLL', i, JSON.stringify(info).slice(0, 400), 'FRAMES=' + JSON.stringify(frames).slice(0, 400));
      if (/pong/.test(info.txt)) break;
      // try click inside turnstile frame if present
      const tf = page.frames().find((f) => /challenges\.cloudflare\.com/.test(f.url()));
      if (tf && i === 3) {
        try {
          const el = await tf.$('body');
          const box = el ? await el.boundingBox() : null;
          console.log('TS_FRAME box', JSON.stringify(box));
          if (box) { await page.mouse.click(box.x + Math.min(30, box.width / 2), box.y + Math.min(30, box.height / 2)); console.log('CLICKED_TS'); }
        } catch (e) { console.log('TS_CLICK_ERR', e.message); }
      }
    }
    const cookies = await page.cookies();
    console.log('COOKIES', JSON.stringify(cookies).map ? JSON.stringify(cookies).slice(0, 800) : '');
  } catch (e) { console.log('ERR', e.message); }
  await browser.close().catch(() => {});
})();
