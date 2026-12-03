# Scrolling capture boundary retest — 2026-12-03

## Confirmed code change

Commit `0270d112` adds `enableLargerThanScreen` to the scrolling boundary BrowserWindow. macOS previously shifted the requested full-display `(0,0,1920,1080)` window to `(0,30,1920,1080)`. The selection coordinates were unchanged, producing a 30-point downward offset. Actual window/content bounds now match the display origin. Boundary pixel and real-window geometry smoke checks passed before commit.

## Signed build and Windows staging

- Temporary MAS development-signed, sandbox-enabled app: `/tmp/synca-scroll-boundary-fixed.noindex/Synca.app`.
- Windows ARM64 staging: `C:\Users\haer\AppData\Local\Synca-scroll-817b2ec`.
- Updated Windows app.asar SHA256: `ED4B62ACF6E3B4125CA684746325FFD4FB4E5D57E7EF7DA15AF38F6EC4C85E22`.
- Windows scroll helper SHA256: `38F5E55612F8D2642E53A9D3587B2126E684C26C73A02DD60D895D7BADBEE841`.
- Installation completed after the runtime checks below.

## Actual runtime retest after system input authorization

The user explicitly authorized system-level mouse/keyboard automation for the Chrome fixture, Synca capture UI and Windows VM. CUA's animated pointer overlay (126x126 window at 437,267) contaminated a static region; moving this test-only overlay outside the selection eliminated changing pixels. No image-stability workaround was added to the product.

### Additional root cause and fix (`2d12c11`)

On macOS clicking the capture panel could raise Synca's main window before helper initialization. Native diagnostics bound the session to Synca PID 38690 instead of Chrome PID 92261. Initial target selection now skips capture-owner windows. Runtime hit testing still treats the main window as an obstruction; overlay exclusions remain unchanged. An Objective-C fixture failed against the old behavior and passes with the fix, including the runtime occlusion assertion.

A manual session could retain the target warning after returning to the region and appending frames. The new session regression first failed, then passed after clearing that stale warning without restarting automatic scrolling. 17 related Node tests pass; native target regression passes.

### macOS signed sandbox results

- MAS development signature, team 7Y33M5HLSC, application identifier org.haerth.synca, app-sandbox=true. This is a locally signed sandbox build, not an Apple-distributed TestFlight artifact.
- Chrome fixture automatic capture: exported 2200x6330 PNG; sections 1 through 20 are continuous, no captured border/toolbars/black rectangles.
- Manual paused capture after returning to Chrome: height grew 8370 to 8650 pixels.
- Clean source build with no diagnostic logging: automatic capture produced 2200x3130 PNG; clipboard image verified and saved. Preview and finish passed.
- Cursor diagnostics stayed at the test driver's chosen 700,500 position during automatic scrolling. Product native code contains no cursor-warp operation.
- Full-display boundary origin matches display origin after 0270d112; prior measured 30pt vertical shift fixed. Protected boundary cannot be assessed from ordinary external screenshots; real-window geometry and render checks are the applicable evidence.

### Windows actual VM results

- Windows 11 ARM64; current saved shortcut is Control+Q.
- Native smoke: scrollLine=9; occluding window caused ok=false, valid=false. This is an actual native window test, not a mocked wheel response.
- Edge browser fixture, app UI capture: height grew from 1600 to 2200 and then 5400 pixels. Finish and clipboard returned a 2600x5400 PNG. Sections 1 through 17 continuous; no black rectangles or captured toolbar/border.
- Earlier test drag had selected browser text; the resulting blue highlight is genuine fixture content, not a stitching artifact. Left text truncation is from deliberately selecting x=200, not image loss during stitching.
- Shared manual-warning fix synchronized into final Windows asar, SHA256 00000D07E779653245599BAB0F78FEDA20142C789C4AEB21D386A928747839EA.
- Additional whole-window selection (including browser fixed chrome) paused at 2064px with uncertain-match guidance rather than inventing a stitch. This is a limitation; successful evidence covers the scrolling content region, not arbitrary browser chrome or every website.

## Delivery

- Mini installed /Applications/Synca.app: 1.2.1 (145.1), localRevision 2d12c11.
- codesign --verify --deep --strict passed before replacement.
- Old 144 application backed up under ~/Library/Application Support/Synca Local Backups/20261203-before-2d12c11.noindex/; user data was not moved or altered.
- Windows staged test app retains its existing app-data profile; not a Store submission.
- Evidence directory: /Users/haer/Documents/ChatGPT/Synca/acceptance/2026-12-03-scroll/.
- No TF or Web deployment performed in this task.
