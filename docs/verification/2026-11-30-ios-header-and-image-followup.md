# iOS header and image follow-up

## Accepted behavior

- Library uses the desktop Lucide LockKeyhole vector, rendered as a template in the existing 24 pt sidebar icon column. The collect action and empty state use the same artwork. Existing Lucide attribution is retained.
- Note photo insertion lives in the right native toolbar group immediately before Search and Refresh. There is no normal saved-time label.
- All, categories, Note and Library share the same 44 pt sidebar target and title origin. Phone titles have an 84 pt maximum to reserve room for trailing actions; long titles truncate while their full accessibility labels remain available. iPad titles are not capped.
- Three images prefer one row, preserving original proportions and order, with a 56 pt minimum packing width before wrapping. Extremely narrow originals remain constrained by the row height rather than being enlarged beyond it. Single-image and desktop behavior are unchanged.

## Verification

Tests used an isolated bundle, synthetic records and a loopback fixture server on the existing iPhone 17 simulator (iOS 27.0). No production account data was changed.

- `/tmp/synca-ios-header-unified2.xcresult`: CompactImageTests/testLibraryMixedImagesStayCompactAndOpenInOrder passed; IOSAcceptancePolishTests/testLibraryDrawerAndCategoryMenu passed. The mixed image row measured 338 x 126.67 pt, with widths 168.67 / 58.33 / 95 pt and 8 pt gaps; original preview order verified.
- `/tmp/synca-ios-header-final.xcresult`: IOSAcceptancePolishTests/testNoteEdgeDrawerAndHeader passed. Photo/Search/Refresh order, visible title, light/dark screenshots, edge drawer and editing/save were verified. Other header assertions in this earlier run failed and were subsequently corrected/retested; this is not reported as an entirely passing run.
- `/tmp/synca-ios-long-header-final.xcresult`: IOSAcceptancePolishTests/testOtherHeaderLayouts passed, TEST SUCCEEDED. All/category/library title alignment, English long category and XXXL text tested. An actual overflow regression found in the previous run was fixed by capping and retaining the library title label width. Search and Refresh remain directly available.
- `git diff --check` passed.

Final screenshots: `/Users/haer/Documents/ChatGPT/Synca/acceptance/ios-header-unified-20261130/`:

- `note-header-light.png`, `note-header-dark.png`
- `header-all-light.png`, `header-category-light.png`, `header-library-light.png`
- `sidebar-library-icon-light.png`
- `header-long-category-large-dark.png`, `header-library-long-category-large-dark.png`
- `library-compact-mixed-images-light.png`, `compact-images-third-original-preview.png`

This batch is locally committed, not newly distributed through TestFlight. Physical-device acceptance remains pending the next package. Mac screenshot timing and permission evidence are recorded separately in `2026-11-30-capture-startup-and-permission.md`.
