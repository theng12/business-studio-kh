# Open work — business-studio-kh

Open tasks and known defects for this repository only; updated in the same commit whenever work starts, changes, or closes.

No open work remains.

## Closed

- [x] **Sparkle install-and-relaunch is proven end to end (`20261125-28`, closed 2026-12-05)** — Executed isolated live Sparkle update from staged `0.1.131` (`PID=8782`) to published `0.1.132` against an isolated `--data-dir` scratch directory under `$HOME` temporary staging (`$PWD/.cache/tmp/sparkle-e2e`) with owner approval. Verified hold acquisition (`[khsparkle] hold taken; starting Sparkle`), update detection (`update found 0.1.132`), download, install (`kh-sparkle:state :: 1` -> `2`), process swap, and relaunch (`E2E_PASS: version=0.1.132 first_pid=8782 relaunched_pids=[9118]`).
