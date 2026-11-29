# Task 4 — automatic note-image reclamation

Implemented locally, uncommitted. No production database, records, notes, deployment, remote branch or main branch operations were performed.

## Behavior

- Removed the unused-image settings entry and its manual schedule/cancel/preview dialog. Recovery-copy selection/copying and retry remain; the section is hidden when it has no recovery entry or error. No locale changes needed.
- Added nullable `messages.scratch_unreferenced_since`. Automatic sweeps inspect standalone, live, unpurged note images in bounded batches of 200. First observation without a reference starts a full 30-day window; image creation time is not used.
- Old seven-day manual queues have no new-policy timestamp, so they receive a fresh 30 days at first observation. Additive migration is idempotent; reruns preserve a countdown already started by the new policy.
- Main note, recovery copy, all live text records (including collected and completed), CommonMark entity/escape destinations, case variations and literal examples protect the image. A new saved reference cancels the countdown; removing it starts a new full window at the next observation. Composed attachments remain outside this collector.
- An active upload reservation cancels the countdown. Existing clients also renew grace by authenticated owner image access or idempotent upload retry; no new client version/header is required. Rejected missing-image saves renew surviving images while leaving the main note unchanged.
- Release is transactional. Physical purge claims transactionally scan references again, including a recovery copy arriving between release and purge. Such a copy revives the still-intact image. Once physical deletion is claimed (`attachment_purged=2`), existing retry behavior retains paths and retries safe unlink; partially deleted assets are never revived.
- Compatibility endpoints remain for older clients. A manual schedule cannot reintroduce a seven-day deadline; cancellation clears the current countdown, and the automatic policy may begin a fresh one later.

## Offline boundary

The server cannot enumerate a local-only draft or know that an unused image remains in a disconnected client's editor. Thirty days of no server reference/access/retry can therefore expire that image, even when an old offline draft still contains its ID. There is no claim of indefinite offline image protection. The conservative safeguards above cover observed use, legacy clients and pending/rejected retries; missing-asset saves continue returning 422 before overwriting the main note, and recovery-copy APIs retain draft text. No client-side draft or recovery storage was cleared.

## Verification

Isolated DB only: `/private/tmp/synca-r2-storage.sqlite`.

- New failing tests were observed before implementation: automatic first observation, legacy queue upgrade, re-reference restart and purge behavior. A separate failed-save/surviving-asset test was observed red, then fixed.
- `DB_PATH=/private/tmp/synca-r2-storage.sqlite APNS_AUTH_KEY_PATH='' npx vitest run tests/scratchpad-cleanup.test.ts tests/scratchpad.test.ts tests/scratchpad-image-records.test.ts tests/composition.test.ts tests/storage.test.ts`: 82 passed before adding the final rejected-save case.
- After that narrowly scoped change: `DB_PATH=/private/tmp/synca-r2-storage.sqlite APNS_AUTH_KEY_PATH='' ./node_modules/.bin/vitest run tests/scratchpad-cleanup.test.ts tests/scratchpad.test.ts tests/scratchpad-image-records.test.ts`: 38 passed (11 cleanup, 8 note, 19 reference). The unaffected composition/storage 45 passing checks are reused: 83 unique passing cases total.
- Backend `npm run build`: passed after final implementation.
- `git diff --check -- backend web/src/components/ScratchpadSettings.tsx`: passed.
- Test warnings were intentional fixtures: disconnected upload cancellation and injected EBUSY unlink retry. Initial local-server restriction was resolved by running these isolated tests with the required local listener permission. No unresolved test failures.

## Exact files for parent commit serialization

- backend/src/app.ts
- backend/src/compositionReferences.ts
- backend/src/db_types.ts
- backend/src/migrate.ts
- backend/src/scratchpad.ts
- backend/src/storage.ts
- backend/src/store.ts
- backend/tests/scratchpad.test.ts
- backend/tests/scratchpad-cleanup.test.ts (new)
- web/src/components/ScratchpadSettings.tsx

Final integration still owns Web build/browser verification and one independent review. No frontend/locales/API-client files outside the assigned settings component were edited.
