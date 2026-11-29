# Round 3: atomic record editing handoff

Implemented text/composed-record editing without creating a replacement record. Existing record ID/category/collected/completed state remain unchanged. Draft files stay local until Save; cancellation does not call an upload. Existing thumbnails have individual remove and accessible reorder controls. The add-image button is always on the count row. An empty draft opens a destructive confirmation; cancellation keeps the draft, confirmation deletes with the original revision fence.

## Integration

- `MessageTextEditor` adds optional `onDeleted(id: string)`. Root should remove the deleted row/reload counts and dismiss the editor via this callback.
- `api.updateMessageComposition(id, textContent, imageOrder, images, expectedUpdatedAt, mutationId, ownerToken)` posts multipart to `/messages/:id/composition`. `imageOrder` intermixes existing owned image UUIDs and `new:N` upload indexes. Up to 12 images; same image cannot be repeated.
- `api.deleteMessage(id, expectedUpdatedAt?, ownerToken?)` keeps legacy callers compatible and fences editor empty-delete against newer records.
- `api.getScratchpadVersion(account)` returns `{ revision, updatedAt }` from authenticated, account-bound, no-store `/scratchpad/version`. Query selects only those two columns.
- Locale additions: `/private/tmp/synca-r3-edit-locales.json` supplies zh, zh-Hant, en; root merges locale files.
- Ordinary legacy `type=image` records deliberately retain their existing noneditable gate. They own a direct file rather than composed hidden assets; safely converting them would require moving that ownership. This change supports the current text and composed records, as tasked. Do not broaden the editor gate to legacy image/file records.

## Files owned/changed

- backend/src/app.ts
- backend/src/store.ts (optional deletion concurrency fence)
- backend/src/compositionEdit.ts (new atomic transaction, reservation admission, deterministic retry asset IDs)
- backend/tests/compositionEdit.test.ts (new)
- backend/tests/scratchpad.test.ts
- web/src/api/client.ts
- web/src/components/MessageTextEditor.tsx
- web/src/components/MessageTextEditor.css (new)
- web/src/utils/recordEditDraft.ts (new)
- web/tests/record-edit-draft.test.mjs (new)
- this handoff

No schema migration. The existing upload reservation, streamed MIME/signature/size validation, image reference triggers and cleanup policy are reused. Removed images are released only at the successful transaction boundary; references from other records/notes/recovery copies protect them. Upload failure/stale edits roll back and release uncommitted files. Deterministic new asset IDs plus identical final content acknowledge retries without new rows/timestamps. Edits do not consume the daily send allowance; zero-byte caption/removal edits remain available even over storage quota. New uploads still enforce capacity. The editor freezes its original revision and originating token.

## Verification

Used only `/private/tmp/synca-r3-edit-tests.sqlite`, not production data. New version endpoint and atomic-edit tests observed failing before implementation; stale-delete and overquota tests also observed failing before fixes.

- New atomic edit suite: 9 tests pass. Covers add/remove/reorder, text to composed/plain, identity/category/collection preservation, daily quota, retry without duplicated storage or changed timestamp, foreign and expired references, upload failure cleanup, aggregate size/storage/count bounds, old-client collection gate, cross-document lifetime protection, concurrent winner, stale confirmed deletion and retry, overquota caption/removal.
- Existing composition: 12 pass; scratchpad: 9 pass including new metadata endpoint.
- Existing collections: 10 pass; storage: 33 pass; message revision: 1 pass.
- Editor helper + composed-record helper: 5 pass.
- `backend npm run build` pass (after final server fix); `web npx tsc -b` pass.
- Expected diagnostics only: local missing APNS key disables push; storage tests intentionally simulate an aborted upload and scratchpad tests a busy disk cleanup.

Root still owns browser visual/interaction validation (thumbnail appearance, fixed control position, delete confirmation cancellation, saving/cancel draft) and final integration/build/deployment. No browser use, staging, commit, push or deployment performed by this agent.

## Review follow-up: note undo lifetime

Confirmed and fixed the composed-asset lifetime gap. If a composed image was retained only by the note, saving a note that removed it used to trigger immediate tombstoning; Cmd+Z could not save the restored reference. During that same removal transaction, formerly live assets with no remaining references now transfer to the existing standalone-note 30-day unreferenced cleanup policy. Their IDs, files and ownership stay unchanged, and the bytes still count toward quota. Undo clears the cleanup deadline. Expired, deleted or already purged assets are not revived. Parent-only record expiry and explicit-delete behavior stay unchanged; no schema/trigger migration is required.

Additional changed files: `backend/src/compositionReferences.ts`, `backend/src/scratchpad.ts` (shared cleanup duration constant). Added three real regressions in `compositionEdit.test.ts`: record edit → note last-reference removal → cleanup → undo; abandoned asset retained on day 29 and cleaned on day 31; expired/purged assets never revived. First two failed before the fix. Final composition-edit suite now 12 passing tests; composition + scratchpad + composition-edit total 33 pass after the fix; backend build passes.
