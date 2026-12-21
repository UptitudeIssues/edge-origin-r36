#!/usr/bin/env python3
"""Deploy probe worker (fresh temp account) then run scan36.js over a shard of chunks (or an IP list)."""
import subprocess, re, os, sys, ipaddress, time, json

here = os.path.dirname(os.path.abspath(__file__))
shard = int(os.environ.get('SHARD', '0'))
shards = int(os.environ.get('SHARDS', '1'))
chunks_file = os.environ.get('CHUNKS_FILE', 'chunks_r34.txt')
ips_file_in = os.environ.get('IPS_FILE', '')
cap = os.environ.get('CAP', '10')
both = os.environ.get('BOTH', '0')
conc = os.environ.get('CONC', '32')
to = os.environ.get('TO', '1200')
par = os.environ.get('PAR', '10')
max_ips = int(os.environ.get('MAX_IPS', '0'))
port = os.environ.get('PORT', '80')
bucket = os.environ.get('BUCKET', '')   # optional: split expanded IPs into buckets
buckets = int(os.environ.get('BUCKETS', '1'))
proj = '/tmp/edge-fetch-preview'


def run(cmd, timeout=900, cwd=None, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=e)
    return r.returncode, r.stdout + r.stderr


# 1. deploy fresh worker
rc, out = run('rm -rf %s && mkdir -p %s && cd %s && npx -y cf@latest init . 2>&1 | tail -2' % (proj, proj, proj), 300)
run('cp %s/probe_worker.js %s/src/index.ts' % (here, proj))
rc, out = run('cd %s && npx -y cf@latest deploy --temporary-account 2>&1 | tail -15' % proj, 400)
m = re.search(r'https://[a-z0-9.-]+\.workers\.dev', out)
url = m.group(0) if m else ''
print('DEPLOY rc=%s WORKER_URL=%s' % (rc, url), flush=True)
if not url:
    print(out[-2000:]); sys.exit(1)

# 2. build IP list
ips = []
t0 = time.time()
if ips_file_in:
    p = ips_file_in if os.path.isabs(ips_file_in) else os.path.join(here, ips_file_in)
    ips = [x.strip() for x in open(p) if x.strip()]
else:
    p = chunks_file if os.path.isabs(chunks_file) else os.path.join(here, chunks_file)
    chunks = [x.strip() for x in open(p) if x.strip()]
    sel = [c for i, c in enumerate(chunks) if i % shards == shard]
    for c in sel:
        net = ipaddress.ip_network(c, strict=False)
        if net.num_addresses <= 2:
            continue
        for ip in net.hosts():
            ips.append(str(ip))
if bucket:
    b = int(bucket)
    ips = [ip for i, ip in enumerate(ips) if i % buckets == b]
if max_ips > 0:
    ips = ips[:max_ips]
out_ips = '/tmp/ips_s%s.txt' % shard
open(out_ips, 'w').write('\n'.join(ips) + '\n')
print('IPS_SELECTED %d (expand %.1fs) shard=%d/%d bucket=%s/%d' % (len(ips), time.time() - t0, shard, shards, bucket, buckets), flush=True)

# 3. run scanner
workdir = os.path.join(here, 'work')
outfile = os.path.join(here, 'out_%s.jsonl' % shard)
env = {'TARGET': url, 'IPS_FILE': out_ips, 'NODE_PATH': os.path.join(workdir, 'node_modules'),
       'CAP': cap, 'BOTH': both, 'CONC': conc, 'TO': to, 'PAR': par, 'PORT': port, 'OUT': outfile}
rc, out = run('node %s/scan36.js' % here, 3300, cwd=workdir, env=env)
print('SCAN rc=%s' % rc, flush=True)
print(out[-6000:], flush=True)
stat = {'shard': shard, 'worker': url, 'ips': len(ips), 'cap': cap, 'both': both, 'conc': conc, 'to': to, 'port': port, 'rc': rc}
open(os.path.join(here, 'stat_%s.json' % shard), 'w').write(json.dumps(stat))
