# Attachment save permission recovery

The reported MacBook toast does not identify its underlying error. Source inspection confirms attachment save/reveal directly propagates copy failures to the generic action-error toast without recovery.

Save, Save As and first-time Reveal now recover from EACCES/EPERM/EROFS/ENOENT with a localized native Save panel. The already downloaded temporary file is retained until the user selects a destination or cancels. After selection the session and attachment deadline are checked again, then the same file is copied and revealed. Cancellation is quiet and cleans temporary files. Other errors do not request authorization; repeated denial does not create a dialog loop.

Validation: 14 tests passed across save-recovery, attachment-action and Windows compatibility suites. Integration fixture injects sandbox EPERM, verifies one fetch, original output bytes, one success notification and reveal, and cancellation cleanup. This is not a signed-MAS runtime authorization test, nor proof of the original MacBook error code. Persistent security-scoped directory bookmarks are not introduced by this patch.
