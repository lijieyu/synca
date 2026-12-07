# Persistent download-directory authorization

## Behavior
Settings directory selection and macOS save-permission recovery use an OS directory picker with securityScopedBookmarks enabled. A private main-process file stores the directory capability with mode 0600 and atomic replacement; renderer preferences only contain the path. The selected directory becomes the download preference. The MAS application entitlement now includes files.bookmarks.app-scope.

Before copying or inspecting saved files, the matching directory bookmark is resolved with startAccessingSecurityScopedResource and released in finally. Chromium downloads hold access until done. A new process reads the persisted bookmark on startup and uses it on demand. Invalid bookmarks map to EACCES and the existing recovery flow; canceled selection preserves the preference. A selected Save As filename survives recovery; automatic folder saves reserve collision-free filenames.

Existing ask-every-time preference remains intentional. This patch removes repeated *authorization*, not user-enabled Save dialogs. Windows/non-MAS directory selection needs no bookmark. No Web code change or production deployment is required for this native capability.

## Verification
- 28 tests passed: directory capability store/restart, platform wiring/restart, attachment actions, save recovery, saved-file index, download feedback and Windows compatibility.
- Restart test actually exits one Node process after writing authorization and starts another to load it and write a file, with the OS capability API mocked. Platform lifecycle additionally verifies restored path, no extra picker, private bookmark isolation from renderer, invalid authorization and cancellation.
- 6 badge/platform and MAS entitlement tests passed; plist lint passed.
- The automated tests validate persistence/control flow but do not claim physical MacBook or signed-MAS OS dialog validation. Electron API semantics checked against official app/dialog documentation.

## Device acceptance
With ask-every-time disabled, select the download directory once (settings or permission recovery), save an image, fully quit and reopen, then save another image: no additional authorization picker, file appears in chosen directory and Finder reveals it. Revoke/remove the folder: recovery prompts again; cancel is quiet. Ask-every-time enabled continues to ask for save location as configured.
