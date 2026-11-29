# Synca Preview acceptance round 2

> **For agentic workers:** Execute approved independent domains in parallel with explicit file ownership, then integrate and request one final independent review. No per-item review loop. Reuse unaffected validation.

**Goal:** Address both latest acceptance lists, deploy Preview and provide actual screenshots after local commits.
**Architecture:** Retain React/Tiptap and shared Web/Electron front end. Use one business menu and one authenticated image viewer. Keep original Markdown storage/API compatibility. Automatic cleanup only after 30 days continuously unreferenced, with final transactional reference check.
**Tech Stack:** React, TypeScript, Tiptap, Electron, Express/SQLite.
**Spec:** User approved the two latest conversation proposals; requirements below are the binding written design.

## Global constraints
- Existing dev branch/version, local commits per independent deliverable; no new worktree, push, main merge, TF or desktop package publication.
- Preview first, using production-account API. No writes to production records/notes for tests.
- User wants faster execution: parallelize disjoint domains, one final review; test changed paths once, integrate once, do not repeat unchanged suites.
- Names remain 便笺/资料库. Native SwiftUI rollout waits Preview acceptance. Desktop Web/macOS Electron/Windows share menus and viewer.
- Preserve original images, text, authentication, quotas, recovery copies and old clients. Do not destroy offline drafts to reclaim storage.

## Task 1 — Shell and search (root)
- Persist selected area and category/library filter per account after refresh; restore only after categories loaded.
- Reproduce bottom offset on Mini/Synca category; fix actual layout/scroll-event cause. Initially/cross-scope/send follow bottom; older reader/search never forced down.
- Reclaim redundant record edit modal gap; appropriate textarea height. Category popover content-sized 140–180px, long-name title/accessibility retained.
- Note title+minute timestamp on left, image/search/sync actions right. Stable single-line timestamp while typing; only offline/error visible, no saving/saved label shifts.
- Shared record/note typography including desktop override (15px/1.8), paragraph/list spacing.
- Global note search reports N hits; editor highlights all/current with compact keyword + 1/N/up/down/close toolbar at content top-right immediately below header. Reserved clearance, no content occlusion, stable width, contextual only. Close retains caret/scroll; search navigation doesn't edit or save content.
- Regression checks: persisted area across accounts, async content/viewport resize bottom, multiple identical matches with correct position, no save or focus reset on navigation/close.
- Local commits per independent fix.

## Task 2 — Pictures (image agent)
- Pending composer images ABOVE textarea with remove x; explicit send still required.
- Record/note rows: intrinsic aspect ratio within existing maxima, compact left-aligned with gap8px (mobile6px), shrink proportionately only on overflow. No equal-width blank slots; single matches existing single-image alignment.
- Note image drop: insertion vertical line between actual displayed images, horizontal line outside whole row for new row. Suppress conflicting default cursor; atomic undo/preserve table geometry.
- Shared in-page authenticated image viewer with zoom, pan, prev/next, download, Escape/close with focus+scroll restoration, suitable mobile controls. No external tab. Reuse existing authenticated image load; errors/expired/logged-out safely handled.
- Own image-related files, InputBar.tsx/ComposerImages.css, MarkdownEditor.tsx drag-only changes and MarkdownEditor.css. Do not edit MessageListView, Scratchpad, MessageSearch, SettingsPanel, locales, backend, desktop. MessageBubble integration only after coordinate with root.
- Targeted geometry, viewer lifecycle/gallery/failed load/close tests; synthetic browser final integration handled root. Report locale additions instead of editing JSON. Commit via root serialization.

## Task 3 — Menu and shortcut rollback (menu agent)
- One frontend business context menu in Web/macOS Electron/Windows; horizontal category submenu with pointer travel, keyboard arrows/Escape, fit to viewport and no accidental dismissal. Native OS/system input menus remain outside business scope.
- Remove new customizable app shortcut settings/persistence/recording bridge; fixed original platform Cmd/Ctrl+F/R/settings/clear behavior restored including Web. No old customized prefs silently kept active.
- Existing screenshot capability remains; remove customization if introduced by this acceptance batch, preserve prior screenshot settings/registration.
- Own RecordContextMenu.*, utils/recordContextMenu, shortcut helpers/hooks/settings components, SettingsPanel, desktop files/patch. Do not edit MessageBubble or locales; hand root exact hook integration needed. Shared index/css and root shell files remain root-owned.
- Prove fixed shortcuts, IME/modal guards, desktop menu command single dispatch and native attachment actions still reachable from frontend menu.
- Local commits serialized by root.

## Task 4 — Automatic note upload reclamation (storage agent)
- Remove unused-image settings UI. No exposed manual cleanup concepts or controls.
- True residue: upload succeeds but note never references; image removed/undone. Start 30-day grace on first observed unreferenced state, NOT old created_at. Any live record/note/recovery reference cancels countdown. Transactionally recheck at purge; collected/completed/encoded refs count; composed attachments excluded.
- Protect uploads in progress, uncertain/local unsynced/retry paths and old-client assets; don't immediately purge existing unreferenced historical uploads. Evaluate offline recovery boundary explicitly, use existing retention protection where possible. Main note must never be overwritten on missing asset failures.
- Own backend files/tests, ScratchpadSettings.tsx only. Preserve recovery-copy access. Do not edit locales/api/client/other frontend files; unused compatible API helpers may remain until root removes safely. No live database operations.
- Test thirty-day boundary, never-referenced old upload initialization, re-reference/copy/record protection, migration/re-run, safe cleanup retries. Local commit serialized root.

## Review focus and acceptance
- All read/edit state persistence remains account-isolated.
- Gallery authenticated blobs and abort/revoke lifetime; no stale cross-account image.
- Search decoration does not modify Markdown or steal ongoing input.
- Bottom alignment survives images/font/layout growth without overriding intentional upward scrolling.
- Auto cleanup must not turn hidden recovery/legacy references into broken content.

- [x] Implement and locally commit four domains with targeted tests.
- [x] Integrate translations, shared interfaces, desktop patch; single Web/backend/desktop build and affected suite.
- [x] One final independent review, one grouped fixes pass if needed.
- [x] Deploy necessary backend plus Preview with DB backup and production-Web checksum guard.
- [ ] Actual browser verification, screenshot artifacts, concise acceptance handoff.

Delivery status: Preview frontend deployed; backend activation blocked by automatic approval review because it changes production. Browser evidence captured for navigation, search, viewer, menus and modal. Browser tool disconnect prevented remaining upload/drag/narrow/dark reruns; no claim of complete device regression. See docs/verification/2026-11-29-acceptance-round2.md.

User subsequently explicitly approved production backend deployment. Release 20261129T061925Z-658dacc activated; backup integrity, additive migration, complete 30-day grace and unchanged production Web verified.
