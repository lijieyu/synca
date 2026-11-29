# Desktop upgrade UI and shared account menu

Approved scope: no home update banner at any time; a version-aware up-arrow next to Synca opens the Mac App Store or official Windows download page. Keep download, restart and recovery controls in About, adjacent to version metadata. Remove the standalone sidebar settings button and let the account trigger/popover fill the sidebar. Web shares the menu, with no desktop updater. iOS deferred.

Implementation plan:
1. Remove standalone gear and homepage update surface; compact About update controls and isolate their colors from settings button inheritance.
2. Add a quietly subscribed upgrade link with accessible localized name, fixed trusted destinations, no arbitrary manifest URL. Preserve existing Windows signed updater and Store exclusion.
3. Exercise real shared UI with synthetic desktop capabilities: Web, Mac, Windows; light/dark, narrow/wide sidebar; current/new/error/ready; keyboard and direct destination. Build Web and patched Electron renderer; run updater regressions.
4. Commit locally, deploy only Preview, verify public production remains unchanged. Capture acceptance screenshots.

Review focus: stale update subscriptions, no banner resurrection, Store capability absence, unreadable dark-mode button text, account popover bounds, safe direct link and accessible labels.

Validation results:
- Web production build and Electron shared-renderer build passed.
- `web/tests/upgrade-ui.browser.mjs`: 16 scenarios passed (Web, Mac, Windows, Windows Store × light/dark × Chinese/English). Checked min/max sidebar alignment, keyboard dismissal, upgrade state transitions, fixed link destinations, narrow About layout and actual composited button contrast >= 4.5:1.
- Existing About version browser checks: Web/Mac/Windows, 3 passed.
- Updater, update-policy and Windows distribution tests: 14 passed, including Store disablement and corrupted package rejection.
- Read-only review identified old banner expectations in Electron acceptance smoke; those were updated to enter About. Settings shortcut accessibility metadata moved to the Settings menuitem, and contrast assertion strengthened. No unresolved review findings.
- Screenshots: `/Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-upgrade-menu/` (synthetic account and simulated update catalog, no production data writes).
- Scope of proof: shared UI in Chromium plus successful patched Electron renderer compilation; no new native installer or actual OS update installation run in this task. The older broad Electron smoke still contains unrelated legacy scratchpad flows and was not run end-to-end here.
- Preview deployed successfully: `/opt/synca-preview/web-releases/20261129T123252Z-0340602-web`. Authenticated HTML, assets and logo verified; `productionUnchanged: true`. Public URL: https://synca-preview.haerth.cn/. Local implementation commits: `157a9d1`, `0340602`.
