# Library header click and capture hint follow-up

## Library category trigger

The library filter moved beside the title, outside `.header-actions`. Both native window styles mark the entire header as `app-region: drag`, but only the trailing actions opted out. In a real Electron renderer, the filter's computed app-region was `drag`; its new regression failed with `drag !== no-drag`. The menu's React path remained functional through accessibility activation, so category data and menu state were not the cause.

A narrowly scoped `no-drag` rule now excludes the category trigger for Mac and Windows. Header blank space remains draggable. No Web menu implementation or layout changed.

`node desktop/header-category.smoke.mjs` passed six Mac-style / Windows-style / plain-Web, light/dark cases in Electron. Tests assert drag-region boundaries, pointer open/select, keyboard open/Escape and focus restoration. Screenshots: `/Users/haer/Documents/ChatGPT/Synca/acceptance/header-category-20261130/`. Windows styles were exercised in Electron on Mac; a Windows VM run and MacBook physical trackpad acceptance were not performed in this batch.

## Capture instruction banner

The permanent top instruction text is now hidden during normal capture, including initial HTML before the first frame. The same status surface remains visible for real errors. Accessible canvas instructions and tool labels remain intact.

- Before fix, `capture-ux.browser.mjs` failed its initial hidden-banner assertion.
- After fix, six platform/scale cases passed (macOS and Windows, DPR 1 / 1.25 / 2), including toolbar, magnifier, resizing, pixel dimensions and overlay reuse.
- Real Electron `capture.smoke.mjs` passed with exit 0, including deliberately failed copy/save showing error feedback, successful retry, PNG clipboard readback and save, annotations, cancellation, stale-frame rejection and native panel reuse. Expected fault-injection errors appear in its log.
- Logs: `/tmp/synca-header-category-before.log`, `/tmp/synca-header-category-after.log`, `/tmp/synca-capture-hint-before.log`, `/tmp/synca-capture-hint-after.log`, `/tmp/synca-capture-no-hint-smoke.log`.
- Local commits only. No replacement of the installed TestFlight app, new TF build or production deployment.
