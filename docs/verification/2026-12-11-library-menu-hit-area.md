# Desktop library menu hit area and badge

## Change
- Desktop header has Electron `app-region: drag`. Category trigger already opted out, but its body-portaled menu did not. The menu can overlap the header, matching the reported first-row upper-half dead zone. Add `app-region: no-drag` to the complete category menu on Mac and Windows.
- Desktop (>=640px) library count badge: minimum width/height 22px to 18px, padding 0 5px, font weight 600 to 400. Larger counts can expand; existing category colours and mobile layout retained.

## Validation boundary
- Targeted whitespace/diff check passed; scoped CSS-only change.
- Native Electron fixture was launched using the current runtime and project styles. CUA could not acquire the native app reliably (ambiguous Electron bundle identifier, then timeout/expired continuation). No successful native hover/click observation or screenshot was obtained. Test process stopped.
- Mac upper-half hover/click, retained header dragging, Windows native hit testing and full light/dark visual acceptance remain unverified. No release or installed-app replacement performed.

## TF release verification

Integrated onto main cf384ef2. Actual Electron UI build (`node build-ui.mjs` from desktop/) passes TypeScript and Vite. Inspected compiled CSS: complete Mac/Windows menu surface has `app-region:no-drag`, and desktop badge includes 18px minimum width plus regular weight. Targeted diff check passes. Native hover/click acceptance remains unverified as documented above; user authorized TF for acceptance. Web production is not deployed in this batch.
