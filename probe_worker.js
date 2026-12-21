const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function maskHost(s, h) {
  if (!h) return s;
  try { return s.split(h).join('<H>'); } catch (e) { return s; }
}

function sigOf(st, hdrs, body, host) {
  const m = maskHost(body, host).toLowerCase();
  const hit = [];
  if (/peatio/.test(m)) hit.push('peatio');
  if (/barong/.test(m)) hit.push('barong');
  if (/ticker_id|base_unit|quote_unit/.test(m)) hit.push('ticker');
  if (/p2pb2b/.test(m)) hit.push('p2pb2b');
  const loc = (hdrs.loc || '').toLowerCase();
  if (/p2pb2b/.test(maskHost(loc, host))) hit.push('loc');
  if (/maintenance|updating/.test(m) && /p2pb2b|exchange/.test(m)) hit.push('maint');
  return hit.join(',');
}

async function one(rawUrl, host, maxlen) {
  const t0 = Date.now();
  const headers = { 'User-Agent': UA };
  if (host) headers['Host'] = host;
  try {
    const r = await fetch(rawUrl, { headers, redirect: 'manual' });
    const ab = await r.arrayBuffer();
    const u8 = new Uint8Array(ab);
    let body = '';
    try { body = new TextDecoder('utf-8', { fatal: false }).decode(u8.slice(0, 512)); } catch (e) {}
    const hdrs = { ct: r.headers.get('content-type') || '', srv: r.headers.get('server') || '', loc: r.headers.get('location') || '', st_h: r.headers.get('server-timing') || '' };
    return { st: r.status, len: u8.length, ms: Date.now() - t0, ct: hdrs.ct, srv: hdrs.srv, loc: hdrs.loc, sig: sigOf(r.status, hdrs, body, host || ''), snip: maskHost(body, host || '').replace(/\s+/g, ' ').slice(0, maxlen || 160) };
  } catch (e) {
    return { err: String((e && e.message) || e), ms: Date.now() - t0 };
  }
}

async function oneCF(rawUrl, host, overrideIp, extraHeaders, maxlen) {
  const t0 = Date.now();
  const headers = { 'User-Agent': UA };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  const init = { headers, redirect: 'manual', cf: { resolveOverride: overrideIp } };
  try {
    const r = await fetch(rawUrl, init);
    const ab = await r.arrayBuffer();
    const u8 = new Uint8Array(ab);
    let body = '';
    try { body = new TextDecoder('utf-8', { fatal: false }).decode(u8.slice(0, 512)); } catch (e) {}
    const hdrs = { ct: r.headers.get('content-type') || '', srv: r.headers.get('server') || '', loc: r.headers.get('location') || '', st_h: r.headers.get('server-timing') || '' };
    return { st: r.status, len: u8.length, ms: Date.now() - t0, ct: hdrs.ct, srv: hdrs.srv, loc: hdrs.loc, sig: sigOf(r.status, hdrs, body, host || ''), snip: maskHost(body, host || '').replace(/\s+/g, ' ').slice(0, maxlen || 160) };
  } catch (e) {
    return { err: String((e && e.message) || e), ms: Date.now() - t0 };
  }
}

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    const q = u.searchParams;
    const mode = q.get('mode') || 'one';
    const host = q.get('host') || 'p2pb2b.com';
    const ctrl = q.get('ctrl') || 'welcome.example.invalid';
    const path = q.get('path') || '/';
    const out = { mode, host, ctrl, path, at: new Date().toISOString() };

    if (mode === 'one') {
      const ip = q.get('ip') || '';
      out.ip = ip;
      out.tests = {};
      out.tests.http80_host = await one('http://' + ip + path, host);
      out.tests.http80_ctrl = await one('http://' + ip + path, ctrl);
      out.tests.http80_plain = await one('http://' + ip + path, null);
      out.tests.https443_ip = await one('https://' + ip + path, host);
      out.tests.res443 = await oneCF('https://' + host + path, host, ip, null);
      out.tests.res80 = await oneCF('http://' + host + path, host, ip, null);
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'bulk') {
      let ips = [];
      const param = q.get('ips') || '';
      if (param) ips = param.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      else {
        try {
          const j = await request.json();
          ips = j.ips || [];
        } catch (e) { out.err = 'bad body: ' + e; }
      }
      const scheme = q.get('scheme') || 'http';
      const doCtrl = (q.get('ctrl_on') || '1') !== '0';
      const cap = parseInt(q.get('cap') || '20', 10);
      ips = ips.slice(0, cap);
      out.n = ips.length;
      const res = [];
      for (let i = 0; i < ips.length; i++) {
        const ip = ips[i];
        const p = await one(scheme + '://' + ip + path, host);
        let c = null;
        if (doCtrl) c = await one(scheme + '://' + ip + path, ctrl);
        let diff = false;
        if (c && !p.err && !c.err) {
          diff = (p.st !== c.st) || (p.loc !== c.loc) || (p.len !== c.len) || (p.sig !== '') || (p.snip !== c.snip);
        } else if (p && !p.err && (p.sig !== '')) {
          diff = true;
        }
        res.push({ ip: ip, p: p, c: c, d: diff });
      }
      out.res = res;
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'ping') {
      out.pong = true;
      out.ua = request.headers.get('user-agent') || '';
      out.cf = { colo: (request.cf && request.cf.colo) || '' };
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  },
};
