// Run after npm run build with a locally supplied, approved operator ID.
// No inherited mail, login, database or push credentials. No real transport.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import SQLite from 'better-sqlite3';
import { api } from '../../web/src/api/client.ts';
import { approvedOwner, approvedRecipient } from '../dist/src/paimonProtocol.js';

const operator = approvedOwner();
assert.ok(operator, 'Provide the approved SYNCA_PAIMON_OWNER_ID locally');
const recipient = approvedRecipient();
assert.ok(recipient, 'Provide the approved SYNCA_PAIMON_TO locally');
const backend = resolve(import.meta.dirname, '..');
const root = mkdtempSync(join(tmpdir(), 'synca-signal-'));
const slot = join(root, 'local/backend');
const token = randomUUID();
const dbPath = join(root, 'data/fixture.sqlite');
const env = {
    HOME: root, DB_PATH: dbPath, APNS_ENABLED: 'false', APP_RELEASES_PATH: 'catalog.json',
    SYNCA_PAIMON_ENABLED: 'true', SYNCA_PAIMON_TASKS_ENABLED: 'true', SYNCA_PAIMON_OWNER_ID: operator, SYNCA_PAIMON_FROM: 'from@example.com',
    SYNCA_PAIMON_TO: recipient, ALIYUN_DM_ACCOUNT_NAME: 'from@example.com',
    ALIYUN_DM_ACCESS_KEY_ID: 'fixture', ALIYUN_DM_ACCESS_KEY_SECRET: 'fixture-only',
};
const node = (args, input) => spawnSync(process.execPath, args,
    {cwd:root, env, input, encoding:'utf8', timeout:10_000});
async function until(condition, timeout = 5000) {
    const stop = Date.now()+timeout;
    while (!await condition()) {
        if (Date.now() > stop) throw Error('Fixture timed out');
        await delay(50);
    }
}
let processUnderTest, db;
async function stop(signal) {
    if (!processUnderTest || processUnderTest.exitCode !== null || processUnderTest.signalCode) return;
    const ended = once(processUnderTest, 'exit');
    processUnderTest.kill(signal);
    await ended;
}
async function launch() {
    const socket = createServer().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise(resolve => socket.close(resolve));
    const base = 'http://127.0.0.1:' + port;
    processUnderTest = spawn(process.execPath, ['--import','./transport.mjs','dist/src/server.js'], {
        cwd:root, env:{...env, SYNCA_RELEASE:'local', PORT:String(port)}, stdio:['ignore','ignore','inherit'],
    });
    await until(async () => {
        try { return (await (await network(base+'/health')).json()).jobs; }
        catch { return false; }
    });
    globalThis.fetch = (path, options) => {
        const url = new URL(path, base);
        assert.equal(url.origin, base);
        return network(url, {...options, redirect:'error'});
    };
}
const network = globalThis.fetch;
const verify = input => node(['dist/src/verifyPaimon.js'], input);
try {
    mkdirSync(slot, {recursive:true});
    cpSync(join(backend,'dist'), join(slot,'dist'), {recursive:true});
    cpSync(join(backend,'package.json'), join(slot,'package.json'));
    symlinkSync(join(backend,'node_modules'), join(slot,'node_modules'));
    symlinkSync(join(slot,'dist'), join(root,'dist'));
    symlinkSync(join(backend,'certs'), join(root,'certs'));
    writeFileSync(join(root,'transport.mjs'), `
        import {appendFileSync,existsSync} from 'node:fs';
        globalThis.fetch = async (url, options) => {
            if (String(url) !== 'https://dm.aliyuncs.com/') throw Error('offline');
            const form = new URLSearchParams(options.body);
            if (form.get('ToAddress') !== process.env.SYNCA_PAIMON_TO ||
                form.get('Subject') !== '[Paimon-Event-v1]') throw Error('invalid route');
            const fail = !existsSync('wire');
            appendFileSync('wire', form.get('TextBody')+'\\n');
            return fail ? new Response('',{status:503}) : Response.json({RequestId:'fixture'});
        };`);
    assert.equal(node(['dist/src/migrate.js']).status, 0);
    const seeded = node(['--input-type=module'], `
        import {createSession,createUser} from './dist/src/store.js';
        const id = process.env.SYNCA_PAIMON_OWNER_ID;
        await createUser({id,appleUserId:'fixture',nickname:'fixture',now:new Date().toISOString()});
        await createSession('${token}', id);`);
    assert.equal(seeded.status, 0);
    db = new SQLite(dbPath, {readonly:true, fileMustExist:true});
    const rows = () => db.prepare('SELECT state,attempts,due_at FROM paimon_outbox ORDER BY rowid').all();
    const wire = () => readFileSync(join(root,'wire'),'utf8').trim().split('\n');
    Object.defineProperty(globalThis, 'localStorage', {value:{getItem:key=>key==='authToken'?token:null}});
    await launch();
    const created = await api.sendTextMessage('private fixture');
    await until(() => rows()[0]?.attempts === 1 && rows()[0].state === 'pending');
    const due = rows()[0].due_at;
    await stop('SIGKILL');
    assert.equal(verify(wire()[0]).status, 1);
    await launch();
    await until(() => rows()[0].state === 'accepted', 20_000);
    assert.ok(Date.now() >= due && Date.now() < due + 4000);
    assert.equal(wire().length, 2);
    assert.equal(wire()[0], wire()[1]);
    assert.equal(JSON.parse(verify(wire()[1]).stdout).objectId, created.id);
    const forged = {...JSON.parse(wire()[1]), eventId:randomUUID()};
    for (const bad of [JSON.stringify(forged),'{}','x'.repeat(1025)]) {
        const result = verify(bad);
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
    }
    await api.updateMessageText(created.id,'private change',created.updatedAt);
    await assert.rejects(api.updateMessageText(created.id,'private change',created.updatedAt),
        {code:'message_edit_conflict'});
    await api.submitFeedback('private feedback','feedback@example.com',[]);
    await until(() => rows().length === 3 && rows().every(r=>r.state==='accepted'));
    await stop('SIGTERM');
    await launch();
    await delay(750);
    assert.deepEqual(rows().map(r=>r.attempts), [2,1,1]);
    assert.deepEqual(wire().map(line=>JSON.parse(line).eventType),
        ['task.created','task.created','task.updated','feedback.created']);
    assert.equal(new Set(wire().map(line=>JSON.parse(line).eventId)).size, 3);
    for (const line of wire()) {
        for (const value of ['private','@',token,operator,created.id]) assert.ok(!line.includes(value));
        const event = JSON.parse(line);
        const current = event.eventType !== 'task.created';
        assert.equal(verify(line).status, current ? 0 : 1);
        const byId = spawnSync(process.execPath, ['dist/src/verifyPaimon.js','--event-id'], {
            cwd:root,env:{DB_PATH:dbPath},input:event.eventId+'\n',encoding:'utf8',timeout:5000,
        });
        assert.equal(byId.status, current ? 0 : 1);
        if (current) {
            const result = JSON.parse(byId.stdout);
            assert.deepEqual(result.envelope,event);
            assert.equal(result.revision,result.currentRevision);
            assert.equal(result.state,'accepted');
            assert.ok(result.acceptedAt);
            if (event.eventType === 'task.updated') assert.equal(result.sourceId,created.id);
            for (const value of ['private','@',token,operator]) assert.ok(!byId.stdout.includes(value));
        } else assert.equal(byId.stdout,'');
    }
    await stop('SIGTERM');
    delete env.SYNCA_PAIMON_TASKS_ENABLED;
    await launch();
    const paused = await api.sendTextMessage('private paused fixture');
    await api.updateMessageText(paused.id,'paused change',paused.updatedAt);
    await api.submitFeedback('feedback while paused','feedback@example.com',[]);
    await until(() => rows().length === 4 && rows()[3].state === 'accepted');
    assert.equal(wire().length, 5);
    assert.equal(JSON.parse(wire()[4]).eventType, 'feedback.created');
    console.log('PASS default-off after restart, Web create/edit silent and feedback delivered');
    console.log('PASS Web create, failed mail, process kill, delayed retry, edit conflict, feedback, CLI verification and restart');
} finally {
    await stop('SIGKILL');
    db?.close();
    rmSync(root,{recursive:true,force:true});
}
