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
- [ ] With account authorization: provision projects and read-only token, configure DSN, verify a real controlled error round trip and source mapping, then enable production collection through the release workflow.

## Review focus
- Missing token, 401, 429, partial pagination and timeouts are coverage failures, never clean bills of health.
- A project filter is mandatory; do not inspect unrelated products in the same organization.
- Error messages can contain note text; use a field allowlist, not only secret-pattern redaction.
- A release without incoming events is not proof of health; report acquisition coverage independently.
- Existing daily reports remain in the Mini operator conversation only.
