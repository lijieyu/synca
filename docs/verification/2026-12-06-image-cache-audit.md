# Four-platform record image cache audit

Scope: ordinary tasks and library records. Current Electron Mac/Windows and Web share MessageBubble, AuthImage, ProtectedMarkdownImage and APIClient. iOS uses ImageCache/RecordThumbnail. No product cache changes made in this audit.

## Confirmed by executable Web API probe
- 60-second memory TTL: same session and URL requests once within the TTL, then downloads again after 60,001ms.
- 4 MiB per-image admission limit: a 5 MiB image downloads twice on consecutive loads.
- cacheImage=false attachment read evicts an existing display cache/object URL. Browser save/open can invoke this path; the latest desktop native save uses a separate path.
- Owned-image metadata index is unavailable synchronously after 30,001ms and fetches again, independently of image bytes. Remounted Markdown image nodes initially have no resolved asset.
- All tests used the real APIClient via Vite SSR and synthetic fetch responses/fake wall clock, not a MacBook GUI/network recording. Probe: /tmp/synca-image-cache-probe.mjs.

## Source findings
- Memory budget 16 MiB, no persistent Web image cache, HTTP fetch no-store. Reload/app restart discards it. Server /api/media also sends private,no-store.
- Cached source reads do not refresh LRU ordering; successful getProtectedFileBlob reads do.
- Both task and library views render the same MessageBubble, so the policies affect both.
- iOS ImageCache: 128 MiB / seven-day disk cache, 64 MiB / 80-entry decoded cache. Existing CachedAsyncImage seeds a decoded cache hit synchronously and preserves its loaded phase.
- Composed record RecordThumbnail instead begins empty and unconditionally clears thumbnail at task start, even when the decoded cache can satisfy the load. This is a placeholder flash path, not proof of network refetch. No physical iPhone frame-time claim.

## Native validation
- Repaired run-thumbnail-reuse.sh's missing Scratchpad, EmailAuthModel and AppUpdate compile dependencies (product code unchanged).
- Existing native thumbnail reuse/session isolation test passes: 30 repeated requests reuse the same CGImage; cache reset discards it; old-account token is rejected.
- Local run cold 71.9 ms, warm mean 0.076 ms. These are test-host timings, not iPhone measurements.

## Recommended next scope
1. Stop clearing usable rendered images during metadata refresh; retain valid account-scoped metadata while revalidating. Keep expiry/session/deletion invalidation explicit.
2. Do not evict display sources for unrelated uncached attachment reads. Refresh LRU on display hits.
3. Replace one-minute display lifetime with a bounded session-aware image caching policy; use attachment expiry as a hard limit. Discuss persistent cache before implementation; do not merely enable public HTTP caching.
4. Seed and retain native RecordThumbnail decoded hits as CachedAsyncImage already does.
5. Validate category/library switching, >1 minute idle, large images, capacity eviction, reload, expired/deleted assets and account switching. Separate request counts from placeholder frames.
