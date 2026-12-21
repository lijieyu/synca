import { beforeAll, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { resetDb } from '../src/store.js';
import { extendExistingAttachments } from '../src/extendAttachments.js';

beforeAll(runMigrations);

it('extends live records from upload time across batches exactly once, preserving library and scratch protection', async () => {
    await resetDb();
    await sql`DELETE FROM attachment_retention_runs`.execute(db);
    const day = (n: number) => new Date(Date.UTC(2026, 11, 19 + n, 2, 3, 4, 567)).toISOString();
    for (const id of ['free', 'pro', 'subscription', 'lapsed']) {
        await db.insertInto('users').values({
            id, nickname: id, apple_user_id: id, created_at: day(0), updated_at: day(0),
            lifetime_purchased_at: id === 'pro' ? day(1) : null,
            subscription_expires_at: id === 'subscription' ? day(3) : id === 'lapsed' ? day(1) : null,
        }).execute();
    }
    const add = async (id: string, user: string, expires: string | null, extra = {}) =>
        db.insertInto('messages').values({ id, user_id: user, type: 'image', created_at: day(0), updated_at: day(0),
            is_cleared: 0, is_deleted: 0, attachment_expires_at: expires, ...extra }).execute();
    for (let n = 0; n < 101; n++) await add('free'+n, 'free', day(3));
    await add('file','pro',day(30), {type:'file'});
    await add('sub','subscription',day(30));
    await add('old','lapsed',day(30));
    await add('longer','free',day(40));
    await add('expired','pro',day(2));
    await add('deleted','pro',day(3),{is_deleted:1});
    await add('purged','pro',day(3),{attachment_purged:1});
    await add('library','pro',null,{collected_at:day(1)});
    await add('parent','pro',null,{type:'text'});
    const child = {scratchpad_asset:1,composition_parent_id:'parent',composition_expires_at:day(30)};
    await add('inline','pro',day(30),child);
    await add('shared','pro',null,child);
    await add('note','pro',null,{scratchpad_asset:1});
    await extendExistingAttachments(new Date(day(2)));
    const read = () => db.selectFrom('messages').selectAll().orderBy('id').execute();
    const rows = await read();
    const byId = new Map(rows.map(row => [row.id,row]));
    expect(rows.filter(r => r.user_id === 'free' && r.attachment_expires_at === day(30))).toHaveLength(101);
    for (const id of ['file','sub','inline']) expect(byId.get(id)?.attachment_expires_at).toBe(day(365));
    expect(byId.get('file')!.updated_at > day(0)).toBe(true);
    for (const id of ['shared','inline']) expect(byId.get(id)?.composition_expires_at).toBe(day(365));
    for (const id of ['note','shared','library']) expect(byId.get(id)?.attachment_expires_at).toBeNull();
    for (const id of ['deleted','purged','expired','longer','old']) expect(byId.get(id)?.updated_at).toBe(day(0));
    await db.updateTable('users').set({lifetime_purchased_at:day(3)}).where('id','=','free').execute();
    await extendExistingAttachments(new Date(day(4)));
    expect(await read()).toEqual(rows);
});
