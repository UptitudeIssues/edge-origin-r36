#!/usr/bin/env python3
"""Deploy probe_worker.js to a temp account and run scan36.js with a few CAP configs for calibration."""
import subprocess, re, os, sys

here = os.path.dirname(os.path.abspath(__file__))
proj = '/tmp/edge-fetch-preview'


def run(cmd, timeout=600, cwd=None, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=e)
    return r.returncode, r.stdout + r.stderr


rc, out = run('rm -rf %s && mkdir -p %s && cd %s && npx -y cf@latest init . 2>&1 | tail -2' % (proj, proj, proj), 300)
print('INIT rc=%s' % rc)
run('cp %s/probe_worker.js %s/src/index.ts' % (here, proj))
rc, out = run('cd %s && npx -y cf@latest deploy --temporary-account 2>&1 | tail -20' % proj, 400)
print('DEPLOY rc=%s' % rc, out[-800:])
m = re.search(r'https://[a-z0-9.-]+\.workers\.dev', out)
url = m.group(0) if m else ''
print('WORKER_URL=' + url)
if not url:
    sys.exit(1)

workdir = os.path.join(here, 'work')
base_env = {'TARGET': url, 'IPS_FILE': os.path.join(here, 'ips_test.txt'), 'NODE_PATH': os.path.join(workdir, 'node_modules')}
for cap, conc, both, to in [(5, 4, '1', '2500'), (12, 4, '1', '2500'), (25, 2, '1', '2500'), (5, 8, '1', '2500')]:
    env = dict(base_env)
    env.update({'CAP': str(cap), 'CONC': str(conc), 'BOTH': both, 'TO': to, 'OUT': '/tmp/out_cap%s.jsonl' % cap})
    rc, out = run('node %s/scan36.js' % here, 300, cwd=workdir, env=env)
    print('=== SCAN CAP=%s CONC=%s BOTH=%s rc=%s' % (cap, conc, both, rc))
    print(out[-4000:])
    try:
        print('OUT_JSONL cap%s:' % cap, open('/tmp/out_cap%s.jsonl' % cap).read()[:1500])
    except Exception as e:
        print('no out', e)
