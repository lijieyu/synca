# Configurable app keyboard shortcuts

## Spec and global constraints

Requirement 18 in docs/1.2.1-acceptance-followup-2026-11-29.md: desktop three clients including Web support changing shortcuts; Web defaults must not conflict with browser find/reload. User approved direct implementation and Web Preview first, followed by other desktop releases after acceptance. Preserve native/browser text-editing commands, IME, account/data behavior and existing screenshot global shortcut controls. Local commits only, no release/push. Production-ready bilingual+traditional Chinese settings, keyboard and screen-reader reachable.

## Task 1: Configurable Web and Electron application commands

Implement device-local preferences for search, sync, settings, clear-completed. In Web default to Alt+Shift+S, Alt+Shift+R, Alt+Shift+Comma, unassigned clear; in Electron keep current command defaults (Cmd/Ctrl+F, Cmd/Ctrl+R, Cmd/Ctrl+Comma, existing platform clear combination). This changes only app-local commands, screenshot shortcut already has a separate working global setting. Native OS close/hide commands remain a reference, not rebindable app commands. Mac native SwiftUI propagation/release is after Preview acceptance.

Settings rows: action + current combination; activate recording, press a chord to save, Escape cancels, offer unassign/reset defaults. Clear hint for recording/errors. Require Ctrl/Meta/Alt or function key; reject modifier-only, duplicates, common OS/browser/tab/window commands and editing/formatting commands where app takeover would break input. Web may permit Ctrl/Cmd+F/R only through explicit customization with a visible conflict warning if intentional; simpler default is reject these on Web with reason. No browser alerts. Persist only after native bridge accepts, with honest errors. No native accelerator may run while recording. No stale settings/hidden dialogs can cause clear or sync. IME and repeats must not invoke actions. Clear still opens existing confirmation, never directly deletes.

Use a shared typed config/event matcher and normalized code/key policy; layout symbols with Alt must not break matching. Web storage updates propagate to open tabs; app config survives restart. Native main owns config and IPC validation, trusted main-frame sender only, no arbitrary channels/paths; update menu accelerators and before-input handling together so each press dispatches once. Renderer consumes native events, does not duplicate them. Preserve legacy bridge behavior safely (unavailable customize hint until package is updated).

Own web/src/components/KeyboardShortcuts.tsx, new shortcut utils/hooks/tests, relevant SettingsPanel/MessageList keyboard handlers and aria shortcuts, desktop app main/preload/platform or new shortcut module, related locales and CSS, frontend.patch compatibility. Coordinate with root before touching shared files. Root owns editor/notes/composed presentation. Reviewer will check exact changed paths.

Validation: meaningful matcher/persistence/validation tests, scoped desktop IPC/accelerator tests, actual Web recording/change/reset and browser Ctrl/Cmd+F/R not swallowed by default. Web TypeScript/build and Electron staged UI build/patch check. Native installed package and Windows physical keyboard checks are explicitly pending later platform acceptance, do not claim release.

Write implementation report to plan workspace, self-review, commit only owned files, then return commit/evidence/concerns. Do not spawn subagents.
