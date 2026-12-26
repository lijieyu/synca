import {scheduleFor,scheduleCount} from './schedule.js';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { sql } from 'kysely';
import { db } from './db.js';
import { buildAccessStatus } from './access.js';
import { listMessageCategories } from './store.js';
import { sessionRef } from './sessions.js';
import { getUserIdFromToken } from './auth.js';

const HEARTBEAT_MS = 25_000;
const MAX_ACCOUNT_STREAMS = 12;
const MAX_STREAMS = 1000;
const streams = new Map<string, Set<Response>>();
const streamRefs = new Map<Response, string>();
export function closeSessionStreams(ref: string) {
    for (const [res, key] of streamRefs) {
        if (key === ref) { cleanup.get(res)?.(); res.end(); }
    }
}
const pending = new Map<string, NodeJS.Timeout>();
const cleanup = new Map<Response, () => void>();
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);

// Small anti-entropy snapshot. Hashes are durable across process restarts and also
// detect maintenance writes and time-dependent entitlement changes without a broker.
export async function syncState(userId: string) {
    const [record, categories, access] = await Promise.all([
        // The revision includes tombstones. Counts use the same live partial indexes
        // as the feed and badge, without walking old tombstones on every heartbeat.
        sql<{ latest: string | null; live: number; count: number }>`SELECT
          (SELECT updated_at FROM messages WHERE user_id=${userId} AND scratchpad_asset=0
             ORDER BY updated_at DESC LIMIT 1) AS latest,
          (SELECT COUNT(*) FROM messages WHERE user_id=${userId} AND scratchpad_asset=0 AND is_deleted=0) AS live,
          (SELECT COUNT(*) FROM messages WHERE user_id=${userId} AND scratchpad_asset=0 AND is_deleted=0
             AND is_cleared=0 AND collected_at IS NULL) AS count`.execute(db),
        listMessageCategories(userId), buildAccessStatus(userId),
    ]);
    const row = record.rows[0];
    const schedule=await scheduleFor(userId);
    return { scheduleBadge: schedule.scheduleBadge ?? false, scheduleCount:await scheduleCount(userId,schedule), messages: hash(row), categories: hash([categories,schedule]), access: hash(access), latestMessage: row.latest, count: Number(row.count) };
}
function send(response: Response, text: string) {
    // A stalled client cannot accumulate unbounded response buffers.
    if (response.destroyed || !response.write(text)) response.destroy();
}
export function notifySync(userId: string) {
    if (!streams.has(userId) || pending.has(userId)) return;
    const timer = setTimeout(() => {
        pending.delete(userId);
        for (const response of streams.get(userId) ?? []) send(response, 'event: change\ndata: {}\n\n');
    }, 100);
    timer.unref(); pending.set(userId, timer);
}
let draining = false;
export function openSyncStream(req: Request, res: Response, userId: string) {
    if (draining) {
        res.type('text/event-stream').end('retry: 1000\n\n');
        return;
    }
    const account = streams.get(userId) ?? new Set<Response>();
    if (account.size >= MAX_ACCOUNT_STREAMS || cleanup.size >= MAX_STREAMS) {
        res.set('Retry-After', '60').status(429).json({ error: 'too_many_sync_connections' }); return;
    }
    res.status(200).set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    streamRefs.set(res, sessionRef((req.header('Authorization') ?? '').slice('Bearer '.length).trim()));
    account.add(res); streams.set(userId, account);
    let checking = false;
    const timer = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
            // Revoked sessions must not keep an authenticated stream indefinitely.
            if (await getUserIdFromToken(req.header('Authorization')) !== userId) { res.end(); return; }
            send(res, ': heartbeat\n\n');
        } catch { res.end(); }
        finally { checking = false; }
    }, HEARTBEAT_MS);
    timer.unref();
    const close = () => {
        clearInterval(timer); streamRefs.delete(res); account.delete(res); cleanup.delete(res);
        if (!account.size) { streams.delete(userId); clearTimeout(pending.get(userId)); pending.delete(userId); }
    };
    cleanup.set(res, close); res.once('close', close);
    // Subscribe BEFORE the initial hint: every reconnect catches missed writes.
    send(res, 'retry: 3000\nevent: change\ndata: {}\n\n');
}
export function closeSyncStreams(shutdown = false) {
    draining = shutdown;
    for (const [res, close] of cleanup) { close(); res.end(); }
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
}
