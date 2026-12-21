#!/usr/bin/env python3
import subprocess, urllib.request, ssl, re

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
req = urllib.request.Request('https://cloudflareworkers.com/', headers={'User-Agent': UA})
html = urllib.request.urlopen(req, timeout=30, context=ssl.create_default_context()).read().decode('utf-8', 'replace')
txt = re.sub(r'<[^>]+>', ' ', html)
txt = re.sub(r'\s+', ' ', txt)
print('PAGE_TEXT:', txt[:3000])

for cmd in ['node -v', 'npm -v', 'npx --version']:
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=60)
    print('CMD', cmd, '->', (r.stdout + r.stderr).strip()[:200])

r = subprocess.run('timeout 120 npx -y cf@latest --help 2>&1 | head -120', shell=True, capture_output=True, text=True, timeout=200)
print('=== npx -y cf@latest --help (rc=%s)' % r.returncode)
print((r.stdout + r.stderr)[-6000:])
