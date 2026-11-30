# Library counts implementation plan

> Execute inline against existing dev, preserving the unrelated support draft. User approved implementation in chat; no new release branch or repeated approval.

**Goal:** Show library record counts after the selected category and right-aligned in its dropdown on Web, Electron Mac/Windows and iOS.
**Architecture:** Derive counts from the existing full synchronized message snapshot, never visible rows. Reuse category colors and count badge tokens. Native iOS uses an anchored popover for reliably aligned name/count/check columns.
**Tech Stack:** React/TypeScript, SwiftUI, existing message index.
**Spec:** Approved conversation November 30: saved records only, one composition = one record, zero categories remain selectable but all zero numbers are hidden. No task/sidebar/badge count changes. All-category badge neutral; specific categories tinted. No additional API requests.

## Review focus
- Cleared-but-collected records count; deleted records and tasks do not.
- Add/delete/category changes update totals with the same snapshot.
- Empty categories stay selectable without a zero; all-empty title has no badge.
- Long names, large counts, dark mode and large text preserve count and menu access.
- Desktop window drag exclusions, keyboard dismissal and focus remain intact.

## Tasks
- [x] Extend Web and Swift count tests for the same mixed lifecycle cases, observe failures, then implement indexed counts.
- [x] Add optional library counts to shared Web category menu; localize accessible labels in supported languages. Verify Web build and actual Electron light/dark, selection, zero hiding and mutation flows.
- [x] Add SwiftUI header badge and aligned category popover, preserving color dots inside choices and no title dot. Build native source and test isolated iPhone fixture, light/dark, large text, empty/nonempty categories.
- [x] Review diff, save verification evidence/screenshots and commit only relevant files locally. No TF, merge or production deployment in this task.
