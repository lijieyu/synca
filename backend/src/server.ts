// Load configuration before any dependency captures environment variables.
import 'dotenv/config';
import { storeVersions } from './storeVersions.js';
import { closeSyncStreams } from './syncEvents.js';
import { apnsProvider } from './apns.js';
import { logEvent } from './observability.js';
import { cleanupAIState } from './aiCore.js';
import { cleanupExpiredAttachments } from './storage.js';
import app from './app.js';
import { runMigrations } from './migrate.js';

const port = Number(process.env.PORT ?? 3000);

// Run migrations on startup
await runMigrations();

await cleanupExpiredAttachments();
const storageTimer = setInterval(() => void cleanupExpiredAttachments().catch(console.error), 60_000);
storageTimer.unref();
await cleanupAIState();
const aiTimer = setInterval(() => void cleanupAIState().catch(console.error), 60_000);
aiTimer.unref();

if (!process.env.APP_RELEASES_PATH) {
    await storeVersions.restore();
    const refresh = async () => {
        await storeVersions.refresh();
        setTimeout(refresh, 6 * 60 * 60 * 1000).unref();
    };
    void refresh();
}

const server = app.listen(port, '0.0.0.0', () => {
    console.log(`synca-backend listening on 0.0.0.0:${port}`);
});

process.on('SIGINT', () => {
    logEvent('info', 'server.shutdown', { reason: 'signal' });
    closeSyncStreams();
    apnsProvider.close();
    server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
    logEvent('info', 'server.shutdown', { reason: 'signal' });
    closeSyncStreams();
    apnsProvider.close();
    server.close(() => process.exit(0));
});
