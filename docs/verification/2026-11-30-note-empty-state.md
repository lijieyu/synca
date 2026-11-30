# Empty note placeholder and return focus — 2026-11-30

## Root cause
- The heading-placeholder change required exactly one empty paragraph for the whole-note hint. The trailing-node extension appends a paragraph after lists/quotes; backspacing out of the emptied block leaves multiple empty paragraphs, which failed that condition.
- Returning to the mounted note restores its selection. A selection on a later blank paragraph therefore remained there. Removing a paragraph could accidentally restore the old single-paragraph condition.
- Previous select-all/delete coverage collapsed the document to one paragraph and missed sequential deletion out of formatted blocks.

## Fix
- Share a blank-note predicate: every top-level block must be a plain empty paragraph. Empty headings, lists, quotes and other formatted blocks retain their structural feedback.
- On a new focus request, place the selection at the beginning only when the whole note is blank. Preserve nonblank selection, document structure and undo history.
- No layout, saved-content, server or synchronization changes. Web and Electron use the same modified component; no client package is installed in this task.

## Verification
- Real Chrome keyboard regression initially failed for list exit (`none` instead of placeholder), and separately for return focus (position 5 instead of 1).
- Final browser run passed in light and dark: unordered/ordered/task lists and quotes, sequential deletion, undo/redo, multiple blank paragraphs, switching away/back, unchanged document structure and nonblank selection.
- Existing six heading levels, empty-heading save/reload, Chinese/Traditional Chinese/English and responsive-width cases also passed. No page errors.
- `npm --prefix web run build` passed; existing bundle-size advisory remains.
- Screenshots/results: `/Users/haer/Documents/ChatGPT/Synca/acceptance/note-cleared-lists-20261130/`.
- Preview delivery receipt is recorded separately after local commit. No TF, merge or production deployment.
