# Scrolling capture retest — 2026-12-02

## Confirmed failures and changes

- Native helper blocks in `fgets`, preventing NSWorkspace foreground-application state from refreshing. Diagnostics showed Chrome at region center and cursor while `front` remained the launch-time Synca PID. Pumping the run loop before each guard check updated `front` to Chrome. Do not remove the foreground/target guards.
- A separate startup race bound the target to Synca's just-hidden selection panel: diagnostic original window layer 1000, owned by the app. Ignore parent-process windows above normal layer when selecting/checking a content window. Normal layer-0 Synca content remains eligible.
- Experiments forcing activation from the helper or using main-process cooperative activation did not resolve stale state and were discarded.
- Height now explicitly says Capture height / 截图高度 / 截圖高度. Preview actions move into a fixed bottom-right footer. Long-capture icon uses an extended vertical frame with a downward arrow.

## Actual runtime evidence

Locally Apple Development signed MAS sandbox application, production bundle identity, staged separately from the installed app. Not an Apple-distributed TF artifact.

Chrome Wikipedia Computer article, unobstructed body strip 550 × 180 pixels:
- automatic height observed 660, then 996 pixels;
- paused and manually scrolled: height increased to 1044;
- Finish showed bottom-right Close / Copy / Save;
- saved through system dialog to `~/Downloads/Synca-scroll-regression-1044.png`;
- file verified 550 × 1044 pixels. Preview visually showed sequential article text.

The narrower region deliberately avoided the application's foreground window and a system Chrome crash-report dialog. This proves automatic/manual accumulation on the signed runtime, not full-page/window compatibility. Diagnostic runs also identified a remote pointer overlay changing a small area and a fixed Wikipedia sidebar; current strict stitching rejects these. Matcher thresholds were not changed. MacBook-specific reproduction remains unverified.

Temporary diagnostics only in staging, no recording/logging additions in production source. Installed `/Applications/Synca.app` was not replaced; it was reopened after tests.

## Checks

- Universal arm64/x86_64 native compilation passed.
- 26 scrolling tests passed.
- Toolbar layouts passed light/dark × English/Simplified/Traditional Chinese; single-line feedback and bottom-right result actions checked.
- Capture UX passed macOS/Windows × DPR 1/1.25/2 (browser rendering, not packaged Windows runtime).
- Screenshots and exported result: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-长截图复测/`.

## Follow-up: stationary false positives

- Reproduced a narrow changed region falling between the 40 sampled stationary-check columns. It was incorrectly returned as `stationary` and could trigger the session's stalled state.
- Stationary detection now also runs the existing full overlap consistency check. The regression first failed (`stationary` instead of `uncertain`), then passed. This prevents false stalled reporting; it does not add support for stitching fixed sidebars.
- Desktop tests: 120/120 passed, run from `desktop` (initial root-directory run had fixture-path errors and restricted loopback errors; corrected invocation passed).
- Electron smoke: automatic accumulation, manual takeover, pause, preview, save failure/retry, PNG save, clipboard, Escape and renderer crash cleanup passed. Output 960 × 1960; reference comparison differed in 30 channel values by at most 1, within existing font rasterization tolerance.
- This follow-up used the Electron smoke harness with simulated input, not a new signed browser runtime verification. Fixed-sidebar cropping versus explicit reselection remains pending user choice; no crop is applied silently.
