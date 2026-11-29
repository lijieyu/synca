# Screenshot interaction polish

Approved scope: shared Mac/Windows capture, shortcut row instead of separate capture panel, macOS Option+Q, compact five-icon toolbar, contextual rectangle controls, physical-pixel dimensions and drag/resize magnifier. Preserve selection, copy/save/retry/cancel and existing security checks. No Web capture, new annotation tools, iOS or publishing.

KANO: precise selection, clear dimensions and responsive feedback are expected quality (O); reliable copy/cancel is basic (M). Based on direct user feedback, not survey data. Implement now within existing capture surface; avoid extra modes and controls.

1. Add renderer behavior tests (toolbar, Retina dimensions, magnifier, shortcuts, output pixels), demonstrate failures.
2. Move settings row and set Mac default/migrate old default, preserving custom bindings.
3. Separate static pixels from interactive canvas, frame-schedule updates, add compact toolbar and magnifier.
4. Reuse hidden overlay windows, prepare displays concurrently, wait for decoded frames, clear pixels on finish; retain trusted IPC and platform fullscreen behavior.
5. Run focused unit/browser/native Electron tests; inspect screenshots and measure fixture cold/warm timing. Fresh independent review, fix important findings, local commits and verification report.

Review focus: stale pixels across reuse; cancel during preparation; multi-display ready ordering; renderer/IPC trust; pixel ratio; annotation alignment after move; clipboard failure/retry and save cancellation. Windows native execution may require a Windows host; don't describe shared renderer tests as native Windows proof.

Ruling: keep Windows Ctrl+Shift+A; only macOS shortcut change was specified. Keep screenshot-only customization and preserve user custom bindings.

## Execution ledger

- Renderer behavior test RED: old toolbar had 6 buttons instead of 5. Implemented compact toolbar, magnifier and split rendering; both platform configurations GREEN.
- Shortcut/settings done: old-default migration tested, custom binding retained, all 6 platform/theme cases GREEN. Existing general shortcut customization remains disabled.
- Lifecycle done: pooled hidden windows, concurrent preparation, frame readiness IDs and pixel clearing. Native Mac Electron PNG clipboard/readback, save/cancel/retry and reuse passed.
- Final review: independent read-only reviewer reported hidden marks outside display, retained magnifier pixels and malformed CSP none directives. Each reproduced by regression assertions before fixing; both platform UI suites GREEN after fixes. No deferred minors.
- Test fixture correction: keyboard smoke now returns deletion tombstones for incremental sync; original keyboard/menu flow passes without business-code change.
- Ruling retained: Windows Ctrl+Shift+A stays unchanged because only macOS Option+Q was requested. Cost: platform modifiers differ; interaction and toolbar are shared.
- Verification details and native Windows coverage limits: docs/verification/2026-11-29-capture-polish.md.
