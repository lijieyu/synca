# Task 3 — Menu and fixed shortcuts

Implementation ready; no files staged/committed, no browser/full build/production writes.

## MessageBubble integration (root-owned; not applied here)

1. In `openRecordMenu`, replace `const recordMenu = window.syncaDesktop?.recordMenu;` with `const nativeAttachmentAction = window.syncaDesktop?.attachmentAction;`.
2. Change the attachment-capability `if (recordMenu)` to `if (nativeAttachmentAction)`. This controls native Preview/Save As/Reveal actions only; all business menus use React.
3. Replace the final `if (!recordMenu) { ... return; } try { const action = await recordMenu... } catch...` block with:

```tsx
const active = document.activeElement;
setBrowserMenu({ options, trigger: active instanceof HTMLElement && row.contains(active) ? active : row });
```

4. Add this branch inside `runRecordAction`, before `action.startsWith('category:')`:

```tsx
} else if ((action === 'preview' || action === 'saveAs' || action === 'reveal') && attachment) {
  await window.syncaDesktop?.attachmentAction?.(action, attachment);
```

5. Image agent's shared viewer should remain the normal `openAttachment` action. Keep native Mac Preview explicitly available as separate OS action if required. No native `recordMenu` property exists now; compiler will flag unintegrated callsites.

## Behavior

- Shared portal business menu with horizontal categories, adjacent pointer hit areas, 350ms delayed sibling-hover close, ArrowRight to submenu, ArrowLeft/Escape to parent, Up/Down/Home/End skipping disabled entries. Viewport fitting and narrow two-column width; focused item scrolls within panel. Outside click/viewport change dismisses and keyboard close restores trigger focus.
- Native business menu IPC removed. Native text/input menus retained. Native attachment actions exposed through a restricted `attachmentAction` bridge using existing trusted-main-frame, allowed-action, signed-in, same-origin media URL and current-session validation.
- App commands are fixed Cmd/Ctrl+F, Cmd/Ctrl+R, Cmd/Ctrl+comma, platform clear chord on Web and Electron. Read-only keyboard reference. Existing custom app prefs are never read; customization/recorder IPC + web persistence removed. Modal/empty-scope guards consume matching Web keys so blocked reload cannot fall through to browser reload.
- New desktop marker `fixedAppShortcuts: true` selects native-owned keys. Native hook owns keyboard dispatch and menu accelerator callbacks are ignored, preventing duplicate dispatch. Renderer retains IME/focus/modal guards. Legacy desktop bridge has existing search fallback.
- Screenshot customization existed before 6379f42 and remains: restored compact original UI plus IME/repeat guard. Existing registration/prefs and atomic durable-save improvement retained. Removed app-recording interception; fixed app-chord conflict validation remains.
- `useShortcutPreferences()` remains a read-only adapter for MessageListView labels; no parent edits needed there.
- No new translations; locale-additions-menu.json is `{}`.

## Validation

27 targeted checks passed:

- `node --test web/tests/app-shortcuts.test.mjs web/tests/record-context-menu.test.mjs desktop/app-shortcuts.test.cjs desktop/capture.test.cjs desktop/attachment-action.test.cjs` — 21 pass.
- `node --test web/tests/fixed-shortcut-dispatch.test.mjs` — 2 pass (modal/IME and native single dispatch).
- `node --test desktop/windows-compat.test.cjs` — 4 pass (native save, Windows clear, Mac menu and trusted titlebar).
- Scoped `git diff --check` passed.

Root still needs integrated TypeScript/build/browser acceptance. Browser acceptance should verify mouse diagonal travel to category submenu, both-side viewport fitting, checked category, keyboard parent return, native mocked attachment invocation, fixed shortcut help and Web modal reload guard. Existing keyboard-shortcuts.checks.mjs predates new Web clear/settings requirement (expects 2 Web rows/no Web clear); update its assertions if incorporating it in final browser run.

## Suggested logical commits / owned files

Menu:
- web/src/components/RecordContextMenu.tsx
- web/src/components/RecordContextMenu.css
- web/src/utils/recordContextMenu.ts
- web/tests/record-context-menu.test.mjs
- desktop/app/context-menu.cjs
- desktop/attachment-action.test.cjs (new)
- root-integrated MessageBubble.tsx

Shortcut rollback:
- web/src/hooks/useAppShortcuts.ts
- web/src/utils/appShortcuts.ts
- web/src/utils/webShortcutPreferences.ts (deleted)
- web/src/components/KeyboardShortcuts.tsx
- web/src/components/CaptureSettings.tsx
- web/src/components/SettingsPanel.tsx
- web/src/components/SettingsPanel.css
- web/tests/app-shortcuts.test.mjs
- web/tests/fixed-shortcut-dispatch.test.mjs (new)
- desktop/app/app-shortcuts.cjs
- desktop/app/main.cjs
- desktop/app/preload.cjs
- desktop/app/capture/main.cjs
- desktop/app-shortcuts.test.cjs
- desktop/capture.test.cjs
- desktop/windows-compat.test.cjs

SettingsPanel/preload/windows-compat contain shared menu bridge + shortcut rollback edits; either combine Task 3 in one commit or stage their hunks sequentially. Desktop build-ui.mjs already regenerates the shared appShortcuts policy; no change needed. Root owns final frontend.patch reconciliation.
