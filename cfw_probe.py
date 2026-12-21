#!/usr/bin/env python3
"""Submit a worker to cloudflareworkers.com playground and query its preview URL."""
import json, ssl, sys, time, urllib.request, urllib.error, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'


def http(url, method='GET', data=None, headers=None, timeout=45):
    h = {'User-Agent': UA}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()
    except Exception as e:
        return 0, {}, ('ERR %s: %s' % (type(e).__name__, e)).encode()


def find_preview(obj, depth=0):
    if depth > 4:
        return None
    if isinstance(obj, str):
        if obj.startswith('http'):
            return obj
        return None
    if isinstance(obj, dict):
        for k in ('preview', 'previewUrl', 'preview_url', 'url', 'endpoint'):
            if k in obj and isinstance(obj[k], str) and obj[k].startswith('http'):
                return obj[k]
        for v in obj.values():
            r = find_preview(v, depth + 1)
            if r:
                return r
    if isinstance(obj, list):
        for v in obj:
            r = find_preview(v, depth + 1)
            if r:
                return r
    return None


def main():
    script_file = sys.argv[1]
    tests = json.loads(sys.argv[2]) if len(sys.argv) > 2 else [{"ip": "49.12.4.167"}]
    script = open(script_file, 'rb').read()

    # reachability + endpoint discovery
    for u in ['https://cloudflareworkers.com/', 'https://workers.cloudflare.com/playground']:
        s, h, b = http(u)
        print('GET', u, s, len(b), 'ct=', h.get('content-type'), 'body0=', b[:150])

    # try submit
    variants = [
        ('js', {'Content-Type': 'application/javascript', 'Origin': 'https://workers.cloudflare.com'}),
        ('js-plain', {'Content-Type': 'application/javascript'}),
        ('text', {'Content-Type': 'text/plain'}),
    ]
    preview = None
    resp = None
    for name, hd in variants:
        s, h, b = http('https://cloudflareworkers.com/script', method='POST', data=script, headers=hd)
        print('POST /script', name, '->', s, 'ct=', h.get('content-type'), 'len=', len(b), 'body=', b[:600])
        try:
            resp = json.loads(b.decode('utf-8', 'replace'))
        except Exception:
            resp = None
        if resp:
            pv = find_preview(resp)
            if pv:
                preview = pv
                print('PREVIEW:', preview)
                break
        time.sleep(1)

    # inspect playground page for API hints if failed
    if not preview:
        s, h, b = http('https://workers.cloudflare.com/playground')
        txt = b.decode('utf-8', 'replace')
        print('playground page:', s, len(b))
        for kw in ['cloudflareworkers.com', '/script', 'preview', 'api']:
            i = txt.find(kw)
            if i >= 0:
                print('  kw', kw, '->', txt[max(0, i - 120):i + 160].replace('\n', ' '))
        s, h, b = http('https://cloudflareworkers.com/', method='POST', data=script,
                       headers={'Content-Type': 'application/javascript'})
        print('POST / ->', s, len(b), b[:300])
        return

    base = preview
    for t in tests:
        qs = urllib.parse.urlencode(t)
        sep = '&' if '?' in base else '?'
        url = base + sep + qs
        t0 = time.time()
        s, h, b = http(url, timeout=60)
        print('=== TEST', t, '->', s, len(b), 'dt=%.2f' % (time.time() - t0), 'hdr=', {k: v for k, v in h.items() if k.lower() in ('content-type', 'cf-ray', 'server')})
        print(b[:1500].decode('utf-8', 'replace'))
        time.sleep(0.5)


if __name__ == '__main__':
    main()
