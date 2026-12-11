# JAVASCRIPT-REACT-6: unresolved production error and diagnostic gap

## Production evidence

Read-only Sentry query for issue 7890771634, production, December 9–11: API succeeded, issue remains unresolved. Observed firstSeen 2026-12-09T13:39:58Z and lastSeen 2026-12-10T10:16:45Z. Latest event f36af75a6c7d44f292ec7db8ff4dda6a belongs to Web release synca@355e97fa, with Error and one frame at line/column 0, no retained filename. This does not identify a source-code defect, browser, affected action, or user impact. No issue was closed and no production event was generated.

## Confirmed diagnostic defect

The privacy projection discarded all messages and changed every mechanism to generic. Current pinned Sentry 11.23.0 can produce a fallback frame at 0:0 when window.onerror has no usable Error stack. A regression test using the installed SDK's event conversion demonstrates that `Script error.` and `ResizeObserver loop completed with undelivered notifications.` become identical exceptions after projection. Neither is proven to be the production error.

Retain only exact fixed classifications (opaque-script-error, resize-observer-loop, unclassified), app-location/unavailable stack status, and an allowlist of SDK error sources. The inspector reads these same fields. Raw messages, page URLs, user content, requests, identities and breadcrumbs remain excluded. Do not filter, suppress, auto-resolve or change grouping of the historical issue based on this hypothesis.

## Verification

- Two initial classification regression tests failed before implementation.
- 21 diagnostic/inspection tests pass, including installed SDK conversion, transport privacy, unchanged useful app locations, exact signature matching and rejection of arbitrary metadata.
- Both Web TypeScript projects pass (build-info files redirected to /tmp because shared node_modules is outside workspace write permission).
- Targeted diff whitespace check passes.
- This is a local diagnostic improvement, not a verified fix for the underlying production failure. It is not yet deployed or verified via a new production event. Web and Electron share the affected collector; native platform coverage is unchanged.

## Follow-up

After an authorized release, inspect real subsequent production events for diagnostic_kind, diagnostic_stack and mechanism. An opaque-script-error still lacks source details by browser design; do not invent them. An unclassified event still requires a reproducible scenario or separately privacy-reviewed diagnostic extension. Preserve the unresolved status until actual root cause and correction are supported by evidence.

## Additional event audit

Separately queried both daily windows and inspected only safe metadata. December 9 event 040edd484ca245e79c5a6f0e58a2a39c (synca@4faa0c9e) and December 10 event f36af75a6c7d44f292ec7db8ff4dda6a (synca@355e97fa) both contain only an exception entry. Both have value `[redacted]`, mechanism `generic`, handled=false, no rawStacktrace frames, no filename/absolute path/function/context, and no Sentry processing errors. There is no retained original stack to re-symbolicate. No evidence of a source-map processing failure was returned.

The SDK name sentry.javascript.react and issue prefix JAVASCRIPT-REACT identify the project/SDK, not proof of a React render crash. Matching sanitized exceptions may group distinct underlying failures; two events in one issue do not establish the same causal bug. Checked the error capture, Apple SDK loading, toast and record-layout paths; none provides a verified association with either historical event. Those examined paths did not change between the two observed releases. No speculative app behavior change made.
