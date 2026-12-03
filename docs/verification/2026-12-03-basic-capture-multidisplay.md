# Basic capture: focus, multi-display ownership and purple export

## Report and confirmed causes

- User observed ordinary pointer / Escape not cancelling, selection on an external display while the main display still picked windows, and annotated export failing.
- User confirmed the failing annotations were purple. The renderer offered `#a56eff`, but main-process `validateSelection` omitted that swatch. The new palette-contract regression failed with `Invalid annotation` before the fix.
- Every display had an independent renderer selection; the main process had no selection owner and accepted exports from any display.
- Startup focused only one BrowserWindow; no cross-display pointer focus handoff or page-focus call existed. Cancellation depended solely on renderer keydown. This is an observed code gap; the user's intermittent original native cursor condition was not reproduced on the physical Mini.

## Changes

- Accept the existing purple swatch without weakening the other annotation checks.
- Claim the active capture display on pointer down. Disable and clear other displays' picker UI; reject competing export/scroll requests in the main process. Release ownership for an empty/cancelled drag. Ignore old session interaction messages.
- Focus the non-activating panel and its page at startup and when entering an available display; reset the pooled canvas cursor and DOM focus.
- Register Escape only while capture is visible. Route it to the active display, preserving cancellation of draft text. Remove the registration on every exit and temporarily relinquish it to the native save dialog; restore after save cancellation/error. No app activation, Dock transformation, mouse relocation or native animation changes.

## Validation

- `cd desktop && node --test *.test.cjs`: 154 passed, 0 failed.
- `node desktop/capture-ux.browser.mjs`: macOS/Windows UI at 1x, 1.25x, 2x; all six passed.
- `node desktop/capture.smoke.mjs`: real Electron overlay reuse, window/region picking, rectangle/arrow/text/mosaic export, clipboard readback, file write, intentional copy/write failures and retry, save cancellation, remembered directory, Escape/double-click exits, unchanged Dock visibility. Passed. Error lines for stale frame, simulated clipboard failure and nonexistent output directory are intentional assertions.
- `node desktop/capture-multidisplay.smoke.mjs`: real Electron renderer/preload/main/file export with synthetic negative-origin external display and 1x/2x sources. Other display cannot pick after selection. Purple rectangle, arrow and text save at 640x350 and 1280x700. Escape is unregistered during the dialog and after exit. A real macOS Escape key cancels capture after deliberately focusing another test window. Passed.
- The first broad unit run was launched from the wrong cwd and inside network-restricted sandbox (relative fixture ENOENT / loopback EPERM). Rerun in `desktop` with required execution permissions passed all 154.
- Export inspected: `/private/tmp/synca-capture-multidisplay/export-0.png` and `export-1.png`.

## Limits / acceptance

Mini has one physical 1920x1080 display at scale factor 2. Synthetic dual-display tests are not a physical MacBook/external-monitor or signed Store package acceptance. No app replacement or distribution was performed for this fix.

On MacBook: start capture repeatedly, confirm crosshair and Escape; select on external screen and move back to main display (no new window highlight/selection); draw purple rectangle/arrow/text and save/copy; cancel the save dialog and continue editing; repeat in both display directions.
