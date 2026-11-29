# Xcode Cloud missing automatic triggers — submitted support case

## Submission receipt

- Apple Developer Support case ID: **103027412918**.
- Submitted November 29, 2026, approximately 00:49 Asia/Shanghai, after the
  user's explicit approval. The web confirmation displayed the exact case ID
  and stated that Apple would review the information and reply.
- Route: Developer Support → Development & Technical → Xcode Cloud → Email.
- Submission page: https://developer.apple.com/contact/topic/SC1102/subtopic/30068/solution/CONTACT.EML.GEN/submit
- Follow-up: https://developer.apple.com/contact/recent-cases
- Submitted content includes the incident identifiers, both control results,
  recovery builds, and four investigation questions below. It additionally asks
  Apple to preserve event logs and escalate to the Cloud integration team.
- No credentials or end-user records were sent. No root-cause response yet.
- Daily 10:00 Asia/Shanghai follow-up created in this conversation: automation
  `synca-2`, active. Check the exact case, continue relevant technical responses,
  avoid duplicate builds/cases, and stop when the investigation concludes.
- User preference: report a substantive conclusion, not routine waiting updates.

## Submitted investigation content

Subject: Both enabled Synca workflows missed one main push; later controlled pushes succeeded unchanged

Please investigate event delivery and trigger evaluation for this specific GitHub
main transition. Manual recovery restored TestFlight availability, but does not
explain or repair the missing automatic trigger.

## Affected event

- Repository: https://github.com/lijieyu/synca
- App: Synca, App Store Connect app ID 6761647007.
- Product: 4E7EC9E3-950A-47C6-8378-DDF754EB39A4.
- PR: https://github.com/lijieyu/synca/pull/134
- Merge time: 2026-11-28 14:53:06 UTC (22:53:06 Asia/Shanghai).
- Ref: refs/heads/main.
- Before: 494837bfd8c74c2946b1e7d382ff041a6256968c.
- After: 5a1eb789172e9e4e08e283b2a7fef13ea28edd80.
- Xcode Cloud GitHub check suite: 124863848391, created 14:53:08 UTC with
  the correct main/before/after values. This is not evidence that Apple
  successfully received or processed the event.
- No archive runs appeared before manual recovery approximately 75 minutes later.
- Enabled iOS workflow: F3051258-AD4D-4D3D-B7F8-50BD1C3CCBA9,
  main branch changes, files under ios/, auto-cancel enabled.
- Enabled Mac workflow: 1f227670-c7fb-4d98-b988-611edb8c9db0,
  main branch changes, any file, auto-cancel disabled.
- GitHub compare succeeds and returns 196 changed files, including 35 under ios/.
  No skip-CI directive was found in the merge or included commit messages.

## Recovery and controls

Manual runs on the exact affected revision succeeded and became available to the
existing internal testing group:
- iOS 108: 37937e15-fb82-4d96-8160-8a3ef93d5a0d.
- Mac 109: e4648cae-98bb-4498-9334-8184417c0eb2.

Without changing Cloud settings or app code, two small documentation merges
automatically triggered both workflows. Diagnostic builds were then cancelled:

| Control | Merge UTC | Revision | Mac / iOS build | Dev synchronization |
| --- | --- | --- | --- | --- |
| PR #135 | Nov 28 16:29:57 | faace1c19f372b7dd19b4c5d4b441ec0016ef91c | 110 / 111 | Delayed until after trigger receipt |
| PR #136 | Nov 28 16:36:10 | 06c54ebee85d866e7cc0fd8cf996216428f7bda7 | 112 / 113 | Completed 16:36:20, before both archive starts |

Another app under the same developer team/GitHub owner, EverBond, successfully
triggered during the affected period with the same main + ios/ start conditions.
The controls make a persistent configuration failure unlikely, but do not prove
the cause of the missed event.

## Requested investigation

1. Locate the GitHub delivery ID(s), delivery attempts and response status for
   the affected main transition. Was the event received by Xcode Cloud?
2. If received, provide the trigger evaluation decision for each workflow,
   including any deduplication, filtering, cancellation or ingestion error.
3. Check whether a subsequent push of the same merge revision to dev roughly
   23 seconds later, or the larger batch of commits, affected that decision.
   These are unproven hypotheses, not an asserted cause.
4. Identify a supported corrective action and how we can verify it. Manual
   rebuilding and checking for missing receipts are recovery/detection only.

The submitted request contains repository/build/workflow identifiers and event
times only; it includes no credentials or end-user records.


## Follow-up — November 29, 2026, 12:13 Asia/Shanghai

- Exact-case search `103027412918` in the connected Outlook account returned
  one message, with no further page. It was received November 28 at 16:54:01 UTC
  (November 29, 00:54:01 Asia/Shanghai), from `no-reply@apple.com`, addressed
  to the developer's iCloud address. Subject: “感谢你提交支持请求。”
- This is the automatic acknowledgment: Apple received the support request,
  assigned case 103027412918, and will reply. It contains no event-delivery,
  trigger-evaluation, deduplication, failure or corrective-action evidence.
- The two connected Gmail accounts had no matching messages. The connected
  Outlook mailbox exposes this case's iCloud-addressed receipt; no local mail
  storage or credentials were inspected. This establishes the connected-mail
  search result, not an independent inspection of the original iCloud inbox.
- No substantive Apple reply was found in the connected sources. Root cause
  remains unresolved. Less than three business days have elapsed, so no chase
  was sent. No duplicate support case, build, workflow or production change.
- Next: keep following this same case for Apple's event-level investigation;
  honor the existing three-business-day first-chase / five-business-day
  subsequent-chase policy, at most two chases. Routine unchanged status stays quiet.
