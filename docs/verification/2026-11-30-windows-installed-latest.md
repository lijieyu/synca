# Windows installed application update

The user's existing Windows ARM64 Synca application was updated in place from
`141eb9d4fd82e0bf9b3257e1fb3aea7c77e650d7` to
`c207e2e33e445b6be118c28419a4a6646c430de9`, following the explicit request to
replace the installed applications with the latest packages. Nothing was pushed
or deployed. The release identity remains **1.2.1 (89)**; `localRevision` records
the installed source revision.

## Installation and backup

- Actual executable, unchanged:
  `C:\Users\haer\AppData\Local\Synca-1.2.1-141eb9d\Synca Electron-win32-arm64\Synca Electron.exe`
- User profile, unchanged:
  `C:\Users\haer\AppData\Roaming\Synca Electron`
- Complete application and profile backup:
  `C:\Users\haer\AppData\Local\Synca-backups\20261130-c207e2e\app`
  and the sibling `profile` directory.
- The old application exited normally through its tray **Quit** command.
  All 94 profile files were copied and checked by SHA-256 before replacement.
- Replaced `resources/app.asar`, added the verified ARM64
  `resources/native/synca-taskbar-badge.node`, and updated only `localRevision`
  in build metadata. The runtime executable and original capture helper were
  retained. Existing shortcuts still point to the same executable.

| Artifact | SHA-256 |
| --- | --- |
| Previous app.asar | `7c3fcafc4677b753121fe7a1fe9418f9bb69a02ce49a10fb10ef881a474c3512` |
| Installed app.asar | `f67e969fa0b3475ebdca0066ae93589df7b2b57e6b5a266f674fbcbd55822ca4` |
| Installed native badge | `34299c943ab3be6713562aa8b4bf9a1b1d06c64e8f94d202f69d5ec2c2efe36d` |
| Preserved capture helper | `f90637a3cd1dd9ae9f68d111ed06f072cfebb5bff0b3cdd659497f9ec7c96037` |

## Actual installed-app verification

- Original account remained logged in; the existing **23 pending records**
  loaded successfully. No records were created, changed or deleted.
- Main-process loaded-module inspection confirmed the installed native badge
  addon. At the VM's existing **200% scale**, the taskbar displayed a clear
  **23**, with no native badge fallback errors.
- Settings → General displayed the current shortcut controls, including the
  screenshot row, with no shortcut error. No shortcuts were changed.
- `desktop-preferences.json`, `capture-preferences.json` and
  `app-shortcuts.json` retained their original existence and byte contents.
- The verification instance exited normally. The final installed app was
  launched normally and remained running, with **no inspector or remote
  debugging arguments**. Final process IDs: 5240, 9776, 9388, 8100.

Evidence is saved locally at
`/Users/haer/Documents/ChatGPT/Synca/acceptance/windows-install-c207e2e-20261130`:
`before.json`, `backup.json`, `installed.json`, `verification.json`,
`running.json`, `installed-home.png`, `installed-shortcuts.png`, and
`installed-taskbar.png`. No authentication tokens were printed or included in
the verification report.
