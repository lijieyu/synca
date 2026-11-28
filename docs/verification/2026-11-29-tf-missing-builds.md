# Synca 1.2.1 missing TestFlight builds

## Incident and evidence (Asia/Shanghai)

The user reported neither iOS nor Mac had received the 1.2.1 build after PR #134.
The merge was `5a1eb789172e9e4e08e283b2a7fef13ea28edd80`, at 2026-11-28
22:53:06. The earlier handoff verified merge/deployment but did not verify an
Xcode Cloud run. Its statement that automatic packaging would follow was not
backed by a build receipt.

Before recovery, App Store Connect showed no run for that commit on either
platform. Latest runs were iOS 105 and Electron Mac 107 from November 25.
GitHub had only a successful `common-corpus` check on the merge commit, and no
Xcode Cloud archive check runs. An Xcode Cloud **check suite** existed with a
creation time two seconds after merge; an empty suite is not a workflow run.

Both workflows were enabled, with main branch-change triggers:

- iOS `F3051258-AD4D-4D3D-B7F8-50BD1C3CCBA9`: changes under `ios/`, Synca iOS
  archive, existing internal tester group. The release contains iOS changes.
- Mac `1f227670-c7fb-4d98-b988-611edb8c9db0`: any file change on main,
  SyncaElectronTF archive, existing internal tester group. This rules out an
  iOS path filter as an explanation for both missing builds.
- Neither merge message contains Apple's `[ci skip]` directive.
- PR #132 and #134 were both merged by the same GitHub user. No evidence supports
  attributing the failure to the merge actor or the connector.

The fault is localized to automatic triggering before an archive run exists.
The available UI and repository APIs do **not** reveal whether event delivery
or Xcode Cloud's event processing failed. Do not call this a confirmed webhook
outage, broken authorization, or a proven path-filter bug. No credentials,
repository access permissions, or trigger rules were changed speculatively.

## Recovery

After confirming no duplicate run existed, manually requested each workflow
once on current main:

- iOS **108**, requested November 29 00:07:
  `37937e15-fb82-4d96-8160-8a3ef93d5a0d`.
- Electron Mac **109**, requested November 29 00:08:
  `e4648cae-98bb-4498-9334-8184417c0eb2`.

Both returned actual GitHub archive check runs for `5a1eb78`, confirming source
access and build status reporting work. Check the final delivery evidence below;
these run IDs alone do not prove a downloadable TestFlight build.

This differs from the November 24 incident documented in
`2026-11-24-tf-release-repair.md`: that incident involved rejected iOS metadata
and the wrong Mac archive workflow. The shared operational issue is treating a
merge or successful compile as sufficient release evidence.

## Bounded release receipt check

`scripts/check-tf-receipt.py` makes one read-only GitHub request sequence, with no
polling, new credentials, cloud build requests, or App Store UI requirement:

```sh
python3 scripts/check-tf-receipt.py <full-merge-sha> --platform ios macos
```

It requires an actual `xcode-cloud` check run with the expected platform/workflow
and exact commit SHA. Missing, failed, cancelled and skipped runs fail the check;
the latest attempt wins. An empty check suite, unrelated CI or a check for another
commit cannot pass. Six regression tests cover these cases.

For future TF handoffs, verify the receipt once after normal merge. A receipt
means only queued/in progress; report that stage precisely. If no receipt exists,
allow for ordinary trigger latency, recheck once, then investigate before manually
starting the missing workflow. Never start a duplicate queued/running run. Only
user-requested delivery diagnosis needs following the upload and tester assignment
through to completion. Successful archive checks alone do not establish those stages.

This helper detects the observed failure; it does not claim to repair Apple's
unobserved event handling. It is a local release command, not an installed
background monitor or a new CI trigger.

## Final delivery evidence

Both workflow commit statuses returned `success`; both actual archive checks
passed on the exact release commit. The existing internal group build list then
visibly showed:

| Build | Platform | Internal group state |
| --- | --- | --- |
| 1.2.1 (108) | iOS | 正在测试, expires in 90 days |
| 1.2.1 (109) | macOS | 正在测试, expires in 90 days |

Verified group page:
https://appstoreconnect.apple.com/teams/f6ef6178-5bc9-462e-81b4-9726cf698f09/apps/6761647007/testflight/groups/6059ea0a-ec7e-494d-95a6-4ca044818b43/builds

This confirms processing and assignment to the existing one-member internal
group, not installation on the user's devices. A native TestFlight window read
timed out; no package was installed or running Synca app replaced. Browser
verification was recovered using a new tab and the group status above.
