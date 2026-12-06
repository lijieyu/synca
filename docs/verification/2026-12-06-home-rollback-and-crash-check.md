# Homepage rollback and Mac exit investigation — 2026-12-06

## Authorized rollback completed

- User rejected the homepage redesign and explicitly requested removal plus Preview restoration from production.
- Reverted only website commits `7a4ff87e` and `35136fb7` with `7beb774c` and `65dae3d0`.
- The resulting branch tree is exactly equal to its pre-redesign base `3ca4a017` (`git diff --exit-code`), including home assets/tests and verification document.
- Renamed the branch to `codex/abandoned-home-store-1.2.1`. The redesign never entered dev/main or a remote branch. Unrelated ai-client PNG working changes were preserved; no broad reset or deletion.
- Production source: `/opt/synca/home-releases/20261201T145426Z-platform-icons`.
- Copied the complete production directory to `/opt/synca-preview/home-releases/20261206-restore-production` and switched Preview's home-current symlink.
- Complete directory comparison passed; fetched all 3 Preview locale HTML files and style.css and compared byte-for-byte to production source. Production app index and nginx configuration SHA256 unchanged.
- Store submission artwork and iOS/Mac/Windows submissions are unaffected.

## Reported MacBook exit

User found Synca exited on waking this morning; this is an observed exit, not a confirmed crash.

Read-only Sentry check approximately 10:31 Asia/Shanghai:
- Existing inspector, production window December 3 00:00 through December 6 10:31 Asia/Shanghai, returned HTTP 404. This is not a zero-crash result.
- Cross-check via existing event:read token: project issues endpoint, all environments, statsPeriod=14d, query empty, HTTP 200, no next page.
- Returned exactly three historical one-event verification issues: JAVASCRIPT-REACT-1 (7880093728), -2 (7880156871), -3 (7880173971), last seen December 3 at 09:07, 09:55 and 10:07 UTC respectively. These are the known preview synthetic verification events; no newer received event was returned.
- Project metadata/environment enumeration endpoints return 403 with the deliberately restricted token. Do not expand permissions or report an absent production environment as proven solely from the 404.
- Query success does not prove installed MacBook capture coverage. Current implementation catches fatal main-process JavaScript exceptions through uncaughtExceptionMonitor and observes renderer/child abnormal exits; main JS event delivery retries on next startup. MAS main-process native crashes, forced termination and hangs remain outside this collection (see crash-inspection.md).
- Requested the MacBook installed version/build after reopening. No account-specific identifier is sent to Sentry, so an event could not be attributed to this account solely by email even if present.
- Root cause pending. Need installed build and, if collection remains silent, the MacBook's Synca-specific macOS diagnostic report around the incident; Mini local logs cannot establish what happened on the MacBook. No speculative application fix made.
