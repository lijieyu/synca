# iOS acceptance polish — 2026-11-30

## Delivered locally

- `a63b1c9`: multi-image record previews use 160 pt maximum height / 220 pt maximum width on iOS; preserve image ratio, order and full-image viewer. Single images and desktop sizing unchanged.
- `8d2c1fb`: note image control leading, timestamp removed; compact library header, original-color 8 pt category dots in native menus, no selected-category toolbar dot.
- `9a74385`: drawer account entry removes plan shortcut and gear, retains account/settings access and daily usage.
- `d3b21be`: All / Note / Library symbols share a 24 pt column; titles align despite the narrow lock glyph.
- `90d43e1`: feed and WKWebView share left-edge pan arbitration; only drawer layer observes per-frame motion, avoiding feed/editor rebuilds during dragging. Scrim swipe/tap and cancellation preserved.

Previous accepted Web/desktop note placeholder work merged separately in PR142:
https://github.com/lijieyu/synca/pull/142
Merge: `049c7a05581906483afd16f7a72af05824ef00a2`.
Common corpus, Windows x64 and Windows arm64 checks passed. A test fixture dependency omission was corrected in `e9732b5`; 58 desktop checks passed. These new iOS commits remain local and were not included in that PR.

## Verification

- `bash ios/Tests/run.sh`: exit 0, including compact image layout, original aspect/order, narrow widths, single-image/desktop sizing, record/session/category regressions.
- Existing iPhone 17 simulator, EverBond-TF-20261022, iOS 27.0; one simulator only, isolated app ID `org.haerth.synca.iospolishqa`, synthetic account, loopback service only.
- Production configuration simulator build succeeded. Five unique UI cases passed across the final run and note-only correction run:
  - CompactImageTests/testLibraryMixedImagesStayCompactAndOpenInOrder
  - DrawerGestureTests/testDrawerDragDoesNotScrollFeed
  - DrawerGestureTests/testScrimDismissesBySwipeAndTapWithoutMovingFeed
  - IOSAcceptancePolishTests/testLibraryDrawerAndCategoryMenu
  - IOSAcceptancePolishTests/testNoteEdgeDrawerAndHeader
- Actual 4:3 / 0.46 / 0.75 image bounds: 213.33×160, 73.67×160, 120×160; group 295×328 pt. Third image opens at 3 / 3. Pure layout comparison at 300 pt: 423 → 328 pt group height.
- Light/dark note and category menu screenshots inspected. Side drawer screenshot confirms all three title origins align. Menu colors preserved. Account shows no plan shortcut/gear.
- Note edge-open, scrim dismissal, text editing and save verified against loopback saved content. Repeated library opening/closing tested with 50 records. Horizontal gestures preserve feed position; mostly vertical gestures remain scrolling; short drags settle correctly.

Evidence: `/tmp/synca-ios-polish-final.xcresult` (four cases pass), `/tmp/synca-ios-polish-note-verified.xcresult` (note case passes, TEST SUCCEEDED). Screenshots: `/Users/haer/Documents/ChatGPT/Synca/acceptance/ios-polish-20261130/`.

Test corrections: a short parity feed cannot prove vertical scrolling, so drawer regression uses the long-feed launch fixture; hit testing waits for the drawer animation to settle. SwiftUI combines a single-title button's accessibility frame, so title alignment is visually inspected rather than comparing that frame with a multi-label button. The editor test taps actual text rather than the editor's geometric center, which can land on a noneditable image block. Production code was unchanged during these test-only corrections.

## Real-device acceptance

1. All / Note / Library: compare aligned drawer titles; account remains tappable without plan/gear.
2. Note and Library: open from the left edge toward the right; close by left swipe on right-side scrim or tapping it. Cancel a short drag and try vertical scrolling. Confirm smoothness on physical iPhone.
3. Note: photo control at left, no timestamp; edit/save after opening and closing sidebar.
4. Library: selected title has no dot; dropdown shows small correctly colored dots in light/dark modes.
5. Three mixed-ratio photos: compact preview, original order/aspect, tapping each opens the correct full image.

Physical-device smoothness is still user acceptance; no frame-rate claim based on simulator automation. No new iOS TF submission in this task. Follow-up icon discussion: desktop uses Lucide LockKeyhole; recommended reusing its silhouette on iOS, not yet changed pending the design decision.
