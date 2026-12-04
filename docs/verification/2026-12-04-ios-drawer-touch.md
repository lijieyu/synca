# iOS drawer drag versus category activation

## Reproduction and cause

The drawer uses a simultaneous drag gesture, so a SwiftUI Button can still receive its touch-up action after horizontal dragging. In the unmodified production-source fixture, the added UI test switched from All (50 pending) to Life while dragging a category. The baseline run reported three assertions failing.

## Fix

- Suppress drawer controls when the gesture has been classified as horizontal.
- Guard category, close, management, add and account actions synchronously as well.
- Keep suppression through the final touch event; release it in the existing next-main-loop gesture cleanup, including cancellation.
- Only the lightweight drawer layer observes suppression. Vertical scrolling, drawer layout, animation and accessibility escape are unchanged.
- Give the close button a unique accessibility identifier; the older test's generic Cancel lookup matched multiple elements.

## Validation evidence

- Baseline: `/tmp/synca-drawer-before2.xcresult` reproduces category switching.
- Fixed: `/tmp/synca-drawer-after.xcresult` passes category right drag, short left drag, full closing drag, subsequent intentional tap, and scrim swipe/tap regression.
- The feed-position test in that run was blocked by ambiguous Cancel lookup; it is rerun separately after using `drawer-close`.
- Existing iPhone 17 simulator only, fixture account and local server; no production records or account credentials used. Physical-device acceptance remains necessary.
- Final targeted rerun: `/tmp/synca-drawer-final.xcresult`, `testDrawerDragDoesNotScrollFeed` passed; TEST SUCCEEDED. This covers unchanged feed position, cancelled partial opening and ordinary vertical scrolling.
- All three drawer cases passed across the fixed run and corrected-selector rerun. Simulator shut down after testing.
