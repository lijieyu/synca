# Desktop custom shortcut restoration

Scope: Electron desktop only. Browser shortcuts keep their current fixed defaults. macOS screenshot default remains `Alt+Q`; Windows remains `CommandOrControl+Shift+A`.

## Findings and implementation

- `ecad791` removed custom shortcut IPC, preference loading and recorder coordination. Restoring the old UI alone would leave native accelerators active during recording.
- Reinstated trusted main-frame IPC, validated on-device preferences, atomic persistence and menu rollback. Application key dispatch and native menu labels share one configuration; accelerator-triggered menu clicks do not dispatch twice.
- Removed the older startup behavior that silently cleared an application binding when screenshot preferences conflicted. Conflicts preserve settings and surface an error.
- Application commands and screenshot recording now share a native recorder lock. Blur, hiding, navigation and renderer exit release it. Repeat, IME, dead-key and AltGraph guards remain.
- Each editable row offers recording. A single borderless reset action sits beside the section title and appears only when app or screenshot bindings differ from their defaults; it resets both groups together. Window close/hide reference rows, the device-local storage note and per-row reset actions were removed at the user's request. Older desktop bridges show screenshot keys read-only rather than an inert editing button.
- Real Electron testing exposed the settings capture-phase Escape handler closing the entire settings page before the recorder could cancel. The handler now yields candidate keys and Escape to the active recorder, while keeping the Tab focus trap.

## Verification

- `cd desktop && node --test *.test.cjs`: 80 passed at verification time, including both platform policies, per-command persistence/reset, frame trust, failed-save rollback, recorder ownership and screenshot conflicts.
- `cd web && npm run test:node`: 121 passed.
- `cd desktop && node build-ui.mjs`: TypeScript and production renderer build passed. Existing large-chunk build warning remains.
- `desktop/keyboard-shortcuts.smoke.mjs`: isolated real macOS Electron process, isolated profile, local in-memory API and no production writes. Passed UI recording, duplicate rejection, native key and menu single dispatch, IME/repeat suppression, cancellation without closing settings, existing scoped clear confirmation, real OS registration conflict preserving screenshot setting, process restart persistence for both app and screenshot settings, and app reset.
- Browser checks: fixed help for Web and legacy Mac/Windows bridges plus legacy screenshot read-only behavior, 4 passed. Light/dark, English, narrow windows and 125% desktop zoom checked; content scrolls vertically when required without horizontal clipping.
- Evidence: `/private/tmp/synca-custom-shortcuts-review/` and `/private/tmp/synca-shortcuts-browser/after/`.

A subsequent isolated Electron runtime on the Windows 11 VM also passed: all four configured native key events and menu dispatch, duplicate rejection, recording/IME/repeat suppression, real Windows globalShortcut registration conflict preserving the old screenshot key, process restart persistence and reset to Windows defaults. Its profile and program directory were separate from the installed Synca. Evidence: `/Users/haer/Documents/ChatGPT/Synca/acceptance/windows-shortcuts-20261130/results.json`. The Windows check used the production shortcut and capture modules with a synthetic page; full settings UI recording was verified in the macOS Electron run.

Review also identified the OS-consumed current screenshot chord: the native recorder now sends a completion event so pressing the already assigned global chord exits recording without re-registering or starting capture. A failing native-recorder regression was made green for this path.

No installed application was replaced, and nothing was pushed or deployed.


## Simplified settings and unified reset follow-up

- Browser checks: 6 passed, covering Web/legacy fixed help, one conditional header reset across app and screenshot preferences, failed-reset preservation, success visibility, and existing recorder compatibility. Light/dark images reviewed at `/private/tmp/synca-shortcuts-reset-browser/after/shortcuts-custom-header-light.png` and `shortcuts-custom-header-dark.png`.
- Real Electron regression: passed actual Command+Shift+L recording and immediate native/menu dispatch; Command+C remains rejected as an editing command; IME and repeat guards remain. Process restart retains the newly accepted Command+Shift+L binding.
- The real OS registration for the default screenshot key was deliberately occupied inside the isolated test process: clicking the unified reset failed without changing either app or screenshot preferences. Releasing that test registration allowed one click to reset both groups and hide the action. Restart reset also resets both groups.
- Updated default light/dark settings fit the normal desktop viewport without vertical scrolling. Narrow/zoomed settings remain reachable. Evidence: `/private/tmp/synca-unified-reset-electron/`.
- `node build-ui.mjs` and TypeScript passed. Existing fixed-dispatch node regressions passed; unrelated verification from the same task was reused.

Editor-binding follow-up: after protecting the editor's exact formatting chords, the accepted smoke example is Command+Shift+L (Command+Shift+S remains the editor's strikethrough command). Rebuilt the renderer and reran only the affected real Electron smoke successfully, including immediate native/menu dispatch and restart persistence. Latest evidence: `/private/tmp/synca-editor-shortcuts-electron/`.
