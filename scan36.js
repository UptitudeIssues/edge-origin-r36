// CF-egress scanner driver: pass workers.dev challenge with Chrome, then drive the worker's
// sockbulk mode over HTTP with concurrency. Writes candidate results and a summary.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TARGET = process.env.TARGET;
const OUT = process.env.OUT || '/tmp/scan36_out.jsonl';
const CAP = parseInt(process.env.CAP || '5', 10);
const CONC = parseInt(process.env.CONC || '8', 10);
const TO = parseInt(process.env.TO || '2500', 10);
const LIMIT = parseInt(process.env.LIMIT || '0', 10);
const PAR = process.env.PAR || '6';
const PORT = process.env.PORT || '80';
const BOTH = process.env.BOTH || '1';
const IPS_ENV = process.env.IPS || '';
const IPS_FILE = process.env.IPS_FILE || '';

function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

let page = null;
let cookieHeader = '';

async function passChallenge() {
  await page.goto(TARGET + '/?mode=ping', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 40; i++) {
    const txt = await page.evaluate(() => (document.body ? document.body.innerText : ''));
    if (/pong/.test(txt)) { log('CHALLENGE_PASSED poll', i); break; }
    if (i >= 2) {
      const tf = page.frames().find((f) => /challenges\.cloudflare\.com/.test(f.url()));
      if (tf) {
        try {
          const el = await tf.$('body');
          const box = el ? await el.boundingBox() : null;
          if (box && box.width > 0) await page.mouse.click(box.x + Math.min(30, box.width / 2), box.y + Math.min(30, box.height / 2));
        } catch (e) {}
      }
    }
    await sleep(1500);
  }
  try {
    const cdp = await page.target().createCDPSession();
    const ck = await cdp.send('Network.getAllCookies');
    cookieHeader = ck.cookies.map((c) => c.name + '=' + c.value).join('; ');
    log('COOKIES', ck.cookies.map((c) => c.name + '=' + c.domain).join(','));
  } catch (e) { log('COOKIE_ERR', e.message); }
}

async function callWorker(ips) {
  const url = TARGET + '/?mode=sockbulk&cap=' + CAP + '&both=' + BOTH + '&to=' + TO + '&par=' + PAR + '&port=' + PORT;
  const h = { 'User-Agent': UA, 'Accept': 'application/json', 'Content-Type': 'application/json' };
  if (cookieHeader) h['Cookie'] = cookieHeader;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify({ ips: ips }) });
      const t = await r.text();
      if (r.status === 200) {
        try { return JSON.parse(t); } catch (e) { log('BAD_JSON', t.slice(0, 120)); }
      } else {
        log('HTTP', r.status, 'cf-mitigated=' + r.headers.get('cf-mitigated'), t.slice(0, 400));
        if (r.headers.get('cf-mitigated') === 'challenge' || r.status === 403) await passChallenge();
      }
    } catch (e) { log('FETCH_ERR', e.message); }
    await sleep(500 + attempt * 700);
  }
  return null;
}

(async () => {
  let ips = [];
  if (IPS_ENV) ips = IPS_ENV.split(',').map((s) => s.trim()).filter(Boolean);
  if (IPS_FILE) ips = ips.concat(fs.readFileSync(IPS_FILE, 'utf8').split(/\s+/).map((s) => s.trim()).filter(Boolean));
  if (LIMIT > 0) ips = ips.slice(0, LIMIT);
  log('IPS', ips.length, 'CAP', CAP, 'CONC', CONC, 'TO', TO, 'PORT', PORT, 'BOTH', BOTH);
  if (!ips.length) { log('no ips'); return; }

  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled', '--window-size=1366,900', '--lang=en-US',
      '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setViewport({ width: 1366, height: 900 });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await passChallenge();

  // build batches
  const batches = [];
  for (let i = 0; i < ips.length; i += CAP) batches.push(ips.slice(i, i + CAP));
  let next = 0, done = 0, okIP = 0, errIP = 0, nCand = 0, bad = 0;
  const t0 = Date.now();
  const outFd = fs.openSync(OUT, 'a');
  const weakFd = fs.openSync(OUT + '.weak', 'a');
  let nWeak = 0;

  async function worker() {
    while (true) {
      const idx = next++;
      if (idx >= batches.length) return;
      const batch = batches[idx];
      const t1 = Date.now();
      const res = await callWorker(batch);
      if (!res) { bad++; log('BATCH_FAIL', idx, batch.slice(0, 2).join(',')); continue; }
      if (res.err === 'Too many subrequests...' || (res.cand && res.cand.length === 0 && res.ok === 0 && res.err === 0 && res.n === 0)) { log('ODD', JSON.stringify(res).slice(0, 200)); }
      okIP += res.ok || 0; errIP += res.err || 0;
      if (res.cand && res.cand.length) {
        for (const c of res.cand) {
          nCand++;
          fs.writeSync(outFd, JSON.stringify({ src: 'cfbulk', port: PORT, ip: c.ip, p: c.p, c: c.c }) + '\n');
        }
      }
      if (res.r && res.r.length) {
        const candSet = new Set((res.cand || []).map((c) => c.ip));
        for (const row of res.r) {
          if (row && row[5] === 1 && !candSet.has(row[0])) {
            fs.writeSync(weakFd, row[0] + '\n');
            nWeak++;
          }
        }
      }
      done++;
      if (done % 10 === 0 || done === batches.length) {
        const el = (Date.now() - t0) / 1000;
        const ipDone = done * CAP;
        log('PROG batches', done, '/', batches.length, 'ip~', ipDone, 'ok', okIP, 'err', errIP, 'cand', nCand, 'bad', bad, 'rate_ip_s', (ipDone / el).toFixed(1), 'dt_ms', Date.now() - t1);
      }
    }
  }
  await Promise.all(Array.from({ length: CONC }, () => worker()));
  fs.closeSync(outFd); try { fs.closeSync(weakFd); } catch (e) {}
  const el = (Date.now() - t0) / 1000;
  log('SUMMARY total_ips', ips.length, 'batches', batches.length, 'ok', okIP, 'err', errIP, 'cand', nCand, 'weak', nWeak, 'bad', bad, 'elapsed_s', el.toFixed(1), 'rate_ip_s', (ips.length / el).toFixed(1));
  await browser.close().catch(() => {});
})().catch((e) => { console.log('FATAL', e.stack || e.message); process.exit(1); });
