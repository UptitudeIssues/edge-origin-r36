#!/usr/bin/env python3
"""Init a cf worker project, copy probe_worker.js into it, deploy to a temporary account,
then run the tests described in tests36.json against the deployed workers.dev URL."""
import subprocess, re, json, os, sys, time, urllib.request, urllib.error, ssl

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'


def sh(cmd, timeout=300, cwd=None):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    return r.returncode, (r.stdout + r.stderr)


def http(url, data=None, headers=None, timeout=90):
    h = {'User-Agent': UA, 'Accept': 'application/json,text/plain,*/*'}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=data, headers=h, method='POST' if data is not None else 'GET')
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()
    except Exception as e:
        return 0, {}, ('ERR %s: %s' % (type(e).__name__, e)).encode()


def main():
    tests_file = sys.argv[1] if len(sys.argv) > 1 else 'tests36.json'
    cfg = json.load(open(tests_file)) if os.path.exists(tests_file) else {}
    proj = '/tmp/' + cfg.get('name', 'edge-fetch-preview')

    rc, out = sh('rm -rf %s && mkdir -p %s && cd %s && npx -y cf@latest init . 2>&1 | tail -6' % (proj, proj, proj), 300)
    print('INIT rc=%s' % rc, out[-800:])
    sh('cp probe_worker.js %s/src/index.ts' % proj)

    url = ''
    if not cfg.get('skip_deploy'):
        rc, out = sh('cd %s && npx -y cf@latest deploy --temporary-account 2>&1 | tail -45' % proj, 400)
        print('DEPLOY rc=%s' % rc, out[-3500:])
        m = re.search(r'https://[a-z0-9.-]+\.workers\.dev', out)
        url = m.group(0) if m else ''
    else:
        url = cfg.get('worker_url', '')
    print('WORKER_URL=' + url)
    if not url:
        for t in cfg.get('tests', []):
            pass
        return

    # ping first
    s, h, b = http(url + '/?mode=ping')
    print('PING', s, len(b), b[:300])

    for t in cfg.get('tests', []):
        u = url + '/' + t.get('qs', '')
        t0 = time.time()
        s, h, b = http(u, timeout=120)
        print('=== TEST %s %s -> %s len=%d dt=%.2f' % (t.get('name', ''), t.get('qs', ''), s, len(b), time.time() - t0))
        if h.get('cf-mitigated'):
            print('   cf-mitigated:', h.get('cf-mitigated'), b[:200])
        print(b[:t.get('max', 2500)].decode('utf-8', 'replace'))
        time.sleep(0.3)

    for t in cfg.get('bulk', []):
        qs = t.get('qs', 'mode=bulk')
        body = json.dumps({'ips': t.get('ips', [])}).encode()
        t0 = time.time()
        s, h, b = http(url + '/?' + qs, data=body, headers={'Content-Type': 'application/json'}, timeout=180)
        print('=== BULK %s n=%d -> %s len=%d dt=%.2f' % (t.get('name', ''), len(t.get('ips', [])), s, len(b), time.time() - t0))
        print(b[:t.get('max', 6000)].decode('utf-8', 'replace'))


if __name__ == '__main__':
    main()
