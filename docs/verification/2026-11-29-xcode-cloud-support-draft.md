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


## Follow-up — November 30, 2026, 10:01 Asia/Shanghai

- Exact-case search `103027412918` in the connected Outlook source returned two messages, with no additional page. Both are automatic acknowledgments from `no-reply@apple.com` to the developer's iCloud address, containing only receipt confirmation and the same case ID.
- The new acknowledgment was received November 29 at 19:28:49 UTC (November 30, 03:28:49 Asia/Shanghai), consistent with the already recorded #139 supplement. The older receipt is unchanged. Neither contains an engineering response, webhook delivery evidence, trigger evaluation or corrective action.
- Both connected Gmail accounts returned no matches. This is a connected-source check, not an independent inspection of the original iCloud inbox. The known Outlook source continues to expose this case's iCloud-addressed correspondence; no local email store or credentials were accessed.
- No substantive response found. The latest supplement was earlier today, so the three-business-day first-chase threshold has not elapsed. No message, new case, build or configuration change was made. Keep following the existing case; routine unchanged status remains quiet.

### Additional successful automatic control already verified in the release session

PR #143, merge `6a75483685858a820e34749669104cb6f9bfd3fd`, automatically started both workflows at approximately 09:42 Asia/Shanghai on November 30. iOS 122 (`7c6d8cdf-8499-4701-a033-8133f9af471b`) and Mac 121 (`a2c828d4-6d5d-4f57-ad5a-5be143710b15`) both archived successfully; native TestFlight lists each with an Install button. No manual build was triggered. Evidence is in `/Users/haer/Documents/ChatGPT/Synca/acceptance/tf-20261130-143.md` and the release conversation. These are later successful controls, not a diagnosis or repair of the earlier missed events. This heartbeat did not re-trigger or re-check builds.

## Follow-up — December 2, 2026, 10:00 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` again returned only the two previously recorded automatic acknowledgments, with `has_more: false`. Latest remains November 29, 19:28:49 UTC. No substantive reply or new event-level evidence was present in this connected source.
- This is not an independent inspection of the original iCloud inbox. No local mail storage or credentials were inspected.
- Fewer than three full business days have elapsed since the November 30 supplement. No chase sent; retain the existing follow-up schedule and reassess the first-chase threshold after three business days. No duplicate case, build, or configuration change.
- Root cause remains unresolved. Await Apple's webhook delivery and workflow-evaluation evidence; subsequent successful builds and manual recovery do not establish a cause or repair. Routine unchanged status remains quiet.

## Follow-up — December 3, 2026, 10:08 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` returned the same two automatic acknowledgments, with `has_more: false`. Latest remains November 29, 19:28:49 UTC; neither message contains an engineering reply or event-level evidence.
- Root cause remains unresolved. This checks the connected source that has exposed the iCloud-addressed case correspondence, not the original iCloud mailbox directly. No local mail storage, credentials, builds or workflow settings were accessed.
- Three business days have now elapsed since the November 30 supplement, making a first optional chase eligible. No chase was sent in this check and the chase count remains zero; use the original web case for any chase, not the no-reply acknowledgment address. Keep the existing follow-up active, with no duplicate case or build.
- No substantive change requiring user action; routine status remains quiet.

## Follow-up — December 4, 2026, 09:55 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` returned only the same two automatic acknowledgments, `has_more: false`; no substantive Apple reply or new causal evidence.
- First chase is eligible after three business days since the November 30 supplement. Attempted the original Apple Developer recent-cases page, but the session redirected to Apple sign-in. Continuing with the remembered account reached an empty password field; no credentials were retrieved or entered.
- Original-case chase is blocked on user sign-in. Chase count remains zero, and nothing was sent. Request the user to sign into Apple Developer, then resume the existing case; do not create a new case or send to the no-reply address.
- Root cause remains unresolved. No builds, workflow settings, or production configuration changed. Existing follow-up remains active.

## Follow-up — December 4, 2026, 22:43 Asia/Shanghai

- Apple Advisor April replied from chinadev@apple.com at 08:31:39 UTC, asking for reproduction steps, timestamp/timezone, full-window screenshots/video, affected usernames, browser version, and Xcode version.
- User explicitly approved the prepared reply and recipient after automatic send review initially rejected the operation. The approved reply was sent in the original email thread at 14:43:02 UTC (22:43:02 Asia/Shanghai).
- Outlook thread readback confirms a non-draft reply from jieyu.li@outlook.com to chinadev@apple.com with subject RE: [103027412918] Developer Support.
- Supplied incident identifiers, timing, workflow conditions, manual recovery and unchanged-configuration controls; requested event delivery and trigger-evaluation investigation. Explicitly identified missing historical screenshots/browser version and distinguished current local versions from the incident/cloud environment.
- Distinguished the separate December 4 build 156 Sentry lockfile failure (repository configuration fixed) from this still-unexplained missing-trigger case. No new case, workflow changes, or duplicate builds initiated for the support response.
- Exact approved reply: /Users/haer/Documents/ChatGPT/Synca/apple-support-103027412918-reply-20261204.txt. Await Apple's substantive investigation; this response does not establish a root cause.

## Follow-up — December 6, 2026, 09:58 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` returned four messages, `has_more: false`: the two acknowledgments, April’s December 4 information request, and our approved December 4 14:43:02 UTC reply. No newer Apple reply or event-level diagnosis was found.
- The latest technical supplement was sent Friday December 4 at 22:43 Asia/Shanghai; this check is Sunday December 6. Three business days have not elapsed since that supplement. No chase sent; chase count remains zero.
- Root cause remains unresolved: no webhook delivery receipt, workflow evaluation, deduplication decision or verified corrective action. Later successful builds and current store submissions do not settle this case.
- This is a connected-mailbox check, not direct inspection of the original iCloud inbox. No local mail/credentials, duplicate cases/builds, or workflow/production changes. Continue the same case and notify only on substantive progress or required user action.

## Follow-up — December 8, 2026, 10:00 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` returned the same four messages, `has_more: false`: two acknowledgments, April's December 4 information request, and our December 4 14:43:02 UTC reply. No newer Apple response or causal evidence.
- Latest supplement was Friday December 4 at 22:43 Asia/Shanghai. At Tuesday December 8 10:00, three full business days have not elapsed. No chase sent; chase count remains zero. Continue the original case under the existing cadence.
- Root cause remains unresolved: no webhook delivery, trigger-evaluation, deduplication or verified corrective-action evidence. No builds or configuration changes made. Connected-source coverage does not independently verify the original iCloud inbox; no local mail or credentials accessed. Routine unchanged result remains quiet.

## Follow-up — December 9, 2026, 09:56 Asia/Shanghai

- Connected Outlook exact-case search `103027412918` returned the same four messages, `has_more: false`. No Apple reply newer than April's December 4 request; latest thread message remains our December 4 14:43:02 UTC technical supplement.
- This Wednesday morning is the third business day after the Friday-evening supplement, but three full business days have not elapsed. No chase sent; count remains zero. Reassess first chase at the next scheduled check after this waiting period.
- No new webhook delivery, trigger evaluation, deduplication or corrective-action evidence; root cause remains unresolved. Continue the original case. This connected-source check is not direct inspection of the original iCloud inbox. No local mail/credentials, duplicate cases/builds, or configuration changes. No user action required.

## Follow-up — December 10, 2026, 09:57 Asia/Shanghai

- Connected Outlook exact-case search returned the same four previous messages, no newer Apple response and no further page. Three full business days have elapsed since the December 4 evening technical supplement.
- Sent the first authorized brief chase in the original Apple email thread to chinadev@apple.com. Readback confirms a non-draft RE: [103027412918] Developer Support sent at 2026-12-10T01:57:33Z (09:57:33 Asia/Shanghai). Asked whether the case reached the Xcode Cloud integration team, current progress, and webhook receipt/trigger evaluation/deduplication evidence. No new sensitive data or attachments sent.
- Chase count is now 1 of maximum 2. Any second chase must be at least five business days later (not before December 17, 2026, 09:57 Asia/Shanghai), and only if no substantive response. Continue daily read-only checks in the meantime.
- Root cause remains unresolved; no causal or corrective-action evidence. No new case, duplicate build, or configuration change. Connected-source check does not independently inspect the original iCloud inbox; no local email or credentials accessed. Routine pending status requires no user action.

## Follow-up — December 11, 2026, 10:01 Asia/Shanghai

- Exact-case connected Outlook search returned six messages, `has_more: false`. A new substantive support response was received December 10 at 09:23:18 UTC (17:23:18 Asia/Shanghai), sent 09:23:13 UTC by April / chinadev@apple.com to the Outlook address. Subject: Developer Support; body explicitly identifies case 103027412918. Internet Message-ID: <3JVY81KB2YMX7572@mail.apple.com>.
- Apple states: “经过查看，我们无法确认你与 Apple Developer Program 会员资格或注册相关联。” It asks a team member to add the contact to the team or contact support, and supplies a generic Xcode Cloud documentation link. This is an identity-association blocker, not a diagnosis of missing webhook delivery, trigger evaluation, deduplication, or a corrective action.
- The previously sent December 4 supplement already distinguished the developer Apple account (iCloud address) from the Outlook reply address. Email-address confusion is a possibility, not a proven cause of Apple's membership result.
- Opened the authenticated Apple Developer recent-cases page. It displayed the original case and its November 29/30 and December 10 contact entries. Followed the existing-case “more help” link to the email supplement form. No new case or build was created; no membership, permissions, or configuration changes made.
- Prepared a clarification distinguishing the already supplied Apple account and reply mailbox, asking Apple to verify the original case's associated account, specify any necessary official identity-verification step, and continue the event-level investigation. Automatic approval review rejected entering it into the form because it treated the email addresses and private project/PR details as sensitive outbound data needing specific approval. Nothing was entered or sent; do not retry through another channel to bypass the rejection. Browser form is retained pending user approval.
- User action: approve sending that specific clarification to Apple in original case 103027412918. No password, verification code, payment or new sensitive evidence requested. After approval, submit/read back the original-case acknowledgment and record delivery.
- Chase count remains 1/2; this unsent clarification is a response to Apple's new question, not a second chase. Do not send another routine chase before December 17, 09:57 Asia/Shanghai. Root cause remains unresolved; continue follow-up, notify user of the new identity blocker and approval requirement.

## Authorized clarification submitted — December 11, 2026

- User explicitly approved the original-case account clarification and preferred Apple Developer support submission. Submitted through the authenticated original-case form, without creating a duplicate case.
- Visible acknowledgment at `/contact/case/103027412918/solution/CONTACT.EML.GEN/submit`: “感谢你与我们联系。我们将审阅你的信息，并尽快给予回复。” Case ID remained 103027412918.
- Explained developer iCloud account versus Outlook contact address, requested identity verification and continuation of PR #134/#139 event-level trigger investigation. No duplicate Mail resend, build or settings change. Identity acceptance and trigger root cause remain pending Apple response; routine chase count remains 1/2.

## Follow-up — December 12, 2026, 10:02–10:04 Asia/Shanghai

- Reviewed the latest original-case record, including the user-authorized December 11 account clarification and visible web acknowledgment. Identity acceptance and the event-level trigger investigation remain pending in the last verified evidence.
- Attempted connected Outlook exact-case search twice (full case number, then case number with received>=2026-12-11). Both calls failed at the connector transport with HTTP request failure to the ChatGPT MCP service. No message results were returned; this check cannot establish whether a new Apple response exists. This is a transient check failure, not evidence of no reply or a user credential problem.
- No outbound follow-up sent. Routine chase remains 1/2; the earliest eligible second routine chase is still December 17, 09:57 Asia/Shanghai. No duplicate case/build, local mailbox access, credentials inspection, or configuration change.
- Continue the next scheduled connected-source check; no user action is currently required. Do not treat the December 11 submission receipt or later successful builds as causal evidence.

## Follow-up — December 13, 2026, 09:57 Asia/Shanghai

- Connected Outlook search for 103027412918 recovered and returned seven messages with no further page. Latest is Apple's December 11, 10:21:54 Asia/Shanghai automated receipt of the account clarification on the original case. No newer substantive reply matched.
- Membership verification remains pending. No evidence yet of webhook delivery, trigger evaluation, deduplication or corrective action for #134/#139.
- Continue checking the original case. No message sent today. Routine chase count remains 1/2, next eligible December 17 at 09:57:34 Asia/Shanghai at the earliest if still unanswered.

## Follow-up — December 14, 2026, 10:03 Asia/Shanghai

- Outlook exact-case search (103027412918) still returned seven messages, no further page. The December 11 10:21:54 automated receipt remains latest. No membership confirmation or event-level evidence of delivery, evaluation, deduplication or a fix for #134/#139.
- Continue monitoring the original thread. No outbound message today. Reminder 1/2 sent previously, second eligible no earlier than December 17 09:57:34 Asia/Shanghai if still unanswered.

## Follow-up — December 15, 2026, 10:02 Asia/Shanghai

- Outlook returned seven matches for 103027412918, no further page. Latest remains the December 11 10:21:54 receipt acknowledging submission only. No membership confirmation or evidence of webhook receipt, trigger evaluation, deduplication or corrective action for #134/#139.
- No message sent. Continue checking the original case. If still unanswered, the second and final reminder is eligible from December 17 09:57:34 Asia/Shanghai.

## December 16, 2026, 10:01 Asia/Shanghai — Apple confirmed referral

- Outlook exact-case search returned eight matches. April (chinadev@apple.com) replied on case 103027412918, received December 15 at 16:31:42 Asia/Shanghai (08:31:42 UTC), Message-ID <3JVY81KB3GWR5BCW@mail.apple.com>. Full message checked. “我们已将你提供的信息提交至 Xcode Cloud 负责团队。” Apple requested waiting for the investigation, with no further information requested.
- This confirms referral only. Apple did not explicitly confirm membership verification or provide webhook delivery records, workflow evaluation, deduplication decisions, root cause or a fix for #134/#139.
- The substantive reply supersedes the planned December 17 reminder. No message sent today (one of two reminders used). Monitor the original case for technical findings and respond to any specific questions. No duplicate build or configuration change.

## Follow-up — December 17, 2026, 10:00 Asia/Shanghai

Outlook returned eight messages for 103027412918 with no further page. The latest remains April’s December 15 16:31:42 referral to Xcode Cloud. No new delivery, trigger evaluation, deduplication or fix evidence for #134 or #139. No reminder sent following the referral. Await the investigation on the existing case.

## December 18, 2026, 10:13 Asia/Shanghai — diagnostics request already answered

- Outlook exact-case search returned 11 messages, no next page. December 17 at 16:37:41 Apple sent upload instructions. At 16:42:56 April requested reproduction steps, a full-window video, XCResult and logs from the failed action, and an affected build link.
- At 21:14:59 the original thread received an outgoing reply reporting the explanation uploaded for #134. No automatic action existed to generate those artifacts and no recording was retained. iOS 108 and Mac 109 were manual controls only. The reply asked Apple to inspect main-event receipt and workflow evaluation and specify any useful manual-run artifact. This verifies the sent reply, not Apple's receipt of the files. No later Apple reply found.
- Additional local evidence for comparison, not sent: #197 main changed from 0217709670f0edfee396dff77ae3463607db03ce to 254e749b5fdaf51018c00b809b6619875580c71f at December 17 16:56:31 UTC (17 files, 7 under ios/). GitHub Xcode Cloud suite 135428521123 created 16:56:34 UTC, two checks after recovery. Apple run history jumped from 198/199 on the parent to MANUAL 200/201 on #197 on December 18 at 01:57:26/28 UTC. Both succeeded. Suite creation cannot establish webhook receipt, evaluation, or deduplication. Neither recovery nor recurrence resolves #134/#139.
- Await Apple's response to the existing technical reply. Keep the newer event available for comparison. No repeat submission, build, configuration change or reminder this check. Reminder count remains 1/2.

## December 19, 2026, 09:56 Asia/Shanghai — awaiting Apple

Outlook returned 11 matches for 103027412918 with no next page. The latest message remains the December 17 21:14:59 reply to April. No new evidence of webhook delivery, workflow evaluation, deduplication or a fix for #134 or #139. Await the team’s response on this thread. No reminder sent (1/2 used), build started or configuration changed.

## December 20, 2026, 10:00 Asia/Shanghai — awaiting Apple

Outlook exact-case search for 103027412918 returned 11 messages, no further page. Latest remains the December 17 21:14:59 reply to April. No new Apple evidence on webhook delivery, evaluation, deduplication or a fix for #134/#139. Only one business day has elapsed. Await the original thread. No reminder (1/2 used), build or configuration change.

## December 21, 2026, 10:05 Asia/Shanghai — awaiting Apple

Outlook returned 11 messages for 103027412918, no further page. The December 17 21:14:59 outgoing reply remains latest. No new evidence on webhook receipt, workflow evaluation, deduplication or a fix for #134/#139. Await Apple on the original thread. No reminder (1/2 used), build or configuration change.

## December 22, 2026, 09:58:44 Asia/Shanghai — replied to renewed diagnostic request

- December 21 at 10:26:43 Apple sent a seven-day file upload link. At 10:31:45 April again requested steps, full-window video, failed action XCResult and logs, and affected build link. No event-level findings or confirmation of receipt of the prior explanation.
- Replied directly to April on case 103027412918. Outlook readback confirmed the sent message at December 22 09:58:44. Supplied reproduction path, #134 and #139 timestamps and suites, and #197 SHA, suite and manual 200/201 comparison. Explained that no automatic run existed to provide failed-action artifacts and no historical recording was available. No files uploaded, builds started or settings changed.
- Await confirmation of the Dec 17 submission, acceptable substitute evidence and Apple-side receipt, workflow evaluation, deduplication/cancellation findings and remediation. Obtain user approval before any sensitive diagnostic upload. Technical response, reminder count remains 1/2.

## December 23, 2026, 09:57 Asia/Shanghai — awaiting Apple

Outlook returned 14 matches for 103027412918 with no next page. The December 22 09:58:44 technical reply remains latest. No new evidence of webhook delivery, workflow evaluation, deduplication or corrective action for #134/#139. Await Apple on the original thread. Three business days have not elapsed. No reminder (1/2 used), build or configuration change.

## December 24, 2026, 10:02 Asia/Shanghai — awaiting Apple

Outlook exact-case search for 103027412918 returned 14 messages, no next page. No Apple reply after the December 22 technical response. Webhook delivery, trigger evaluation, deduplication and corrective action remain unverified for #134/#139. Fewer than three business days have elapsed. Continue monitoring the same thread. No reminder (1/2 used), build or configuration change.

## December 25, 2026, 10:04:08 Asia/Shanghai — final reminder sent (2/2)

Outlook exact-case search returned 14 messages before follow-up, no further page. No reply since the December 22 09:58:44 supplement. Three weekdays elapsed on the China support schedule and the first reminder was December 10. Replied to April in case 103027412918 asking for confirmation of receipt, investigation of #134/#139 and specific alternative evidence if needed. Outlook confirmed the sent message in the same conversation at 02:04:08 UTC. No further reminders. Monitor for substantive replies only. Delivery, evaluation, deduplication and remediation remain unverified. No uploads, builds or configuration changes.

## December 26, 2026, 09:57 Asia/Shanghai — awaiting Apple

Outlook exact-case search for 103027412918 returned 15 messages, no next page. Latest is the December 25 final reminder. No new Apple reply or evidence of webhook delivery, evaluation, deduplication or remediation for #134/#139. Monitor the original thread only. Both reminders used. No new message, build or configuration change.

## December 27, 2026, 10:02 Asia/Shanghai — awaiting Apple

Outlook returned 15 messages for case 103027412918 and three in the latest conversation, with no further pages. Apple's last message there was the December 21 diagnostic request. No reply followed the final reminder sent December 25 at 10:04:08. Webhook receipt, workflow evaluation, deduplication and remediation for #134 and #139 remain unverified. Continue monitoring the original case for technical findings. Both reminders used. No message sent, build started or settings changed.
