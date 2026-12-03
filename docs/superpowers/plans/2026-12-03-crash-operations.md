# Crash Operations Implementation Plan

**Goal:** Give the Synca operator a repeatable error inspection and repair workflow, without requiring the owner to inspect a dashboard.

**Architecture:** Sentry collects minimal, sanitized JavaScript failure evidence. A read-only operator CLI lists issues in an explicit time window and retrieves sanitized stack evidence. Native Apple crash coverage is tracked separately; absent credentials or coverage must never be reported as zero crashes.

**Tech stack:** React, Sentry, Node built-in fetch/test runner. No production database changes.

**Spec:** User request in this session: minimal collection → inspection → diagnosis → fix → recurrence check; preserve daily operator destination and existing release authorization rules.

## Constraints
- Never collect note text, DOM, screenshots, replay, credentials, network bodies or user identity.
- No automatic issue resolution, production changes or release from the daily read-only task.
- Credentials remain outside Git and frontend bundles (only the public ingestion DSN may be built in).
- macOS Store native crashes and iOS native crashes are not covered by browser JavaScript reporting.

## Tasks
- [x] Implement tested read-only `scripts/diagnostics/inspect.mjs`: explicit UTC window, project/environment scope, pagination, safe output, coverage/errors distinguished from no results.
- [x] Implement tested Web/shared-renderer reporting sanitizer and opt-in initialization. Verify Web build and Electron patched renderer build.
- [x] Write `docs/operations/crash-inspection.md`, including issue-to-commit evidence, recurrence checks and rollout gates. Add the inspection step to the existing operator task without changing destination or schedule.
- [x] Provision scoped Synca project, readonly operator token, separate org:ci build token; configure Mini, GitHub and both Xcode Cloud workflows.
- [x] Verify real JS error roundtrip and hosted source mapping.
- [x] Add Electron main-process retry evidence; verify fatal exception exits and persists sanitized evidence.
- [x] Add iOS SDK, pass full Release compilation, verify controlled native crash/relaunch and hosted dSYM mapping in an isolated simulator app.
- [x] Private symbol archives and mandatory upload guards in Web/Windows/Mac/iOS pipelines.
- [ ] Production activation and signed-release acceptance follow the next authorized TF/release, not this local verification.

## Review focus
- Missing token, 401, 429, partial pagination and timeouts are coverage failures, never clean bills of health.
- A project filter is mandatory; do not inspect unrelated products in the same organization.
- Error messages can contain note text; use a field allowlist, not only secret-pattern redaction.
- A release without incoming events is not proof of health; report acquisition coverage independently.
- Existing daily reports remain in the Mini operator conversation only.

## Execution rulings and verification
- Ruling: keep the existing diagnostics foundation on dev and preserve unrelated working changes; no broad staging or resets.
- Ruling: use one Synca project with environment and surface tags; operator API remains event:read and explicit project-filtered. Uploaded symbols have a separate org:ci credential.
- Ruling: use pinned Sentry Cocoa 9.36.0 source product for iOS. Local Xcode download stalled; manually retrieved only official artifacts and validated manifest SHA256 before cache seeding. Full source-product Release build passed after clearing generated QA cache space.
- Ruling: no test hook in shipping UI; isolated native harness uses the identical sanitizer and SDK version. Simulator evidence is not signed-release evidence.
- Reviewer findings addressed: app.asar stack path, CLI invocation, nondeterministic staging source paths/virtual image placeholders, profile timing, corrupt queue isolation, paired JS/map upload, native coordinate projection. Added tests cover these; actual Sentry API exposed debug images under debugmeta entries, now covered by a failing-then-passing regression.
- Cloud JS source mapping: event ac3ec588a2c946ecb093c4b2e5ae0640, diagnostics-fixture.js line 2.
- Native crash mapping: event b5d887a48ba2472a8ffbeca01a427223, App.swift line 23. Sanitized event keys and redaction asserted against actual runtime output.
- 25 focused automated checks pass. Existing unrelated full-Web test failures are not represented as green; relevant diagnostic checks and builds are the acceptance scope.
