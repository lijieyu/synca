import { createHash } from 'node:crypto';
import { enqueueDeadline } from './deadlineRecognition.js';
import { enqueueFeedback, enqueueTask } from './paimonOutbox.js';
import { paimonConfig } from './paimonConfig.js';
import { adminPlanPaymentLabel } from './adminPlanPayment.js';
import { referencedImages, syncCompositionReferences } from './compositionReferences.js';
import { categoryColorPatch } from './categoryPalette.js';
import { nextMessageTimestamp } from './messageRevision.js';
import { db } from './db.js';
import { activeSession, sessionRef, sessionCutoff } from './sessions.js';
import { sql, type Transaction, type Selectable } from 'kysely';
import type { Database } from './db_types.js';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs/promises';
import path from 'path';
import { DEFAULT_TIMEZONE_OFFSET_SECONDS, FREE_DAILY_MESSAGE_LIMIT, getUsageWindow } from './usagePolicy.js';
import { storagePolicy } from './storagePolicy.js';
import { SyncaUser, SyncaMessage, SyncaLifetimeUpgradeOfferKind, SyncaMessageCategory, SyncaMessageCategoryColor } from './types.js';
import { UsersTable, MessagesTable, IapTransactionsTable, LifetimeUpgradeOfferCodesTable, MessageCategoriesTable } from './db_types.js';

// ── Mappers ──

function toUser(row: UsersTable): SyncaUser {
    return {
        id: row.id,
        appleUserId: row.apple_user_id,
        email: row.email ?? undefined,
        nickname: row.nickname,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        isAdmin: row.is_admin === 1,
    };
}

function toMessage(row: Selectable<MessagesTable>, baseUrl?: string): SyncaMessage {
    const expired = Boolean(row.attachment_purged || (row.attachment_expires_at && row.attachment_expires_at <= new Date().toISOString()));
    return {
        deadline: row.is_deleted?null:row.deadline,
        composedImageIds: !row.is_deleted && row.composition_image_ids ? JSON.parse(row.composition_image_ids) : undefined,
        scratchpadAsset: row.scratchpad_asset === 1,
        collectedAt: row.collected_at ?? null,
        attachmentExpiresAt: row.attachment_expires_at,
        attachmentExpired: expired,
        id: row.id,
        userId: row.user_id,
        type: row.type as 'text' | 'image' | 'file',
        textContent: row.text_content ?? undefined,
        imagePath: !row.is_deleted ? row.image_path ?? undefined : undefined,
        imageUrl: !row.is_deleted && !expired && row.image_path && baseUrl ? `${baseUrl}/api/media/${row.image_path}` : undefined,
        filePath: !row.is_deleted ? row.file_path ?? undefined : undefined,
        fileUrl: !row.is_deleted && !expired && row.file_path && baseUrl ? `${baseUrl}/api/media/${row.file_path}` : undefined,
        fileName: row.file_name ?? undefined,
        fileSize: row.file_size ?? undefined,
        fileMimeType: row.file_mime_type ?? undefined,
        categoryId: row.category_id ?? undefined,
        isCleared: row.is_cleared === 1,
        isDeleted: row.is_deleted === 1,
        sourceDevice: row.source_device ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

function toCategory(row: Selectable<MessageCategoriesTable>): SyncaMessageCategory {
    return {
        id: row.id,
        userId: row.user_id,
        name: row.name,
        color: row.color as SyncaMessageCategoryColor,
        colorHex: row.color_hex ?? undefined,
        isDefault: row.is_default === 1,
        sortOrder: row.sort_order ?? 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

// ── User DAO ──

export async function getUserByAppleId(appleUserId: string): Promise<SyncaUser | undefined> {
    const row = await db.selectFrom('users')
        .selectAll()
        .where('apple_user_id', '=', appleUserId)
        .executeTakeFirst();
    return row ? toUser(row) : undefined;
}

export async function getUser(id: string): Promise<SyncaUser | undefined> {
    const row = await db.selectFrom('users')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
    return row ? toUser(row) : undefined;
}

export async function updateUserEmail(userId: string, email: string, now: string): Promise<SyncaUser | undefined> {
    await db.updateTable('users')
        .set({
            email,
            updated_at: now,
        })
        .where('id', '=', userId)
        .execute();

    return getUser(userId);
}

export async function updateUserNickname(userId: string, nickname: string, now: string): Promise<SyncaUser | undefined> {
    await db.updateTable('users')
        .set({
            nickname,
            updated_at: now,
        })
        .where('id', '=', userId)
        .execute();

    return getUser(userId);
}

export async function createUser(user: {
    id: string;
    appleUserId: string | null;
    email?: string | null;
    nickname: string;
    now: string;
    trialStartedAt?: string | null;
    trialEndsAt?: string | null;
}): Promise<SyncaUser> {
    await db.transaction().execute(async trx => {
        await trx.insertInto('users').values({
            id: user.id,
            apple_user_id: user.appleUserId,
            email: user.email ?? null,
            nickname: user.nickname,
            trial_started_at: user.trialStartedAt ?? null,
            trial_ends_at: user.trialEndsAt ?? null,
            purchase_date: null,
            subscription_expires_at: null,
            lifetime_purchased_at: null,
            store_product_id: null,
            is_admin: 0,
            created_at: user.now,
            updated_at: user.now,
        }).execute();
        await ensureDefaultCategory(user.id, user.now, trx);
    });
    return (await getUser(user.id))!;
}

export async function getUserAccessFields(userId: string): Promise<Pick<UsersTable, 'id' | 'trial_started_at' | 'trial_ends_at' | 'purchase_date' | 'subscription_expires_at' | 'lifetime_purchased_at' | 'store_product_id' | 'timezone_offset_seconds'> | undefined> {
    return db.selectFrom('users')
        .select([
            'id',
            'trial_started_at',
            'trial_ends_at',
            'purchase_date',
            'subscription_expires_at',
            'lifetime_purchased_at',
            'store_product_id',
            'timezone_offset_seconds'
        ])
        .where('id', '=', userId)
        .executeTakeFirst();
}

export async function upsertIapTransaction(input: {
    transactionId: string;
    originalTransactionId?: string | null;
    userId: string;
    productId: string;
    environment: string;
    type?: string | null;
    appAccountToken?: string | null;
    purchaseDate?: string | null;
    originalPurchaseDate?: string | null;
    expiresAt?: string | null;
    revocationDate?: string | null;
    isUpgraded: boolean;
    signedTransactionInfo: string;
    now: string;
}): Promise<void> {
    await db.insertInto('iap_transactions')
        .values({
            transaction_id: input.transactionId,
            original_transaction_id: input.originalTransactionId ?? null,
            user_id: input.userId,
            product_id: input.productId,
            environment: input.environment,
            type: input.type ?? null,
            app_account_token: input.appAccountToken ?? null,
            purchase_date: input.purchaseDate ?? null,
            original_purchase_date: input.originalPurchaseDate ?? null,
            expires_at: input.expiresAt ?? null,
            revocation_date: input.revocationDate ?? null,
            is_upgraded: input.isUpgraded ? 1 : 0,
            signed_transaction_info: input.signedTransactionInfo,
            created_at: input.now,
            updated_at: input.now,
        })
        .onConflict((oc) => oc.column('transaction_id').doUpdateSet({
            original_transaction_id: input.originalTransactionId ?? null,
            user_id: input.userId,
            product_id: input.productId,
            environment: input.environment,
            type: input.type ?? null,
            app_account_token: input.appAccountToken ?? null,
            purchase_date: input.purchaseDate ?? null,
            original_purchase_date: input.originalPurchaseDate ?? null,
            expires_at: input.expiresAt ?? null,
            revocation_date: input.revocationDate ?? null,
            is_upgraded: input.isUpgraded ? 1 : 0,
            signed_transaction_info: input.signedTransactionInfo,
            updated_at: input.now,
        }))
        .execute();
}

export async function listUserIapTransactions(userId: string): Promise<IapTransactionsTable[]> {
    return db.selectFrom('iap_transactions')
        .selectAll()
        .where('user_id', '=', userId)
        .orderBy('purchase_date', 'asc')
        .execute();
}

export async function updateUserPurchaseAccess(input: {
    userId: string;
    purchaseDate?: string | null;
    subscriptionExpiresAt?: string | null;
    lifetimePurchasedAt?: string | null;
    storeProductId?: string | null;
    now: string;
}): Promise<void> {
    await db.updateTable('users')
        .set({
            purchase_date: input.purchaseDate ?? null,
            subscription_expires_at: input.subscriptionExpiresAt ?? null,
            lifetime_purchased_at: input.lifetimePurchasedAt ?? null,
            store_product_id: input.storeProductId ?? null,
            updated_at: input.now,
        })
        .where('id', '=', input.userId)
        .execute();
}

export async function countAvailableLifetimeUpgradeCodes(kind: SyncaLifetimeUpgradeOfferKind): Promise<number> {
    const result = await db.selectFrom('lifetime_upgrade_offer_codes')
        .select(({ fn }) => fn.count<string>('id').as('count'))
        .where('offer_kind', '=', kind)
        .where('is_active', '=', 1)
        .where('redeemed_at', 'is', null)
        .where('assigned_user_id', 'is', null)
        .executeTakeFirst();

    return Number(result?.count ?? 0);
}

export async function getAssignedLifetimeUpgradeCode(userId: string, kind: SyncaLifetimeUpgradeOfferKind): Promise<LifetimeUpgradeOfferCodesTable | undefined> {
    return db.selectFrom('lifetime_upgrade_offer_codes')
        .selectAll()
        .where('offer_kind', '=', kind)
        .where('assigned_user_id', '=', userId)
        .where('is_active', '=', 1)
        .where('redeemed_at', 'is', null)
        .orderBy('assigned_at', 'asc')
        .executeTakeFirst();
}

export async function assignLifetimeUpgradeCode(userId: string, kind: SyncaLifetimeUpgradeOfferKind, now: string): Promise<LifetimeUpgradeOfferCodesTable | undefined> {
    return db.transaction().execute(async (trx) => {
        const existing = await trx.selectFrom('lifetime_upgrade_offer_codes')
            .selectAll()
            .where('offer_kind', '=', kind)
            .where('assigned_user_id', '=', userId)
            .where('is_active', '=', 1)
            .where('redeemed_at', 'is', null)
            .orderBy('assigned_at', 'asc')
            .executeTakeFirst();

        if (existing) return existing;

        const candidate = await trx.selectFrom('lifetime_upgrade_offer_codes')
            .select(['id'])
            .where('offer_kind', '=', kind)
            .where('is_active', '=', 1)
            .where('redeemed_at', 'is', null)
            .where('assigned_user_id', 'is', null)
            .orderBy('created_at', 'asc')
            .executeTakeFirst();

        if (!candidate) return undefined;

        await trx.updateTable('lifetime_upgrade_offer_codes')
            .set({
                assigned_user_id: userId,
                assigned_at: now,
                updated_at: now,
            })
            .where('id', '=', candidate.id)
            .where('assigned_user_id', 'is', null)
            .execute();

        return trx.selectFrom('lifetime_upgrade_offer_codes')
            .selectAll()
            .where('id', '=', candidate.id)
            .where('assigned_user_id', '=', userId)
            .executeTakeFirst();
    });
}

export async function markAssignedLifetimeUpgradeCodesRedeemed(userId: string, now: string): Promise<void> {
    await db.updateTable('lifetime_upgrade_offer_codes')
        .set({
            redeemed_at: now,
            updated_at: now,
        })
        .where('assigned_user_id', '=', userId)
        .where('redeemed_at', 'is', null)
        .execute();
}

export async function importLifetimeUpgradeCodes(input: {
    kind: SyncaLifetimeUpgradeOfferKind;
    codes: string[];
    now: string;
}): Promise<{ inserted: number; existing: number }> {
    const uniqueCodes = Array.from(
        new Set(
            input.codes
                .map((code) => code.trim())
                .filter((code) => code.length > 0)
        )
    );

    if (uniqueCodes.length === 0) {
        return { inserted: 0, existing: 0 };
    }

    let inserted = 0;
    let existing = 0;

    for (const code of uniqueCodes) {
        const result = await db.insertInto('lifetime_upgrade_offer_codes')
            .values({
                id: uuidv4(),
                offer_kind: input.kind,
                code,
                assigned_user_id: null,
                assigned_at: null,
                redeemed_at: null,
                is_active: 1,
                created_at: input.now,
                updated_at: input.now,
            })
            .onConflict((oc) => oc.column('code').doNothing())
            .executeTakeFirst();

        const affectedRows = Number(result.numInsertedOrUpdatedRows ?? 0);
        if (affectedRows > 0) {
            inserted += 1;
        } else {
            existing += 1;
        }
    }

    return { inserted, existing };
}

export async function createFeedback(input: {
    id: string;
    userId: string;
    content: string;
    email: string;
    imagePaths: string[];
    now: string;
}): Promise<void> {
    const values = {
        id: input.id,
        user_id: input.userId,
        content: input.content,
        email: input.email,
        image_paths: input.imagePaths.length > 0 ? JSON.stringify(input.imagePaths) : null,
        device_model: (input as any).deviceModel ?? null,
        os_version: (input as any).osVersion ?? null,
        app_version: (input as any).appVersion ?? null,
        created_at: input.now,
        updated_at: input.now,
    };
    if (!paimonConfig()) {
        await db.insertInto('feedbacks').values(values).execute();
        return;
    }
    await db.transaction().execute(async trx => {
        await trx.insertInto('feedbacks').values(values).execute();
        await enqueueFeedback(trx, input.id);
    });
}

export async function deleteAccount(input: {
    userId: string;
    uploadsDir: string;
    filesDir: string;
    feedbackUploadsDir: string;
}): Promise<boolean> {
    if (!(await getUser(input.userId))) return false;
    const cleanup: { id: string; filename: string; kind: 'image' | 'file' | 'feedback' }[] = [];
    await db.transaction().execute(async (trx) => {
        // Fence active uploads and capture paths under the same lock as deletion.
        await sql`UPDATE upload_reservations SET expires_at='1970-01-01T00:00:00.000Z'
            WHERE user_id=${input.userId}`.execute(trx);
        const messageRows = await trx.selectFrom('messages').select(['image_path', 'file_path'])
            .where('user_id', '=', input.userId).execute();
        const feedbackRows = await trx.selectFrom('feedbacks').select('image_paths')
            .where('user_id', '=', input.userId).execute();
        for (const row of messageRows) {
            if (row.image_path) cleanup.push({ id: uuidv4(), filename: row.image_path, kind: 'image' });
            if (row.file_path) cleanup.push({ id: uuidv4(), filename: row.file_path, kind: 'file' });
        }
        for (const row of feedbackRows) {
            if (!row.image_paths) continue;
            try {
                const paths = JSON.parse(row.image_paths);
                if (Array.isArray(paths)) for (const filename of paths) {
                    if (typeof filename === 'string' && filename.length > 0) {
                        cleanup.push({ id: uuidv4(), filename, kind: 'feedback' });
                    }
                }
            } catch { /* Malformed historical metadata has no usable paths. */ }
        }
        // These zero-byte expired records outlive the account only until physical
        // deletion succeeds, allowing the normal sweeper to retry filesystem errors.
        for (const item of cleanup) {
            await sql`INSERT INTO upload_reservations(id,user_id,bytes,expires_at,filename,kind)
                VALUES(${item.id},${input.userId},0,'1970-01-01T00:00:00.000Z',${item.filename},${item.kind})`.execute(trx);
        }
        await trx.deleteFrom('feedbacks').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('iap_transactions').where('user_id', '=', input.userId).execute();
        await sql`DELETE FROM schedule_settings WHERE user_id=${input.userId}`.execute(trx);
        await trx.deleteFrom('device_push_tokens').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('lifetime_upgrade_offer_codes').where('assigned_user_id', '=', input.userId).execute();
        await sql`DELETE FROM daily_activities WHERE user_id = ${input.userId}`.execute(trx);
        await trx.deleteFrom('message_usage_events').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('messages').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('message_categories').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('ai_oauth_requests').where('connection_id', 'in',
            trx.selectFrom('ai_connections').select('id').where('user_id', '=', input.userId)).execute();
        await trx.deleteFrom('ai_operations').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('ai_refresh_tokens').where('connection_id', 'in', trx.selectFrom('ai_connections').select('id').where('user_id', '=', input.userId)).execute();
        await trx.deleteFrom('ai_connections').where('user_id', '=', input.userId).execute();
        await trx.deleteFrom('sessions').where('user_id', '=', input.userId).execute();
        await sql`DELETE FROM email_auth_challenges WHERE user_id=${input.userId}
            OR email IN (SELECT email FROM email_identities WHERE user_id=${input.userId})`.execute(trx);
        await sql`DELETE FROM apple_binding_challenges WHERE user_id=${input.userId}`.execute(trx);
        await sql`DELETE FROM email_identities WHERE user_id=${input.userId}`.execute(trx);
        await trx.deleteFrom('users').where('id', '=', input.userId).execute();
    });
    for (const item of cleanup) {
        const directory = item.kind === 'image' ? input.uploadsDir : item.kind === 'file' ? input.filesDir : input.feedbackUploadsDir;
        try {
            if (path.basename(item.filename) !== item.filename) throw new Error('invalid_media_path');
            try { await fs.unlink(path.resolve(directory, item.filename)); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
            await sql`DELETE FROM upload_reservations WHERE id=${item.id}`.execute(db);
        } catch (error) { console.error('[account/delete] Media cleanup queued for retry', item.id, error); }
    }
    return true;
}

// ── Message Category DAO ──

export async function ensureDefaultCategory(userId: string, now = new Date().toISOString(), executor: typeof db = db): Promise<Selectable<MessageCategoriesTable>> {
    const existing = await executor.selectFrom('message_categories')
        .selectAll()
        .where('user_id', '=', userId)
        .where('is_default', '=', 1)
        .executeTakeFirst();

    if (existing) {
        return existing;
    }

    const id = uuidv4();
    await executor.insertInto('message_categories').values({
        id,
        user_id: userId,
        name: 'Default',
        color: 'slate',
        is_default: 1,
        sort_order: 0,
        created_at: now,
        updated_at: now,
    }).onConflict(oc => oc.columns(['user_id', 'name']).doNothing()).execute();

    return (await executor.selectFrom('message_categories')
        .selectAll()
        .where('user_id', '=', userId)
        .where('is_default', '=', 1)
        .executeTakeFirstOrThrow());
}

export async function listMessageCategories(userId: string): Promise<SyncaMessageCategory[]> {
    await ensureDefaultCategory(userId);

    const rows = await db.selectFrom('message_categories')
        .selectAll()
        .where('user_id', '=', userId)
        .orderBy('is_default', 'desc')
        .orderBy('sort_order', 'asc')
        .orderBy('created_at', 'asc')
        .execute();

    return rows.map(toCategory);
}

export async function createMessageCategory(input: {
    userId: string;
    name: string;
    color: SyncaMessageCategoryColor;
    colorHex?: string | null;
    now: string;
}): Promise<SyncaMessageCategory> {
    const id = uuidv4();
    const maxSortRow = await db.selectFrom('message_categories')
        .select(({ fn }) => fn.max<number>('sort_order').as('max_sort_order'))
        .where('user_id', '=', input.userId)
        .where('is_default', '=', 0)
        .executeTakeFirst();
    const sortOrder = Number(maxSortRow?.max_sort_order ?? 0) + 1000;

    await db.insertInto('message_categories').values({
        id,
        user_id: input.userId,
        name: input.name,
        ...categoryColorPatch(input, { color: input.color }),
        is_default: 0,
        sort_order: sortOrder,
        created_at: input.now,
        updated_at: input.now,
    }).execute();

    const row = await db.selectFrom('message_categories')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirstOrThrow();

    return toCategory(row);
}

export async function updateMessageCategory(input: {
    id: string;
    userId: string;
    name?: string;
    color?: SyncaMessageCategoryColor;
    colorHex?: string | null;
    now: string;
}): Promise<SyncaMessageCategory | undefined> {
    return db.transaction().execute(async trx => {
        const existing = await trx.selectFrom('message_categories')
            .selectAll()
            .where('id', '=', input.id)
            .where('user_id', '=', input.userId)
            .executeTakeFirst();

        if (!existing || (existing.is_default === 1 && (input.name !== undefined || (input.color === undefined && input.colorHex === undefined)))) {
            return undefined;
        }

        const updatedAt = new Date(Math.max(Date.parse(input.now), Date.parse(existing.updated_at) + 1)).toISOString();
        await trx.updateTable('message_categories').set({
            name: input.name ?? existing.name,
            ...categoryColorPatch(input, existing), updated_at: updatedAt,
        }).where('id', '=', input.id).where('user_id', '=', input.userId).execute();
        await trx.updateTable('messages').set({ updated_at: nextMessageTimestamp(updatedAt) })
            .where('user_id', '=', input.userId).where('category_id', '=', input.id).execute();

        const row = await trx.selectFrom('message_categories')
            .selectAll()
            .where('id', '=', input.id)
            .where('user_id', '=', input.userId)
            .executeTakeFirstOrThrow();
        return toCategory(row);
    });
}

export async function reorderMessageCategories(input: {
    userId: string;
    categoryIds: string[];
    now: string;
}): Promise<boolean> {
    const uniqueIds = Array.from(new Set(input.categoryIds));
    if (uniqueIds.length !== input.categoryIds.length) {
        return false;
    }
    if (uniqueIds.length === 0) {
        return true;
    }

    const editableRows = await db.selectFrom('message_categories')
        .select(['id'])
        .where('user_id', '=', input.userId)
        .where('is_default', '=', 0)
        .where('id', 'in', uniqueIds)
        .execute();

    if (editableRows.length !== uniqueIds.length) {
        return false;
    }

    await db.transaction().execute(async (trx) => {
        for (const [index, id] of uniqueIds.entries()) {
            await trx.updateTable('message_categories')
                .set({
                    sort_order: (index + 1) * 1000,
                    updated_at: input.now,
                })
                .where('id', '=', id)
                .where('user_id', '=', input.userId)
                .where('is_default', '=', 0)
                .execute();
        }
    });

    return true;
}

export async function deleteMessageCategory(input: {
    id: string;
    userId: string;
    now: string;
}): Promise<boolean> {
    const existing = await db.selectFrom('message_categories')
        .selectAll()
        .where('id', '=', input.id)
        .where('user_id', '=', input.userId)
        .executeTakeFirst();

    if (!existing || existing.is_default === 1) {
        return false;
    }

    const defaultCategory = await ensureDefaultCategory(input.userId, input.now);

    await db.transaction().execute(async (trx) => {
        await trx.updateTable('messages')
            .set({
                category_id: defaultCategory.id,
                updated_at: nextMessageTimestamp(input.now),
            })
            .where('user_id', '=', input.userId)
            .where('category_id', '=', input.id)
            .execute();

        await trx.deleteFrom('message_categories')
            .where('id', '=', input.id)
            .where('user_id', '=', input.userId)
            .execute();
    });

    return true;
}

async function resolveCategoryId(userId: string, categoryId: string | null | undefined, now: string, executor: typeof db = db): Promise<string> {
    if (!categoryId) {
        return (await ensureDefaultCategory(userId, now, executor)).id;
    }

    const category = await executor.selectFrom('message_categories')
        .select(['id'])
        .where('id', '=', categoryId)
        .where('user_id', '=', userId)
        .executeTakeFirst();

    if (category) {
        return category.id;
    }

    return (await ensureDefaultCategory(userId, now, executor)).id;
}

export async function updateMessageCategoryAssignment(input: {
    id: string;
    userId: string;
    categoryId?: string | null;
    allowCollected?: boolean;
    now: string;
    baseUrl?: string;
}): Promise<SyncaMessage | undefined> {
    const resolvedCategoryId = await resolveCategoryId(input.userId, input.categoryId, input.now);
    const result = await db.updateTable('messages')
        .set({
            category_id: resolvedCategoryId,
            updated_at: nextMessageTimestamp(input.now),
        })
        .where('id', '=', input.id)
        .where('scratchpad_asset', '=', 0).where('user_id', '=', input.userId)
        .where('is_deleted', '=', 0)
        .$if(!input.allowCollected, q => q.where('collected_at', 'is', null))
        .execute();

    if (result[0].numUpdatedRows === 0n) {
        return undefined;
    }

    return getMessage(input.id, input.baseUrl);
}

// ── Message DAO ──

export type MessageCursor = {createdAt: string; id: string; checkpoint: string};

export async function messageCheckpoint(userId: string) {
    const row = await db.selectFrom('messages').select('updated_at')
        .where('user_id', '=', userId).where('scratchpad_asset', '=', 0)
        .orderBy('updated_at', 'desc').limit(1).executeTakeFirst();
    return row?.updated_at ?? '1970-01-01T00:00:00.000Z';
}

export async function listMessages(params: {
    userId: string;
    since?: string;
    scratchpadAssets?: boolean;
    page?: { after?: MessageCursor };
    limit?: number;
    baseUrl?: string;
}): Promise<SyncaMessage[]> {
    // A continuation reuses the default category established on the first page.
    if (!params.page?.after) await ensureDefaultCategory(params.userId);

    let query = db.selectFrom('messages')
        .leftJoin('message_categories', 'message_categories.id', 'messages.category_id')
        .selectAll('messages')
        .select([
            'message_categories.name as category_name',
            'message_categories.color as category_color', 'message_categories.color_hex as category_color_hex',
            'message_categories.is_default as category_is_default',
        ])
        .where('messages.user_id', '=', params.userId).where('messages.scratchpad_asset', '=', params.scratchpadAssets ? 1 : 0);

    if (params.since) {
        query = query.where('messages.updated_at', '>', params.since);
    } else {
        // Initial load: skip deleted records
        query = query.where('messages.is_deleted', '=', 0);
    }

    const after = params.page?.after;
    if (after) {
        // The ID disambiguates imports sharing a timestamp. Re-read changes since the
        // first page's checkpoint after the final page to include moves and deletes.
        query = query.where(sql<boolean>`(messages.created_at, messages.id) > (${after.createdAt}, ${after.id})`)
            .where('messages.updated_at', '<=', after.checkpoint);
    }
    query = query.orderBy('messages.created_at', 'asc');
    if (params.page) query = query.orderBy('messages.id', 'asc');

    if (params.limit) {
        query = query.limit(params.limit);
    }

    const rows = await query.execute();
    return rows.map((row: any) => ({
        ...toMessage(row, params.baseUrl),
        categoryName: row.category_name ?? undefined,
        categoryColor: row.category_color ?? undefined, categoryColorHex: row.category_color_hex ?? undefined,
        categoryIsDefault: row.category_is_default === 1,
    }));
}

export async function getMessage(id: string, baseUrl?: string): Promise<SyncaMessage | undefined> {
    const row = await db.selectFrom('messages')
        .leftJoin('message_categories', 'message_categories.id', 'messages.category_id')
        .selectAll('messages')
        .select([
            'message_categories.name as category_name',
            'message_categories.color as category_color', 'message_categories.color_hex as category_color_hex',
            'message_categories.is_default as category_is_default',
        ])
        .where('messages.id', '=', id)
        .executeTakeFirst();
    return row ? {
        ...toMessage(row as any, baseUrl),
        categoryName: (row as any).category_name ?? undefined,
        categoryColor: (row as any).category_color ?? undefined, categoryColorHex: (row as any).category_color_hex ?? undefined,
        categoryIsDefault: (row as any).category_is_default === 1,
    } : undefined;
}

export class MessageWriteError extends Error {
    constructor(public readonly code: 'unauthorized' | 'daily_limit_reached' | 'file_upload_requires_paid' | 'upload_cancelled' | 'storage_limit_reached' | 'category_changed' | 'mutation_conflict') {
        super(code);
    }
}

type NewMessage = {
    // Only set at authenticated interactive routes. Internal and AI writes default to silent.
    clientInitiated?: boolean;
    recognizeDeadline?: boolean;
    deadline?:string|null;
    id: string;
    userId: string;
    type: 'text' | 'image' | 'file';
    textContent?: string | null;
    imagePath?: string | null;
    filePath?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    fileMimeType?: string | null;
    categoryId?: string | null;
    sourceDevice?: string | null;
    now: string;
    attachmentExpiresAt?: string;
    scratchpadAsset?: boolean;
    exemptFromRecordUsage?: boolean;
    isCollected?: boolean;
    reservationId?: string;
    composedImageIds?: string[];
    compositionImages?: { id: string; filename: string; size: number; mimeType: string }[];
    beforeCommit?: (trx: Transaction<Database>) => Promise<void>;
};

// Use the durable usage receipt, not the (mutable) current body, to recognize
// a lost acknowledgement. Replays don't spend quota, resurrect records or push.
export async function createTextOnce(userId: string, input: {
    textContent: string; mutationId?: string; deadline?: string | null; recognizeDeadline?: boolean;
    categoryId?: string | null; isCollected?: boolean; sourceDevice?: string;
}) {
    const mutationId = input.mutationId?.toLowerCase();
    const textMutation = mutationId ? {
        id: mutationId,
        hash: createHash('sha256').update(JSON.stringify([userId, mutationId, input.textContent, input.categoryId ?? null,
            !!input.isCollected, input.deadline ?? null, !!input.recognizeDeadline])).digest('hex'),
    } : undefined;
    return db.transaction().execute(async trx => {
        if (textMutation) {
            const receipt = await trx.selectFrom('text_send_receipts').select(['message_id', 'mutation_hash'])
                .where('user_id','=',userId).where('mutation_id','=',textMutation.id).executeTakeFirst();
            if (receipt) {
                if (receipt.mutation_hash !== textMutation.hash) throw new MessageWriteError('mutation_conflict');
                return {id:receipt.message_id, created:false};
            }
        }
        const id = uuidv4();
        await createMessage({ id, userId, type:'text', clientInitiated:true, now:new Date().toISOString(),
            textContent:input.textContent, categoryId:input.categoryId, sourceDevice:input.sourceDevice,
            deadline:input.deadline, isCollected:input.isCollected, recognizeDeadline:input.recognizeDeadline }, trx);
        if (textMutation) {
            await trx.insertInto('text_send_receipts').values({
                user_id: userId, message_id: id, mutation_id: textMutation.id, mutation_hash: textMutation.hash,
            }).execute();
        }
        return {id, created:true};
    });
}

export async function createMessage(message: NewMessage, transaction?: Transaction<Database>): Promise<void> {
    const insert = async (trx: Transaction<Database>) => {
        // Admission and insert share a transaction, so concurrent devices cannot
        // both consume the final free message or commit after an account deletion.
        const user = await trx.selectFrom('users').selectAll().where('id', '=', message.userId).executeTakeFirst();
        if (!user) throw new MessageWriteError('unauthorized');
        const currentTime = new Date();
        const isPaid = Boolean(user.lifetime_purchased_at ||
            (user.subscription_expires_at && user.subscription_expires_at > currentTime.toISOString()));
        const uploadBytes = message.compositionImages?.reduce((sum, file) => sum + file.size, 0) ?? message.fileSize ?? 0;
        if (message.reservationId && message.type === 'file' && !isPaid) {
            throw new MessageWriteError('file_upload_requires_paid');
        }
        if (message.reservationId) {
            const usage = await trx.selectFrom('messages').select(eb => eb.fn.sum<number>('file_size').as('bytes'))
                .where('user_id', '=', message.userId).where('is_deleted', '=', 0).where('attachment_purged', '!=', 1)
                .where('type', 'in', ['image', 'file']).executeTakeFirst();
            if (Number(usage?.bytes ?? 0) + uploadBytes > storagePolicy(isPaid).limitBytes) {
                throw new MessageWriteError('storage_limit_reached');
            }
        }
        if (!isPaid) {
            const window = getUsageWindow(currentTime, user.timezone_offset_seconds ?? DEFAULT_TIMEZONE_OFFSET_SECONDS);
            const usage = await trx.selectFrom('message_usage_events').select(eb => eb.fn.countAll<number>().as('count'))
                .where('user_id', '=', message.userId).where('created_at', '>=', window.start)
                .where('created_at', '<', window.end).executeTakeFirstOrThrow();
            if (Number(usage.count) >= FREE_DAILY_MESSAGE_LIMIT) throw new MessageWriteError('daily_limit_reached');
        }
        const resolvedCategoryId = await resolveCategoryId(message.userId, message.categoryId, message.now, trx);
        if (message.compositionImages && message.categoryId && message.categoryId !== resolvedCategoryId) {
            throw new MessageWriteError('category_changed');
        }
        const compositionIds = message.composedImageIds ?? message.compositionImages?.map(image => image.id);
        await trx.insertInto('messages').values({
            deadline:message.isCollected||message.scratchpadAsset?null:message.deadline??null,
            composition_image_ids: compositionIds ? JSON.stringify(compositionIds) : null,
            scratchpad_asset: message.scratchpadAsset ? 1 : 0,
            record_usage_exempt: message.exemptFromRecordUsage ? 1 : 0,
            collected_at: message.isCollected ? message.now : null,
            attachment_expires_at: message.isCollected ? null : message.attachmentExpiresAt ?? null,
            id: message.id,
            user_id: message.userId,
            type: message.type,
            text_content: message.textContent ?? null,
            image_path: message.imagePath ?? null,
            file_path: message.filePath ?? null,
            file_name: message.fileName ?? null,
            file_size: message.fileSize ?? null,
            file_mime_type: message.fileMimeType ?? null,
            category_id: resolvedCategoryId,
            is_cleared: 0,
            is_deleted: 0,
            source_device: message.sourceDevice ?? null,
            created_at: message.now,
            updated_at: nextMessageTimestamp(message.now, message.userId),
        }).execute();

        if (message.compositionImages) {
            const expires = new Date(currentTime.getTime() + storagePolicy(isPaid).retentionDays * 86400000).toISOString();
            await trx.insertInto('messages').values(message.compositionImages.map(asset => ({
                id: asset.id, user_id: message.userId, category_id: resolvedCategoryId, type: 'image', scratchpad_asset: 1, is_cleared: 0, is_deleted: 0,
                composition_parent_id: message.id, composition_expires_at: expires, attachment_expires_at: message.isCollected ? null : expires,
                image_path: asset.filename, file_size: asset.size, file_mime_type: asset.mimeType, created_at: message.now, updated_at: message.now,
            }))).execute();
        }
        if (message.type === 'text') await syncCompositionReferences(trx,message.userId,'record',message.id,message.textContent ?? '');
        if (message.reservationId) {
            const reservation = await sql`DELETE FROM upload_reservations WHERE id = ${message.reservationId}
                AND user_id=${message.userId} AND kind=${message.compositionImages ? 'composition' : message.type} AND bytes >= ${uploadBytes}
                AND expires_at > ${currentTime.toISOString()}`.execute(trx);
            if (reservation.numAffectedRows !== 1n) throw new MessageWriteError('upload_cancelled');
        }
        if (!message.exemptFromRecordUsage) {
            await trx.insertInto('message_usage_events').values({
                message_id: message.id,
                user_id: message.userId,
                created_at: message.now,
                recorded_at: message.now,
            }).execute();
        }
        if (message.recognizeDeadline && message.clientInitiated && isPaid && !message.isCollected && message.type === 'text') {
            await enqueueDeadline(trx, message.userId, message.id);
        }
        await message.beforeCommit?.(trx);
        if (message.clientInitiated) await enqueueTask(trx, message.userId, message.id);
    };
    if (transaction) await insert(transaction);
    else await db.transaction().execute(insert);
}

/** A conditional write fences stale drafts and never converts attachment records to text. */
export async function updateMessageText(input: {
    id: string; userId: string; textContent: string; expectedUpdatedAt: string; baseUrl?: string; allowCollected?: boolean;
}): Promise<{ message: SyncaMessage } | { error: 'message_not_found' | 'message_not_text' | 'message_edit_conflict' }> {
    return db.transaction().execute(async trx => {
        const existing = await trx.selectFrom('messages').selectAll()
            .where('id', '=', input.id).where('user_id', '=', input.userId)
            .where('is_deleted', '=', 0).executeTakeFirst();
        if (!existing || (existing.collected_at && !input.allowCollected)) return { error: 'message_not_found' as const };
        if (existing.type !== 'text' || existing.image_path || existing.file_path) return { error: 'message_not_text' as const };
        if (existing.updated_at !== input.expectedUpdatedAt) return { error: 'message_edit_conflict' as const };
        const now = new Date(Math.max(Date.now(), Date.parse(existing.updated_at) + 1)).toISOString();
        const updated = await trx.updateTable('messages').set({ text_content: input.textContent, updated_at: nextMessageTimestamp(now) })
            .where('id', '=', input.id).where('user_id', '=', input.userId).where('is_deleted', '=', 0)
            .where('type', '=', 'text').where('image_path', 'is', null).where('file_path', 'is', null)
            .where('updated_at', '=', input.expectedUpdatedAt).executeTakeFirst();
        if (updated.numUpdatedRows === 0n) return { error: 'message_edit_conflict' as const };
        await syncCompositionReferences(trx,input.userId,'record',input.id,input.textContent);
        await enqueueTask(trx, input.userId, input.id, existing.text_content ?? '');
        const row = await trx.selectFrom('messages')
            .leftJoin('message_categories', 'message_categories.id', 'messages.category_id')
            .selectAll('messages').select(['message_categories.name as category_name',
                'message_categories.color as category_color', 'message_categories.color_hex as category_color_hex', 'message_categories.is_default as category_is_default'])
            .where('messages.id', '=', input.id).where('messages.user_id', '=', input.userId).executeTakeFirstOrThrow();
        return { message: { ...toMessage(row, input.baseUrl), categoryName: row.category_name ?? undefined,
            categoryColor: row.category_color ?? undefined, categoryColorHex: row.category_color_hex ?? undefined, categoryIsDefault: row.category_is_default === 1 } };
    });
}

export async function setMessageCompletion(id: string, userId: string, completed: boolean, baseUrl?: string) {
    return db.transaction().execute(async trx => {
        const existing = await trx.selectFrom('messages').selectAll().where('id', '=', id)
            .where('scratchpad_asset', '=', 0).where('user_id', '=', userId).where('is_deleted', '=', 0).executeTakeFirst();
        if (!existing || existing.collected_at) return undefined;
        if (Boolean(existing.is_cleared) !== completed) {
            const now = new Date(Math.max(Date.now(), Date.parse(existing.updated_at) + 1)).toISOString();
            await trx.updateTable('messages').set({ is_cleared: completed ? 1 : 0, updated_at: nextMessageTimestamp(now) })
                .where('id', '=', id).where('scratchpad_asset', '=', 0).where('user_id', '=', userId).execute();
        }
        const row = await trx.selectFrom('messages')
            .leftJoin('message_categories', 'message_categories.id', 'messages.category_id')
            .selectAll('messages').select(['message_categories.name as category_name',
                'message_categories.color as category_color', 'message_categories.color_hex as category_color_hex', 'message_categories.is_default as category_is_default'])
            .where('messages.id', '=', id).where('messages.user_id', '=', userId).executeTakeFirstOrThrow();
        return { ...toMessage(row, baseUrl), categoryName: row.category_name ?? undefined,
            categoryColor: row.category_color ?? undefined, categoryColorHex: row.category_color_hex ?? undefined, categoryIsDefault: row.category_is_default === 1 };
    });
}

export async function clearMessage(id: string, userId: string): Promise<boolean> {
    const now = new Date().toISOString();
    const result = await db.updateTable('messages')
        .set({ is_cleared: 1, updated_at: nextMessageTimestamp(now) })
        .where('id', '=', id)
        .where('scratchpad_asset', '=', 0).where('user_id', '=', userId)
        .where('collected_at', 'is', null)
        .where('is_cleared', '=', 0)
        .execute();
    return result[0].numUpdatedRows > 0n;
}

// Preserve paths until unlink succeeds; the expiry sweeper retries disk failures.
export async function purgeMessageMedia(message: Pick<MessagesTable, 'id' | 'image_path' | 'file_path' | 'is_deleted'>,
    uploadsDir: string, filesDir: string, now = new Date().toISOString()): Promise<void> {
    const claimed = await db.transaction().execute(async trx => {
        const current = await trx.selectFrom('messages').selectAll().where('id','=',message.id).executeTakeFirst();
        // A recovery copy can arrive between expiry release and physical cleanup. The claim is
        // the final transactional boundary; state 2 retries must never revive partially unlinked media.
        if (current?.scratchpad_asset && current.scratch_unreferenced_since && current.attachment_purged === 0) {
            const refs = await referencedImages(trx,current.user_id,[current.id]);
            if (refs.has(current.id.toLowerCase())) {
                await trx.updateTable('messages').set({is_deleted:0,attachment_expires_at:null,
                    scratch_cleanup_after:null,scratch_unreferenced_since:null,updated_at:nextMessageTimestamp(now)})
                    .where('id','=',current.id).execute();
                return undefined;
            }
        }
        return await trx.updateTable('messages').set({ attachment_purged: 2 })
            .where('id', '=', message.id).where('attachment_purged', 'in', [0, 2])
            .where(eb => eb.or([eb('is_deleted', '=', 1), eb.and([
                eb('collected_at', 'is', null), eb('attachment_expires_at', '<=', now),
            ])])).returningAll().executeTakeFirst();
    });
    if (!claimed) return;
    for (const [directory, filename] of [[uploadsDir, claimed.image_path], [filesDir, claimed.file_path]]) {
        if (!filename) continue;
        if (path.basename(filename) !== filename) throw new Error('invalid_media_path');
        try { await fs.unlink(path.resolve(directory!, filename)); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    await db.updateTable('messages').set({
        attachment_purged: 1, updated_at: nextMessageTimestamp(now),
        ...(claimed.is_deleted ? { image_path: null, file_path: null } : {}),
    }).where('id', '=', message.id).execute();
}

export async function deleteMessage(id: string, userId: string, uploadsDir: string, filesDir: string, allowCollected = false, expectedUpdatedAt?: string): Promise<boolean> {
    const now = new Date().toISOString();
    const message = await db.selectFrom('messages').selectAll()
        .where('id', '=', id).where('scratchpad_asset', '=', 0).where('user_id', '=', userId).executeTakeFirst();
    if (!message) return false;
    if (message.is_deleted) return true;

    const deletion = await db.updateTable('messages').set({
        is_deleted: 1, updated_at: nextMessageTimestamp(now), text_content: null,
        attachment_expires_at: now,
        file_name: null, file_size: null, file_mime_type: null,
    }).where('id', '=', id).where('scratchpad_asset', '=', 0).where('user_id', '=', userId)
        .$if(Boolean(expectedUpdatedAt), q => q.where('updated_at', '=', expectedUpdatedAt!))
        .$if(!allowCollected, q => q.where('collected_at', 'is', null)).executeTakeFirst();
    if (!deletion.numUpdatedRows) return false;
    try { await purgeMessageMedia({ ...message, is_deleted: 1 }, uploadsDir, filesDir, now); }
    catch (error) { console.error('[delete] Media cleanup queued for retry', id, error); }
    return true;
}

export async function clearAllMessages(userId: string, categoryId?: string | null): Promise<number> {
    const now = new Date().toISOString();
    let query = db.updateTable('messages')
        .set({ is_cleared: 1, updated_at: nextMessageTimestamp(now) })
        .where('scratchpad_asset', '=', 0).where('user_id', '=', userId)
        .where('collected_at', 'is', null)
        .where('is_cleared', '=', 0);

    if (categoryId) {
        query = query.where('category_id', '=', categoryId);
    }

    const result = await query.execute();
    return Number(result[0].numUpdatedRows);
}

export async function deleteCompletedMessages(userId: string, uploadsDir: string, filesDir: string, categoryId?: string | null): Promise<number> {
    const now = new Date().toISOString();
    let query = db.selectFrom('messages').selectAll()
        .where('scratchpad_asset', '=', 0).where('user_id', '=', userId).where('collected_at', 'is', null).where('is_cleared', '=', 1).where('is_deleted', '=', 0);
    if (categoryId) query = query.where('category_id', '=', categoryId);
    const messages = await query.execute();
    if (messages.length === 0) return 0;

    // Bound each statement to avoid SQLite's parameter limit with large histories.
    for (let offset = 0; offset < messages.length; offset += 200) {
        await db.updateTable('messages').set({
            is_deleted: 1, updated_at: nextMessageTimestamp(now), text_content: null,
            attachment_expires_at: now,
            attachment_purged: sql<number>`CASE WHEN image_path IS NULL AND file_path IS NULL THEN 1 ELSE attachment_purged END`,
            file_name: null, file_size: null, file_mime_type: null,
        }).where('scratchpad_asset', '=', 0).where('user_id', '=', userId)
            .where('collected_at', 'is', null)
            .where('is_cleared', '=', 1)
            .where('id', 'in', messages.slice(offset, offset + 200).map(message => message.id)).execute();
    }
    for (const message of messages) {
        if (!message.image_path && !message.file_path) continue;
        try { await purgeMessageMedia({ ...message, is_deleted: 1 }, uploadsDir, filesDir, now); }
        catch (error) { console.error('[delete] Media cleanup queued for retry', message.id, error); }
    }
    return messages.length;
}

export async function getUnclearedCount(userId: string): Promise<number> {
    const row = await db.selectFrom('messages')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('scratchpad_asset', '=', 0).where('user_id', '=', userId)
        .where('collected_at', 'is', null)
        .where('is_cleared', '=', 0)
        .where('is_deleted', '=', 0)
        .executeTakeFirst();
    return Number(row?.count ?? 0);
}

export async function countMessagesCreatedBetween(userId: string, startInclusive: string, endExclusive: string): Promise<number> {
    const row = await db.selectFrom('message_usage_events')
        .select((eb) => eb.fn.count<string>('message_id').as('count'))
        .where('user_id', '=', userId)
        .where('created_at', '>=', startInclusive)
        .where('created_at', '<', endExclusive)
        .executeTakeFirst();
    return Number(row?.count ?? 0);
}

// ── Session DAO ──

export async function createSession(token: string, userId: string, deviceId?: string): Promise<void> {
    const now = new Date().toISOString();
    await db.insertInto('sessions').values({
        token, revocation_hash: sessionRef(token),
        user_id: userId,
        device_id: deviceId ?? null,
        created_at: now,
    }).execute();
}

export async function getSession(token: string): Promise<string | undefined> {
    const row = await activeSession(db, token);
    // A draining old server may still have issued a session during deployment.
    if (row && !row.revocation_hash) {
        const result = await db.updateTable('sessions').set({revocation_hash:sessionRef(token)})
            .where('token','=',token).executeTakeFirst();
        if (!result.numUpdatedRows) return undefined;
    }
    return row?.user_id;
}

// ── Device Push Token DAO ──

export type DevicePushTokenRecord = {
    badgeMode?:string;
    id: string;
    userId: string;
    platform: string;
    token: string;
    apnsEnvironment: 'production' | 'sandbox';
    topic?: string;
    isActive: number;
    lastError?: string;
    lastSentAt?: string;
    createdAt: string;
    updatedAt: string;
};

export async function upsertDevicePushToken(input: {
    sessionToken: string;
    badgeMode?:string;
    id: string;
    userId: string;
    platform: string;
    token: string;
    apnsEnvironment: 'production' | 'sandbox';
    topic?: string;
    now: string;
}): Promise<boolean> {
    return db.transaction().execute(async trx => {
        const active = await activeSession(trx,input.sessionToken);
        if (!active || active.user_id !== input.userId || !active.revocation_hash) return false;
        await trx.insertInto('device_push_tokens')
            .values({
                session_ref: active.revocation_hash,
                badge_mode:input.badgeMode??'all',
                id: input.id,
                user_id: input.userId,
                platform: input.platform,
                token: input.token,
                apns_environment: input.apnsEnvironment,
                topic: input.topic ?? null,
                is_active: 1,
                last_error: null,
                last_sent_at: null,
                created_at: input.now,
                updated_at: input.now,
            })
            .onConflict((oc) => oc.column('token').doUpdateSet({
                session_ref: active.revocation_hash,
                badge_mode:input.badgeMode??'all',
                user_id: input.userId,
                platform: input.platform,
                apns_environment: input.apnsEnvironment,
                topic: input.topic ?? null,
                is_active: 1,
                last_error: null,
                updated_at: input.now,
            }))
            .execute();
        return true;
    });
}

export async function listActiveDevicePushTokens(userId: string): Promise<DevicePushTokenRecord[]> {
    const rows = await db.selectFrom('device_push_tokens')
        .selectAll()
        .where('user_id', '=', userId)
        .where('is_active', '=', 1)
        .where(eb => eb.or([
            eb('session_ref','is',null), // previous clients until their next registration
            eb.exists(eb.selectFrom('sessions').select('user_id')
                .whereRef('revocation_hash','=','device_push_tokens.session_ref')
                .where('sessions.user_id','=',userId).where('sessions.created_at','>',sessionCutoff())),
        ]))
        .execute();

    return rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        platform: row.platform,
        token: row.token, badgeMode:row.badge_mode,
        apnsEnvironment: (row.apns_environment as 'production' | 'sandbox') ?? 'production',
        topic: row.topic ?? undefined,
        isActive: row.is_active,
        lastError: row.last_error ?? undefined,
        lastSentAt: row.last_sent_at ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    }));
}

export async function markDevicePushTokenStatus(input: {
    token: string;
    isActive: boolean;
    lastError?: string;
    lastSentAt?: string;
    now: string;
}): Promise<void> {
    await db.updateTable('device_push_tokens')
        .set({
            is_active: input.isActive ? 1 : 0,
            last_error: input.lastError ?? null,
            last_sent_at: input.lastSentAt ?? null,
            updated_at: input.now,
        })
        .where('token', '=', input.token)
        .execute();
}

export async function updateDevicePushTokenEnvironment(input: {
    token: string;
    apnsEnvironment: 'production' | 'sandbox';
    now: string;
}): Promise<void> {
    await db.updateTable('device_push_tokens')
        .set({
            apns_environment: input.apnsEnvironment,
            updated_at: input.now,
        })
        .where('token', '=', input.token)
        .execute();
}

// ── Reset (test only) ──

export async function canUserAccessMedia(userId: string, filename: string, isAdmin: boolean): Promise<boolean> {
    if (isAdmin) return true;

    // Check messages
    const messageHit = await db.selectFrom('messages')
        .select('id')
        .where('user_id', '=', userId)
        .where((eb) =>
            eb.or([
                eb('image_path', '=', filename),
                eb('file_path', '=', filename),
            ])
        )
        .where('is_deleted', '=', 0) // Deleted messages might not have image access
        .executeTakeFirst();
        
    if (messageHit) return true;

    // Check feedbacks (using LIKE is okay since we store ["filename.jpg"])
    const feedbackHit = await db.selectFrom('feedbacks')
        .select('id')
        .where('user_id', '=', userId)
        .where('image_paths', 'like', `%${filename}%`)
        .executeTakeFirst();

    return Boolean(feedbackHit);
}

export async function resetDb() {
    await sql`DELETE FROM email_auth_challenges`.execute(db);
    await sql`DELETE FROM apple_binding_challenges`.execute(db);
    await sql`DELETE FROM email_identities`.execute(db);
    await sql`DELETE FROM auth_rate_limits`.execute(db);
    await db.deleteFrom('ai_oauth_requests').execute();
    await db.deleteFrom('ai_oauth_clients').execute();
    await db.deleteFrom('ai_operations').execute();
    await db.deleteFrom('ai_refresh_tokens').execute();
    await db.deleteFrom('ai_connections').execute();
    await sql`DELETE FROM upload_reservations`.execute(db);
    await db.deleteFrom('feedbacks').execute();
    await db.deleteFrom('iap_transactions').execute();
    await db.deleteFrom('device_push_tokens').execute();
    await db.deleteFrom('lifetime_upgrade_offer_codes').execute();
    await sql`DELETE FROM daily_activities`.execute(db);
    await db.deleteFrom('message_usage_events').execute();
    await db.deleteFrom('scratchpad_conflicts').execute();
    await db.deleteFrom('scratchpads').execute();
    await db.deleteFrom('messages').execute();
    await db.deleteFrom('message_categories').execute();
    await db.deleteFrom('sessions').execute();
    await db.deleteFrom('users').execute();
}

// ── Admin DAO ──

export async function getAdminOverviewStats() {
    const userCount = await db.selectFrom('users').select((eb) => eb.fn.countAll().as('count')).executeTakeFirst();
    const todoCount = await db.selectFrom('messages').select((eb) => eb.fn.countAll().as('count')).where('is_deleted', '=', 0).executeTakeFirst();
    const feedbackCount = await db.selectFrom('feedbacks').select((eb) => eb.fn.countAll().as('count')).executeTakeFirst();
    
    // Revenue calculation
    const transactions = await db.selectFrom('iap_transactions')
        .select(['product_id', 'signed_transaction_info', 'revocation_date'])
        .where('environment', '=', 'Production')
        .execute();
        
    let totalRevenue = 0;
    for (const tx of transactions) {
        if (tx.revocation_date) continue; // Ignore refunded transactions for total revenue

        let price = 0;
        let foundRealPrice = false;

        if (tx.signed_transaction_info) {
            try {
                const parts = tx.signed_transaction_info.split('.');
                if (parts.length === 3) {
                    const payloadRaw = Buffer.from(parts[1], 'base64').toString('utf8');
                    const payload = JSON.parse(payloadRaw);
                    
                    if (typeof payload.price === 'number' && payload.currency) {
                        const amount = payload.price / 1000;
                        const EXCHANGE_RATES: Record<string, number> = {
                            'CNY': 1,
                            'USD': 7.25,
                            'JPY': 0.046,
                            'EUR': 7.8,
                            'HKD': 0.92,
                            'TWD': 0.22,
                            'GBP': 9.2,
                            'KRW': 0.0053
                        };
                        const rate = EXCHANGE_RATES[payload.currency] || 1;
                        price = amount * rate;
                        foundRealPrice = true;
                    }
                }
            } catch (e) {
                // Ignore parse errors
            }
        }

        if (!foundRealPrice) {
            if (tx.product_id.includes('monthly')) price = 6;
            else if (tx.product_id.includes('yearly')) price = 30;
            else if (tx.product_id.includes('lifetime')) price = 98;
        }
        
        totalRevenue += price;
    }

    return {
        totalUsers: Number(userCount?.count ?? 0),
        totalTodos: Number(todoCount?.count ?? 0),
        totalFeedback: Number(feedbackCount?.count ?? 0),
        totalRevenue: Math.round(totalRevenue * 100) / 100,
    };
}

const ADMIN_USER_PAGE_SIZE = 100;

export async function getAdminUserList(requestedPage: number) {
    const pageSize = ADMIN_USER_PAGE_SIZE;
    const count = await db.selectFrom('users').select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow();
    const total = count.total;
    const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
    const users = await db.selectFrom('users')
        .select(['id', 'email', 'apple_user_id', 'created_at', 'lifetime_purchased_at', 'subscription_expires_at', 'store_product_id'])
        .select(sql<number>`EXISTS (SELECT 1 FROM email_identities WHERE email_identities.user_id = users.id)`.as('has_email_login'))
        .orderBy('created_at', 'desc').orderBy('id', 'desc')
        .limit(pageSize).offset((page - 1) * pageSize)
        .execute();
    const ids = users.map(user => user.id);
    if (!ids.length) return { users: [], page, pageSize, total };

    const activity = await db.selectFrom('messages')
        .select(['user_id', sql<number>`count(*) FILTER (WHERE is_deleted = 0)`.as('todoCount'),
            eb => eb.fn.max('created_at').as('lastActive')])
        .where('user_id', 'in', ids)
        .groupBy('user_id').execute();
    const activityByUser = new Map(activity.map(row => [row.user_id, row]));
    const transactions = await db.selectFrom('iap_transactions').selectAll().where('user_id', 'in', ids).execute();
    const transactionsByUser = new Map<string, IapTransactionsTable[]>();
    for (const tx of transactions) {
        const items = transactionsByUser.get(tx.user_id) ?? [];
        items.push(tx);
        transactionsByUser.set(tx.user_id, items);
    }
    const result = users.map(u => {
        const stats = activityByUser.get(u.id);
        let plan = 'Free';
        if (u.lifetime_purchased_at) plan = 'Lifetime';
        else if (u.subscription_expires_at && new Date(u.subscription_expires_at) > new Date()) {
            plan = u.store_product_id?.includes('yearly') ? 'Yearly' : 'Monthly';
        }

        return {
            id: u.id,
            email: u.email,
            loginMethods: [
                ...(u.apple_user_id ? ['apple' as const] : []),
                ...(u.has_email_login ? ['email' as const] : []),
            ],
            plan,
            paymentLabel: plan === 'Free' ? null : adminPlanPaymentLabel(u, transactionsByUser.get(u.id) ?? []),
            todoCount: stats?.todoCount ?? 0,
            lastActive: stats?.lastActive ?? u.created_at,
            registeredAt: u.created_at,
        };
    });
    return { users: result, page, pageSize, total };
}

export async function getAdminMessageStats() {
    const dailyVolume = await db.selectFrom('messages')
        .select([
            sql<string>`date(created_at)`.as('date'),
            (eb) => eb.fn.countAll().as('count')
        ])
        .groupBy('date')
        .orderBy('date', 'desc')
        .limit(30)
        .execute();

    const typeDistribution = await db.selectFrom('messages')
        .select([
            'type',
            (eb) => eb.fn.countAll().as('count')
        ])
        .groupBy('type')
        .execute();

    return { 
        dailyVolume: dailyVolume.map(d => ({ date: d.date, count: Number(d.count) })),
        distribution: typeDistribution.map(t => ({ type: t.type, count: Number(t.count) }))
    };
}

export async function getAdminRevenueStats() {
    const transactions = await db.selectFrom('iap_transactions')
        .select(['product_id', 'purchase_date', 'signed_transaction_info', 'revocation_date'])
        .where('environment', '=', 'Production')
        .execute();

    const dailyMap: Record<string, number> = {};
    for (const tx of transactions) {
        if (!tx.purchase_date) continue;
        const date = tx.purchase_date.split('T')[0];
        
        let price = 0;
        let foundRealPrice = false;

        if (tx.signed_transaction_info) {
            try {
                const parts = tx.signed_transaction_info.split('.');
                if (parts.length === 3) {
                    const payloadRaw = Buffer.from(parts[1], 'base64').toString('utf8');
                    const payload = JSON.parse(payloadRaw);
                    
                    if (typeof payload.price === 'number' && payload.currency) {
                        const amount = payload.price / 1000;
                        // Approximate exchange rates to CNY
                        const EXCHANGE_RATES: Record<string, number> = {
                            'CNY': 1,
                            'USD': 7.25,
                            'JPY': 0.046,
                            'EUR': 7.8,
                            'HKD': 0.92,
                            'TWD': 0.22,
                            'GBP': 9.2,
                            'KRW': 0.0053
                        };
                        const rate = EXCHANGE_RATES[payload.currency] || 1;
                        price = amount * rate;
                        foundRealPrice = true;
                    }
                }
            } catch (e) {
                // Ignore parse errors, fallback below
            }
        }

        if (!foundRealPrice) {
            if (tx.product_id.includes('monthly')) price = 6;
            else if (tx.product_id.includes('yearly')) price = 30;
            else if (tx.product_id.includes('lifetime')) price = 98;
        }
        
        dailyMap[date] = (dailyMap[date] || 0) + price;

        if (tx.revocation_date) {
            const revocationDate = tx.revocation_date.split('T')[0];
            dailyMap[revocationDate] = (dailyMap[revocationDate] || 0) - price;
        }
    }

    const dailyRevenue = Object.entries(dailyMap)
        .map(([date, amount]) => ({ date, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 30);

    return { dailyRevenue };
}

export async function getAdminFeedbackList() {
    const rows = await db.selectFrom('feedbacks')
        .leftJoin('users', 'feedbacks.user_id', 'users.id')
        .select([
            'feedbacks.id',
            'feedbacks.content',
            'feedbacks.email',
            'feedbacks.device_model',
            'feedbacks.os_version',
            'feedbacks.app_version',
            'feedbacks.created_at',
            'users.email as userEmail'
        ])
        .orderBy('feedbacks.created_at', 'desc')
        .execute();

    return rows;
}
