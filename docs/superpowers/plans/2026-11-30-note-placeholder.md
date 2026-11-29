# Note Markdown empty-state correction

Goal: retain immediate Markdown conversion, show localized empty-heading hints, and never mistake an empty formatted block for a blank note.
Approved scope: Web and shared Mac/Windows renderer; Preview only; local commit. The user explicitly rejected moving the existing blank-note placeholder. Do not change its copy, padding, width, float or positioning.

Approach: add a view-only ProseMirror plugin to the desktop/web MarkdownEditor. A blank note is exactly one empty plain paragraph. Empty headings show level-specific placeholder decorations; lists/quotes/code retain their structures without the general hint. No placeholder text enters Markdown or undo history. Keep existing upstream input rules and key bindings unless behavioral testing finds a defect.

- [x] Write browser regression against the real acceptance surface: heading conversion does not resurrect the general hint; six heading levels, text/deletion, Backspace and undo; lists/quote/code; save/reload and light/dark layouts.
- [x] Observe the current failure, then implement the minimal plugin, localized labels and heading-only CSS. Existing blank-note CSS must remain unchanged.
- [x] Run targeted regressions and production Web/shared desktop renderer builds; inspect screenshots at desktop widths in both themes. Check the diff and get a fresh review.
- [x] Commit locally, deploy only Preview frontend with existing routing preserved; verify published assets and record evidence. Do not merge, TF, replace native installs or deploy production.

Review focus: hint text must not serialize; empty formatted structures must not trigger the whole-note hint; input-rule undo and Backspace must work; updates must react to language/selection/remote content; empty-note geometry must be unchanged.
