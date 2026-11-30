#!/usr/bin/env python3
"""Writes /tmp/cf-deploy-auth.js: code for the Cloudflare connector's execute tool that uploads bundle/worker.js as otb-auth.
Vars come from wrangler.toml [vars]. Secrets set on the Worker (RESEND_API_KEY) are kept. No secret is read or written here."""
import json, re, tomllib, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
cfg = tomllib.loads((root / 'wrangler.toml').read_text())
code = (root / 'bundle/worker.js').read_text()
binds = [{'type': 'd1', 'name': 'DB', 'id': cfg['d1_databases'][0]['database_id']}]
binds += [{'type': 'plain_text', 'name': k, 'text': str(v)} for k, v in cfg['vars'].items()]
if cfg.get('send_email'): binds += [{'type': 'send_email', 'name': e['name']} for e in cfg['send_email']]
meta = {'main_module': 'worker.js', 'compatibility_date': cfg['compatibility_date'], 'bindings': binds, 'keep_bindings': ['secret_text']}
js = f"""async () => {{
  const code = {json.dumps(code)};
  const metadata = {json.dumps(meta)};
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], {{ type: 'application/json' }}));
  form.append('worker.js', new Blob([code], {{ type: 'application/javascript+module' }}), 'worker.js');
  const r = await cloudflare.request({{ method: 'PUT', path: `/accounts/${{accountId}}/workers/scripts/{cfg['name']}`, body: form }});
  const s = await cloudflare.request({{ method: 'POST', path: `/accounts/${{accountId}}/workers/scripts/{cfg['name']}/subdomain`, body: {{ enabled: true, previews_enabled: false }} }});
  return {{ ok: r.success, etag: r.result && r.result.etag, modified: r.result && r.result.modified_on, subdomain: s.success }};
}}"""
pathlib.Path('/tmp/cf-deploy-auth.js').write_text(js)
print('wrote /tmp/cf-deploy-auth.js', len(js))
