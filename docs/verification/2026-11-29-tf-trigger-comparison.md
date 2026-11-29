# Synca vs EverBond automatic trigger investigation

## Confirmed comparison

- Same Apple team and GitHub owner; both repositories default to main.
- Both iOS workflows use main branch changes, include any file under `ios/`,
  and have automatic cancellation enabled. Synca Mac watches any main file.
- EverBond workflow `CCDD0A4A-E23C-4BE3-BED8-A611CED04134` was unchanged since
  October 15. Synca's enabled workflows were last edited November 24/25.
- EverBond PR #159 merged at November 28 22:46:51 +08:00 and Cloud 257 started
  automatically at 22:53. PR #160 at 23:49 produced Cloud 258. Thus the Synca
  incident does not establish an Apple-wide outage.
- Successful Synca #132 and EverBond #159 use the same author email, GitHub
  committer, valid signature and main branch as failed Synca #134.
- Synca is public and EverBond private, but Synca had prior automatic successes;
  visibility alone does not explain this event.
- Synca #134 includes 44 commits and 196 changed files; EverBond #159 has one
  commit and 12 changed files. Scale is a hypothesis, not a root-cause finding.
- Both projects synchronize dev after main merges. EverBond's local dev reflog
  records that operation, so it is not a Synca-only procedure. Exact event timing
  could still matter and is not proven causal.
- Xcode Cloud's GitHub check suite for failed #134 was automatically created at
  22:53:08 with correct before/after and main, but contained no archive runs until
  manual recovery. GitHub creates suites for installed apps; this does not prove
  Apple received or evaluated the webhook successfully.

## Controlled probe

Use a small dev → main merge containing release tooling/documentation only,
including this iOS CI README to satisfy the existing iOS path condition. Keep all
Cloud settings and app code unchanged. Observe the exact merge SHA for real
Xcode Cloud archive runs. Do not sync dev to that SHA until observing the result,
so a rapid second push cannot confound this probe. Cancel diagnostic builds after
recording automatic trigger evidence; do not distribute redundant binaries.

A successful probe would show the configuration can still auto-trigger and narrow
the incident to an event-specific failure; it would not alone prove why #134 was
missed. A missing probe would support a persistent integration fault and justify
deeper delivery/authorization inspection. Do not present either as a proven fix.

## Probe A result

PR #135 merged at November 29 00:29:57 +08:00 as
`faace1c19f372b7dd19b4c5d4b441ec0016ef91c`, using the same connector and a custom
merge title, with two commits/five files. No Cloud settings were changed.
Dev synchronization was intentionally delayed.

- iOS 111 (`d3a1ffec-696e-4ca7-9937-bdf3a83e5580`) started automatically at
  00:30:12; Mac 110 (`c4e580af-f2b7-4155-8e3d-932f8e0ad55e`) at 00:30:13.
- Both diagnostic runs were cancelled, confirmed by completed/cancelled GitHub
  archive checks, without distributing another TestFlight package.
- This disproves a persistent broken integration and shows the connector/custom
  title can trigger both workflows. It does not explain the earlier missing event.

## Probe B

Keep the same small documentation-only change and unchanged Cloud settings, but
synchronize dev immediately after the merge, before waiting for any build receipt.
This tests whether quick successive pushes of the same merge SHA are sufficient
to cause the missing trigger. Do not infer causality unless that failure reproduces.

### Probe B result

PR #136 merged at November 29 00:36:10 +08:00 as
`06c54ebee85d866e7cc0fd8cf996216428f7bda7`. The immediate fetch/fast-forward/push
sequence completed at 00:36:20, ten seconds after the merge and before archive
checks started. GitHub's Xcode Cloud suite `124888130001` was created at 00:36:12
on main with the correct before/after revisions.

- Mac 112 (`dbfcb1ef-8148-4bcb-8520-d89ceefc07b1`) started at 00:36:24.
- iOS 113 (`f1f21c35-a8c2-462f-9bc4-c431aaf1498f`) started at 00:36:28.
- GitHub confirmed Mac cancelled at 00:37:06 and iOS cancelled at 00:38:11.
- Both probes were automatic starts, without manual build requests or workflow
  edits. The diagnostic runs were cancelled before TestFlight distribution.
- Fast consecutive main/dev pushes did not reproduce the issue. This rejects
  the simple claim that this sequence always suppresses a trigger; it does not
  exclude an intermittent timing-dependent fault.

## Conclusion and remaining evidence boundary

The original event failed before either archive run existed. No persistent
configuration failure or deterministic dev synchronization fault was reproduced.
The batch-size difference remains unproven. Do not rewrite main, generate dummy
commit batches, disconnect source access, or change filters without evidence.

The earlier November 24 incident had different causes: rejected iOS launch-screen
metadata and an Electron workflow still targeting an old manual branch without
internal distribution. See `2026-11-24-tf-release-repair.md`. These must not be
misreported as repeated instances of the November 28 missing-trigger fault.

To distinguish missing webhook delivery from trigger evaluation/deduplication,
Apple must correlate the original main transition with its integration logs.
GitHub exposes GitHub App webhook deliveries to the app owner/managers, not merely
the repository owner. The existing repository credential cannot supply Apple's
delivery log. After the user's approval, Apple Developer Support accepted case
**103027412918** on November 29. The submission receipt and follow-up plan are in
`2026-11-29-xcode-cloud-support-draft.md`. Root cause remains unresolved pending
Apple's event-level investigation.

References:
- https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/viewing-webhook-deliveries
- https://developer.apple.com/documentation/xcode/configuring-start-conditions
