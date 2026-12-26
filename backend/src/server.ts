import 'dotenv/config';
import { realpathSync } from 'node:fs';
import { storeVersions } from './storeVersions.js';
import { closeSyncStreams } from './syncEvents.js';
import { apnsProvider } from './apns.js';
import { logEvent } from './observability.js';
import { backfillSessionReferences, pruneExpiredSessions } from './sessions.js';
import { cleanupAIState } from './aiCore.js';
import { extendExistingAttachments } from './extendAttachments.js';
import { cleanupExpiredAttachments } from './storage.js';
import { drainDeadlines } from './deadlineRecognition.js';
import app, { notifyOtherDevices, sendDeviceHint } from './app.js';
import { runMigrations } from './migrate.js';
import { finishBackground, releaseJobs } from './releaseJobs.js';
import { sqlite } from './db.js';
import { drainPaimon } from './paimonOutbox.js';
import { paimonConfig } from './paimonConfig.js';

const port = Number(process.env.PORT ?? 3000);
const minute = 60_000;
const timers: NodeJS.Timeout[] = [];
function every(ms: number, fn: () => Promise<void>) {
    const invoke = () => void fn().catch(error => logEvent('error', 'scheduler.failed', {type:error?.name}));
    invoke();
    timers.push(setInterval(invoke, ms).unref());
}

// Only the active worker extends live attachments, before the first expiry sweep.
let retentionReady = false;
async function maintainAttachments() {
    if (!retentionReady) {
        await extendExistingAttachments();
        retentionReady = true;
    }
    await cleanupExpiredAttachments();
}

if (!releaseJobs) await runMigrations();
else {
    // Migrations are a separate, serialized deployment step.
    realpathSync('dist');
    sqlite.prepare('SELECT id, deadline FROM messages LIMIT 0').all();
    sqlite.prepare('SELECT revocation_hash FROM sessions LIMIT 0').all();
    sqlite.prepare('SELECT session_ref FROM device_push_tokens LIMIT 0').all();
    sqlite.prepare('SELECT mutation_id, mutation_hash, message_id FROM text_send_receipts LIMIT 0').all();
    sqlite.prepare('SELECT user_id, next_at FROM deadline_model_slots LIMIT 0').all();
}
if (!process.env.APP_RELEASES_PATH) await storeVersions.restore();
if (releaseJobs) {
    const jobs = releaseJobs;
    const tasks: Record<string, [number, () => Promise<void>]> = {
        storage: [minute, maintainAttachments],
        auth: [minute, cleanupAIState],
        deadlines: [minute, () => drainDeadlines(notifyOtherDevices)],
        sessionRefs: [minute, async () => {
            if (await backfillSessionReferences()) jobs.wake('sessionRefs', Date.now() + 500);
        }],
        receipts: [60 * minute, async () => { jobs.prune(); await pruneExpiredSessions(); }],
    };
    sqlite.prepare('SELECT message_id, due_at FROM deadline_jobs LIMIT 0').all();
    jobs.wake('sessionRefs');
    jobs.wake('deadlines');
    if (paimonConfig()) {
        sqlite.prepare('SELECT event_id, due_at FROM paimon_outbox LIMIT 0').all();
        tasks.paimon = [minute, drainPaimon];
        jobs.wake('paimon');
    }
    if (!process.env.APP_RELEASES_PATH) tasks.stores = [360 * minute, () => storeVersions.refresh()];
    every(250, () => jobs.tick(tasks, sendDeviceHint));
    // The old worker can update the cache while the new API is warming up.
    if (!process.env.APP_RELEASES_PATH) every(minute, () => storeVersions.restore());
} else {
    every(minute, maintainAttachments);
    every(minute, cleanupAIState);
    every(1000, () => drainDeadlines(notifyOtherDevices));
    every(60 * minute, pruneExpiredSessions);
    if (!process.env.APP_RELEASES_PATH) every(360 * minute, () => storeVersions.refresh());
}

const server = app.listen(port, releaseJobs ? '127.0.0.1' : '0.0.0.0', () => {
    logEvent('info', 'server.ready', {port, release:process.env.SYNCA_RELEASE});
});
let draining = false;
async function shutdown() {
    if (draining) return;
    draining = true;
    logEvent('info', 'server.draining');
    timers.forEach(clearInterval);
    const closed = new Promise<void>(resolve => server.close(() => resolve()));
    closeSyncStreams(true);
    await closed;
    await finishBackground();
    await releaseJobs?.close();
    apnsProvider.close();
    logEvent('info', 'server.drained');
    process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
