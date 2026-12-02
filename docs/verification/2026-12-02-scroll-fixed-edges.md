# Automatic fixed-edge removal — 2026-12-02

## Behavior

- Attempt an unchanged full-width join first. Only on failure, before the first accepted join, identify continuous stationary edge bands from the two stable captures.
- Try horizontal-only, vertical-only, then combined trimming. A candidate must retain at least 32 × 64 pixels and one quarter of the selected area, and independently satisfy the original unique-offset, dense-sampling and full-pixel overlap checks.
- Commit cropped geometry only after a successful join and budget check. Subsequent frames use exactly that rectangle. No mid-session recropping of already accepted content.
- The toolbar displays `已裁除固定区域` / `Fixed edges removed`. Uncertain joins pause with a single-line reselect hint; preview, copy and save use final cropped dimensions.
- An attempted boundary-expansion implementation reintroduced featureless sidebar background. Browser reference comparison caught it (max channel error 238); it was discarded. Axis-only candidates preserve unrelated margins without that expansion.

## Validation

- 128 desktop tests passed. New fixtures cover sidebar, top/bottom bars, combined edges, a thin footer, floating obstruction, new sticky content after accepted joins, geometry changes, budget failures, and crop-state notification.
- Chrome rendered-pixel comparison: normal 640 × 660, sidebar 540 × 660, bars 640 × 590, combined 540 × 590. All matched the unobstructed page reference exactly, with zero differing channels. Floating obstruction rejected. This is renderer evidence, not native input evidence.
- Toolbar light/dark × en/zh/zh-Hant tested for single-line messages and reachable preview controls.

## Actual signed runtime

- Independently staged Apple Development signed MAS sandbox package; `codesign --verify --deep --strict` passed and `com.apple.security.app-sandbox = true` confirmed. This is not an Apple-distributed TestFlight artifact.
- Chrome local fixed-sidebar fixture: selected 830 × 1140 physical pixels, deliberately including the static sidebar and a visible body strip. Main application and an existing system Chrome crash-report dialog were outside the selected strip.
- Automatic capture showed 6,390 px with `Fixed edges removed`, later 8,890 px at pause. One in-flight capture completed before Finish; final PNG was 490 × 9,140 pixels. The 340-pixel-wide selected sidebar portion was removed.
- System Save dialog successfully wrote `~/Downloads/Synca-fixed-sidebar-9140.png`; dimensions independently checked. The fixture text extends beyond the deliberately narrow right selection edge, so this run proves fixed-sidebar removal and native scrolling, not full-window text coverage.
- Original `/Applications/Synca.app` reopened after testing; no replacement, push, release or TF performed. Windows shares the matcher and UI but was not exercised in a Windows VM in this change.
- Evidence: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-自动裁除固定区域/`.

## Delivery-readiness follow-up

- Height labels changed to `已截取高度：`, `已擷取高度：`, and `Captured height:`. All six toolbar locale/theme combinations pass without wrapping.
- Extended Electron integration test asserts that manual takeover actually increases captured height, rather than just changing mode. It also waits for the real document bottom, checks the stalled/manual state, and confirms no further injected wheels. Runs both plain and fixed-sidebar fixtures through preview, PNG save, failed-save retry, clipboard contract, cancellation and renderer-crash cleanup.
- Fixed-sidebar integration output: 760 × 1960 pixels; 28 channel differences of at most 1 versus continuous reference. Initial fixture placed all sidebar text above the selected region and therefore did not require cropping; the fixture was corrected to include fixed text inside the selection.
- These integration runs simulate native input and intercept clipboard writes. They do not replace actual OS permission, physical trackpad, or pasted-image checks. Previous signed Mini browser evidence remains valid for unchanged matcher/native code; the latest text is renderer-tested.
- Existing Windows 11 VM is running; no Node executable on PATH. No installation or VM package replacement performed in this follow-up. Full packaged Windows end-to-end capture, Windows display scaling/control-window exclusion, and MacBook trackpad/permission acceptance remain explicit delivery gates. Do not report this as universally stable or ready for release on all hardware.

## Extended window/zoom regression

- Added `SYNCA_SCROLL_VIEWPORT=WIDTHxHEIGHT` and `SYNCA_SCROLL_ZOOM` to the integration runner. Reference coordinates use the actual display scale, independently of browser zoom. A first test failure was a test-reference conversion bug (using zoomed screenshot width as display scale), not a production stitching change.
- 800 × 650 window, 125% zoom, fixed sidebar: final 670 × 2210; exactly zero differing channels against the continuous reference.
- 1100 × 720 window, 80% zoom, plain content: final 960 × 1920; 15 differing channels, maximum difference 1 (font rasterization).
- Both runs passed all 11 integration assertions: auto capture, pause, manual takeover with height growth, actual bottom stop, preview, save failure/retry, PNG save, clipboard contract, Escape, renderer crash cleanup, and rendered pixel comparison. Each run restarts the capture multiple times. Native scrolling is simulated in these two runs.
- Evidence copied to the existing acceptance directory under `extended/`; logs retain exact dimensions/results.

## Windows native gate remains open

- Exercised current capture modules with real DesktopCapturer and native SendInput in a separate Electron 45.3.2 ARM64 runtime on Windows 11 at 200% scale. Original installed Synca and account data were untouched. This is a test runtime, not a new MSIX release.
- The test did NOT pass: height remained zero with `reason: target`. Diagnostic native output confirmed the target, center-point window and cursor-point window agree (cursor equals center 780,680), while the foreground HWND remains different. Both scheduled interactive launch and current-user launch produced this result. No product guard was weakened.
- GUI automation could observe the VM screenshot but could not raise/click the VM window (`noWindowsAvailable`), so direct user-style foreground activation was not verified. Do not claim this is conclusively a product defect or conclusively only a test-environment issue.
- Independent diagnostic harness and setup remain under `artifacts/scroll-qa-20261202/` outside the repo; native traces contain only test window handles/coordinates. No source-native changes were made for diagnostics.
- Full native Windows auto/manual, toolbar exclusion and OS clipboard result remain release gates. MacBook-specific hardware has not been tested; user is not available for assisted testing. No TF, merge, push or daily install replacement in this regression pass.

## Windows native gate follow-up — resolved for tested runtime

- Traced the earlier failure to test startup: the target/cursor/center HWND agreed, but the foreground was first Parallels `prl_cc.exe`, later Explorer `Program Manager`. A programmatic focus request from the background test launcher did not activate the fixture. Restarting the Parallels desktop integration process alone did not resolve it.
- A test-only helper now clicks the inert, uniquely named fixture after verifying the point belongs to that fixture. It is not shipped and does not relax production foreground/cursor checks. This reproduces the user activation that background launch omitted. The original unmodified production Windows helper then runs all scrolling/status checks.
- Added `desktop/scroll-windows-runtime.cjs` and `desktop/native/windows-scroll-fixture-focus.cpp` for repeatable independent Windows runtime QA. Native input, DesktopCapturer, worker stitching, preview, system clipboard and file writing are real. Only the fixture startup click and save dialog choice are automated. No production code changes were needed in this follow-up.
- Windows 11 ARM64, 200% display scale, Electron 45.3.2: plain 1080 × 2120, fixed-sidebar 879 × 2120, toolbar-overlap 1080 × 2120. All three images match an independent full-page renderer reference **exactly, including alpha**. Automated reference search permits only a ±3 horizontal / ±2 vertical pixel origin adjustment for native window positioning, never rescaling or a nonzero image difference.
- The previous 879-versus-880 width assertion was caused by the native selection beginning at reference x=159 instead of x=160. The correctly cropped output begins at x=360 and preserves the original right boundary. Complete image comparison gives zero differing pixels; there is no lost row or shifted join.
- Each case tests auto growth, no page movement while paused, real native wheel injection while in manual mode with additional height growth, and resumed automatic growth. This verifies manual capture after selecting Pause; physical trackpad/wheel takeover detection is still covered separately by session/integration tests, not claimed as physical-device evidence here.
- Plain and fixed cases copy through the real Windows clipboard and read back identical bitmap pixels. Overlap case saves PNG through the production save handler and reads back identical pixels.
- The overlap case asserts the toolbar intersects the selection: toolbar x=1384 y=888 w=520 h=80; selection x=1160 y=610 w=540 h=360. Exact full-image comparison confirms no toolbar or black exclusion rectangle enters the resulting image.
- Repeated fresh runs and sequential captures completed; no installed user Synca or account data changed. The OS clipboard is restored after each run. The test launcher no longer counts background focus rejection as a product pass or changes security guards to bypass it.

### Reproduce this Windows-native check

1. Use an independent Electron runtime directory, never the user's installed app. Copy `desktop/app/capture` to `resources/app/capture`; copy `desktop/scroll-windows-runtime.cjs` to `resources/app/main.cjs` and set that package's `main` to `main.cjs`.
2. Build `windows-scroll-input.cpp` as the normal production `resources/native/synca-scroll-input.exe`. Build `windows-scroll-fixture-focus.cpp` separately as `resources/native/test-fixture-focus.exe` (test only). Both require User32 and Windows 10+ API declarations; use the architecture matching the test runtime.
3. Run in the logged-in interactive Windows session. The screen must fit the 800 × 650 fixture and 540 × 360 selection. Output is `%TEMP%/synca-scroll-runtime-20261202/`: check fresh `startedAt`, `passed: true`, all three cases, `referencePixelEqual`, and clipboard/save readback flags. A queued task or stale result file is not a pass.
4. Current complete evidence is copied under the acceptance directory's `windows-native/`. This is independent native-runtime coverage, not certification of a newly built Store MSIX, x64 hardware, all Windows scaling settings or the user's MacBook. Previous signed Mac Mini browser evidence and Mac window/zoom regression remain separate evidence; do not conflate these environments.
