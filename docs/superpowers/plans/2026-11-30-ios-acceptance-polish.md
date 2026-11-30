# iOS acceptance polish

User authorized items 1–5 and clarified item 6 should be more compact.

- Sidebar: preserve opening from the left edge toward the right, closing leftward or by tapping the scrim, plus accessible buttons. Add the same direction arbitration to the WebKit note. Isolate per-frame drawer movement from the heavy feed view so dragging does not re-render library records.
- Note: picture control on the leading side, no timestamp, title with trailing breathing room. Preserve transient save/error feedback and all editor actions.
- Drawer labels: give All / Note / Library icons the same 24 pt column, keeping their title origins aligned despite the narrower lock glyph.
- Drawer account: remove plan shortcut and gear; account row remains the settings entry. Keep usage information unless it is itself a plan advertisement.
- Library category: original-color small dots in menu, no dot in the selected toolbar title; balanced compact spacing and 44 pt tap targets.
- Multi-images: iOS only, preserve full aspect ratio and order, lower preview bounds to 160 pt height/220 pt width; single image and Mac unchanged. No fixed/cropped collage.

Validation: existing phone simulator only, one running at a time. Extend drawer/phone acceptance checks before fixes; exercise real WKWebView, library edge open/cancel, scrim swipe/tap, long titles and dark appearance. Screenshot synthetic data. Pure Swift layout and build checks. Each independent requirement locally committed; no final iOS TF unless requested. Previous approved Web work is submitted through PR142 first.

## Follow-up accepted corrections

- Photo action belongs to the right group immediately before Search, not the leading title group. Compose photo + shared workspace actions in one trailing toolbar group to make ordering deterministic while retaining existing search/refresh behavior.
- Use the exact desktop Lucide LockKeyhole vector for library entry, empty state, and collect actions, with template coloring and the existing Lucide license.
- Unify phone title geometry: a shared 44 pt sidebar glyph slot followed by title content, no compounded library-only horizontal padding. Retain 44 pt tap height, original menu behavior, count badges and truncation. Review All, normal category, Note, Library, plus long English category at enlarged Dynamic Type.
- User explicitly chose compact multi-image packing with ~56 pt minimum thumbnails, preferring one row when possible. Preserve ratio/order and 160/220 pt size caps; single images and desktop unchanged.
- User also reported macOS screenshot startup latency and recurring screen-recording permission requests. Investigate and fix desktop screenshot path independently, preserving prior no-focus-jitter behavior. Do not claim real capture latency from fixture-only timing; distinguish signature-bound TCC state from permission-probe bugs. No installed app replacement or TCC reset without coordinating recovery.
