def transform(source):
    import re

    if 'server_name synca.haerth.cn;' not in source:
        raise SystemExit('Unexpected nginx server; refusing to edit')
    source,n=re.subn(r'client_max_body_size\s+[^;]+;', 'client_max_body_size 210m;', source, count=1)
    if n!=1: raise SystemExit('Missing body limit; review config before deploying')
    for name in ['client_body_timeout','proxy_read_timeout','proxy_send_timeout']:
        if re.search(r'\b'+name+r'\s+[^;]+;', source):
            source=re.sub(r'\b'+name+r'\s+[^;]+;',name+' 900s;',source)
        else: source=source.replace('client_max_body_size 210m;', 'client_max_body_size 210m;\n    '+name+' 900s;',1)
    if 'proxy_request_buffering off;' not in source:
        source=source.replace('location /messages {','location /messages {\n        proxy_request_buffering off;',1)
    if 'location /message-categories {' not in source:
        start=source.index('    location /messages {')
        end=source.index('\n    }',start)+6
        block=source[start:end].replace('location /messages {','location /message-categories {').replace('        proxy_request_buffering off;\n','')
        source=source[:end]+'\n\n'+block+source[end:]
    if 'location ~ ^/(en|zh-hans)/' in source:
        source=source.replace('(privacy-policy|user-agreement|support)', '(privacy-policy|terms-of-use|support)')
    else:
        position=source.index('    # SPA fallback:')
        source=source[:position]+'''    location ~ ^/(en|zh-hans)/(privacy-policy|terms-of-use|support)$ {
            proxy_pass http://127.0.0.1:3002;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

    '''+source[position:]
    # MCP and OAuth must reach the API rather than the SPA fallback.
    for route in ['/mcp', '/api/ai/', '/oauth/', '/.well-known/oauth-', '/sync/', '/scratchpad', '/app-updates']:
        marker='location ^~ '+route+' {'
        if marker not in source:
            position=source.index('    # SPA fallback:')
            source=source[:position]+('    '+marker+'\n'
                '        proxy_pass http://127.0.0.1:3002;\n'
                '        proxy_http_version 1.1;\n'
                '        proxy_buffering off;\n'
                '        proxy_request_buffering off;\n'
                '        proxy_set_header Host $host;\n'
                '        proxy_set_header X-Real-IP $remote_addr;\n'
                '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n'
                '        proxy_set_header X-Forwarded-Proto $scheme;\n'
                '    }\n\n')+source[position:]
    if 'location ^~ /files/' not in source:
        position=source.index('    # SPA fallback:')
        source=source[:position]+'''    # Documents are served exclusively by the authenticated API.
        location ^~ /files/ { return 404; }

    '''+source[position:]
    # HTML must revalidate; old hashed chunks remain available across releases.
    if 'location = /index.html {' not in source:
        position=source.index('    # SPA fallback:')
        source=source[:position]+'''    location = /index.html {
            add_header Cache-Control "no-cache" always;
            try_files $uri =404;
        }
        location = /ai/index.html {
            add_header Cache-Control "no-cache" always;
            try_files $uri =404;
        }
        location ^~ /assets/ {
            try_files $uri =404;
        }
        location ^~ /ai-static/ {
            try_files $uri =404;
        }

    '''+source[position:]
    return source

# A single upstream covers production and the authenticated Preview ingress.
def route(source, port, standby=None):
    import re
    source = re.sub(r'^# BEGIN synca upstream\n.*?^# END synca upstream\n', '', source, flags=re.S | re.M)
    source = transform(source).replace('proxy_pass http://127.0.0.1:3002;', 'proxy_pass http://synca_backend;')
    if 'proxy_pass http://synca_backend;' not in source:
        raise ValueError('Synca API routes missing')
    other = f'    server 127.0.0.1:{standby} backup;\n' if standby else ''
    return (f'# BEGIN synca upstream\nupstream synca_backend {{\n    server 127.0.0.1:{port};\n'
            f'{other}}}\n# END synca upstream\n' + source)
