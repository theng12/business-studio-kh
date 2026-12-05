Business Studio KH 0.1.132 fixes multi-argument ERP IPC forwarding across Selling, Purchasing, Inventory, Customers & Loyalty, Reports, Accounting, and E-Commerce, and adds fleet `app-meta.json` metadata.

- ERP IPC Reliability Fix: Packed all 30 multi-argument ERP calls in preload into single-object payloads (with matching handler unpacking and object validators) so status updates, conversions, state transitions, filters, supplier/customer ledgers, journal postings/reversals, and Telegram test messages always arrive intact in both standalone and client modes.
- Fleet Metadata: Added `app-meta.json` so central `kh-releases` feed publishing reads Business Studio KH's current name, tagline, and description directly from each release tag.
- Build Tooling: Updated `scripts/build-updater-dmg.sh` to verify against `MEDIA_SIGNING_IDENTITY` when set.
