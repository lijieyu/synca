# Desktop scrolling capture implementation plan

**Goal:** Add vertical scrolling screenshots to the existing Mac/Windows capture tool, using automatic scrolling by default, manual takeover, pause/resume, finish and cancel.

**Approved design:** Select a region → scrolling capture → automatic scrolling and stitching → finish → preview/copy/save. Physical scrolling pauses automation but continues capture; Resume re-enables automation. Ambiguous matching or an unresponsive target pauses rather than declaring the bottom. No iOS implementation or release in this task. Baseline tag: v1.2.1-pre.

**Architecture:** A bounded, independently tested bitmap matcher/stitcher runs off the UI thread. A session controller serializes capture, scroll and stable-frame checks. Platform input bridges target the original app and detect manual input; no global key logging. The existing selection overlay hands off to a small separate control window, then a result preview. Existing single screenshots remain unchanged.

**Tech stack:** Electron, Node workers, native macOS CoreGraphics/AppKit, Windows user32, existing screenshot acquisition and clipboard/save preferences.

## Constraints and review focus
- Only vertical, single-display region; never inject into an unrelated window.
- Preserve pixels, reject ambiguous matches, bound output to 40 million pixels; never silently drop rows.
- Frozen headers/footers, repeated rows, blank regions and dynamic content must fail conservatively when uncertain.
- Physical wheel input and leaving the target pause automatic scrolling; finish/cancel stop further injection immediately.
- Local-only buffers, clear on cancel; permissions denied must leave manual capture available.
- Deep/light controls, accessible labels and keyboard finish/cancel; Mac/Windows identical actions.

## Tasks
- [x] 1. Write failing synthetic bitmap tests; implement pure matching and bounded stitching in `desktop/app/capture/scroll-stitch.cjs`; worker adapter; test and local commit.
- [x] 2. Write controller tests for pause/manual/finish/cancel, delayed capture, ambiguous/no-motion frames and limits; implement `scroll-session.cjs`; test and local commit.
- [x] 3. Add native scrolling input bridges and package build integration; compile on Mac and Windows, verify target guards and manual-input detection.
- [x] 4. Connect trusted IPC, region capture and worker lifecycle in capture main; add control/result window and existing toolbar entry; test injected-service and browser flows; local commit.
- [ ] 5. Exercise real desktop capture against synthetic scrolling content, manually/automatically, including clipboard/save and no-motion pause. Capture light/dark screenshots. Review complete diff and record evidence/remaining hardware limitations. Local commit only; do not deploy, replace installed apps or push without a release request.

## Execution ledger
- Initial decision: retain the existing checkout and dev branch as explicitly requested for 1.2.1; preserve unrelated support-draft edits. Use temporary build/test profiles, never the installed user's data.

- Tasks 1–2: committed `65783231`; synthetic bitmap and session tests passed (10 initial, now 15 including native queue and animation/height limits).
- Native bridge verification: macOS universal build passed; real wheel moved a fixture 88 logical points, ScreenCaptureKit matcher appended 176 physical rows, HID manual counter unchanged. Windows x64/ARM64 cross-compiles passed; ARM64 VM under its interactive user scrolled a disposable EDIT window 9 lines with injected events excluded from manual count. MSVC CI build remains a later release gate.
- MAS verification boundary: a standalone ad-hoc root-sandbox binary aborted in libsecinit before main; this is an invalid substitute for the signed MAS app, not evidence that CGEventPost works or fails in the shipping sandbox. Actual signed MAS runtime remains unverified.
- Rendered Electron test: stitched pixels agree with the reference except 30 RGB channel values differing by 1 (font rasterization); pause/manual takeover, save failure/retry, PNG export, clipboard contract, Escape cancel pass.

- Native bridges committed `4791787`.
- Final review: P1 wrong-window injection and P2 thin fixed-footer corruption reproduced, fixed with native pointer-window validation and dense local overlap checks. Mac/Windows native guards and footer test verified RED→GREEN.
- Final hardening: manual input during matching and renderer crash reproduced RED→GREEN; native queue and finish/cancel continue to stop pending work. Mac Dock overlay is explicitly excluded after real target diagnostics identified it.
- Ruling: macOS 13 long capture is explicitly unavailable; ordinary screenshot support remains. ScreenCaptureKit window exclusion is required to avoid baking the floating controls into a full-screen selection. Cost: older Macs cannot use this new feature yet.
- Final evidence and remaining signed-MAS/Windows packaged-runtime gates are recorded in `docs/verification/2026-12-02-scrolling-capture.md`; do not call those gates complete.

- Final verification: 38/38 affected unit tests, 6/6 toolbar platform/scaling cases, ASAR-packaged scrolling smoke, ordinary screenshot 19-behavior smoke, live Mac native scrolling/exclusion/foreign-window refusal and Windows VM native refusal pass. Task 5 release-package acceptance remains open as explicitly listed in verification; no TF/deployment in this turn.
