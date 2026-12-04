# Cancel placement and note Tab acceptance

- iOS: attachment controls remain left; cancel is immediately before send, with a reserved 44-point target so upload start does not resize input. Hidden cancel is not accessible or tappable.
- Web/shared desktop: narrow composer follows the same order; cancel and send targets remain 44 pixels wide. Existing desktop placement remains right-aligned.
- Notes: Tab inserts four spaces in empty/plain paragraphs, preserves independent list indentation, and handles mixed selections in one undo step. Shift+Tab outdents without moving focus. Table navigation remains delegated to table shortcuts.
- iOS local editor bundle regenerated from the shared editor.

## Validation

- `node --test web/tests/list-indent.test.ts`: 7/7 pass, including mixed-selection undo and next-paragraph selection boundary.
- `node web/tests/note-copy-tab.browser.mjs`: pass in light/dark, including empty line, undo, Markdown clipboard and persisted reload.
- `node web/tests/native-note.browser.mjs`: pass against generated iOS editor bundle.
- `node web/tests/composer-cancel-placement.browser.mjs`: pass at 390/1280 widths, light/dark; input bounds stable, cancelling preserves text and image.
- `npm --prefix web run build`: pass.
- iOS Simulator generic build, code signing disabled: BUILD SUCCEEDED. No physical-device validation claimed.
- Full node suite: 149 pass, one failure in unchanged `locales.test.mjs` (collection count translation key parity).
- Independent review: mixed selection and boundary fixes passed; no blocking findings.

Screenshots: `/tmp/synca-composer-cancel/390-light.png`, `/tmp/synca-composer-cancel/390-dark.png`, `/tmp/synca-composer-cancel/1280-light.png`, `/tmp/synca-composer-cancel/1280-dark.png`.
