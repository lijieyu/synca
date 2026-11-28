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
