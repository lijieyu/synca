# Desktop scrolling capture — implementation and verification

Baseline: annotated tag `v1.2.1-pre`, pointing to `0da19c427bfe8a0a8debd9da001473e9b5c4f18e`. Feature developed on existing `dev`; installed apps, production Web and TestFlight were not changed.

## Implemented

- Existing screenshot shortcut/selection → long screenshot toolbar icon (unannotated region).
- Automatic downward scrolling, pause/resume, physical wheel takeover, finish, cancel.
- Bounded worker-based pixel stitching (40 million pixels / 60,000 rows); ambiguous matches, changing content and stationary pages pause conservatively. No automatic claim that the bottom has been reached.
- Neutral light/dark controls and preview, English/Simplified/Traditional Chinese. PNG copy/save uses existing screenshot save-directory preferences; failed save retains preview.
- Original target/foreground/cursor window guards. Ignore Dock's non-interactive full-display overlay on Mac. Native helpers exclude injected wheel events from manual takeover. Native command requests are serialized.
- Closing/crashing/unresponsive controls stop the session and terminate native helper/worker. No network/upload or persistent capture cache.

## Confirmed evidence

- 38 affected Node tests pass: existing screenshot geometry/permissions/export/preferences plus new stitching, serial input, pause/finish/manual races, animation/size bounds and fixed-footer corruption regression.
- Browser screenshot-toolbar regression: macOS/Windows at 1×, 1.25×, 2× — six cases pass. Existing tools remain visible while annotating; nine icon buttons including scrolling capture.
- Electron smoke (`desktop/scroll-capture.smoke.mjs`): ASAR-packaged capture code, actual Chromium-rendered document, worker/IPC/preview, synthetic scroll driver. Result 960 × 1960 versus contiguous reference: 30 channel values differ by one level, with no row loss/duplication. Pause, manual takeover, save failure/retry, PNG export, clipboard item contract, Escape and renderer-crash cleanup pass. Clipboard is intercepted in this test; no claim of real clipboard readback from it.
- macOS native (`desktop/scroll-native.smoke.mjs`): universal native helper/addon compile; actual native wheel moves local fixture 88 logical points, ScreenCaptureKit matching appends 176 physical rows (1000 × 800 frame → height 976). Self-injected wheel leaves HID manual counter unchanged. A second window under the pointer causes injection refusal. ScreenCaptureKit excludes an overlapping control window and reveals the unchanged underlying pixels rather than a black block. Test uses a disposable non-sandboxed Electron process.
- Windows native: x64 and ARM64 strict cross-compiles succeed. ARM64 helper executed in the existing Windows 11 VM's interactive session against `windows-scroll-input.smoke.cpp`: EDIT control advances 9 rows; injected wheel count remains zero; pointer over another window returns `ok:false, valid:false`. No installed Synca replacement.
- Ordinary screenshot Electron regression passes 19 behaviors, including real system PNG clipboard readback, native annotation export, save retry and overlay reuse (25–42 ms readiness in the injected-source fixture, not a claimed live desktop latency).
- Screenshots and exported PNG: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-长截图/`.

## Initial release/acceptance boundaries — updated by signed runtime evidence below

- Actual signed Mac App Store sandbox execution is not tested. A standalone ad-hoc root-sandbox helper probe trapped in `libsecinit` before main; that probe is not equivalent to the signed MAS app and proves neither permission nor denial of event posting. Verify the shipped app identity/permission path in the next TF before release.
- Physical trackpad/mouse takeover still needs human-device acceptance. Native injected-event exclusion is checked; the renderer smoke simulates the physical counter change.
- Windows real native input is verified, but live DesktopCapturer exclusion of the control window and a full packaged MSVC-built screenshot session remain a Windows acceptance gate. x64 is compiled, not run on a separate x64 machine.
- New long capture currently requires macOS 14+ for ScreenCaptureKit window exclusion. macOS 13 retains ordinary screenshots and receives an explicit unsupported-version message for long capture.
- Sticky headers/footers or animated/repeated content are conservatively rejected; crop to the scrollable content. This first version does not remove fixed elements, stitch horizontally or edit annotations on the final long image.

## Acceptance actions

1. Select a scrollable content region, click long screenshot: it scrolls downward and grows the captured-height count.
2. Pause or physically scroll: automation stops; slowly scrolling still adds content. Resume restores automation.
3. Move onto another window or leave the selection: no wheel injection into that window.
4. Finish midway, inspect row continuity, copy or save PNG. Cancelling a save leaves the preview; a successful save remembers its directory.
5. Reach the bottom or encounter a sticky footer: stop/pause feedback, not a silently corrupted join. Cancel closes all capture controls.

## Installed MAS failure investigation (2026-12-02)

User reports immediate `Move back to the selected window to continue` after starting against a browser; no successful installed capture. Prior successes above were a non-sandboxed Electron document and Windows EDIT control, not a signed MAS-to-browser flow.

- System TCC log for installed `/Applications/Synca.app` 1.2.1 (118.1), responsible PID 7517, helper PID 7767: request `7767.36` at 01:22:40 is `kTCCServicePostEvent`, result `authValue=1, authReason=5` (denied). This is actual user-session evidence, not a fresh successful reproduction.
- Native `resume` only activates/warps to the selection when event posting is allowed. With posting denied, the pointer can remain on the toolbar outside the selection. `ScrollSession.step` previously tested `valid` first and replaced the actual permission failure with the target warning indefinitely.
- Regression added for `allowed:false, valid:false`, including recovery of manual capture once the pointer returns. Failed before the fix, passes afterwards. 18 scrolling tests and six toolbar/browser scaling cases pass.
- Replaced the long-capture toolbar glyph with rounded page outline/text strokes and an external downward arrow.
- Superseded interpretation: the archived sandbox guide was previously used to infer event posting was categorically unavailable in MAS. This inference was incorrect: Apple DTS explicitly confirms a sandbox-compatible PostEvent privilege in https://developer.apple.com/forums/thread/789896 (June/October 2025). See the research addendum below. The denial above establishes missing access, not platform impossibility.
- Automatic scrolling remains the required Mac product behavior. The diagnostic fix alone does NOT make signed MAS automatic scrolling work. No replacement/TF/production release of this fix yet.

## Automatic scrolling feasibility correction (2026-12-02)

### Primary evidence and identified implementation gap

- Apple DTS thread 789896 explicitly distinguishes PostEvent from full Accessibility. CGEvent.post is sandbox-compatible with its own permission, shown under Accessibility in System Settings. The engineer specifies CGPreflightPostEventAccess and CGRequestPostEventAccess for checking/requesting it. Full AXUIElement access is a different capability.
- Current `desktop/native/scroll-input.m` only calls CGPreflightPostEventAccess. When false it prevents resume and event posting, and never calls CGRequestPostEventAccess. Therefore the system's implicit first-event permission prompt cannot occur either. Opening System Settings alone is not an implemented permission-request flow.
- Public source corroboration: Murmur commit `6ae112f8ecd0f37f93b1002eeeee1c753601383f`, `Sources/Murmur/TextPaster.swift`, explicitly checks/requests PostEvent then posts events; `Murmur.entitlements` enables app-sandbox and `build-mas.sh` uses these entitlements. This is source evidence, not proof of successful Store review or scroll-wheel execution.
- Automatic wheel examples: OpenSS commit `d0a427af12cfeedc6e3533a37e621bb04cfcfd44`, `Sources/OpenSS/Capture.swift`; SnapScreen commit `045a81e9fe4f6b3734afc6398413c933151d5d67`, `Sources/cduyzhShot/ScrollCapture/ScrollCaptureManager.swift`. Both generate pixel wheel CGEvents, wait for rendering, capture and stitch. Do not copy their AX permission gates or infer MAS compatibility from standalone builds.

### Selected route and verification gate

1. Keep automatic scrolling inside the signed Synca MAS app. Explicitly request PostEvent on user initiation; do not request at application launch or repeatedly in the capture loop.
2. Separate permission acquisition from the timed capture helper protocol. System permission interaction can exceed the helper's two-second timeout. Resume only after rechecking access; recreate the helper if necessary and retain clear permission/target diagnoses.
3. Compare the current inherited helper with a main-process native bridge under the same stable app identity, using actual signed sandbox builds. Do not assume subprocess permission identity or switching event taps fixes anything.
4. Require visible movement in a real browser, plus a stitched exported image with continuous row markers; test pause, early finish, permission refusal/recovery, restart, and switching windows. Existing nonsandbox fixtures do not satisfy this gate.
5. Keep manual takeover optional. An external helper/distribution is a contingency only if the supported in-app route fails verified tests; it is not needed based on current evidence.

### Competitor artifact boundary

- Official ShotScreen download redirects to `https://git.plet.i234.me/Nick/shotscreen/releases/download/v2.0.15/ShotScreen-2.0.15.dmg`.
- Downloaded DMG SHA-256: `0b028e827b20430f31a2dc246454cb298adeb7688ba9cdf85af287ff8b01ac76`; version 2.0.15, identifier com.shotscreen.app. Mounted read-only; not installed or executed.
- Ordinary `nm -u` reports CGEventCreateScrollWheelEvent2, CGEventPost, CGEventPostToPid and AX imports. Imports alone do not establish which path scrolling uses. This direct-distribution artifact cannot establish the MAS package's entitlements or behavior.
- REA CLI `inspect-macho` completed successfully: evidence `ev_445e7434208568a11247c2856f00077b013ee146318652186070777a5bd04816`, executable SHA-256 `6f8d214f0631e0e914b4db1f77cdc11271c1eb5293c33cafe75d35244e65ad22`, arm64, minimum macOS 13.0. Retained output `/tmp/synca-scroll-research/rea-macho.json`. This is static inspection, not decompiled control-flow or runtime evidence.
- Official product pages advertise automatic scrolling and a sandboxed Store edition: https://shotscreen.app/scrolling-screenshot-mac and https://shotscreen.app/download . These are vendor claims, not our runtime verification.

## PostEvent request implementation — initial staging (superseded below)

- Added a dedicated native `--request-permission` mode using CGRequestPostEventAccess and a separate cancellable subprocess. System consent is not subject to the capture command queue's two-second deadline. Request only on user-started capture or the explicit permissions action; passive status checks do not prompt.
- Capture cancellation aborts the permission subprocess. Refusal remains a permission state; malformed replies/crashes cannot be interpreted as a grant. Resume updates the physical-input baseline so interaction with permission UI is not mistaken for a fresh manual takeover.
- 25 Node tests passed, including mocked controller permission/start/cancel/refusal flows. These are NOT signed-app runtime tests. Universal arm64/x86_64 native helper compilation passed.
- Staged `/tmp/synca-scroll-signed.noindex/Synca.app`, local build 118.2: the installed universal MAS runtime, development certificate/team 7Y33M5HLSC, production bundle identity, root app-sandbox=true and inherited child sandbox. Deep strict codesign verification passed and the application launched. This is a locally development-signed MAS build, not a newly Apple-distributed TestFlight/App Store artifact.
- Signing initially enabled hardened runtime through the signing library default and the main process trapped in V8 on launch. Re-signing with the existing installed package's runtime options (root flags=0, still sandboxed) restored launch. No production signing configuration was changed.
- The first staged package predates the final resume-baseline adjustment; rebuild it from the committed revision before resuming acceptance.
- Actual browser automatic scroll and stitch are NOT yet verified. Concurrent desktop activity kept switching the foreground away from the browser. User explicitly chose to wait until the other task finishes; desktop testing paused. `/Applications/Synca.app` has NOT been replaced. Do not release or replace based on the unit tests or staging launch alone.

## Signed MAS runtime browser verification — 2026-12-02

- User granted the requested Device Control permission. Actual Chrome Wikipedia Computer article auto-scrolled under the development-signed MAS application with `com.apple.security.app-sandbox=true` and inherited helper sandbox. This is local Apple Development signing, not an Apple-distributed Store/TF artifact. Deep strict signature verification passed with system keychain access.
- Browser hover cards interrupted early captures: a wheel event located inside the selection also updates the session cursor. Park the cursor outside the selected content but within the original window, target wheel events at selection center, then queue a mouse-move back to parking after each wheel. Preserve original-window and foreground checks.
- Four diagnostic frames from the earlier run matched exactly at offsets 292/584/876 pixels. The matcher correctly rejected changing hover-card content; its thresholds were not loosened.
- A system “Synca is not open anymore” alert left by test automation interfered with subsequent startup checks. Dismissed through UI; no target guard was bypassed.
- Actual exported images: `~/Downloads/Synca-signed-scroll-8226.png` (1885 x 8226), `~/Downloads/Synca-signed-scroll-11258.png` (1885 x 11258). Second run: automatic capture 8338 → pause 9798 → resume 10090 → finish 11258; PNG saved through the system dialog. Full-image overview visually inspected: sequential article sections and illustrations, no hover cards or obvious seam duplication. Top/bottom reflect the user-selected crop.
- Evidence copy: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-长截图/signed-mas-chrome-11258.png`. Diagnostic frame/log writing existed only in staging, not repository production code, and is removed before installation.
- `node --test desktop/scroll*.test.cjs`: 26/26 pass. Universal native helper compiles. Parking geometry test covers selection exclusion, full-window fallback and negative display coordinates.
- Full-window selection has no outside-content parking area; fallback is near its top-right edge. Dynamic/sticky content remains conservatively rejected. Physical user takeover and other browser layouts remain real-device acceptance items. Windows was not re-tested or replaced in this Mac-only follow-up.

### Mini installation outcome

- Local source commit `7f96fdc`, app 1.2.1 (118.2). Clean final ASAR `scroll-worker.cjs` and `scroll-input.cjs` byte-match repository production files; temporary diagnostics removed. Final and installed packages pass deep strict codesign verification.
- Replaced `/Applications/Synca.app` after browser verification. Previous installed app moved intact to `~/Library/Application Support/Synca Local Backups/20261202-before-7f96fdc.noindex/Synca.app`. Production data directory was not modified by replacement.
- Launched the installed path through UI. Existing account remained signed in, categories and 15 pending records loaded. Restored other apps after browser testing. No TF, Web deployment or Windows replacement performed.
