# Windows distribution maintenance — Synca
Owner: Synca developer. Same version and dev branch as other 1.2.1 work. Never deploy from a failing verification run.

## Microsoft Store only

All Windows download and upgrade links target https://apps.microsoft.com/detail/9PJ7VZ48QM81.
Never publish Setup, ZIP, Squirrel feeds or release catalogs to ECS. The website
runtime remains a compatibility test target for existing users. A disposable
Windows runner builds Setup in RUNNER_TEMP to verify installation, login and
draft persistence, and Store redirection. Only Store packages, evidence and
diagnostic symbols are archived. The 1.2.0 packaging workflow is retired.

Profile contents are never moved or deleted by the update logic. Do not rename productName, NuGet identity `Synca`, executable `Synca Electron.exe`, website profile or Store identity in routine releases. Different channels have separate local state; sign into the same account to sync cloud content. Do not copy a running Chromium profile.

## Reproducible build and validation
Use `.github/workflows/windows-distribution.yml` on current `dev` (`gh workflow run windows-distribution.yml --ref dev` once registered on default branch, or push a scoped change). This workflow only builds/tests and uploads 14-day artifacts; it cannot deploy production. `gh run view RUN_ID --log-failed` for diagnostics; download the accepted run’s artifacts before expiration and retain them with checksums and commit SHA.

Local Mac tasks remain the normal Web/iOS/Mac build. Windows-specific commands run on the Windows Runner with Node 24, Windows SDK and Visual Studio C++ tools, locked npm dependencies. The Windows window enumerator is compiled for the target architecture and packaged in `resources/native`; screenshot startup does not invoke PowerShell or compile code at runtime:

```powershell
$env:SYNCA_WINDOWS_ARCH = 'x64' # repeat for arm64
npm ci --prefix ../web
npm ci
npm run build:windows
node build.mjs win32 store
# CI-only package, explicitly not for submission:
node build-windows-msix.mjs x64 --ci
# Actual submission identity JSON from Partner Center, outside git:
$env:SYNCA_STORE_IDENTITY = 'C:/secure/synca-store-identity.json'
node build-windows-msix.mjs x64
```
Identity JSON keys: `name`, `publisher`, `publisherDisplayName`, `displayName`. All values must match Partner Center. Never substitute test identity in a release. `WINDOWS_KIT_PATH` can point to the installed SDK's x64 tooling directory. MSIX uses marketing version `major.minor.patch.0`; fourth component stays 0. A rejected package that requires a new version must use a genuinely higher approved package version, not overwrite previously released bytes.

After obtaining the assigned identity, configure repository variable `SYNCA_STORE_IDENTITY_JSON` with these four public package-identity fields (never login credentials). Manually dispatch the same workflow with `store_submission=true` to build the formal-identity MSIX; missing identity fails closed. Default push builds remain CI-identity packages. The workflow does not submit or publish either variant. Failed runs retain compact diagnostic evidence; distributable packages upload only after the verification steps succeed.

## Store release and ongoing updates
- Complete personal login/identity/legal steps through the official onboarding portal. Verify eligibility, reserve the actual app name, record assigned package identity and Product ID (not credentials).
- Use `docs/windows-store/` listing and review materials. Obtain actual Windows screenshots, ≥1366×768 PNG, <50 MB each. Upload per locale; do not use website auto-update screenshots in a Store listing.
- Build with the assigned identity; MakeAppx validation is part of packaging. Run Windows App Certification Kit and Store-installed smoke tests on a compatible Windows desktop before claiming certification readiness. A CI package and a cross-build are insufficient.
- Verify public privacy/support URLs, exact commerce declarations, real reviewer access and IARC answers. User handles legal acceptance and identity verification. Submit only after these gates pass; retain submission ID, certification result and live Store URL.
- Microsoft signs and distributes the approved MSIX and owns updates. Keep both native `process.windowsStore` and packaged marker guards. For every later release, test Store upgrade retaining local state separately from the existing desktop client’s Store redirect.
- After publishing, verify the live install/version on Windows, account sync, basic record operations and Store update discovery. Record actual results, never treat upload success as publication.

## Evidence limits
On disposable x64 and arm64 runners, `windows-acceptance.mjs` seeds the current instrumented binary with synthetic data against loopback, then tests same-version restart, profile persistence, UI, native Setup and Store-only update routing. This does not demonstrate migration from 1.2.0 (89) or a Store-signed installation or upgrade. Never restore retired public downloads for these checks.

References (checked 2026-11-27): [Electron updater](https://www.electronjs.org/docs/latest/api/auto-updater/), [distribution options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/choose-distribution-path), [MSIX requirements](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements?pivots=store-installer-msix), [account registration](https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account?tabs=individual), [Store screenshots](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images), [version numbering](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix).
