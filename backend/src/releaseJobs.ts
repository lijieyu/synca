import SQLite from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { logEvent } from './observability.js';

// These files live beside (not inside) the application DB. Holding the election
// transaction must never lock API writes. The OS releases it on process death.
export class ReleaseJobs {
    private lock: SQLite.Database;
    private queue: SQLite.Database;
    private busy = false;
    private running = new Map<string, Promise<void>>();
    private lastSlot = new Map<string, number>();
    private stopping = false;

    // Share the next wake time across slots. Old uploads can commit after the
    // new process owns the scheduler. The actual work remains in the outbox.
    wake(name: string, at = 0) {
        if (!this.queue.open) return;
        try {
            this.queue.prepare(`INSERT INTO job_wakes VALUES (?,?)
                ON CONFLICT(name) DO UPDATE SET due=excluded.due WHERE excluded.due<job_wakes.due`).run(name, at);
        } catch {
            // A lost hint is recoverable through the normal scheduled slot.
            logEvent('warn', 'jobs.wake_failed', {name});
        }
    }
    constructor(dir: string, private active: () => boolean) {
        this.lock = new SQLite(path.join(dir, 'jobs-owner.sqlite'), { timeout: 0 });
        this.queue = new SQLite(path.join(dir, 'jobs.sqlite'));
        this.queue.exec(`
            CREATE TABLE IF NOT EXISTS job_wakes(name TEXT PRIMARY KEY, due INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS runs(name TEXT PRIMARY KEY, slot INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS hints(account TEXT PRIMARY KEY, due INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        `);
    }
    get owner() { return this.lock.inTransaction; }

    // A silent push asks a device to re-read current state. Merge pending changes
    // per account and claim before sending. Never replay an ambiguous APNs send.
    enqueue(account: string, id: string = randomUUID(), now = Date.now()) {
        this.queue.transaction(() => {
            if (this.queue.prepare('INSERT OR IGNORE INTO receipts VALUES (?,?)').run(createHash('sha256').update(JSON.stringify([account, id])).digest('hex'), now + 86400000).changes)
                this.queue.prepare('INSERT OR IGNORE INTO hints VALUES (?,?)').run(account, now + 150);
        }).immediate();
    }

    private elect() {
        if (this.stopping || !this.active()) {
            if (this.owner && !this.busy && !this.running.size) this.lock.exec('ROLLBACK');
            return false;
        }
        if (!this.owner) {
            try { this.lock.exec('BEGIN IMMEDIATE'); }
            catch (err) {
                if ((err as {code?:string}).code === 'SQLITE_BUSY') return false;
                throw err;
            }
            logEvent('info', 'jobs.acquired', { release: process.env.SYNCA_RELEASE });
        }
        return true;
    }

    async tick(tasks: Record<string, [number, () => Promise<void>]>, push: (account: string) => Promise<void>, now = Date.now()) {
        if (this.busy || !this.elect()) return;
        this.busy = true;
        const work: Promise<void>[] = [];
        try {
            const run = async (name: string, fn: () => Promise<void>) => {
                try { await fn(); } catch { logEvent('error', 'jobs.failed', {name}); }
            };
            // Read job hints alongside the existing push check. Never poll business tables.
            const due = this.queue.prepare(`SELECT name FROM job_wakes WHERE due<=?
                UNION ALL SELECT NULL WHERE EXISTS (SELECT 1 FROM hints WHERE due<=?)`)
                .pluck().all(now, now);
            for (const [name, [interval, task]] of Object.entries(tasks)) {
                const slot = Math.floor(now / interval);
                const requested = due.includes(name);
                if (this.running.has(name) || (!requested && this.lastSlot.get(name) === slot)) continue;
                const result = this.queue.prepare(`INSERT INTO runs VALUES (?,?)
                    ON CONFLICT(name) DO UPDATE SET slot=excluded.slot WHERE excluded.slot>runs.slot`).run(name, slot);
                this.lastSlot.set(name, slot);
                if (requested) this.queue.prepare('DELETE FROM job_wakes WHERE name=? AND due<=?').run(name, now);
                if (result.changes || requested) {
                    if (result.changes) logEvent('info', 'jobs.claimed', {name, slot});
                    // A remote store lookup must not stall the notification queue.
                    const job = run(name, task).finally(() => {
                        this.running.delete(name);
                        if (!this.busy && this.owner) this.elect();
                    });
                    this.running.set(name, job);
                }
            }
            if (!due.includes(null)) return;
            const rows = this.queue.prepare(`DELETE FROM hints WHERE account IN
                (SELECT account FROM hints WHERE due<=? ORDER BY due LIMIT 16) RETURNING account`).all(now) as {account:string}[];
            for (const {account} of rows) work.push(run('push', () => push(account)));
        } finally {
            await Promise.allSettled(work);
            this.busy = false;
            this.elect();
        }
    }

    prune() { this.queue.prepare('DELETE FROM receipts WHERE expires<=?').run(Date.now()); }
    async close() {
        this.stopping = true;
        while (this.busy) await new Promise(resolve => setTimeout(resolve, 50));
        await Promise.allSettled(this.running.values());
        if (this.lock.open) this.lock.close();
        if (this.queue.open) this.queue.close();
    }
}

export const releaseJobs = process.env.SYNCA_RELEASE ? new ReleaseJobs('data', () =>
    path.basename(path.dirname(path.dirname(fs.realpathSync('dist')))) === process.env.SYNCA_RELEASE
) : undefined;

const pending = new Set<Promise<unknown>>();
export function background(task: Promise<unknown>) {
    pending.add(task);
    void task.then(() => pending.delete(task), () => pending.delete(task));
}
export async function finishBackground() {
    while (pending.size) await Promise.allSettled([...pending]);
}
