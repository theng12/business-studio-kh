import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useAppStore } from './store/index.js';
import { Sidebar, useUserCaps } from './components/Sidebar.jsx';
import { HOME_PAGE, isHomeShortcut, loadLastPages, shortcutMap, startPage } from './lib/modules.js';
import { hasAnyCap } from './lib/capabilities.js';
import { ToastHost } from './components/Toast.jsx';
import { Button } from './components/ui.jsx';
import { ProgressOverlay } from './components/ProgressOverlay.jsx';
// v0.26.44: ClientSyncOverlay (the full-window first-sync splash) was
// removed. The sidebar NetworkChip now shows boot-sync progress
// inline — no more blocking modal.
import { ConflictModalHost } from './components/ConflictModal.jsx';
import { ShortcutsModal, shortcutBlocked, modalDialogOpen } from './components/ShortcutsModal.jsx';
import { handleSaveShortcut } from './lib/saveShortcut.js';
import { SearchPalette } from './components/SearchPalette.jsx';
// v0.26.44: RemoteChangesBanner removed. Remote events from other
// Macs now auto-apply silently (debounced via catalogEvents.js so
// bursts coalesce to a single per-slice refetch). Conflict detection
// at save time (v0.17.2) still catches the rare two-people-edited-
// the-same-row case. Users can audit cross-Mac edits via the History
// page.
import { PageErrorBoundary } from './components/PageErrorBoundary.jsx';
import { OfflineBanner } from './components/OfflineBanner.jsx';
import { selectSettingsTab } from './modules/Settings/settingsTabs.js';
// v0.49.31: routes split into eager + lazy. Eager = small modules + likely
// first-paint targets (Dashboard is the default; ProductLibrary is the most
// common landing once a company is picked). Lazy = anything heavy whose
// code shouldn\'t weigh down boot. Net effect on the renderer bundle was
// 1,878 KB → ~870 KB main + 4 separate route chunks. See PageFallback
// below for the loading state that fills the brief async gap while a
// chunk fetches.
//
// Why these picks, specifically:
//   - Dashboard, ProductLibrary: shown immediately on most boots — lazy-
//     loading them just paints a flash of skeleton for no real win.
//   - Companies, Brands, Settings, Support: small modules; the lazy split
//     overhead costs more bytes than it saves.
//   - ImageWorkspace, AIStudio, OverlayStudio, ExportCenter, History:
//     heavy, only visited on demand. Lazy-loading is a pure win — boot
//     is faster, the chunk only downloads when the user actually navigates.
//
// React.lazy() requires a default export, but our modules use named exports
// to keep tree-shaking friendly. The `.then(...)` adapter rewraps them so
// the dynamic import returns `{default: Component}` as React expects.
// 2026-10-08: Home (the module grid) is where the app opens — eager.
import { Home } from './modules/Home/index.jsx';
import { Dashboard } from './modules/Dashboard/index.jsx';
import { Companies } from './modules/Companies/index.jsx';
import { Brands } from './modules/Brands/index.jsx';
import { ProductLibrary } from './modules/ProductLibrary/index.jsx';
import { Settings } from './modules/Settings/index.jsx';
import { Support } from './modules/Support/index.jsx';
// v0.49.46: Suppliers — Phase 1 of the costing system. Eagerly imported
// because it's tiny (a single table + a modal form) and pre-loading is
// cheap.
import { Suppliers } from './modules/Suppliers/index.jsx';
// v0.49.47: Purchase Orders + Cost Calculator — Phases 2-4 of the
// costing system. Lazy-split (PO detail page + line editor pull in
// enough chrome that they earn a chunk; Cost Calculator is small but
// no reason to pull it onto the boot path).
const PurchaseOrders = lazy(() =>
  import('./modules/PurchaseOrders/index.jsx').then((m) => ({ default: m.PurchaseOrders })),
);
const CostCalculator = lazy(() =>
  import('./modules/CostCalculator/index.jsx').then((m) => ({ default: m.CostCalculator })),
);

const ImageWorkspace = lazy(() =>
  import('./modules/ImageWorkspace/index.jsx').then((m) => ({ default: m.ImageWorkspace })),
);
const AIStudio = lazy(() =>
  import('./modules/AIStudio/index.jsx').then((m) => ({ default: m.AIStudio })),
);
const OverlayStudio = lazy(() =>
  import('./modules/OverlayStudio/index.jsx').then((m) => ({ default: m.OverlayStudio })),
);
const ExportCenter = lazy(() =>
  import('./modules/ExportCenter/index.jsx').then((m) => ({ default: m.ExportCenter })),
);
const History = lazy(() =>
  import('./modules/History/index.jsx').then((m) => ({ default: m.History })),
);
const LabelTemplates = lazy(() => import('./modules/LabelStudio/LabelTemplates.jsx').then((m) => ({ default: m.LabelTemplates })));
const LabelGenerate = lazy(() => import('./modules/LabelStudio/LabelGenerate.jsx').then((m) => ({ default: m.LabelGenerate })));
function LabelBarcodeRoute() { return <LabelGenerate initialTab="barcode" />; }
function LabelHistoryRoute() { return <LabelGenerate initialTab="history" />; }
const CatalogTemplates = lazy(() => import('./modules/CatalogStudio/index.jsx').then((m) => ({ default: m.CatalogTemplates })));
const CatalogProjects = lazy(() => import('./modules/CatalogStudio/index.jsx').then((m) => ({ default: m.CatalogProjects })));
const SocialGrid = lazy(() => import('./modules/SocialGrid/index.jsx').then((m) => ({ default: m.SocialGrid })));
// Fuel F1 + the thin staff list — lazy: only the people who keep fuel records open them.
const FuelOverview = lazy(() => import('./modules/Fuel/FuelOverview.jsx').then((m) => ({ default: m.FuelOverview })));
const FuelAssets = lazy(() => import('./modules/Fuel/FuelAssets.jsx').then((m) => ({ default: m.FuelAssets })));
const FuelFills = lazy(() => import('./modules/Fuel/FuelFills.jsx').then((m) => ({ default: m.FuelFills })));
const FuelTanks = lazy(() => import('./modules/Fuel/FuelTanks.jsx').then((m) => ({ default: m.FuelTanks })));
const FuelPrices = lazy(() => import('./modules/Fuel/FuelPrices.jsx').then((m) => ({ default: m.FuelPrices })));
const FuelReports = lazy(() => import('./modules/Fuel/FuelReports.jsx').then((m) => ({ default: m.FuelReports })));
const FuelSettingsPage = lazy(() => import('./modules/Fuel/FuelSettingsPanel.jsx').then((m) => ({ default: m.FuelSettingsPanel })));
const Staff = lazy(() => import('./modules/Staff/index.jsx').then((m) => ({ default: m.Staff })));
// Fixed Assets A1 + A2 — lazy: only the people who keep the register open them.
const AssetRegister = lazy(() => import('./modules/Assets/AssetRegister.jsx').then((m) => ({ default: m.AssetRegister })));
const AssetDepreciation = lazy(() => import('./modules/Assets/AssetDepreciation.jsx').then((m) => ({ default: m.AssetDepreciation })));
const AssetTaxYear = lazy(() => import('./modules/Assets/AssetTaxYear.jsx').then((m) => ({ default: m.AssetTaxYear })));
const AssetReports = lazy(() => import('./modules/Assets/AssetReports.jsx').then((m) => ({ default: m.AssetReports })));
const AssetSettingsPage = lazy(() => import('./modules/Assets/AssetSettingsPanel.jsx').then((m) => ({ default: m.AssetSettingsPanel })));
// HR1: People → attendance, review, corrections, overtime, lateness, leave.
const Attendance = lazy(() => import('./modules/People/Attendance.jsx').then((m) => ({ default: m.Attendance })));
const AttReview = lazy(() => import('./modules/People/Review.jsx').then((m) => ({ default: m.Review })));
const AttCorrections = lazy(() => import('./modules/People/Corrections.jsx').then((m) => ({ default: m.Corrections })));
const Overtime = lazy(() => import('./modules/People/Overtime.jsx').then((m) => ({ default: m.Overtime })));
const Lateness = lazy(() => import('./modules/People/Lateness.jsx').then((m) => ({ default: m.Lateness })));
const Leave = lazy(() => import('./modules/People/Leave.jsx').then((m) => ({ default: m.Leave })));
const Payroll = lazy(() => import('./modules/People/Payroll.jsx').then((m) => ({ default: m.Payroll })));
const Loans = lazy(() => import('./modules/People/Loans.jsx').then((m) => ({ default: m.Loans })));
const PeopleSetupPage = lazy(() => import('./modules/People/PeopleSetupPage.jsx').then((m) => ({ default: m.PeopleSetupPage })));
const FinanceExpenses = lazy(() => import('./modules/Finance/index.jsx').then((m) => ({ default: m.FinanceExpenses })));
const FinanceAccounts = lazy(() => import('./modules/Finance/index.jsx').then((m) => ({ default: m.FinanceAccounts })));
const FinanceReports = lazy(() => import('./modules/Finance/index.jsx').then((m) => ({ default: m.FinanceReports })));
// Trade Finance Phase A (docs/TRADE_FINANCE_PLAN.md).
const TradeFacilities = lazy(() => import('./modules/Trade/index.jsx').then((m) => ({ default: m.TradeFacilities })));
const TradeDrawdowns = lazy(() => import('./modules/Trade/index.jsx').then((m) => ({ default: m.TradeDrawdowns })));
const TradeInterest = lazy(() => import('./modules/Trade/index.jsx').then((m) => ({ default: m.TradeInterest })));
const TradeReminders = lazy(() => import('./modules/Trade/index.jsx').then((m) => ({ default: m.TradeReminders })));
const TradeReports = lazy(() => import('./modules/Trade/index.jsx').then((m) => ({ default: m.TradeReports })));
// HR1: the attendance kiosk screen, previewed inside the app (hidden page; the
// real kiosk is its own window — renderer/main.jsx #kiosk).
const KioskPreview = lazy(() => import('./modules/Kiosk/KioskPreview.jsx').then((m) => ({ default: m.KioskPreview })));
// Pick & Pack Phase 0: orders (import, quick add, edit open orders).
const Orders = lazy(() => import('./modules/Pack/index.jsx').then((m) => ({ default: m.Orders })));
// Selling / Sales ERP module.
const PosSale = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.PosSale })));
const SalesInvoices = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesInvoices })));
const SalesQuotations = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesQuotations })));
const SalesOrders = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesOrders })));
const SalesReturns = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesReturns })));
const SalesDeliveries = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesDeliveries })));
const SalesPromotions = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesPromotions })));
const SalesPriceRules = lazy(() => import('./modules/Sales/index.jsx').then((m) => ({ default: m.SalesPriceRules })));
// Purchasing ERP extensions.
const PurchaseIn = lazy(() => import('./modules/Purchasing/index.jsx').then((m) => ({ default: m.PurchaseIn })));
const PurchaseReturn = lazy(() => import('./modules/Purchasing/index.jsx').then((m) => ({ default: m.PurchaseReturn })));
const SupplierStatement = lazy(() => import('./modules/Purchasing/index.jsx').then((m) => ({ default: m.SupplierStatement })));
// Inventory ERP + Module Overviews.
const InventoryOverview = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.InventoryOverview })));
const StockList = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.StockList })));
const StockTransfer = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.StockTransfer })));
const StockAdjustment = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.StockAdjustment })));
const StockHistory = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.StockHistory })));
const ExpiryReport = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.ExpiryReport })));
const WarehouseList = lazy(() => import('./modules/Inventory/index.jsx').then((m) => ({ default: m.WarehouseList })));
const SalesOverview = lazy(() => import('./modules/Overviews/index.jsx').then((m) => ({ default: m.SalesOverview })));
const PurchasingOverview = lazy(() => import('./modules/Overviews/index.jsx').then((m) => ({ default: m.PurchasingOverview })));
const ProductOverview = lazy(() => import('./modules/Overviews/index.jsx').then((m) => ({ default: m.ProductOverview })));
// Customers CRM & Executive Reports Hub.
const CustomerOverview = lazy(() => import('./modules/Customers/index.jsx').then((m) => ({ default: m.CustomerOverview })));
const CustomerList = lazy(() => import('./modules/Customers/index.jsx').then((m) => ({ default: m.CustomerList })));
const CustomerGroups = lazy(() => import('./modules/Customers/index.jsx').then((m) => ({ default: m.CustomerGroups })));
const CustomerStatements = lazy(() => import('./modules/Customers/index.jsx').then((m) => ({ default: m.CustomerStatements })));
const CustomerLoyalty = lazy(() => import('./modules/Customers/index.jsx').then((m) => ({ default: m.CustomerLoyalty })));
const ReportCogsPnl = lazy(() => import('./modules/Reports/index.jsx').then((m) => ({ default: m.ReportCogsPnl })));
const ReportValuation = lazy(() => import('./modules/Reports/index.jsx').then((m) => ({ default: m.ReportValuation })));
const ReportStockAging = lazy(() => import('./modules/Reports/index.jsx').then((m) => ({ default: m.ReportStockAging })));
const ReportSupplierAnalysis = lazy(() => import('./modules/Reports/index.jsx').then((m) => ({ default: m.ReportSupplierAnalysis })));
const ReportCreditExposure = lazy(() => import('./modules/Reports/index.jsx').then((m) => ({ default: m.ReportCreditExposure })));
// Accounting & Finance ERP Statements + People Overview.
const ChartOfAccounts = lazy(() => import('./modules/Accounting/index.jsx').then((m) => ({ default: m.ChartOfAccounts })));
const JournalEntries = lazy(() => import('./modules/Accounting/index.jsx').then((m) => ({ default: m.JournalEntries })));
const FinancialStatements = lazy(() => import('./modules/Accounting/index.jsx').then((m) => ({ default: m.FinancialStatements })));
const VatReturn = lazy(() => import('./modules/Accounting/index.jsx').then((m) => ({ default: m.VatReturn })));
const PeopleOverview = lazy(() => import('./modules/People/PeopleOverview.jsx').then((m) => ({ default: m.PeopleOverview })));
// Phase 4: E-Commerce Storefront, Bakong KHQR, Telegram Channel, and Document Layout Designer.
const EcommerceHub = lazy(() => import('./modules/Ecommerce/index.jsx').then((m) => ({ default: m.EcommerceHub })));
function BakongKhqrRedirect() {
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  useEffect(() => {
    selectSettingsTab('studio', 'khqr');
    setActiveModule('settings');
  }, [setActiveModule]);
  return null;
}
function TelegramChannelRedirect() {
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  useEffect(() => {
    selectSettingsTab('studio', 'telegram');
    setActiveModule('settings');
  }, [setActiveModule]);
  return null;
}
const DocumentLayoutDesigner = lazy(() => import('./modules/Ecommerce/index.jsx').then((m) => ({ default: m.DocumentLayoutDesigner })));
// Products module setup pages (Categories, Units, Price Groups, Product Setup).
const Categories = lazy(() => import('./modules/Categories/index.jsx').then((m) => ({ default: m.Categories })));
const ProductUnitsPage = lazy(() => import('./modules/ProductLibrary/ProductSetupPage.jsx').then((m) => ({ default: m.ProductUnitsPage })));
const ColorFinishesPage = lazy(() => import('./modules/ProductLibrary/ProductSetupPage.jsx').then((m) => ({ default: m.ColorFinishesPage })));
const PriceGroupsPage = lazy(() => import('./modules/ProductLibrary/ProductSetupPage.jsx').then((m) => ({ default: m.PriceGroupsPage })));
const ProductSetupPage = lazy(() => import('./modules/ProductLibrary/ProductSetupPage.jsx').then((m) => ({ default: m.ProductSetupPage })));

const PAGES = {
  home:      Home,
  productoverview: ProductOverview,
  dashboard: Dashboard,
  company:   Companies,
  brands:    Brands,
  categories: Categories,
  productunits: ProductUnitsPage,
  colorfinishes: ColorFinishesPage,
  pricegroups: PriceGroupsPage,
  productsetup: ProductSetupPage,
  suppliers:      Suppliers,
  purchasingoverview: PurchasingOverview,
  purchaseorders: PurchaseOrders,
  purchasein:     PurchaseIn,
  purchasereturn: PurchaseReturn,
  supplierstatement: SupplierStatement,
  costcalc:       CostCalculator,
  inventoryoverview: InventoryOverview,
  stocklist: StockList,
  stocktransfer: StockTransfer,
  stockadjustment: StockAdjustment,
  stockhistory: StockHistory,
  expiryreport: ExpiryReport,
  warehouses: WarehouseList,
  customeroverview: CustomerOverview,
  customerlist: CustomerList,
  customergroups: CustomerGroups,
  customerstatements: CustomerStatements,
  customerloyalty: CustomerLoyalty,
  reportcogs: ReportCogsPnl,
  reportvaluation: ReportValuation,
  reportaging: ReportStockAging,
  reportsuppliers: ReportSupplierAnalysis,
  reportcredit: ReportCreditExposure,
  chartofaccounts: ChartOfAccounts,
  journalentries: JournalEntries,
  financialstatements: FinancialStatements,
  vatreturn: VatReturn,
  peopleoverview: PeopleOverview,
  ecommercehub: EcommerceHub,
  bakongkhqr: BakongKhqrRedirect,
  telegramchannel: TelegramChannelRedirect,
  docdesigner: DocumentLayoutDesigner,
  library:   ProductLibrary,
  workspace: ImageWorkspace,
  aistudio:  AIStudio,
  overlay:   OverlayStudio,
  export:    ExportCenter,
  labeltemplates: LabelTemplates,
  labelgenerate: LabelGenerate,
  barcodes: LabelBarcodeRoute,
  labeljobs: LabelHistoryRoute,
  catalogtemplates: CatalogTemplates,
  catalogprojects: CatalogProjects,
  catalogstudio: CatalogProjects,
  socialgrid: SocialGrid,
  fueloverview: FuelOverview,
  fuelassets: FuelAssets,
  fuelfills: FuelFills,
  fueltanks: FuelTanks,
  fuelprices: FuelPrices,
  fuelreports: FuelReports,
  fuelsettings: FuelSettingsPage,
  staff: Staff,
  assetregister: AssetRegister,
  assetdepreciation: AssetDepreciation,
  assettax: AssetTaxYear,
  assetreports: AssetReports,
  assetsettings: AssetSettingsPage,
  attendance: Attendance,
  attreview: AttReview,
  attcorrections: AttCorrections,
  overtime: Overtime,
  lateness: Lateness,
  leave: Leave,
  payroll: Payroll,
  loans: Loans,
  peoplesettings: PeopleSetupPage,
  financeexpenses: FinanceExpenses,
  financeaccounts: FinanceAccounts,
  financereports: FinanceReports,
  tradefacilities: TradeFacilities,
  tradedrawdowns: TradeDrawdowns,
  tradeinterest: TradeInterest,
  tradereminders: TradeReminders,
  tradereports: TradeReports,
  orders: Orders,
  salesoverview: SalesOverview,
  possale: PosSale,
  salesinvoices: SalesInvoices,
  salesquotations: SalesQuotations,
  salesorders: SalesOrders,
  salesreturns: SalesReturns,
  salesdeliveries: SalesDeliveries,
  salespromotions: SalesPromotions,
  salespricerules: SalesPriceRules,
  kiosk: KioskPreview,
  history:   History,
  settings:  Settings,
  support:   Support,
};

/**
 * v0.49.31: brief loading state shown while a lazy-loaded route chunk fetches.
 * Designed to match the existing app shell — sidebar stays visible (it\'s
 * rendered outside this Suspense boundary), the main content area shows a
 * subtle centred spinner + label. On a local Electron install the chunk
 * fetch resolves in under ~50 ms, so this is rarely visible — it\'s here
 * for completeness, not as a focal point. Reuses the existing `.muted`
 * type style so it blends with the rest of the app\'s loading copy.
 */
function PageFallback() {
  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        color: 'var(--c-text-subtle)',
        fontSize: 13,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 14,
          height: 14,
          borderRadius: '50%',
          border: '2px solid currentColor',
          borderTopColor: 'transparent',
          display: 'inline-block',
          animation: 'spin 0.8s linear infinite',
        }}
      />
      <span>Loading…</span>
      <style>{`@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

/* Derived from the module registry (renderer/lib/modules.js) — the list the
 * sidebar and the Home grid render — so a shortcut can never be advertised by
 * the nav and missing here. Each entry keeps the page's `caps`, because the
 * keyboard must respect the same permissions the nav does (previously ⌘3/⌘4/⌘5
 * opened modules the sidebar had hidden for this role). */
const SHORTCUTS = shortcutMap();

export default function App() {
  const activeModule = useAppStore((s) => s.activeModule);
  const companySwitching = useAppStore((s) => s.companySwitching);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const isModuleAvailable = useAppStore((s) => s.isModuleAvailable);
  /* Same derivation the Sidebar uses, so a keyboard shortcut and the visible nav
   * can never disagree about what this role may open. */
  const appMode = useAppStore((s) => s.appMode);
  // Narrow selectors, never the whole `clientConnection` object: main pushes
  // that object on every RPC, and subscribing to it re-rendered the shell and
  // the active page per request. `useUserCaps` returns a stable array, so the
  // shortcut effect below keeps its keydown listener between pushes.
  const clientStatus = useAppStore((s) => s.clientConnection?.status);
  const userCaps = useUserCaps();
  /* v0.1.31: is this Mac a client that has not been pointed at a server yet?
   * That is a SETUP step, not a fault — but every request fails until it is
   * done, and the failure appeared as a red error on each screen in turn. One
   * banner that says what to do beats a wall of identical errors.
   *
   * Driven by the main process's LIVE connection state, not by the mirrored
   * config value. The mirror is only refreshed on bootstrap, so it stayed ''
   * after the address was typed — which made the banner sit there forever,
   * including after a successful connection. Main pushes `unconfigured` on
   * every poll tick while there is no address and stops the moment there is
   * one, so this clears itself. */
  const clientUnconfigured = appMode === 'client' && clientStatus === 'unconfigured';
  const bootstrap = useAppStore((s) => s.bootstrap);
  const platform = useAppStore((s) => s.platform);
  const [ready, setReady] = useState(false);
  // v0.18.0: shortcuts modal toggled via Cmd/Ctrl+? — discovery hook
  // for everything the keyboard can do in the app.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // v0.18.2: global search palette toggled via Cmd/Ctrl+K.
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    bootstrap().finally(() => setReady(true));
  }, [bootstrap]);

  useEffect(() => {
    const onKey = (e) => {
      const cmdOrCtrl = e.metaKey || e.ctrlKey;
      if (!cmdOrCtrl || e.altKey) return;
      // 0.1.95: ⌘S saves the editor on screen (renderer/lib/saveShortcut.js);
      // not under a modal dialog. The browser default is always prevented.
      if (handleSaveShortcut(e, { dialogOpen: modalDialogOpen(document) })) return;
      // v0.18.0: Cmd/Ctrl + ? opens the shortcuts list. The `?` key
      // typically requires Shift on US keyboards, so we accept either
      // with Shift held OR the literal key '?' (some layouts produce
      // it without). `/` is the unshifted physical key on US layout
      // so we also accept Cmd+Shift+/.
      //
      // v0.1.89: these two may CLOSE their own panel from anywhere, but do
      // not open on top of another modal dialog.
      const dialogOpen = modalDialogOpen(document);
      if (e.key === '?' || (e.shiftKey && (e.key === '/' || e.key === '?'))) {
        e.preventDefault();
        setShortcutsOpen((v) => (v ? false : !dialogOpen));
        return;
      }
      // v0.18.2: Cmd/Ctrl + K opens the search palette.
      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        setSearchOpen((v) => (v ? false : !dialogOpen));
        return;
      }
      // 2026-10-08: ⌘⇧H → Home, under the same guard as the page shortcuts.
      // (Not ⌘0: Electron's default View menu uses it for Actual Size.)
      if (isHomeShortcut(e)) {
        if (shortcutBlocked(e.target, document)) return;
        e.preventDefault();
        setActiveModule(HOME_PAGE);
        return;
      }
      if (e.shiftKey) return;
      const shortcut = SHORTCUTS[e.key];
      if (!shortcut) return;
      // v0.1.89: never switch pages under an open dialog or while typing —
      // the page change unmounts the form and the typing is lost.
      if (shortcutBlocked(e.target, document)) return;
      const { module: target, caps } = shortcut;
      if (!isModuleAvailable(target)) return;
      // Capability gate, matching the sidebar: a shortcut must not reach a
      // module this role cannot see.
      if (!hasAnyCap(userCaps, caps)) return;
      e.preventDefault();
      setActiveModule(target);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveModule, isModuleAvailable, userCaps]);

  /* Open on Home — or, when this account can reach exactly one module (System
   * aside), straight into it. Only until the user has gone anywhere: once the
   * page leaves Home, pressing Home later must stay on Home. */
  const leftHome = useRef(false);
  useEffect(() => {
    if (activeModule !== HOME_PAGE) { leftHome.current = true; return; }
    if (!ready || leftHome.current) return;
    const target = startPage({ caps: userCaps, isAvailable: isModuleAvailable, lastPages: loadLastPages() });
    if (target !== HOME_PAGE) setActiveModule(target);
  }, [ready, userCaps, activeModule, isModuleAvailable, setActiveModule]);

  const Page = PAGES[activeModule] ?? Home;
  const isMac = platform === 'darwin';

  return (
    <div className="shell">
      <Sidebar onSearch={() => { if (!modalDialogOpen(document)) setSearchOpen(true); }} />
      <main className="shell__content" inert={companySwitching ? '' : undefined} aria-busy={companySwitching || undefined}>
        <div className={`titlebar${isMac ? ' titlebar--mac' : ''}`} />
        {clientUnconfigured ? (
          <div className="setup-banner" role="status">
            <strong>This computer is set to Client mode but has no server address yet.</strong>
            <span>
              Nothing can load until it knows which computer holds the data. Enter the server
              address and user token in Settings &rarr; Network &amp; Sync, or switch back to Standalone
              if this computer should use its own data folder.
            </span>
            <Button variant="primary" onClick={() => { selectSettingsTab('network'); setActiveModule('settings'); }}>Open Network &amp; Sync</Button>
          </div>
        ) : null}
        <OfflineBanner />
        {ready ? (
          <PageErrorBoundary pageKey={activeModule}>
            {/* v0.49.31: Suspense INSIDE the error boundary so a chunk-
                load failure surfaces through PageErrorBoundary\'s "we hit
                a snag" UI instead of an unstyled crash. The fallback only
                renders while a lazy route fetches; eager routes render
                synchronously. */}
            <Suspense fallback={<PageFallback />}>
              <Page />
            </Suspense>
          </PageErrorBoundary>
        ) : null}
      </main>
      <ToastHost />
      <ProgressOverlay />
      {/* v0.26.44: ClientSyncOverlay + RemoteChangesBanner removed.
          Sync progress moved to the sidebar NetworkChip (less
          intrusive — user can keep working while data loads).
          Remote-change auto-apply replaced the Refresh banner. */}
      <ConflictModalHost />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
