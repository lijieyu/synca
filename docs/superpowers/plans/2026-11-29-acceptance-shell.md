# Acceptance shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Deliver the agreed foundational Web acceptance improvements before the editor and media changes.
**Architecture:** Preserve the existing shared React Web/Electron frontend and API. Reuse modal/toast/category menu styling; add only a browser record menu adapter. Keep native packaging and production Web untouched until user acceptance.
**Tech Stack:** React, TypeScript, existing CSS and node tests.
**Spec:** docs/1.2.1-acceptance-followup-2026-11-29.md

## Global Constraints

- Current Synca 1.2.1 dev branch in /Users/haer/Projects/synca, no new worktree/branch.
- Chinese names: 资料库 and 便笺. Lock-style collection icon; paper-and-pen scratch icon.
- Web Preview first. No push, merge, native packaging or production deployment in this task.
- Preserve user data, existing category system, account/session boundaries and accessibility.
- User authorized direct implementation without another prototype/approval stop.
- Commit completed independent requirements locally; stage only owned files.

## Review Focus

- Search result navigation must not get overridden by automatic bottom scrolling.
- Background updates while reading older messages must preserve position.
- Browser record menu must preserve selected text/link operations and keyboard navigation.
- Collections have no completion counts/actions and no move-back action.
- New names and selected backgrounds must work in both color schemes and long labels.

### Task 1: Foundational shell improvements

**Files:**
- Modify: web/src/components/MessageListView.tsx, MessageBubble.tsx, MessageTextEditor.tsx, web/src/utils/collections.ts, web/src/calm.css, web/src/DesktopDesign.css and corresponding locale files.
- Create if needed: web/src/components/RecordContextMenu.tsx and CSS, focused scroll/menu utilities.
- Test: web/tests/collections.test.ts and meaningful behavior tests for menu/scroll helpers.

**Interfaces:** Preserve Scratchpad's existing account prop for later task. A subsequent editor task will add header timestamp/image control via an explicit header slot/callback; do not implement it now. Preserve InputBar props. Browser record menu takes existing RecordMenuOptions and returns existing action IDs (or use equivalent small adapter), leaving Electron native menu intact.

- [ ] Read actual components, CSS cascade, locales, existing tests and repo instructions.
- [ ] Add failing behavior coverage for chronological collectedAt ordering and scope/scroll behavior, including search override and user-scrolled-up background refresh. Do not write source-string tests that only mirror code.
- [ ] Implement oldest-to-newest collection ordering; initial/scope change and local send reach bottom after render, including delayed image layout. Background changes only keep bottom if already there; search reveal wins.
- [ ] Implement Web record context menu with existing edit/copy/link/category/collect/delete semantics. Reuse modal confirmation; ensure Escape, focus return, keyboard context menu and text selection work. Exclude unsupported local filesystem commands instead of fake actions.
- [ ] Add successful collection toast, with meaningful error behavior and no move-back option.
- [ ] Rename visible Chinese collection/scratchpad strings to 资料库/便笺; keep other locales semantically coherent. Change icons. Fix top-level alignment and selected backgrounds independent of category color variables. Do not alter actual category colors.
- [ ] Put collection color-aware category dropdown in title bar; show selected category/全部分类 only, no 选择分类 or 存入 label. Pending/completed counts inline with ordinary heading; responsive narrow fallback. Shrink record category selection popover (roughly 220px desktop, bounded viewport) preserving long-name usability.
- [ ] Remove visible 文本内容 label while retaining accessible editor name. Replace application-owned browser confirm/alert calls in touched flows; do not remove protective system beforeunload behavior.
- [ ] Run affected tests then existing Web test suite and production build once; report named pre-existing failures. Inspect diffs and commit independently testable chunks.
- [ ] Write implementation report with commits, tests, limits and remaining integration needs.
