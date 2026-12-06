# Save actions — 2026-12-06

## Scope
- Electron macOS/Windows: completed downloads reveal the actual final path using the system file manager. Save As also reveals the selected destination. Cancellation, interruption, destroyed windows and stale sessions do not reveal. File-manager failure does not misreport a successful write as failed.
- iOS: pure single-image records (legacy image and composed text representation) expose Save / Copy / Complete. Move to Library remains in the context menu; composed single-image context menus also expose Save. Text, multiple images and mixed records keep their existing inline actions.
- Existing image viewer saves its currently selected image, so multi-image and mixed records remain per-image saves. Uses existing Photos permissions, error presentation and accessibility/haptic feedback. Resolving the owned asset prevents duplicate save requests and checks the active account and asset expiry.

## Verification
- `node --test desktop/download-feedback.test.cjs web/tests/downloads.test.mjs`: 7 passed.
- Electron platform/context-menu syntax checks passed.
- `bash ios/Tests/run-message-markdown.sh`: passed 18 shared fixtures, including owned-image extraction for single images, repeated images and captions.
- iOS simulator generic build passed; no simulator was booted.
- Independent read-only code review: no blocking findings.

## Device acceptance still needed
1. Desktop: save image/file, including Save As to a different directory; file manager selects the actual file. Cancel the dialog: no success toast or file manager.
2. iPhone: old and newly sent pure single image show Save / Copy / Complete; long press can Save and Move to Library.
3. Multiple images and mixed content: open the viewer, switch images, save each; verify the selected image in Photos.
4. Deny Photos permission: clear failure feedback. Repeat save while loading: no duplicate writes.

No physical-device photo-library or Windows Explorer interaction was claimed in this change. No release performed.
