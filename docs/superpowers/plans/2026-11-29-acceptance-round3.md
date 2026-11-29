# Synca acceptance round 3 implementation plan

> Execute independent domains in parallel with explicit file ownership; root serializes local commits and final integration. Use executing-plans for root work, one final independent review. User approved direct execution and asked for speed; no repeated design approval.

**Goal:** Deliver the approved third acceptance batch to Preview with real behavioral evidence and an actionable acceptance guide.
**Architecture:** Keep shared React/Tiptap Web/Electron interfaces and compatible document storage. Extend record editing atomically; optimize note polling by revision checks; preserve authenticated image copying and draft recovery.
**Tech Stack:** React/TypeScript/Tiptap, Electron, Express/SQLite.
**Spec:** docs/superpowers/specs/2026-11-29-acceptance-round3-decisions.md

## Global constraints
- Existing dev, no new branches/worktrees, push, TF or desktop package publication. Local commit per independent item. Root alone stages/commits.
- Reuse completed tests for unchanged code. Synthetic account for browser writes, no production note/record mutations for QA.
- Keep original data, categories, expectedUpdatedAt concurrency, image quotas/ownership, old clients and recovery semantics.
- New strings supplied to root for three-language integration; never edit locale files concurrently.
- No selected-image mode; single-click image remains preview. Add/delete controls keyboard reachable.

## Review focus
- Edit cancellation/concurrent changes/account switch cannot lose original records or orphan committed refs.
- Copy resolves only owned live media; asynchronous account change/expiry/permission denial never reports success or leaks stale bytes.
- Note explicit save while another request/IME is active must queue accurately, never claim local-only save synced.
- No-op polling, offline errors, navigation and search must not rewrite note/time or shift page.
- Layout: 12 mixed-aspect images, short viewport, long text, late image loads; no clipped first image or moving composer.

## Task A — Atomic record media editing (agent)
Files: backend/src/app.ts/store.ts/compositionUpload.ts and narrowly related backend helpers/tests; web/src/components/MessageTextEditor.tsx; new editor-specific CSS/utilities/tests; web/src/api/client.ts.
- [x] Add failing tests: add/remove/reorder existing owned images, text->composition, no images->plain, cancellation/upload failure, quotas, foreign/expired asset and stale updatedAt, delete-all confirmation.
- [x] Implement backward-compatible atomic edit upload endpoint using existing reservation/multipart guards; preserve record ID/category/collected state and retries. Do not convert an old record to a new record. Add images only on save; existing refs untouched on cancel/failure.
- [x] Fixed add-image control left of character count, thumbnails separate row with X. Empty save invokes confirmation then deletion; cancel confirmation preserves editor. Root supplies onDeleted callback.
- [x] For Task B implement authenticated GET /scratchpad/version returning {revision:number,updatedAt:string|null}; API getScratchpadVersion(account:string) Promise<{revision:number;updatedAt:string|null}>. No full content for version check, preserve collections-client gating.
- [x] Run affected tests/build, report exact files/interfaces/strings, stop edits for root commit.

## Task B — Note save/sync/status (agent)
Files: web/src/components/Scratchpad.tsx/.css; new note synchronization helper/tests. Do not edit api/client (Task A supplies getScratchpadVersion).
- [x] Add tests for explicit-save queued/in-flight/IME, unchanged version no body fetch, active/inactive polling and dirty retry, 60s transient grace/local-write error immediate.
- [x] Use revision checks on clean foreground note; stop clean polling when inactive, immediate check on return; preserve dirty retries. Add original Cmd/Ctrl+S only active note and no interfering dialog/IME.
- [x] Manual refresh/save shows truthful toast, auto save silent. Keep timestamp stable; prolonged network warning next to time, no body layout changes. Error/expiry/conflict distinctions preserved.
- [x] Search nav absolute overlay upper-right, no divider/occupied row; current match avoids overlay.
- [x] Tests/report strings, root commit.

## Task C — Image actions and correct clipboard (agent)
Files: MarkdownEditor.tsx/.css, MarkdownImage.tsx/.css, ImagePreview.tsx/.css, MessageBubble.tsx, image clipboard utilities/tests. Do not modify MessageMarkdown/ExpandableMessageText (root).
- [x] Tests for copy classification (text/single image/multi-only/mixed) and no leaked internal IDs; selection of actual right-click image, account/expiry safety; single image deletion undo/drag position.
- [x] Single image copies real PNG; mixed copies caption only; multi-only row copy and nonimage context copy disabled with explanation. Specific image context offers copy-image, rest record actions retained. Hover/focus copy buttons and viewer copy.
- [x] Note per-image delete and drag handle replace arrow button; atomic single-image deletion with undo, continuous drop indicators with no new selection mode. Avoid stealing copy/delete button gestures into drag.
- [x] Record image rows wrap at readable minimum, proportional compact layout; note rows retain explicit grouping. Existing row flex CSS may be scoped .scratch-editor versus records. Root owns folding.
- [x] MessageBubble category options add color/colorHex metadata for root shared menu; interface fields optional root integrates.
- [x] Tests/report strings; root commits.

## Task D — Composer / menus / folding (root)
Files: InputBar.tsx and transfer styles, RecordContextMenu.tsx/css, SettingsPanel bridge types, CategoryAssignmentMenu/calm.css, KeyboardShortcuts, ExpandableMessageText.tsx, MessageMarkdown.tsx and pure layout helpers/tests.
- [x] Remove missing shortcuts.fixed copy. Shared category popover200px and color dots.
- [x] Upload progress and percentage at send button; waiting at upload100 until server acknowledgment; cancel in tools, no new row; failed retry preserves images/text and composer geometry.
- [x] Pure images no fold; pure text450px; mixed675 target with first image row complete, caption folding separate; further rows hide as whole rows. Actual rendered block measurement after resize/image load.
- [x] Integrate editor deletion callback, locales/API/types, desktop patch; run affected node suite and Web/backend/shared-desktop builds.

## Delivery
- [x] One independent review, grouped fixes, reuse unaffected results.
- [ ] Browser synthetic fixtures: navigation, save feedback/offline, media add/delete/undo/copy, multirow fold, progress geometry, small/dark. Use browser UI tools; if runtime disconnects, report boundary rather than claim success.
- [x] Deploy required backend (user-approved backend deployment scope persists) and Preview with backup/health/formal-Web checksum. Do not change formal Web.
- [x] Save evidence, screenshots, commits and concise user acceptance steps.

## Final state (2026-11-29)

Implementation and local commits completed at `2e36e6f`. Latest user change overrides left-side add button: count and add-image action now sit together on the right, with 12px gap.

- Web node suite: 113 passed; Web and shared desktop renderer builds passed. Backend targeted suites and build passed (see Task A handoff).
- Independent review identified two issues, both fixed and re-reviewed: composed-image undo lifetime and first-line search overlay occlusion. Browser also found visible-image focus expansion moving the click target; fixed and preview/copy reverified.
- Browser verified editor media removal/save, delete-all confirmation cancellation, note save feedback, image deletion/undo and keyboard regroup/undo, real PNG clipboard, category menu geometry, search overlay, 390px dark layout, desktop/mobile upload geometry. Physical pointer drag and external Feishu/JingMe receiving apps remain user acceptance checks; no messages were sent externally.
- Production backend release command was rejected **before execution** twice because automatic permission review timed out. The allowed retry was exhausted. No backend or Preview deployment occurred. Preview deployment is deferred until the required API is live; this avoids exposing a frontend whose edit endpoint is missing.
- No push, TF, platform package or formal Web release.

## Deployment resumed successfully

User explicitly said “继续部署”. Backend `20261129T074912Z-aee2da6` and final Preview `20261129T075140Z-07053fc-web` are live. The latter includes the reported editor top-outline fix (8px space below sticky header). Public HTTPS assets, auth guards and production health verified; formal Web hash unchanged. See final acceptance evidence. Previous timeout is historical, no longer a deployment blocker.
