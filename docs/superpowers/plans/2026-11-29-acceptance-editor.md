# WYSIWYG scratchpad Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A single directly editable Markdown-backed 便笺 with image rows, shared styling, search and truthful minute-level saved time.
**Architecture:** Tiptap/ProseMirror owns editing transactions, selection, composition and history. The existing shared Markdown parser remains the reading contract; a tested adapter maps it to editor JSON and serializes through mdast-util-to-markdown. Existing Markdown remains persisted, not HTML or a proprietary JSON-only document. An image-only paragraph serializes one image row, separated from text by blank lines. Unsupported raw content remains literal, never executable HTML.
**Tech Stack:** React/Tiptap 3, existing CommonMark/GFM parser, mdast serializer, existing revision-based scratch APIs.
**Spec:** docs/1.2.1-acceptance-followup-2026-11-29.md

## Global Constraints

- Current 1.2.1 dev; Web Preview first, no native distribution before acceptance.
- User opted out of prototype/extra approval and authorized implementation.
- Header image button and last successful server-save timestamp, minute precision; update only after acknowledgment. Offline/dirty/error must remain evident.
- No edit/preview modes, attachment inventory UI, or daily conflict-copy button.
- Same semantic corpus and body styling as records, safe owned-image resolution only.
- Preserve offline drafts/account isolation and concurrent edits; no silent overwrite.

## Review Focus

- Shared corpus round-trip must retain visible text, structure, tables, tasks, code, links and literal unsupported markup.
- Composition and in-flight saves must not overwrite newer typing or move the caret on each keystroke.
- Image grouping survives serialize/load, changes undo, stale async upload never inserts into another account.
- Remote revisions do not reset focused editor history/selection unnecessarily.
- Search indexes the one page and navigates to its match, rather than pretending it is a task.

### Task 1: Markdown editor bridge and editing surface
**Files:** web/src/markdown/editorDocument.ts; web/src/components/MarkdownEditor.tsx and CSS; web/tests/markdown-editor.test.ts; package manifests.
**Interfaces:** markdownToEditor(source:string): JSONContent; editorToMarkdown(doc:JSONContent): string; MarkdownEditor props value,onChange,onImages,onImagePreview,images,disabled and an imperative insertImages handle. Safe image IDs remain synca-image UUIDs.
- [ ] Add failing corpus and image-row roundtrip tests; raw HTML stays literal, dangerous links never execute, empty/escaped/long text does not vanish.
- [ ] Install pinned Tiptap core/react/pm/starter-kit/task-list/task-item/table and serializer dependencies; avoid the beta Markdown extension and a second parser.
- [ ] Implement pure adapter and tests; preserve unknown/source blocks visibly instead of dropping them.
- [ ] Implement real editor with native composition/history/input rules, Markdown paste, editable tables/tasks, and owned image node views. An image row contains image nodes only; horizontal drop inserts into row, vertical drop creates/reorders rows; show drop target and equal columns. Reuse protected-image preview path.
- [ ] Shared record body typography, image sizing, dark mode/focus/keyboard access. Upload/paste at captured selection; no toolbar mode switching.
- [ ] Validate real editor behavior in a local fixture plus corpus tests; local commit.

### Task 2: Scratchpad integration, timestamp and search
**Files:** web/src/components/Scratchpad.tsx, MessageListView.tsx (after shell task), MessageSearch.tsx, web/src/utils/scratchpad.ts, focused tests and locales.
**Interfaces:** Scratchpad exposes header content via onHeaderChange ReactNode callback; search receives an explicit scratch document/result type, not a fake task. Existing save endpoint and revision contract preserved.
- [ ] Add tests: accepted save retains newer content, advances confirmed timestamp; local/remote non-overlap merge preserves both; overlap never overwrites either.
- [ ] Replace textarea/preview and inventory controls with editor; portal/header callback places upload button and timestamp in page header. Sync only changes editor content for genuine remote changes, not every local acknowledgment.
- [ ] Remove routine copy UI. Merge disjoint edits from known base; retain server recovery copy on overlap and show concise human-readable resolution only when needed via existing Modal, never browser confirm.
- [ ] Add scratch content to global search and reveal matching text on opening; refresh document on search without mutating it.
- [ ] Affected tests, Web suite/build and real browser fixture with composition/undo/image/save checks; commit.
