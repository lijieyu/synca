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
