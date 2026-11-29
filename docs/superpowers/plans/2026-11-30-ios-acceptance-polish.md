# iOS acceptance polish

User authorized items 1–5 and clarified item 6 should be more compact.

- Sidebar: preserve opening from the left edge toward the right, closing leftward or by tapping the scrim, plus accessible buttons. Add the same direction arbitration to the WebKit note. Isolate per-frame drawer movement from the heavy feed view so dragging does not re-render library records.
- Note: picture control on the leading side, no timestamp, title with trailing breathing room. Preserve transient save/error feedback and all editor actions.
- Drawer labels: give All / Note / Library icons the same 24 pt column, keeping their title origins aligned despite the narrower lock glyph.
- Drawer account: remove plan shortcut and gear; account row remains the settings entry. Keep usage information unless it is itself a plan advertisement.
- Library category: original-color small dots in menu, no dot in the selected toolbar title; balanced compact spacing and 44 pt tap targets.
- Multi-images: iOS only, preserve full aspect ratio and order, lower preview bounds to 160 pt height/220 pt width; single image and Mac unchanged. No fixed/cropped collage.

Validation: existing phone simulator only, one running at a time. Extend drawer/phone acceptance checks before fixes; exercise real WKWebView, library edge open/cancel, scrim swipe/tap, long titles and dark appearance. Screenshot synthetic data. Pure Swift layout and build checks. Each independent requirement locally committed; no final iOS TF unless requested. Previous approved Web work is submitted through PR142 first.
