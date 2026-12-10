# Scratchpad list markers and explicit empty paragraphs

## Cause and change

Adjacent separate unordered-list editor nodes made mdast-util-to-markdown alternate `-` and `*` to preserve list boundaries. The old reader discarded the empty paragraphs represented by additional blank lines, producing differences between the live editor and reopened/synced notes.

Merge adjacent unordered list fragments on read/export without crossing another block or an explicit empty paragraph. Keep ordered numbering, tasks, indentation and inline marks. Restore explicit empty paragraphs from whitespace gaps between parsed blocks (four line endings means one empty paragraph; ordinary two-line block separators do not create one). Handle leading/trailing empty paragraphs, CRLF and gaps inside quotes/list items. Code block contents are untouched. A pristine empty editor remains an empty source.

Use the same source parser/editor serializer for Web, Mac/Windows Electron and the bundled iOS editor. Regenerated the iOS JavaScriptCore parser and editor assets. Empty blocks have visible height in React/native rendering, with the native spacer hidden from accessibility.

No user note or database data was changed. Fixtures are synthetic. Existing notes normalize on subsequent edits/copy; no forced migration.

## Verification

- `npm --prefix web run test:node`: 159 passed.
- Production Web build including TypeScript and native parser manifest verification: passed.
- `list-spacing.browser.mjs`: real editor clipboard payload, visible empty paragraph and read/export round trip passed.
- `heading-copy.browser.mjs`: heading levels, mixed selection and paste into Synca passed.
- `note-copy-tab.browser.mjs`: persisted list Tab/outdent and rich/plain clipboard in light/dark passed.
- `note-placeholder.browser.mjs`: blank/empty-heading behavior in light/dark passed.
- `native-note.browser.mjs`: shipped iOS editor bundle regression passed in headless Chrome; not a physical iPhone run.
- JavaScriptCore-compatible parser bundle compared with Web on corpus plus spacing fixtures: passed.
- `swiftc -parse MarkdownDocumentView.swift`: passed; not an iOS device build.

## Acceptance

In the updated scratchpad, copy a consecutive list: bullets should all be `-`, without artificial blank rows between fragments. Leave a blank paragraph between two lists, switch pages/reopen and copy again: the gap must remain. Check headings, nested indentation and code-block spacing remain unchanged.

Older client versions still use their old parser; update clients before cross-device acceptance.

## Follow-up: preserve marker choice (supersedes marker normalization above)

User narrowed the fix: do not force `-`; support `-`, `*`, `+`, preserving deliberate blank paragraphs without artificial ones.

- Removed unconditional merging of adjacent unordered-list nodes from parser/export.
- Retain the original Markdown bullet as editor list metadata. Typing and internal rich clipboard also retain it; HTML without marker metadata uses the default marker.
- Export adjacent unordered lists with a single newline, without manufacturing blank paragraphs or alternating their markers.
- Added missing `+` recognition to Web/native plain-Markdown paste handlers.
- Stop inserting synthetic trailing paragraphs after lists; preserve user-created paragraphs.
- Native editor now uses the same plain-text clipboard serializer as Web/desktop and restores its own rich clipboard slices directly.

Validation on the corrected implementation: 160 Node tests; TypeScript/production build; actual Web clipboard and all three typed/pasted markers; native production-bundle clipboard, plus-only paste and existing editor regressions; light/dark placeholder/clearing/undo/page-switch tests; list indentation/copy regression. All passed. Physical iPhone/Windows application execution was not performed; shared source and shipped native editor assets were exercised.
