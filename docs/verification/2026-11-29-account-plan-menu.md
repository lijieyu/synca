# Sidebar account plan entry

Approved design: a single 44px menu header, Free → plan/upgrade page, Synca Pro → account overview. No repeated avatar/email; divider separates it from Settings. Free action uses purple text and chevron, distinct from app-version arrow. Web/Mac/Windows share the renderer; purchase flow is reused, never started automatically.

Implementation uses authoritative accessStatus (unknown stays disabled/loading, never defaults to Free), and a new internal settings target `upgrade` which opens account/plan directly. Existing section events and ordinary Settings continue to open account overview. English uses concise Get Pro / Account to fit the minimum sidebar width.

Validation:
- 25 browser scenarios passed: 3 platforms × 2 plans × 2 themes × 2 languages, plus delayed profile. Covers 44px size, single-line min/max sidebar layout, keyboard selection, Free direct plan navigation, Pro account navigation, ordinary Settings reset, no purchase/new window, unknown not treated as Free.
- Screenshots: /Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-account-plan-menu/
- Shared menu/store/loading regression, 16 scenarios: passed.
- Web and shared Electron renderer builds: passed.
- Preview deployed: `/opt/synca-preview/web-releases/20261129T131349Z-19e819e-web`; authenticated HTML/assets/logo verified and `productionUnchanged: true`. Implementation commit: `19e819e`. No production or new native package release requested.
