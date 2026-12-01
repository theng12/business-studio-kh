# Release receipt — media 0.1.129

app: media
version: 0.1.129
commit: 654d231736719d182e36820adb44a28028e81250
artifact: $HOME/Developer/_orchestra/developer-business/business-studio-kh/app/dist/Business Studio KH-0.1.129.dmg
sha256: 9a923601a9d123ed063dffbe5076b151253a8cc18aa23c881524fce9b2ff41c7
bytes: 256394221
scan: sha256=9a923601a9d123ed063dffbe5076b151253a8cc18aa23c881524fce9b2ff41c7 clean — scan-dmg/2026-11-20, exit 0, 503 files, 2 excused licence/credit addresses, 0 owner hits
gate config: $HOME/Developer/_orchestra/tools/gate-configs/media-0129.sh
gate exit: 0 — GATE PASS media 654d231736719d182e36820adb44a28028e81250 2026-12-01T16:40:21Z
feed readback: 0.1.129 + sha256 9a923601a9d123ed063dffbe5076b151253a8cc18aa23c881524fce9b2ff41c7, PASS signature (Ed25519, 27390 feed bytes / 64 signature bytes, fleet key), published 2026-12-01T16:46:57.723Z — read from https://theng12.github.io/kh-releases/release.json
page state: not applicable — the page mirror is retired; the GitHub release asset is the artifact
dirty: false
retired: 0.1.127 → $HOME/Desktop/_trash/business-studio-kh/2026-12-01 retention/ with a manifest, 244.5 MB
not proven: the Sparkle install-and-relaunch step end to end (it relaunches the host with a visible window — issue row 20261125-28, owner-accepted as non-blocking 2026-11-25); the separate idle-footprint step reads UNMEASURED in this config, though the gate's own idle step did measure: 4-process tree 500.4 → 480.4 MB, swap used 4251.69 → 4243.69 MB, `window:shown=0`, `db:ready=1`; install acceptance on an intended machine

## Closeout

retired: 0.1.127, 244.5 MB moved to the Desktop trash with `MANIFEST.md`; `dist/` holds exactly 0.1.129 + 0.1.128.
This release merged three work branches into `main` at `654d231` — `codex/product-editor-0129`,
`codex/trade-finance-0129`, `codex/label-studio-0129` — each kept and pushed.

## Evidence

- gate log: `lead/gate-20261201-233228-26239/summary.txt` — steps retention, unit, native, build, dmg-shape, appcast, launch, idle, desktop-safety, commit-identity, scan-dmg all `ok`.
- unit: 2,766 pass / 0 fail on the merged tree (run before the gate, plus the gate's own unit step).
- readback command and output: pending the feed row — `feed-verify.sh media-studio --expect-version 0.1.129 --expect-sha 9a923601a9d1…`.
- appcast: `releases/latest/download/appcast.xml` serves 200, 3,217 bytes, `<sparkle:version>0.1.129`, `length="256394221"`, `sparkle:edSignature` present, written from the shipped DMG bytes.
- install acceptance: UNMEASURED on an intended machine — the Launcher installs on the owner's automatic setting.
