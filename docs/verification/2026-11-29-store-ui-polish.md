# Store UI polish and note loading

Approved: center note lazy loading within the note pane; remove duplicate account header and top divider; 24px purple store arrow in both themes; About only shows a confirmed latest tag or the same store link. No home banner, manual check, download or restart controls. Web shares menu/loading, desktop uses Store links. iOS is deferred.

Implementation:
- Contained loading mode removes viewport min-height and fills only the flex content area; existing full-page loading is unchanged.
- Account menu begins with Settings; account remains in its trigger.
- Arrow uses #6536c9 on #eee7fb (light), #c4a4ff on #35264d (dark), 16px glyph in a 24px circle; keyboard focus and forced colors supported.
- Fixed Store destinations; Windows Store ID comes from the actual submission record. Store-channel preload now permits read-only update metadata. Windows runtime rejects download/install IPC and its controller also blocks legacy installer execution.
- Store metadata is independent of website releases. Missing metadata is unknown; malformed metadata cannot produce “latest”. The backend field is optional so existing clients/releases retain their contract.

Validation:
- Real shared UI: 16 scenarios (Web/Mac/Windows/Windows Store × Chinese/English × light/dark), all passed. Includes delayed note module loading and geometric center assertions, narrow/wide sidebar, keyboard dismissal, removal of duplicate account, unknown/error/current/available states, equal Store links, 24px size and >=4.5:1 purple foreground/background contrast.
- Screenshots: /Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-store-polish/
- Desktop updater/policy/distribution/build-info: 19 tests passed. New Store-only controller test failed before implementation, passed afterward. Store IPC execution check covers native Store identity and packaged channel marker, rejected installer actions/untrusted frames and cleanup.
- Independent review found Mac malformed/missing catalog previously reported current. Reproduction failed first, fix now passes. No remaining review findings.
- Backend catalog contract test passed; backend, Web and shared Electron renderer builds passed.
- Native Windows installation/update is not newly exercised here; in-app Windows Store update integration remains future work. Old broad Electron acceptance script retains unrelated legacy note flows and was not run end-to-end.
- Only Preview Web is deployed in this task. Backend metadata support and desktop changes are local commits for the next release, not an asserted Store publication or a new installer.

Preview deployment succeeded: `/opt/synca-preview/web-releases/20261129T125720Z-0e1ebd3-web`. Authenticated HTML, assets and logo verified; `productionUnchanged: true`. URL: https://synca-preview.haerth.cn/. Implementation commits: `5752ca0`, `2d61cee`, `0e1ebd3`.
