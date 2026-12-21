"""Run on the API host, serialized across all release targets."""
import fcntl
import json
import os
from pathlib import Path
from contextlib import closing
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from urllib.request import urlopen
from urllib.error import HTTPError

from expand import backup, expand, schema
from routes import route


def run(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)


def link(dest, target):
    tmp = dest.with_name(dest.name + '.next')
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(target)
    tmp.replace(dest)


def write(dest, text):
    tmp = dest.with_name('.' + dest.name + '.next')
    tmp.write_text(text)
    tmp.replace(dest)


def get(url):
    with urlopen(url, timeout=3) as r:
        return json.load(r)


def wait(check, seconds=30):
    end = time.monotonic() + seconds
    while True:
        try:
            if check():
                return
        except (OSError, ValueError):
            pass
        if time.monotonic() >= end:
            raise RuntimeError('Timed out waiting for ' + check.__name__)
        time.sleep(.25)


def local(port):
    return f'http://127.0.0.1:{port}'


def healthy(base, release):
    status = get(base + '/health')
    return status.get('ok') and status.get('service') == 'synca' and status.get('release') == release


def probe(base, release):
    if not healthy(base, release) or get(base + '/app-updates').get('schema') != 1:
        raise RuntimeError('API version/health check failed')
    try:
        get(base + '/message-categories')
    except HTTPError as e:
        if e.code == 401:
            return
        raise
    raise RuntimeError('Authentication check failed')


def legacy_drained(port, check):
    # First adoption only. Old PM2 has a short kill timeout. Allow only idle
    # Synca SSE heartbeats; wait for uploads and all other responses to finish.
    def connections():
        result = run('ss','-Hnti','state','established',f'( sport = :{port} )', capture_output=True)
        lines = result.stdout.splitlines()
        data = {}
        for header, stats in zip(lines[::2], lines[1::2]):
            fields = header.split()
            if fields[:2] != ['0','0']:
                return None
            numbers = dict(re.findall(r'(bytes_sent|bytes_received):(\d+)', stats))
            if len(numbers) != 2:
                return None
            data[fields[3]] = (int(numbers['bytes_sent']), numbers['bytes_received'])
        return data
    first = connections()
    if not first:
        return first == {}
    for _ in range(27):
        check()
        time.sleep(1)
    last = connections()
    return last is not None and all(key in first and first[key][1] == received and
        sent - first[key][0] in (18,36) for key,(sent,received) in last.items())


class Deploy:
    def __init__(self, revision, target, root=Path('/opt/synca')):
        if not re.fullmatch('[a-zA-Z0-9_-]+', revision) or target not in ('all','backend','web'):
            raise ValueError('Invalid release')
        self.root = root
        self.revision = revision
        self.api = target != 'web'
        self.web = target != 'backend'
        self.release = root/'releases'/revision
        self.backend = root/'backend'
        self.prev = self.backend/'dist'
        self.site = Path('/etc/nginx/sites-enabled/synca-haerth-cn').resolve()
        self.preview = Path('/etc/nginx/sites-enabled/synca-preview').resolve()
        self.url = 'https://synca.haerth.cn'
        self.ports = (31021,31022)
        self.soak = 30
        self.legacy = 3002
        self.prefix = 'synca-api'
        self.back = self.release/'backup'

    def reload(self):
        run('nginx','-t')
        run('systemctl','reload','nginx')

    def pm(self, *args):
        run('pm2', *args, stdout=subprocess.DEVNULL)

    def prepare(self):
        build = self.release/'backend'
        previous = self.old_dist.parent
        if all((previous/p).is_file() and (previous/p).read_bytes() == (build/p).read_bytes()
               for p in ['package.json','package-lock.json']) and (previous/'node_modules').is_dir():
            link(build/'node_modules', (previous/'node_modules').resolve())
        else:
            run('npm','ci','--omit=dev',cwd=build)
        preflight = Path(__file__).with_name('preflight.mjs').read_text()
        result = run('node','--input-type=module',input=preflight,capture_output=True,cwd=self.backend)
        database = Path(json.loads(result.stdout)['source'])
        snapshot = self.back/'database.sqlite'
        backup(database, snapshot)
        sandbox = self.back/'preflight.sqlite'
        shutil.copyfile(snapshot, sandbox)
        folder = self.release/'ops'/'migrations'
        try:
            expand(sandbox, folder)
            expected = schema(sandbox)
            # Legacy schema bootstrap may rebuild tables or backfill records.
            # It must have nothing left to change in the expanded schema.
            run('node','--import','dotenv/config',build/'dist/src/migrate.js',cwd=self.backend,
                env={**os.environ,'DB_PATH':str(sandbox)})
            if expected != schema(sandbox):
                raise RuntimeError('Missing compatible online migration')
        finally:
            sandbox.unlink(missing_ok=True)
        expand(database, folder)

    def check(self):
        probe(local(self.port),self.revision)
        if not healthy(self.url,self.revision):
            raise RuntimeError('Unexpected upstream')

    def activate(self):
        self.prepare()
        if self.old_id and not get(local(self.old_port)+'/health').get('jobs'):
            raise RuntimeError('Current API does not own its job lock')
        self.started = True
        run('pm2','start',self.release/'backend/dist/src/server.js','--name',self.name,
            '--cwd',self.backend,'--kill-timeout','1050000','--time',
            env={**os.environ,'SYNCA_RELEASE':self.revision,'PORT':str(self.port)},
            stdout=subprocess.DEVNULL)
        wait(lambda: healthy(local(self.port),self.revision))
        probe(local(self.port),self.revision)
        if get(local(self.port)+'/health')['jobs']:
            raise RuntimeError('Standby unexpectedly owns jobs')
        self.pm('save')
        self.switched = True
        write(self.site, route(self.previous_site,self.port,self.old_port))
        if self.previous_preview:
            write(self.preview,self.previous_preview.replace('proxy_pass http://127.0.0.1:3002;', 'proxy_pass http://synca_backend;'))
        self.reload()
        wait(lambda: healthy(self.url,self.revision))
        probe(self.url,self.revision)
        print('Traffic switched; previous API remains available', flush=True)
        for _ in range(self.soak):
            self.check()
            time.sleep(1)

    def promote(self):
        if self.old_port == self.legacy:
            wait(lambda: legacy_drained(self.legacy,self.check), 1000)
            self.check()
            self.legacy_stopped = True
            self.pm('stop',self.old_name)
            self.pm('save')
            # Legacy processes had no ledger. Don't repeat their current slots.
            with closing(sqlite3.connect(self.backend/'data/jobs.sqlite')) as db, db:
                for name, seconds in [('storage',60),('auth',60),('stores',21600)]:
                    db.execute('INSERT OR IGNORE INTO runs VALUES (?,?)',(name,int(time.time())//seconds))
        link(self.prev,self.release/'backend/dist')
        def handed_off():
            status = get(local(self.port)+'/health')
            if status.get('release') != self.revision:
                raise RuntimeError('Candidate changed during handoff')
            return status['jobs']
        wait(handed_off,90)
        self.check()
        write(self.site,route(self.previous_site,self.port))
        self.reload()
        time.sleep(1)
        self.check()
        probe(self.url,self.revision)

    def rollback(self):
        if self.api:
            link(self.prev,self.old_dist)
            if self.legacy_stopped:
                def released():
                    try:
                        return not get(local(self.port)+'/health')['jobs']
                    except ConnectionRefusedError:
                        return True
                    except OSError as error:
                        if isinstance(getattr(error, 'reason', None), ConnectionRefusedError):
                            return True
                        raise
                wait(released,90)
                self.pm('restart',self.old_name)
                wait(lambda: healthy(local(self.old_port),None))
            if self.switched:
                write(self.site,self.previous_site)
                if self.previous_preview:
                    write(self.preview,self.previous_preview)
                self.reload()
                wait(lambda: healthy(self.url,self.old_id))
                if self.old_id:
                    wait(lambda: get(local(self.old_port)+'/health')['jobs'],90)
                probe(self.url,self.old_id)
        if self.web_changed:
            link(self.root/'web',self.old_web)
        if self.started:
            if any(p['name']==self.name for p in json.loads(run('pm2','jlist',capture_output=True).stdout)):
                self.pm('delete',self.name)
            self.pm('save')
        print('Rolled back; database and new writes preserved',flush=True)

    def execute(self):
        with (self.root/'deploy.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.locked_release()

    def locked_release(self):
        self.back.mkdir(exist_ok=True,mode=0o700)
        if (self.back/'previous-dist').exists():
            raise RuntimeError('Release directory already used')
        self.back.chmod(0o700)
        self.started = self.switched = self.web_changed = self.legacy_stopped = False
        self.old_dist = self.prev.resolve(strict=True)
        self.previous_site = self.site.read_text()
        self.previous_preview = self.preview.read_text() if self.preview.exists() else ''
        (self.back/'nginx.conf').write_text(self.previous_site)
        (self.back/'preview.conf').write_text(self.previous_preview)
        (self.back/'previous-dist').write_text(str(self.old_dist))
        current = re.search(r'upstream synca_backend \{\s+server 127.0.0.1:(\d+);',self.previous_site)
        self.old_port = int(current[1]) if current else self.legacy
        self.old_id = self.old_dist.parent.parent.name if current else None
        self.port = self.ports[1] if self.old_port == self.ports[0] else self.ports[0]
        self.name = f'{self.prefix}-{self.port}'
        self.old_name = f'{self.prefix}-{self.old_port}' if current else self.prefix
        probe(self.url,self.old_id)
        if self.api:
            probe(local(self.old_port),self.old_id)
            processes = json.loads(run('pm2','jlist',capture_output=True).stdout)
            names = {p['name'] for p in processes if p['pm2_env']['status']=='online'}
            if self.old_name not in names or any(p['name']==self.name for p in processes):
                raise RuntimeError('Unexpected process state; refusing to replace a running slot')
        try:
            if self.api:
                self.activate()
            if self.web:
                self.old_web = (self.root/'web').resolve(strict=True)
                for folder in ('assets','ai-static'):
                    if (self.old_web/folder).is_dir():
                        run('rsync','-a','--ignore-existing','--exclude=*.html',str(self.old_web/folder)+'/',str(self.release/'web'/folder)+'/')
                link(self.root/'web',self.release/'web')
                self.web_changed = True
                with urlopen(self.url+'/index.html',timeout=10) as response:
                    if response.read() != (self.release/'web/index.html').read_bytes():
                        raise RuntimeError('Web verification failed')
            if self.api:
                self.promote()
            write(self.root/'current-release',self.revision+'\n')
        except BaseException:
            self.rollback()
            raise
        if self.api:
            # SIGINT closes only the listener and event streams. The API waits
            # for uploads, pending recognition and push calls before exiting.
            self.pm('delete',self.old_name)
            self.pm('save')
        print('Release active',self.revision,flush=True)


if __name__ == '__main__':
    Deploy(*sys.argv[1:3]).execute()
