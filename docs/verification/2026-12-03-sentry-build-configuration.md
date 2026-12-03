# Sentry build configuration checkpoint

- Organization: synca-f9; project: javascript-react.
- Created `Synca build symbols` with org:ci after explicit user approval.
- Stored token only in Mini private configuration (0600), GitHub repository secret SENTRY_AUTH_TOKEN, and Xcode Cloud masked shared environment variable.
- Apple UI confirmed the shared variable applies to Build for Release and Synca Electron Mac Internal. Existing operator token remains read-only.
- Uploaded desktop JavaScript symbol bundle 78eec7f2-c79c-5613-9fbd-c5668761072c for synca@26eeaf01 successfully. Upload acceptance is not proof of hosted symbolication.
- Web deployment scripts now upload matching private symbols before uploading public assets, failing before deployment if credentials/upload are missing.
- 19 focused diagnostic tests pass; shell syntax and iOS release metadata checks pass.
- NativeDiagnostics Swift typecheck passed against official Sentry 9.36.0 simulator framework (temporary import Sentry instead of source-product SentrySwift). This is not a complete application build.
- Full iOS build stalled resolving Sentry package binary artifacts and was stopped; no other simulator or build was stopped. Must complete application compilation and a real crash/relaunch event before claiming iOS coverage.
- Pending: hosted source-mapping event verification, native crash verification, additional queue/native projection regressions, final review and code submission. No current changes deployed or merged.


## Completed follow-up

- Full iOS Release simulator build succeeded (arm64 and x86_64) using the exact pinned source SDK. Original blockers were download resolution and insufficient temporary disk space, not Swift compilation errors.
- Hosted JS mapping confirmed by readonly issue API: event ac3ec588a2c946ecb093c4b2e5ae0640, issue 7880156871, minified line 1 → diagnostics-fixture.js line 2.
- Isolated iPhone simulator harness: real EXC_BREAKPOINT, relaunch upload, event b5d887a48ba2472a8ffbeca01a427223 / issue 7880173971. Hosted dSYM mapping: DiagnosticScene.controlledFailure, App.swift:23. dSYM UUID ca977169-d8b9-3fa8-849b-0f5e9ab25dde.
- Actual sanitized native event excludes user/request/breadcrumbs/threads/contexts and synthetic exception text; preserves 20 address frames and 10 debug images.
- Harness needed UIScene lifecycle to run on iOS 27; this was isolated test scaffolding, not a production product defect.
- Runtime inspector fixed to read Sentry's real debugmeta entry shape; regression failed before fix and passes afterward.
- 25 focused automated checks pass, including fatal process exit, failed-upload retry, corrupt-queue recovery, private map normalization and empty archive rejection. Shell syntax and release metadata checks pass.
- Simulated native app removed, test simulator shut down. No production data or current installed Synca changed. Production release remains pending the normal TF instruction.

## Authorized TF delivery

- PR #163 merged as f96794869f9eeb194e25504ec03284469d79e5b1; both required common-corpus CI runs passed.
- Web active release: 20261203T102811Z-f9679486. Live index-BWwvsE2z.js bytes match local build; SHA256 70d4d68210d1ae4a1510a246116e649c64fa7291c3c24ada3c51b4145b7ba220. Release marker/ingestion key present, health HTTP 200, no maps in public dist. Matching private symbols uploaded before deployment.
- Existing operator environment changed to production with credential and 0600 permissions preserved. Native clients rely on the normal merge-triggered packaging; TestFlight availability was intentionally not polled.
- This post-release local record supersedes the earlier pre-release checkpoint.
