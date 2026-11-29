# Mini local installation — desktop fixes

The user authorized replacing both the current Mac Mini application and the
Windows VM installation with the latest local package. This does not publish TF
or upload a release.

## Mac

- Installed `/Applications/Synca.app` contains product revision
  `c207e2e33e445b6be118c28419a4a6646c430de9`.
- Preserved the existing universal MAS runtime, bundle ID `org.haerth.synca`,
  team, sandbox, production endpoint and `Synca Electron Production` profile.
  Reused the valid local development provisioning/signing setup; this is a local
  development replacement, not a new TestFlight distribution.
- Bundle version remains `1.2.1 (116)`. Both plist and build-info metadata agree;
  `localRevision` identifies the installed local product code.
- Verified all 219 packaged payload files against the current source/build
  output. Strict deep signature verification passed before and after installation.
- Installed ASAR SHA-256:
  `23992e050a387edffacff6b00ec86ecd11e7cd40426cc452ceb0efcf668291e0`.
- Old app and complete profile were backed up in
  `~/Library/Application Support/Synca Local Backups/20261130-c207e2e/` (0700).
- Direct replacement was denied because the old TestFlight app was system-owned.
  Finder replacement reached system authorization; the user completed it.
  The resulting installed package matches the prepared package exactly.
- Launched the actual installed app: existing account and Pro lifetime plan
  retained; categories and 23 pending records loaded; About visibly shows 116;
  General exposes editable shortcuts and the saved screenshot shortcut Option+Q.
- Invoked Capture Screen from the actual native application menu: the real
  installed overlay opened, then Escape returned to the workspace. No real screen
  content was copied or saved. A synthetic global-key attempt did not open it, so
  this installation check does not claim real physical Option+Q dispatch.
- `lsof` confirmed the running installed process holds its new `app.asar` and
  `native/synca-screen-capture.node`. App left running normally, without debug
  ports or temporary diagnostic code. Redundant incoming application removed.

## Windows

See [Windows installation evidence](2026-11-30-windows-installed-latest.md).
The original installation was revision `141eb9d`; it is now `c207e2e`, with the
same runtime and profile. Existing login and 23 pending records, new shortcut
controls and the native 200% taskbar badge were verified. The app was then
restarted normally, without debug arguments; all three preference files remain
byte-for-byte unchanged. The Windows package retains its existing build 89;
`localRevision` identifies this local code update rather than a new CI release.
