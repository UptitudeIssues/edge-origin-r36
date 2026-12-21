#!/usr/bin/env python3
import subprocess, os

def run(cmd, timeout=300, cwd=None):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    out = (r.stdout + r.stderr)
    print('=== CMD', cmd, 'rc=%s' % r.returncode)
    print(out[-8000:])
    return r

run('rm -rf /tmp/w36 && mkdir -p /tmp/w36 && cd /tmp/w36 && npx -y cf@latest init . 2>&1 | tail -30', timeout=300)
for f in ['src/index.ts', 'package.json', 'cloudflare.config.ts', 'vite.config.ts', 'tsconfig.json']:
    p = '/tmp/w36/' + f
    if os.path.exists(p):
        print('===== FILE', f)
        print(open(p).read()[:3000])
run('cd /tmp/w36 && npx -y cf@latest deploy --temporary-account 2>&1 | tail -60', timeout=300)
