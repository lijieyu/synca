# Round 3 image actions handoff

Implemented Task C in the existing working tree; no commit, browser run or deployment from this agent.

## Behavior

- Record copy classifies plain text, single owned image, multiple images without caption, and mixed caption. Single image writes real PNG; mixed copy respects server-declared composition suffixes even after unfinished Markdown fences, and retains caption formatting without owned-image nodes/reference definitions/internal URLs. Multiple-image copy remains visible disabled with explanation.
- Right-click/focused image context targets exactly that resolved image; other record actions remain. Hover/focus copy buttons and viewer copy use the authenticated helper; browser ClipboardItem is registered during the gesture, including when asset lookup is asynchronous.
- Account/token checks run before fetch and immediately before releasing bytes after fetch/PNG conversion; expired/foreign asset resolution and denied clipboard writes reject. Desktop existing main-process guard was independently confirmed by root to recheck token/expiry before native clipboard.write.
- Note × removes one image atomically and is undoable, including a last image in a table cell. Dedicated drag handle replaces the arrow, image body remains preview. Alt+left/right reorders within row; Alt+up/down splits a multi-image row. Persistent drop indicator is updated in place and internal child dragleave does not clear it.
- Records wrap with 80% intrinsic flex basis, at least min(intrinsic width,128px); single image retains intrinsic basis, no upscaling. Note rows remain manually grouped. Classes unchanged for root folding integration.
- Search reveal accounts for new absolute overlay and scrolls .scratch-content without document or selection changes.
- Category context option passes color/colorHex to root's shared interface.

## Files owned

web/src/components/{MarkdownEditor.tsx,MarkdownEditor.css,MarkdownImage.tsx,MarkdownImage.css,ImagePreview.tsx,ImagePreview.css,MessageBubble.tsx}
web/src/utils/{clipboard.ts,imagePreview.ts,imageCopyPolicy.ts,editorImageActions.ts}
web/tests/{image-actions.test.ts,image-clipboard.test.mjs,run-clipboard-tests.mjs}

Locale additions: /private/tmp/synca-r3-images-locales.json (en, zh-Hans, zh-Hant; dotted keys).

## Verification

- `node --test web/tests/image-actions.test.ts web/tests/image-clipboard.test.mjs web/tests/editor-images.test.ts web/tests/image-presentation.test.ts`: 23 passed initially; added unfinished-caption composition regression subsequently passed with 7/7 focused tests (24 combined).
- `cd web && node tests/run-clipboard-tests.mjs`: desktop dispatch/error propagation, browser text and protected PNG copy passed.
- `cd web && npx tsc -b --pretty false`: passed after initial Task C integration. Final recheck after the composition regression found only concurrent root changes: MessageListView.tsx:830 unresolved loadMessages. No Task C TypeScript errors.
- New classification, session, undo and context tests were observed failing before implementation, then passed. Clipboard integration mock verifies actual helper invocation, stale asynchronous bytes rejection, foreign lookup rejection, real image payload, expiry rejection and permission failure.

## Remaining root QA

- Browser actual drag/reorder/delete/undo; image right-click second/third image; paste a copied image in a receiving application. Node tests do not prove OS clipboard integration or drag hit-testing.
- Inspect 12 mixed-aspect images, narrow viewport/dark mode and hover/focus accessibility; root folding CSS changes can affect geometry.
- Viewer small viewport: percentage hidden under 420px to keep six 44px toolbar controls within 320px.
- Run image-actions.test.ts explicitly: current package test:node named TypeScript list does not yet include this new file (image-clipboard.test.mjs is included by wildcard). Root may add it to package script when integrating all new tests.
