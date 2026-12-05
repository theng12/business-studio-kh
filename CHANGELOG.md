# What's new

## 0.1.132 — 2026-12-05

- FIX — Packed all 30 multi-argument ERP preload IPC calls (Selling, Purchasing Operations, Inventory, Customers & Loyalty, Reports, Accounting & VAT, and E-Commerce) into single-object payloads and updated their handlers and validators so filters, edits, state transitions, reversals, and Telegram test messages are never dropped over local IPC or client-mode RPC.
- Internal — Added `app-meta.json` at the repo root for fleet catalog publishing (`kh-releases`), added `test/erpPreloadIpc.test.js` regression coverage, and respected `MEDIA_SIGNING_IDENTITY` in `scripts/build-updater-dmg.sh`.

## 0.1.131 — 2026-12-05

- NEW — Full ERP suites for Selling (quotes, sales orders, invoices, returns, POS/kiosk checkout), Purchasing (suppliers, RFQs, purchase orders, goods receipts, supplier bills), Inventory (warehouses, stock movements, stocktakes, reorder points, landed cost), Customers & Loyalty (groups, ledger, loyalty tiers), and Double-Entry Accounting (chart of accounts, journal entries, fiscal periods, reconciliation, tax/P&L/balance-sheet reports), plus executive Overviews and consolidated sidebar navigation.
- NEW — E-commerce & Channels: Bakong KHQR QR payload generation & verification, Telegram channel integration (Settings configuration plus direct Send to Telegram from Social Grid and Catalog), and an interactive Invoice & Document Designer.
- NEW — Overlay Studio upgrades: live SVG/PNG element previews while editing and dragging (Canva-style smooth pointer dragging with alignment snaps), classic EAN-13/UPC-A/EAN-8/Code 128/QR/DataMatrix/ITF-14 barcode formats with visual styling presets and exact aspect/digit parity between browser canvas and server export.
- NEW — Label Studio & Product Library tracking: 5 built-in packaging templates (70×50, 40×30, 80×20, 100×70, 100×100 mm), brand-aware template defaults and dynamic accent strips, product-to-label tracking tab with direct Generate & Print, on-the-spot printing, PDF export, and Telegram send, plus fixed left-aligned selection badge in Generate & Print.
- NEW — Multi-provider AI Studio support (OpenAI, Gemini, Fal, Together, custom providers), hierarchical Category trees, Cost Calculator saved sheets, Product Bundles, Bulk Excel import, and Khmer/English workspace i18n and Business Mode presets.
- FIX — Client mode IPC channel proxying for ERP modules, standardized in-app confirm modals across ERP screens, Social Grid swatch alignment polish, and barcode uniqueness validation.
- Internal — Consolidated navigation tests, ERP unit suites, and brand-aware label/overlay parity tests.

## 0.1.130 — 2026-12-02

- NEW — Images on a label have a fit mode (fill the box, fit inside it, or stretch), rotate in 90° steps, and say so when the photo is too small to print crisply at the size you gave it.
- NEW — Barcodes can show or hide the number underneath, choose its size and side, and set the blank margin either end. QR codes take an error-correction level, a margin and a module size.
- NEW — The label canvas has a millimetre ruler with guides you drag out and snap to, bleed and safe-area guides that are off until you ask for them, and a grid size that matches snapping.
- NEW — Copy and paste elements, nudge them with the arrow keys, group elements so they move and turn together, and change one property across several selected elements at once.
- NEW — Generate & Print lays out a sheet: labels per row and column, the gap between them, and copies per run.
- Internal — Every new property is written by the canvas and the print renderer both, saved templates keep opening unchanged, and the pure maths (fit modes, resolution check, guide snapping, sheet packing) has its own tests.

## 0.1.129 — 2026-12-01

- NEW — A product opens as its own full page now, with tabs across the top: Details, Pricing, Logistics, Images, Barcodes and Custom fields. Every field has room to breathe, and Delete and Duplicate moved into the page's "…" menu.
- NEW — Category and subcategory, colour/finish, unit and country of origin are pick-lists instead of free text: searchable, with a "+" to add a new value on the spot, so products can be sorted and filtered by them later.
- NEW — The barcode tab builds a barcode for you. Choose a format (EAN-13, UPC-A, Code 128) and a country prefix — Cambodia, Thailand, Italy or your own — and it makes a valid number no product is using. You can still type your own.
- NEW — The Default supplier picker is searchable and has the same "+" as Brand, so a supplier can be created without leaving the product.
- NEW — Editing a product no longer saves as you type. Save (or ⌘S) stores it, an "Unsaved changes" note shows until you do, and leaving the page asks before throwing edits away.
- NEW — Facilities lists your banks with country, currency, limits, drawn and headroom, and each bank opens a detail page with its account, SWIFT, contact, margin and facilities.
- NEW — A drawdown asks for Tenor in days (180 by default) and fills the maturity date from the value date, so nobody has to type a date they cannot know.
- NEW — You can record what the bank actually charged on a drawdown. The drawdown then shows our full-term estimate, the bank's bill, the difference, the days the bill implies and a plain reason — the estimate is never overwritten.
- NEW — A label text element has a Font family picker: any font installed on this Mac, searchable, and the canvas and the printed label both use it. A font that is not installed here is called out instead of quietly falling back.
- NEW — The label toolbar adds shapes, not just rectangles: rectangle, rounded rectangle, ellipse and line, each with line thickness, corner radius and a fill you can make see-through.
- NEW — Label text gains letter spacing, line height, vertical alignment, italic, underline, an outline for printing on dark backgrounds, and shrink-to-fit inside its box.
- NEW — Label data rules: price decimals and thousands separators, a date format, "hide when empty", and a show-only-when condition per element.
- FIX — Brand logos and other images no longer keep a locked shape when you drag them. "Lock aspect ratio" is a checkbox in the inspector, on by default for images; untick it to stretch width and height freely, and the Width/Height boxes follow the lock.
- FIX — Changing a text element's font size updates the canvas as you type, not only after you click away.
- FIX — The product page's "…" menu opens inside the panel now, instead of off its left edge where it was clipped to a sliver behind the product grid.
- FIX — Number fields no longer change when the mouse wheel scrolls over them, and the spinner arrows are gone.
- Internal — The font list and picker are shared with Overlay Studio; the print renderer writes the chosen family first, then the bundled Noto faces so Khmer/Thai/CJK text still renders. Every new label property is written by both the canvas and the print renderer, and saved label templates keep opening unchanged.

## 0.1.128 — 2026-12-01

- NEW — The sidebar has a new default shape: a full-width header with the app name, the company switcher and the collapse control, then a narrow column of module icons on the left with that module's pages listed beside it. Click an icon and its pages appear without going back Home; hover an icon to see the module's name. Settings → General → Sidebar switches back to the old single list and lets you hide modules or pages you don't use — hidden pages still open from Search, shortcuts and links.
- NEW — Settings is part of the rail now, set apart at its bottom: when it is open, the page column lists Settings' sections and picking one opens that tab — the page then shows the section itself, not a second copy of the same list. Support is a page inside Settings instead of a footer button; the footer keeps the version and update line.
- NEW — The module rail can show each module's name beside its icon; the toggle sits in the sidebar's top row next to the collapse control. Names only apply when the window is wide enough to keep the page list usable — otherwise the rail stays icons-only and says why.
- NEW — Page groups in the rail (Images / Social, Labels / Catalogs, Staff / Attendance / Pay) fold away under a chevron, with the pages indented. The group holding the open page always shows, and a group's folded state is remembered.
- Internal — Sidebar layout and hidden ids persist in localStorage (userData; survives an update). The filtering lives in renderer/lib/modules.js — `visibleModules` / `visibleSections` / `entryPage` take a `hidden` list — and the rail reuses the existing store navigation.

## 0.1.127 — 2026-11-25

- FIX — Installed copies check for updates again at launch instead of silently skipping the feed. The check now waits until this app's own hold endpoint is listening, after startup work has finished.
- NOTE — If macOS says the app is damaged when you open it, run this once in Terminal: xattr -cr "/Applications/Business Studio KH.app"
- Internal — Sparkle starts from the hold's listening log; a refused hold gets up to three tries with backoff, and each try and the give-up are logged with the reason.

## 0.1.126 — 2026-11-25

- POLISH — Trade Finance → Facilities now shows the commitment fee period beside each fee (for example $112.50 / quarter or $71.88 / month) and makes it clear which lines are tracked under Movements (overdrafts) and which are tracked on Drawdowns (RC / TR).
- POLISH — Attendance kiosk settings now report when macOS is waiting for login-item approval in System Settings, and a packaged kiosk Mac re-registers its login item once after an update if macOS dropped it.
- NOTE — If macOS says the app is damaged when you open it, run xattr -cr "/Applications/Business Studio KH.app" in Terminal once.
- Internal — Added SMAppService login-item readback (kiosk:login-item-state) and one-shot re-registration tracked by machine-local kioskLoginItemRegisteredVersion; pinned the HR before-noon workDate arithmetic check and documented the kiosk local-only PIN and window/Finder boundaries. Live kiosk Mac boot/reboot and sfltool dumpbtm remain UNMEASURED.

## 0.1.125 — 2026-11-24

- POLISH — Background removal now runs in a small hidden helper window of its own, which closes itself when it is not in use. The window you work in keeps the strictest security policy, and the app holds nothing in the background between removals.
- NOTE — If macOS says the app is damaged when you open it, run xattr -cr "/Applications/Business Studio KH.app" in Terminal once.
- Internal — The @imgly ONNX engine moved out of the renderer into main/bgRemovalWindow.js and renderer/bg-worker.html; main and client-mode CSPs are now script-src 'self' 'wasm-unsafe-eval' and only the engine window's policy carries unsafe-eval. Release screenshots are in docs/screenshots/.

## 0.1.124 — 2026-11-23

- NEW — Business Studio KH can update itself with Sparkle, pausing its own work first.
- NOTE — If macOS says the app is damaged when you open it, run xattr -cr "/Applications/Business Studio KH.app" in Terminal once.
- Internal — Sparkle 2.10.1 is signed inside its app and loads under the hardened runtime; the update feed stays switched off until its address answers.

## 0.1.123 — 2026-11-22

- FIX — Updates wait while exports or other work are still running. Interrupted exports show their destination and start time in Export Center.
- FIX — If work is still running when you quit, the app stays open and tells you why.
- FIX — The phone pages ask for confirmation inside the page rather than using a browser popup.
- FIX — A stop signal asks the app to quit safely instead of forcing it closed.
- Internal — Exporting from another Mac now needs both Macs on this version.
- Internal — Update information now identifies Business Studio KH as a business app.

## 0.1.122 — 2026-11-22

- FIX — A backup or a restore that was cut off no longer leaves a full copy of your old data folder sitting beside it for ever. After a week the copy moves into a `_trash` folder next to your data, where you can still recover it, and only once the live folder is proven to hold a working database.
- FIX — Leftover temp folders from an interrupted export, import or backup are cleaned up on the next automatic backup.
- Internal — The database-upgrade line in the log now obeys the same size limit as every other log line, so it can no longer grow the file past the 2 MB ceiling.

## 0.1.121 — 2026-11-21

- FIX — The photo module is called Photos & Media again. Renaming the app had also renamed this module, so "Business Studio" showed up as one of its own modules on Home.
- FIX — A failed update check now reads "Update check failed" with a Retry button beside it, instead of a long sentence that stayed on screen until the app restarted.
- FIX — Purchase orders open from the PO number, which is now a link, and Delete is a quiet button instead of the loudest thing on every row. Dates no longer wrap onto two lines.
- FIX — The history page names what changed. Rows that showed a long internal id now read "HR Settings", "FX Rate" and so on.
- FIX — Empty Trade Finance pages offer the next step inside the box: Add a bank, Go to Facilities, or New rule.
- Internal — Search boxes on Purchase Orders and History no longer cut off their own placeholder text.

## 0.1.120 — 2026-11-21

- NEW — The app is now Business Studio KH. Everything works as before: the same data, the same people and permissions, the same updates. The first time it opens after updating, your settings, AI key and server connection move across by themselves.
- NOTE — Your data folder is not moved. It stays exactly where it is now (usually `Pictures/Business Studio KH`), so nothing has to be re-found or copied. Only a brand-new install starts in `Pictures/Business Studio KH`.
- NOTE — Your old backups still list and restore, including ones written before the rename.
- Internal — The app's identifier (`com.terranash.mediastudiokh`) and its feed id (`media-studio`) stay as they are on purpose: the updater matches those to update an installed copy, so changing them would stop updates. The installer, the SSD kit and the GitHub repository carry the new name.

## 0.1.119 — 2026-11-21

- NEW — Trade Finance now reminds you. A Reminders page lists every loan maturity, overdraft month-end and scheduled fee that is due, with rules for how many days before to say so, a per-facility override, snooze and a log so the same reminder is not repeated. The Trade Finance tile shows a count and Home says it once when the app opens. Reminders stay inside the app; nothing is emailed or messaged.
- NEW — Month-end overdraft interest and due scheduled fees can post themselves. It is off by default and switched on under Trade Finance → Reminders → Month-end.
- UPDATE — Trade Finance now covers everything the separate banking app did: credit lines, drawdowns and part-repayments, overdraft running balances, the interest engine with month-end capitalisation and bank reconciliation, commitment and scheduled fees, maturity reminders, trade-finance reports and the cost of financing per purchase order. It stays off until an owner grants its two permissions in Settings → Roles.
- Internal — New tables `tf_reminder_rules`, `tf_reminder_log` and `tf_settings`, plus `tf_drawdowns.snooze_until`; all additive, no schema version bump. The background pass runs a minute after start and every 12 hours.

## 0.1.118 — 2026-11-20

- FIX — A single image generation is no longer cut off after 30 seconds. Long jobs (several images at once, high quality) were being aborted while OpenAI was still working on them and shown as failed.
- FIX — When OpenAI asks us to slow down, the queue now waits the short time OpenAI names and carries on by itself, instead of marking every waiting job Failed and asking you to submit it again by hand. After five refusals in a row it stops and says why.
- Internal — The generation request gets its own 5-minute ceiling (`TIMEOUT_GENERATE`); a 429 carries the provider's `retry-after` / `x-ratelimit-reset-requests` wait, clamped to 5–180 s, and the runner pauses claims for every task in that window, bounded at 5 automatic retries.

## 0.1.117 — 2026-11-19

- FIX — The installer no longer carries other software's test files. A library this app uses shipped its own test suite inside the app, and a release check stopped the build for it. Nothing else changes; the app works as before.
- Internal — Every `test/`, `tests/`, `__tests__/`, `spec/`, `fixtures/` path and every `*.test.*` / `*.spec.*` file is excluded from the app bundle across all dependencies, and the build now reads the finished bundle and fails if any come back.

## 0.1.116 — 2026-11-19

- FIX — The server Mac no longer accepts other Macs or phones over ordinary Wi-Fi. Every request carries a person's access token, and on Wi-Fi anything on the network could read it. It now listens only on Tailscale (encrypted) and on the Mac itself. A phone or Mac joins the same tailnet and uses the Tailscale address shown in Settings → Multi-Mac.
- NEW — Settings → Multi-Mac → Wi-Fi connections: turn it on for a device that has no Tailscale. The setting states plainly that anyone on that network can then read the traffic; it is off by default and needs a restart.

## 0.1.115 — 2026-11-19

- FIX — On an attendance-kiosk Mac, an automatic update no longer stops to ask for a manager PIN. The updater's stop is now told apart from a person's Quit by the update hold it takes first, so it pauses the queue, quits with no prompt and the relaunch carries on by itself. A person quitting by hand is still asked.
- FIX — If the app cannot open the port an update uses to pause it, it now says so and will not start an update it cannot be paused for, instead of carrying on as if it could.
- Note — This release is signed with a new local certificate. macOS will therefore ask for camera access and other permissions once more after this update; answer them as before. Nothing changes in how the app works.

## 0.1.114 — 2026-11-19

- FIX — The example server address shown in the phone viewer and Multi-Mac settings is now a neutral example (`http://192.0.2.10:13180`). It used to show a real machine's name and address.
- Internal — The release build now checks the finished installer itself for the owner's own network name, tailnet address range, machine name, home folder and coordination path, and stops the build if any of them appears. The check was run against the 0.1.113 installer first and correctly rejected it.

## 0.1.113 — 2026-11-17

- NEW — Trade Finance now supports overdraft (running-balance) credit lines: record opening, draw, repay and adjustment movements with a live running balance, preview and post month-end capitalised interest, compare the bank's actual interest figure with variance status, and record or auto-post recurring fees without double-posting.
- FIX — The local update-hold endpoint now requires the updater's per-request hold-token credential so unauthenticated local processes cannot pause or resume background work.
- Internal — Reconciled Trade Finance Phase B onto 0.1.112 without reverting bounded quit, bounded crash.log or export Stop; added hold-token verification on POST/DELETE /api/maintenance/hold matching Printer's MaintenanceHold contract.

## 0.1.112 — 2026-11-17

- FIX — An export can be stopped. The progress panel has a Stop button, and it stops after the image being written rather than leaving half a file. It works the same for a Social Grid export.
- FIX — Closing the app can no longer stall. If the background server does not stop in five seconds the app closes anyway, so an update's restart is not left waiting on it.
- FIX — The attendance kiosk no longer blocks an update for good when an export is running: it checks again every second and closes as soon as the work ends, giving up after ten minutes instead of holding on.
- FIX — The app's own log file is now small. It was growing without limit — 1.95 GB on one Mac — and now keeps the last 2 MB plus a short tail of the previous one. The next start shrinks an existing oversized log by itself.
- FIX — A start that fails no longer waits for a click when the app was launched in the background.
- Internal — Four smaller fixes in the same paths: a repeated log line is counted instead of repeated, and the log, server, kiosk and boot paths each keep their own bound. The progress overlay cancels a row on the channel its kind belongs to (`socialGrid:cancelExport` for social runs, `exports:cancel` otherwise).

## 0.1.111 — 2026-11-17

- NEW — Trade Finance, a separate module for the money the business owes its banks. Record each bank's credit line: its limit, currency, yearly rate, 360 or 365 day count, whether it revolves, its maturity, and its commitment fee. The list shows what is drawn, what is still available, how much of the line is used, and the fee for one period.
- NEW — Record what is drawn on a line: the principal, value date, maturity, rate, the bank's reference, and the currency actually paid to the supplier with the rate used. A repayment can be part of the amount, with principal and interest recorded separately, and the line stays open until it is fully repaid.
- NEW — Interest is worked out on real calendar days, one rounding at the end, and it follows a part-repayment exactly. The Interest screen shows what each drawdown has accrued since its last charge, and every interest figure that was recorded.
- NEW — Reports gives the lender-side picture: each bank's lines, limits, drawn amount, use and average rate; interest recorded this year; a maturity ladder; and a cash-flow forecast of principal plus estimated interest.
- NEW — Trade Finance is off until an owner grants it. Settings → Roles has two new capabilities, View trade finance and Manage trade finance; grant one and the module appears for that role.
- Internal — New additive tables (banks, facilities, rate history, drawdowns, repayments, interest postings); no schema-version bump, no deletes. Pure money and date math in main/util/tradeMath.js. Every channel is validated and reaches client Macs. Overdraft movements, month-end capitalisation, bank reconciliation, reminders and the purchase-order link are later phases.
- Internal — An overdraft (running-balance) facility is not offered yet; the form says so rather than showing a control that does nothing. Trade finance stays its own register and does not post to the Finance ledger.

## 0.1.110 — 2026-11-15

- FIX — Check for Updates uses this Mac's saved Launcher connection, so a connected Mac can check for updates correctly.
- FIX — Overwriting a cropped image asks inside the app, with a clear option to keep the original.
- FIX — Photo flip and spin-export failures show an error message in the app.
- FIX — An attendance kiosk can now be updated while nobody is standing at it. An installer's Quit used to be refused forever, so updates retried and never installed. A Quit from outside the kiosk screen still asks for a manager PIN and a manager can still turn it down; a Quit nobody answers within 45 seconds is released and written to the log. A quit is never forced while an export or a print render is still running — that update waits for the next try instead.
- NEW — An update now asks the app to pause first: new work stops being picked up, what is already running gets up to 30 seconds to finish, and the update is told exactly what it would interrupt. Anything still running keeps its task so the next start picks it up, nothing new starts while paused, and a pause that no update finishes ends by itself after two minutes. Reopening the app always starts work again — a cancelled update can never leave it refusing jobs.
- Internal — Loopback-only `POST`/`DELETE /api/maintenance/hold` on 127.0.0.1:13181 (`main/updateHold.js`), the shared fleet contract; the AI queue's claim path is closed while it is held.
- Internal — Installer rotation keeps the latest two versions while preserving protected and in-use copies.

## 0.1.109 — 2026-11-13

- FIX — Generate & Print no longer shows a product preview while nothing is selected; it asks you to select a product first.
- FIX — A one-brand catalog now lists the products it will actually print, so the project card, the included list and the PDF agree.
- FIX — The photo viewer's details stay readable over a light photo, and the "Main" badge is easier to read.
- POLISH — The label designer's spread buttons, layer dots and zoom readout are clearer, and the background-colour swatch is named for screen readers.
- POLISH — The Barcode Maker keeps Copy value and Save PNG in the page header and names formats in plain words.
- POLISH — The library, catalog and paging controls use the app's own icons instead of text symbols, and checkboxes use the app's ink colour.
- POLISH — Settings: Payroll has one page title inside Settings, Branches has one primary button, and the built-in role tag is no longer shouted in capitals.
- POLISH — The window background is flat (the faint indigo wash is gone) and the version number in the footer meets the app's minimum text size.

## 0.1.108 — 2026-11-12

- NEW — Only one copy of Business Studio KH runs at a time. Opening it again brings the running window forward.
- NEW — If the server port is already taken, the app says which port and how to fix it instead of failing quietly.
- NEW — Quitting releases the server port and closes the app's connections cleanly.
- NEW — Uninstalling removes the app, its helper and its login item, and keeps your data.

## 0.1.107 — 2026-11-12

- NEW — The application menu now has a visible "Quit Business Studio KH" item with ⌘Q, so you never need Activity Monitor to close the app.
- POLISH — Appearance now offers exactly System, Light and Dark. If you had picked Default in 0.1.106 it now follows System; System remains the starting choice.

## 0.1.106 — 2026-11-12

- NEW — The bottom of the sidebar now has one pill with the app name and version that opens What's new, a small Check for updates button, and an update button only when a newer version is offered.
- NEW — Settings → Appearance offers System, Light, Dark and Default. New setups follow the Mac's appearance; an existing Light setting moves to System once, and you can change it any time.
- NEW — Settings → This Mac shows the connection and storage details that used to sit in the sidebar footer.
- POLISH — The sidebar is a little wider so the footer controls fit on one line.
- POLISH — The packaged helper processes now show the app's name and icon.
- Internal — Check for updates reads the signed Update Studio feed, verifies it and only opens the updater; it never downloads or installs anything itself.
- Internal — Messages stay at bottom-centre, a deliberate choice for this app.

## 0.1.105 — 2026-11-11

- FIX — A packer account no longer sees product prices when it opens the desktop product list. The packing screen never showed prices; now the server hides them there too.
- POLISH — Success messages stay a little longer and error messages stay on screen until you read or dismiss them, with at most three shown at once.
- POLISH — The "new" dot on What's new no longer appears the very first time the app is opened; it still marks a real update.
- POLISH — Dialog corners now match the other KH apps.
- Internal — Adopted the shared KH app UI conventions for messages, dialogs and the What's new marker.

## 0.1.104 — 2026-11-08

- NEW — Pick & Pack: bring in the day's orders from a CSV or Excel file. The column choices are remembered for each source, so the next import is pick file, next, import.
- NEW — Quick add for chat and paper orders: customer, phone and address, then add items by search or by scanning.
- NEW — The /pack page for the packing bench: parcels to pack, packed today and problems, with large product photos and no prices. Scan each item to confirm it, or tap it; an item that is not in the order turns red.
- NEW — Every parcel needs one photo before it is sealed. A value limit in the Photo rule setting can make the photo optional for smaller orders. A sealed parcel, its items and its photo can no longer be changed.
- NEW — Two new permissions, Pack parcels and Manage orders, so a packer account sees only the packing screen.
- Internal — The app is now signed with the shared KH Studio Local Signing identity, so macOS keeps its permissions for Business Studio KH across updates.

## 0.1.103 — 2026-11-04

- NEW — Record branch expenses in dollars or riel, with an optional receipt photo from the desktop or phone.
- NEW — Expenses above your approval limit wait for owner approval. Drafts and waiting expenses leave recorded balances unchanged.
- NEW — Keep cash boxes and bank accounts, record opening balances, and see monthly expenses by branch and category.
- FIX — The company exchange rate is shared between Macs and phones. Recorded expenses keep the rate used when they were submitted.
- Internal — Finance uses the existing ledger, private receipt storage and branch permissions. Posted corrections use a reversal so the original record stays intact.

## 0.1.102 — 2026-11-02

- What's new now keeps the latest release notes together, starting with version 0.1.100.
- You can see the current app version in the sidebar and read what changed in each release.

## 0.1.101 — 2026-11-02

- Added a locally signed Mac installer for KH Updater. The installer keeps the same app identity, so it can replace an earlier installation.

## 0.1.100 — 2026-10-11

- Export the product list to Excel: all products, the ones matching your filters, or the selected products, in the order shown.
- Excel exports use the same columns as the import sample, including your price groups and custom fields. The header stays visible as you scroll.
- Import samples on a second Mac now include the company's price groups and custom fields.
