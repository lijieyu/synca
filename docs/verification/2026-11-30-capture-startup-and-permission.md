# Screenshot startup and permission follow-up

## Proven startup bottleneck

The existing Electron capture smoke uses a fixed local scene and real overlay renderer. Before this change the first capture took 874 ms; repeated captures took 29 / 31 / 26 / 31 ms. The native source is substituted in that fixture, so this isolates renderer startup rather than proving MacBook ScreenCaptureKit performance.

After workspace load, macOS now prepares the existing pool of hidden empty capture panels. It does not fetch screen pixels, load the screen-capture addon, enumerate shareable content, prompt for authorization, focus a window or show an overlay. Actual capture still gets a fresh frame only on the user's action. The no-animation native panel configuration and magnifier geometry remain unchanged. Failed preparation is retried by the next explicit capture; closing the owner disposes all hidden panels and removes the load listener through a retained WebContents reference, without accessing a destroyed BrowserWindow.

A warm run measured 52 ms initially (window 1, frame 27, decode 25). The final end-to-end run, which also exited normally, measured 199 / 29 / 31 / 26 / 30 ms; its first window preparation was 0 ms, frame acquisition 185 ms, decode 14 ms. Scene/host load varies, so these are observations rather than guaranteed response bounds. All existing real clipboard readback, save/error/cancel behavior, stale-frame rejection, native animation configuration, panel reuse and Dock visibility assertions passed. Clipboard contents were restored by the fixture.

## Actual native capture

The unchanged capture algorithm was separately profiled on the mini with Node loading the same-process addon, at 3840 x 2160 backing pixels (1920 x 1080 logical). Baseline: 278 / 152 / 145 ms. First frame: lookup 28 ms, capture 139 ms, PNG encoding 105 ms; later frames: lookup 24–27, capture 44–46, PNG 74–80 ms. No images were saved by the native smoke.

The universal arm64/x86_64 addon builds successfully. With permanent numeric phase diagnostics, a subsequent native smoke measured 258 / 135 / 132 ms; the JS event-loop heartbeat remained active. The smoke independently checks live display-mode pixel dimensions and PNG headers and validates phase metrics. These results are not a MacBook measurement and do not prove every capture on that device is below 500 ms.

Every real capture now emits `[capture] timing` with `readyMs`, `windowMs`, `frameMs`, `decodeMs` and native `lookupMs`, `captureMs`, `encodeMs`. The window/frame durations overlap; do not add them. Logs contain only timings, counts and reuse state, not pixels, window names or record content. The native capture method, PNG quality, permission checks and fallback policy are unchanged.

## Permission identity and current recovery

At 04:24:44–04:25:19 on 2026-11-30, normal macOS logs attributed denied ScreenCaptureKit requests to `/Applications/Synca.app`, `org.haerth.synca`, including then-current PID 21149. TCC logged `Failed to match existing code requirement`: the old record required an Apple Development certificate, whereas the installed TF 118 used Apple's distribution signature. The current bundle passed deep strict signature verification and its signed sandbox entitlements were present. This is a signing-requirement mismatch, not evidence of a broken TF signature or stale application-level permission preflight.

The user removed the old entry and re-added the current app through System Settings, then reopened it. At 04:33:11 the new current PID 22569, at the same installed path, received `authValue=2`; replayd logged `TCC Allow` and `Created screenshot status=0`. This confirms an actual screenshot after recovery. No TCC database was read/edited, no global reset was used, and the installed app was not replaced or re-signed.

## Validation

- `node --test *.test.cjs`: 93 passed. The shortcut fixture now models a loading workspace, matching installation before `loadURL`.
- `node capture.smoke.mjs`: all assertions passed and exit 0 after fixing disposal of a destroyed owner. An intermediate run exposed that cleanup error; its two fixture processes were explicitly stopped, then the final run exited cleanly.
- `node screen-capture-native.smoke.cjs /tmp/synca-capture-timing-validation/native/synca-screen-capture.node`: actual native frames, dimensions, heartbeat and timings passed.
- No new app package was installed. Next distributed build still needs MacBook cold/repeated capture and multi-display acceptance; macOS 13 fallback and rotated displays were not exercised here.
