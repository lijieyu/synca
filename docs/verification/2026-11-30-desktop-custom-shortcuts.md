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

Windows coverage uses shared policy, main-process fixtures and browser layout checks on macOS. This is not a claim of a real Windows OS hotkey test. No installed application was replaced, and nothing was pushed or deployed.
