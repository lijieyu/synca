# iOS 1.2.1 parity implementation and audit

Baseline: dev 5341331. User authorizes existing agreed capabilities, local commit per item, no release in this task. Actual parity source is Web/Electron, not shared native macOS. Native shared changes must continue building for macOS.

## Product review

Interaction classes: navigation, input/editing, loading, feedback, selection, search.
KANO: reliable cross-device reading/editing and preserving data are basic expectations (M); consistent efficient composition and finding content are performance expectations (O). This is based on explicit feedback, not claimed research. Restore approved behavior now, avoid extra modes or category systems. Added scrim dismissal is a small navigation improvement with low complexity; keep tap/close/VoiceOver escape alternatives and horizontal direction locking.

Use Notes-like direct editing and Photos-like native photo selection/preview, Settings-like account navigation. Keep native hit targets >=44pt, Dynamic Type, VoiceOver, dark/light and localized long strings. Do not mechanically copy desktop pixel sizes/hover behavior. Gesture guidance: https://developer.apple.com/design/human-interface-guidelines/gestures and https://developer.apple.com/design/human-interface-guidelines/accessibility .

## Verified audit / scope

| Area | Current native iOS gap | Action |
|---|---|---|
| Navigation | old 草稿本/收藏 names and doc/bookmark icons; drawer order differs | align 便笺/资料库, paper-pen/lock, All first; preserve native layout/selected traits |
| Drawer | drag attached only to panel; scrim tap only | enable left drag across scrim, retain tap and vertical scrolling |
| Feed | library descending + explicit scroll-to-top; initial/category bottom relies on timed single pass | chronological library, robust layout-driven bottom alignment; preserve search/user reading |
| Selection | main area per-account persisted; library filter memory-only | persist library filter per account and validate removed categories |
| Record composition | select/paste sends images immediately individually | stage up to 12, remove, send one text+images record; preserve drafts and destination |
| Transfer | progress adds a separate row | ring/percent in send control; cancel in existing tools; failure retains draft |
| Record editing | raw Markdown only; no image edits; empty save disabled | atomic composition editing, add/remove/reorder, empty save confirms delete |
| Record display | each inline image separate, six-line text collapse, copy leaks references | shared image sizing/rows, pure-image never collapsed, mixed/text thresholds adapted to narrow viewport, copy text/binary rules |
| Preview/cache | legacy single image supported; inline images not connected | reuse authenticated cache and native viewer for composed images; explicit copy |
| Library | own plain picker, redundant destination label, no visible move feedback | colored compact native Menu, remove redundant label, success toast |
| Note | raw TextEditor + preview mode, extra controls, images append at end | local reusable Web editor core + native shell (user confirmed 2026-11-30); no remote website |
| Note sync | 5s full fetch, no baseline merge/IME coordination, changing save labels | version-based sync, durable baseline/ack handling, IME gate, minute timestamp, delayed transient error |
| Note image UX | no rows/drag/individual reference editing; manual asset cleanup | shared Markdown image rows, touch handles and accessible move alternatives, preview/copy/trash, automatic cleanup |
| Search | records/library only | include note, source badge, hit navigation overlay and positioning |
| Account/update | no plan shortcut; homepage update banner/manual check | native plan entry; store arrow and compact About state, no banner/check button |
| Keyboard | iPad excludes search/sync bindings | fixed shortcuts, context guards; no customization |

Already present: library excluded from todo counts; per-user selected main area; library search jump; existing image cache/viewer; native account/settings features. Platform exclusions: desktop global screenshot, window handling, Windows install/update infrastructure. Long screenshot remains deferred.

## Execution tasks and ownership

1. Root: drawer gesture regression RED/GREEN, local commit. Tests: existing opening/vertical lock plus scrim long/short drag and tap.
2. Root: reproduce category/library bottom issue with long/image fixtures; layout-driven fix, no repeated blind delays; local commit. Test short feed top, category switch final record/footer fully visible, library chronology, user scroll not snapped, search unaffected.
3. Record implementer: composed model/API/send/edit and record renderer/preview/copy, isolated files; tests for compatibility, mutation concurrency, failure retention, layout/copy. Root integrates MessageListView composer. Separate local commits for data, display, editor/composer after verification.
4. Note implementer: local editor bundle/bridge and ScratchpadView/model/store only; preserve Markdown and old draft compatibility, secure native resource bridge, IME/selection/undo, sync conflicts/offline. Tests shared fixtures, stale ack/account change, images/search and bridge boundaries. No simulator concurrently; root runs UI.
5. Root: navigation/library UX/locales/account/update/keyboard and note global search integration; commit separate items.
6. Whole native builds, existing and new unit/regression suites, one phone/iPad simulator at a time. Capture actual light/dark/large-type views, run unified Markdown sample. Fresh review and fixes, local commits. No TF, push, production or Preview deployment requested.

## Decisions

- User confirmed local reuse of existing editor core; native picker/save/viewer, not embedding Preview.
- Mobile default: simple tap previews; long press drag handle for reordering, accessible move controls. Vertical image/body scroll must not start drag accidentally.
- Mobile density follows relative image/text collapse rule and available width; do not use desktop 450px blindly. Preserve single-image moderate size.
- Unknown Markdown and old records/drafts must round-trip without destructive rewriting; no backend migration.

## Completion evidence

Implementation complete and locally committed by item. See `docs/verification/2026-11-30-ios-parity.md` for the verified scope, RED/GREEN regressions, actual native editor/composer tests, build evidence, screenshot paths and remaining physical-device acceptance. No push, TF or production deployment performed.
