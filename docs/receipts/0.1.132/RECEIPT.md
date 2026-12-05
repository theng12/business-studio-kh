# Release Receipt — Business Studio KH `0.1.132`

- **Version:** `0.1.132`
- **Release commit:** `94a657bfa271235f6133502c31370b8e5c278739`
- **GitHub Release:** https://github.com/theng12/business-studio-kh/releases/tag/0.1.132
- **Appcast asset:** `a88c8f7fdfd6-Business.Studio.KH-0.1.132.dmg`
- **Download size (bytes):** `256821295`
- **SHA-256:** `a88c8f7fdfd68ee7a99f146b9339ad58d4836091f0fc269df1071e6b5aabc64d`
- **Sparkle Ed25519 signature:** `mflxj1Fp36QbvGot0Tt5RLf/dPJ79dISZ9s3DYkFWJQiPfhjqj41aRzxMn/pM2x+nC/Jxtph930SGCSfbkSHCQ==` (`~/.kh-sparkle/com.terranash.mediastudiokh/private.key`)

## Changes Shipped

1. **ERP Preload Multi-Arg IPC Packing (`main/preload.js`, `main/ipc/*`, `main/server/erpValidators.js`, `test/erpPreloadIpc.test.js`):** Packed all 30 multi-argument ERP `invoke(...)` calls across `sales`, `purchasingOps`, `inventory`, `customers`, `reports`, `accounting`, and `ecommerce` into single-object payloads (with matching handler unpacking and object validators) so status updates, conversions, state transitions, filters, ledgers, journal postings/reversals, and Telegram test messages arrive intact in both standalone and client modes.
2. **Central Feed Metadata (`app-meta.json`):** Added repo-root `app-meta.json` (`type: "business"`, `bundle_id: "com.terranash.mediastudiokh"`, `hold_url: "http://127.0.0.1:13181/api/maintenance/hold"`, `hold_since: "0.1.110"`, `kind: "app-dmg"`) so `kh-releases` reads current app metadata directly from the release tag instead of a stopgap entry in `update-studio-kh/feed-registry.json`.
3. **Updater DMG Verification (`scripts/build-updater-dmg.sh`, `test/releaseScripts.test.js`):** Respected `MEDIA_SIGNING_IDENTITY` when verifying local signing authority.

## Verification Gates

- **ERP preload + validator regression:** `node --test test/erpPreloadIpc.test.js test/validatorCoverage.test.js` — `11 / 11` pass
- **Lint:** `npm run lint` — exited `0` (`0` errors, `9` warnings)
- **Unit tests:** `npm test` — `2,836 / 2,836` pass (`0` fail, `0` skipped)
- **Native tests:** `npm run test:native` — `533 / 533` pass (`0` fail, `0` skipped)
- **DMG leak scan:** `scripts/scan-dmg-leaks.js` — clean (`503` files checked)
- **DMG & code signing:** `hdiutil verify` VALID; `codesign --verify --deep --strict` PASS (`Identifier=com.terranash.mediastudiokh`, `Authority=KH Studio Local Signing 2026-11-27`)
- **Appcast verification:** `appcast-verify.sh` — PASS; live `appcast.xml` serves `0.1.132` (`pubDate: Sat, 05 Dec 2026 02:42:13 GMT`, length `256821295`)

## Sparkle Install-and-Relaunch E2E (`#20261125-28`)

- Launched staged `0.1.131` bundle (`FIRST_PID=8782`) with isolated `--data-dir` scratch storage (`$PWD/.cache/tmp/sparkle-e2e/data`) and owner approval for one visible test window.
- Observed hold handshake (`update-hold :: listening on 127.0.0.1:13181` -> `[khsparkle] hold taken; starting Sparkle`), update detection (`update found 0.1.132`), download, install (`kh-sparkle:state :: 1` -> `2`), and relaunch:
  `E2E_PASS: version=0.1.132 first_pid=8782 relaunched_pids=[9118]`
- Closed `#20261125-28` in `OPEN-WORK.md`.

## Fleet Feed & Install SSD Kits

- Removed stopgap `"business-studio"` entry from `update-studio-kh/feed-registry.json` (`e42ba5a4dac536eeb6f7fada25607b4b57522c1d`) and published `theng12/kh-releases` (`published_at: 2026-12-05T02:50:34.556Z`, feed `sha256: 3b00175d93937507ad4eddce676780b984fc389f92c7d4b1bd314b31a6754d20`).
- Verified live `release.json` and `catalog.json` both serve `business-studio` `0.1.132` from tag `app-meta.json` with zero `media-studio` rows and HTTP `200` (`256821295` bytes) on the signed DMG URL.
- Refreshed mounted `KH-STUDIO-*` SSD kits with `ssd-refresh.sh` and verified `/apps.json` (`business-studio` `0.1.132`, `sha256: a88c8f7fdfd68ee7a99f146b9339ad58d4836091f0fc269df1071e6b5aabc64d`):
  - `KH-STUDIO-ATLAS` — refreshed & verified
  - `KH-STUDIO-NOVA` — refreshed & verified
  - `KH-STUDIO-ORICO` — refreshed & verified
  - `KH-STUDIO-UGREEN` — refreshed & verified
  - `KH-STUDIO-TERRA` — not mounted at verification time
