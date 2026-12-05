# macOS scrolling capture pointer correction

- Removed `CGEventSetLocation(event, center)` from automatic scroll dispatch. New wheel events retain the system pointer position; no move-and-restore workaround.
- Require the pointer to remain within the selected region and above the original foreground target window before capture/scroll. Existing target pause/resume handling is retained. Windows already uses this guard and is unchanged.
- Corrected the old source guard that incorrectly required center-targeted scroll events. Regression failed before the patch, passed afterward.
- `node --test desktop/scroll-*.test.cjs`: 48 passed.
- From desktop directory, `node --test *.test.cjs`: 154 passed (outside restricted sandbox, required by localhost tests).
- Native helper compiled for arm64 and x86_64, deployment target macOS 13.
- Real CoreGraphics event creation probe: pointer (24,0), wheel event (24,0), posting permission present. This verifies event creation only, not posted-event behavior.
- End-to-end native fixture was attempted; CUA timed out and the standalone fixture produced no completed observations. Do not count it as passing. Signed app/browser pointer and scroll-delivery acceptance remains pending. No installed app replacement or release performed.
