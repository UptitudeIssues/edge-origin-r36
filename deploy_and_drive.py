#!/usr/bin/env python3
"""Deploy probe_worker.js to a fresh Cloudflare temporary account, then run cfw_drive.js against it."""
import subprocess, re, os, json, sys

here = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(here, 'deploy_cfg.json'))) if os.path.exists(os.path.join(here, 'deploy_cfg.json')) else {}
proj = '/tmp/' + cfg.get('name', 'edge-fetch-preview')


def run(cmd, timeout=400, cwd=None, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=e)
    return r.returncode, r.stdout + r.stderr


rc, out = run('rm -rf %s && mkdir -p %s && cd %s && npx -y cf@latest init . 2>&1 | tail -3' % (proj, proj, proj), 300)
print('INIT rc=%s' % rc, out[-400:])
run('cp %s/probe_worker.js %s/src/index.ts' % (here, proj))
rc, out = run('cd %s && npx -y cf@latest deploy --temporary-account 2>&1 | tail -40' % proj, 400)
print('DEPLOY rc=%s' % rc, out[-2500:])
m = re.search(r'https://[a-z0-9.-]+\.workers\.dev', out)
url = m.group(0) if m else ''
print('WORKER_URL=' + url)
if not url:
    sys.exit(1)

# direct (Azure egress) calibration against 49.12.4.167:80
for hh in ['p2pb2b.com', 'welcome.example.invalid', '49.12.4.167.sslip.io']:
    rc, out = run("curl -sS -m 10 -o /tmp/dc.bin -w '%%{http_code} %%{size_download}' -H 'Host: %s' http://49.12.4.167/ ; echo ; head -c 80 /tmp/dc.bin | tr '\\n' ' '" % hh, 30)
    print('DIRECT_CALIB Host=%s -> rc=%s %s' % (hh, rc, out.strip()[:300]))

workdir = os.path.join(here, 'work')
env = {'TARGET': url, 'QFILE': os.path.join(here, 'drive_queries.json'), 'NODE_PATH': os.path.join(workdir, 'node_modules')}
rc, out = run('node %s/cfw_drive.js' % here, 900, cwd=workdir, env=env)
print('DRIVE rc=%s' % rc)
print(out[-20000:])
