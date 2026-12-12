# Sync failure toast and refresh retry

Final user decision: no new draft restart recovery and no persistent notice bar or separate Retry button. Use the existing Refresh action. On failure, show “同步失败，请点击刷新重试。” in the existing error toast. Continuous background failures notify once; a failed manual refresh notifies again. Successful recovery resets the notification gate.

Scope: Web, shared Electron renderer/main process (Mac and Windows), and native iOS. Scratchpad retains its independent feedback. No deployment/release change.

Retained reliability work:
- Failed refresh preserves visible records. Reconnect or an unchanged server version alone does not clear a failure; the refresh must succeed.
- Dropped notification streams prompt an API availability check with existing backoff. Stream loss alone does not prove a data sync failure.
- Account reset clears failure state; stale previous-account responses are ignored. Native refresh guards duplicate requests.
- Existing error toast timing, accessibility announcement/haptic behavior, and layout are reused.

Current verification:
- Web TypeScript check passed.
- Browser regression passed: toast dismissal, no repeated background toast, manual Refresh retry and feedback, retained records, partial profile failure, manual/automatic recovery with unchanged state, stale-account isolation, English/Chinese, light/dark and 390px viewport. Synthetic account only. Screenshots: `/tmp/synca-sync-recovery`.
- Electron shared UI build passed; actual signed Mac and Windows runtime acceptance is not claimed.
- The underlying native sync recovery integration and scheduler tests passed before this toast presentation adjustment. New assertions cover background-toast suppression and repeated manual feedback. An iPad was found in use by another task, so this turn cancelled its iPhone test launch and uses build-for-testing only. No claim of executing the final native test revision.
- The native test fixture disables telemetry only in its temporary copy, with intercepted synthetic HTTP. Product telemetry remains unchanged.

Final native build: `TEST BUILD SUCCEEDED` in `/tmp/synca-sync-toast-native-build.log` (application and updated test target compiled, no simulator launched).
