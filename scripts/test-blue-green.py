"""Linux integration. Use an isolated directory with ops/ and build/ (dist + installed deps).
No production DB, nginx master, PM2 daemon, provider keys or real push traffic.
"""
from pathlib import Path
import collections, os, sys, shutil, tempfile, threading, sqlite3, time, http.client
from urllib.request import Request, urlopen

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here/'ops'))
from activate import Deploy, local, wait, healthy, run, link, get

root = Path(tempfile.mkdtemp(prefix='fixture-',dir=here))
os.chdir(root)
os.environ.clear()
os.environ.update(PATH='/usr/local/bin:/usr/bin:/bin:/usr/sbin',HOME=str(root),PM2_HOME=str(root/'pm2'))
backend = root/'backend'
backend.mkdir()
link(backend/'certs',here/'certs')
build = here/'build'
link(backend/'node_modules',build/'node_modules')
(backend/'.env').write_text('APNS_ENABLED=false\nAPP_RELEASES_PATH=catalog.json\n')
(backend/'catalog.json').write_text('{"schema":1,"ios":{"storeURL":"https://apps.apple.com/app/id6761647007","version":"1.3.0"},"macos":{"storeURL":"https://apps.apple.com/app/id6761647007","version":"1.3.0"},"windows":{}}')
site = root/'site'
site.write_text("""server {
    listen 127.0.0.1:32123;
    server_name synca.haerth.cn;
    client_max_body_size 210m;
    location /messages {
        proxy_pass http://127.0.0.1:3002;
        proxy_request_buffering off;
    }
    location /message-categories {
        proxy_pass http://127.0.0.1:3002;
    }
    # SPA fallback:
    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_buffering off;
    }
}
""".replace(':3002;',':32120;'))
(root/'test.conf').write_text(f"""worker_processes 1;
pid {root}/test.pid;
error_log {root}/error.log;
events {{worker_connections 256;}}
http {{ access_log {root}/access.log; include {site}; }}
""")
nginx = ['nginx','-p',str(root)+'/', '-c',str(root/'test.conf')]
url = local(32123)
samples = collections.Counter()
stop = threading.Event()


def monitor():
    while not stop.is_set():
        try:
            samples[get(url+'/health').get('release','legacy')] += 1
        except Exception as e:
            samples['error:'+str(e)] += 1
        time.sleep(.015)


def prepare(name):
    dest = root/'releases'/name/'backend'
    source = here/'previous' if name=='legacy' and (here/'previous').is_dir() else build
    shutil.copytree(source,dest,ignore=shutil.ignore_patterns('node_modules'))
    # Make provider delivery observable without any device or provider traffic.
    entry = dest/'dist/src/server.js'
    entry.write_text("""import {appendFileSync} from 'node:fs';
import {apnsProvider as fake} from './apns.js';
fake.send=async()=>appendFileSync('delivered', 'hint\\n');
""" + entry.read_text())
    if name=='legacy':
        link(dest/'node_modules', build/'node_modules')
        link(backend/'dist',dest/'dist')
    return dest


class Trial(Deploy):
    def __init__(self,name):
        super().__init__(name,'backend',root)
        self.site=site
        self.preview=root/'no-preview'
        self.url=url
        self.ports=(32121,32122)
        self.legacy=32120
        self.soak=3
        self.prefix='test-api'
        self.injected=False
        self.slow=None
        prepare(name)
        shutil.copytree(here/'ops/migrations', self.release/'ops/migrations')

    def reload(self):
        # Existing routes use the private fixture port on first adoption.
        site.write_text(site.read_text().replace('http://127.0.0.1:32120;', 'http://synca_backend;'))
        run(*nginx,'-t')
        run(*nginx,'-s','reload')

    def check(self):
        super().check()
        if self.revision=='broken' and not self.injected:
            self.injected=True
            self.pm('stop',self.name)

    def promote(self):
        super().promote()
        if self.revision=='late':
            raise RuntimeError('injected post-handoff failure')


def post():
    request=Request(url+'/messages', data=b'{"textContent":"isolated"}',
        headers={'Authorization':'Bearer fixture','Content-Type':'application/json'})
    with urlopen(request,timeout=5) as r:
        assert r.status==201


def slow_write():
    conn=http.client.HTTPConnection('127.0.0.1',32123,timeout=45)
    data=b'{"textContent":"slow upload"}'
    conn.request('POST','/messages',data[:4],{'Authorization':'Bearer fixture',
        'Content-Type':'application/json','Content-Length':str(len(data))})
    time.sleep(.25)
    return conn,data[4:]


def test():
    prepare('legacy')
    run('node','dist/src/migrate.js',cwd=backend)
    run('node','--input-type=module',cwd=backend,input="""
import {createUser,createSession,upsertDevicePushToken} from './dist/src/store.js';
const id='018ec452-5393-4788-8603-b965ee8bdaf4',now=new Date().toISOString();
await createUser({id,appleUserId:'fixture',nickname:'demo',now});
await createSession('fixture',id);
const bound = await upsertDevicePushToken({id,userId:id,sessionToken:'fixture',platform:'ios',token:'a'.repeat(64),apnsEnvironment:'sandbox',now});
if (bound === false) throw new Error('fixture push registration was rejected');
""")
    run('pm2','start',backend/'dist/src/server.js','--name','test-api','--cwd',backend,
        env={**os.environ,'PORT':'32120'})
    run(*nginx)
    wait(lambda: healthy(local(32120),None))
    # Start from the schema before the first online expansion.
    with sqlite3.connect(backend/'data/synca.sqlite') as conn:
        conn.execute('DROP INDEX idx_users_registered')
        conn.execute('DROP TABLE IF EXISTS attachment_retention_runs')
        conn.execute("""INSERT INTO messages(id,user_id,type,created_at,updated_at,attachment_expires_at)
            SELECT 'old-image',id,'image',strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day'),
            strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now','+2 days') FROM users""")
    monitor_thread = threading.Thread(target=monitor,daemon=True)
    monitor_thread.start()
    invalid=Trial('invalid')
    migrations=invalid.release/'ops/migrations'
    (migrations/'0001.sql').write_text('DROP TABLE messages;')
    try:
        invalid.execute()
    except ValueError as e:
        assert 'not backward compatible' in str(e)
    else:
        raise AssertionError('Unsafe schema change not blocked')
    assert healthy(url,None)
    pre=Trial('unready')
    (pre.release/'backend/dist/src/server.js').write_text("import http from 'node:http';http.createServer((req,res)=>{res.writeHead(503);res.end()}).listen(+process.env.PORT,'127.0.0.1')")
    try:
        pre.execute()
    except RuntimeError as err:
        assert 'Timed out waiting' in str(err)
    else:
        raise AssertionError('Unhealthy process accepted')
    assert healthy(url,None)
    Trial('blue').execute()
    post()
    delivered=backend/'delivered'
    wait(lambda: delivered.exists())
    assert delivered.read_text().splitlines()==['hint']
    # Start a body on blue. Finish only after the new process owns the jobs.
    events = urlopen(Request(url+'/sync/events',headers={'Authorization':'Bearer fixture'}),timeout=45)
    assert events.readline().startswith(b'retry:')
    conn,tail=slow_write()
    green=Trial('green')
    folder=green.release/'ops/migrations'
    (folder/'0001.sql').write_text('ALTER TABLE messages ADD COLUMN trial_column TEXT;')
    responses=[]
    def complete():
        wait(lambda: get(url+'/health').get('release')=='green' and get(url+'/health')['jobs'],45)
        time.sleep(1)
        conn.send(tail)
        responses.append(conn.getresponse().status)
        conn.close()
    thread=threading.Thread(target=complete,daemon=True)
    thread.start()
    green.execute()
    thread.join(10)
    assert responses==[201],responses
    assert b'event: change' in events.read()
    events.close()
    with urlopen(Request(url+'/sync/events',headers={'Authorization':'Bearer fixture'}),timeout=5) as fresh:
        assert fresh.readline().startswith(b'retry:')
        assert fresh.readline().startswith(b'event: change')
    wait(lambda: len(delivered.read_text().splitlines())==2)
    for name in ['broken','late']:
        trial=Trial(name)
        try:
            trial.execute()
        except (RuntimeError,OSError) as err:
            print('Failure caught',name,type(err).__name__,flush=True)
        else:
            raise AssertionError('Expected rollback')
        assert samples[name]>0
        wait(lambda: healthy(url,'green') and get(url+'/health')['jobs'])
        assert (root/'current-release').read_text().strip()=='green'
        assert (backend/'dist').resolve()==green.release/'backend/dist'
    def extended():
        with sqlite3.connect(backend/'data/synca.sqlite') as conn:
            return conn.execute("""SELECT round(julianday(attachment_expires_at)-julianday(created_at))
                FROM messages WHERE id='old-image'""").fetchone()==(30,)
    wait(extended, 75)
    stop.set()
    monitor_thread.join()
    statuses=collections.Counter(line.split('" ')[1].split()[0] for line in (root/'access.log').read_text().splitlines())
    jobs=collections.Counter()
    for p in (root/'pm2/logs').glob('*out*.log'):
        for line in p.read_text().splitlines():
            if 'jobs.claimed' in line:
                import json
                entry=json.loads(line[line.index('{'):])
                jobs[(entry['name'],entry['slot'])]+=1
    print('Samples',samples,'statuses',statuses,'slow',responses,'claims',jobs,'pushes',delivered.read_text().count('hint'),flush=True)
    assert jobs and max(jobs.values())==1
    assert delivered.read_text().splitlines()==['hint','hint']
    assert not any(k.startswith('error') for k in samples)
    assert not any(k.startswith('5') for k in statuses)
    with sqlite3.connect(backend/'data/synca.sqlite') as conn:
        assert conn.execute('SELECT count(*) FROM messages WHERE trial_column IS NULL').fetchone()==(3,)
    print('PASS')
try:
    test()
finally:
    stop.set()
    if (root/'test.pid').exists():
        run(*nginx,'-s','quit')
    if (root/'pm2').exists():
        run('pm2','kill')
