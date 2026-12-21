import { connect } from 'cloudflare:sockets';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function maskHost(s, h) {
  if (!h) return s;
  try { return s.split(h).join('<H>'); } catch (e) { return s; }
}

function sigOf(hdrs, body, host) {
  const m = maskHost(body, host).toLowerCase();
  const hits = [];
  if (/peatio/.test(m)) hits.push('peatio');
  if (/barong/.test(m)) hits.push('barong');
  if (/ticker_id|base_unit|quote_unit/.test(m)) hits.push('ticker');
  if (/p2pb2b/.test(m)) hits.push('p2pb2b');
  if (/maintenance|updating/.test(m) && /exchange/.test(m)) hits.push('maint');
  return hits.join(',');
}

async function one(rawUrl, headersObj, cfOpt, maxlen, maskH) {
  const t0 = Date.now();
  const headers = Object.assign({ 'User-Agent': UA }, headersObj || {});
  const init = { headers, redirect: 'manual' };
  if (cfOpt) init.cf = cfOpt;
  try {
    const r = await fetch(rawUrl, init);
    const ab = await r.arrayBuffer();
    const u8 = new Uint8Array(ab);
    let body = '';
    try { body = new TextDecoder('utf-8', { fatal: false }).decode(u8.slice(0, 1024)); } catch (e) {}
    const loc = r.headers.get('location') || '';
    return {
      st: r.status, len: u8.length, ms: Date.now() - t0,
      srv: r.headers.get('server') || '', ct: r.headers.get('content-type') || '', loc: loc.slice(0, 160),
      sig: sigOf({}, body, maskH || ''),
      snip: body.replace(/\s+/g, ' ').slice(0, maxlen || 200),
    };
  } catch (e) {
    return { err: String((e && e.message) || e).slice(0, 120), ms: Date.now() - t0, st: 0 };
  }
}


async function sockProbe(ip, port, opts, tlsOpts, reqStr, maxBytes, timeoutMs) {
  const t0 = Date.now();
  try {
    let sock = connect({ hostname: ip, port: port }, opts || {});
    if (tlsOpts) {
      let s2 = sock.startTls(tlsOpts);
      if (s2 && typeof s2.then === 'function') s2 = await s2;
      sock = s2;
    }
    const writer = sock.writable.getWriter();
    await writer.write(new TextEncoder().encode(reqStr));
    try { await writer.close(); } catch (e) {}
    const reader = sock.readable.getReader();
    const chunks = []; let total = 0;
    const deadline = Date.now() + (timeoutMs || 4000);
    while (total < (maxBytes || 2048)) {
      const rd = await Promise.race([
        reader.read(),
        new Promise(function (res) { setTimeout(function () { res({ timeout: true }); }, Math.max(1, deadline - Date.now())); }),
      ]);
      if (rd.timeout) break;
      if (rd.done) break;
      if (rd.value) { chunks.push(rd.value); total += rd.value.length; }
      if (Date.now() > deadline) break;
    }
    try { reader.releaseLock(); } catch (e) {}
    try { sock.close(); } catch (e) {}
    const all = new Uint8Array(total); let off = 0;
    for (const c of chunks) { all.set(c, off); off += c.length; }
    const text = new TextDecoder().decode(all.slice(0, maxBytes || 2048));
    return { len: total, ms: Date.now() - t0, snip: text.replace(/\r/g, '').replace(/\s+/g, ' ').slice(0, 700) };
  } catch (e) {
    return { err: String((e && e.message) || e).slice(0, 160), ms: Date.now() - t0 };
  }
}

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    const q = u.searchParams;
    const mode = q.get('mode') || 'ping';
    const host = q.get('host') || 'p2pb2b.com';
    const ctrl = q.get('ctrl') || 'welcome.example.invalid';
    const path = q.get('path') || '/';
    const out = { mode, host, ctrl, path, at: new Date().toISOString() };

    if (mode === 'ping') {
      out.pong = true;
      out.colo = (request.cf && request.cf.colo) || '';
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'one2') {
      const ip = q.get('ip') || '';
      out.ip = ip;
      const T = {};
      T.san_ipify = await one('https://api.ipify.org/?format=json');
      T.ip_http = await one('http://' + ip + '/');
      T.sslip_http_host = await one('http://' + ip + '.sslip.io/', { Host: host }, null, 200, host);
      T.sslip_http_ctrl = await one('http://' + ip + '.sslip.io/', { Host: ctrl }, null, 200, ctrl);
      T.sslip_http_plain = await one('http://' + ip + '.sslip.io/', null, null, 200, '');
      T.sslip_https_host = await one('https://' + ip + '.sslip.io/', { Host: host }, null, 200, host);
      T.nip_http_host = await one('http://' + ip + '.nip.io/', { Host: host }, null, 200, host);
      T.res443_ip = await one('https://' + host + '/', null, { resolveOverride: ip }, 200, host);
      T.res443_sslip = await one('https://' + host + '/', null, { resolveOverride: ip + '.sslip.io' }, 200, host);
      T.res443_nip = await one('https://' + host + '/', null, { resolveOverride: ip + '.nip.io' }, 200, host);
      T.res80_sslip = await one('http://' + host + '/', null, { resolveOverride: ip + '.sslip.io' }, 200, host);
      out.tests = T;
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'hostvar') {
      const ip = q.get('ip') || '49.12.4.167';
      const base = q.get('base') || ('http://' + ip + '.sslip.io/');
      out.ip = ip; out.base = base;
      const T = {};
      T.h_u = await one(base, { Host: host }, null, 200, host);
      T.c_u = await one(base, { Host: ctrl }, null, 200, ctrl);
      try {
        const rq = new Request(base, { headers: { Host: host }, redirect: 'manual' });
        const r = await fetch(rq);
        const t = await r.text();
        T.h_obj = { st: r.status, len: t.length, snip: t.replace(/\s+/g, ' ').slice(0, 200) };
      } catch (e) { T.h_obj = { err: String(e && e.message || e).slice(0, 120) }; }
      try {
        const rq = new Request(base, { headers: [['Host', host]], redirect: 'manual' });
        const r = await fetch(rq);
        const t = await r.text();
        T.h_app = { st: r.status, len: t.length, snip: t.replace(/\s+/g, ' ').slice(0, 200) };
      } catch (e) { T.h_app = { err: String(e && e.message || e).slice(0, 120) }; }
      T.h_lower = await one(base, { host: host }, null, 200, host);
      T.xfh = await one(base, { 'X-Forwarded-Host': host, Host: host }, null, 200, host);
      out.tests = T;
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'sock') {
      const ip = q.get('ip') || '49.12.4.167';
      const port = parseInt(q.get('port') || '80', 10);
      const sch = q.get('sock') || 'http';
      out.ip = ip; out.port = port;
      const T = {};
      const reqHttp = 'GET / HTTP/1.1\r\nHost: ' + host + '\r\nUser-Agent: ' + UA + '\r\nAccept: */*\r\nConnection: close\r\n\r\n';
      const reqCtrl = 'GET / HTTP/1.1\r\nHost: ' + ctrl + '\r\nUser-Agent: ' + UA + '\r\nAccept: */*\r\nConnection: close\r\n\r\n';
      if (sch === 'http' || sch === 'both') {
        T.sock80_host = await sockProbe(ip, port, { secureTransport: 'off' }, null, reqHttp, 2048, 5000);
        T.sock80_ctrl = await sockProbe(ip, port, { secureTransport: 'off' }, null, reqCtrl, 2048, 5000);
      }
      if (sch === 'tls' || sch === 'both') {
        T.tls_starttls_sni = await sockProbe(ip, port, { secureTransport: 'starttls' }, { expectedServerHostname: host }, reqHttp, 2048, 6000);
        T.tls_on = await sockProbe(ip, port, { secureTransport: 'on' }, null, reqHttp, 2048, 6000);
      }
      out.tests = T;
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    if (mode === 'bulk') {
      let ips = [];
      const param = q.get('ips') || '';
      if (param) ips = param.split(',');
      else {
        try { const j = await request.json(); ips = j.ips || []; } catch (e) { out.err = 'bad body'; }
      }
      ips = ips.map(function (x) { return String(x).trim(); }).filter(Boolean);
      const cap = parseInt(q.get('cap') || '48', 10);
      ips = ips.slice(0, cap);
      const scheme = q.get('scheme') || 'http';
      const ctrlOn = (q.get('ctrl_on') || '0') === '1';
      const dnsSuffix = q.get('suffix') || 'sslip.io';
      const par = parseInt(q.get('par') || '16', 10);
      const t0 = Date.now();
      const res = [];
      const cand = [];
      let ok = 0, err = 0, non2xx = 0;
      for (let base = 0; base < ips.length; base += par) {
        const batch = ips.slice(base, base + par);
        const rs = await Promise.all(batch.map(async function (ip) {
          const url = scheme + '://' + ip + '.' + dnsSuffix + path;
          const p = await one(url, { Host: host }, null, 160, host);
          let c = null;
          if (ctrlOn) c = await one(url, { Host: ctrl }, null, 160, ctrl);
          return { ip: ip, p: p, c: c };
        }));
        for (const r of rs) {
          const p = r.p;
          if (p.st === 0) err++;
          else { ok++; if (p.st < 200 || p.st >= 300) non2xx++; }
          const locHit = /p2pb2b|peatio|barong/i.test(p.loc || '');
          let d = false;
          if (r.c) {
            const c = r.c;
            d = (p.st !== c.st) || (p.len !== c.len) || (p.loc !== c.loc) || (p.st === 0) !== (c.st === 0);
          }
          const interesting = (p.st !== 0) && ((p.sig && p.sig !== '') || locHit || d || (p.st === 200 && /json/.test(p.ct || '')));
          if (interesting) cand.push({ ip: r.ip, p: p, c: r.c });
          res.push([r.ip, p.st, p.len, p.ms]);
        }
      }
      out.n = ips.length; out.ok = ok; out.err = err; out.non2xx = non2xx; out.ms = Date.now() - t0;
      out.cand = cand.slice(0, 40);
      out.r = res;
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
    }

    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  },
};
