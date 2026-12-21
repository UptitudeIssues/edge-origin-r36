#!/usr/bin/env python3
import subprocess

def run(cmd, timeout=240, cwd=None):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    out = (r.stdout + r.stderr)
    print('=== CMD', cmd, 'rc=%s' % r.returncode)
    print(out[-7000:])
    return out

run('npx -y cf@latest deploy --help')
run('npx -y cf@latest init --help')
# try non-interactive init in a temp dir
run('mkdir -p /tmp/w36 && cd /tmp/w36 && npx -y cf@latest init . 2>&1 | head -80', timeout=240)
run('ls -la /tmp/w36; find /tmp/w36 -maxdepth 3 -type f | head -50')
