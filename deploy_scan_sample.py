#!/usr/bin/env python3
"""Deploy worker and run a throughput test on the sample IP list with two configs."""
import subprocess, re, os, sys

here = os.path.dirname(os.path.abspath(__file__))
proj = '/tmp/edge-fetch-preview'


def run(cmd, timeout=900, cwd=None, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=e)
    return r.returncode, r.stdout + r.stderr


rc, out = run('rm -rf %s && mkdir -p %s && cd %s && npx -y cf@latest init . 2>&1 | tail -2' % (proj, proj, proj), 300)
print('INIT rc=%s' % rc)
run('cp %s/probe_worker.js %s/src/index.ts' % (here, proj))
rc, out = run('cd %s && npx -y cf@latest deploy --temporary-account 2>&1 | tail -15' % proj, 400)
m = re.search(r'https://[a-z0-9.-]+\.workers\.dev', out)
url = m.group(0) if m else ''
print('DEPLOY rc=%s WORKER_URL=%s' % (rc, url))
if not url:
    print(out[-2000:]); sys.exit(1)

workdir = os.path.join(here, 'work')
base_env = {'TARGET': url, 'IPS_FILE': os.path.join(here, 'ips_sample_1022.txt'), 'NODE_PATH': os.path.join(workdir, 'node_modules')}
configs = [('both5_c32', {'CAP': '5', 'CONC': '32', 'BOTH': '1', 'TO': '1200', 'PAR': '10', 'OUT': '/tmp/out_both5_c32.jsonl'}),
           ('single10_c32', {'CAP': '10', 'CONC': '32', 'BOTH': '0', 'TO': '1200', 'PAR': '10', 'OUT': '/tmp/out_single10_c32.jsonl'}),
           ('single10_c64', {'CAP': '10', 'CONC': '64', 'BOTH': '0', 'TO': '1200', 'PAR': '10', 'OUT': '/tmp/out_single10_c64.jsonl'})]
for name, cfg in configs:
    env = dict(base_env); env.update(cfg)
    rc, out = run('node %s/scan36.js' % here, 800, cwd=workdir, env=env)
    print('=== SCAN %s rc=%s' % (name, rc))
    print(out[-3000:])
    p = cfg['OUT']
    if os.path.exists(p):
        lines = open(p).read().splitlines()
        print('CAND_LINES %s = %d' % (name, len(lines)))
        for l in lines[:12]:
            print('  CAND', l[:600])
