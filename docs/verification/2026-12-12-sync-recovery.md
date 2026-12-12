# Persistent sync failure feedback

Scope: Web, shared Electron renderer/main process (Mac and Windows), and native iOS. The user explicitly excluded new restart recovery. No draft storage, offline send queue, deletion recovery, deployment or release changes are included.

Behavior:
- Ordinary records and Library retain their content when refresh fails, with a persistent, localized Retry notice. Scratchpad retains its existing independent sync feedback.
- A successful reconnect signal or unchanged server version cannot by itself clear a failure. Data/access refresh must succeed.
- Dropped notification streams prompt an API availability check; stream loss alone does not prove a data sync failure. Existing retry backoff remains.
- Native manual retry is guarded against duplicate requests. A persistent notice replaces duplicate sync error toasts; it is announced once on transition while active. Account reset clears the failure state.
- Web ignores late failures from another login. Desktop initial offline snapshots remain usable, with failed access refresh preventing a false success.

Verification:
- Web TypeScript app/node checks passed with build-info output under /tmp.
- `node --test web/tests/change-notifications.test.ts`: 3 passed, including stream disconnect, coalescing/retry and stop.
- `node tests/sync-recovery.browser.mjs` from web: passed against real shared UI with synthetic data, covering failure persistence, retained records, failed retry, partial profile failure, manual recovery, automatic recovery with unchanged server state, stale old-account response, English/Chinese, light/dark and 390px viewport. Screenshots under `/tmp/synca-sync-recovery`.
- `node build-ui.mjs` from desktop passed after final transport changes; `node --check desktop/app/platform.cjs` passed. No Windows machine or signed Mac package runtime acceptance in this task.
- Native scheduler executable passed retry/coalescing, cancellation and cursor overlap.
- Native integration fixture uses actual SyncManager/APIClient with intercepted synthetic HTTP and disables telemetry only in the temporary fixture. No production data is accessed. Final results recorded below.

Final native result: `TEST SUCCEEDED`, `/tmp/synca-recovery-native-final.xcresult`, existing iPhone 17 simulator (iOS 27). The selected real SyncManager integration case passed, covering full/incremental sync, retained data after HTTP 503, failure visibility, successful recovery and reset. The temporary fixture was refreshed with the final native source before this run. Native UI source compiled; no iPhone screenshot or signed-device acceptance is claimed.
