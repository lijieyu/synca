# Round 2 images handoff

Implemented without dependencies or production data access:
- Composer pending images above text; explicit send and x removal unchanged.
- Shared image rows use actual intrinsic width bounded by 320 px wide / 450 px tall, no expansion, flex shrinking weighted by intrinsic width. Left alignment, 8 px gap / 6 px mobile. Existing standalone image limits preserved.
- Editor drag gives vertical line at actual displayed sibling edges/gap midpoint; outer row gives horizontal line; custom dragging hides ProseMirror cursor. Existing atomic moveImage transaction unchanged, including table edge normalization.
- Shared lazy-loaded in-page viewer. Same record/note gallery (unique resolved owned assets in visual order), 1–5x zoom and reset, pointer pan, previous/next, download, Escape, keyboard arrows/+/- and focus trap. 44 px controls on mobile. Background inert and scroll positions restored on close.
- Authenticated loads only; per-load abort, late-response account check, owned blob revoke on change/close/expiry, visible load/expired errors, retry. Download cancelled if closed/session changed. AuthContext closes on login/logout/storage. Viewer listens to `synca-session-reset`; root must add event dispatch in api.resetSession (requested).
- Viewer import is dynamic; AuthContext imports only tiny helper, not React viewer bundle.

## Verification
- `node --test web/tests/image-presentation.test.ts web/tests/editor-images.test.ts`: 17/17 pass (geometry, account change, failure, late close, gallery scope/order/dedup, existing table/undo/document cases).
- Targeted ESLint on ImagePreview, image utilities, MarkdownImage, MarkdownEditor: pass. AuthContext has pre-existing refreshAccessStatus effect and mixed HMR exports lint errors; not widened into unrelated cleanup.
- Accidental attempt to run existing `markdown-images.test.ts` via node failed because it is a Vitest-style file with extensionless import; not included in normal node suite. No change to that test.
- No full build or browser run, per parallel ownership instruction. Root owns final integration/browser evidence. New test file should be included in final selected test command (test:node explicitly lists .ts files).

## File ownership / suggested serialized commits
1. `fix(composer): show pending images above message input`
   - web/src/components/InputBar.tsx
   - web/src/components/ComposerImages.css
2. `fix(images): keep proportional rows and precise drag insertion`
   - web/src/components/MarkdownImage.css
   - web/src/utils/imageGeometry.ts
   - web/src/components/MarkdownEditor.tsx (root now also owns search changes)
   - web/src/components/MarkdownEditor.css (root now also owns typography/search changes)
   - web/src/components/MarkdownImage.tsx (also viewer integration, can keep with viewer commit instead)
3. `feat(images): add shared authenticated in-page gallery`
   - web/src/components/ImagePreview.tsx
   - web/src/components/ImagePreview.css
   - web/src/utils/imagePreview.ts
   - web/src/utils/mountImagePreview.ts
   - web/src/utils/imagePreviewResource.ts
   - web/src/components/MarkdownImage.tsx
   - web/src/components/MessageBubble.tsx (root now also owns menu integration)
   - web/src/contexts/AuthContext.tsx
   - web/tests/image-presentation.test.ts
   - translations from locale-additions-images.json
   - root one-line api/client.ts session reset event

No staging/commits made. Group image presentation/viewer as one commit if splitting shared MarkdownImage/test dependencies would leave an intermediate broken build.

## Final synthetic browser checks
- Portrait + landscape + small images: compact row at large viewport, same ratio after mobile overflow shrink, 8/6 px gaps, no equal width slots.
- Pending thumbnails above textarea, remove, and only explicit Send saves.
- Editor same-row drag: line between actual images, reorders correctly; top/bottom move to new row; table edge does not split cell geometry; Cmd/Ctrl+Z restores.
- Open image in note/record: stays in page, correct gallery, next/previous, zoom/pan/download; Escape restores previous focus and exact scroll.
- Failed / expired image response: safe message and retry where applicable. Close during pending request and session reset cancel without stale image.
- Test viewer desktop and 320/390 px mobile widths. New root image viewer has its own ARIA dialog; all background app roots inert while open.
