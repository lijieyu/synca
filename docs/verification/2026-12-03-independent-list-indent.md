# Independent note list indentation

Approved interaction: Tab offsets the current list item, or the selected items;
the first sibling works without a preceding parent. Shift+Tab reduces the offset.
Existing nested Markdown lists are retained. Selecting a parent and descendants
adds the offset once, and does not double-indent the descendants. Maximum: 8 steps.

Implementation: shared Tiptap command and list-item attribute; one step is 1.35em.
Persistence uses leading U+2003 EM SPACEs in the first item paragraph, with the
shared parser restoring the attribute. No private HTML tags, database changes,
empty parent items, or migration of untouched notes. Older clients retain these
as text spacing; their marker alignment is not identical to updated clients.
HTML clipboard retains the attribute/style. Plain-text clipboard uses Markdown
with ordinary indentation; independent first-item indentation is not a portable
CommonMark hierarchy and external readers may normalize it.

Validation:
- Real-browser light/dark: first item, nested first item, partial multi-selection,
  all items, unaffected siblings, save/reload, clipboard Markdown and HTML.
- Existing browser regressions: indent/outdent/undo, partial copy/internal paste,
  no stray canvas focus outlines, retained keyboard focus indicators.
- 16 Node parser/editor/bundle tests passed, including tasks and ordered lists.
- Swift shared renderer/parser suite passed (18 fixtures plus independent-item
  paragraph indentation assertion and large-document heartbeat check).
- Web production build and Mac/Windows shared renderer build passed.
- Native note JavaScript regenerated. No device package installed or deployed.

Screenshots: `/Users/haer/Documents/ChatGPT/Synca/acceptance/2026-12-03-independent-indent/`.
