# Mac native diagnostics

User goal: Synca operations can inspect future Mac native crashes without asking the owner to find system logs. Existing crash-monitoring authorization covers implementation; no new credentials or personal-data collection.

Use Sentry Cocoa 9.36.0 (already used on iOS), loaded as a signed Node-API module in Electron's main process, not a separate helper. Preserve the MAS sandbox. Keep only exception types, machine addresses, binary identifiers and build/release/environment. Disable automatic breadcrumbs, replay, network/performance, logs, metrics, user identity and memory introspection. SDK cache stays in the app container and uploads on restart. Do not use MAS crashReporter (documented no-op).

Add bounded per-run journals: normal quit removes only its own marker; next launch reports orphaned runs as `previous-run-interrupted` warnings, never confirmed crashes. Do not misclassify overlapping live instances. Keep old release/build attribution. Network failures retain events. Corrupt data cannot prevent startup. No note content, account identity, screenshots or filesystem paths uploaded.

Inspection must distinguish collection unavailable, no received events, confirmed native crash, and unclean termination of unknown cause. No remote recovery of the pre-instrumentation build162 exit is promised. Do not claim SIGKILL, OS restart or power loss can yield a crash stack.

Acceptance: native build for arm64+x86_64; sanitizer test; real signed sandboxed Electron native crash then restart/upload/query; normal quit and forced interruption tests; offline retry; symbol upload. No production enablement claimed until signed roundtrip succeeds.
