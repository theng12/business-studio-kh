# Release receipt — media 0.1.130

app: media
version: 0.1.130
commit: 072f544ae9d6a57881941be46cc9827005e408b8
artifact: $HOME/Developer/_orchestra/developer-business/business-studio-kh/app/dist/Business Studio KH-0.1.130.dmg
sha256: facb3eb47f0d778dfdffa4ce36efef3da715fad0ed8dce23405600e353f0f307
bytes: 256407636
scan: sha256=facb3eb47f0d778dfdffa4ce36efef3da715fad0ed8dce23405600e353f0f307 clean — scan-dmg/2026-11-20, exit 0, 2 excused licence/credit addresses, 0 owner hits
gate config: $HOME/Developer/_orchestra/tools/gate-configs/media-0130.sh
gate exit: 0 — GATE PASS media 072f544ae9d6a57881941be46cc9827005e408b8 2026-12-01T17:59:12Z
feed readback: 0.1.130 + sha256 facb3eb47f0d778dfdffa4ce36efef3da715fad0ed8dce23405600e353f0f307, PASS signature (Ed25519, 27786 feed bytes / 64 signature bytes, fleet key), published 2026-12-01T18:00:19.120Z — read from https://theng12.github.io/kh-releases/release.json
page state: not applicable — the page mirror is retired; the GitHub release asset is the artifact
dirty: false
retired: 0.1.128 → $HOME/Desktop/_trash/business-studio-kh/2026-12-01 retention/ with a manifest, 244.5 MB
not proven: the Sparkle install-and-relaunch step end to end (it relaunches the host with a visible window — issue row 20261125-28, owner-accepted as non-blocking 2026-11-25); the separate idle-footprint step reads UNMEASURED in this config, though the gate's own idle step measured: 4-process tree 498.0 → 498.7 MB (flat), swap used 3827.62 → 3819.62 MB, `window:shown=0`, `db:ready=1`; install acceptance on an intended machine

## Closeout

retired: 0.1.128, 244.5 MB moved to the Desktop trash with `MANIFEST.md`; `dist/` holds exactly 0.1.130 + 0.1.129.
`main` carries the label phases 4–6 merge at `072f544`; `codex/label-studio-0129` is pushed and kept.

## Evidence

- gate log: `lead/gate-20261202-005132-41604/summary.txt` — steps retention, unit, native, build, dmg-shape, appcast, launch, idle, desktop-safety, commit-identity, scan-dmg all `ok`.
- unit: 2,783 pass / 0 fail; native: 532 pass / 0 fail (both in the gate).
- readback command and output: pending the feed row — `feed-verify.sh media-studio --expect-version 0.1.130 --expect-sha facb3eb47f0d…`.
- appcast: written from the shipped DMG bytes and re-read after the write.
- install acceptance: UNMEASURED on an intended machine — the Launcher installs on the owner's automatic setting.
