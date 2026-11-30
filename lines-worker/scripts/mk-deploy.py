#!/usr/bin/env python3
"""Writes /tmp/cf-deploy-lines.js: code for the Cloudflare connector's execute tool that uploads
bundle/worker.js as otb-lines and sets the * * * * * poll cron.
Vars come from wrangler.toml [vars]. Secrets already on the Worker are kept
via keep_bindings. No secret is read or written here."""
import json, tomllib, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
cfg = tomllib.loads((root / 'wrangler.toml').read_text())
code = (root / 'bundle/worker.js').read_text()
binds = [{'type': 'd1', 'name': 'DB', 'id': cfg['d1_databases'][0]['database_id']}]
binds += [{'type': 'plain_text', 'name': k, 'text': str(v)} for k, v in cfg['vars'].items()]
limits = cfg.get('limits') or {'cpu_ms': 30000}
cron = (cfg.get('triggers') or {}).get('crons') or ['* * * * *']
meta = {
    'main_module': 'worker.js',
    'compatibility_date': cfg['compatibility_date'],
    'bindings': binds,
    'keep_bindings': ['secret_text'],
    'usage_model': 'standard',
    'limits': limits,
}
name = cfg['name']
sched = [{'cron': c} for c in cron]
js = f"""async () => {{
  const code = {json.dumps(code)};
  const metadata = {json.dumps(meta)};
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], {{ type: 'application/json' }}));
  form.append('worker.js', new Blob([code], {{ type: 'application/javascript+module' }}), 'worker.js');
  const r = await cloudflare.request({{ method: 'PUT', path: `/accounts/${{accountId}}/workers/scripts/{name}`, body: form }});
  const s = await cloudflare.request({{ method: 'POST', path: `/accounts/${{accountId}}/workers/scripts/{name}/subdomain`, body: {{ enabled: true, previews_enabled: false }} }});
  const c = await cloudflare.request({{ method: 'PUT', path: `/accounts/${{accountId}}/workers/scripts/{name}/schedules`, body: {json.dumps(sched)} }});
  return {{
    ok: r.success,
    etag: r.result && r.result.etag,
    modified: r.result && r.result.modified_on,
    limits: metadata.limits,
    subdomain: s.success,
    schedules: c.result,
  }};
}}"""
path = pathlib.Path('/tmp/cf-deploy-lines.js')
path.write_text(js)
print('wrote', path, 'bytes', len(js))
