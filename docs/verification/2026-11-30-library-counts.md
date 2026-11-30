# Library category counts — 2026-11-30

## Approved behavior
- Web, Electron Mac/Windows and iOS: selected category has a saved-record count badge; neutral for all categories, tinted for a category.
- Dropdown quantities align on the right independently of selection checks. Zero is hidden in both places; empty categories remain selectable.
- Count the full synchronized library snapshot, not visible rows. Completed-but-collected records count. Deleted records and tasks do not. A composition with multiple images counts once.
- No API, database, task badge, retention, or MCP contract changes. Counts follow the existing snapshot updates and do not add network requests.

## Implementation / review
- Web: optional count data in the existing shared category menu, preserving ordinary record assignment behavior and desktop no-drag area.
- Swift: cached library totals/per-category counts in MessageListIndex, surfaced through SyncManager; aligned SwiftUI popover and header badge.
- Counts use localized saved-record labels (not pending-task labels), supported Chinese/Traditional Chinese/English strings and selected traits.
- Independent review caught the existing compact-popover fallback's fixed 220pt iOS 16.0–16.3 height. The library now supplies its matching content height, preserving other callers.
- Review also caught automatic system dark-mode tint; browser verification now asserts it matches explicit dark mode.
- UI testing exposed an extra accessibility wrapper: removed it so the menu rows retain button semantics and their own spoken labels.
- Visual inspection at maximum accessibility text found badge background over-expansion. Library toolbar badge is capped at 28pt minimum geometry, with its text capped at XXXL to respect the fixed system toolbar; full value remains available to VoiceOver.

## Evidence
- Web collections tests: 6 passed. New test first failed with missing libraryCounts export, then passed; tests cover mixed areas, cleared collected rows, tombstones, composition identity, empty list and category reassignment/deletion.
- Native message/index suite: passed including new library lifecycle assertions and existing 10,000-row/task/sync/composition regressions. New assertions initially failed on missing index fields.
- Web production build: passed (existing chunk-size advisory remains).
- Real Electron fixture: Mac window styles, Windows window styles and Web × light/dark passed. Count alignment, zero hiding with category selection, keyboard dismissal/focus and no-drag hit testing verified. Sending a saved record updates count 1→2; moving it to another category changes per-category counts while total stays 2. System-dark tint verified.
- Windows styles were exercised in Electron on Mac; no claim of a new Windows VM/package test.
- iOS isolated fixture: no production credentials or network. Light/dark tests passed; maximum accessibility text with a long category passed after correcting a test-only scroll target (the first ScrollView was the hidden drawer). Final geometry-adjusted run passed all three UI tests (0 failures), including light, dark and maximum accessibility text. Screenshots visually checked.
- Only the existing iPhone 17 simulator was used; shut down after final capture. iOS 16 fallback is code-reviewed, not claimed runtime-tested.

## Artifacts
- Desktop: `/Users/haer/Documents/ChatGPT/Synca/acceptance/library-counts-20261130/desktop/`
- iOS: `/Users/haer/Documents/ChatGPT/Synca/acceptance/library-counts-20261130/ios/`
- Logs: `/tmp/synca-library-electron-final.log`, `/tmp/synca-library-native-tests.log`, `/tmp/synca-library-web-final.log`, `/tmp/synca-library-ios-final.log`.
- No TestFlight build, merge, production deployment or installed-app replacement in this task. Preview frontend deployment is recorded separately after local commit.
