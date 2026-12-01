# Code signing + notarization

## Shared local signing identity (owner-approved, verified 2026-11-08)

Builds sign with the shared **KH Studio Local Signing** identity in this build Mac's login
Keychain (the same certificate Library Studio KH uses), so the app's designated requirement —
`identifier "com.terranash.mediastudiokh" and certificate leaf = H"b8f43e85…"` — stays the same
across versions and macOS permissions survive updates. The certificate is self-signed and
untrusted on purpose: never copy, export, recreate or change its trust; stop and leave any
password, key-access or trust prompt to the owner.

- electron-builder signs, through `build.mac.sign` → `scripts/sign-mac.js`, which calls
  `@electron/osx-sign` (nested code first, then the bundle; no `--deep` signing, no hand-sealing).
- `build.mac.identity` is `"-"` only because electron-builder 26 skips signing entirely when it
  cannot find a *trusted* identity; with `"-"` it still calls the hook, and the hook always
  substitutes the shared identity and fails loudly if it is missing. There is no ad-hoc fallback.
- `hardenedRuntime` is off and `timestamp` is `none`, as with the earlier ad-hoc builds (offline,
  no Developer ID).
- **The certificate is replaced from time to time, and the leaf moves with it (2026-12-01).** The
  build keychain `~/Library/Keychains/kh-studio-signing-20261127.keychain-db` holds no
  `KH Studio Local Signing` alias; it holds `KH Studio Local Signing 2026-11-27`, whose leaf is
  `H"8fcd7da6…"`. electron-builder's default lookup found nothing and signing failed with
  "found 0", so the gate config sets `MEDIA_SIGNING_IDENTITY` to that exact alias. 0.1.127 was
  signed with leaf `ee03a7e8…`, so this release's designated requirement differs from the
  installed app: macOS may re-ask for permissions once after installing 0.1.128. Signing still
  refuses any identity that does not match exactly one certificate with its private key.
- Check a build: `python3 -I scripts/verify-macos-signing.py '<app-or-dmg>' --receipt <r.json>`
  (add `--previous-receipt <older.json>` to require unchanged requirements for the app, its main
  executable and all four helper apps across two differing builds). It also starts the packaged
  app as a throwaway launchd job with its own user-data folder, data folder and port, checks
  `/api/ping` health and version and that the process survives, then boots it out.

## KH Updater builds (verified 2026-11-02; signing updated 2026-11-08)

Run `npm ci` once, then `npm run dist:updater`. This builds one arm64 app,
signs it with the shared identity above and strictly verifies the app (refusing one not signed
by that identity), and creates and ad-hoc signs
`dist/Business Studio KH-<package-version>.dmg` (arm64; filename standard verified 2026-11-03). Bundle ID stays
`com.terranash.mediastudiokh`. The script checks the packaged ID and version,
verifies DMG integrity and restores host native bindings. Building never prunes rollback installers.

### Retention after installed acceptance (2026-11-10)

Build and test on ATLAS; keep the canonical owner's `dist/` unchanged until the new app is
installed and accepted. The final installed verification is also the retention hook:

```bash
python3 -I scripts/verify-macos-signing.py '/Applications/Business Studio KH.app' --receipt /absolute/task/installed.json --packaged-receipt /absolute/task/packaged.json --retain-dist /absolute/task/accepted-pins.json
```

`packaged.json` comes from running the same verifier against the final DMG (it now records the
DMG's SHA-256 and byte count). The hook requires an actual launch check, matching version,
designated requirements and executable/asar hashes, and a current pin matching that DMG and
citing the installed receipt. Package-only checks and `--skip-launch` cannot run retention.

Write trusted pins following `Shared Tools/portfolio/README.md` → Release dist retention:
`schema: 1`, one `apps` entry with `app: "Business Studio KH"`,
`project: "$HOME/Developer/My Own Apps/business-studio-kh"` (the real directory,
not a compatibility symlink), and one or two accepted `releases` (current plus rollback). Each pins `version`, absolute DMG `source`,
`sha256`, `bytes` and absolute existing acceptance `evidence`. The previous release's acceptance
is checked by the lead; evidence existence alone does not prove it. Do dependency/job checks
before this hook. The installed receipt is saved first; the hook then calls the accepted shared
`~/Developer/Shared Tools/portfolio/tools/release-dist.py`. Helper failure exits nonzero and is
not an accepted retention result. Earlier verified copies may remain after a later failure;
refusal does not mean `dist/` was untouched. No filename discovery or automatic version promotion occurs.

The helper records provenance in `dist/.release-dist.json`, only retires its recorded matching
bytes, and leaves unowned files alone. It requires a real `<project>/_trash/dist/`, so the
canonical Media `_trash` symlink needs a separately reviewed migration before any retirement;
never change it or recreate missing evidence to make the helper pass. The historical 0.1.103 /
0.1.104 pair is preserved pending independent eligibility/provenance review. Legacy
`dmgs:prune` is not part of the release path and must not be used to bypass acceptance.

This is local ad-hoc signing for the owner's KH Updater, as requested on
2026-11-02. It is not Apple Developer ID signing or notarization. Feed publishing
belongs to the KH Updater lead; this script never publishes. Do not add an
in-app updater or GitHub release host.

## Historical unsigned build setup (checked 2026-10-02, at 0.1.90)

- **Builds are unsigned.** `package.json` has `build.mac.identity: null`; there is no
  `hardenedRuntime`, entitlements file, `notarize` block or `publish` block, and no Developer ID
  certificate exists.
- **That is the intended setup.** The app is for the owner's Macs and his brother's (AGENTS.md
  §25.3). Install from the DMG, then run `xattr -cr "/Applications/Business Studio KH.app"` once,
  as the README says.
- **Signing, notarization, publishing a release and auto-updates are separate owner decisions**
  (AGENTS.md §26). None has been made. Do not set the Apple environment variables below or add a
  `publish` block without that decision. Hosted GitHub Actions stays disabled, so nothing here
  should run in CI.

The rest of this file is the reference for the day signing is wanted.

## When you're ready to sign

### 1. Get the cert

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) — $99/year.
2. In developer.apple.com → Certificates, Identifiers & Profiles → create a **Developer ID Application** certificate.
3. Download the `.cer`, double-click to install into Keychain Access. Confirm it shows under "login" keychain with a private key.
4. Note the exact certificate Common Name — something like `Developer ID Application: Your Name (TEAMID1234)`.

### 2. Update `package.json`

Replace `mac.identity: null` with the cert name, and add notarization config:

```json
"build": {
  "mac": {
    "target": [{ "target": "dmg", "arch": ["arm64"] }],
    "category": "public.app-category.graphics-design",
    "darkModeSupport": true,
    "minimumSystemVersion": "12.0.0",
    "identity": "Developer ID Application: Your Name (TEAMID1234)",
    "hardenedRuntime": true,
    "gatekeeperAssess": false,
    "entitlements": "build/entitlements.mac.plist",
    "entitlementsInherit": "build/entitlements.mac.plist",
    "notarize": {
      "teamId": "TEAMID1234"
    }
  }
}
```

### 3. Add `build/entitlements.mac.plist`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- Required for Electron + native modules -->
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.cs.allow-dyld-environment-variables</key><true/>
  <key>com.apple.security.cs.disable-library-validation</key><true/>

  <!-- App needs the network (server / client mode) + the user's files -->
  <key>com.apple.security.network.client</key><true/>
  <key>com.apple.security.network.server</key><true/>
  <key>com.apple.security.files.user-selected.read-write</key><true/>
  <key>com.apple.security.files.downloads.read-write</key><true/>
</dict>
</plist>
```

### 4. Notarization credentials

electron-builder needs an app-specific password to submit to Apple's notary service.

1. Sign in to [appleid.apple.com](https://appleid.apple.com/) → Sign-In and Security → App-Specific Passwords → generate one (label it "Business Studio KH notarize").
2. Set environment variables before `npm run dist`:

   ```bash
   export APPLE_ID="you@example.com"
   export APPLE_APP_SPECIFIC_PASSWORD="abcd-efgh-ijkl-mnop"
   export APPLE_TEAM_ID="TEAMID1234"
   ```

3. Run `npm run dist`. electron-builder signs the app, uploads it to Apple's notary service, waits for the staple, and emits a fully notarized DMG.

The first notarization for a new version can take 5–15 minutes. Subsequent ones are usually faster.

### 5. Update the README

Once signed builds are flowing, remove the `xattr -cr` step from the README's install section, and the matching install step in `docs/tasks/HANDOFF.md`.

### 6. Auto-updates

After signing is in place, the next step is `electron-updater` for auto-updates:

1. Pick a release host — GitHub Releases is the easiest (free, electron-updater has built-in support).
2. Add a `publish` block to `package.json → build`:

   ```json
   "publish": {
     "provider": "github",
     "owner": "your-github-handle",
     "repo": "business-studio-kh"
   }
   ```

3. Add `electron-updater` to dependencies, wire `autoUpdater.checkForUpdatesAndNotify()` into `app.whenReady()` in `main/index.js`.
4. Run `GH_TOKEN=ghp_... npm run dist` — electron-builder will both build AND publish the DMG + `latest-mac.yml` to GitHub Releases.

On every launch, the app checks the release host, downloads new versions in the background, and prompts the user to relaunch when ready.

---

Until then, the unsigned DMG plus `xattr -cr` is the workflow. It is needed once per install.
