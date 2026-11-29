# Round 3 note save / sync handoff

Implemented Task B on shared dev. Root owns integration, commits, browser verification and release.

## Files
- `web/src/components/Scratchpad.tsx`
- `web/src/components/Scratchpad.css`
- `web/src/utils/scratchSync.ts` (new)
- `web/tests/scratch-sync.test.ts` (new; add to the explicit `test:node` command)
- This handoff

No API, locale, MarkdownEditor, package or deployment edits made by this task.

## Behavior
- Local writes remain immediate; a content-identical edit is ignored and undo to the confirmed base before upload clears dirty state without moving the saved timestamp.
- Dirty content uploads; clean visible/active notes check authenticated `getScratchpadVersion` and download the body only when the revision changes. Unchanged polls do not persist or rewrite timestamps.
- Clean inactive/hidden notes do not poll; dirty retries keep running. Returning to the note triggers an immediate version check.
- Cmd/Ctrl+S only handles the active note with no interfering dialog/settings. The recognized chord prevents browser Save Page, including during composition; coordinator queues the explicit request until composition ends. Manual refresh uses the same queue. In-flight uploads and subsequent edits are fully acknowledged before success. Automatic saving emits no toast.
- Explicit feedback distinguishes saved/synced, already current, local retained but not synced, local persistence failure, and unresolved conflict. Stale session responses cannot apply data or emit success. Dirty notes retain the session-expiry guard and unload protection.
- Ordinary sync network failures accumulate from the first failure; retries do not reset the grace. At >=60 seconds a reserved header slot after saved time shows a compact warning (icon-only on small screens). Successful sync resets it. No ordinary sync error row moves the note body. Local write/session/conflict issues stay immediate.
- Search bar is an absolute upper-right overlay. New `.scratch-content` is the scrolling container. `r3_images` owns the corresponding MarkdownEditor search-reveal adjustment and was notified of these selectors.

## Strings for root integration
`/private/tmp/synca-r3-note-locales.json` contains proposed `scratch.manual_saved`, `manual_latest`, `manual_failed`, `sync_delayed`, `session_expired` for zh / zh-TW / en. Map zh and zh-TW to the actual locale filenames.

## Verification
- `node --test web/tests/scratch-sync.test.ts web/tests/scratchpad.test.ts`: 23/23 passed (13 coordinator/grace/edit tests and 10 existing draft/conflict/recovery tests).
- New behavioral cases: revision-only/no-body unchanged checks; hidden/inactive clean skipping; dirty retry while inactive; return check; in-flight manual save with newer edits; IME pending save; IME deferred conflict; local failure vs network feedback; session change during read/upload; automatic silence; conflict merge retry; 60-second grace reset; undo before autosave.
- `web/node_modules/.bin/tsc -b web/tsconfig.json --pretty false`: passed after final shortcut adjustment.
- Full `npm run test:node` was run: 86/87 at that intermediate point. Sole failure was parallel work's `tests/record-edit-draft.test.mjs`, because `recordEditDraft.ts` had not yet been created. Log: `/private/tmp/synca-r3-note-suite.log`. No unrelated failure hidden. Root should use the final integrated suite after that work lands.
- Browser/visual checks and live API QA are intentionally deferred to root. Unit tests demonstrate the actual coordinator, not source-text checks.

## Root acceptance checks
1. Edit a note, immediately Cmd/Ctrl+S during an existing save: one truthful success after final text reaches server. Repeat during IME and verify Save Page never appears.
2. Clean manual refresh: Already up to date; network failure: local retained/unsynced. Automatic saves: silent. New server revision updates confirmed time, repeated unchanged polls do not.
3. Inspect network while switching away and returning: no clean note requests while inactive, immediate version check on return, no body download for equal revision; dirty offline content retries away from note.
4. Ordinary offline <60 seconds: no body error or geometry shift. After the threshold: header warning; reconnect clears it. Local storage failure and expired session remain immediate.
5. Search overlay does not move the first paragraph; previous/next reveal hits outside the overlay, with narrow, dark, and touch layouts checked by root.
