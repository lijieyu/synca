# Note Markdown empty-state correction

## Scope and decisions

User-approved: Web plus the shared Mac/Windows renderer; Preview first, local commit.
The reported blank-note position was explicitly retracted by the user. Its copy,
padding, dimensions and existing root placeholder CSS are unchanged.

Immediate Markdown input rules remain. Empty headings show localized level hints.
An empty formatted structure is not a blank note. Hints are view-only decorations,
not document content. No native install replacement, TF or production deployment.

## Verification

- `node web/tests/note-placeholder.browser.mjs`: RED before fix at the reported
  `# ` whole-note-placeholder regression; GREEN after fix in light and dark.
- Real shared application surfaces, synthetic account data only, external requests
  blocked. Six heading levels, type/delete, empty-heading Backspace exit and
  `Meta+Z` restoration of literal `# ` passed. List/ordered list/quote/code keep
  structural feedback without showing the general hint.
- Empty H2 saves as `##\n`, with no hint text. Reload preserves the heading.
  Live English, simplified and traditional Chinese hint switching passed.
- 900, 1280 and 1600 px windows checked; heading hints stay in the content column.
  Empty-note typography/spacing at 1280: padding 24px 142px, 15px font, 27px line
  height, original float:left hint unchanged. Screenshots visually inspected.
- `npm --prefix web run test:node`: 127 passed, zero failures.
- `npm --prefix web run build`: passed.
- `npm run build:ui` in desktop: passed, including the desktop frontend patch.
  This generates the renderer shared by Mac and Windows; no new installers yet.
- Both builds retain the existing >500 kB chunk-size advisory; no build errors.
- Fresh independent review: no blocking findings; diff whitespace check passed.
- Targeted ESLint: zero errors; three existing hook-dependency warnings remain
  in unrelated `revealMatch`/`finishDrag` effects.

Evidence: `/Users/haer/Documents/ChatGPT/Synca/acceptance/note-placeholder-20261130/`
contains light/dark blank, empty heading and typed heading captures, wide/narrow
captures and `results.json`.

## Acceptance

Open Preview → 便笺. At an empty paragraph type `# ` or `## `; see a heading hint,
then enter text and see it disappear. Clear heading text and press Backspace to
return to normal text. Immediately after conversion, Undo restores the literal
Markdown prefix. Existing empty-note placement must match the previous version.

## Preview delivery

- Implementation: local commit `e28291e`.
- URL: https://synca-preview.haerth.cn/
- Published release: `/opt/synca-preview/web-releases/20261129T194722Z-e28291e-web`.
- Deployment exited 0; authenticated HTML, assets and logo verified.
  `productionUnchanged: true`; existing Preview API routing preserved.
- Local screenshots use synthetic acceptance data, not the user's actual note.
