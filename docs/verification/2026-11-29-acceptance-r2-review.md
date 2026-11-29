# Acceptance round 2 — independent final review

Reviewed baseline `894c9b7` through HEAD `ecad791cd7498d84294a1aa4637cf1ff092544ce`, including current uncommitted root search, bottom-follow, typography, modal and category changes. Review was read-only except this requested report; no commits, browser, production data or broad test reruns. Read the round 2 plan and image/menu/storage reports. Root may update these files concurrently; the line numbers below describe the inspected snapshot.

## Assessment

No confirmed P0/P1 authentication or image-loss defect found in the reviewed change. Three actionable P2 interaction/acceptance defects remain in the inspected snapshot. Fix these in the planned grouped pass. This is not a claim that the full release is verified: root owns integrated build, real Preview screenshots and delivery.

## Important findings

### P2 — Preserve the actual query rather than treating merged highlight text as the search term

`web/src/components/MessageSearch.tsx:90-91`

`noteTerm` is extracted from the first preview highlight range. Existing `searchMatchRanges` deliberately merges touching ranges for display, so its first range need not represent one occurrence. For a note `查找查找 查找` and query `查找`, the first highlight is `查找查找`; the new count reports 1 and opening the note navigates 1/1 instead of the three matches. Other search-normalization/phonetic matches can also be narrowed to just the spelling in the first preview. Keep the search request separate from display highlight ranges and use consistent occurrence semantics for global count and editor navigation, preserving supported phonetic lookup.

Targeted execution of current helpers returned:

```json
{"text":"查找查找 查找","query":"查找","ranges":[{"start":0,"end":4},{"start":5,"end":7}],"noteTerm":"查找查找","reported":1,"expected":3}
```

Root acknowledged and is fixing this.

### P2 — Include visible literal blocks in note match navigation

`web/src/markdown/editorSearch.ts:9-18`

`findEditorMatches` only processes textblocks. The existing editor deliberately represents HTML/unsupported preserved blocks as visible `rawBlock` atoms. Global note search indexes this content, but editor search silently ignores it. For `<div>hello hello</div>`, global search counts two `hello` occurrences while the editor opens at 0/0 and cannot locate either. Preserve safe literal rendering and add corresponding decorations/navigation for visible preserved blocks (with the same count model in global search).

Targeted current-schema execution confirmed:

```json
{"document":{"type":"doc","content":[{"type":"rawBlock","attrs":{"source":"<div>hello hello</div>"}}]},"matches":[]}
```

### P2 — Scroll keyboard-focused menu entries within the panel

`web/src/components/RecordContextMenu.tsx:32-35`

Every submenu selection and Arrow/Home/End transition uses `focus({preventScroll:true})`; there is no compensating panel scrolling anywhere in this component. Both panels have bounded height and `overflow:auto`. With enough categories (or a short viewport), End/Down or opening on a currently selected category below the fold focuses an invisible entry, making keyboard selection ambiguous. Scroll the focused item only enough to expose it within its menu panel, without scrolling the page or dismissing the menu. The existing menu report claims this behavior, but the inspected implementation does not provide it.

## Root-discovered issue acknowledged during this review

Root separately reproduced a search metadata transaction causing StarterKit's trailing-node append at a table-ending note, changing content/timestamp. Root is investigating with a real Editor integration test. The existing isolated Plugin/EditorState search test cannot prove absence of append transactions from the actual extension stack. This report does not count that as an independently discovered fourth finding, and does not treat search purity as verified until root resolves it.

## Reviewed safeguards and evidence boundaries

- Automatic image cleanup starts its own 30-day observation window, ignores historical creation age, resets on server-observed references/access/retry, excludes composed attachments, and rechecks recovery/live references transactionally before physical purge. Existing tests exercise release-to-purge recovery and unlink retry. No independent data-loss issue found. Indefinitely disconnected local-only drafts remain an explicitly documented product boundary, not a newly hidden guarantee.
- Viewer checks token on asynchronous completion, aborts pending loads on close, revokes owned URLs, handles expiry/session reset, and restores background inert/focus/scroll state. No confirmed cross-account viewer leak found.
- Shared business menu/native attachment split retains explicit attachment-action validation. Fixed shortcuts consume guarded Web chords and new desktop dispatch avoids accelerator duplication.
- Navigation is restored only after category loading and persisted per account. Note instance remains keyed by user ID.
- Search decoration plugin itself uses metadata rather than selection/document writes; the actual full-editor append-transaction concern above still needs the root fix.
- Bottom-follow code distinguishes explicit upward interaction from resize/anchoring, observes both viewport and content, and suppresses following during search. Root reports real gap 0.5 px after category navigation, note/library refresh restore, and viewer/gallery/zoom/Escape passing. This reviewer did not independently rerun browser checks.
- No broad test suites rerun; only the two isolated helper/schema reproductions above were executed. Existing targeted passing suites in the agent reports remain the validation basis until root's integrated build and grouped fixes checks complete.

## Resolution by integration owner

- Adjacent matches: query is passed unchanged; individual ranges share global normalization/pinyin semantics, preserving adjacent occurrences. Regression tests cover Chinese adjacent repeats, pinyin and accent normalization.
- Literal blocks: atom decorations now participate in count/navigation, including raw blocks and owned-image captions. Multiple occurrences within one preserved atom highlight the whole preserved block.
- Long menus: focusItem scrolls only its own menu panel to expose the target.
- Search purity: guarded trailing-node extension appends only after document edits; search metadata explicitly skips trailing insertion. The actual trailing-node plugin regression on a table-ended document passes; browser search, next and close retained 08:00 timestamp and editor focus.
