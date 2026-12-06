# Record menus and saved-file reveal

## Confirmed behavior
- Shared Web/Electron menu: edit when supported, copy, save, Save As, reveal, open, then collect/completion/category, delete. Desktop filesystem actions are omitted in browsers; contextual selection/link actions remain above record actions.
- Pure composed single-image records resolve the same attachment when right-clicking the image or record whitespace. Multi-image/mixed records resolve only the image under the pointer.
- Desktop standard Save, Save As, and viewer Save record the actual destination. Reveal reuses an unchanged existing file; otherwise saves to the configured download directory and reveals it. Filename collisions get a numeric suffix with exclusive copy, never overwrite unrelated files.
- File history persists across app restarts, is isolated by a hashed login session plus media URL, and stores no credentials. Deleted/modified files are not reused. Prior-version downloads and a fresh login have no trusted history and may require a new download; no filename-only guessing or filesystem scan.
- Existing preview/open actions remain. Web/older desktop builds retain browser download fallback via capability detection.

## Validation
- 19 combined tests passed: native attachment bridge, Mac/Windows branches, save dialog cancellation, URL/session/expiry validation, persistent reuse, deleted-file recovery, collision safety, keyboard menu navigation, browser download fallback, download feedback. Additional corrupt-index case passed separately.
- Web production build passed; Electron syntax and diff whitespace checks passed.
- Independent review found the image-viewer bypass and malformed index risk; both corrected before commit.
- Tests exercise native handlers with OS shell calls mocked, using actual filesystem writes and streamed responses. No physical Finder/Explorer or real-device UI acceptance is claimed. No deployment performed.

## Acceptance
1. Save an image/file, then Reveal: selects the same file without creating another copy.
2. Save As elsewhere, restart app, Reveal: selects that path.
3. Remove the saved file, Reveal: downloads to configured directory; existing same-name files remain intact.
4. Single-image whitespace menu includes image copy/save; mixed record whitespace does not save unrelated images.
5. Viewer Save then record Reveal reuses the viewer's saved file. Web still downloads through the browser and opens attachments.
