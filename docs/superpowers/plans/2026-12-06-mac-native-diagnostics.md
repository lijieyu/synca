# Mac Native Diagnostics Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans in this session.

**Goal:** Autonomous, privacy-limited Mac native crash inspection.
**Architecture:** Signed in-process Sentry Cocoa Node-API bridge plus bounded run journal and existing Sentry read-only operations.
**Tech Stack:** Electron, Objective-C, Sentry Cocoa 9.36.0, Node tests.
**Spec:** docs/superpowers/specs/2026-12-06-mac-native-diagnostics.md

## Global Constraints
- Keep sandbox, current signing identity, no new private credentials or user content.
- Interruption without native evidence is unknown cause, not a crash.
- Existing production and pending submissions unchanged until explicit release.

## Review Focus
- Live concurrent process must not be reported dead.
- Old build evidence must retain old release attribution.
- Cancelled quit must not be recorded as clean.
- Broken cache/network must not block normal startup.
- Native bridge initialization failure must be observable, not silently mistaken for coverage.

## Tasks
- [x] Add failing run-journal tests for clean exit, orphan, live overlap, malformed state, old release, bounded cache; implement journal.
- [x] Add native sanitizer test; implement bridge using pinned SDK; compile universal module and dSYMs.
- [x] Integrate startup, build and symbol upload; add native surface and diagnostic states to inspection.
- [x] Run actual signed MAS crash/restart/upload/query, ordinary quit and forced kill; record limits.
- [x] Review, update operations runbook and local commit only.

Evidence and signed QA boundaries: docs/verification/2026-12-06-mac-native-diagnostics.md. Local commit only; no release requested.
