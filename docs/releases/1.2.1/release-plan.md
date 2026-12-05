# Synca 1.2.1 — three-store release

User authorization: submit iOS/iPadOS, macOS and Windows release; keep scrolling capture private to jieyu.li@icloud.com (Apple and email sign-in). Public marketing must omit scrolling capture. Visual direction approved: retain established branding and highlight newly available capabilities.

## Scope and identity
- iOS/iPadOS + macOS: App Store app 6761647007, marketing version 1.2.1. Select builds containing the final release commit; do not submit an older build that exposes scrolling capture.
- Windows: existing Partner Center product 9PJ7VZ48QM81. Use production identity and both architectures; CI test-identity packages are not submittable.
- Private capability: server-authenticated /me/access-status email, main-process gate and hidden default UI. No request-controlled email, provider-specific exception or reviewer bypass. Logout/account change revokes access and closes capture. Initial verification failure denies access.
- Ordinary capture stays available. Account verification runs after login in the background, not on each screenshot invocation.
- No price, privacy, territory, entitlement or release-policy changes without a concrete need.

## Initial screenshot proposal (superseded by final manifest)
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
- [x] Production Mac build 162 contains merge b1cddbb; Windows production identity validated (run 47539591781).
- [ ] Account login/provider acceptance and ordinary screenshot UI verified.
- [x] Store versions/builds/review states read back.
- [x] Approved visual direction and actual component/native fixture capture provenance verified; no live-account sync claim.
- [x] Current dimensions/slots recorded; 33 localized exports validated and inspected.
- [x] Authorized screenshot replacements completed; prior Apple assets retained in asset library.
- [x] Metadata saved, builds selected, final submissions completed once per platform.
- [ ] Review state and eventual release confirmed separately.

Current state (2026-12-06): all three platforms submitted; Apple waiting for review, Windows certification preprocessing. Not yet approved or released. Historical progress below records earlier stages.

## Delivery update — 2026-12-06
- Account gate committed as `3ca4a017`, desktop suite: 161 passed.
- PR #169 merged as `b1cddbbac28696bf472d7ce1e2ab23f8d1895bdd`.
- Windows production-identity packaging requested: GitHub Actions run `47539591781`, source `3ca4a017`; outcome pending.
- App Store Connect session expired; user reauthentication requested. Browser control also failed to attach to existing store tabs.
- Screenshot dimensions verified against current Apple documentation; actual backend slots not yet reconciled. No artwork exports or uploads completed.

## Store session update — 2026-12-06
- Apple login restored. iOS and macOS 1.2.1 drafts created. Existing official release is 1.2.0.
- iOS draft selected build 161 (PR #168); PR #169 changes desktop files only. English, Simplified Chinese and Traditional Chinese release notes saved.
- macOS draft: three localized release notes saved; private review note discloses developer-only scrolling capture. Build not selected yet: latest eligible was 160, and required build 162 is still archiving from merge b1cddbb.
- Microsoft Store Submission 2 draft created: 1152921505702608062. Both production package jobs succeeded in run 47539591781. Package download/identity verification ongoing.
- Four layout drafts produced at /Users/haer/Documents/ChatGPT/Synca/artifacts/store-1.2.1/contact-sheet.jpg. These are simulated UI and MUST NOT be uploaded as final screenshots.
- No store submission sent, and no existing screenshots deleted or replaced.

## Verified packages and saved drafts — 2026-12-06
- macOS build 162 completed Archive and TestFlight internal distribution successfully (Xcode Cloud e31ff7c6-e047-4c05-8cb1-5fc8624d5a7b); exact merge b1cddbb. Selected and saved in macOS 1.2.1 draft.
- iOS 161 remains selected and saved.
- All three Windows localized What's New fields saved. Both verified production MSIX packages uploaded; Partner Center is analyzing packages, so Save is still disabled. runFullTrust approval warning is displayed. Old 1.2.0 packages are automatically marked for supersession on Save.
- Windows verification: package-verification.json in artifacts/store-1.2.1/windows. x64 WACK overall PASS (optional Blocked executables FAIL); ARM64 WACK unavailable. Runtime synthetic-account validation passed on both architectures. These checks do not establish Store-signed installation/upgrade acceptance.
- Awaiting final artwork preparation/acceptance. Public screenshot assets not replaced; not submitted for review.

## Artwork review and Windows package validation — 2026-12-06
- Windows Submission 2 saved successfully. Overview confirms both Synca-1.2.1-x64.msix and Synca-1.2.1-arm64.msix `Validated`; package section `已更新`. The prior uploader tab was stale; a fresh page exposed enabled Save. No certification submitted yet.
- Produced 11 Simplified Chinese review exports: desktop 5 (record/library/note/search/standard capture), iPhone 3 and iPad 3 (record/library/note). All exact output dimensions and RGB validated. Sources and originals retained in artifacts/store-1.2.1.
- Desktop captures use unchanged running product components with isolated fictional data; standard capture uses production renderer and actual drawn annotations, scrolling disabled. Native iPhone/iPad captures use isolated copied native source. These are UI provenance, not live sync/account verification.
- iPad crops system header and lower blank/composer region; crop details in review/mobile-evidence.json. No screenshot stretching. Both reused simulators shut down after capture.
- New exports presented for review; final artwork approval and localized English/Traditional Chinese sets still outstanding. No old listing screenshot replaced.

## Final submission — 2026-12-06
- iOS/iPadOS 1.2.1 (161): App Store Connect shows **正在等待审核** after final Submit for Review.
- macOS 1.2.1 (162): App Store Connect shows **正在等待审核**.
- Windows 1.2.1.0: Submission 2 `1152921505702608062` shows **正在认证更新**, submitted complete, preprocessing in progress, step 2/4. Both x64 and ARM64 packages Validated.
- All preserve automatic release after approval; approval and public availability are not yet confirmed.
- Apple three locales: iPhone 3, iPad 3, Mac 5 each. Windows three locales: 4 each (tasks/library/scratchpad/search); Mac-specific capture artwork is deliberately not reused for Windows.
- Final asset manifest: artwork-manifest.json, 33 opaque RGB exports, submission validator passed with no errors. Approved sources/exports remain under `/Users/haer/Documents/ChatGPT/Synca/artifacts/store-1.2.1/`.
- Windows runFullTrust explanation and private reviewer information updated for ordinary screenshot/annotation and the developer-only experiment. Public metadata/artwork omit scrolling capture. No entitlement, price, territory, privacy or rating reset changes.
- Remaining evidence limits: no fresh real Apple/email login acceptance for the gate; no Store-signed Windows upgrade/runtime acceptance; ARM64 WACK unavailable. These are not represented as passed.
