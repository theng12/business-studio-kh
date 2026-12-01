# Release receipt — media 0.1.128

app: media
version: 0.1.128
commit: b77ec9e2e2ea057d22937087c5dc0b717a8f3d97
artifact: $HOME/Developer/_orchestra/developer-business/business-studio-kh/app/dist/Business Studio KH-0.1.128.dmg
sha256: 96fac178a8024e6271be49ef37254bb37b10e715215b889081519f5490c433ab
bytes: 256388732
scan: sha256=96fac178a8024e6271be49ef37254bb37b10e715215b889081519f5490c433ab clean — scan-dmg/2026-11-20, exit 0, 503 files, 2 excused licence/credit addresses, 0 owner hits
gate config: $HOME/Developer/_orchestra/tools/gate-configs/media-0128.sh
gate exit: 0 — GATE PASS media b77ec9e2e2ea057d22937087c5dc0b717a8f3d97 2026-12-01T14:24:55Z
feed readback: 0.1.128 + sha256 96fac178a8024e6271be49ef37254bb37b10e715215b889081519f5490c433ab, PASS signature (Ed25519, 27005 feed bytes / 64 signature bytes, fleet key), published 2026-12-01T15:44:09.945Z — read from https://theng12.github.io/kh-releases/release.json
page state: not applicable — the page mirror is retired; the GitHub release asset is the artifact
dirty: false
retired: 0.1.126 → $HOME/Desktop/_trash/business-studio-kh/2026-12-01 retention/ with a manifest, 244.5 MB (256,391,761 B file)
not proven: the Sparkle install-and-relaunch step end to end (it relaunches the host with a visible window — issue row 20261125-28, owner-accepted as non-blocking 2026-11-25); live kiosk Mac boot/reboot and `sudo sfltool dumpbtm` (hardware-gated); install acceptance on the kiosk/server Macs

## Closeout

retired: 0.1.126, 244.5 MB moved to the Desktop trash with `MANIFEST.md`; `dist/` holds exactly 0.1.128 + 0.1.127.
This release's gate evidence stays in `lead/gate-20261201-211657-20048/` (cited by this receipt); the two
earlier 0.1.128 runs (one launch failure, one superseded) are kept beside it as the record of the retries.

## Evidence

- gate log: `lead/gate-20261201-211657-20048/summary.txt` — steps retention, unit, native, build, dmg-shape, appcast, launch, idle, desktop-safety, commit-identity, scan-dmg all `ok`; machine 13693 MB available, swap 3015.12 / 4096.00 MB, load 4.78/12 at start; lane `media` acquired 14:16:57Z.
- idle step: main process 218.8 MB, 4-process tree 492.1 MB, `window:shown=0`, `db:ready=1`; measured on the shipped DMG in a hidden instance with a scratch data dir.
- readback command and output: `feed-verify.sh media-studio --expect-version 0.1.128 --expect-sha 96fac178a8024e6271be49ef37254bb37b10e715215b889081519f5490c433ab --public-key <the fleet key the updater pins>` → `PASS signature — Ed25519 verified … 27005 feed bytes, 64 signature bytes`, `app media-studio`, `version 0.1.128`, `bytes 256388732`, `file 96fac178a802-Business.Studio.KH-0.1.128.dmg`, tagline present, `published 2026-12-01T15:44:09.945Z`, exit 0.
- appcast: `releases/latest/download/appcast.xml` serves 200, 3,102 bytes, item `0.1.128`, enclosure naming this asset, written from the shipped DMG bytes and re-read after the write.
- install acceptance: UNMEASURED on an intended machine — the Launcher installs on the owner's automatic setting; this Mac's installed copy still reads the previous version until that pass runs.
