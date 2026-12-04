// Navigation slice — active module + workspace product id, plus the
// MODULES allowlist + ALWAYS_AVAILABLE gating used by `isModuleAvailable`.

import { flushCompanySwitches } from '../lib/companySwitch.js';
import { entryPage, getModule, loadLastPages, rememberPage } from '../lib/modules.js';

// Whitelist of routable module names. Must stay in sync with PAGES in
// App.jsx — `setActiveModule` rejects anything not in this set.
//
// HISTORICAL FOOTGUN: when v0.10.0 added Overlay Studio I forgot to add
// 'overlay' here, so every click on the sidebar entry was *silently*
// swallowed by the guard in setActiveModule. The page never even
// attempted to render — so the page error boundary added in v0.10.2
// couldn't help. Fixed in v0.10.3, plus a console.warn on unknown
// module names so future regressions are at least visible in devtools.
// v0.26.31: 'history' added — global audit-log feed page.
// v0.49.46: 'suppliers' added — OPERATIONS section Phase 1.
// v0.49.47: 'purchaseorders' + 'costcalc' added — OPERATIONS Phase 2-4.
// 2026-10-08: 'home' added — the Home grid of module tiles (renderer/lib/modules.js).
const MODULES = ['home', 'dashboard', 'company', 'brands', 'categories', 'productunits', 'colorfinishes', 'pricegroups', 'productsetup', 'library', 'workspace', 'export', 'aistudio', 'overlay',
  'labeltemplates', 'labelgenerate', 'barcodes', 'labeljobs', 'catalogtemplates', 'catalogprojects', 'catalogstudio',
  'socialgrid',
  'suppliers', 'purchaseorders', 'purchasein', 'purchasereturn', 'supplierstatement', 'costcalc', 'history', 'settings', 'support',
  // Fuel F1 (docs/PEOPLE_AND_FUEL_PLAN.md §5) + the thin staff list.
  'fueloverview', 'fuelassets', 'fuelfills', 'fueltanks', 'fuelprices', 'fuelreports', 'fuelsettings', 'staff',
  // HR1: People (docs/PEOPLE_AND_FUEL_PLAN.md §5.1).
  'attendance', 'attreview', 'attcorrections', 'overtime', 'lateness', 'leave', 'payroll', 'loans', 'peoplesettings',
  // HR1: the attendance kiosk preview (renderer/modules/Kiosk).
  'kiosk',
  // Fixed Assets A1 + A2 (docs/ASSETS_AND_BRANCHES_PLAN.md §8).
  'assetregister', 'assetdepreciation', 'assettax', 'assetreports', 'assetsettings',
  // Pick & Pack Phase 0.
  'orders',
  'financeexpenses', 'financeaccounts', 'financereports',
  // Trade Finance Phase A (docs/TRADE_FINANCE_PLAN.md).
  'tradefacilities', 'tradedrawdowns', 'tradeinterest', 'tradereminders', 'tradereports',
  // Selling / Sales ERP module.
  'salesoverview', 'possale', 'salesinvoices', 'salesquotations', 'salesorders', 'salesreturns', 'salesdeliveries', 'salespromotions', 'salespricerules',
  // Purchasing Overview, Product Overview, and Inventory ERP module.
  'purchasingoverview', 'productoverview', 'inventoryoverview', 'stocklist', 'stocktransfer', 'stockadjustment', 'stockhistory', 'expiryreport', 'warehouses',
  // Customers CRM & Executive Reports Hub.
  'customeroverview', 'customerlist', 'customergroups', 'customerstatements', 'customerloyalty',
  'reportcogs', 'reportvaluation', 'reportaging', 'reportsuppliers', 'reportcredit',
  // Accounting ERP Statements + People Overview.
  'chartofaccounts', 'journalentries', 'financialstatements', 'vatreturn', 'peopleoverview',
  // Phase 4: E-Commerce, Bakong KHQR, Telegram & Document Layout Designer.
  'ecommercehub', 'bakongkhqr', 'telegramchannel', 'docdesigner'];
// Overlay Studio templates are global (not company-scoped), so the module
// stays clickable even when no company has been picked yet — matches the
// header copy inside the module itself.
// v0.26.31: 'history' is also always-available — it reads from the
// global audit_log which doesn't require an active company. Useful
// even before any company has been created (just shows an empty list).
const ALWAYS_AVAILABLE = new Set(['home', 'dashboard', 'company', 'settings', 'support', 'overlay', 'history']);

/** Unique non-empty string ids, order kept — what a hand-off carries. */
export function handoffIds(productIds) {
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(productIds) ? productIds : []) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * 0.1.95: "New catalog with these products" lives only on Catalog Templates.
 * Any navigation to another module drops it, so coming back later does not
 * still offer last week's Library selection. Done here, in the one helper
 * every navigation goes through, rather than on the screen's unmount (React
 * StrictMode unmounts once on mount in development, which would lose it).
 */
export function withHandoffScope(patch) {
  if (!patch || !patch.activeModule || patch.activeModule === 'catalogtemplates') return patch;
  if (Object.prototype.hasOwnProperty.call(patch, 'pendingCatalogProducts')) return patch;
  return { ...patch, pendingCatalogProducts: null };
}

export function createNavigationSlice(set, get) {
  let navigationIntent = 0;

  async function navigate(patch, intent = ++navigationIntent, companyId = get().activeCompanyId) {
    try {
      await flushCompanySwitches();
      if (intent !== navigationIntent || get().activeCompanyId !== companyId) return false;
      set(withHandoffScope(patch));
      // The Home tile reopens the page last visited in each module.
      if (patch?.activeModule) rememberPage(patch.activeModule);
      return true;
    } catch (error) {
      get().addToast(`Couldn't leave this editor: ${error.message}`, 'error');
      return false;
    }
  }

  return {
    // — Navigation. The app opens on Home (App.jsx may skip straight into the
    // only module an account can reach — `startPage` in lib/modules.js).
    activeModule: 'home',

    // — Workspace context
    activeProductId: null,

    // — v0.49.48: cross-module PO navigation. The Library Cost column +
    // the Suppliers "Orders" button jump into the Purchase Orders module
    // with context. These transient fields carry that context across the
    // module switch; the PO module consumes + clears them on mount.
    //   pendingPoId           → open this PO's detail page directly
    //   pendingPoSupplierId   → open the PO list pre-filtered to this supplier
    pendingPoId: null,
    pendingPoSupplierId: null,
    pendingCatalogProjectId: null,
    pendingCatalogTemplateId: null,
    pendingLabelTemplateId: null,
    pendingLibraryProductId: null,
    pendingLibraryProductTab: null,
    // 0.1.95: Library "Use in ▾" hand-offs. Each carries the company it was
    // made in, so a company switch (which also resets them) can never apply
    // one company's products to another. The receiving screen subscribes, so
    // it reacts whether it mounts for this or is already open.
    //   pendingLabelProducts   → Generate & Print preselects these products
    //   pendingCatalogProducts → Catalog Templates creates the next project with them
    pendingLabelProducts: null,
    pendingCatalogProducts: null,

    async setActiveModule(name) {
      if (!MODULES.includes(name)) {
        // Loud-fail in dev/devtools instead of silently dropping the request
        // — the v0.10.0 "Overlay Studio doesn't open" bug was a missing
        // entry here, and the silent return made it invisible. The console
        // line costs nothing in prod and saves hours when a route is
        // mistyped or forgotten.
        // v0.1.25: the message used to say "Update MODULES in store/index.js",
        // which is the wrong file — the allowlist is at the top of THIS file.
        // A breadcrumb that points at the wrong place costs more than none.
        console.warn(`[store] setActiveModule("${name}") ignored — not in the MODULES allowlist at the top of renderer/store/navigation.js. Add it there, or the click keeps doing nothing silently.`);
        return false;
      }
      const intent = ++navigationIntent;
      if (name === get().activeModule) return true;
      return navigate({ activeModule: name }, intent);
    },

    /** Open a module (a Home tile, ⌘K "Go to …"): its last visited page if
     *  this account may still open it, else its first. `caps` comes from the
     *  caller's useUserCaps(). False when nothing in it is available yet. */
    openModule(moduleId, caps) {
      const mod = getModule(moduleId);
      if (!mod) return Promise.resolve(false);
      const page = entryPage(mod, { caps, isAvailable: (id) => get().isModuleAvailable(id), lastPages: loadLastPages() });
      if (!page) return Promise.resolve(false);
      return get().setActiveModule(page);
    },

    setActiveProductId(id) {
      set({ activeProductId: id });
    },

    /* 0.1.94: `opts.navIds` is the list Image Workspace's ◀ ▶ step through —
     * the Library's filtered + sorted ids at the moment it opened the product,
     * frozen. Stepping the live list lost its place: processing bumps
     * updated_at, so the product jumped to the top, and under an "Unprocessed"
     * filter it dropped out of the list altogether. Any other entry point
     * (Dashboard, AI Studio) passes nothing and the Workspace falls back to the
     * whole company. The Workspace's own ◀ ▶ pass the list they stepped. */
    openProductInWorkspace(productId, opts = {}) {
      const navIds = Array.isArray(opts?.navIds) ? opts.navIds : null;
      return navigate({ activeProductId: productId, activeModule: 'workspace', workspaceNavIds: navIds });
    },
    workspaceNavIds: null,
    overlayPreviewProductId: null,
    openOverlayForProduct(productId, companyId = get().activeCompanyId) {
      return navigate({ overlayPreviewProductId: productId || null, activeModule: 'overlay' }, ++navigationIntent, companyId);
    },
    clearOverlayPreviewProduct() { set({ overlayPreviewProductId: null }); },

    // v0.49.48: jump to a specific PO detail (from the Library Cost column).
    openPurchaseOrder(poId) {
      return navigate({ pendingPoId: poId, pendingPoSupplierId: null, activeModule: 'purchaseorders' });
    },
    // v0.49.48: jump to the PO list filtered by a supplier (from Suppliers).
    openPurchaseOrdersForSupplier(supplierId) {
      return navigate({ pendingPoSupplierId: supplierId, pendingPoId: null, activeModule: 'purchaseorders' });
    },
    // Consumed by the PO module once it's read the pending intent.
    clearPendingPoNav() {
      set({ pendingPoId: null, pendingPoSupplierId: null });
    },

    openLibraryProduct(productId, companyId = get().activeCompanyId, tab = null) {
      return navigate({ pendingLibraryProductId: productId, pendingLibraryProductTab: tab || null, activeModule: 'library' }, ++navigationIntent, companyId);
    },
    clearPendingLibraryNav() { set({ pendingLibraryProductId: null, pendingLibraryProductTab: null }); },
    openLabelTemplate(templateId, companyId = get().activeCompanyId) {
      return navigate({ pendingLabelTemplateId: templateId || null, activeModule: 'labeltemplates' }, ++navigationIntent, companyId);
    },
    clearPendingLabelTemplate() { set({ pendingLabelTemplateId: null }); },
    openCatalogProject(projectId, companyId = get().activeCompanyId) {
      return navigate({ pendingCatalogProjectId: projectId, activeModule: 'catalogprojects' }, ++navigationIntent, companyId);
    },
    openCatalogTemplate(templateId, companyId = get().activeCompanyId) {
      return navigate({ pendingCatalogTemplateId: templateId, activeModule: 'catalogtemplates' }, ++navigationIntent, companyId);
    },
    clearPendingCatalogTemplateNav() { set({ pendingCatalogTemplateId: null }); },
    clearPendingCatalogNav() {
      set({ pendingCatalogProjectId: null });
    },

    /* 0.1.95: Library "Use in ▾". */
    sendProductsToLabels(productIds, companyId = get().activeCompanyId, templateId = null) {
      const ids = handoffIds(productIds);
      if (!ids.length || !companyId) return Promise.resolve(false);
      return navigate({ pendingLabelProducts: { companyId, ids, templateId: templateId || null }, activeModule: 'labelgenerate' }, ++navigationIntent, companyId);
    },
    clearPendingLabelProducts() { set({ pendingLabelProducts: null }); },
    startCatalogFromProducts(productIds, companyId = get().activeCompanyId) {
      const ids = handoffIds(productIds);
      if (!ids.length || !companyId) return Promise.resolve(false);
      return navigate({ pendingCatalogProducts: { companyId, ids }, activeModule: 'catalogtemplates' }, ++navigationIntent, companyId);
    },
    clearPendingCatalogProducts() { set({ pendingCatalogProducts: null }); },
    /** Export Center's queue becomes exactly these products. */
    sendProductsToExport(productIds, companyId = get().activeCompanyId) {
      const ids = handoffIds(productIds);
      if (!ids.length || !companyId) return Promise.resolve(false);
      return navigate({ exportQueueIds: ids, activeModule: 'export' }, ++navigationIntent, companyId);
    },

    /* Fuel F1: open a fuel screen with something to do there, e.g.
     * `openFuel('fuelfills', { reviewFillId })` from a flag, or
     * `{ addFill: true }`. Carries the company so a switch cannot apply it to
     * another company's records. */
    fuelIntent: null,
    openFuel(module, intent = null, companyId = get().activeCompanyId) {
      return navigate({ fuelIntent: intent ? { ...intent, module, companyId } : null, activeModule: module }, ++navigationIntent, companyId);
    },
    clearFuelIntent() { set({ fuelIntent: null }); },

    isModuleAvailable(name) {
      if (ALWAYS_AVAILABLE.has(name)) return true;
      return !!get().activeCompanyId;
    },
  };
}
