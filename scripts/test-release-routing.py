"""Exercise the deployment scripts' actual Nginx transformations locally, without SSH."""
from pathlib import Path
import sys
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'scripts/release'))
from routes import route
base='''server {
    server_name synca.haerth.cn;
    client_max_body_size 50m;
    location /messages {
        proxy_pass http://127.0.0.1:3002;
    }
    # SPA fallback:
    location / { try_files $uri /index.html; }
}
'''
text=route(base,31021)
assert route(text,31021)==text
assert 'server 127.0.0.1:31021 backup;' in route(text,31022,31021)
assert 'location / { try_files $uri /index.html; }' in text
assert '/downloads/windows/' not in text
for endpoint in ['/scratchpad','/app-updates']:
 block=text.split('location ^~ '+endpoint+' {')[1].split('}')[0]
 assert 'proxy_pass http://synca_backend;' in block and 'proxy_request_buffering off;' in block
print('PASS: API ingress, streaming uploads, SPA fallback, rollback and repeated deployment transformations')

# Preview uses the production API only after an explicit deployment; the existing
# access gate remains mandatory, and no database connection is copied or shared.
import importlib.util
spec=importlib.util.spec_from_file_location('preview_routing', root/'scripts/preview-production-routing.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
preview='''server {
    server_name synca-preview.haerth.cn;
}
server {
    server_name synca-preview.haerth.cn;
    location = /__preview/unlock {
        auth_basic_user_file /opt/synca-preview/access.htpasswd;
    }
}
'''
routed=module.transform(preview)
assert module.transform(routed)==routed
assert 'auth_request /__preview/production-gate;' in routed
assert 'internal;' in routed and 'proxy_pass http://127.0.0.1:3004/health;' in routed
assert 'proxy_pass http://synca_backend;' in routed
assert 'proxy_pass_request_body off;' in routed and 'proxy_set_header Accept "application/json";' in routed
for invalid in [preview.replace('synca-preview.haerth.cn','synca.haerth.cn'),preview.replace('access.htpasswd','missing')]:
 try:
  module.transform(invalid)
 except ValueError:pass
 else:raise AssertionError('Unsafe Preview configuration accepted')
print('PASS: Preview production routing, access gate, idempotency and wrong-site rejection')
