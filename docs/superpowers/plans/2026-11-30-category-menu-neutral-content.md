# Category menu and neutral Markdown surfaces

> Execute inline on existing dev; preserve unrelated changes. User approved this design in chat. No additional design approval or release branch.

**Goal:** Refine category-menu spacing across clients and reserve purple for emphasis, with neutral Markdown content surfaces.
**Architecture:** Keep existing React/SwiftUI menus and native presentation. Separate content surface colors from selection colors. No data/API changes.
**Spec:** Approved November 30 discussion: iOS 20pt horizontal and 10–12pt vertical inset, minimum 48pt rows; desktop 16px horizontal and 8px vertical inset, 36px rows. All-category label aligns with category labels using an empty dot slot. Numbers align separately from checks; zero stays hidden. Native system materials and dynamic text remain.
**Alternatives:** Rejected tinting mobile content purple and replacing native presentation. Chosen neutral content with platform-native chrome; desktop brand accents unchanged.

- [x] Update shared category menu and category submenu spacing; preserve keyboard navigation and window drag exclusions.
- [x] Align iOS library rows and increase scrollable content insets without reducing touch targets or clipping large text.
- [x] Separate Web record/note code and table surfaces from selection. Keep native gray surfaces and align the native note/inline-code treatment.
- [x] Verify actual Electron Mac/Windows/Web styles in both themes; capture neutral record and note samples. Reuse one existing iPhone simulator for both themes and large text, then shut it down.
- [x] Inspect screenshots, build affected code, local commit and Preview-only deployment. No TF or production deployment.

## Approved follow-up: overview icon and wider leading inset

- Replace the empty all-category slot with the existing neutral four-square overview symbol.
- Use a fixed 16px/pt icon slot, with 8px/pt category dots centered inside.
- Desktop effective leading inset: 20px; iOS: 24pt. Preserve trailing count/check spacing.
- Apply the desktop alignment to record category submenus as well.
- Verify light/dark, keyboard/count behavior, native large text; commit locally and deploy Preview only.
