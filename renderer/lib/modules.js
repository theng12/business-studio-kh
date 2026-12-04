/**
 * The app's modules — ONE source of truth for the Home grid, the per-module
 * sidebar, the ⌘1–9 / ⌘, shortcuts, the shortcuts list and ⌘K's "Go to".
 *
 * Owner's instruction, 2026-10-08: "i want the 'module' to be a square grid
 * instead. since i will keep adding more features until i get a full app for
 * managing my business". So the app opens on Home (a grid of module tiles) and,
 * inside a module, the sidebar lists only that module's pages.
 *
 * Words. A *module* here is a group of pages (Products, Fuel, …). A *page* is
 * what the store calls `activeModule` (a historical name: `'library'`,
 * `'fuelfills'`, …) and what App.jsx's PAGES map routes. Which module is open is
 * never stored — it is DERIVED from the page id with `moduleOfPage()`, so a
 * hand-off, ⌘K or a shortcut that lands on another module's page switches the
 * sidebar by itself.
 *
 * ADDING A PAGE: add `{ id, name, icon, caps?, shortcut? }` to its module's
 * section below, plus the usual two lines (PAGES in App.jsx, MODULES in
 * store/navigation.js). test/launcher.test.js fails until all three agree.
 *
 * ADDING A MODULE (Finance, …): add one entry to APP_MODULES. The tile,
 * its sidebar and ⌘K follow. Do not add a tile for a module with no built page.
 *
 * Pure data + pure functions: no React, no store, no window — so the tests can
 * load it directly. Icons are named here and drawn in components/navIcons.jsx.
 */
import { hasAnyCap } from './capabilities.js';

export const HOME_PAGE = 'home';

/*
 * `caps`: the page shows when the account has ANY of them (none = everyone).
 * `hidden`: routable and owned by the module, but not listed in its sidebar —
 * Support (reached from the footer) and `catalogstudio`, the old id that still
 * opens Catalog Projects.
 * `badge`: an optional live count on the tile. `caps` gates it, `load(api,
 * companyId)` returns a number; zero, an error or no company shows nothing.
 */
export const APP_MODULES = [
  {
    id: 'selling',
    name: 'Selling',
    description: 'POS, invoices, quotations, orders, delivery and pricing.',
    icon: 'selling',
    sections: [
      {
        pages: [
          { id: 'salesoverview', name: 'Sales Overview', icon: 'dashboard', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'possale', name: 'POS Sale', icon: 'selling', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'salesinvoices', name: 'Invoice', icon: 'assetreport', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'salesquotations', name: 'Quotation', icon: 'catalog', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'salesorders', name: 'Sales Orders', icon: 'po', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'salesreturns', name: 'Sales Return', icon: 'history', caps: ['products.edit', 'finance.record', 'finance.view'] },
        ],
      },
      {
        label: 'Delivery',
        pages: [
          { id: 'orders', name: 'Packing', icon: 'pack', caps: ['orders.manage'] },
          { id: 'salesdeliveries', name: 'Delivery Orders', icon: 'pack', caps: ['products.edit', 'finance.record', 'finance.view'] },
        ],
      },
      {
        label: 'Pricing & Promotion',
        pages: [
          { id: 'salespromotions', name: 'Promotion Management', icon: 'costcalc', caps: ['products.edit', 'finance.record', 'finance.view'] },
          { id: 'salespricerules', name: 'Price Rules', icon: 'interest', caps: ['products.edit', 'finance.record', 'finance.view'] },
        ],
      },
    ],
  },
  {
    id: 'purchasing',
    name: 'Purchasing',
    description: 'Purchase orders, receiving, returns, suppliers and cost.',
    icon: 'po',
    badge: {
      caps: ['costing.view'],
      async load(api, companyId) {
        const rows = await api.purchaseOrders.list(companyId, { status: 'open' });
        return Array.isArray(rows) ? rows.length : 0;
      },
      label: (n) => `${n} open order${n === 1 ? '' : 's'}`,
      tone: 'slate',
    },
    sections: [
      {
        pages: [
          { id: 'purchasingoverview', name: 'Purchasing Overview', icon: 'dashboard', caps: ['costing.view'] },
          { id: 'purchaseorders', name: 'Purchase Orders', icon: 'po', shortcut: '9', caps: ['costing.view'] },
          { id: 'purchasein', name: 'Purchase-In', icon: 'pack', caps: ['costing.view'] },
          { id: 'purchasereturn', name: 'Purchase Return', icon: 'history', caps: ['costing.view'] },
          { id: 'costcalc', name: 'Cost Calculator', icon: 'costcalc', caps: ['costing.view'] },
        ],
      },
      {
        label: 'Supplier',
        pages: [
          { id: 'suppliers', name: 'Suppliers', icon: 'supplier', shortcut: '8', caps: ['costing.view'] },
          { id: 'supplierstatement', name: 'Supplier Statement', icon: 'assetreport', caps: ['costing.view'] },
        ],
      },
    ],
  },
  {
    id: 'inventory',
    name: 'Inventory',
    description: 'Multi-warehouse stock, transfers, adjustments and history.',
    icon: 'pack',
    sections: [
      {
        pages: [
          { id: 'inventoryoverview', name: 'Inventory Overview', icon: 'dashboard', caps: ['products.edit', 'costing.view', 'finance.view'] },
          { id: 'stocklist', name: 'Stock List', icon: 'library', caps: ['products.edit', 'costing.view', 'finance.view'] },
          { id: 'stocktransfer', name: 'Stock Transfer', icon: 'pack', caps: ['products.edit', 'costing.view'] },
          { id: 'stockadjustment', name: 'Stock Adjustment', icon: 'system', caps: ['products.edit', 'costing.view'] },
          { id: 'stockhistory', name: 'Stock History', icon: 'history', caps: ['products.edit', 'costing.view', 'finance.view'] },
          { id: 'expiryreport', name: 'Expiry Report', icon: 'bell', caps: ['products.edit', 'costing.view'] },
          { id: 'warehouses', name: 'Warehouse List', icon: 'company', caps: ['products.edit', 'costing.view'] },
        ],
      },
    ],
  },
  {
    id: 'products',
    name: 'Products',
    description: 'Products, categories, brands, units and price groups.',
    icon: 'products',
    sections: [
      {
        pages: [
          { id: 'productoverview', name: 'Product Overview', icon: 'dashboard', shortcut: '1' },
          { id: 'dashboard', name: 'Dashboard', icon: 'dashboard', hidden: true },
          { id: 'library', name: 'Product Library', icon: 'library', shortcut: '2' },
          { id: 'brands', name: 'Brands', icon: 'brand' },
          { id: 'categories', name: 'Categories', icon: 'brand' },
          { id: 'productunits', name: 'Units', icon: 'products' },
          { id: 'colorfinishes', name: 'Colors & Finishes', icon: 'overlay' },
          { id: 'pricegroups', name: 'Price Groups', icon: 'costcalc' },
          { id: 'productsetup', name: 'Product Setup', icon: 'settings' },
          { id: 'company', name: 'Company', icon: 'company', hidden: true },
        ],
      },
    ],
  },
  {
    id: 'customers',
    name: 'Customers',
    description: 'Customer directory, groups, AR statements and loyalty.',
    icon: 'supplier',
    sections: [
      {
        pages: [
          { id: 'customeroverview', name: 'Customer Overview', icon: 'dashboard', caps: ['costing.view'] },
          { id: 'customerlist', name: 'Customer List', icon: 'supplier', caps: ['costing.view'] },
          { id: 'customergroups', name: 'Customer Groups', icon: 'brand', caps: ['costing.view'] },
          { id: 'customerstatements', name: 'Balance Statements', icon: 'costcalc', caps: ['costing.view'] },
          { id: 'customerloyalty', name: 'Loyalty & Points', icon: 'heart', caps: ['costing.view'] },
        ],
      },
    ],
  },
  {
    id: 'people',
    name: 'People',
    description: 'Staff, attendance, payroll, leave and fleet fuel.',
    icon: 'staff',
    badge: {
      caps: ['hr.view', 'hr.manage'],
      async load(api) {
        const [review, corrections, leave] = await Promise.all([
          api.attendance.listReview({ status: 'pending', limit: 1 }),
          api.attendance.listCorrections({ status: 'pending', limit: 1 }),
          api.leave.listRequests({ status: 'pending', limit: 1 }),
        ]);
        const n = (v) => (Number.isFinite(v) ? v : 0);
        return n(review?.total) + n(review?.alerts?.length) + n(corrections?.total) + n(leave?.total);
      },
      label: (n) => `${n} waiting`,
      tone: 'amber',
    },
    sections: [
      {
        pages: [
          { id: 'peopleoverview', name: 'People Overview', icon: 'dashboard', caps: ['fuel.manage', 'hr.view', 'hr.manage'] },
          { id: 'staff', name: 'Staff', icon: 'staff', caps: ['fuel.manage', 'hr.view', 'hr.manage'] },
          { id: 'leave', name: 'Leave', icon: 'leave', caps: ['hr.view', 'hr.manage'] },
          { id: 'kiosk', name: 'Kiosk preview', icon: 'staff', caps: ['attendance.kiosk', 'hr.manage'], hidden: true },
        ],
      },
      {
        label: 'Attendance',
        pages: [
          { id: 'attendance', name: 'Attendance', icon: 'attendance', caps: ['hr.view', 'hr.manage'] },
          { id: 'attreview', name: 'Review', icon: 'attreview', caps: ['hr.view', 'hr.manage'] },
          { id: 'attcorrections', name: 'Corrections', icon: 'attcorrection', caps: ['hr.view', 'hr.manage'] },
          { id: 'overtime', name: 'Overtime', icon: 'overtime', caps: ['hr.view', 'hr.manage'] },
          { id: 'lateness', name: 'Lateness', icon: 'lateness', caps: ['hr.view', 'hr.manage'] },
        ],
      },
      {
        label: 'Pay',
        pages: [
          { id: 'payroll', name: 'Payroll', icon: 'payroll', caps: ['payroll.manage'] },
          { id: 'loans', name: 'Loans', icon: 'loans', caps: ['loans.manage'] },
          { id: 'peoplesettings', name: 'HR & Payroll Setup', icon: 'settings', caps: ['hr.manage', 'payroll.manage'] },
        ],
      },
      {
        label: 'Fleet & Fuel',
        pages: [
          { id: 'fueloverview', name: 'Overview', icon: 'fuel', caps: ['fuel.manage'] },
          { id: 'fuelassets', name: 'Vehicles & machines', icon: 'vehicle', caps: ['fuel.record', 'fuel.manage'] },
          { id: 'fuelfills', name: 'Fill-ups', icon: 'fillup', caps: ['fuel.record', 'fuel.manage'] },
          { id: 'fueltanks', name: 'Tanks & dips', icon: 'tank', caps: ['fuel.record', 'fuel.manage'] },
          { id: 'fuelprices', name: 'Prices', icon: 'fuelprice', caps: ['fuel.record', 'fuel.manage'] },
          { id: 'fuelreports', name: 'Reports', icon: 'fuelreport', caps: ['fuel.manage'] },
          { id: 'fuelsettings', name: 'Fuel Setup', icon: 'settings', caps: ['fuel.manage'] },
        ],
      },
    ],
  },
  {
    id: 'finance',
    name: 'Accounting & Finance',
    description: 'Expenses, money accounts, fixed assets and trade finance.',
    icon: 'bank',
    badge: {
      caps: ['trade.view', 'trade.manage'],
      async load(api) {
        const res = await api.trade.reminders.due();
        return Array.isArray(res?.reminders) ? res.reminders.filter((r) => !r.snoozed).length : 0;
      },
      label: (n) => `${n} due`,
      tone: 'amber',
    },
    sections: [
      {
        label: 'Accounting',
        pages: [
          { id: 'financialstatements', name: 'Financial Statements', icon: 'assetreport', caps: ['finance.view', 'assets.view'] },
          { id: 'chartofaccounts', name: 'Chart of Accounts', icon: 'library', caps: ['finance.view', 'assets.view'] },
          { id: 'journalentries', name: 'Journal Entries', icon: 'history', caps: ['finance.view', 'assets.view'] },
          { id: 'vatreturn', name: 'VAT 10% Return', icon: 'taxyear', caps: ['finance.view'] },
        ],
      },
      {
        label: 'Finance & Expenses',
        pages: [
          { id: 'financeexpenses', name: 'Expenses', icon: 'costcalc', caps: ['finance.record', 'finance.view'] },
          { id: 'financeaccounts', name: 'Money accounts', icon: 'costcalc', caps: ['finance.view'] },
          { id: 'financereports', name: 'Reports', icon: 'assetreport', caps: ['finance.view'] },
        ],
      },
      {
        label: 'Asset Management',
        pages: [
          { id: 'assetregister', name: 'Register', icon: 'assetregister', caps: ['assets.view', 'assets.manage'] },
          { id: 'assetdepreciation', name: 'Depreciation', icon: 'depreciation', caps: ['assets.view', 'assets.manage'] },
          { id: 'assettax', name: 'Tax year', icon: 'taxyear', caps: ['assets.view', 'assets.manage'] },
          { id: 'assetreports', name: 'Reports', icon: 'assetreport', caps: ['assets.view', 'assets.manage'] },
          { id: 'assetsettings', name: 'Asset Setup', icon: 'settings', caps: ['assets.manage', 'system.manage'] },
        ],
      },
      {
        label: 'Trade Finance',
        pages: [
          { id: 'tradefacilities', name: 'Facilities', icon: 'bank', caps: ['trade.view', 'trade.manage'] },
          { id: 'tradedrawdowns', name: 'Drawdowns', icon: 'loan', caps: ['trade.view', 'trade.manage'] },
          { id: 'tradeinterest', name: 'Interest', icon: 'interest', caps: ['trade.view', 'trade.manage'] },
          { id: 'tradereminders', name: 'Reminders', icon: 'bell', caps: ['trade.view', 'trade.manage'] },
          { id: 'tradereports', name: 'Reports', icon: 'assetreport', caps: ['trade.view', 'trade.manage'] },
        ],
      },
    ],
  },
  {
    id: 'reports',
    name: 'Reports',
    description: 'P&L margins, stock valuation, aging, AP and AR reports.',
    icon: 'assetreport',
    sections: [
      {
        pages: [
          { id: 'reportcogs', name: 'COGS & P&L', icon: 'assetreport', caps: ['costing.view'] },
          { id: 'reportvaluation', name: 'Inventory Valuation', icon: 'dashboard', caps: ['costing.view'] },
          { id: 'reportaging', name: 'Stock Aging (90+d)', icon: 'history', caps: ['costing.view'] },
          { id: 'reportsuppliers', name: 'Supplier Analysis', icon: 'po', caps: ['costing.view'] },
          { id: 'reportcredit', name: 'Credit Exposure (AR)', icon: 'costcalc', caps: ['costing.view'] },
        ],
      },
    ],
  },
  {
    id: 'media',
    name: 'Studio & E-Commerce',
    description: 'Documents, AI images, Social Grid, labels and catalogs.',
    icon: 'workspace',
    sections: [
      {
        label: 'Documents',
        pages: [
          { id: 'ecommercehub', name: 'Storefront & Orders', icon: 'selling', caps: ['costing.view'], hidden: true },
          { id: 'bakongkhqr', name: 'Bakong KHQR', icon: 'costcalc', caps: ['costing.view'], hidden: true },
          { id: 'telegramchannel', name: 'Telegram Channel', icon: 'bell', caps: ['costing.view'], hidden: true },
          { id: 'docdesigner', name: 'Invoice & Doc Designer', icon: 'catalogtemplate', caps: ['costing.view'] },
        ],
      },
      {
        label: 'Images & AI',
        pages: [
          { id: 'workspace', name: 'Image Workspace', icon: 'workspace', shortcut: '3', caps: ['images.manage'] },
          { id: 'aistudio', name: 'AI Studio', icon: 'aistudio', shortcut: '4', caps: ['ai.run'] },
          { id: 'overlay', name: 'Overlay Studio', icon: 'overlay', shortcut: '5', caps: ['overlay.use'] },
          { id: 'export', name: 'Export Center', icon: 'export', shortcut: '6', caps: ['export.run'] },
        ],
      },
      {
        label: 'Social',
        pages: [
          { id: 'socialgrid', name: 'Social Grid', icon: 'socialgrid', caps: ['catalog.design'] },
        ],
      },
      {
        label: 'Labels',
        pages: [
          { id: 'labeltemplates', name: 'Label Templates', icon: 'label', caps: ['labels.use'] },
          { id: 'labelgenerate', name: 'Generate & Print', icon: 'print', caps: ['labels.use'] },
          { id: 'barcodes', name: 'Barcode Maker', icon: 'barcode', caps: ['labels.use'], sidebarHidden: true },
          { id: 'labeljobs', name: 'Label History', icon: 'labelhistory', caps: ['labels.use'], sidebarHidden: true },
        ],
      },
      {
        label: 'Catalogs',
        pages: [
          { id: 'catalogtemplates', name: 'Catalog Templates', icon: 'catalogtemplate', caps: ['catalog.design'] },
          { id: 'catalogprojects', name: 'Catalog Projects', icon: 'catalog', caps: ['catalog.design'] },
          { id: 'catalogstudio', name: 'Catalog Projects', icon: 'catalog', caps: ['catalog.design'], hidden: true },
        ],
      },
    ],
  },
  {
    id: 'system',
    name: 'System',
    description: 'Settings, backups and the history of every change.',
    icon: 'system',
    sections: [
      {
        pages: [
          { id: 'history', name: 'History', icon: 'history', shortcut: '7', caps: ['history.view'] },
          { id: 'settings', name: 'Settings', icon: 'settings', shortcut: ',' },
          { id: 'support', name: 'Support this app', icon: 'heart', hidden: true },
        ],
      },
    ],
  },
];

/** Every page of every module, each with its `moduleId`, in registry order. */
export function allPages(modules = APP_MODULES) {
  const out = [];
  for (const mod of modules) {
    for (const section of mod.sections) {
      for (const page of section.pages) out.push({ ...page, moduleId: mod.id, section: section.label || null });
    }
  }
  return out;
}

const PAGE_INDEX = new Map(allPages().map((p) => [p.id, p]));
const MODULE_INDEX = new Map(APP_MODULES.map((m) => [m.id, m]));

export function getModule(id) { return MODULE_INDEX.get(id) || null; }
export function getPage(id) { return PAGE_INDEX.get(id) || null; }

/** The module a page belongs to, or null (Home, an unknown id). */
export function moduleOfPage(pageId) {
  const page = PAGE_INDEX.get(pageId);
  return page ? MODULE_INDEX.get(page.moduleId) : null;
}

/** The owner's display preferences as a lookup: module ids and page ids. */
function hiddenIds(hidden) {
  if (hidden instanceof Set) return hidden;
  return new Set(Array.isArray(hidden) ? hidden : []);
}

/**
 * The sidebar sections of a module for this account: hidden pages and pages
 * the account lacks the caps for are dropped, and so is a section left empty.
 * `hidden` is the owner's display-only list (Settings → General → Sidebar): a
 * hidden module id hides its pages, a hidden page id hides just that page.
 */
export function visibleSections(mod, caps, hidden = [], { includeSidebarHidden = false } = {}) {
  if (!mod) return [];
  const hide = hiddenIds(hidden);
  if (hide.has(mod.id)) return [];
  return mod.sections
    .map((s) => ({
      label: s.label || null,
      pages: s.pages.filter((p) => !p.hidden && (includeSidebarHidden || !p.sidebarHidden) && !hide.has(p.id) && hasAnyCap(caps, p.caps)),
    }))
    .filter((s) => s.pages.length > 0);
}

export function visiblePages(mod, caps, hidden = [], opts = {}) {
  return visibleSections(mod, caps, hidden, opts).flatMap((s) => s.pages);
}

/** Modules with at least one page this account may open — the Home tiles. */
export function visibleModules(caps, hidden = [], modules = APP_MODULES) {
  const hide = hiddenIds(hidden);
  return modules.filter((m) => !hide.has(m.id) && visiblePages(m, caps, hide).length > 0);
}

/* ── last page per module ─────────────────────────────────────────────── */

export const LAST_PAGES_KEY = 'Launcher.lastPages';

/** `{ moduleId: pageId }`. Any storage failure reads as "nothing remembered". */
export function loadLastPages(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(LAST_PAGES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/**
 * Remember `pageId` as its module's last page. Hidden pages are not
 * remembered (the System tile should not reopen Support). Returns the new map;
 * a storage that throws keeps working in memory for this session.
 */
export function rememberPage(pageId, current = loadLastPages(), storage = globalThis.localStorage) {
  const page = PAGE_INDEX.get(pageId);
  if (!page || page.hidden || current[page.moduleId] === pageId) return current;
  const next = { ...current, [page.moduleId]: pageId };
  try { storage?.setItem(LAST_PAGES_KEY, JSON.stringify(next)); } catch { /* memory only */ }
  return next;
}

/**
 * The page a tile opens: the module's last visited page when this account may
 * still open it (and it is available — most pages need a company), otherwise
 * its first such page. Null when none is available yet.
 */
export function entryPage(mod, { caps, isAvailable = () => true, lastPages = {}, hidden = [] } = {}) {
  const pages = visiblePages(mod, caps, hidden).filter((p) => isAvailable(p.id));
  if (!pages.length) return null;
  const last = lastPages?.[mod.id];
  return pages.find((p) => p.id === last)?.id || pages[0].id;
}

/**
 * Where the app opens. Home — unless this account can reach exactly one
 * module besides System (which everyone has, for Settings), then straight into
 * it. The Products pages are ungated, so in practice: a view-only role (no
 * capabilities) lands on the Dashboard; anyone with one more module gets Home.
 */
export function startPage({ caps, isAvailable = () => true, lastPages = {}, modules = APP_MODULES } = {}) {
  const mods = visibleModules(caps, [], modules).filter((m) => m.id !== 'system');
  if (mods.length !== 1) return HOME_PAGE;
  return entryPage(mods[0], { caps, isAvailable, lastPages }) || HOME_PAGE;
}

/* ── sidebar display preferences ──────────────────────────────────────── */

export const SIDEBAR_LAYOUT_KEY = 'Sidebar.layout';
export const SIDEBAR_HIDDEN_KEY = 'Sidebar.hidden';
export const SIDEBAR_SECTIONS_KEY = 'Sidebar.collapsedSections';
export const SIDEBAR_NAMED_KEY = 'Sidebar.railNamed';
export const SIDEBAR_COLLAPSED_KEY = 'Sidebar.collapsed';
/* Below this window width the named rail would squeeze the page list, so the
 * rail stays icons-only and the toggle says why. */
export const RAIL_NAMED_MIN_WIDTH = 1100;
/* Fired after a save so the Sidebar and the Settings panel, both mounted,
 * agree without a reload. */
export const SIDEBAR_PREFS_EVENT = 'sidebar-prefs-changed';

function stringList(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch { return []; }
}

/**
 * `{ layout: 'rail' | 'classic', hidden: [moduleId | pageId], collapsedSections:
 * ['<moduleId>:<label>'] }`. Defaults are the Modules rail with everything
 * shown and every section open; a blocked or empty storage reads as the
 * defaults. localStorage lives in the app's userData folder, which an app
 * update replaces the .app around but never touches.
 */
export function loadSidebarPrefs(storage = globalThis.localStorage) {
  const prefs = { layout: 'rail', hidden: [], collapsedSections: [], railNamed: false };
  try {
    if (storage?.getItem(SIDEBAR_LAYOUT_KEY) === 'classic') prefs.layout = 'classic';
    prefs.hidden = stringList(storage?.getItem(SIDEBAR_HIDDEN_KEY));
    prefs.collapsedSections = stringList(storage?.getItem(SIDEBAR_SECTIONS_KEY));
    prefs.railNamed = storage?.getItem(SIDEBAR_NAMED_KEY) === 'true';
  } catch { /* first run / blocked storage: defaults */ }
  return prefs;
}

export function saveSidebarPrefs(prefs, storage = globalThis.localStorage) {
  const next = {
    layout: prefs?.layout === 'classic' ? 'classic' : 'rail',
    hidden: Array.isArray(prefs?.hidden) ? [...new Set(prefs.hidden.filter((id) => typeof id === 'string'))] : [],
    collapsedSections: Array.isArray(prefs?.collapsedSections) ? [...new Set(prefs.collapsedSections.filter((id) => typeof id === 'string'))] : [],
    railNamed: Boolean(prefs?.railNamed),
  };
  try {
    storage?.setItem(SIDEBAR_LAYOUT_KEY, next.layout);
    storage?.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(next.hidden));
    storage?.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(next.collapsedSections));
    storage?.setItem(SIDEBAR_NAMED_KEY, next.railNamed ? 'true' : 'false');
  } catch { /* memory only for this session */ }
  try { globalThis.dispatchEvent?.(new Event(SIDEBAR_PREFS_EVENT)); } catch { /* no DOM (tests) */ }
  return next;
}

/** The named rail applies only when the owner chose it and the window is wide
 *  enough that the page list stays usable. */
export function railNamed(prefs, viewportWidth) {
  return Boolean(prefs?.railNamed) && Number(viewportWidth) >= RAIL_NAMED_MIN_WIDTH;
}

/** The sidebar's collapsed (icon-only) preference — shared with Settings,
 *  which shows its own tab strip when the column cannot. */
export function loadSidebarCollapsed(storage = globalThis.localStorage) {
  try { return storage?.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; } catch { return false; }
}

/** Add an id to the hidden list, or take it out. */
export function toggleHiddenId(id, hidden = []) {
  return hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
}

/** The stable key a collapsible section is remembered by. */
export function sectionKey(moduleId, label) {
  return `${moduleId}:${label}`;
}

/** A section shows when it is open, or when it holds the page on screen. */
export function sectionOpen(collapsedSections = [], key, pages = [], activePageId = null) {
  if (!collapsedSections.includes(key)) return true;
  return pages.some((p) => p.id === activePageId);
}

/* ── shortcuts ────────────────────────────────────────────────────────── */

/** `{ key: { module: pageId, caps } }` for ⌘<key>. */
export function shortcutMap() {
  const map = {};
  for (const p of allPages()) if (p.shortcut) map[p.shortcut] = { module: p.id, caps: p.caps };
  return map;
}

/**
 * The legacy nav shape — `[{ label, items: [{ id, name, shortcut, caps }] }]`
 * — that ShortcutsModal's `navShortcutRows` reads. Derived, never hand-kept.
 */
export const NAV = APP_MODULES.flatMap((m) => m.sections.map((s) => ({
  label: s.label ? `${m.name} · ${s.label}` : m.name,
  items: s.pages.filter((p) => !p.hidden),
})));

/** Home's shortcut: ⌘⇧H. (⌘0 is Electron's default View → Actual Size.) */
export function isHomeShortcut(e) {
  return Boolean(e && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.key === 'h' || e.key === 'H'));
}

/* ── ⌘K ───────────────────────────────────────────────────────────────── */

function words(text) { return String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }

/**
 * "Go to" rows for ⌘K: modules and pages whose name has a word starting with
 * every word of the query ("fuel", "fill", "label hist", "purchas" → Go to
 * Purchasing + Purchase Orders). Modules first, at most `limit`. Only what
 * this account may see; a PAGE row also only when it can open now
 * (`isAvailable` — most pages need a company). A module row is still offered
 * without one, and the palette says why it cannot open. `exact` marks a module
 * whose whole name is the query ("fuel", "business studio").
 */
export function searchNav(query, caps, { limit = 4, isAvailable = () => true } = {}) {
  const q = words(query);
  if (!q.length) return [];
  const matches = (name) => {
    const w = words(name);
    return q.every((part) => w.some((x) => x.startsWith(part)));
  };
  const whole = q.join(' ');
  const out = [];
  for (const mod of visibleModules(caps)) {
    if (matches(mod.name)) {
      out.push({ kind: 'module', id: mod.id, label: `Go to ${mod.name}`, sublabel: mod.description, exact: words(mod.name).join(' ') === whole });
    }
  }
  for (const mod of visibleModules(caps)) {
    for (const page of visiblePages(mod, caps, [], { includeSidebarHidden: true })) {
      if (matches(page.name) && isAvailable(page.id)) out.push({ kind: 'page', id: page.id, label: page.name, sublabel: mod.name });
    }
  }
  return out.slice(0, limit);
}

/**
 * ⌘K's row order. Records (products, POs, …) come first whenever there are
 * any, so Enter on "barcode" opens the product whose name or barcode matched,
 * not Barcode Maker; "Go to" rows lead only when there are no records, or when
 * the query IS a module's name.
 */
export function navLeads(navHits, recordCount) {
  return recordCount === 0 || navHits.some((h) => h.kind === 'module' && h.exact);
}

export function paletteRows(navHits, records) {
  return navLeads(navHits, records.length) ? [...navHits, ...records] : [...records, ...navHits];
}

/** Why a module's pages cannot open yet — the dimmed tile and ⌘K say it. */
export function noCompanyReason(companyCount) {
  return companyCount > 0 ? 'Choose a company first' : 'Create a company first';
}

/* ── tile badges ──────────────────────────────────────────────────────── */

/**
 * The Assets tile's count and words: drafts flagged as needing a cost, plus months
 * whose depreciation is due (ended, not posted yet). `counts` is
 * `assets:list`'s counts, `runs` is `assets:listRuns`. Zero → null.
 */
export function assetsBadge(counts, runs) {
  const needsCost = Number(counts?.needsCost) || 0;
  const due = (Array.isArray(runs?.months) ? runs.months : []).filter((m) => m.status === 'due').length;
  const count = needsCost + due;
  if (!count) return null;
  const parts = [];
  if (needsCost) parts.push(`${needsCost} need${needsCost === 1 ? 's' : ''} a cost`);
  if (due) parts.push(`${due} month${due === 1 ? '' : 's'} to post`);
  return { count, label: parts.join(' · ') };
}

const BADGE_TTL_MS = 60_000;
const badgeCache = new Map();

/**
 * A module's live count, cached per company for a minute. Never throws:
 * no badge, no permission, no company, a failure or zero all give null. A
 * failure is not cached (the next look tries again); Home clears the cache
 * when it mounts and when fuel or purchase-order data changes.
 */
export async function loadBadge(mod, { api, caps, companyId, now = Date.now() } = {}) {
  const badge = mod?.badge;
  if (!badge || !companyId || !api || !hasAnyCap(caps, badge.caps)) return null;
  const key = `${mod.id}|${companyId}`;
  const hit = badgeCache.get(key);
  if (hit && now - hit.at < BADGE_TTL_MS) return hit.value;
  // `load` returns a number, or `{ count, label }` when the words need more
  // than the count (Assets: "3 need a cost · 1 month to post"); null = nothing.
  let n;
  let words = null;
  try {
    const got = await badge.load(api, companyId);
    if (got && typeof got === 'object') { n = Number(got.count); words = got.label || null; } else n = got == null ? 0 : Number(got);
  } catch { return null; }
  if (!Number.isFinite(n)) return null;
  const value = n > 0 ? { count: n, label: words || badge.label(n), tone: badge.tone || 'slate' } : null;
  badgeCache.set(key, { at: now, value });
  return value;
}

/** Forget cached badges — all of them, or one module's. */
export function clearBadgeCache(moduleId) {
  if (!moduleId) { badgeCache.clear(); return; }
  for (const key of [...badgeCache.keys()]) if (key.startsWith(`${moduleId}|`)) badgeCache.delete(key);
}
