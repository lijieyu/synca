# Approved note statistics UI

Use the already committed Synca v1 text-count policy. Desktop Web/Mac/Windows show a small neutral bottom-right count, selected / total when applicable. Three radio choices (words, characters without spaces, characters with spaces), preference stored locally. Keep full editor space scrollable with bottom padding, no added toolbar. Menu uses keyboard navigation, escape/outside dismissal and restores trigger focus. Selection remains available while operating count controls; selections outside this editor must not leak in. Count changes are local only, never edits/save triggers. Recompute total only when document identity changes and batch selection updates per frame. Hide on narrow/mobile layouts for this desktop-scoped feature.

Remove only the visible percent suffix from send progress. Retain circular progress, 0–100 values, and accessible percentage semantics. Apply shared Web/Electron and native iOS send button presentation.

Verify unit policy, actual editor typing/selection/menu persistence/outside selection/undo/remote updates, light/dark screenshots, renderer build. Native visible-label edit gets an appropriate compile check if available; do not claim real-device testing. Local commits only.
