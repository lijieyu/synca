# Record mutation tail-gap regression

## Root cause and change

The iOS completion handler retained the removed row height in `completionBottomSpace` to preserve a neighbor's screen position. The space accumulated and was removed only by selected subsequent scrolling/sending events. Collect/delete did not create it, but could inherit it after completion.

Remove this artificial space. Keep the surviving-row offset restoration, bounded by the scroll view's actual content size. Do not change record ordering, completion writes, navigation guards, or normal row padding. Native macOS does not execute the iOS completion-offset branch. Web/Electron do not have the spacer and need no production change.

## Evidence

- Original code, isolated six-image iOS fixture: `testImageCompletion` FAILED. Last hittable pending action ended at y=170, below expected lower bound y=614; exported screenshot shows the large blank tail.
- Same fixture after removing the spacer: test PASSED; screenshot shows the last pending record adjacent to the composer.
- Shared Web renderer: Web, macOS bridge and Windows bridge checks all PASSED for completion, moving to Library, pending-record deletion and Library deletion. Long-list checks assert natural scroll bottom and no artificial gap. These are browser tests with mocked desktop bridges, not physical Windows/Mac host tests.
- Final iOS continuous-operation test PASSED (33.443 s): complete tail image, collect next image, delete next pending image, delete the collected image in Library. Failure/navigation test separately PASSED (24.583 s). A temporary accessibility grouping probe distorted action discovery and was removed; final test uses the original UI hierarchy.
- Test data and local APIs are isolated from the user's account.

![Before](assets/2026-12-02-tail-gap/ios-before.png)
![After](assets/2026-12-02-tail-gap/ios-after.png)

## Reproduction commands

Generate the iOS fixture with `python3 ios/Tests/ExperienceRegression/make-fixture.py /tmp/synca-tail-gap-final --images`, run its loopback server using `serve-interactions.py`, and run `PolishTests/testImageCompletion` and `PolishTests/testImageCompletionFailureAndNavigation` on the existing iPhone simulator.

From `web/`: `SYNCA_CHECK_FILTER='mutation scroll' node tests/desktop-design.browser.mjs`.

## Real-device acceptance

1. At the bottom of a long category, complete a text/image record: preceding records fill the viewport naturally, without a retained row-sized blank tail.
2. Continue moving another record into Library and deleting another: the blank space must not return.
3. Delete in Library, including its last record: show remaining records or the ordinary empty state.
4. While reading earlier content, completing a record should preserve a surviving neighbor where actual content bounds permit; failed writes must preserve records.

No production deployment or TestFlight submission in this task.
