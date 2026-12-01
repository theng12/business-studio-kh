# Open work — business-studio-kh

Open tasks and known defects for this repository only; updated in the same commit whenever work starts, changes, or closes.

- [ ] **Label canvas, phases 4–6 are approved and not built yet** — image fit mode with a low-resolution warning, barcode/QR options (human-readable text, quiet zone, error correction), rulers and guides, bleed/safe-area guides, grid size, copy/paste and nudging, group/ungroup, multi-select shared editing, and the Generate & Print sheet layout (labels per sheet, gaps, copies). Phases 1–3 shipped in 0.1.129. **Next:** continue on `codex/label-studio-0129` and ship as the next patch.

- [ ] **Sparkle install-and-relaunch is not proven end to end** — 0.1.127 fixed the update check starting (it now waits for the hold listener and retries a refused hold 3× with 1 s/3 s backoff), and the order is proven in that release's gate; what is unexercised is the last step, where Sparkle installs and relaunches the host, because it terminates and relaunches with no arguments and would open the default data folder. Deferred by the owner on 2026-11-25 as non-blocking (*"none of this is a blocker"*), so it is accepted, not passed. Issue row `20261125-28`. **Next:** with the owner's go for one visible window, run it against a throwaway data folder and record the before/after versions and the relaunch line.
