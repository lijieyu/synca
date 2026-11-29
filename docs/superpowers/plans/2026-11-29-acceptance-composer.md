# One-record text and image composition

> **For agentic workers:** use subagent-driven-development for Task 1, one implementer followed by scoped review.

**Goal:** Selecting or pasting images stages a draft. Explicit Send creates one record with text above one image row. Multiple images never become multiple visible records. Library uses the same composer.
**Scope:** Web Preview first; backward-compatible backend/API additions, shared React/Electron code. Do not publish desktop/native packages before Preview acceptance.

## Global constraints
- Work in existing dev checkout; preserve other changes. Commit completed requirement locally.
- Production account API remains shared with 1.2.0 and other current clients. No destructive migrations or existing route contract changes.
- Free/Pro limits and storage accounting remain true. A composed record consumes one record quota, not one per image. Ordinary file upload remains Pro.
- Explicit Send only. Text and selected images stay scoped to account/category/library; switching scope, retrying, signing out, cancellation and failure must not send to a different destination or discard newer drafts.
- One atomic visible record. Retries after a lost response must not duplicate it. Failed or abandoned uploads must not leak unbounded storage.
- Use owned synca-image UUID Markdown references and existing authenticated preview where possible; preserve legacy read access and text edits, protect asset ownership, capacity and expiry.
- Collection retention, delete/clear/expiry, storage stats and references from scratchpad/recovery content must remain consistent. Do not purge bytes referenced by active documents.
- Root owns Markdown editor/renderer, search, locales until coordination. Implementer owns backend files, API client and InputBar; no other implementers touching these files when dispatched.
- No production deployment during task; prepare additive migration and tests for root integration.

## Task 1: Atomic composed records and staged Web composer
1. Inspect existing upload reservation/idempotency/storage cleanup code before selecting smallest extension. Prefer one multipart submission of the selected images when Send is pressed, reserving aggregate capacity, validating each image and atomically committing one parent with owned hidden assets. A staged asset route is acceptable only with equivalent expiry, retry and quota guarantees; do not misuse scratchpad uploads as permanent pending attachments.
2. Write failing meaningful tests for atomicity, ownership, aggregate quota/one message count, retries, library retention, delete/expiry reference safety. Add migration only if explicit asset ownership relation is needed.
3. Implement endpoint/store/helper and additive migrations. Reuse existing upload validation/security and retention policies. Document exact HTTP request/response/error contract in report.
4. Add API method and InputBar image draft model per account/scope, thumbnails, per-image removal and explicit Send. Paste/select multiple images; text first; preserve existing text/file sends and errors. Abort/unmount/account changes fence stale updates. Partial failure retains drafts; do not hijack newer search focus.
5. Meaningful unit/backend tests plus real isolated browser select/paste/switch/send/retry evidence. Full build only once after functional changes stabilize. Local commit owned files and report under .superpowers/sdd/2026-11-29-acceptance-composer/task-1-report.md.

## Review focus
Atomic storage/filesystem lifecycle, old client/API compatibility, malformed MIME/ownership and oversized uploads, replay behavior, account/category race, text retention and keyboard focus, reference safety. Migration rehearsal against synthetic prior schema; never real-user mutations during tests.
