# Desktop attachment save feedback

Root cause: web saveDownload triggers an anchor download and resolves before native disk completion; Electron will-download only selected the destination and did not report done back to the renderer. Save As similarly copied the file without UI success feedback.

Mac/Windows shared fix: emit saved only on DownloadItem completed (or successful Save As copy), failed on interrupted, ignore cancelled. Skip stale sessions/destroyed contents. Renderer gates subscriptions behind downloadFeedback capability for compatibility with old desktop packages. Reuse localized success (1.5s) and error (4s) Toast, with explicit overlay layer above image viewer; repeated download events restart the toast timer.

Validation: 4 download event tests and existing browser download test pass; web production build passes; desktop JS syntax and diff checks pass. No real Mac/Windows save-dialog acceptance performed this turn; no package replacement or release yet.

Acceptance: save a file and image, with direct download and Ask each time; confirm one completion toast after file exists. Cancel produces no success. Failure produces error. Keep image viewer open and verify toast remains visible. No content layout movement.
