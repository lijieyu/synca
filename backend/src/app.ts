import { pipeline } from 'node:stream/promises';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { receiveComposition } from './compositionUpload.js';
import { prepareCompositionEdit, editComposition, editImageID } from './compositionEdit.js';
import { appReleases } from './appReleases.js';
import {MAX_SCRATCHPAD_LENGTH, readScratchpad, writeScratchpad, preserveScratchpadCopy, scratchpadImages, deleteScratchpadImage, unusedScratchImages, setScratchCleanup, renewScratchImageUse} from './scratchpad.js';
import { logoutRef, revokeSession } from './sessions.js';
import { closeSessionStreams, notifySync, openSyncStream, syncState } from './syncEvents.js';
import { isEmailAuthConfigured } from './emailAuth.js';
import { trackActivity } from './activity.js';
import { categoryColorSchema, categoryColorHexSchema } from './categoryPalette.js';
import { isRecordTextWithinLimit, recordTextSchema } from './recordText.js';
import { collectMessage, legacyCollectionProjection, supportsCollections } from './collections.js';
import { supportedDocumentMimeTypeByExtension, allowedImageMimeTypes, imageExtensionForMimeType, supportedFileExtension } from './attachmentPolicy.js';
import { createAIRouter, aiRateLimit } from './aiRoutes.js';
import { authenticate as authenticateAI, requireScope as requireAIScope, AIError, assertActive, type Actor, publicOrigin } from './aiCore.js';
import { prepareUpload, trackUpload, releaseUpload } from './storage.js';
import { db, sqlite } from './db.js';
import {scheduleFor,saveSettings,settingsSchema,deadlineSchema,setDeadline,scheduleCount} from './schedule.js';
import { createEmailAuthRouter } from './emailAuthRoutes.js';
import express from 'express';
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid';
import { z } from 'zod';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import multer from 'multer';
import { AppleIdentityError, loginWithApple, getUserIdFromToken } from './auth.js';
import { assertCanCreateMessage, buildAccessStatus, buildLifetimeUpgradeOffer, DailyLimitError, reconcilePurchaseAccess } from './access.js';
import { appleMsToIso, isSupportedProduct, verifySignedTransactionInfo } from './iap.js';
import { renderLegalPage } from './legalPages.js';
import {
    listMessages, messageCheckpoint, type MessageCursor, getMessage, createMessage, clearMessage, setMessageCompletion, deleteMessage, clearAllMessages, deleteCompletedMessages, getUnclearedCount,
    upsertDevicePushToken, listActiveDevicePushTokens, upsertIapTransaction, createFeedback, getUser, assignLifetimeUpgradeCode,
    canUserAccessMedia, listMessageCategories, createMessageCategory, updateMessageCategory, deleteMessageCategory,
    updateMessageCategoryAssignment, reorderMessageCategories, deleteAccount,
    MessageWriteError, createTextOnce, updateMessageText,
} from './store.js';
import { requestContext, operationalErrors, logEvent, errorFields } from './observability.js';
import { releaseJobs } from './releaseJobs.js';
import { apnsProvider } from './apns.js';

const app = express();

app.set('trust proxy', 1);
app.use(requestContext);

// CORS
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Upload-Size', 'X-Upload-ID', 'X-Synca-Client', 'X-Synca-Features', 'X-Synca-Account', 'MCP-Protocol-Version', 'Mcp-Session-Id', 'X-Request-ID'],
    exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id', 'X-Request-ID'],
}));

app.use(['/mcp', '/api/ai', '/oauth'], aiRateLimit);

// Only authenticated integrations may submit inline attachments. Other JSON APIs keep their existing small limit.
app.use(['/mcp', '/api/ai/tools/create_attachment'], async (req, res, next) => {
    try { await authenticateAI(req.header('Authorization')); next(); }
    catch (error) {
        if (error instanceof AIError) {
            res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${publicOrigin()}/.well-known/oauth-protected-resource/mcp"`);
            res.status(error.status).json({ error: error.code });
        } else next(error);
    }
}, express.json({ limit: '8mb' }));
// Text-only writes need room for 10000 complex emoji, including escaped JSON.
// Keep the default 100 KB cap for all unrelated APIs and the existing attachment cap.
const recordTextJson = express.json({ limit: '1mb' });
app.post(['/messages', '/api/ai/tools/create_record', '/api/ai/tools/update_records', '/api/ai/tools/create_composed_record', '/api/ai/tools/update_composed_record'], recordTextJson);
app.post('/api/ai/tools/update_scratchpad', express.json({ limit: '2mb' }));
app.patch('/messages/:id/text', recordTextJson);
app.use('/scratchpad', express.json({limit:'2mb'}));
app.use(express.json());
// Keep email sign-in and binding off until the operator explicitly enables them.
const emailAuthEnabled = process.env.SYNCA_EMAIL_AUTH_ENABLED === 'true';
app.get('/auth/capabilities', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({email: emailAuthEnabled && isEmailAuthConfigured()});
});
if (emailAuthEnabled) {
    app.use(createEmailAuthRouter());
}
app.use(createAIRouter((user, key) => notifyOtherDevices(user, undefined, key)));

// Serve uploaded images
const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}
// Attachments are only served through authenticated /api/media routes.

const filesDir = path.resolve(process.cwd(), 'files');
if (!fs.existsSync(filesDir)) {
    fs.mkdirSync(filesDir, { recursive: true });
}

const feedbackUploadsDir = path.resolve(process.cwd(), 'feedback_uploads');
if (!fs.existsSync(feedbackUploadsDir)) {
    fs.mkdirSync(feedbackUploadsDir, { recursive: true });
}

const attachmentMetadata = z.object({
    deadline:deadlineSchema.optional(), recognizeDeadline:z.literal('true').optional(),
    isCollected: z.enum(['true', 'false']).optional().transform(v => v === 'true'),
    sourceDevice: z.string().max(50).optional(),
    categoryId: z.string().uuid().nullable().optional(),
    fileName: z.string().trim().min(1).max(255).optional(),
});

// Multer for image uploads
const messageStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
        const ext = imageExtensionForMimeType(file.mimetype);
        const filename = `${uuidv4()}${ext}`;
        const id = (_req as any).res.locals.upload.reservationId;
        trackUpload(id, filename).then(() => cb(null, filename), error => cb(error, ''));
    },
});
const feedbackStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, feedbackUploadsDir);
    },
    filename: (_req, file, cb) => {
        const ext = imageExtensionForMimeType(file.mimetype);
        cb(null, `feedback-${uuidv4()}${ext}`);
    },
});
const fileStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, filesDir);
    },
    filename: (_req, file, cb) => {
        const ext = supportedFileExtension(file);
        const filename = `file-${uuidv4()}${ext ? `.${ext}` : ''}`;
        const id = (_req as any).res.locals.upload.reservationId;
        trackUpload(id, filename).then(() => cb(null, filename), error => cb(error, ''));
    },
});
const feedbackUpload = multer({
    storage: feedbackStorage,
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        cb(null, allowedImageMimeTypes.includes(file.mimetype));
    },
});
const receiveAttachment = (kind: 'image' | 'file'): express.RequestHandler => (req, res, next) => {
    multer({ storage: kind === 'image' ? messageStorage : fileStorage,
        limits: { fileSize: res.locals.upload.bytes + 1, files: 1, fields: 6, fieldSize: 4096 },
        fileFilter: (_req, file, cb) => cb(null, kind === 'file' || allowedImageMimeTypes.includes(file.mimetype)),
    }).single(kind)(req, res, next);
};

function cleanupUploadedFiles(files: Express.Multer.File[] | undefined) {
    for (const file of files ?? []) {
        if (file.path && fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
        }
    }
}

// ── Auth middleware ──

// Express 4 forwards synchronous throws only. Always transfer rejected promises
// to the same error middleware, including authentication before a route runs.
function asyncRoute(handler: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<unknown>): express.RequestHandler {
    return (req, res, next) => { void handler(req, res, next).catch(next); };
}

app.post('/me/logout', asyncRoute(async (req, res) => {
    const ref = logoutRef(req.header('Authorization'));
    if (!ref) return res.status(401).json({error:'unauthorized'});
    if (!await revokeSession(ref)) return res.set('Retry-After', '5').status(503).end();
    closeSessionStreams(ref);
    res.status(204).end();
}));

const auth = asyncRoute(async (req, res, next) => {
    if (req.header('Authorization')?.startsWith('Bearer synca_ai_')) {
        try {
            // Integration credentials are NEVER accepted by account, admin, purchases or legacy mutation routes.
            const upload = req.method === 'POST' && ['/messages/image', '/messages/file', '/scratchpad/images'].includes(req.baseUrl + req.path);
            const download = req.method === 'GET' && /^\/api\/media\/[^/]+$/.test(req.path);
            if (!upload && !download) return res.status(403).json({ error: 'use_ai_api' });
            const actor = await authenticateAI(req.header('Authorization'));
            requireAIScope(actor, 'attachments');
            requireAIScope(actor, upload ? 'create' : 'read');
            if (upload && (!req.header('X-Upload-ID') || !req.header('X-Upload-Size'))) return res.status(400).json({ error: 'upload_headers_required' });
            (req as any).userId = actor.userId;
            res.locals.aiActor = actor;
            return next();
        } catch (error) {
            if (error instanceof AIError) return res.status(error.status).json({ error: error.code });
            return next(error);
        }
    }
    const userId = await getUserIdFromToken(req.header('Authorization'));
    if (!userId) return res.status(401).json({ error: 'unauthorized' });
    (req as any).userId = userId;
    trackActivity(req, res, userId);
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) res.once('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) notifySync(userId);
    });
    next();
});

const adminAuth = [auth, asyncRoute(async (req, res, next) => {
    const user = await getUser(getUserId(req));
    if (!user?.isAdmin) return res.status(403).json({ error: 'forbidden_admin_only' });
    next();
})];

function getUserId(req: express.Request): string {
    return (req as any).userId;
}

function getBaseUrl(req: express.Request): string {
    return `${req.protocol}://${req.get('host')}`;
}

// ── Routes ──

// Health check
app.get('/health', (_req, res) => {
    if (releaseJobs) sqlite.prepare('SELECT id FROM users LIMIT 1').get();
    res.set('Cache-Control','no-store').json({ ok: true, service: 'synca', now: new Date().toISOString(),
        release: process.env.SYNCA_RELEASE, jobs: releaseJobs?.owner });
});

// Protected media access
app.get('/api/media/:filename', auth, asyncRoute(async (req, res) => {
    const filename = req.params.filename;
    
    // Prevent directory traversal
    if (filename.includes('/') || filename.includes('..')) {
        return res.status(400).json({ error: 'invalid_filename' });
    }

    const userId = getUserId(req);
    const user = await getUser(userId);
    
    const attachment = await db.selectFrom('messages').select(['id', 'attachment_expires_at', 'attachment_purged', 'user_id', 'scratchpad_asset'])
        .where(eb => eb.or([eb('image_path', '=', filename), eb('file_path', '=', filename)])).executeTakeFirst();
    if (res.locals.aiActor && attachment?.scratchpad_asset) return res.status(403).json({ error: 'forbidden' });
    if (attachment && attachment.user_id === userId && (attachment.attachment_purged ||
        (attachment.attachment_expires_at && attachment.attachment_expires_at <= new Date().toISOString()))) {
        return res.status(410).json({ error: 'attachment_expired' });
    }
    if (attachment && (attachment.attachment_purged || (attachment.attachment_expires_at && attachment.attachment_expires_at <= new Date().toISOString()))) {
        return res.status(403).json({ error: 'forbidden' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const authorized = await canUserAccessMedia(userId, filename, res.locals.aiActor ? false : (user?.isAdmin ?? false));
    if (!authorized) {
        return res.status(403).json({ error: 'forbidden' });
    }

    const candidates = [
        path.join(uploadsDir, filename),
        path.join(filesDir, filename),
    ];
    const filePath = candidates.find((candidate) => fs.existsSync(candidate));
    if (!filePath) {
        return res.status(404).json({ error: 'not_found' });
    }

    if (attachment?.user_id === userId) await renewScratchImageUse(userId, attachment.id);
    const contentType = lookupMimeType(filePath);
    if (contentType) {
        res.type(contentType);
    }
    if (path.dirname(filePath) === filesDir) {
        // Documents are downloads, never executable content on our authenticated origin.
        res.attachment(filename);
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    }
    res.sendFile(filePath);
}));

function lookupMimeType(filePath: string): string | null {
    const ext = path.extname(filePath).replace('.', '').toLowerCase();
    if (!ext) return null;
    if (supportedDocumentMimeTypeByExtension[ext]) {
        return supportedDocumentMimeTypeByExtension[ext];
    }
    switch (ext) {
        case 'png': return 'image/png';
        case 'jpg':
        case 'jpeg': return 'image/jpeg';
        case 'gif': return 'image/gif';
        case 'webp': return 'image/webp';
        case 'heic': return 'image/heic';
        case 'heif': return 'image/heif';
        default: return null;
    }
}

// Public legal and support pages
app.get('/:locale(en|zh-hans)/:pageKind(privacy-policy|terms-of-use|support)', (req, res) => {
    const html = renderLegalPage(
        req.params.locale as 'en' | 'zh-hans',
        req.params.pageKind as 'privacy-policy' | 'terms-of-use' | 'support',
    );

    if (!html) {
        return res.status(404).send('Not Found');
    }

    res.type('html').send(html);
});

// Sign in with Apple
app.post('/auth/apple', asyncRoute(async (req, res) => {
    const parsed = z.object({
        idToken: z.string().min(1),
        deviceId: z.string().max(200).optional(),
        name: z.string().max(200).optional(),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    try {
        const result = await loginWithApple({
            idToken: parsed.data.idToken,
            deviceId: parsed.data.deviceId,
            name: parsed.data.name,
        });
        res.json(result);
    } catch (err) {
        if (!(err instanceof AppleIdentityError)) throw err;
        res.status(401).json({ error: 'auth_failed' });
    }
}));

app.delete('/me/account', auth, asyncRoute(async (req, res) => {
    const deleted = await deleteAccount({
        userId: getUserId(req),
        uploadsDir,
        filesDir,
        feedbackUploadsDir,
    });

    if (!deleted) {
        return res.status(404).json({ error: 'user_not_found' });
    }

    res.json({ ok: true });
}));

app.get('/sync/events', auth, (req, res) => openSyncStream(req, res, getUserId(req)));
app.get('/sync/state', auth, async (req, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(await syncState(getUserId(req))); }
    catch (error) { next(error); }
});

// List messages (with optional since filter for sync)
app.get('/messages/schedule',auth,async(req,res,next)=>{
 try{
  const zone=settingsSchema.shape.zone.safeParse(req.query.zone);
  res.set('Cache-Control','no-store').json(await scheduleFor(getUserId(req),zone.success?zone.data:undefined));
 }catch(error){next(error);}
});
app.patch('/messages/schedule',auth,async(req,res,next)=>{
 try{
  const patch=settingsSchema.partial().extend({inheritScheduleBadge:z.literal(true).optional()}).safeParse(req.body);
  if(!patch.success)return res.status(400).json({error:'invalid_schedule'});
  const id=getUserId(req);
  if(patch.data.smart&&!(await buildAccessStatus(id)).isUnlimited)return res.status(403).json({error:'pro_required'});
  const {inheritScheduleBadge,...settings}=patch.data;
  const result=await saveSettings(id,settings,inheritScheduleBadge);
  notifyOtherDevices(id).catch(()=>{});
  res.json(result);
 }catch(error){next(error);}
});
app.patch('/messages/:id/deadline',auth,async(req,res,next)=>{
 try{
  const parsed=z.object({deadline:deadlineSchema.nullable(),expectedUpdatedAt:z.string()}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:'invalid_deadline'});
  const id=getUserId(req);
  if(!await setDeadline(id,req.params.id,parsed.data.expectedUpdatedAt,parsed.data.deadline))return res.status(409).json({error:'version_conflict'});
  notifyOtherDevices(id).catch(()=>{});
  res.json(await getMessage(req.params.id,getBaseUrl(req)));
 }catch(error){next(error);}
});

const pageCursor = z.object({
    createdAt: z.string().min(1).max(64), id: z.string().min(1).max(256), checkpoint: z.string().min(1).max(64),
}).strict();
const listQuery = z.object({
    since: z.string().trim().optional(),
    limit: z.string().optional(),
    pageSize: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().min(1).max(500)).optional(),
    cursor: z.string().max(1024).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    batch: z.literal('1').optional(),
});

app.get('/messages', auth, asyncRoute(async (req, res) => {
    const input = listQuery.safeParse(req.query);
    if (!input.success) return res.status(400).json({error:'invalid_message_query'});
    const { since, limit, pageSize, cursor, batch } = input.data;
    if (((batch || cursor) && !pageSize) || (pageSize && (since !== undefined || limit !== undefined))) {
        return res.status(400).json({error:'invalid_message_query'});
    }
    let after: MessageCursor | undefined;
    if (cursor) {
        try { after = pageCursor.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString())); }
        catch { return res.status(400).json({error:'invalid_cursor'}); }
    }
    const userId = getUserId(req);
    const checkpoint = pageSize ? after?.checkpoint ?? await messageCheckpoint(userId) : undefined;
    const baseUrl = getBaseUrl(req);
    const collections = supportsCollections(req);
    const read = async (position?: MessageCursor) => {
        const rows = await listMessages({
            userId, since: since || undefined, baseUrl,
            page: pageSize ? {after:position} : undefined,
            limit: pageSize ? pageSize + 1 : Number(limit) > 0 && Number.isSafeInteger(Number(limit)) ? Number(limit) : undefined,
        });
        let next: MessageCursor | undefined;
        if (pageSize && checkpoint && rows.length > pageSize) {
            rows.pop();
            const {createdAt, id} = rows.at(-1)!;
            next = {createdAt, id, checkpoint};
        }
        return {messages: collections ? rows : legacyCollectionProjection(rows, Boolean(since)), next};
    };
    const encode = (next?: MessageCursor) => next && Buffer.from(JSON.stringify(next)).toString('base64url');
    const first = await read(after);
    if (!batch || !first.next) {
        return res.json({ messages: first.messages, nextCursor: encode(first.next), checkpoint });
    }

    // Keep bounded SQL/JSON chunks without paying for one network round trip
    // per chunk. Pipeline applies backpressure and never closes the JSON array
    // on failure: clients must not publish a partial snapshot.
    res.type('json').set('Cache-Control', 'no-store');
    await pipeline(async function* () {
        const maxPages = 20, byteBudget = 8 * 1024 * 1024;
        let page = first;
        let bytes = 0;
        let comma = '';
        yield '{"messages":[';
        for (let count = 1; ; count++) {
            if (page.messages.length) {
                const chunk = Buffer.from(comma + JSON.stringify(page.messages).slice(1, -1));
                bytes += chunk.length;
                yield chunk;
                comma = ',';
            }
            if (!page.next || count >= maxPages || bytes >= byteBudget) break;
            await yieldToIO();
            if (res.destroyed) return;
            page = await read(page.next);
        }
        // Multi-response clients always reconcile after the last cursor. For a
        // single response we only need a delta if a write raced the streamed read.
        const needsDelta = !after && !page.next && await messageCheckpoint(userId) !== checkpoint;
        yield '],' + JSON.stringify({checkpoint, nextCursor: encode(page.next), needsDelta: needsDelta || undefined}).slice(1);
    }, res).catch(error => {
        if (!res.destroyed) res.destroy();
        if (error?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && !req.aborted)
            logEvent('error','messages.snapshot_failed',{requestId:res.locals.requestId,...errorFields(error)});
    });
}));

app.get('/message-categories', auth, asyncRoute(async (req, res) => {
    const categories = await listMessageCategories(getUserId(req));
    res.json({ categories });
}));

app.post('/message-categories', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        name: z.string().trim().min(1).max(40),
        color: categoryColorSchema,
        colorHex: categoryColorHexSchema.optional(),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    try {
        const category = await createMessageCategory({
            userId: getUserId(req),
            name: parsed.data.name,
            color: parsed.data.color,
            colorHex: parsed.data.colorHex,
            now: new Date().toISOString(),
        });
        notifyOtherDevices(getUserId(req)).catch(() => {});
        res.status(201).json(category);
    } catch (error) {
        console.error('[message-categories/create] error:', error);
        res.status(409).json({ error: 'category_name_conflict' });
    }
}));

app.patch('/message-categories/:id', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        name: z.string().trim().min(1).max(40).optional(),
        color: categoryColorSchema.optional(),
        colorHex: categoryColorHexSchema.optional(),
    }).strict().refine(value => value.name !== undefined || value.color !== undefined || value.colorHex !== undefined).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    try {
        const category = await updateMessageCategory({
            id: req.params.id,
            userId: getUserId(req),
            name: parsed.data.name,
            color: parsed.data.color,
            colorHex: parsed.data.colorHex,
            now: new Date().toISOString(),
        });
        if (!category) {
            return res.status(404).json({ error: 'category_not_found_or_not_editable' });
        }
        notifyOtherDevices(getUserId(req)).catch(() => {});
        res.json(category);
    } catch (error) {
        console.error('[message-categories/update] error:', error);
        res.status(409).json({ error: 'category_name_conflict' });
    }
}));

app.put('/message-categories/order', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        categoryIds: z.array(z.string().trim().min(1)).max(100),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const reordered = await reorderMessageCategories({
        userId: getUserId(req),
        categoryIds: parsed.data.categoryIds,
        now: new Date().toISOString(),
    });

    if (!reordered) {
        return res.status(400).json({ error: 'invalid_category_order' });
    }

    notifyOtherDevices(getUserId(req), req.header('Authorization')).catch(() => {});
    res.json({ ok: true });
}));

app.delete('/message-categories/:id', auth, asyncRoute(async (req, res) => {
    const deleted = await deleteMessageCategory({
        id: req.params.id,
        userId: getUserId(req),
        now: new Date().toISOString(),
    });

    if (!deleted) {
        return res.status(404).json({ error: 'category_not_found_or_not_editable' });
    }

    notifyOtherDevices(getUserId(req), req.header('Authorization')).catch(() => {});
    res.json({ ok: true });
}));

app.get('/app-updates', asyncRoute(async (_req,res) => {
    try { res.set('Cache-Control','public, max-age=300').json(await appReleases()); }
    catch { res.status(503).json({error:'release_catalog_unavailable'}); }
}));

// Bind every scratchpad operation (including uploads) to its originating account.
app.use('/scratchpad', auth, (req,res,next) => {
    const account = req.header('X-Synca-Account');
    if (account && account !== getUserId(req)) return res.status(409).json({error:'scratchpad_account_changed'});
    next();
});
app.post('/scratchpad/conflicts', async(req,res,next)=>{
    const parsed=z.object({content:z.string().max(MAX_SCRATCHPAD_LENGTH),mutationId:z.string().uuid()}).strict().safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_payload'});
    try{res.json(await preserveScratchpadCopy(getUserId(req),parsed.data));}catch(error){next(error);}
});
app.get('/scratchpad', auth, async (req, res, next) => {
    try { res.json(await readScratchpad(getUserId(req))); } catch(error) { next(error); }
});
app.get('/scratchpad/version', async (req, res, next) => {
    try {
        const row = await db.selectFrom('scratchpads').select(['revision', 'updated_at as updatedAt'])
            .where('user_id', '=', getUserId(req)).executeTakeFirst();
        res.set('Cache-Control', 'no-store').json(row ?? {revision: 0, updatedAt: null});
    } catch (error) { next(error); }
});
app.put('/scratchpad', auth, async (req, res, next) => {
    const parsed = z.object({content:z.string().max(MAX_SCRATCHPAD_LENGTH),expectedRevision:z.number().int().nonnegative(),mutationId:z.string().uuid(),preserveCurrent:z.boolean().optional()}).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error:'invalid_payload'});
    try {
        const result=await writeScratchpad(getUserId(req),parsed.data);
        if(result.status===200) notifyOtherDevices(getUserId(req),req.header('Authorization')).catch(()=>{});
        res.status(result.status).json(result.body);
    } catch(error) { next(error); }
});
app.get('/scratchpad/conflicts', auth, async(req,res,next)=>{
    try { res.json({conflicts:await db.selectFrom('scratchpad_conflicts').select(['id','content','created_at']).where('user_id','=',getUserId(req)).orderBy('created_at','desc').execute()}); }
    catch(error){next(error);}
});
app.get('/scratchpad/conflicts/index', async(req,res,next)=>{
    try {
        const copies=await db.selectFrom('scratchpad_conflicts').select(['id','created_at']).where('user_id','=',getUserId(req))
            .orderBy('created_at','desc').orderBy('id').execute();
        res.set('Cache-Control','no-store').json({copies});
    }catch(error){next(error);}
});
app.get('/scratchpad/conflicts/:id', async(req,res,next)=>{
    try {
        const copy=await db.selectFrom('scratchpad_conflicts').select(['id','content','created_at'])
            .where('user_id','=',getUserId(req)).where('id','=',req.params.id).executeTakeFirst();
        res.set('Cache-Control','no-store').status(copy?200:404).json(copy??{error:'copy_not_found'});
    }catch(error){next(error);}
});
app.get('/scratchpad/unused-images', async(req,res,next)=>{
    try {res.set('Cache-Control','no-store').json({images:await unusedScratchImages(getUserId(req))});}catch(error){next(error);}
});
app.put('/scratchpad/unused-images/:id', async(req,res,next)=>{
    const input=z.object({scheduled:z.boolean()}).strict().safeParse(req.body);
    if(!input.success)return res.status(400).json({error:'invalid_payload'});
    try {
        const result=await setScratchCleanup(getUserId(req),req.params.id,input.data.scheduled);
        res.status(result.status).json(result.body);
    }catch(error){next(error);}
});
app.delete('/scratchpad/conflicts/:id', auth, async(req,res,next)=>{
    try { await db.deleteFrom('scratchpad_conflicts').where('user_id','=',getUserId(req)).where('id','=',req.params.id).execute();res.json({ok:true}); }
    catch(error){next(error);}
});
app.get('/scratchpad/images', auth, async(req,res,next)=>{
    try {res.json({images:await scratchpadImages(getUserId(req),getBaseUrl(req))});}catch(error){next(error);}
});
app.delete('/scratchpad/images/:id', auth, async(req,res,next)=>{
    try {const status=await deleteScratchpadImage(getUserId(req),req.params.id,uploadsDir,filesDir);res.status(status).json(status===200?{ok:true}:{error:status===409?'scratchpad_image_in_use':'image_not_found'});}catch(error){next(error);}
});

// Send text message
app.post('/messages', auth, asyncRoute(async (req, res) => {
    if (typeof req.body?.textContent === 'string' && !isRecordTextWithinLimit(req.body.textContent)) {
        return res.status(400).json({ error: 'message_too_long' });
    }

    const parsed = z.object({
        textContent: recordTextSchema,
        mutationId: z.string().uuid().optional(),
        deadline:deadlineSchema.nullish(),recognizeDeadline:z.boolean().optional(),
        isCollected: z.boolean().optional(),
        sourceDevice: z.string().max(50).optional(),
        categoryId: z.string().uuid().optional().nullable(),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const userId = getUserId(req);
    const { id, created } = await createTextOnce(userId,parsed.data);
    const message = await getMessage(id, getBaseUrl(req));
    if (!message) return res.status(409).json({error:'mutation_conflict'});
    if (created) {
        if (parsed.data.recognizeDeadline) releaseJobs?.wake('deadlines');
        notifyOtherDevices(userId, req.header('Authorization'), 'message:' + id).catch((err) => {
            console.error('[push] notify failed:', err);
        });
    }
    res.status(201).json(message);
}));


// Commit a single text record and its hidden image assets in one transaction.
app.post('/messages/composed', auth, prepareUpload('composition'), receiveComposition(uploadsDir), async (req,res,next) => {
    const upload = res.locals.upload;
    try {
        if (req.aborted || res.destroyed) return;
        const files = req.files as Express.Multer.File[] | undefined;
        const meta = attachmentMetadata.extend({textContent:z.string().default('')}).strict().safeParse(req.body);
        if (!meta.success || !files?.length) return res.status(400).json({error:'invalid_payload'});
        const images = files.map(file => ({id:uuidv4(),filename:file.filename,size:file.size,mimeType:file.mimetype}));
        const row = images.map(image => `![](synca-image:${image.id})`).join(' ');
        const caption = meta.data.textContent;
        const content = caption.trim() ? caption + '\n\n' + row : row;
        if (!isRecordTextWithinLimit(content)) return res.status(400).json({error:'message_too_long'});
        const userId = getUserId(req);
        await createMessage({clientInitiated: !res.locals.aiActor,id:upload.messageId,userId,type:'text',textContent:content,compositionImages:images,
            recognizeDeadline:meta.data.recognizeDeadline === 'true',
            deadline:meta.data.deadline,categoryId:meta.data.categoryId,isCollected:meta.data.isCollected,sourceDevice:meta.data.sourceDevice,
            reservationId:upload.reservationId,now:new Date().toISOString()});
        const record = await getMessage(upload.messageId,getBaseUrl(req));
        if (meta.data.recognizeDeadline) releaseJobs?.wake('deadlines');
        notifyOtherDevices(userId,req.header('Authorization')).catch(console.error);
        res.status(201).json(record);
    } catch (error) { next(error); }
    finally { await releaseUpload(upload.reservationId).catch(console.error); }
});

// Send image message
const imageUpload: express.RequestHandler = async (req, res, next) => {
    res.locals.upload.processing = true;
    try {
    if (req.aborted || res.destroyed) return;
    const file = (req as any).file;
    if (!file) {
        return res.status(400).json({ error: 'no_image_provided' });
    }

    if (file.size > res.locals.upload.bytes) {
        return res.status(413).json({ error: 'file_too_large' });
    }
    const metadata = attachmentMetadata.safeParse(req.body);
    if (!metadata.success) return res.status(400).json({ error: 'invalid_payload' });
    const userId = getUserId(req);
    const id = res.locals.upload.messageId;
    const now = new Date().toISOString();
    const sourceDevice = res.locals.aiActor ? `AI: ${res.locals.aiActor.name}`.slice(0, 50) : metadata.data.sourceDevice ?? null;
    const categoryId = metadata.data.categoryId ?? null;
    const stagedByAI = req.path === '/scratchpad/images' && Boolean(res.locals.aiActor);

    try {
        await assertCanCreateMessage(userId);
    } catch (error) {
        if (error instanceof DailyLimitError) {
            if (file?.path && fs.existsSync(file.path)) {
                fs.unlinkSync(file.path);
            }
            return res.status(403).json({ error: 'daily_limit_reached', accessStatus: error.accessStatus });
        }
        throw error;
    }

    const expiresAt = new Date(Date.now() + res.locals.upload.retentionDays * 86400000).toISOString();
    await createMessage({
        clientInitiated: !res.locals.aiActor,
        attachmentExpiresAt: expiresAt,
        deadline:metadata.data.deadline,isCollected: req.path === '/scratchpad/images' || metadata.data.isCollected,
        scratchpadAsset: req.path === '/scratchpad/images',
        exemptFromRecordUsage: stagedByAI,
        reservationId: res.locals.upload.reservationId,
        beforeCommit: res.locals.aiActor ? async trx => {
            const actor = res.locals.aiActor as Actor;
            await assertActive(actor, trx);
            await trx.insertInto('ai_operations').values({ id: uuidv4(), user_id: actor.userId, connection_id: actor.id,
                kind: 'upload_attachment', payload: JSON.stringify({ messageId: id }), result: JSON.stringify({ id }),
                created_at: now, expires_at: null, status: 'completed', request_key: null }).execute();
        } : undefined,
        id,
        userId,
        type: 'image',
        imagePath: file.filename,
        fileSize: file.size,
        fileMimeType: stagedByAI ? file.mimetype : undefined,
        categoryId,
        sourceDevice,
        now,
    });

    const message = await getMessage(id, getBaseUrl(req));

    // Send silent push to other devices (fire-and-forget)
    notifyOtherDevices(userId, req.header('Authorization'), 'message:' + id).catch((err) => {
        console.error('[push] notify failed:', err);
    });

    res.status(201).json(stagedByAI ? { id, scratchpadAsset: true } : message);
    } catch (error) { next(error); }
    finally { await releaseUpload(res.locals.upload.reservationId).catch(console.error); }
};
app.post('/messages/image', auth, prepareUpload('image'), receiveAttachment('image'), imageUpload);
app.post('/scratchpad/images', auth, prepareUpload('image', {
    scopeId: (id, res) => uuidv5(`${(res.locals.aiActor as Actor).id}:scratchpad-upload:${id.toLowerCase()}`, uuidv5.URL),
    authorizeReplay: res => db.transaction().execute(trx => assertActive(res.locals.aiActor as Actor, trx)),
}), receiveAttachment('image'), imageUpload);

app.post('/messages/file', auth, prepareUpload('file'), receiveAttachment('file'), async (req, res, next) => {
    res.locals.upload.processing = true;
    try {
    if (req.aborted || res.destroyed) return;
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
        return res.status(400).json({ error: 'no_file_provided' });
    }

    if (file.size > res.locals.upload.bytes) {
        return res.status(413).json({ error: 'file_too_large' });
    }
    const metadata = attachmentMetadata.safeParse(req.body);
    if (!metadata.success) return res.status(400).json({ error: 'invalid_payload' });
    const userId = getUserId(req);
    const id = res.locals.upload.messageId;
    const now = new Date().toISOString();
    const sourceDevice = res.locals.aiActor ? `AI: ${res.locals.aiActor.name}`.slice(0, 50) : metadata.data.sourceDevice ?? null;
    const categoryId = metadata.data.categoryId ?? null;

    try {
        await assertCanCreateMessage(userId);
    } catch (error) {
        if (error instanceof DailyLimitError) {
            if (file.path && fs.existsSync(file.path)) {
                fs.unlinkSync(file.path);
            }
            return res.status(403).json({ error: 'daily_limit_reached', accessStatus: error.accessStatus });
        }
        throw error;
    }

    const expiresAt = new Date(Date.now() + res.locals.upload.retentionDays * 86400000).toISOString();
    await createMessage({
        clientInitiated: !res.locals.aiActor,
        attachmentExpiresAt: expiresAt,
        isCollected: metadata.data.isCollected,deadline:metadata.data.deadline,
        reservationId: res.locals.upload.reservationId,
        beforeCommit: res.locals.aiActor ? async trx => {
            const actor = res.locals.aiActor as Actor;
            await assertActive(actor, trx);
            await trx.insertInto('ai_operations').values({ id: uuidv4(), user_id: actor.userId, connection_id: actor.id,
                kind: 'upload_attachment', payload: JSON.stringify({ messageId: id }), result: JSON.stringify({ id }),
                created_at: now, expires_at: null, status: 'completed', request_key: null }).execute();
        } : undefined,
        id,
        userId,
        type: 'file',
        filePath: file.filename,
        fileName: metadata.data.fileName || file.originalname,
        fileSize: file.size,
        fileMimeType: file.mimetype,
        categoryId,
        sourceDevice,
        now,
    });

    const message = await getMessage(id, getBaseUrl(req));

    notifyOtherDevices(userId, req.header('Authorization'), 'message:' + id).catch((err) => {
        console.error('[push] notify failed:', err);
    });

    res.status(201).json(message);
    } catch (error) { next(error); }
    finally { await releaseUpload(res.locals.upload.reservationId).catch(console.error); }
});

app.post('/feedback', auth, feedbackUpload.array('images', 3), async (req, res, next) => {
    const files = ((req as any).files as Express.Multer.File[] | undefined) ?? [];
    if (typeof req.body?.content === 'string' && req.body.content.trim().length > 2000) {
        cleanupUploadedFiles(files);
        return res.status(400).json({ error: 'feedback_too_long' });
    }

    const parsed = z.object({
        content: z.string().trim().min(1).max(2000),
        email: z.string().trim().email().max(320),
    }).safeParse(req.body);

    if (!parsed.success) {
        cleanupUploadedFiles(files);
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const now = new Date().toISOString();
    try {
        await createFeedback({
            id: uuidv4(),
            userId: getUserId(req),
            content: parsed.data.content,
            email: parsed.data.email,
            imagePaths: files.map((file) => file.filename),
            deviceModel: req.body.deviceModel,
            osVersion: req.body.osVersion,
            appVersion: req.body.appVersion,
            now,
        } as any);
    } catch (error) {
        cleanupUploadedFiles(files);
        return next(error);
    }

    res.status(201).json({ ok: true });
});

// A cached pre-1.2.1 record cannot mutate a collection it no longer understands.
app.use('/messages/:id', auth, async (req, res, next) => {
    if (!['PATCH', 'DELETE'].includes(req.method)) return next();
    try {
        const message = await getMessage(req.params.id);
        if(message?.userId === getUserId(req) && message.scratchpadAsset) return res.status(409).json({error:'scratchpad_image_requires_document_api'});
        if (message?.userId === getUserId(req) && message.collectedAt &&
            (!supportsCollections(req) || ['/completion', '/clear'].includes(req.path))) {
            return res.status(409).json({ error: 'collection_not_task' });
        }
        next();
    } catch (error) { next(error); }
});
app.patch('/messages/:id/collect', auth, async (req, res, next) => {
    const parsed = z.object({ expectedUpdatedAt: z.iso.datetime({ offset: true }) }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid_payload' });
    try {
        const result = await collectMessage(getUserId(req), req.params.id, parsed.data.expectedUpdatedAt, getBaseUrl(req));
        if ('error' in result) return res.status(result.status).json({error:result.error});
        notifyOtherDevices(getUserId(req), req.header('Authorization')).catch(() => {});
        res.json(result.message);
    } catch (error) { next(error); }
});

app.patch('/messages/:id/text', auth, async (req, res, next) => {
    const parsed = z.object({
        textContent: recordTextSchema.refine(value => value.trim().length > 0),
        expectedUpdatedAt: z.iso.datetime({ offset: true }),
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid_payload' });
    const userId = getUserId(req);
    try {
        const result = await updateMessageText({ ...parsed.data, allowCollected: supportsCollections(req), id: req.params.id, userId, baseUrl: getBaseUrl(req) });
        if ('error' in result) {
            return res.status(result.error === 'message_not_found' ? 404 : result.error === 'message_not_text' ? 422 : 409)
                .json({ error: result.error });
        }
        notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});
        res.json(result.message);
    } catch (error) { next(error); }
});

app.post('/messages/:id/composition', auth, prepareCompositionEdit, receiveComposition(uploadsDir), async(req,res,next)=>{
    const upload=res.locals.upload;
    try {
        if(req.aborted||res.destroyed)return;
        const meta=z.object({textContent:z.string(),expectedUpdatedAt:z.iso.datetime({offset:true}),imageOrder:z.string(),isCollected:z.string().optional(),
            // Multipart: omitted preserves the deadline, empty explicitly clears it.
            deadline:deadlineSchema.or(z.literal('').transform(()=>null)).optional()}).strict().safeParse(req.body);
        if(!meta.success)return res.status(400).json({error:'invalid_payload'});
        let raw:unknown;try{raw=JSON.parse(meta.data.imageOrder);}catch{return res.status(400).json({error:'invalid_payload'});}
        const order=z.array(z.union([z.string().uuid(),z.string().regex(/^new:(?:[0-9]|1[01])$/)])).max(12).safeParse(raw);
        const files=(req.files as Express.Multer.File[]|undefined)??[];
        if(!order.success||new Set(order.data).size!==order.data.length)return res.status(400).json({error:'invalid_payload'});
        const userId=getUserId(req),images=files.map((file,index)=>({id:editImageID(userId,req.params.id,upload.reservationId,index),filename:file.filename,size:file.size,mimeType:file.mimetype}));
        if(files.some((_,index)=>!order.data.includes('new:'+index))||order.data.some(id=>id.startsWith('new:')&&!images[Number(id.slice(4))]))return res.status(400).json({error:'invalid_payload'});
        const ids=order.data.map(id=>id.startsWith('new:')?images[Number(id.slice(4))].id:id);
        const suffix=ids.map(id=>`![](synca-image:${id})`).join(' ');
        const content=suffix?(meta.data.textContent.trim()?meta.data.textContent+'\n\n'+suffix:suffix):meta.data.textContent;
        if(!content.trim()||!isRecordTextWithinLimit(content))return res.status(400).json({error:'invalid_payload'});
        const result=await editComposition({id:req.params.id,userId,caption:meta.data.textContent,ids,images,deadline:meta.data.deadline,expectedUpdatedAt:meta.data.expectedUpdatedAt,reservationId:upload.reservationId,allowCollected:supportsCollections(req),baseUrl:getBaseUrl(req)});
        if('error' in result)return res.status(result.status).json({error:result.error});
        notifyOtherDevices(userId,req.header('Authorization')).catch(()=>{});
        res.json(result.message);
    }catch(error){next(error);}finally{await releaseUpload(upload.reservationId).catch(console.error);}
});

// Explicit target state makes retries safe; the legacy clear endpoint remains unchanged.
app.patch('/messages/:id/completion', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({ isCleared: z.boolean() }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid_payload' });
    const userId = getUserId(req);
    const message = await setMessageCompletion(req.params.id, userId, parsed.data.isCleared, getBaseUrl(req));
    if (!message) return res.status(404).json({ error: 'message_not_found' });
    notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});
    res.json(message);
}));

// Clear single message
app.patch('/messages/:id/clear', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const updated = await clearMessage(req.params.id, userId);
    if (!updated) {
        return res.status(404).json({ error: 'message_not_found_or_already_cleared' });
    }

    // Notify other devices about the clear
    notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});

    res.json({ ok: true });
}));

app.patch('/messages/:id/category', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        categoryId: z.string().uuid().nullable().optional(),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const message = await updateMessageCategoryAssignment({
        allowCollected: supportsCollections(req),
        id: req.params.id,
        userId: getUserId(req),
        categoryId: parsed.data.categoryId,
        now: new Date().toISOString(),
        baseUrl: getBaseUrl(req),
    });

    if (!message) {
        return res.status(404).json({ error: 'message_not_found' });
    }

    notifyOtherDevices(getUserId(req), req.header('Authorization')).catch(() => {});
    res.json(message);
}));

// Delete single message (True Delete)
app.delete('/messages/:id', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const parsed=z.object({expectedUpdatedAt:z.iso.datetime({offset:true}).optional()}).strict().safeParse(req.body??{});
    if(!parsed.success)return res.status(400).json({error:'invalid_payload'});
    const deleted = await deleteMessage(req.params.id, userId, uploadsDir, filesDir, supportsCollections(req),parsed.data.expectedUpdatedAt);
    if (!deleted) {
        if(parsed.data.expectedUpdatedAt)return res.status(409).json({error:'message_edit_conflict'});
        return res.status(404).json({ error: 'message_not_found' });
    }

    // Notify other devices about the deletion
    notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});

    res.json({ ok: true });
}));

// Clear all messages
app.post('/messages/clear-all', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const categoryId = typeof req.body?.categoryId === 'string' ? req.body.categoryId : null;
    const count = await clearAllMessages(userId, categoryId);

    // Notify other devices
    notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});

    res.json({ ok: true, clearedCount: count });
}));

// Delete completed messages
app.post('/messages/delete-completed', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const categoryId = typeof req.body?.categoryId === 'string' ? req.body.categoryId : null;
    const count = await deleteCompletedMessages(userId, uploadsDir, filesDir, categoryId);

    // Notify other devices
    notifyOtherDevices(userId, req.header('Authorization')).catch(() => {});

    res.json({ ok: true, deletedCount: count });
}));

// Get uncleared count (for badge)
app.get('/messages/uncleared-count', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const count = await getUnclearedCount(userId);
    res.json({ count });
}));

// ── Admin Routes ──

app.get('/api/admin/overview', adminAuth, asyncRoute(async (req, res) => {
    const stats = await import('./store.js').then(s => s.getAdminOverviewStats());
    res.json(stats);
}));

app.get('/api/admin/users', adminAuth, asyncRoute(async (req, res) => {
    const page = z.string().regex(/^[1-9]\d*$/).default('1').transform(Number)
        .refine(Number.isSafeInteger).safeParse(req.query.page);
    if (!page.success) return res.status(400).json({ error: 'invalid_page' });
    res.json(await import('./store.js').then(s => s.getAdminUserList(page.data)));
}));

app.get('/api/admin/messages/stats', adminAuth, asyncRoute(async (req, res) => {
    const stats = await import('./store.js').then(s => s.getAdminMessageStats());
    res.json(stats);
}));

app.get('/api/admin/revenue/stats', adminAuth, asyncRoute(async (req, res) => {
    const stats = await import('./store.js').then(s => s.getAdminRevenueStats());
    res.json(stats);
}));

app.get('/api/admin/feedback', adminAuth, asyncRoute(async (req, res) => {
    const feedbacks = await import('./store.js').then(s => s.getAdminFeedbackList());
    res.json({ feedbacks });
}));


app.get('/me/access-status', auth, asyncRoute(async (req, res) => {
    const userId = getUserId(req);
    const accessStatus = await buildResponseAccessStatus(userId);
    const user = await getUser(userId);
    res.json({ userId, email: user?.email ?? null, isAdmin: user?.isAdmin ?? false, accessStatus });
}));

app.post('/me/purchases/sync', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        signedTransactions: z.array(z.string().min(20)).min(1).max(20),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const userId = getUserId(req);
    const now = new Date();
    const nowIso = now.toISOString();

    for (const signedTransactionInfo of parsed.data.signedTransactions) {
        let transaction;
        try {
            transaction = await verifySignedTransactionInfo(signedTransactionInfo);
        } catch (error) {
            console.error('[purchase/sync] verification failed:', error);
            return res.status(400).json({ error: 'invalid_purchase_transaction' });
        }

        if (!isSupportedProduct(transaction.productId)) {
            continue;
        }

        if (transaction.appAccountToken && transaction.appAccountToken !== userId) {
            return res.status(403).json({ error: 'purchase_account_mismatch' });
        }

        if (!transaction.transactionId) {
            return res.status(400).json({ error: 'purchase_transaction_missing_id' });
        }

        await upsertIapTransaction({
            transactionId: transaction.transactionId,
            originalTransactionId: transaction.originalTransactionId ?? null,
            userId,
            productId: transaction.productId,
            environment: transaction.environment ?? 'Unknown',
            type: typeof transaction.type === 'string' ? transaction.type : null,
            appAccountToken: transaction.appAccountToken ?? null,
            purchaseDate: appleMsToIso(transaction.purchaseDate),
            originalPurchaseDate: appleMsToIso(transaction.originalPurchaseDate),
            expiresAt: appleMsToIso(transaction.expiresDate),
            revocationDate: appleMsToIso(transaction.revocationDate),
            isUpgraded: Boolean(transaction.isUpgraded),
            signedTransactionInfo,
            now: nowIso,
        });
    }

    await reconcilePurchaseAccess(userId, now);
    const accessStatus = await buildResponseAccessStatus(userId, now);
    const user = await getUser(userId);
    notifyOtherDevices(userId, req.header('Authorization')).catch((err) => {
        console.error('[purchase/sync] notify failed:', err);
    });
    res.json({ ok: true, userId, email: user?.email ?? null, accessStatus });
}));

app.post('/me/lifetime-upgrade-offer-code', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        kind: z.enum(['monthly_to_lifetime', 'yearly_to_lifetime']),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const userId = getUserId(req);
    const accessStatus = await buildResponseAccessStatus(userId);
    const offer = accessStatus.lifetimeUpgradeOffer;

    if (!offer || offer.kind !== parsed.data.kind) {
        return res.status(403).json({ error: 'offer_not_eligible' });
    }

    const now = new Date().toISOString();
    const assigned = await assignLifetimeUpgradeCode(userId, parsed.data.kind, now);
    if (!assigned) {
        return res.status(409).json({ error: 'offer_code_unavailable' });
    }

    return res.json({
        ok: true,
        kind: parsed.data.kind,
        code: assigned.code,
        discountedPriceLabel: offer.discountedPriceLabel,
    });
}));

// Update user timezone
app.post('/me/timezone', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        offsetSeconds: z.number().int().min(-43200).max(50400),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const userId = getUserId(req);
    await import('./db.js').then(({ db }) =>
        db.updateTable('users')
            .set({ timezone_offset_seconds: parsed.data.offsetSeconds, updated_at: new Date().toISOString() })
            .where('id', '=', userId)
            .execute()
    );

    res.json({ ok: true });
}));

// Register/update push token
app.post('/me/push-token', auth, asyncRoute(async (req, res) => {
    const parsed = z.object({
        token: z.string().regex(/^[0-9a-fA-F]{64,256}$/),
        badgeMode:z.enum(['all','schedule','off']).optional(),
        followAccountBadge:z.boolean().optional(),
        platform: z.enum(['ios', 'macos']).default('ios'),
        apnsEnvironment: z.enum(['production', 'sandbox']).optional(),
        topic: z.string().min(1).max(200).optional(),
    }).safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({ error: 'invalid_payload' });
    }

    const userId = getUserId(req);
    const now = new Date().toISOString();
    const normalizedToken = parsed.data.token.replace(/\s+/g, '').toLowerCase();

    const registered = await upsertDevicePushToken({
        sessionToken: req.header('Authorization')!.slice('Bearer '.length).trim(),
        id: uuidv4(),
        userId,
        platform: parsed.data.platform,
        token: normalizedToken,
        badgeMode: parsed.data.followAccountBadge && parsed.data.badgeMode !== 'off' ? 'account' : parsed.data.badgeMode,
        apnsEnvironment: parsed.data.apnsEnvironment ?? 'production',
        topic: parsed.data.topic,
        now,
    });

    if (!registered) return res.status(401).json({error:'unauthorized'});
    res.json({ ok: true });
}));

// ── Push notification helper ──

/**
 * Send a silent push notification to all other devices of the user
 * to trigger an immediate sync.
 */
export async function notifyOtherDevices(userId: string, authHeader?: string, eventId?: string): Promise<void> {
    notifySync(userId);
    if (releaseJobs) {
        releaseJobs.enqueue(userId, eventId);
        return;
    }
    return sendDeviceHint(userId);
}

export async function sendDeviceHint(userId: string) {
    const tokens = await listActiveDevicePushTokens(userId);
    if (tokens.length === 0) return;

    const calendar = tokens.some(t => t.badgeMode === 'account' || t.badgeMode === 'schedule')
        ? await scheduleFor(userId) : undefined;
    const accountMode = calendar?.scheduleBadge ? 'schedule' : 'all';
    for(const mode of ['all','schedule','off']){
    const targets=tokens.filter(t=>(t.badgeMode === 'account' ? accountMode : t.badgeMode ?? 'all')===mode);
    if(!targets.length)continue;
    const badge=mode==='off'?0:mode==='schedule'?await scheduleCount(userId,calendar!):await getUnclearedCount(userId);

    await apnsProvider.send(
        {
            userId,
            badge,
            kind: 'background',
            data: { syncTrigger: true },
        },
        targets.map((t) => ({
            token: t.token,
            apnsEnvironment: t.apnsEnvironment,
            topic: t.topic,
        })),
    );
    }
}

async function buildResponseAccessStatus(userId: string, now?: Date) {
    const accessStatus = await buildAccessStatus(userId, now);
    accessStatus.lifetimeUpgradeOffer = await buildLifetimeUpgradeOffer(userId, accessStatus);
    return accessStatus;
}

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof AIError) return res.status(err.status).json({ error: err.code });
    if (err instanceof multer.MulterError) {
        const error = err.code === 'LIMIT_FILE_SIZE' ? 'file_too_large' : 'invalid_upload';
        return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error });
    }
    if (err instanceof MessageWriteError) {
        const status = err.code === 'unauthorized' ? 401 : ['upload_cancelled','category_changed','mutation_conflict'].includes(err.code) ? 409 :
            err.code === 'storage_limit_reached' ? 413 : 403;
        if (err.code === 'daily_limit_reached' || err.code === 'file_upload_requires_paid') {
            void buildAccessStatus(getUserId(req)).then(accessStatus => {
                res.status(status).json({ error: err.code, accessStatus });
            }).catch(next);
        } else res.status(status).json({ error: err.code });
        return;
    }
    next(err);
});

app.use(operationalErrors);

export default app;
