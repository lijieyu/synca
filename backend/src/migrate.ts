import { db } from './db.js';
import { backfillSessionReferences } from './sessions.js';
import { sql } from 'kysely';
import { migrateLoginIdentities } from './authMigrations.js';

export async function runMigrations() {
    console.log('[migrate] Running database migrations...');

    // Create users table
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            apple_user_id TEXT UNIQUE NOT NULL,
            email TEXT,
            nickname TEXT NOT NULL DEFAULT 'Synca 用户',
            trial_started_at TEXT,
            trial_ends_at TEXT,
            purchase_date TEXT,
            subscription_expires_at TEXT,
            lifetime_purchased_at TEXT,
            store_product_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);

    try {
        await sql`ALTER TABLE users ADD COLUMN trial_started_at TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE users ADD COLUMN trial_ends_at TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE users ADD COLUMN purchase_date TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE users ADD COLUMN subscription_expires_at TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE users ADD COLUMN lifetime_purchased_at TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE users ADD COLUMN store_product_id TEXT`.execute(db);
    } catch (_e) {}

    try {
        await sql`ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0`.execute(db);
    } catch (_e) {}

    try {
        await sql`ALTER TABLE users ADD COLUMN timezone_offset_seconds INTEGER DEFAULT 28800`.execute(db);
        console.log('[migrate] Added timezone_offset_seconds column to users table.');
    } catch (_e) {}

    // Admin privileges are explicit account data. Never infer privileges from
    // an email address: users can now register and bind email identities.

    await sql`
        CREATE TABLE IF NOT EXISTS message_categories (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            color TEXT NOT NULL DEFAULT 'slate',
            is_default INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);
    const categoryColumns = await sql<{ name: string }>`PRAGMA table_info(message_categories)`.execute(db);
    if (!categoryColumns.rows.some(column => column.name === 'color_hex')) {
        await sql`ALTER TABLE message_categories ADD COLUMN color_hex TEXT`.execute(db);
    }
    try {
        await sql`ALTER TABLE message_categories ADD COLUMN sort_order INTEGER DEFAULT 0`.execute(db);
    } catch (_e) {}
    await sql`
        UPDATE message_categories
        SET sort_order = CASE
            WHEN is_default = 1 THEN 0
            ELSE (
                SELECT COUNT(*) * 1000
                FROM message_categories AS earlier
                WHERE earlier.user_id = message_categories.user_id
                  AND earlier.is_default = 0
                  AND (
                      earlier.created_at < message_categories.created_at OR
                      (earlier.created_at = message_categories.created_at AND earlier.id <= message_categories.id)
                  )
            )
        END
        WHERE sort_order IS NULL OR sort_order = 0
    `.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_message_categories_user_id ON message_categories(user_id)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_message_categories_user_order ON message_categories(user_id, is_default, sort_order)`.execute(db);
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_message_categories_user_name ON message_categories(user_id, name)`.execute(db);

    await sql`
        INSERT INTO message_categories (id, user_id, name, color, is_default, sort_order, created_at, updated_at)
        SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
               substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
               users.id,
               'Default',
               'slate',
               1,
               0,
               users.created_at,
               users.updated_at
        FROM users
        WHERE NOT EXISTS (
            SELECT 1 FROM message_categories
            WHERE message_categories.user_id = users.id
              AND message_categories.is_default = 1
        )
    `.execute(db);

    // Create messages table
    await sql`
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            type TEXT NOT NULL CHECK(type IN ('text', 'image', 'file')),
            text_content TEXT,
            image_path TEXT,
            file_path TEXT,
            file_name TEXT,
            file_size INTEGER,
            file_mime_type TEXT,
            category_id TEXT REFERENCES message_categories(id),
            is_cleared INTEGER NOT NULL DEFAULT 0,
            source_device TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);

    let shouldRebuildMessagesTable = false;
    try {
        await sql`ALTER TABLE messages ADD COLUMN file_path TEXT`.execute(db);
        shouldRebuildMessagesTable = true;
    } catch (_e) {}
    try {
        await sql`ALTER TABLE messages ADD COLUMN file_name TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE messages ADD COLUMN file_size INTEGER`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE messages ADD COLUMN file_mime_type TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE messages ADD COLUMN category_id TEXT REFERENCES message_categories(id)`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE messages ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0`.execute(db);
        console.log('[migrate] Added is_deleted column to messages table.');
    } catch (_e) {}

    if (shouldRebuildMessagesTable) {
        await sql`PRAGMA foreign_keys = OFF`.execute(db);
        await sql`
            CREATE TABLE IF NOT EXISTS messages_new (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id),
                type TEXT NOT NULL CHECK(type IN ('text', 'image', 'file')),
                text_content TEXT,
                image_path TEXT,
                file_path TEXT,
                file_name TEXT,
                file_size INTEGER,
                file_mime_type TEXT,
                category_id TEXT REFERENCES message_categories(id),
                is_cleared INTEGER NOT NULL DEFAULT 0,
                is_deleted INTEGER NOT NULL DEFAULT 0,
                source_device TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        `.execute(db);
        await sql`
            INSERT INTO messages_new (
                id, user_id, type, text_content, image_path, file_path, file_name, file_size, file_mime_type,
                category_id, is_cleared, is_deleted, source_device, created_at, updated_at
            )
            SELECT
                id, user_id, type, text_content, image_path, file_path, file_name, file_size, file_mime_type,
                category_id, is_cleared, COALESCE(is_deleted, 0), source_device, created_at, updated_at
            FROM messages
        `.execute(db);
        await sql`DROP TABLE messages`.execute(db);
        await sql`ALTER TABLE messages_new RENAME TO messages`.execute(db);
        await sql`PRAGMA foreign_keys = ON`.execute(db);
    }

    await sql`
        UPDATE messages
        SET category_id = (
            SELECT message_categories.id
            FROM message_categories
            WHERE message_categories.user_id = messages.user_id
              AND message_categories.is_default = 1
            LIMIT 1
        )
        WHERE category_id IS NULL
    `.execute(db);

    await sql`CREATE INDEX IF NOT EXISTS idx_messages_user_id ON messages(user_id)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_messages_user_revision ON messages(user_id, updated_at)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_messages_user_created ON messages(user_id, created_at)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_messages_category_id ON messages(category_id)`.execute(db);
    
    await sql`
        CREATE TABLE IF NOT EXISTS message_usage_events (
            message_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            created_at TEXT NOT NULL,
            recorded_at TEXT NOT NULL
        )
    `.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS text_send_receipts (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mutation_id TEXT NOT NULL, mutation_hash TEXT NOT NULL,
        message_id TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id,mutation_id)
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_message_usage_events_user_created ON message_usage_events(user_id, created_at)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_message_usage_events_created_at ON message_usage_events(created_at)`.execute(db);
    const messageColumns = await sql<{ name: string }>`PRAGMA table_info(messages)`.execute(db);
    for (const [name, definition] of [
        ['deadline','TEXT'], ['scratchpad_asset', 'INTEGER NOT NULL DEFAULT 0'], ['record_usage_exempt', 'INTEGER NOT NULL DEFAULT 0'], ['collected_at', 'TEXT'], ['attachment_expires_at', 'TEXT'], ['attachment_purged', 'INTEGER NOT NULL DEFAULT 0'],
        ['scratch_cleanup_after', 'TEXT'], ['scratch_unreferenced_since', 'TEXT'], ['composition_image_ids', 'TEXT'], ['composition_parent_id', 'TEXT'], ['composition_expires_at', 'TEXT'],
    ]) {
        if (!messageColumns.rows.some(column => column.name === name)) {
            await sql.raw(`ALTER TABLE messages ADD COLUMN ${name} ${definition}`).execute(db);
        }
    }
    await sql`
        INSERT OR IGNORE INTO message_usage_events (message_id, user_id, created_at, recorded_at)
        SELECT id, user_id, created_at, created_at
        FROM messages WHERE composition_parent_id IS NULL AND record_usage_exempt = 0
    `.execute(db);

    // Create sessions table
    await sql`
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            device_id TEXT,
            created_at TEXT NOT NULL
        )
    `.execute(db);

    // Create device_push_tokens table
    await sql`
        CREATE TABLE IF NOT EXISTS device_push_tokens (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            platform TEXT NOT NULL,
            token TEXT UNIQUE NOT NULL,
            apns_environment TEXT NOT NULL DEFAULT 'production',
            topic TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            last_error TEXT,
            last_sent_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS iap_transactions (
            transaction_id TEXT PRIMARY KEY,
            original_transaction_id TEXT,
            user_id TEXT NOT NULL REFERENCES users(id),
            product_id TEXT NOT NULL,
            environment TEXT NOT NULL,
            type TEXT,
            app_account_token TEXT,
            purchase_date TEXT,
            original_purchase_date TEXT,
            expires_at TEXT,
            revocation_date TEXT,
            is_upgraded INTEGER NOT NULL DEFAULT 0,
            signed_transaction_info TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_iap_transactions_user_id ON iap_transactions(user_id)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_iap_transactions_product_id ON iap_transactions(product_id)`.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS feedbacks (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id),
            content TEXT NOT NULL,
            email TEXT NOT NULL,
            image_paths TEXT,
            device_model TEXT,
            os_version TEXT,
            app_version TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);
    
    try {
        await sql`ALTER TABLE feedbacks ADD COLUMN device_model TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE feedbacks ADD COLUMN os_version TEXT`.execute(db);
    } catch (_e) {}
    try {
        await sql`ALTER TABLE feedbacks ADD COLUMN app_version TEXT`.execute(db);
    } catch (_e) {}

    await sql`CREATE INDEX IF NOT EXISTS idx_feedbacks_user_id ON feedbacks(user_id)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_feedbacks_created_at ON feedbacks(created_at)`.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS lifetime_upgrade_offer_codes (
            id TEXT PRIMARY KEY,
            offer_kind TEXT NOT NULL CHECK(offer_kind IN ('monthly_to_lifetime', 'yearly_to_lifetime')),
            code TEXT UNIQUE NOT NULL,
            assigned_user_id TEXT REFERENCES users(id),
            assigned_at TEXT,
            redeemed_at TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    `.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_lifetime_offer_codes_kind ON lifetime_upgrade_offer_codes(offer_kind)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_lifetime_offer_codes_assigned_user ON lifetime_upgrade_offer_codes(assigned_user_id)`.execute(db);

    await sql`CREATE INDEX IF NOT EXISTS idx_attachment_expiry ON messages(attachment_purged, attachment_expires_at)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS upload_reservations (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, bytes INTEGER NOT NULL,
        expires_at TEXT NOT NULL, filename TEXT, kind TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_upload_user ON upload_reservations(user_id)`.execute(db);

    await sql`CREATE TABLE IF NOT EXISTS scratchpads (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, content TEXT NOT NULL,
        revision INTEGER NOT NULL, updated_at TEXT NOT NULL, mutation_id TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS scratchpad_conflicts (
        id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(user_id,id)
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_pending_scratch_cleanup ON messages(scratch_cleanup_after) WHERE scratch_cleanup_after IS NOT NULL`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_composition_parent ON messages(composition_parent_id) WHERE composition_parent_id IS NOT NULL`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS composition_references (
        user_id TEXT NOT NULL, kind TEXT NOT NULL, source_id TEXT NOT NULL,
        asset_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id,kind,source_id,asset_id)
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_composition_asset ON composition_references(asset_id)`.execute(db);
    // Borrowing a composed image in another record or recovery copy pins it
    // until that reference is removed. Parent-only assets follow its retention.
    await sql`CREATE TRIGGER IF NOT EXISTS composition_ref_added AFTER INSERT ON composition_references
        WHEN NEW.kind != 'record' OR NEW.source_id != (SELECT composition_parent_id FROM messages WHERE id=NEW.asset_id)
        BEGIN UPDATE messages SET attachment_expires_at=NULL WHERE id=NEW.asset_id; END`.execute(db);
    await sql`CREATE TRIGGER IF NOT EXISTS composition_ref_removed AFTER DELETE ON composition_references
        BEGIN
          UPDATE messages SET
            is_deleted=CASE WHEN EXISTS(SELECT 1 FROM composition_references WHERE asset_id=OLD.asset_id) THEN 0 ELSE 1 END,
            attachment_expires_at=CASE
              WHEN NOT EXISTS(SELECT 1 FROM composition_references WHERE asset_id=OLD.asset_id) THEN strftime('%Y-%m-%dT%H:%M:%fZ','now')
              WHEN EXISTS(SELECT 1 FROM composition_references WHERE asset_id=OLD.asset_id AND
                    (kind!='record' OR source_id!=messages.composition_parent_id)) THEN NULL
              WHEN EXISTS(SELECT 1 FROM messages parent WHERE parent.id=messages.composition_parent_id AND parent.collected_at IS NOT NULL) THEN NULL
              ELSE composition_expires_at END
            WHERE id=OLD.asset_id AND is_deleted=0;
        END`.execute(db);
    await sql`CREATE TRIGGER IF NOT EXISTS composition_record_deleted AFTER UPDATE OF is_deleted ON messages
        WHEN NEW.is_deleted=1 AND OLD.is_deleted=0 AND NEW.type='text'
        BEGIN DELETE FROM composition_references WHERE kind='record' AND source_id=NEW.id AND user_id=NEW.user_id; END`.execute(db);
    await sql`CREATE TRIGGER IF NOT EXISTS composition_copy_deleted AFTER DELETE ON scratchpad_conflicts
        BEGIN DELETE FROM composition_references WHERE kind='copy' AND source_id=OLD.id AND user_id=OLD.user_id; END`.execute(db);
    await sql`CREATE TRIGGER IF NOT EXISTS composition_record_collected AFTER UPDATE OF collected_at ON messages
        WHEN OLD.collected_at IS NULL AND NEW.collected_at IS NOT NULL AND NEW.type='text'
        BEGIN UPDATE messages SET attachment_expires_at=NULL WHERE composition_parent_id=NEW.id
            AND is_deleted=0 AND attachment_purged=0 AND attachment_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'); END`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS ai_connections (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL,
        token_hash TEXT UNIQUE NOT NULL, scopes TEXT NOT NULL, created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT, client_id TEXT
    )`.execute(db);
    const connectionColumns = await sql<{ name: string }>`PRAGMA table_info(ai_connections)`.execute(db);
    if (!connectionColumns.rows.some(column => column.name === 'access_expires_at')) {
        await sql`ALTER TABLE ai_connections ADD COLUMN access_expires_at TEXT`.execute(db);
    }
    await sql`CREATE TABLE IF NOT EXISTS ai_refresh_tokens (
        token_hash TEXT PRIMARY KEY, connection_id TEXT NOT NULL, expires_at TEXT NOT NULL,
        consumed_at TEXT, created_at TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_ai_refresh_connection ON ai_refresh_tokens(connection_id)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_ai_connections_user ON ai_connections(user_id)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS ai_operations (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, connection_id TEXT NOT NULL,
        kind TEXT NOT NULL, payload TEXT NOT NULL, result TEXT, created_at TEXT NOT NULL,
        expires_at TEXT, status TEXT NOT NULL, request_key TEXT,
        UNIQUE(connection_id, request_key)
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_ai_operations_user ON ai_operations(user_id, created_at)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS ai_oauth_clients (
        id TEXT PRIMARY KEY, metadata TEXT NOT NULL, created_at TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS ai_oauth_requests (
        id TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
        challenge TEXT NOT NULL, state TEXT, scopes TEXT NOT NULL, expires_at TEXT NOT NULL,
        code_hash TEXT UNIQUE, connection_id TEXT, resource TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS daily_activities (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        activity_date TEXT NOT NULL,
        has_read INTEGER NOT NULL DEFAULT 0,
        has_operation INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (activity_date, user_id)
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_daily_activities_user ON daily_activities(user_id, activity_date)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS activity_coverage (
        version INTEGER PRIMARY KEY, started_at TEXT NOT NULL
    )`.execute(db);
    await sql`INSERT OR IGNORE INTO activity_coverage(version, started_at)
        VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS schedule_settings (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, config TEXT NOT NULL)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS deadline_jobs (
        message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        revision TEXT NOT NULL, queued_at INTEGER NOT NULL, due_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, lease TEXT
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_deadline_jobs_due ON deadline_jobs(due_at)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_deadline_jobs_user ON deadline_jobs(user_id)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS deadline_model_slots (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, next_at INTEGER NOT NULL
    )`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_feed_active ON messages(user_id,created_at,id)
        WHERE (scratchpad_asset=0 AND is_deleted=0)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_storage_active ON messages(user_id,file_size)
        WHERE (is_deleted=0 AND attachment_purged!=1 AND type IN ('image','file'))`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_schedule ON messages(user_id,deadline) WHERE is_deleted=0 AND is_cleared=0 AND collected_at IS NULL AND scratchpad_asset=0`.execute(db);
    const sessionColumns = await sql<{ name:string }>`PRAGMA table_info(sessions)`.execute(db);
    if (!sessionColumns.rows.some(row => row.name === 'revocation_hash'))
        await sql`ALTER TABLE sessions ADD COLUMN revocation_hash TEXT`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS sessions_revocation ON sessions(revocation_hash)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS sessions_age ON sessions(created_at)`.execute(db);
    // Release workers perform this online in bounded batches after the traffic switch.
    while (await backfillSessionReferences()) { /* migrate the next batch */ }

    const pushColumns=await sql<{name:string}>`PRAGMA table_info(device_push_tokens)`.execute(db);
    if (!pushColumns.rows.some(row => row.name === 'session_ref'))
        await sql`ALTER TABLE device_push_tokens ADD COLUMN session_ref TEXT`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS push_session ON device_push_tokens(session_ref)`.execute(db);
    if(!pushColumns.rows.some(row=>row.name==='badge_mode'))await sql`ALTER TABLE device_push_tokens ADD COLUMN badge_mode TEXT NOT NULL DEFAULT 'all'`.execute(db);
    await migrateLoginIdentities();
    await sql`CREATE INDEX IF NOT EXISTS idx_users_registered ON users(created_at DESC, id DESC)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS attachment_retention_runs (policy TEXT PRIMARY KEY, cutoff TEXT NOT NULL, last_row INTEGER NOT NULL, upper_row INTEGER NOT NULL, extended INTEGER NOT NULL)`.execute(db);
    await sql`CREATE TABLE IF NOT EXISTS paimon_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('task.created','task.updated','feedback.created')),
    occurred_at TEXT NOT NULL,
    message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
    feedback_id TEXT UNIQUE REFERENCES feedbacks(id) ON DELETE CASCADE,
    revision TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','accepted','failed','cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    due_at INTEGER,
    finished_at INTEGER,
    reason TEXT CHECK (reason IN ('delivery_failed','lease_expired','inactive')),
    UNIQUE(message_id, revision),
    CHECK ((event_type='feedback.created' AND feedback_id IS NOT NULL AND message_id IS NULL AND revision IS NULL)
        OR (event_type!='feedback.created' AND message_id IS NOT NULL AND feedback_id IS NULL AND revision IS NOT NULL))
)`.execute(db);
    await sql`CREATE INDEX IF NOT EXISTS idx_paimon_due ON paimon_outbox(due_at)`.execute(db);
    console.log('[migrate] Migrations complete.');
}

// Run migrations directly when executed as a script
const isDirectRun = process.argv[1]?.endsWith('migrate.js') || process.argv[1]?.endsWith('migrate.ts');
if (isDirectRun) {
    runMigrations().then(() => process.exit(0)).catch((err) => {
        console.error('[migrate] Failed:', err);
        process.exit(1);
    });
}
