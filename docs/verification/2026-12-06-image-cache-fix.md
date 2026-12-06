# Image cache fix

## Policy
- Electron Mac/Windows: private disk cache, no product-level byte cap or display TTL. Attachment expiry is authoritative; null expiry persists. Startup and 60-second sweeps remove expired entries; reads reject expired entries immediately. Bounded renderer memory can be refilled from disk without another network request. Session-hashed keys isolate logins; app restarts with the same session reuse files. A fresh login token gets a separate namespace.
- Web: bounded session-only memory cache, 128 MiB total / 32 MiB per image / 24 hours, subject to earlier attachment expiry. No browser persistent protected-media cache.
- iOS: image disk cache 512 MiB / 30 days, decoded thumbnail cache 128 MiB / 160 entries. Record thumbnails draw synchronous decoded hits and no longer clear a valid image at task start.
- Keep known same-session Markdown asset metadata visible while refreshing it. Removed metadata disappears on successful refresh. Uncached save/open reads no longer revoke display sources; warm display hits update LRU ordering.
- Rendered Web images observe attachment deadlines, including while mounted. Native IPC checks session and deadline after async disk work, not just before it.
- Disk cache write failure still permits display. Atomic metadata writes, failed-commit cleanup, orphan cleanup and explicit invalidation prevent expired abandoned files from accumulating. A cache hit never bypasses origin/session/expiry validation.

## Evidence
- New regression first failed against old 4 MiB / one-minute policy, then passed.
- Native disk + shared API cache suite: 10 passed. Covers large files after simulated 90 days/restart, coalescing, account isolation, expiry physical removal, shortening expiry, invalid origins/content, disk-full fallback, orphan cleanup, and expiry/session changes during metadata commit.
- Existing attachment lifecycle: 29 passed.
- Desktop platform/Windows compatibility regression: 15 passed before final added disk edge cases; changed disk module separately revalidated by the suite above.
- Headless Chrome with actual ProtectedMarkdownImage: 8 MiB image, six category/library-style component remounts over simulated 30 minutes, one network request, zero warm placeholders. Mounted expiry hides it; another account makes a separate request. This is an isolated real-component fixture, not the user's account or a physical Windows run.
- iOS generic simulator build succeeded (initial compiler process failure resolved on lower-parallelism retry); native thumbnail reuse/account isolation regression passed, warm mean ~0.096 ms on test host.
- Web production build passed; existing chunk-size warning remains. Independent review's atomicity and post-write expiry/session findings fixed with regressions.

## Acceptance
Switch Work / another category / Library repeatedly with large images; no repeated network download while cached. Restart desktop and revisit: disk hit. Wait beyond attachment expiry: no display or cache read; expired disk files cleaned within sweep interval. Switch/logout accounts: no previous account's image is shown. Browser reload remains a cold load by design.

No deployment, TestFlight publication or physical-device acceptance performed in this task.
