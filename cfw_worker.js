// edge fetch worker (playground)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function readBody(r, max) {
  const ab = await r.arrayBuffer();
  const u8 = new Uint8Array(ab);
  let s = '';
  try { s = new TextDecoder('utf-8', {fatal: false}).decode(u8.slice(0, Math.min(u8.length, max))); } catch (e) {}
  return {len: u8.length, s};
}

async function tryFetch(url, init, max) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, init);
    const b = await readBody(r, max || 400);
    return {st: r.status, len: b.len, ms: Date.now() - t0,
      ct: r.headers.get('content-type') || '',
      loc: r.headers.get('location') || '',
      srv: r.headers.get('server') || '',
      st_h: r.headers.get('server-timing') || '',
      cf: r.headers.get('cf-ray') || '',
      body: b.s.replace(/\s+/g, ' ').slice(0, max || 400)};
  } catch (e) {
    return {err: String((e && e.message) || e), ms: Date.now() - t0};
  }
}

export default {
  async fetch(request) {
    const u = new URL(request.url);
    const q = u.searchParams;
    const ip = q.get('ip') || '';
    const host = q.get('host') || 'p2pb2b.com';
    const ctrl = q.get('ctrl') || 'welcome.example.invalid';
    const path = q.get('path') || '/';
    const mode = q.get('mode') || 'one';
    const out = {mode, ip, host, path, tests: {}};
    if (mode === 'one' && ip) {
      out.tests.direct80 = await tryFetch('http://' + ip + path, {headers: {'User-Agent': UA}});
      out.tests.host80 = await tryFetch('http://' + ip + path, {headers: {'User-Agent': UA, 'Host': host}});
      out.tests.ctrl80 = await tryFetch('http://' + ip + path, {headers: {'User-Agent': UA, 'Host': ctrl}});
      out.tests.res443 = await tryFetch('https://' + host + path, {cf: {resolveOverride: ip}, headers: {'User-Agent': UA}});
      out.tests.res80 = await tryFetch('http://' + host + path, {cf: {resolveOverride: ip}, headers: {'User-Agent': UA}});
      out.tests.direct443 = await tryFetch('https://' + ip + path, {headers: {'User-Agent': UA}});
      out.tests.host443 = await tryFetch('https://' + ip + path, {headers: {'User-Agent': UA, 'Host': host}});
    }
    return new Response(JSON.stringify(out), {headers: {'content-type': 'application/json'}});
  }
};
