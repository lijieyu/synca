# Category menu overview icon and leading inset

Approved follow-up to the neutral-content/menu polish. Shared Web/Electron menus now use a neutral LayoutGrid icon for all categories and a fixed 16px icon column. Category dots stay 8px and centered. Effective leading inset is 20px; trailing padding remains 8px. Record category submenus use the same inset/column. Native library rows use square.grid.2x2 in a 16pt column, leading 24pt and trailing 20pt.

Validation:
- `npm --prefix web run build`: passed (existing bundle-size warning).
- `desktop/header-category.smoke.mjs`: passed Mac-window, Win-window and Web in light/dark. Checks effective inset 20px, icon width 16px, visible overview SVG, right padding 8px, label/count alignment, hidden zero counts, keyboard focus, no-drag and count mutations. Windows style was exercised in Electron on Mac, not a Windows VM.
- Isolated iOS LibraryCountsTests: 3 tests passed, 0 failures (light, dark, accessibilityXXXL). Simulator is shut down. Default-theme screenshots visually checked. At maximum accessibility text size the existing fixed-width menu truncates long names; selection/scrolling and VoiceOver labels remain functional. No claim of untruncated extreme-size text.
- `git diff --check`: passed. No data/API changes. Unrelated Apple support draft preserved.

Evidence: `/Users/haer/Documents/ChatGPT/Synca/acceptance/menu-inset-20261130/` with desktop and ios subdirectories. Xcode result: `/tmp/synca-menu-inset.xcresult`.

Release scope: local commit and Preview only. No production deployment, TF build, or installed client replacement.
