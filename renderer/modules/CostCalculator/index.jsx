/**
 * Multi-Industry Cost & Pricing Studio.
 *
 * Supports 5 industry costing modes:
 *   1. Trading & Import (Landed Cost + FX + Customs + Breakage + m²/unit conversion)
 *   2. Manufacturing / Factory (Multi-row BOM + Labor + Overhead + Packaging + Scrap/Yield)
 *   3. Farm & Plantation (Harvest Inputs + Labor + Fuel/Transport + Spoilage)
 *   4. Hotels & Hospitality (Room/Night Cost + Service Charge + 10% VAT + 2% Accom Tax)
 *   5. Property & Equipment Rentals (Lease + Maintenance + Utilization % + Daily/Weekly/Monthly rates)
 *
 * Persists costing sheets via `window.api.costCalc` and links directly to Products & Suppliers.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Input, Select, Textarea } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { ProductPicker, SupplierPicker } from '../../components/EntityPickers.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { parseConflictError, resolveSaveConflict } from '../../components/ConflictModal.jsx';
import { priceEntry, formatPriceEntry } from '../../lib/prices.js';
import { formatPrice } from '../../lib/currencies.js';
import { formatRate, migrateLocalKhrRate } from '../../lib/exchangeRate.js';
import { useBusinessMode } from '../../lib/businessModes.js';
import { useCostingCaps } from '../PurchaseOrders/costingCaps.js';
import { selectSettingsTab } from '../Settings/settingsTabs.js';
import {
  COST_MODES,
  COST_MODE_MAP,
  WHAT_IF_MARGINS,
  buildCostSheetPrintSections,
  buildCustomerQuote,
  computeCostBreakdown,
  defaultInputsForMode,
  fmtKhr,
  fmtUsd,
  marginAgainst,
  marginFromPrice,
  markupFromPrice,
  priceFromMargin,
  retailInCurrency,
} from './costMath.js';
import { ModeInputs } from './ModeInputs.jsx';
import { SavedSheetsTab } from './SavedSheetsTab.jsx';
import './costCalc.css';

const RATES_KEY = 'costcalc.ratesPerUsd';
function loadRates() {
  try {
    const v = JSON.parse(window.localStorage.getItem(RATES_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function saveRates(rates) {
  try {
    window.localStorage.setItem(RATES_KEY, JSON.stringify(rates));
  } catch {
    // Private window: keep in memory only
  }
}

export function CostCalculator() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const houseKhrPerUsd = useAppStore((s) => s.houseKhrPerUsd);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const { canEditProducts } = useCostingCaps();
  const { defaultCostMode } = useBusinessMode(activeCompanyId);

  const effectiveKhrRate = Number(houseKhrPerUsd) > 0 ? Number(houseKhrPerUsd) : 4100;

  // Top tabs
  const [activeTab, setActiveTab] = useState('calculator'); // 'calculator' | 'saved'

  // Saved sheets state
  const [savedSheets, setSavedSheets] = useState([]);
  const [totalSavedCount, setTotalSavedCount] = useState(0);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedSearch, setSavedSearch] = useState('');
  const [savedModeFilter, setSavedModeFilter] = useState('');
  const [savedStatusFilter, setSavedStatusFilter] = useState('');

  // Currently loaded / editing sheet metadata
  const [editingSheetId, setEditingSheetId] = useState(null);
  const [editingCalcNumber, setEditingCalcNumber] = useState('');
  const [editingStatus, setEditingStatus] = useState('draft');
  const [sheetName, setSheetName] = useState('');
  const [notes, setNotes] = useState('');
  const [savingSheet, setSavingSheet] = useState(false);

  // Business mode & per-mode inputs
  const [mode, setMode] = useState(() => defaultCostMode || 'trading');
  const [inputsByMode, setInputsByMode] = useState(() => ({
    trading: defaultInputsForMode('trading', effectiveKhrRate),
    manufacturing: defaultInputsForMode('manufacturing', effectiveKhrRate),
    agriculture: defaultInputsForMode('agriculture', effectiveKhrRate),
    hospitality: defaultInputsForMode('hospitality', effectiveKhrRate),
    rental: defaultInputsForMode('rental', effectiveKhrRate),
  }));
  const userSwitchedModeRef = useRef(false);

  // Sync default mode when company changes (unless user already picked or loaded a sheet)
  useEffect(() => {
    if (!userSwitchedModeRef.current && !editingSheetId && defaultCostMode && COST_MODE_MAP[defaultCostMode]) {
      setMode(defaultCostMode);
    }
  }, [defaultCostMode, editingSheetId]);

  const currentInputs = useMemo(
    () => inputsByMode[mode] || defaultInputsForMode(mode, effectiveKhrRate),
    [inputsByMode, mode, effectiveKhrRate],
  );

  const setCurrentInputs = useCallback((nextInputs) => {
    setInputsByMode((prev) => {
      const prevMode = prev[mode];
      if (mode === 'trading' && nextInputs?.supplierUnitCost !== prevMode?.supplierUnitCost) {
        skipAutoPoFillRef.current = true;
      }
      return { ...prev, [mode]: nextInputs };
    });
  }, [mode]);

  // Products & Suppliers
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState('');
  const [supplier, setSupplier] = useState(null); // { id, name }
  const [costState, setCostState] = useState('idle');
  const [costError, setCostError] = useState('');
  const [costRefresh, setCostRefresh] = useState(0);
  const [costData, setCostData] = useState(null);
  const productRequestRef = useRef(0);
  const costRequestRef = useRef(0);
  const skipAutoPoFillRef = useRef(false);

  // Local foreign currency rates (for comparing stored product prices in non-USD currencies)
  const [localRates, setLocalRates] = useState(() => {
    const { KHR: _khr, ...rest } = loadRates();
    return rest;
  });
  const ratesPerUsd = useMemo(
    () => ({ ...localRates, KHR: houseKhrPerUsd }),
    [localRates, houseKhrPerUsd],
  );

  useEffect(() => {
    if (houseKhrPerUsd == null) return;
    const stored = loadRates();
    if (!Object.prototype.hasOwnProperty.call(stored, 'KHR')) return;
    const { dropped, rest } = migrateLocalKhrRate(stored, houseKhrPerUsd);
    saveRates(rest);
    if (dropped != null) {
      addToast(`The old riel rate ${formatRate(dropped)} is no longer used — the company rate applies.`, 'info');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [houseKhrPerUsd]);

  function setRate(currency, text) {
    setLocalRates((prev) => {
      const next = { ...prev, [currency]: text };
      saveRates(next);
      return next;
    });
  }

  // Dual-tier pricing state (Retail + Wholesale, simultaneous two-way sync)
  const [retailMarginPct, setRetailMarginPct] = useState('40');
  const [retailPriceUsd, setRetailPriceUsd] = useState('');
  const [retailDriver, setRetailDriver] = useState('margin'); // 'margin' | 'price'

  const [wholesaleMarginPct, setWholesaleMarginPct] = useState('25');
  const [wholesalePriceUsd, setWholesalePriceUsd] = useState('');
  const [wholesaleDriver, setWholesaleDriver] = useState('margin'); // 'margin' | 'price'

  const [whatIfTier, setWhatIfTier] = useState('retail'); // 'retail' | 'wholesale'
  const [includeVat, setIncludeVat] = useState(false);

  // Apply prices to product state
  const [applyTarget, setApplyTarget] = useState('both'); // 'retail' | 'wholesale' | 'both'
  const [applyingPrice, setApplyingPrice] = useState(false);

  // Print preview modal state (can print current draft OR any saved sheet)
  const [printPayload, setPrintPayload] = useState(null); // { title, subtitle, sections }

  // Load company products
  useEffect(() => {
    const request = ++productRequestRef.current;
    userSwitchedModeRef.current = false;
    setProducts([]);
    setProductId('');
    setSupplier(null);
    setCostData(null);
    setCostState('idle');
    setCostError('');
    setEditingSheetId(null);
    setEditingCalcNumber('');
    setEditingStatus('draft');
    if (!activeCompanyId) return;
    window.api.products.list(activeCompanyId, {})
      .then((list) => {
        if (request !== productRequestRef.current) return;
        setProducts(Array.isArray(list) ? list : []);
      })
      .catch((err) => {
        if (request !== productRequestRef.current) return;
        addToast(`Failed to load products: ${err.message}`, 'error');
        setProducts([]);
      });
  }, [activeCompanyId, addToast]);

  // Load saved costing sheets
  const loadSavedSheets = useCallback(async () => {
    if (!activeCompanyId || !window.api?.costCalc?.list) return;
    setSavedLoading(true);
    try {
      const [filtered, allRows] = await Promise.all([
        window.api.costCalc.list(activeCompanyId, {
          businessMode: savedModeFilter || undefined,
          status: savedStatusFilter || undefined,
          search: savedSearch.trim() || undefined,
        }),
        (savedModeFilter || savedStatusFilter || savedSearch.trim())
          ? window.api.costCalc.list(activeCompanyId, {})
          : Promise.resolve(null),
      ]);
      const list = Array.isArray(filtered) ? filtered : [];
      setSavedSheets(list);
      setTotalSavedCount(allRows ? (Array.isArray(allRows) ? allRows.length : list.length) : list.length);
    } catch (err) {
      addToast(`Failed to load costing sheets: ${err.message}`, 'error');
      setSavedSheets([]);
    } finally {
      setSavedLoading(false);
    }
  }, [activeCompanyId, savedModeFilter, savedStatusFilter, savedSearch, addToast]);

  useEffect(() => {
    loadSavedSheets();
  }, [loadSavedSheets]);

  // Load PO landed cost history when a product is picked
  useEffect(() => {
    const request = ++costRequestRef.current;
    const companyRequest = productRequestRef.current;
    setCostError('');
    if (!productId) {
      setCostData(null);
      setCostState('idle');
      return undefined;
    }
    setCostState('loading');
    window.api.purchaseOrders.getProductCost(productId)
      .then((c) => {
        if (request !== costRequestRef.current || companyRequest !== productRequestRef.current) return;
        setCostData(c);
        setCostState(c ? 'ready' : 'empty');
        if (!skipAutoPoFillRef.current && c?.latestLandedCostUsd != null) {
          setInputsByMode((prev) => ({
            ...prev,
            trading: {
              ...(prev.trading || defaultInputsForMode('trading', effectiveKhrRate)),
              currency: 'USD',
              fxRate: '1',
              supplierUnitCost: Number(c.latestLandedCostUsd).toFixed(4),
            },
          }));
        }
        skipAutoPoFillRef.current = false;
      })
      .catch((err) => {
        if (request !== costRequestRef.current || companyRequest !== productRequestRef.current) return;
        setCostData(null);
        setCostState('error');
        setCostError(err.message);
        skipAutoPoFillRef.current = false;
      });
    return () => { costRequestRef.current += 1; };
  }, [productId, costRefresh, effectiveKhrRate]);

  // Refresh PO cost when a purchase order changes
  useEffect(() => {
    if (!productId || !window.api?.events?.onCatalogChanged) return undefined;
    return window.api.events.onCatalogChanged((event) => {
      if (event?.kind === 'purchaseOrder' && (!event.companyId || event.companyId === activeCompanyId)) {
        skipAutoPoFillRef.current = true;
        setCostRefresh((v) => v + 1);
      }
    });
  }, [productId, activeCompanyId]);

  // Core cost breakdown calculation
  const breakdown = useMemo(
    () => computeCostBreakdown(mode, currentInputs),
    [mode, currentInputs],
  );
  const unitCostUsd = breakdown.unitCostUsd || 0;

  // Two-way sync: Retail
  useEffect(() => {
    if (unitCostUsd <= 0) {
      if (retailDriver === 'margin') setRetailPriceUsd('');
      return;
    }
    if (retailDriver === 'margin') {
      const m = Number(retailMarginPct);
      if (!Number.isFinite(m) || m >= 100) { setRetailPriceUsd(''); return; }
      const p = priceFromMargin(unitCostUsd, m);
      setRetailPriceUsd(p.toFixed(2));
    } else {
      const p = Number(retailPriceUsd);
      if (!Number.isFinite(p) || p <= 0) { setRetailMarginPct(''); return; }
      const m = marginFromPrice(unitCostUsd, p);
      setRetailMarginPct(m.toFixed(2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitCostUsd, retailDriver === 'margin' ? retailMarginPct : null, retailDriver === 'price' ? retailPriceUsd : null, retailDriver]);

  // Two-way sync: Wholesale
  useEffect(() => {
    if (unitCostUsd <= 0) {
      if (wholesaleDriver === 'margin') setWholesalePriceUsd('');
      return;
    }
    if (wholesaleDriver === 'margin') {
      const m = Number(wholesaleMarginPct);
      if (!Number.isFinite(m) || m >= 100) { setWholesalePriceUsd(''); return; }
      const p = priceFromMargin(unitCostUsd, m);
      setWholesalePriceUsd(p.toFixed(2));
    } else {
      const p = Number(wholesalePriceUsd);
      if (!Number.isFinite(p) || p <= 0) { setWholesaleMarginPct(''); return; }
      const m = marginFromPrice(unitCostUsd, p);
      setWholesaleMarginPct(m.toFixed(2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitCostUsd, wholesaleDriver === 'margin' ? wholesaleMarginPct : null, wholesaleDriver === 'price' ? wholesalePriceUsd : null, wholesaleDriver]);

  const selectedProduct = useMemo(
    () => (productId ? products.find((p) => p.id === productId) || null : null),
    [productId, products],
  );

  const foreignCurrencies = useMemo(() => {
    if (!selectedProduct) return [];
    return [...new Set(['retail', 'wholesale']
      .map((src) => priceEntry(selectedProduct, src))
      .filter((e) => e.amount != null && e.currency && e.currency !== 'USD')
      .map((e) => e.currency))];
  }, [selectedProduct]);

  const modeMeta = COST_MODE_MAP[mode] || COST_MODES[0];
  const displayUnit = currentInputs.unit || modeMeta.defaultUnit;
  const retailNum = Number(retailPriceUsd) || 0;
  const wholesaleNum = Number(wholesalePriceUsd) || 0;
  const retailProfit = retailNum - unitCostUsd;
  const wholesaleProfit = wholesaleNum - unitCostUsd;
  const priced = unitCostUsd > 0 && retailNum > 0;
  const batchProjectedProfit = priced ? retailProfit * (breakdown.effectiveQty || 0) : 0;
  const vatMult = includeVat && mode !== 'hospitality' ? 1.1 : 1;

  function handleSelectMode(nextMode) {
    userSwitchedModeRef.current = true;
    setMode(nextMode);
  }

  function handleNewSheet() {
    userSwitchedModeRef.current = false;
    setEditingSheetId(null);
    setEditingCalcNumber('');
    setEditingStatus('draft');
    setSheetName('');
    setNotes('');
    setProductId('');
    setSupplier(null);
    setCostData(null);
    setIncludeVat(false);
    setRetailMarginPct('40');
    setRetailDriver('margin');
    setWholesaleMarginPct('25');
    setWholesaleDriver('margin');
    const targetMode = defaultCostMode && COST_MODE_MAP[defaultCostMode] ? defaultCostMode : 'trading';
    setMode(targetMode);
    setInputsByMode({
      trading: defaultInputsForMode('trading', effectiveKhrRate),
      manufacturing: defaultInputsForMode('manufacturing', effectiveKhrRate),
      agriculture: defaultInputsForMode('agriculture', effectiveKhrRate),
      hospitality: defaultInputsForMode('hospitality', effectiveKhrRate),
      rental: defaultInputsForMode('rental', effectiveKhrRate),
    });
    setActiveTab('calculator');
  }

  async function handleSaveSheet() {
    if (!window.api?.costCalc?.save) {
      addToast('Cost sheet storage is not available.', 'error');
      return null;
    }
    const fallbackName = selectedProduct
      ? `${selectedProduct.sku ? `${selectedProduct.sku} — ` : ''}${selectedProduct.name || modeMeta.label}`
      : `${modeMeta.label} Costing (${new Date().toISOString().slice(0, 10)})`;
    const finalName = sheetName.trim() || fallbackName;
    if (!sheetName.trim()) setSheetName(finalName);

    setSavingSheet(true);
    try {
      const payload = {
        ...(editingSheetId ? { id: editingSheetId } : {}),
        companyId: activeCompanyId,
        name: finalName,
        businessMode: mode,
        productId: selectedProduct?.id || null,
        productSku: selectedProduct?.sku || '',
        productName: selectedProduct?.name || '',
        supplierId: supplier?.id || null,
        supplierName: supplier?.name || '',
        batchQty: Number(currentInputs.batchQty) || 1,
        unit: displayUnit,
        inputs: currentInputs,
        unitCostUsd: Number(unitCostUsd.toFixed(4)),
        totalBatchCostUsd: Number((breakdown.totalBatchCostUsd || 0).toFixed(2)),
        retailMarginPct: Number(retailMarginPct) || 0,
        retailPriceUsd: Number(retailNum.toFixed(2)),
        wholesaleMarginPct: Number(wholesaleMarginPct) || 0,
        wholesalePriceUsd: Number(wholesaleNum.toFixed(2)),
        includeVat: Boolean(includeVat),
        status: editingStatus || 'draft',
        notes: notes.trim(),
      };
      const saved = await window.api.costCalc.save(payload);
      setEditingSheetId(saved.id);
      setEditingCalcNumber(saved.calcNumber || '');
      setEditingStatus(saved.status || 'draft');
      addToast(`Saved costing sheet ${saved.calcNumber || saved.name}`, 'success');
      await loadSavedSheets();
      return saved;
    } catch (err) {
      addToast(`Could not save costing sheet: ${err.message}`, 'error');
      return null;
    } finally {
      setSavingSheet(false);
    }
  }

  async function handleApplyPricesToProduct() {
    const p = selectedProduct;
    if (!p || !canEditProducts || applyingPrice) return;
    const doRetail = applyTarget === 'retail' || applyTarget === 'both';
    const doWholesale = applyTarget === 'wholesale' || applyTarget === 'both';

    if (doRetail && !(retailNum > 0)) {
      addToast('Enter a valid Retail price before applying.', 'error');
      return;
    }
    if (doWholesale && !(wholesaleNum > 0)) {
      addToast('Enter a valid Wholesale price before applying.', 'error');
      return;
    }

    const patch = {};
    const summaryParts = [];
    if (doRetail) {
      const cur = priceEntry(p, 'retail');
      const target = retailInCurrency(retailNum, cur.currency, ratesPerUsd);
      patch.priceRetail = target.amount;
      patch.priceRetailCurrency = target.currency;
      summaryParts.push(`Retail → ${formatPrice(target.amount, target.currency)}`);
    }
    if (doWholesale) {
      const cur = priceEntry(p, 'wholesale');
      const target = retailInCurrency(wholesaleNum, cur.currency, ratesPerUsd);
      patch.priceWholesale = target.amount;
      patch.priceWholesaleCurrency = target.currency;
      summaryParts.push(`Wholesale → ${formatPrice(target.amount, target.currency)}`);
    }

    const ok = await confirm({
      title: `Apply prices to ${p.sku || p.name}?`,
      message: summaryParts.join(' · '),
      detail: 'Product catalog, POS, quotations, and exports will use these new prices immediately.',
      confirmLabel: 'Apply Prices',
    });
    if (!ok) return;

    setApplyingPrice(true);
    try {
      let row;
      try {
        row = await window.api.products.update(p.id, { ...patch, expectedUpdatedAt: p.updatedAt });
      } catch (err) {
        if (!parseConflictError(err)) throw err;
        const result = await resolveSaveConflict(err, {
          refresh: () => window.api.products.get(p.id),
          overwrite: () => window.api.products.update(p.id, patch),
        });
        if (result.choice === 'cancel') return;
        if (result.choice === 'refresh') {
          if (result.row) setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, ...result.row } : x)));
          addToast('Reloaded current product prices — review and apply again.', 'info');
          return;
        }
        row = result.row;
      }

      setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, ...patch, ...(row || {}) } : x)));
      useAppStore.getState().refreshProducts?.();

      if (editingSheetId && window.api?.costCalc?.markApplied) {
        const marked = await window.api.costCalc.markApplied(editingSheetId).catch(() => null);
        if (marked) setEditingStatus(marked.status || 'applied');
        await loadSavedSheets();
      }
      addToast(`Updated ${p.sku || p.name}: ${summaryParts.join(', ')}`, 'success');
    } catch (err) {
      addToast(`Could not apply prices: ${err.message}`, 'error');
    } finally {
      setApplyingPrice(false);
    }
  }

  function handlePrintCurrent() {
    const sections = buildCostSheetPrintSections({
      mode,
      inputs: currentInputs,
      breakdown,
      retailUsd: retailNum,
      wholesaleUsd: wholesaleNum,
      retailMarginPct,
      wholesaleMarginPct,
      includeVat,
      khrRate: effectiveKhrRate,
      product: selectedProduct,
      supplier,
      notes,
    });
    setPrintPayload({
      title: sheetName.trim() || `${modeMeta.label} Costing Sheet`,
      subtitle: [editingCalcNumber, modeMeta.label, selectedProduct?.sku].filter(Boolean).join(' · '),
      sections,
    });
  }

  async function handleCopyQuote() {
    const text = buildCustomerQuote({
      sheetName,
      mode,
      inputs: currentInputs,
      breakdown,
      retailUsd: retailNum,
      wholesaleUsd: wholesaleNum,
      includeVat,
      khrRate: effectiveKhrRate,
      product: selectedProduct,
    });
    try {
      await navigator.clipboard.writeText(text);
      addToast('Copied customer quote to clipboard', 'success');
    } catch {
      addToast('Could not copy quote to clipboard', 'error');
    }
  }

  // Saved Sheets Tab actions
  async function handleLoadSavedSheet(row) {
    try {
      const full = window.api?.costCalc?.get ? await window.api.costCalc.get(row.id) : row;
      if (!full) { addToast('Costing sheet not found.', 'error'); return; }
      const loadedMode = COST_MODE_MAP[full.businessMode] ? full.businessMode : 'trading';
      const mergedInputs = {
        ...defaultInputsForMode(loadedMode, effectiveKhrRate),
        ...(full.inputs || {}),
      };
      userSwitchedModeRef.current = true;
      skipAutoPoFillRef.current = true;
      setEditingSheetId(full.id);
      setEditingCalcNumber(full.calcNumber || '');
      setEditingStatus(full.status || 'draft');
      setSheetName(full.name || '');
      setNotes(full.notes || '');
      setMode(loadedMode);
      setInputsByMode((prev) => ({ ...prev, [loadedMode]: mergedInputs }));
      setProductId(full.productId || '');
      setSupplier(full.supplierId ? { id: full.supplierId, name: full.supplierName || '' } : null);
      setIncludeVat(Boolean(full.includeVat));
      setRetailMarginPct(full.retailMarginPct != null ? String(full.retailMarginPct) : '40');
      setRetailPriceUsd(full.retailPriceUsd != null && full.retailPriceUsd > 0 ? Number(full.retailPriceUsd).toFixed(2) : '');
      setRetailDriver('margin');
      setWholesaleMarginPct(full.wholesaleMarginPct != null ? String(full.wholesaleMarginPct) : '25');
      setWholesalePriceUsd(full.wholesalePriceUsd != null && full.wholesalePriceUsd > 0 ? Number(full.wholesalePriceUsd).toFixed(2) : '');
      setWholesaleDriver('margin');
      setActiveTab('calculator');
      addToast(`Loaded ${full.calcNumber || full.name}`, 'info');
    } catch (err) {
      addToast(`Could not load sheet: ${err.message}`, 'error');
    }
  }

  async function handleDuplicateSavedSheet(row) {
    try {
      const copy = await window.api.costCalc.duplicate(row.id);
      await loadSavedSheets();
      addToast(`Duplicated as ${copy.calcNumber || copy.name}`, 'success');
    } catch (err) {
      addToast(`Could not duplicate sheet: ${err.message}`, 'error');
    }
  }

  async function handlePrintSavedSheet(row) {
    try {
      const full = window.api?.costCalc?.get ? await window.api.costCalc.get(row.id) : row;
      if (!full) return;
      const m = COST_MODE_MAP[full.businessMode] ? full.businessMode : 'trading';
      const inp = { ...defaultInputsForMode(m, effectiveKhrRate), ...(full.inputs || {}) };
      const bd = computeCostBreakdown(m, inp);
      const sections = buildCostSheetPrintSections({
        mode: m,
        inputs: inp,
        breakdown: bd,
        retailUsd: full.retailPriceUsd || 0,
        wholesaleUsd: full.wholesalePriceUsd || 0,
        retailMarginPct: full.retailMarginPct || 0,
        wholesaleMarginPct: full.wholesaleMarginPct || 0,
        includeVat: Boolean(full.includeVat),
        khrRate: effectiveKhrRate,
        product: full.productId ? { sku: full.productSku, name: full.productName } : null,
        supplier: full.supplierName ? { name: full.supplierName } : null,
        notes: full.notes || '',
      });
      setPrintPayload({
        title: full.name || 'Costing Sheet',
        subtitle: [full.calcNumber, COST_MODE_MAP[m]?.label, full.productSku].filter(Boolean).join(' · '),
        sections,
      });
    } catch (err) {
      addToast(`Could not prepare print preview: ${err.message}`, 'error');
    }
  }

  async function handleDeleteSavedSheet(row) {
    const ok = await confirm({
      title: `Delete costing sheet ${row.calcNumber || row.name}?`,
      message: 'This permanently removes the saved costing sheet.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await window.api.costCalc.delete(row.id);
      if (editingSheetId === row.id) {
        setEditingSheetId(null);
        setEditingCalcNumber('');
        setEditingStatus('draft');
      }
      await loadSavedSheets();
      addToast('Costing sheet deleted', 'info');
    } catch (err) {
      addToast(`Could not delete sheet: ${err.message}`, 'error');
    }
  }

  if (!activeCompanyId) {
    return (
      <div className="page page--costcalc">
        <PageHeader title="Cost & Pricing Studio" />
        <NoCompanyState purpose="calculate costs and price its products" />
      </div>
    );
  }

  // Rental suggested tiers
  const rentalWeekly = mode === 'rental' && retailNum > 0
    ? retailNum * 7 * (1 - (breakdown.extras?.weeklyDiscountPct || 0) / 100)
    : 0;
  const rentalMonthly = mode === 'rental' && retailNum > 0
    ? retailNum * 30 * (1 - (breakdown.extras?.monthlyDiscountPct || 0) / 100)
    : 0;

  // Hospitality guest total rate
  const guestTotalRate = mode === 'hospitality' && retailNum > 0
    ? retailNum * (breakdown.extras?.guestTotalMultiplier || 1)
    : 0;

  return (
    <div className="page page--costcalc">
      <PageHeader
        title="Cost & Pricing Studio"
        subtitle="Multi-industry landed cost, BOM manufacturing, farm harvest, hospitality, and rental pricing."
        actions={(
          <div style={{ display: 'flex', gap: 8 }}>
            {editingSheetId ? (
              <Button variant="ghost" onClick={handleNewSheet}>+ New Sheet</Button>
            ) : null}
            <Button variant="primary" onClick={handleSaveSheet} disabled={savingSheet}>
              {savingSheet ? 'Saving…' : editingSheetId ? `Update ${editingCalcNumber || 'Sheet'}` : 'Save Costing Sheet'}
            </Button>
          </div>
        )}
      />

      {/* Top Tabs */}
      <div className="cc-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'calculator'}
          className={`cc-tab${activeTab === 'calculator' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('calculator')}
        >
          Calculator
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'saved'}
          className={`cc-tab${activeTab === 'saved' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('saved')}
        >
          Saved Costing Sheets
          <span className="cc-tab__count">{totalSavedCount}</span>
        </button>
      </div>

      {activeTab === 'saved' ? (
        <SavedSheetsTab
          sheets={savedSheets}
          loading={savedLoading}
          search={savedSearch}
          modeFilter={savedModeFilter}
          statusFilter={savedStatusFilter}
          onSearchChange={setSavedSearch}
          onModeFilterChange={setSavedModeFilter}
          onStatusFilterChange={setSavedStatusFilter}
          onLoad={handleLoadSavedSheet}
          onDuplicate={handleDuplicateSavedSheet}
          onPrint={handlePrintSavedSheet}
          onDelete={handleDeleteSavedSheet}
          onNewSheet={handleNewSheet}
        />
      ) : (
        <>
          {/* Mode Selector Bar */}
          <div className="cc-mode-bar" role="radiogroup" aria-label="Costing industry mode">
            {COST_MODES.map((m) => {
              const active = m.id === mode;
              const isDefault = m.id === defaultCostMode;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`cc-mode-pill${active ? ' is-active' : ''}`}
                  onClick={() => handleSelectMode(m.id)}
                >
                  <span className="cc-mode-pill__title">
                    <span>{m.label}</span>
                    {isDefault ? <Badge tone="slate">Default</Badge> : null}
                  </span>
                  <span className="cc-mode-pill__sub">{m.subtitle}</span>
                </button>
              );
            })}
          </div>

          {/* 2-Column ERP Layout */}
          <div className="cc-grid">
            {/* LEFT COLUMN */}
            <div className="cc-left">
              {/* 1. Product & Supplier Link */}
              <div className="setup-card">
                <div className="setup-card__head">
                  <div>
                    <h3 className="setup-card__title">1. Product &amp; Supplier Link <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></h3>
                    <p className="setup-card__sub">Link a catalog item to pull PO landed cost history and apply calculated prices back.</p>
                  </div>
                  {productId ? (
                    <Button size="sm" variant="ghost" onClick={() => setProductId('')}>Clear Product</Button>
                  ) : null}
                </div>

                <div className="cc-row-2">
                  <div className="field">
                    <span className="field__label">Product</span>
                    <ProductPicker
                      products={products}
                      value={productId}
                      onChange={(id) => {
                        skipAutoPoFillRef.current = false;
                        setProductId(id || '');
                      }}
                      placeholder={products.length ? 'Search SKU, product name, or barcode…' : 'No products yet'}
                    />
                  </div>
                  <div className="field">
                    <span className="field__label">Supplier / Vendor</span>
                    <SupplierPicker
                      companyId={activeCompanyId}
                      value={supplier?.id || ''}
                      onSelect={(s) => setSupplier(s ? { id: s.id, name: s.name } : null)}
                    />
                  </div>
                </div>

                {productId && costData ? (
                  <div className="costcalc__history" style={{ marginTop: 12 }}>
                    <CostStat label="Latest PO Landed" value={fmtUsd(costData.latestLandedCostUsd, 4)} />
                    <CostStat label="3-mo Avg Landed" value={fmtUsd(costData.avgLandedCostUsd3mo, 4)} />
                    <CostStat label="12-mo Avg Landed" value={fmtUsd(costData.avgLandedCostUsd12mo, 4)} />
                  </div>
                ) : null}

                {productId && costData?.latestLandedCostUsd != null && mode === 'trading' ? (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCurrentInputs({
                        ...currentInputs,
                        currency: 'USD',
                        fxRate: '1',
                        supplierUnitCost: Number(costData.latestLandedCostUsd).toFixed(4),
                      })}
                    >
                      Use Latest PO Cost ({fmtUsd(costData.latestLandedCostUsd, 4)})
                    </Button>
                  </div>
                ) : null}

                {selectedProduct ? (
                  <div className="costcalc__prices" style={{ marginTop: 12 }}>
                    {['retail', 'wholesale'].map((src) => {
                      const entry = priceEntry(selectedProduct, src);
                      const label = src === 'retail' ? 'Retail' : 'Wholesale';
                      const m = marginAgainst(entry, unitCostUsd, ratesPerUsd);
                      return [
                        <CostStat
                          key={`${src}-price`}
                          label={`Current ${label}`}
                          value={entry.amount == null ? '—' : formatPriceEntry(entry)}
                        />,
                        <CostStat
                          key={`${src}-margin`}
                          label={`Margin at ${label}`}
                          value={m.text}
                          tone={m.tone}
                        />,
                      ];
                    })}
                  </div>
                ) : null}

                {foreignCurrencies.map((c) => (c === 'KHR' ? (
                  <div className="field costcalc__rate" key={c}>
                    <span className="field__label">Exchange rate for KHR prices</span>
                    <div className="setting-control-row">
                      <span>1 USD = {formatRate(houseKhrPerUsd)} KHR</span>
                      <Button
                        size="sm"
                        onClick={() => { selectSettingsTab('general'); void setActiveModule('settings'); }}
                      >Change in Settings…</Button>
                    </div>
                  </div>
                ) : (
                  <label className="field costcalc__rate" key={c}>
                    <span className="field__label">Exchange rate for {c} prices (1 USD = ? {c})</span>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={ratesPerUsd[c] ?? ''}
                      onChange={(e) => setRate(c, e.target.value)}
                    />
                    <span className="field__hint">Needed to compare {c} catalog prices against USD cost. Saved locally on this computer.</span>
                  </label>
                )))}

                {productId && costState === 'loading' ? (
                  <p className="section-hint costcalc__note" role="status">Loading received-PO cost history…</p>
                ) : null}
                {productId && costState === 'error' ? (
                  <div className="costcalc__note" role="alert">
                    <p>{costError}</p>
                    <Button size="sm" onClick={() => setCostRefresh((v) => v + 1)}>Retry</Button>
                  </div>
                ) : null}
                {productId && costState === 'empty' ? (
                  <p className="section-hint costcalc__note">
                    No received-PO cost history for this product yet — enter costs below.
                  </p>
                ) : null}
              </div>

              {/* 2. Mode-Specific Cost Inputs */}
              <ModeInputs
                mode={mode}
                inputs={currentInputs}
                onChange={setCurrentInputs}
                breakdown={breakdown}
                products={products}
                houseKhrPerUsd={effectiveKhrRate}
              />

              {/* 3. Dual-Tier Pricing + What-If Chips + VAT + Notes */}
              <div className="setup-card">
                <div className="setup-card__head">
                  <div>
                    <h3 className="setup-card__title">3. Dual-Tier Pricing (Retail &amp; Wholesale)</h3>
                    <p className="setup-card__sub">Two-way sync: edit Margin % or Selling Price ($) for either tier independently.</p>
                  </div>
                  {mode !== 'hospitality' ? (
                    <label className="cc-check">
                      <input
                        type="checkbox"
                        checked={includeVat}
                        onChange={(e) => setIncludeVat(e.target.checked)}
                      />
                      <span>Include Cambodia 10% VAT</span>
                    </label>
                  ) : null}
                </div>

                {/* Retail Row */}
                <div className="cc-row-2">
                  <label className="field">
                    <span className="field__label">
                      {mode === 'hospitality' ? 'Room Rate Target Margin %' : mode === 'rental' ? 'Daily Rental Target Margin %' : 'Retail Margin %'}
                    </span>
                    <Input
                      type="number"
                      min="0"
                      max="99.9"
                      step="0.1"
                      value={retailMarginPct}
                      onChange={(e) => { setRetailMarginPct(e.target.value); setRetailDriver('margin'); }}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">
                      {mode === 'hospitality' ? 'Room Rate Ex-Tax (USD)' : mode === 'rental' ? 'Daily Rental Rate (USD)' : `Retail Price per ${displayUnit} (USD)`}
                    </span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={retailPriceUsd}
                      onChange={(e) => { setRetailPriceUsd(e.target.value); setRetailDriver('price'); }}
                    />
                    {retailNum > 0 ? (
                      <span className="field__hint">
                        ≈ {fmtKhr(retailNum * vatMult, effectiveKhrRate)}
                        {includeVat && mode !== 'hospitality' ? ` (inc. VAT: ${fmtUsd(retailNum * 1.1)})` : ''}
                      </span>
                    ) : null}
                  </label>
                </div>

                {/* Wholesale / Tier 2 Row */}
                <div className="cc-row-2" style={{ marginTop: 12 }}>
                  <label className="field">
                    <span className="field__label">
                      {mode === 'hospitality' ? 'Corporate / Agent Margin %' : mode === 'rental' ? 'Partner / Fleet Margin %' : 'Wholesale / Tier 2 Margin %'}
                    </span>
                    <Input
                      type="number"
                      min="0"
                      max="99.9"
                      step="0.1"
                      value={wholesaleMarginPct}
                      onChange={(e) => { setWholesaleMarginPct(e.target.value); setWholesaleDriver('margin'); }}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">
                      {mode === 'hospitality' ? 'Corporate / Agent Rate (USD)' : mode === 'rental' ? 'Partner Daily Rate (USD)' : `Wholesale Price per ${displayUnit} (USD)`}
                    </span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={wholesalePriceUsd}
                      onChange={(e) => { setWholesalePriceUsd(e.target.value); setWholesaleDriver('price'); }}
                    />
                    {wholesaleNum > 0 ? (
                      <span className="field__hint">
                        ≈ {fmtKhr(wholesaleNum * vatMult, effectiveKhrRate)}
                        {includeVat && mode !== 'hospitality' ? ` (inc. VAT: ${fmtUsd(wholesaleNum * 1.1)})` : ''}
                      </span>
                    ) : null}
                  </label>
                </div>

                <hr className="cc-divider" />

                {/* Quick What-If Margin Chips */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field__label">Quick What-If Margin Targets</span>
                    <div className="cc-seg">
                      <button
                        type="button"
                        className={whatIfTier === 'retail' ? 'is-active' : ''}
                        onClick={() => setWhatIfTier('retail')}
                      >Apply to Retail</button>
                      <button
                        type="button"
                        className={whatIfTier === 'wholesale' ? 'is-active' : ''}
                        onClick={() => setWhatIfTier('wholesale')}
                      >Apply to Wholesale</button>
                    </div>
                  </div>
                  <div className="cc-whatif-chips">
                    {WHAT_IF_MARGINS.map((m) => {
                      const p = unitCostUsd > 0 ? priceFromMargin(unitCostUsd, m) : 0;
                      const activeMargin = whatIfTier === 'retail' ? Number(retailMarginPct) : Number(wholesaleMarginPct);
                      const isActive = Math.abs(activeMargin - m) < 0.05;
                      return (
                        <button
                          key={m}
                          type="button"
                          className={`cc-chip${isActive ? ' is-active' : ''}`}
                          onClick={() => {
                            if (whatIfTier === 'retail') {
                              setRetailMarginPct(String(m));
                              setRetailDriver('margin');
                            } else {
                              setWholesaleMarginPct(String(m));
                              setWholesaleDriver('margin');
                            }
                          }}
                        >
                          <span>{m}%</span>
                          <strong>{p > 0 ? fmtUsd(p) : '—'}</strong>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <hr className="cc-divider" />

                <label className="field">
                  <span className="field__label">Notes / Assumptions</span>
                  <Textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Supplier quote ref, container size, seasonal yield note, or pricing approval comment…"
                  />
                </label>
              </div>
            </div>

            {/* RIGHT STICKY SUMMARY PANEL */}
            <aside className="cc-sticky">
              <div className="setup-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="field__label" style={{ margin: 0 }}>Costing Sheet</span>
                  <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    {editingCalcNumber ? (
                      <Badge tone="slate">{editingCalcNumber}</Badge>
                    ) : null}
                    <Badge tone={modeMeta.tone}>{modeMeta.shortLabel}</Badge>
                  </div>
                </div>

                <label className="field">
                  <Input
                    value={sheetName}
                    onChange={(e) => setSheetName(e.target.value)}
                    placeholder="Sheet name / reference…"
                    aria-label="Costing sheet name"
                  />
                </label>

                {/* Hero True Unit Cost */}
                <div className="cc-hero-kpi">
                  <div className="cc-hero-kpi__label">
                    {mode === 'rental' ? 'Break-Even Daily Cost' : `True Unit Cost (per ${displayUnit})`}
                  </div>
                  <div className="cc-hero-kpi__value">
                    {unitCostUsd > 0 ? fmtUsd(unitCostUsd, unitCostUsd < 1 ? 4 : 2) : '$0.00'}
                  </div>
                  <div className="cc-hero-kpi__sub">
                    <span>{unitCostUsd > 0 ? fmtKhr(unitCostUsd, effectiveKhrRate) : '—'}</span>
                    <span>Batch: {fmtUsd(breakdown.totalBatchCostUsd || 0)}</span>
                  </div>
                  {mode === 'trading' && breakdown.extras?.costPerArea != null ? (
                    <div className="cc-hero-kpi__sub" style={{ borderTop: '1px solid var(--c-border)', paddingTop: 6, marginTop: 6 }}>
                      <span>Per {breakdown.extras.areaUnit}</span>
                      <strong>{fmtUsd(breakdown.extras.costPerArea, 4)} / {breakdown.extras.areaUnit}</strong>
                    </div>
                  ) : null}
                </div>

                {/* Visual Cost Breakdown Bar */}
                {breakdown.segments.length > 0 ? (
                  <div className="cc-bar-wrap">
                    <div className="cc-bar" aria-label="Cost breakdown bar">
                      {breakdown.segments.map((seg) => (
                        <div
                          key={seg.key}
                          className="cc-bar__seg"
                          style={{ width: `${Math.max(2, seg.pct)}%`, backgroundColor: seg.color }}
                          title={`${seg.label}: ${fmtUsd(seg.amountUsd)} (${seg.pct.toFixed(1)}%)`}
                        />
                      ))}
                    </div>
                    <div className="cc-bar-legend">
                      {breakdown.segments.map((seg) => (
                        <div key={seg.key} className="cc-bar-legend__row">
                          <span className="cc-bar-legend__left">
                            <span className="cc-bar-dot" style={{ backgroundColor: seg.color }} />
                            <span>{seg.label}</span>
                          </span>
                          <span>{fmtUsd(seg.amountUsd)} ({seg.pct.toFixed(0)}%)</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Dual-Tier Price Cards */}
                <div className="cc-tier-grid">
                  <div className="cc-tier-box">
                    <div className="cc-tier-box__label">
                      {mode === 'hospitality' ? 'Room (Ex-Tax)' : mode === 'rental' ? 'Daily Rate' : 'Retail'}
                    </div>
                    <div className="cc-tier-box__price">
                      {retailNum > 0 ? fmtUsd(retailNum * vatMult) : '—'}
                    </div>
                    <div className="cc-tier-box__sub">
                      {retailNum > 0 ? fmtKhr(retailNum * vatMult, effectiveKhrRate) : '—'}
                    </div>
                    {mode === 'trading' && breakdown.extras?.areaPerUnit > 0 && retailNum > 0 ? (
                      <div className="cc-tier-box__sub">
                        {fmtUsd((retailNum * vatMult) / breakdown.extras.areaPerUnit)} / {breakdown.extras.areaUnit}
                      </div>
                    ) : null}
                  </div>

                  <div className="cc-tier-box">
                    <div className="cc-tier-box__label">
                      {mode === 'hospitality' ? 'Guest Inc-Tax' : mode === 'rental' ? 'Weekly / Monthly' : 'Wholesale'}
                    </div>
                    <div className="cc-tier-box__price">
                      {mode === 'hospitality'
                        ? (guestTotalRate > 0 ? fmtUsd(guestTotalRate) : '—')
                        : mode === 'rental'
                          ? (rentalWeekly > 0 ? fmtUsd(rentalWeekly) : '—')
                          : (wholesaleNum > 0 ? fmtUsd(wholesaleNum * vatMult) : '—')}
                    </div>
                    <div className="cc-tier-box__sub">
                      {mode === 'hospitality'
                        ? (guestTotalRate > 0 ? fmtKhr(guestTotalRate, effectiveKhrRate) : '—')
                        : mode === 'rental'
                          ? (rentalMonthly > 0 ? `Mo: ${fmtUsd(rentalMonthly)}` : '—')
                          : (wholesaleNum > 0 ? fmtKhr(wholesaleNum * vatMult, effectiveKhrRate) : '—')}
                    </div>
                  </div>
                </div>

                {/* Profit & Margin Metrics */}
                <div className="cc-kv-list">
                  <div className="cc-kv">
                    <span className="cc-kv__k">Unit Profit (Retail)</span>
                    <span className={`cc-kv__v${priced ? (retailProfit >= 0 ? ' cc-kv__v--emerald' : ' cc-kv__v--rose') : ''}`}>
                      {priced ? fmtUsd(retailProfit) : '—'}
                    </span>
                  </div>
                  <div className="cc-kv">
                    <span className="cc-kv__k">Unit Profit (Wholesale)</span>
                    <span className={`cc-kv__v${unitCostUsd > 0 && wholesaleNum > 0 ? (wholesaleProfit >= 0 ? ' cc-kv__v--emerald' : ' cc-kv__v--rose') : ''}`}>
                      {unitCostUsd > 0 && wholesaleNum > 0 ? fmtUsd(wholesaleProfit) : '—'}
                    </span>
                  </div>
                  <div className="cc-kv">
                    <span className="cc-kv__k">Markup over Cost</span>
                    <span className="cc-kv__v">
                      {priced ? `${markupFromPrice(unitCostUsd, retailNum).toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div className="cc-kv">
                    <span className="cc-kv__k">Total Batch Projected Profit</span>
                    <span className={`cc-kv__v${priced ? (batchProjectedProfit >= 0 ? ' cc-kv__v--emerald' : ' cc-kv__v--rose') : ''}`}>
                      {priced ? fmtUsd(batchProjectedProfit) : '—'}
                    </span>
                  </div>
                  <div className="cc-kv">
                    <span className="cc-kv__k">House FX Rate</span>
                    <span className="cc-kv__v">1 USD = {effectiveKhrRate.toLocaleString()} ៛</span>
                  </div>
                </div>

                {/* Primary Actions */}
                <div className="cc-actions-stack">
                  <Button variant="primary" block onClick={handleSaveSheet} disabled={savingSheet}>
                    {savingSheet ? 'Saving…' : editingSheetId ? 'Save Changes' : 'Save Costing Sheet'}
                  </Button>

                  {selectedProduct && canEditProducts ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Select
                        value={applyTarget}
                        onChange={(e) => setApplyTarget(e.target.value)}
                        style={{ width: 112 }}
                        aria-label="Price tier to apply"
                      >
                        <option value="both">Both Tiers</option>
                        <option value="retail">Retail Only</option>
                        <option value="wholesale">Wholesale</option>
                      </Select>
                      <Button
                        block
                        onClick={handleApplyPricesToProduct}
                        disabled={applyingPrice || !(retailNum > 0 || wholesaleNum > 0)}
                      >
                        {applyingPrice ? 'Applying…' : 'Apply to Product'}
                      </Button>
                    </div>
                  ) : null}

                  <div className="cc-actions-row">
                    <Button onClick={handlePrintCurrent}>Print Sheet</Button>
                    <Button variant="ghost" onClick={handleCopyQuote}>Copy Quote</Button>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {/* Printable Cost Sheet Preview */}
      <PrintPreviewModal
        open={Boolean(printPayload)}
        onClose={() => setPrintPayload(null)}
        defaultPaperSize="A4"
        reportTitle={printPayload?.title || 'Costing Sheet'}
        reportSubtitle={printPayload?.subtitle || ''}
        reportSections={printPayload?.sections || []}
      />
    </div>
  );
}

function CostStat({ label, value, tone }) {
  return (
    <div className="po-stat">
      <div className="po-stat__label">{label}</div>
      <div className={`po-stat__value${tone ? ` po-stat__value--${tone}` : ''}`}>{value}</div>
    </div>
  );
}
