// From backend after npm run build. Local-only transport comparison, no production credentials.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const dir = mkdtempSync(join(tmpdir(), 'synca-snapshot-'));
const previous = process.cwd();
let server, db;
try {
    cpSync(resolve(import.meta.dirname, '../certs/apple'), join(dir, 'certs/apple'), {recursive: true});
    process.chdir(dir);
    Object.assign(process.env, {DB_PATH:join(dir,'fixture.sqlite'), APNS_ENABLED:'false',
        SYNCA_PAIMON_ENABLED:'false', SYNCA_EMAIL_AUTH_ENABLED:'false'});
    const { runMigrations } = await import('../dist/src/migrate.js');
    const data = await import('../dist/src/db.js');
    const { sqlite } = data;
    db = data.db;
    await runMigrations();
    const { createUser, createSession } = await import('../dist/src/store.js');
    const { default: app } = await import('../dist/src/app.js');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const id = randomUUID(), token = randomUUID(), count = 10_000;
    await createUser({id, appleUserId:null, nickname:'Fixture', now:new Date().toISOString()});
    await createSession(token, id);
    const insert = sqlite.prepare("INSERT INTO messages (id,user_id,type,text_content,created_at,updated_at) VALUES(?,?,'text',?,?,?)");
    sqlite.transaction(() => {
        for (let i = 0; i < count; ++i) {
            const stamp = new Date(Date.UTC(2026,0,1) + 1000*i).toISOString();
            insert.run('fixture-'+i, id, '本周项目进度记录。'.repeat(5), stamp, stamp);
        }
    })();
    const headers = {Authorization:'Bearer '+token, 'X-Synca-Features':'collections'};
    const read = async (query) => {
        const response = await fetch(origin+'/messages'+query, {headers, redirect:'error'});
        assert.equal(response.status, 200);
        return response.json();
    };
    const roundTrip = 50;
    async function load(mode) {
        const start = performance.now();
        const sizes = [];
        let query = mode === 'legacy' ? '' : mode === 'batched' ? '?pageSize=500&batch=1' : '?pageSize=500', checkpoint, offset = 0;
        do {
            await delay(roundTrip);
            const page = await read(query);
            if (checkpoint && !query.startsWith('?since=')) assert.equal(page.checkpoint, checkpoint);
            checkpoint ??= page.checkpoint;
            sizes.push(page.messages.length);
            for (const row of page.messages) assert.equal(row.id, 'fixture-'+offset++);
            if (page.nextCursor) {
                query = '?pageSize=500&cursor='+encodeURIComponent(page.nextCursor)+(mode === 'batched' || mode === 'tail' ? '&batch=1' : '');
            } else if (checkpoint && (sizes.length>1 || page.needsDelta) && !query.startsWith('?since=')) {
                query = '?since='+encodeURIComponent(checkpoint);
            } else query = '';
        } while (query);
        assert.equal(offset,count);
        assert.equal(sizes.length, {legacy:1,paged:21,tail:3,batched:1}[mode]);
        console.log(JSON.stringify({mode,count,sizes,roundTrip,elapsedMs:Math.round(performance.now()-start)}));
    }
    await read('?pageSize=500');
    for (const modes of [['legacy','paged','tail','batched'],['batched','tail','legacy','paged'],['paged','batched','legacy','tail']]) {
        for (const mode of modes) await load(mode);
    }

    // Force a client disconnect after the first chunk. No partial snapshot is accepted,
    // and the process and the database must remain usable for the next request.
    const first = await read('?pageSize=500');
    const tail = '?pageSize=500&batch=1&cursor='+encodeURIComponent(first.nextCursor);
    const response = await fetch(origin+'/messages'+tail,{headers});
    const stream = response.body.getReader();
    assert.equal((await stream.read()).done,false);
    await stream.cancel();
    await delay(120);
    assert.equal((await read(tail)).messages.length,count-500);
    console.log('PASS cancelled batch, complete retry and stable order');

    const prepare = sqlite.prepare;
    let failed = false;
    sqlite.prepare = function(query) {
        if (!failed && query.includes('(messages.created_at, messages.id) >')) {
            failed = true;
            throw Object.assign(new Error('fixture-only'), {code:'SQLITE_BUSY'});
        }
        return prepare.call(this,query);
    };
    try {
        await assert.rejects(read('?pageSize=500&batch=1'));
        assert.equal(failed,true);
    } finally { sqlite.prepare = prepare; }
    const retry = await read('?pageSize=500&batch=1');
    assert.equal(retry.messages.length,count);
    assert.equal(retry.nextCursor,undefined);
    console.log('PASS interrupted database read fails closed; complete retry');
} finally {
    if (server) {
        server.closeAllConnections();
        await new Promise(done => server.close(done));
    }
    if (db) await db.destroy();
    process.chdir(previous);
    rmSync(dir,{recursive:true,force:true});
}
