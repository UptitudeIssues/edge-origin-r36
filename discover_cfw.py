#!/usr/bin/env python3
"""Download cloudflareworkers.com playground HTML + JS assets and look for the script-submit API."""
import re, sys, urllib.request, ssl

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=40, context=ssl.create_default_context()) as r:
        return r.status, r.read()


def main():
    base = 'https://cloudflareworkers.com'
    s, html = get(base + '/')
    txt = html.decode('utf-8', 'replace')
    print('HTML', s, len(txt))
    print('HTMLBODY_START', txt[:6000].replace('\n',' ')[:6000], 'HTMLBODY_END')
    assets = re.findall(r'(?:src|href)="([^"]+)"', txt)
    assets = [a for a in assets if ('.js' in a or '.css' in a or 'asset' in a)]
    print('ASSETS', assets)
    import os
    os.makedirs('/tmp/cfw_assets', exist_ok=True)
    for a in assets:
        cands = [a] if a.startswith('http') else [base + a, 'https://workers.cloudflare.com' + a, base + '/playground' + a]
        for u in cands:
            try:
                s2, b = get(u); break
            except Exception as e:
                print('ERR', u, e); continue
        else:
            continue
        try:
            s2, b = get(u)
        except Exception as e:
            print('ERR', u, e); continue
        name = a.split('/')[-1]
        open('/tmp/cfw_assets/' + name, 'wb').write(b)
        j = b.decode('utf-8', 'replace')
        print('ASSET', name, s2, len(j))
        for kw in ['/script', 'cloudflareworkers.com', '/preview', 'previewUrl', 'workers.dev', 'POST', 'createWorker', 'preview']:
            idx = [m.start() for m in re.finditer(re.escape(kw), j)][:3]
            for i in idx:
                sn = j[max(0, i - 200):i + 260].replace('\n', ' ')
                print('  KW[%s]@%d: %s' % (kw, i, sn[:460]))


if __name__ == '__main__':
    main()
