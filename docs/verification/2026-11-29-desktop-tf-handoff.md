# 1.2.1 desktop TF and Windows acceptance handoff

## Delivered code

- PR #137: https://github.com/lijieyu/synca/pull/137
- Merge: `2e79571dbf6d761640e81aa54d00ffcba7d99135`; dev synchronized to this merge.
- Final screenshot implementation: `9ad59ba`; subsequent `36d6dcd` changes only the Windows contract test fixture.
- Magnifier remains 122 × 122 including border. Coordinates occupy the bottom 22 px; the 120 × 98 image pane has its own center at (60,49). Image sampling, crosshair and highlighted pixel share that center without stretching pixels.
- Mac and Windows capture browser suites passed after the final geometry correction.
- Windows contract suite: 31/31 passed. Clean-checkout compatibility test: 4/4 passed. The missing generated shortcut policy was reproduced and fixed in the test fixture, not hidden by a developer's prior build.
- Exact head Windows CI: https://github.com/lijieyu/synca/actions/runs/46271466647 — x64 and ARM64 passed packaging, real UI/migration/capture and Store-only update acceptance. Common Markdown corpus check passed.

## Mini Windows VM

- Existing Windows 11 VM reused; old installations and application profile retained.
- New desktop and Start menu shortcut: `Synca 1.2.1`.
- Installed executable: `C:\Users\haer\AppData\Local\Synca-1.2.1-9ad59ba\Synca Electron-win32-arm64\Synca Electron.exe`.
- Portable ARM64 runtime was taken from the previously verified CI archive at `7a4ef31`. Electron dependencies and native-helper source have no changes from that commit. Current app was rebuilt and its entire app.asar replaced before installation.
- Runtime archive SHA-256: `4b852c2d531ba429d3b789dc8b62262d2c404f53a0990d237146f78f9f09eac9`.
- Installed app.asar SHA-256: `f2f31ae48719d2f23d6ee775a0fa24efba48d2dbe3d946ccf1d73cf823feb2b9`.
- Native helper SHA-256: `f90637a3cd1dd9ae9f68d111ed06f072cfebb5bff0b3cdd659497f9ec7c96037`.
- Both installed hashes checked inside Windows. Actual installed app launched under the existing Windows user. Registered Ctrl+Shift+A; native screen/window capture, square magnifier, annotation, real PNG clipboard readback (960 × 540 at 2× scale), overlay reuse and cancellation pixel clearing passed. Original supported clipboard content restored after testing.
- No account token or real record was written by the VM test. The app presented its login page; real-account sign-in/sync remains user acceptance.
- Evidence: `/Users/haer/Documents/ChatGPT/Synca/acceptance/1.2.1-windows-vm-20261129/` (`installed.json`, `native-check.json`, screenshots and logs).
- This is a portable test installation, not a Microsoft Store signed installation or Store certification result.

## Service and release boundary

- Backend deployed with backup/migration/health checks: `20261129T140126Z-43db9ea`. Later changes only affect capture/tests. Existing MCP verification evidence reused: `2026-11-29-mcp-parity.md`.
- Public Web remains `20261126T050231Z-f03b149`; no public Web or Store listing change in this handoff.
- Apple receipt status is recorded separately below. An archive run is not proof of upload, tester assignment or TestFlight download availability.

### Apple automatic build receipts

On the exact merge SHA, both actual Xcode Cloud archive checks are `in_progress`:

- iOS `Synca | Build for Release | Archive - iOS`: build run `44c01679-e2ef-4643-bfcf-c96b32db86b1`.
- Mac `Synca | Synca Electron Mac Internal | Archive - macOS`: build run `62d3eb1f-ca4f-402a-b8d6-0cc17bb3b182`.
- iOS was absent on the first immediate check and present on the one delayed recheck. This release does not reproduce the previous missing-trigger incident at this stage. No manual Apple build was started and no App Store Connect browser session was opened.
- Confirmed delivery stage: code merged and both automatic archives started. TestFlight install availability is not yet verified.

## User acceptance

1. Mac: use ⌥Q; Windows: use Ctrl+Shift+A. Pick a window or drag an area; the enlarged image center must match the cursor while coordinates remain in the bottom strip.
2. Resize/annotate a region, copy and paste into a chat; verify actual image contents, dimensions and annotations. Escape must cancel without replacing clipboard contents.
3. Capture a second time; check startup responsiveness and absence of old screenshot pixels. Test screen edges and multiple displays on the real device.
4. In the new desktop package, verify the accepted note/Library, image composition, viewer/copy, account menu and quiet Store upgrade behavior with a real account. Existing account data must remain intact.

## iOS inventory for the next discussion (not implemented in this handoff)

- `ScratchpadView.swift` still uses a segmented edit/preview control and TextEditor; it exposes copies/image management. WYSIWYG, inline/manual-row images and the compact timestamp/header behavior require alignment.
- `MessageListView.swift` still sends selected photos immediately. Staging text/photos before Send, edit-image management and send-button progress require alignment.
- Library records remain descending by collectedAt, and the Library scroll branch explicitly scrolls to the first/top record. New-at-bottom behavior is not yet aligned.
- Sidebar icons and Library “save to” helper remain old native UI. Search across the note and image copy/viewer details need a dedicated interaction audit before choosing changes.
- Ordinary task-list bottom scrolling already exists; validate it with delayed images/keyboard/category changes instead of assuming it is missing.
- Shared Markdown parser/resources and localization changed in this release, but these changes do not deliver the desktop interaction redesign to native iOS.
