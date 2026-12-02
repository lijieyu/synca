# Compact record fold verification

Scope: record rendering in Web/Electron and shared native MessageBubbleView; scratchpad and stored content unchanged.

## Behavior

- Keep existing trigger bases (Web 450 px text / 675 px mixed; native responsive reading-height base / 1.5x mixed), allowing three extra body lines before folding.
- Collapse overflowing text and mixed records to the same six-body-line preview. A clipped image is allowed; a short bottom fade indicates continuation.
- Image-only records stay full. Dynamic font metrics increase preview and allowance.
- Existing search expansion and collapse callbacks retained. Keyboard focus on a clipped link reveals it, including the browser's automatic hidden-container scroll case.

## Checks

- `node --test web/tests/record-fold.test.ts web/tests/record-image-layout.test.ts web/tests/image-presentation.test.ts`: 13 passed. New policy tests were first observed failing against the old implementation.
- `npm --prefix web run build`: passed (existing chunk-size warning).
- `node build-ui.mjs` in desktop: passed; Mac/Windows share this renderer.
- `node desktop/record-fold.smoke.mjs`: nine behavioral checks passed in real Electron at 1120 and 390 px: equal preview, expand/collapse, pure images, moderate text, keyboard reveal, responsive width, font size, late image sizing, light/dark.
- Native isolated app compiles real production sources; synthetic records, no user account writes. UI tests: 2 passed (`/tmp/synca-fold-ios-r2.xcresult`), exercising equal preview heights, expand/collapse, pure images, moderate text and accessibility font size. Image placeholders in the isolated native fixture still exercise the production image-row geometry; this is not a network-image test.
- Independent code review found no actionable regression.

Screenshots: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-记录智能折叠/`.
No deployment, package replacement or TF in this change.
