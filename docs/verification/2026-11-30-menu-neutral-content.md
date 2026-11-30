# Category menu and neutral Markdown surfaces

## Approved scope
- All-category and category names share the same text column; the all-category row reserves a non-accessible empty dot slot.
- Web/Electron category menus have 8px outer padding plus 8px row padding; category submenus use the same inset and width. Counts/checks remain independent columns, zero counts stay hidden.
- Native library menu uses 20pt horizontal and 12pt vertical content inset, preserving 48pt minimum scaled rows and native popover presentation. Decorative checks cap scaling at XXXL while category text follows Dynamic Type.
- Web record/note code blocks, inline code and table headers use a separate neutral surface token. Purple selection and emphasis tokens are unchanged.
- Native record block/table surfaces retain their existing system-neutral backgrounds; inline code gains a system-neutral background. Bundled native note code/table surfaces use neutral theme colors, including an explicit appearance fallback for older WebKit.
- No content, API, account, count semantics or synchronization changes.

## Verification
- Actual Electron renderer: Mac/Windows/Web styles in light/dark pass menu alignment, count columns, zero hiding, mouse/keyboard selection, Escape focus return and native no-drag checks. Record and note code/inline-code/table backgrounds are asserted neutral. Library creation and category reassignment still update counts.
- Final Web production build passed, with the existing bundle-size advisory.
- Production native-note bundle browser regression passed, including neutral backgrounds in both themes, task/table/code rendering, image actions, selection, undo and composition behavior. This is a browser check of the real bundled resources, not a physical-iPhone claim.
- Native Markdown suite passed 18 shared fixtures plus trait/source/long-content checks. Inline code has a background; ordinary bold text does not acquire one.
- Final iOS isolated UI run passed all three tests: light, dark and maximum accessibility text. Screenshot review caught an oversized decorative check at maximum text size; capping only that symbol fixes crowding without reducing category text. Final screenshots inspected; existing iPhone simulator is shut down. Preview delivery receipt is recorded separately after commit.

## Artifacts and limits
- Screenshots: `/Users/haer/Documents/ChatGPT/Synca/acceptance/menu-neutral-20261130/desktop/` and `ios/`.
- Logs: `/tmp/synca-menu-neutral-electron.log`, `/tmp/synca-menu-neutral-web.log`, `/tmp/synca-menu-neutral-native-note.log`, `/tmp/synca-menu-neutral-markdown.log`, `/tmp/synca-menu-neutral-ios-verified.log`.
- Synthetic data only. Windows presentation was exercised in Electron on Mac; no Windows VM installation, TF, merge or production Web deployment in this task.
- Test-fixture issues corrected during verification: JSON containing a Markdown heading must escape `#` for Swift raw-string embedding, and synthetic category colors must use existing enum values. Neither failure involved production account data.
