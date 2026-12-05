# Synca 1.2.1 — three-store release

User authorization: submit iOS/iPadOS, macOS and Windows release; keep scrolling capture private to jieyu.li@icloud.com (Apple and email sign-in). Public marketing must omit scrolling capture. Visual direction approved: retain established branding and highlight newly available capabilities.

## Scope and identity
- iOS/iPadOS + macOS: App Store app 6761647007, marketing version 1.2.1. Select builds containing the final release commit; do not submit an older build that exposes scrolling capture.
- Windows: existing Partner Center product 9PJ7VZ48QM81. Use production identity and both architectures; CI test-identity packages are not submittable.
- Private capability: server-authenticated /me/access-status email, main-process gate and hidden default UI. No request-controlled email, provider-specific exception or reviewer bypass. Logout/account change revokes access and closes capture. Initial verification failure denies access.
- Ordinary capture stays available. Account verification runs after login in the background, not on each screenshot invocation.
- No price, privacy, territory, entitlement or release-policy changes without a concrete need.

## New public screenshot sequence (draft)
1. 灵感记录，即刻同步 — 在手机和电脑间，接住每一个想法。
2. 重要内容，放进资料库 — 按分类收好，需要时快速找回。
3. 想法还没成形，也能先写下来 — 用列表、图片与 Markdown，逐步整理思路。
4. Desktop: 截取、标注、直接使用 — 框选画面，添加箭头与文字，复制或保存。
   iPhone/iPad: 文字与图片，一起记录 — 保留上下文，让想法更完整。
5. 让 AI 用上你的记录 — 连接支持的 AI 客户端，查找、整理，再存回 Synca。 Label: Pro / external client required.
6. 记过的内容，找得到 — 搜索记录与草稿，回到需要的那一处。

Visual: preserve existing restrained brand background/purple emphasis, one promise per page, real current app UI with fictional content. Independent portrait phone and landscape desktop/tablet compositions. Simplified Chinese, Traditional Chinese and English; preserve existing listing locales. No personal data, fake success claims or scrolling capture entry in public images.

## Proposed What's New (draft)
- 新增资料库：按分类收好重要内容，在分类页面也能快速查看。
- 新增草稿本：支持 Markdown、图文编辑与搜索，随时整理想法。
- 优化图片查看、复制和图文记录体验。
- 改善分类切换、侧栏手势及编辑操作的稳定性。
- Desktop only: 新增截图与标注，支持复制、保存及快捷键设置。

## Review note (private, not store copy)
Scrolling capture is an unfinished developer-only experiment restricted to the authenticated developer account. It is unavailable to public users and is not advertised. Standard screenshot/annotation is public on desktop. Disclose this restriction accurately in submission notes; do not enable special behavior for reviewers.

## Delivery gates
- [x] Desktop regression and account-access tests (161 passed, including exact-email and session revocation cases).
- [ ] New package contains final commit; production Mac signing and Windows identity validated.
- [ ] Account login/provider acceptance and ordinary screenshot UI verified.
- [ ] Store current versions/builds/release states read back.
- [ ] Artwork drafts shown and approved; actual device capture provenance verified.
- [ ] Current dimensions and slots recorded in asset manifest; all localized exports inspected.
- [ ] Existing screenshot replacement set recorded and approved before deleting assets.
- [ ] Metadata saved, package/build selected, then submitted once per platform.
- [ ] Review state and eventual release confirmed separately.

Current state: code and copy prepared; NOT submitted, NOT released. No existing store screenshots replaced.
