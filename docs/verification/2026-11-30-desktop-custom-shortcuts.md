# Desktop custom shortcut restoration

Scope: Electron desktop only. Browser shortcuts keep their current fixed defaults. macOS screenshot default remains `Alt+Q`; Windows remains `CommandOrControl+Shift+A`.

## Findings and implementation

- `ecad791` removed custom shortcut IPC, preference loading and recorder coordination. Restoring the old UI alone would leave native accelerators active during recording.
- Reinstated trusted main-frame IPC, validated on-device preferences, atomic persistence and menu rollback. Application key dispatch and native menu labels share one configuration; accelerator-triggered menu clicks do not dispatch twice.
- Removed the older startup behavior that silently cleared an application binding when screenshot preferences conflicted. Conflicts preserve settings and surface an error.
- Application commands and screenshot recording now share a native recorder lock. Blur, hiding, navigation and renderer exit release it. Repeat, IME, dead-key and AltGraph guards remain.
- Each editable row offers recording and restoration to its platform default. Window close/hide remain system reference rows. Older desktop bridges show screenshot keys read-only rather than an inert editing button.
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
