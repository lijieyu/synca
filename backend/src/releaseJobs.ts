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
    constructor(dir: string, private active: () => boolean) {
        this.lock = new SQLite(path.join(dir, 'jobs-owner.sqlite'), { timeout: 0 });
        this.queue = new SQLite(path.join(dir, 'jobs.sqlite'));
        this.queue.exec(`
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
            for (const [name, [interval, task]] of Object.entries(tasks)) {
                const slot = Math.floor(now / interval);
                if (this.running.has(name) || this.lastSlot.get(name) === slot) continue;
                const result = this.queue.prepare(`INSERT INTO runs VALUES (?,?)
                    ON CONFLICT(name) DO UPDATE SET slot=excluded.slot WHERE excluded.slot>runs.slot`).run(name, slot);
                this.lastSlot.set(name, slot);
                if (result.changes) {
                    logEvent('info', 'jobs.claimed', {name, slot});
                    // A remote store lookup must not stall the notification queue.
                    const job = run(name, task).finally(() => {
                        this.running.delete(name);
                        if (!this.busy && this.owner) this.elect();
                    });
                    this.running.set(name, job);
                }
            }
            if (!this.queue.prepare('SELECT 1 FROM hints WHERE due<=? LIMIT 1').get(now)) return;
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
