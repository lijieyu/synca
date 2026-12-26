import { randomUUID } from 'node:crypto';
import { beforeEach,beforeAll,afterEach,expect,it,vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { runMigrations } from '../src/migrate.js';
import { sqlite } from '../src/db.js';
import { createUser,createSession,resetDb,getMessage } from '../src/store.js';
import { saveSettings,setDeadline } from '../src/schedule.js';
import { drainDeadlines } from '../src/deadlineRecognition.js';

let userId:string, token:string, tomorrow:string;
const notify=vi.fn(async (_:string)=>{});
const model=vi.fn<typeof fetch>();
const ok=()=>Response.json({choices:[{message:{content:JSON.stringify({deadline:tomorrow+'T15:00'})}}]});
beforeAll(async()=>{ await runMigrations(); });
beforeEach(async()=>{
    await resetDb();
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-10-10T10:00:00Z'));
    vi.stubEnv('DASHSCOPE_API_KEY','fixture');
    vi.stubGlobal('fetch',model.mockReset().mockImplementation(async()=>ok()));
    notify.mockClear();
    userId=randomUUID();token=randomUUID();
    await createUser({id:userId,appleUserId:null,nickname:'Demo',now:new Date().toISOString()});
    await createSession(token,userId);
    sqlite.prepare('UPDATE users SET lifetime_purchased_at=? WHERE id=?').run(new Date().toISOString(),userId);
    tomorrow=(await saveSettings(userId,{smart:true,zone:'Asia/Shanghai'})).tomorrow;
});
afterEach(()=>{ vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers(); });
const post=async(textContent:string,mutationId=randomUUID(),extra={})=>
    (await request(app).post('/messages').set('Authorization','Bearer '+token).send({textContent,mutationId,recognizeDeadline:true,...extra}).expect(201)).body;
const later=(ms:number)=>vi.setSystemTime(Date.now()+ms);

it('queues requests transactionally, preserves the local path, rate and original date, even across restart and retries',async()=>{
    const id=randomUUID();
    const a=await post('明天下午3点开会',id);
    const b=await post('明天下午3点面试');
    const c=await post('明天下午3点前提交报告');
    await post('明天下午3点开会',id);
    const queued=sqlite.prepare('SELECT * FROM deadline_jobs').all();
    expect(queued).toHaveLength(3);
    expect(JSON.stringify(queued)).not.toContain('明天');
    await Promise.all([drainDeadlines(notify),drainDeadlines(notify)]);
    expect(model).toHaveBeenCalledTimes(1);
    expect((await getMessage(a.id))?.deadline).toBe(tomorrow+'T15:00');
    expect((await getMessage(b.id))?.deadline).toBeFalsy();
    expect((await getMessage(c.id))?.deadline).toBe(tomorrow+'T15:00');
    later(4999);
    await drainDeadlines(notify);
    expect(model).toHaveBeenCalledTimes(1);
    later(1);
    await drainDeadlines(notify);
    expect((await getMessage(b.id))?.deadline).toBe(tomorrow+'T15:00');
    expect(model).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(3);
    await post('明天下午3点开会',id);
    expect(sqlite.prepare('SELECT * FROM deadline_jobs').all()).toHaveLength(0);
});

it.each(['manual','complete','delete','collect','opt-out','downgrade','stale'])('skips a queued entry after %s',async reason=>{
    const record=await post('明天9点预约');
    if(reason==='manual')await setDeadline(userId,record.id,record.updatedAt,tomorrow);
    if(reason==='complete')sqlite.prepare('UPDATE messages SET is_cleared=1 WHERE id=?').run(record.id);
    if(reason==='delete')sqlite.prepare('UPDATE messages SET is_deleted=1 WHERE id=?').run(record.id);
    if(reason==='collect')sqlite.prepare('UPDATE messages SET collected_at=updated_at WHERE id=?').run(record.id);
    if(reason==='opt-out'){await saveSettings(userId,{smart:false});await saveSettings(userId,{smart:true});}
    if(reason==='downgrade')sqlite.prepare('UPDATE users SET lifetime_purchased_at=NULL WHERE id=?').run(userId);
    if(reason==='stale')later(3600000);
    await drainDeadlines(notify);
    expect(model).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(sqlite.prepare('SELECT * FROM deadline_jobs').all()).toHaveLength(0);
});
it('retries transient failures without spending another quota or overwriting a manual change during inference',async()=>{
    const item=await post('明天下午两点参加会议');
    model.mockResolvedValueOnce(new Response(null,{status:503})).mockImplementationOnce(async()=>{
        await setDeadline(userId,item.id,item.updatedAt,tomorrow);
        return ok();
    });
    await drainDeadlines(notify);
    await drainDeadlines(notify);
    expect(model).toHaveBeenCalledOnce();
    later(15000);
    await drainDeadlines(notify);
    expect(model).toHaveBeenCalledTimes(2);
    expect((await getMessage(item.id))?.deadline).toBe(tomorrow);
    expect(notify).not.toHaveBeenCalled();
});
it('does not enqueue when the account or record is ineligible',async()=>{
    await post('明天有会议',randomUUID(),{isCollected:true});
    await post('明天有会议',randomUUID(),{recognizeDeadline:false});
    await saveSettings(userId,{smart:false});
    await post('明天有会议');
    expect(sqlite.prepare('SELECT * FROM deadline_jobs').all()).toHaveLength(0);
});
