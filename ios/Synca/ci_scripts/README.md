# Native Cloud release workflow

The App Store Connect workflow `Build for Release` watches `main` changes under
`ios/`, archives the shared `Synca` iOS scheme, and distributes to the existing
internal tester group. The Electron Mac workflow is separate and watches all
main changes; do not add the native `SyncaMac` archive to this iOS workflow.

`ci_post_clone.sh` checks committed release metadata and the generated Markdown
parser before archiving. Passing these checks or merging a PR does not imply that
Cloud started, uploaded the archive, or assigned it to testers.

For an authorized TF release, use the exact merge SHA with the repository's
`scripts/check-tf-receipt.py`. For missing runs, inspect existing workflow/run
records before requesting a recovery build. Do not reset credentials or alter
trigger rules without evidence of a configuration fault.

The November 29 trigger diagnosis changes this documentation only; it does not
change application code, archive settings, signing, or the distributed version.
Trigger experiment results are tracked in
`docs/verification/2026-11-29-tf-trigger-comparison.md`.
