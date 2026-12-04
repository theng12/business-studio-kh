import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Field, Input, Select, Textarea } from '../../components/ui.jsx';
import { ProductPicker } from '../../components/EntityPickers.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { confirmWithBackup } from '../../components/BackupReminder.jsx';
import { Attribution } from '../../components/Attribution.jsx';
import { HistoryModal } from '../../components/HistoryModal.jsx';
import { SaveStatus } from '../../components/SaveStatus.jsx';
import { useSaveShortcut } from '../../components/useSaveShortcut.js';
import { appImageSrc } from '../../lib/imageUrl.js';
import { CURRENCIES } from '../../lib/currencies.js';
import { SearchableSelect } from '../../components/SearchableSelect.jsx';
import { parseConflictError, showConflict } from '../../components/ConflictModal.jsx';
import { createLatestSaveQueue } from '../../lib/latestSaveQueue.js';
import { registerCompanySwitchFlusher } from '../../lib/companySwitch.js';
import { ReframeModal } from './ReframeModal.jsx';
import { ProductLabelsTab } from './ProductLabelsTab.jsx';
import { ConnImg } from '../../components/ConnImg.jsx';
import { entryIdsFrom, undoImageDeletes, undoProductDeletes } from './undoDelete.js';
import { importableImageFiles, extOfImageFile, pasteTargetIsTextField } from './imageDrop.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { numberField } from '../../lib/numberField.js';
import { flattenCategoryTree, getDescendantIds } from '../../lib/categoryTree.js';
import { addCustomUnit, useUnits } from '../../lib/units.js';
import {
  BARCODE_FORMATS, GS1_PREFIXES, generateUnusedBarcode, isValidEan13, isValidUpca,
} from './barcodeGen.mjs';

// v0.27.0: raised 20 → 50 (matches imageManager.MAX_IMAGES_PER_PRODUCT
// server-side). This is the client-side guard for the ProductForm image
// grid; the authoritative cap is still enforced in IPC.
const MAX_IMAGES = 50;

// v0.31.0: human-readable file size for the image grid.
function fmtBytes(n) {
  if (!n || n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
}
const STATUS_OPTIONS = [
  { value: 'active',   label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'draft',    label: 'Draft' },
];

const PRODUCT_TYPE_OPTIONS = [
  { value: 'goods',   label: 'Physical Good', hint: 'Standard stocked item — inventory tracks automatically when enabled in Settings.' },
  { value: 'service', label: 'Service',       hint: 'Non-physical labor, delivery, or installation — never tracks physical stock.' },
  { value: 'bundle',  label: 'Bundle / Kit',  hint: 'Kit built from component products — stock is calculated live from components.' },
];

function serializeBundleItems(rows) {
  const seenSlots = new Set();
  return (rows || []).map((r, idx) => {
    const slotName = String(r.slotName ?? '').trim();
    const qtyPerBundle = Math.max(0.0001, Number(r.qtyPerBundle) || 1);
    let isDefault = false;
    if (slotName) {
      if (!seenSlots.has(slotName)) {
        seenSlots.add(slotName);
        isDefault = true;
      }
    }
    return {
      componentProductId: r.componentProductId,
      qtyPerBundle,
      slotName,
      isDefault: r.isDefault != null ? !!r.isDefault : isDefault,
      sortOrder: idx,
    };
  });
}

function bundleSignature(rows) {
  return JSON.stringify(
    (rows || []).map((r) => ({
      componentProductId: r.componentProductId,
      qtyPerBundle: Number(r.qtyPerBundle) || 1,
      slotName: String(r.slotName ?? '').trim(),
    })),
  );
}

function computeBundleSummary(rows, productsById) {
  if (!rows || rows.length === 0) {
    return { buildableSets: 0, wholesaleTotal: 0, retailTotal: 0, fixedCount: 0, slotCount: 0 };
  }
  const fixedLimits = [];
  const slotGroups = new Map();
  let wholesaleTotal = 0;
  let retailTotal = 0;

  for (const r of rows) {
    const live = productsById.get(r.componentProductId);
    const stock = Math.max(0, Number(live?.stockQty ?? r.componentStockQty) || 0);
    const qty = Math.max(0.0001, Number(r.qtyPerBundle) || 1);
    const sets = Math.floor(stock / qty);
    const wholesale = Number(live?.priceWholesale ?? r.componentPriceWholesale ?? 0) || 0;
    const retail = Number(live?.priceRetail ?? r.componentPriceRetail ?? 0) || 0;
    const unitCost = wholesale > 0 ? wholesale : retail;
    const slot = String(r.slotName ?? '').trim();

    if (!slot) {
      fixedLimits.push(sets);
      wholesaleTotal += unitCost * qty;
      retailTotal += retail * qty;
    } else {
      if (!slotGroups.has(slot)) slotGroups.set(slot, []);
      slotGroups.get(slot).push({ sets, unitCost, retail, qty, isDefault: !!r.isDefault });
    }
  }

  const slotLimits = [];
  for (const opts of slotGroups.values()) {
    slotLimits.push(Math.max(...opts.map((o) => o.sets)));
    const picked = opts.find((o) => o.isDefault) || opts[0];
    if (picked) {
      wholesaleTotal += picked.unitCost * picked.qty;
      retailTotal += picked.retail * picked.qty;
    }
  }

  const allLimits = [...fixedLimits, ...slotLimits];
  const buildableSets = allLimits.length > 0 ? Math.min(...allLimits) : 0;
  return {
    buildableSets,
    wholesaleTotal,
    retailTotal,
    fixedCount: fixedLimits.length,
    slotCount: slotGroups.size,
  };
}

/** True when a new-product form holds anything the user typed. */
function newProductDraftHasContent(form) {
  if (!form || typeof form !== 'object') return false;
  const blank = emptyForm();
  return Object.keys(form).some((k) => JSON.stringify(form[k] ?? null) !== JSON.stringify(blank[k] ?? null));
}

function emptyForm() {
  return {
    sku: '',
    name: '',
    brandId: '',
    barcode: '',
    secondaryCode: '',
    categoryId: '',
    subcategory: '',
    colorFinish: '',
    variant: '',
    unit: '',
    productType: 'goods',
    status: 'active',
    tags: '',
    description: '',
    priceRetail: '',
    priceWholesale: '',
    // v0.1.55: each price field carries its own currency, and the company can
    // define extra named price groups stored per product in `prices` as
    // { [groupKey]: { amount, currency } }.
    priceRetailCurrency: 'USD',
    priceWholesaleCurrency: 'USD',
    prices: {},
    customFields: {},
    expiryDate: '',
    taxRate: '',
    reorderPoint: '',
    reorderQuantity: '',
    stockQty: '',
    variantAttributes: '',
    countryOfOrigin: '',
    defaultLabelTemplateId: null,
    // v0.49.48: logistics & sourcing — feed PO line prefills + landed cost.
    supplierId: '',
    supplierSku: '',
    hsCode: '',
    cartonQty: '',
    cartonWCm: '',
    cartonHCm: '',
    cartonDCm: '',
    weightPerUnitKg: '',
  };
}

function productToForm(p) {
  return {
    sku: p.sku ?? '',
    name: p.name ?? '',
    brandId: p.brandId ?? '',
    barcode: p.barcode ?? '',
    secondaryCode: p.secondaryCode ?? '',
    categoryId: p.categoryId ?? '',
    subcategory: p.subcategory ?? '',
    colorFinish: p.colorFinish ?? '',
    variant: p.variant ?? '',
    unit: p.unit ?? '',
    productType: p.productType || 'goods',
    status: p.status ?? 'active',
    tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
    description: p.description ?? '',
    priceRetail: p.priceRetail == null ? '' : String(p.priceRetail),
    priceWholesale: p.priceWholesale == null ? '' : String(p.priceWholesale),
    priceRetailCurrency: p.priceRetailCurrency ?? 'USD',
    priceWholesaleCurrency: p.priceWholesaleCurrency ?? 'USD',
    // Accepts both the current `{ amount, currency }` shape and a legacy bare
    // number for a group value.
    prices: Object.fromEntries(
      Object.entries(p.prices ?? {}).map(([key, v]) => [
        key,
        (v && typeof v === 'object')
          ? { amount: v.amount == null ? '' : String(v.amount), currency: v.currency ?? 'USD' }
          : { amount: v == null ? '' : String(v), currency: 'USD' },
      ]),
    ),
    customFields: { ...(p.customFields ?? {}) },
    expiryDate: p.expiryDate ?? '',
    taxRate: p.taxRate ?? '',
    reorderPoint: p.reorderPoint ?? '',
    reorderQuantity: p.reorderQuantity ?? '',
    stockQty: p.stockQty == null ? '' : String(p.stockQty),
    variantAttributes: p.variantAttributes ?? '',
    countryOfOrigin: p.countryOfOrigin ?? '',
    defaultLabelTemplateId: p.defaultLabelTemplateId ?? null,
    // v0.49.48: logistics & sourcing.
    supplierId: p.supplierId ?? '',
    supplierSku: p.supplierSku ?? '',
    hsCode: p.hsCode ?? '',
    cartonQty: p.cartonQty == null ? '' : String(p.cartonQty),
    cartonWCm: p.cartonWCm == null ? '' : String(p.cartonWCm),
    cartonHCm: p.cartonHCm == null ? '' : String(p.cartonHCm),
    cartonDCm: p.cartonDCm == null ? '' : String(p.cartonDCm),
    weightPerUnitKg: p.weightPerUnitKg == null ? '' : String(p.weightPerUnitKg),
  };
}

function toNumberOrNull(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * v0.1.55: form `prices` → the stored shape.
 * `{ [groupKey]: { amount, currency } }`, dropping groups left blank. Accepts a
 * bare number too so an older form value can't crash the save.
 */
function buildPrices(map) {
  const out = {};
  for (const [key, v] of Object.entries(map ?? {})) {
    const obj = (v && typeof v === 'object') ? v : { amount: v, currency: 'USD' };
    const amount = toNumberOrNull(obj.amount);
    if (amount == null) continue;
    out[key] = { amount, currency: obj.currency || 'USD' };
  }
  return out;
}

/* Memoized: every prop the Library passes is stable (state, or a useCallback /
 * useMemo there), so typing in the Library's search box or ticking a row no
 * longer re-renders this ~1,500-line form. Store subscriptions still update it. */
export const ProductForm = memo(function ProductForm({ product, visible = true, isCreating = false, createKey = 0, initialTab = null, onClose, onStartCreate, onProcess, onPreview, onDuplicated, onRegisterFlush }) {
  // The panel is persistently mounted (per the user's request to keep the
  // detail view always visible). There are three modes:
  //   - `product` truthy            → edit-existing form
  //   - `isCreating` truthy         → blank new-product form
  //   - neither                     → friendly empty placeholder
  // `onClose` clears the active selection back to the empty state (it does
  // not unmount this component anymore).
  const isEmpty = !product && !isCreating;
  const brands = useAppStore((s) => s.brands);
  const categories = useAppStore((s) => s.categories);
  const flatCategories = useMemo(() => flattenCategoryTree(categories), [categories]);
  const createProduct = useAppStore((s) => s.createProduct);
  const updateProduct = useAppStore((s) => s.updateProduct);
  const removeProduct = useAppStore((s) => s.removeProduct);
  // v0.17.2: used to repopulate the form after a conflict-refresh.
  const refreshProducts = useAppStore((s) => s.refreshProducts);
  const refreshAllProducts = useAppStore((s) => s.refreshAllProducts);
  const createBrand = useAppStore((s) => s.createBrand);
  const createCategory = useAppStore((s) => s.createCategory);
  // 0.1.129: owner-managed pick-lists (Color / Finish, Unit, Country) and the
  // company's products (the barcode builder avoids values already in use).
  const createProductOption = useAppStore((s) => s.createProductOption);
  const refreshProductOptions = useAppStore((s) => s.refreshProductOptions);
  const productOptions = useAppStore((s) => s.productOptions);
  const allProducts = useAppStore((s) => s.allProducts);
  const addToast = useAppStore((s) => s.addToast);
  const openProductInWorkspace = useAppStore((s) => s.openProductInWorkspace);
  // v0.49.48: active company drives the supplier dropdown in the
  // Logistics & sourcing section.
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const { units: sharedUnits } = useUnits(activeCompanyId);
  const companies = useAppStore((s) => s.companies) ?? [];
  // v0.1.55: this company's named price groups (Settings → General → Price
  // groups). Each becomes an extra amount + currency row below.
  const priceGroups = (companies.find((c) => c.id === activeCompanyId)?.priceGroups) ?? [];
  const [suppliers, setSuppliers] = useState([]);
  // v0.49.39: drag-out is hidden in client mode (the multi-file
  // drag-out IPC is a no-op there pending Phase 2 — see
  // main/client/index.js for the rationale). "Copy to folder…" still
  // works in every mode because the bytes get pulled through the
  // app-image:// protocol passthrough.
  const appMode = useAppStore((s) => s.appMode);

  const [form, setForm] = useState(emptyForm());
  const [bundleItems, setBundleItems] = useState([]);
  const [bulkBundleCatId, setBulkBundleCatId] = useState('');
  const [bulkBundleSlot, setBulkBundleSlot] = useState('');
  const [choiceModeIds, setChoiceModeIds] = useState(() => new Set());
  const bundleBaselineRef = useRef('[]');
  const latestBundleItems = useRef(bundleItems);
  latestBundleItems.current = bundleItems;
  const [images, setImages] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState('saved');
  const [savedAt, setSavedAt] = useState(null);
  /* 0.1.129 (owner): the product page saves deliberately, not on autosave.
   * This holds the last saved/loaded form snapshot; a current form that differs
   * is shown as "Unsaved changes" and asks before it is discarded on leave. */
  const baselineRef = useRef(null);
  const autoSaveTimer = useRef(null);
  /** The un-written autosave payload, retained until acknowledged, including a failed navigation flush. */
  const autoSavePayload = useRef(null);
  const skipNextAutoSave = useRef(true);
  // Row identity survives the server's filename-slot renumbering.
  const [selectedImageIds, setSelectedImageIds] = useState(() => new Set());
  // Copying-in-progress flag so we can disable the buttons + show
  // "Copying…" during the IPC roundtrip. Folder picker latency + fetch
  // time means a 20-image copy isn't instant on a slow client link.
  const [copyingImages, setCopyingImages] = useState(false);
  // v0.49.39: side-panel "Copy ▾" dropdown visibility. Closes on
  // outside-click via a window-level handler installed when open.
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  // v0.1.85: the footer's "⋯" menu — home of Delete product. See handleDelete.
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  // 0.1.129: full-page editor — tab strip, custom-field entry and the barcode
  // builder (format + GS1 country prefix + the last preview image).
  const [tab, setTab] = useState(initialTab || 'details');
  const [labelHistoryCount, setLabelHistoryCount] = useState(0);
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab, product?.id]);
  const [newCustomKey, setNewCustomKey] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState('ean13');
  const [barcodePrefix, setBarcodePrefix] = useState('884');
  const [barcodeCustomPrefix, setBarcodeCustomPrefix] = useState('');
  const [barcodePreview, setBarcodePreview] = useState('');
  // v0.49.40: drag-prep state. In client mode the drag pill needs to
  // download bytes from the server first; the dragstart handler
  // awaits the download before calling startDrag. Shows a "Preparing
  // {n}…" label so the user knows to keep holding their mouse — on
  // Tailscale at 5 product images this typically completes inside
  // 1 sec, well before the OS would cancel the gesture. In
  // standalone mode prepareDrag is instant so this state flickers
  // by too fast to see (and the pill label is back to "Drag" before
  // the next paint).
  const [draggingPrep, setDraggingPrep] = useState(false);
  // v0.29.0: per-image Reframe modal target ({ id, filepath, ... } | null).
  const [reframeTarget, setReframeTarget] = useState(null);
  // v0.18.0: Duplicate button busy state. Separate from saving so
  // the Save button shows its own spinner correctly during a save.
  const [duplicating, setDuplicating] = useState(false);
  // v0.22.6: history modal for this product's audit trail.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [skuError, setSkuError] = useState(null);
  const [activeProductId, setActiveProductId] = useState(product?.id ?? null);
  // 0.1.94: inline "+ New brand / category" (window.prompt does nothing in
  // Electron). `{ kind: 'brand' | 'category', name }` while the field is open.
  const [inlineCreate, setInlineCreate] = useState(null);
  const [inlineCreating, setInlineCreating] = useState(false);
  // 0.1.94: a file is being dragged over the panel (drop highlight), and the
  // image import that a paste / drop / multi-pick started is running.
  const [dropActive, setDropActive] = useState(false);
  const [importingImages, setImportingImages] = useState(false);
  const panelRef = useRef(null);
  /* v0.1.27: the optimistic-concurrency token has to advance with each write.
   *
   * It used to be read from the `product` prop every time. `product` is the
   * Library's local `editing` row (renderer/modules/ProductLibrary/index.jsx),
   * and nothing ever re-points it at the refreshed store row — so the token
   * stayed frozen at the value loaded when the panel opened. The server bumps
   * `updated_at` on every write, so the FIRST save succeeded and every later one
   * was rejected with CONFLICT: edit a field, wait for the autosave, edit
   * another, and the second edit never persisted.
   *
   * Track the token from what the server actually returns instead. */
  const lastSavedUpdatedAt = useRef(null);
  /** Mirrors activeProductId for the unmount flush, which cannot read state. */
  const activeProductIdRef = useRef(null);
  /* Bumped every time the panel is re-pointed at another product (or at the
   * blank / create form). The panel is never remounted on a switch — the
   * Library renders it without a `key` — so a save or image fetch started for
   * product A can resolve while B is on screen. Anything that awaits captures
   * this first and drops its state/ref writes when it has moved: otherwise B
   * inherited A's concurrency token (every later B autosave was a CONFLICT), or
   * a finished create re-pointed the panel id at the new row while B was shown,
   * so Delete removed the wrong product. */
  const selectionGen = useRef(0);
  /** One "changed elsewhere" toast per conflict, not one per pause in typing. */
  const conflictToasted = useRef(false);

  const noteSaved = useCallback((gen, id, updatedAt) => {
    if (gen !== selectionGen.current || id !== activeProductIdRef.current) return false;
    lastSavedUpdatedAt.current = updatedAt ?? null;
    conflictToasted.current = false;
    return true;
  }, []);

  const makeSaveQueue = useCallback((id, gen, revision) => {
    return createLatestSaveQueue({
      initialRevision: revision,
      persist: (draft, expectedUpdatedAt) => {
        // Consume the deliberate bypass before sending this one request. A
        // failed overwrite keeps the draft and the queue's acknowledged token.
        const overwrite = draft.overwriteOnce === true;
        delete draft.overwriteOnce;
        return updateProduct(id, { ...draft.payload, ...(overwrite ? {} : { expectedUpdatedAt }) });
      },
      onStart: () => { if (gen === selectionGen.current) setSaveState('saving'); },
      onSuccess: (row, draft) => {
        if (!noteSaved(gen, id, row.updatedAt)) return;
        if (autoSavePayload.current !== draft) return;
        autoSavePayload.current = null;
        setSaveState('saved');
        setSavedAt(Date.now());
        setSkuError(null);
      },
      onError: (err, draft) => {
        if (gen !== selectionGen.current) return;
        setSaveState('dirty');
        if (parseConflictError(err)) {
          if (!conflictToasted.current) addToast(`${draft.payload.sku} changed elsewhere. Your draft is kept here. Click Save to review it.`, 'error');
          conflictToasted.current = true;
        } else addToast(`${draft.payload.sku}: ${err.message}. Your draft is kept here; click Save to retry.`, 'error');
      },
    });
  }, [updateProduct, addToast, noteSaved]);

  const saveQueue = useRef(null);
  const flushOwed = useCallback(async () => {
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
    const owed = autoSavePayload.current;
    if (owed && !owed.payload.sku.trim()) {
      const message = 'SKU is required. Keep this product open and correct it before leaving.';
      setSkuError(message);
      addToast(message, 'error');
      throw new Error(message);
    }
    await saveQueue.current?.flush(() => autoSavePayload.current);
  }, [addToast]);
  /* 0.1.129 (owner): deliberate save — no autosave. Leaving (Close, switching
   * product, switching company) with edits asks before discarding them, in-app.
   * These flushers run before the Library/sidebar changes anything; throwing
   * aborts the leave. */
  const latestForm = useRef(form);
  latestForm.current = form;
  const confirmLeave = useCallback(async () => {
    const next = latestForm.current;
    const bundleDirtyNow = bundleSignature(latestBundleItems.current) !== bundleBaselineRef.current;
    const dirtyNow = activeProductIdRef.current
      ? ((baselineRef.current != null && JSON.stringify(next) !== baselineRef.current) || bundleDirtyNow)
      : (newProductDraftHasContent(next) || latestBundleItems.current.length > 0);
    if (!dirtyNow) return;
    const ok = await confirm({
      title: 'Discard unsaved changes?',
      message: activeProductIdRef.current
        ? "This product has changes you haven't saved. Leaving now discards them."
        : 'This new product has not been created yet. Leaving now discards it.',
      detail: 'Press Save first if you want to keep them.',
      danger: true,
      confirmLabel: 'Discard',
    });
    if (!ok) throw new Error('Unsaved changes kept.');
  }, []);
  useEffect(() => registerCompanySwitchFlusher(confirmLeave), [confirmLeave]);
  useEffect(() => {
    onRegisterFlush?.(confirmLeave);
    return () => onRegisterFlush?.(null);
  }, [confirmLeave, onRegisterFlush]);

  useEffect(() => {
    selectionGen.current += 1;
    const gen = selectionGen.current;
    if (product) {
      /* `product` is the Library's snapshot from when the row was clicked; the
       * store's list is refreshed after every write. Re-showing the panel (⌘B
       * remounts it) used to load that old snapshot, so the first autosave was
       * a false "changed elsewhere". Start from whichever copy is newer — the
       * fields AND the token together, so a newer edit from another Mac is
       * never overwritten by a form that has not seen it. */
      const { products: listed, allProducts } = useAppStore.getState();
      const stored = (listed || []).find((p) => p.id === product.id)
        || (allProducts || []).find((p) => p.id === product.id);
      const source = stored && Number(stored.updatedAt) > Number(product.updatedAt) ? stored : product;
      const initialForm = productToForm(source);
      skipNextAutoSave.current = true;
      setForm(initialForm);
      baselineRef.current = JSON.stringify(initialForm);
      lastSavedUpdatedAt.current = source.updatedAt ?? null;
      saveQueue.current = makeSaveQueue(product.id, gen, source.updatedAt);
      autoSavePayload.current = null;
      setActiveProductId(product.id);
      activeProductIdRef.current = product.id;
      const initialBundles = Array.isArray(source.bundleItems) ? source.bundleItems : [];
      setBundleItems(initialBundles);
      bundleBaselineRef.current = bundleSignature(initialBundles);
      if (source.productType === 'bundle' && window.api?.products?.getBundleItems) {
        window.api.products.getBundleItems(product.id)
          .then((rows) => {
            if (gen !== selectionGen.current) return;
            const list = Array.isArray(rows) ? rows : [];
            setBundleItems(list);
            bundleBaselineRef.current = bundleSignature(list);
          })
          .catch(() => {});
      }
      window.api?.images.listByProduct(product.id)
        .then((rows) => { if (gen === selectionGen.current) setImages(rows); })
        .catch(() => { if (gen === selectionGen.current) setImages([]); });
      if (window.api?.labels?.listForProduct) {
        window.api.labels.listForProduct(product.id, 50)
          .then((rows) => { if (gen === selectionGen.current) setLabelHistoryCount(Array.isArray(rows) ? rows.length : 0); })
          .catch(() => { if (gen === selectionGen.current) setLabelHistoryCount(0); });
      }
    } else {
      // Either creating a new product or showing the empty state — either
      // way we want a clean form so the next interaction starts fresh.
      saveQueue.current = null;
      autoSavePayload.current = null;
      setForm(emptyForm());
      baselineRef.current = null;
      setBundleItems([]);
      bundleBaselineRef.current = '[]';
      setImages([]);
      setLabelHistoryCount(0);
      setActiveProductId(null);
      activeProductIdRef.current = null;
      lastSavedUpdatedAt.current = null;
    }
    setSkuError(null);
    setSaving(false);
    // The pill belongs to the product now on screen, not to a save of the last one.
    setSaveState('saved');
    setSavedAt(null);
    conflictToasted.current = false;
    // v0.49.39: drop any per-image selection when the displayed product
    // changes. IDs reference rows of the OLD product; carrying
    // them over would either match nothing or (worse) match a same-
    // path image of the new product. Always reset.
    setSelectedImageIds(new Set());
    setCopyMenuOpen(false);
    setInlineCreate(null);
    setBulkBundleCatId('');
    setBulkBundleSlot('');
    setChoiceModeIds(new Set());
    // createKey changes when the user asks for ANOTHER new product while the
    // panel is already in create mode; without it the effect would not re-run
    // and the previously created product would stay on screen. */
  }, [product, isCreating, createKey, makeSaveQueue]);

  // v0.49.48: load this company's suppliers for the sourcing dropdown.
  // Includes archived (status 'all') so a product attached to a now-
  // archived supplier still renders that supplier's name rather than
  // falling back to a bare id.
  useEffect(() => {
    if (!activeCompanyId) { setSuppliers([]); return; }
    window.api.suppliers.list(activeCompanyId, { status: 'all' })
      .then((list) => setSuppliers(Array.isArray(list) ? list : []))
      .catch(() => setSuppliers([]));
  }, [activeCompanyId]);

  // 0.1.129: load this company's Color / Unit / Country pick-lists when the
  // editor opens or the company changes.
  useEffect(() => { refreshProductOptions?.(); }, [activeCompanyId, refreshProductOptions]);

  // 0.1.129: a live barcode picture for whatever value is in the field. Format
  // is derived from the value so a typed EAN-13 always renders as EAN-13.
  useEffect(() => {
    const value = String(form.barcode ?? '').trim();
    if (!value || !window.api?.labels?.barcodePreview) { setBarcodePreview(''); return undefined; }
    let cancelled = false;
    const fmt = /^\d{13}$/.test(value) ? 'ean13' : /^\d{12}$/.test(value) ? 'upca' : 'code128';
    const t = setTimeout(() => {
      window.api.labels.barcodePreview(value, fmt)
        .then((r) => { if (!cancelled) setBarcodePreview(r?.dataUrl || ''); })
        .catch(() => { if (!cancelled) setBarcodePreview(''); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [form.barcode]);

  // v0.49.39: when the loaded image list shrinks (delete, reorder
  // renumber, etc.), drop selected image IDs that no longer exist.
  // Same fix the Library does for selected product ids.
  useEffect(() => {
    setSelectedImageIds((prev) => {
      if (prev.size === 0) return prev;
      const live = new Set(images.map((im) => im.id));
      let changed = false;
      const next = new Set();
      for (const fp of prev) {
        if (live.has(fp)) next.add(fp);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [images]);

  // v0.49.39: close the "Copy" dropdown on outside click. Capture
  // phase so a click on the dropdown trigger itself (which manages its
  // own toggle) reaches us first and we don't re-close right after the
  // open. Bail when the menu is closed to keep the listener cost zero
  // in the common case.
  //
  // v0.1.85: the same rule now covers the footer's "⋯" menu. Both are
  // tagged with a data attribute rather than sharing one flag, so opening
  // one does not leave the other's panel mounted behind it.
  useEffect(() => {
    if (!copyMenuOpen && !moreMenuOpen) return undefined;
    function onDocClick(e) {
      if (e.target.closest && e.target.closest('[data-copy-menu], [data-product-more-menu]')) return;
      setCopyMenuOpen(false);
      setMoreMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [copyMenuOpen, moreMenuOpen]);

  // v0.26.18: live-refresh the panel's image grid whenever ANY image
  // mutation hits the currently-displayed product. Previously the
  // useEffect above only re-loaded when `product` (identity) changed,
  // so an Overlay Studio apply / AI promote / etc. against the
  // already-displayed product left the panel showing stale pixels
  // until the user clicked off and back. The store's catalog-event
  // dispatcher refreshes the LIBRARY products + workspace; the side-
  // panel's images array is local to this component so it needs its
  // own subscription.
  useEffect(() => {
    if (!activeProductId || !window.api?.events?.onCatalogChanged) return undefined;
    const off = window.api.events.onCatalogChanged((evt) => {
      if (evt?.kind !== 'images') return;
      // evt.id is either the product id (single-product paths emit it)
      // or null (end-of-batch broad signal). Match either way for this
      // product, falling back to a refetch on null so a bulk batch
      // refresh still reaches us.
      if (evt.id != null && evt.id !== activeProductId) return;
      const gen = selectionGen.current;
      window.api.images.listByProduct(activeProductId)
        .then((rows) => { if (gen === selectionGen.current) setImages(rows); })
        .catch(() => { /* keep stale list rather than blank */ });
    });
    return off;
  }, [activeProductId]);

  const isCreate = !activeProductId;
  const skuValid = form.sku.trim().length > 0;

  const setField = (key) => (e) => {
    const value = e && e.target ? e.target.value : e;
    setForm((f) => ({ ...f, [key]: value }));
  };

  /* 0.1.94: "+" beside Brand / Category opens a small inline name field. It
   * used window.prompt, which Electron does not implement, so the button did
   * nothing. Enter adds, Esc (handled here, so the panel stays open) cancels. */
  async function submitInlineCreate() {
    const pending = inlineCreate;
    const name = pending?.name?.trim();
    if (!pending || !name || inlineCreating) return;
    setInlineCreating(true);
    try {
      if (pending.kind === 'brand') {
        const b = await createBrand({ name });
        setForm((f) => ({ ...f, brandId: b.id }));
        addToast(`Brand "${b.name}" added`, 'success');
      } else if (pending.kind === 'category') {
        const c = await createCategory({ name });
        setForm((f) => ({ ...f, categoryId: c.id }));
        addToast(`Category "${c.name}" added`, 'success');
      } else if (pending.kind === 'supplier') {
        // Same path the Suppliers module uses; then select the new supplier.
        if (!activeCompanyId) throw new Error('Select a company first');
        const s = await window.api.suppliers.create({ companyId: activeCompanyId, name });
        setSuppliers((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name)));
        setForm((f) => ({ ...f, supplierId: s.id }));
        addToast(`Supplier "${s.name}" added`, 'success');
      } else if (pending.kind === 'subcategory') {
        // A subcategory is a category row under the chosen category.
        const c = await createCategory({ name, parentId: form.categoryId || null });
        setForm((f) => ({ ...f, subcategory: c.name }));
        addToast(`Subcategory "${c.name}" added`, 'success');
      } else if (pending.kind === 'unit') {
        addCustomUnit(activeCompanyId, name);
        try { await createProductOption({ kind: 'unit', name }); } catch { /* local unit already saved */ }
        setForm((f) => ({ ...f, unit: name }));
        addToast(`"${name}" added`, 'success');
      } else {
        // Color / Finish, Country of origin — the managed pick-lists.
        const fieldKey = { color_finish: 'colorFinish', country: 'countryOfOrigin' }[pending.kind];
        const opt = await createProductOption({ kind: pending.kind, name });
        setForm((f) => ({ ...f, [fieldKey]: opt.name }));
        addToast(`"${opt.name}" added`, 'success');
      }
      setInlineCreate(null);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setInlineCreating(false);
    }
  }

  function inlineCreateField(kind) {
    if (inlineCreate?.kind !== kind) return null;
    const label = {
      brand: 'New brand name',
      category: 'New category name',
      subcategory: 'New subcategory name',
      color_finish: 'New color / finish',
      unit: 'New unit',
      country: 'New country',
      supplier: 'New supplier name',
    }[kind] ?? 'New option';
    return (
      <div className="field__row pf-inline-create">
        <Input
          autoFocus
          aria-label={label}
          placeholder={label}
          value={inlineCreate.name}
          disabled={inlineCreating}
          onChange={(e) => setInlineCreate({ kind, name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); submitInlineCreate(); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setInlineCreate(null); }
          }}
        />
        <Button size="sm" onClick={submitInlineCreate} disabled={inlineCreating || !inlineCreate.name.trim()}>
          {inlineCreating ? 'Adding…' : 'Add'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setInlineCreate(null)} disabled={inlineCreating}>Cancel</Button>
      </div>
    );
  }

  function buildPayload() {
    return {
      sku: form.sku.trim(),
      name: form.name.trim() || null,
      brandId: form.brandId || null,
      barcode: form.barcode.trim() || null,
      secondaryCode: form.secondaryCode.trim() || null,
      categoryId: form.categoryId || null,
      subcategory: form.subcategory.trim() || null,
      colorFinish: form.colorFinish.trim() || null,
      variant: form.variant.trim() || null,
      unit: form.unit.trim() || null,
      productType: form.productType || 'goods',
      status: form.status,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      description: form.description.trim() || null,
      priceRetail: toNumberOrNull(form.priceRetail),
      priceWholesale: toNumberOrNull(form.priceWholesale),
      priceRetailCurrency: form.priceRetailCurrency || 'USD',
      priceWholesaleCurrency: form.priceWholesaleCurrency || 'USD',
      prices: buildPrices(form.prices),
      customFields: form.customFields ?? {},
      expiryDate: form.expiryDate.trim() || null,
      taxRate: form.taxRate.trim() || null,
      reorderPoint: form.reorderPoint.trim() || null,
      reorderQuantity: form.reorderQuantity.trim() || null,
      // v0.1.25: blank stays null ("not counted"), which is not the same as 0.
      stockQty: form.productType === 'service' ? null : toNumberOrNull(form.stockQty),
      variantAttributes: form.variantAttributes.trim() || null,
      countryOfOrigin: form.countryOfOrigin.trim() || null,
      defaultLabelTemplateId: form.defaultLabelTemplateId || null,
      // v0.49.48: logistics & sourcing — defaults that prefill PO lines.
      supplierId: form.supplierId || null,
      supplierSku: form.supplierSku.trim() || null,
      hsCode: form.hsCode.trim() || null,
      cartonQty: toNumberOrNull(form.cartonQty),
      cartonWCm: toNumberOrNull(form.cartonWCm),
      cartonHCm: toNumberOrNull(form.cartonHCm),
      cartonDCm: toNumberOrNull(form.cartonDCm),
      weightPerUnitKg: toNumberOrNull(form.weightPerUnitKg),
    };
  }

  async function handleSave() {
    if (!skuValid) {
      setSkuError('SKU is required');
      return;
    }
    // Deliberate save: capture what is being persisted; on success this becomes
    // the baseline, so a keystroke typed during the save stays "Unsaved".
    const snapshot = JSON.stringify(form);
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
    const gen = selectionGen.current;
    const current = () => gen === selectionGen.current;
    const id = activeProductId;
    setSaving(true);
    setSaveState('saving');
    try {
      const saveBundlesFor = async (targetId) => {
        if (!window.api?.products?.saveBundleItems) return;
        const rowsToSave = form.productType === 'bundle' ? serializeBundleItems(bundleItems) : [];
        const savedRows = await window.api.products.saveBundleItems(targetId, rowsToSave);
        if (current()) {
          const nextRows = Array.isArray(savedRows) ? savedRows : [];
          setBundleItems(nextRows);
          bundleBaselineRef.current = bundleSignature(nextRows);
        }
        await Promise.all([refreshProducts?.(), refreshAllProducts?.()]);
      };
      if (isCreate) {
        const created = await createProduct(buildPayload());
        if (form.productType === 'bundle') {
          await saveBundlesFor(created.id);
        }
        addToast(`Created ${created.sku}`, 'success');
        if (!current()) return;
        // The refs move with the state: the autosave and the unmount flush
        // read them, and the token is the created row's own.
        setActiveProductId(created.id);
        activeProductIdRef.current = created.id;
        lastSavedUpdatedAt.current = created.updatedAt ?? null;
        baselineRef.current = snapshot;
        saveQueue.current = makeSaveQueue(created.id, gen, created.updatedAt);
        setSaveState('saved');
        setSavedAt(Date.now());
        setSkuError(null);
      } else {
        // Deliberate save always sends the CURRENT form (never a stale draft
        // left by an earlier failed attempt).
        autoSavePayload.current = { id, payload: buildPayload() };
        try {
          await flushOwed();
          if (form.productType === 'bundle' || bundleBaselineRef.current !== '[]') {
            await saveBundlesFor(id);
          }
          if (current()) {
            baselineRef.current = snapshot;
            setSaveState('saved');
            addToast(`Saved ${form.sku}`, 'success');
          }
        } catch (err) {
          const conflict = parseConflictError(err);
          if (!conflict) throw err;
          if (!current()) return;
          const choice = await showConflict(conflict);
          if (!current()) return;
          if (choice === 'refresh') {
            const fresh = await window.api.products.get(id);
            if (!fresh) throw new Error('This product was removed. Your draft is still here.', { cause: err });
            if (!current()) return;
            const freshForm = productToForm(fresh);
            skipNextAutoSave.current = true;
            autoSavePayload.current = null;
            setForm(freshForm);
            baselineRef.current = JSON.stringify(freshForm);
            const freshBundles = Array.isArray(fresh.bundleItems) ? fresh.bundleItems : [];
            setBundleItems(freshBundles);
            bundleBaselineRef.current = bundleSignature(freshBundles);
            lastSavedUpdatedAt.current = fresh.updatedAt ?? null;
            saveQueue.current.setRevision(fresh.updatedAt);
            conflictToasted.current = false;
            setSaveState('saved');
            await refreshProducts();
            addToast('Form refreshed with the latest data', 'info');
          } else if (choice === 'overwrite') {
            // Explicit owner choice is the only path that omits the token.
            autoSavePayload.current.overwriteOnce = true;
            await flushOwed();
            if (form.productType === 'bundle' || bundleBaselineRef.current !== '[]') {
              await saveBundlesFor(id);
            }
            if (current()) {
              baselineRef.current = snapshot;
              setSaveState('saved');
              addToast(`Overwrote ${form.sku}`, 'success');
            }
          } else setSaveState('dirty');
        }
      }
    } catch (err) {
      if (current()) {
        setSkuError(err.message);
        setSaveState('dirty');
      }
      addToast(err.message, 'error');
    } finally {
      if (current()) setSaving(false);
    }
  }

  // 0.1.129 (owner): no autosave on the product page — a typo must not save
  // itself. Edits stay in local state; the header Save (or ⌘S) commits them.
  // Leaving with edits is guarded by `confirmLeave` registered above.
  useEffect(() => () => clearTimeout(autoSaveTimer.current), []);

  /**
   * v0.1.85: delete moved off the footer into the "⋯" menu, and now needs the
   * SKU typed to confirm.
   *
   * The owner's report: "someone accidentally deleted a product... product
   * deletion and image deletion is so close together they can easily make a
   * mistake." The old layout put a red `Delete` in the footer beside
   * Duplicate/Cancel — one click, one Enter, product gone, and (before this
   * release) its images erased from disk with no way back.
   *
   * Two things changed, and they are independent:
   *   - the button is behind a menu, so it cannot be hit by aiming at
   *     something else in the same row;
   *   - the confirm will not fire until the SKU is typed, so a slip of the
   *     mouse plus a stray Enter is no longer enough.
   * The image files also go to the Trash now (main/util/fileTrash.js).
   */
  async function handleDelete() {
    const id = activeProductId;
    const gen = selectionGen.current;
    if (!id) return;
    const sku = (form.sku || '').trim();
    const ok = await confirmWithBackup({
      title: `Delete ${sku || 'this product'}?`,
      message: 'The product, its images, its AI generations and its metadata are removed from the library.',
      detail:
        'It is not gone yet: it waits in Settings → Recently deleted, with its photos, and one click '
        + 'puts it back exactly as it was. After the keep window it leaves that list and its files go '
        + 'to the Mac\'s Trash.',
      danger: true,
      confirmLabel: 'Delete product',
      requireText: sku || form.name || 'DELETE',
    });
    if (!ok) return;
    try {
      await flushOwed();
      const removed = await removeProduct(id);
      const entryIds = entryIdsFrom(removed);
      addToast(`Deleted ${sku || 'product'} — restore it from Settings → Recently deleted if that was a mistake.`, 'success', entryIds.length === 0 ? undefined : {
        // 0.1.94: Undo puts exactly this delete's bin entry back.
        action: {
          label: 'Undo',
          onClick: () => undoProductDeletes({
            entryIds,
            addToast,
            onRestored: () => {
              const st = useAppStore.getState();
              st.refreshProducts?.();
              st.refreshAllProducts?.();
              st.refreshDashboard?.();
            },
          }),
        },
      });
      if (gen === selectionGen.current) onClose();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  /**
   * v0.18.0: duplicate the current product. Server appends " (copy)"
   * (or " (copy 2)" / etc. on collision) to SKU and name, clones
   * every scalar field, clones images (content-addressed dedup so
   * no extra bytes on disk), and resets process status to
   * 'unprocessed'.
   *
   * Confirmation is a simple yes/no; v0.18.0 ships with images
   * always included since that's the dominant use case. A future
   * pass can add an "include images" toggle to a dedicated modal.
   */
  async function handleDuplicate() {
    const id = activeProductId;
    const gen = selectionGen.current;
    if (!id) return;
    const ok = await confirm({
      title: `Duplicate ${form.sku || 'this product'}?`,
      message: 'A new product will be created with the same fields and images. The new SKU appends " (copy)" to the original.',
      detail: 'You can edit the SKU and name on the new product right after.',
      confirmLabel: 'Duplicate',
    });
    if (!ok) return;
    setDuplicating(true);
    try {
      await flushOwed();
      const created = await window.api.products.duplicate(id, true);
      addToast(`Duplicated to ${created.sku}`, 'success');
      useAppStore.getState().refreshProducts();
      useAppStore.getState().refreshAllProducts?.();
      // Jump the side panel to the new product so the user can edit
      // its SKU / name without hunting for it in the table. The panel's
      // product is the Library's own selection, so the Library does the
      // jump; the store's activeProductId it used to set here is the Image
      // Workspace's product, and the panel stayed on the original.
      if (gen === selectionGen.current) onDuplicated?.(created);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDuplicating(false);
    }
  }

  function handleProcess() {
    if (!activeProductId) return;
    // v0.11.2: prefer the parent-supplied router (Library opens the
    // destination picker modal). Fall back to the direct workspace jump
    // if a parent didn't wire `onProcess` — keeps any future re-use of
    // ProductForm outside Library working.
    if (onProcess) {
      onProcess(product);
    } else {
      openProductInWorkspace(activeProductId);
      onClose();
    }
  }

  /* ─── Image grid handlers ─── */

  /**
   * 0.1.94: one importer for every way a photo arrives — "+ Add image" (now a
   * multi-select picker), ⌘V (every pasted image, not just the first) and
   * drag-and-drop from Finder. Each source is `{ path }` (a file on this Mac,
   * through images:importForProduct) or `{ file }` (a File/Blob, through
   * images:importFromBytes — which is also what a client Mac needs, since the
   * server cannot read a path on this Mac). Sequential, so each add lands in
   * the next slot under the product's image lock; stops at the 50-photo cap.
   */
  async function importImages(sources, { pasted = false } = {}) {
    const gen = selectionGen.current;
    const productId = activeProductId;
    if (!productId) {
      addToast(`Save the product first, then ${pasted ? 'paste' : 'add'} images.`, 'info');
      return;
    }
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      addToast(`Image cap is ${MAX_IMAGES}.`, 'error');
      return;
    }
    let added = 0;
    let skipped = 0;
    let overCap = 0;
    const failures = [];
    let latest = null;
    setImportingImages(true);
    try {
      for (const src of sources) {
        if (added >= room) { overCap += 1; continue; }
        try {
          const res = src.path
            ? await window.api.images.importForProduct(productId, src.path)
            : await window.api.images.importFromBytes(productId, await src.file.arrayBuffer(), extOfImageFile(src.file));
          if (Array.isArray(res?.images)) latest = res.images;
          if (res?.skipped) skipped += 1;
          else added += 1;
        } catch (err) {
          failures.push(err.message);
          if (/cap/i.test(err.message)) break;
        }
      }
    } finally {
      if (gen === selectionGen.current) setImportingImages(false);
    }
    if (latest && gen === selectionGen.current && productId === activeProductIdRef.current) setImages(latest);
    if (added > 0) useAppStore.getState().refreshProducts();
    if (sources.length === 1 && failures.length === 0) {
      if (skipped) addToast('Same image already on this product — skipped.', 'info');
      else addToast(pasted ? 'Image pasted' : 'Image added', 'success');
      return;
    }
    const parts = [`${added} image${added === 1 ? '' : 's'} added`];
    if (skipped) parts.push(`${skipped} already on this product`);
    if (overCap) parts.push(`${overCap} over the ${MAX_IMAGES}-image cap`);
    if (failures.length) parts.push(`${failures.length} failed: ${failures[0]}`);
    addToast(parts.join(' · '), failures.length ? 'error' : added ? 'success' : 'info');
  }

  async function handleAddImage() {
    if (!activeProductId) {
      addToast('Save the product first, then add images.', 'info');
      return;
    }
    if (images.length >= MAX_IMAGES) {
      addToast(`Image cap is ${MAX_IMAGES}.`, 'error');
      return;
    }
    try {
      // 0.1.94: pick several at once — the handler always supported it.
      const picked = await window.api.files.pickImageFile({ multiple: true });
      const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
      if (paths.length === 0) return;
      await importImages(paths.map((path) => ({ path })));
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleSetMain(filepath) {
    const gen = selectionGen.current;
    const productId = activeProductId;
    try {
      const next = await window.api.images.setMainImage(productId, filepath);
      if (gen === selectionGen.current && productId === activeProductIdRef.current) setImages(next);
      useAppStore.getState().refreshProducts();
      // v0.12.4: explicit toast so the user sees confirmation. Without
      // it, the operation looks silent — especially when both involved
      // images look similar (the visual swap is subtle).
      addToast('Set as main', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleReorder(filepath, direction) {
    const gen = selectionGen.current;
    const productId = activeProductId;
    const idx = images.findIndex((i) => i.filepath === filepath);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= images.length) return;
    const next = [...images];
    [next[idx], next[target]] = [next[target], next[idx]];
    try {
      const updated = await window.api.images.reorderImages(productId, next.map((i) => i.filepath));
      if (gen === selectionGen.current && productId === activeProductIdRef.current) setImages(updated);
      useAppStore.getState().refreshProducts();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleRemoveImage(filepath) {
    const gen = selectionGen.current;
    const productId = activeProductId;
    const tile = images.find((i) => i.filepath === filepath);
    if (!tile?.id) return;
    const isMain = tile.id === images[0]?.id;
    const basename = (filepath?.split('/').pop() ?? 'this image');
    const ok = await confirm({
      title: 'Remove this image?',
      message: isMain
        ? `Position 1 (main image) will be removed${images.length > 1 ? '; the next image takes its place' : ''}.`
        : `"${basename}" will be removed from this product.`,
      detail: 'Restore this photo from Settings → Recently deleted if you remove it by mistake.',
      danger: true,
      confirmLabel: 'Remove image',
      // v0.26.21: power-user shortcut. Shift+D fires the confirm
      // without reaching for the mouse. Hint is shown next to the
      // button label automatically (⇧D).
      hotkey: 'shift+d',
    });
    if (!ok) return;
    try {
      const res = await window.api.images.removeFromProduct(productId, tile.id, tile.contentHash ?? null, { withEntry: true });
      const next = Array.isArray(res) ? res : res?.images;
      const entryIds = entryIdsFrom(res);
      if (Array.isArray(next) && gen === selectionGen.current && productId === activeProductIdRef.current) setImages(next);
      useAppStore.getState().refreshProducts();
      // v0.22.9: explicit success toast that names the file that was
      // removed. Beyond the basic "yes it worked" feedback, this is
      // the explicit visual confirmation of WHICH file the click
      // affected — important now that the surrounding tiles re-flow
      // and the user can't easily eyeball which one disappeared.
      addToast(`Removed ${basename} — restore it from Settings → Recently deleted.`, 'success', entryIds.length === 0 ? undefined : {
        action: { label: 'Undo', onClick: () => undoRemovedImages(productId, entryIds) },
      });
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  /** 0.1.94: Undo on a photo-remove toast — exactly the bin entries that
   *  toast's removals created (never "the newest N" for the product). */
  function undoRemovedImages(productId, entryIds) {
    return undoImageDeletes({
      entryIds,
      addToast,
      onRestored: () => {
        useAppStore.getState().refreshProducts?.();
        if (productId !== activeProductIdRef.current) return;
        const gen = selectionGen.current;
        window.api.images.listByProduct(productId)
          .then((rows) => { if (gen === selectionGen.current) setImages(rows); })
          .catch(() => {});
      },
    });
  }

  /**
   * 0.1.94: "Remove selected…" on the selection strip (its hint promised a
   * Delete that did not exist). One confirm, then each photo is removed by its
   * ROW ID and content hash, one after another — the server renumbers the
   * survivors' files after each removal, but ids and hashes do not move, so
   * the order is safe (HANDOFF: image lock / renumber rules). Each removal is
   * held in Recently deleted like a single remove.
   */
  async function handleRemoveSelected() {
    const gen = selectionGen.current;
    const productId = activeProductId;
    const targets = images.filter((im) => selectedImageIds.has(im.id));
    if (!productId || targets.length === 0) return;
    const n = targets.length;
    const includesMain = targets.some((t) => t.id === images[0]?.id);
    const ok = await confirm({
      title: `Remove ${n} photo${n === 1 ? '' : 's'}?`,
      message: includesMain
        ? `The main image (position 1) is one of them${n < images.length ? '; the first photo left becomes the main image' : ''}.`
        : `${n === 1 ? 'It' : 'They'} will be removed from this product.`,
      detail: 'Restore them from Settings → Recently deleted if you remove them by mistake.',
      danger: true,
      confirmLabel: `Remove ${n}`,
    });
    if (!ok) return;
    let removed = 0;
    let latest = null;
    const failures = [];
    const entryIds = [];
    for (const t of targets) {
      try {
        const res = await window.api.images.removeFromProduct(productId, t.id, t.contentHash ?? null, { withEntry: true });
        latest = Array.isArray(res) ? res : (Array.isArray(res?.images) ? res.images : latest);
        entryIds.push(...entryIdsFrom(res));
        removed += 1;
      } catch (err) {
        failures.push(err.message);
      }
    }
    if (latest && gen === selectionGen.current && productId === activeProductIdRef.current) setImages(latest);
    if (removed > 0) useAppStore.getState().refreshProducts();
    if (failures.length === 0) {
      addToast(`Removed ${removed} photo${removed === 1 ? '' : 's'} — restore from Settings → Recently deleted.`, 'success', entryIds.length === 0 ? undefined : {
        action: { label: 'Undo', onClick: () => undoRemovedImages(productId, entryIds) },
      });
    } else {
      addToast(`Removed ${removed} of ${n} — ${failures[0]}`, 'error');
    }
  }

  /* ─── v0.49.39: multi-image copy + drag-out helpers ────────────── */

  // Toggle a single image's selection. The ImageTile checkbox calls
  // this — passes the row ID. Toggling the selection of an image
  // that's currently the only-selected one leaves the set empty,
  // which auto-hides the selection toolbar (the JSX below tests
  // size > 0). No animation; the toolbar just disappears.
  function toggleImageSelected(imageId) {
    setSelectedImageIds((prev) => {
      const next = new Set(prev);
      if (next.has(imageId)) next.delete(imageId);
      else next.add(imageId);
      return next;
    });
  }

  function clearImageSelection() {
    setSelectedImageIds(new Set());
  }

  function selectAllImages() {
    setSelectedImageIds(new Set(images.map((im) => im.id)));
  }

  // Pop the OS folder picker, copy the chosen filepaths there.
  // `scope` is 'selected' | 'all' | 'main' — affects the filepath
  // list AND the toast wording. The handler routes through one IPC
  // (`images:copyImagesToFolder`) so the backend writer is the same
  // path; we just preset which subset of images get included.
  async function handleCopyImagesToFolder(scope) {
    if (!activeProductId) return;
    if (images.length === 0) {
      addToast('No images on this product.', 'info');
      return;
    }
    let filepaths;
    if (scope === 'main') {
      filepaths = [images[0].filepath];
    } else if (scope === 'selected') {
      filepaths = images
        .filter((im) => selectedImageIds.has(im.id))
        .map((im) => im.filepath);
      if (filepaths.length === 0) {
        addToast('Select at least one image first.', 'info');
        return;
      }
    } else { // 'all'
      filepaths = images.map((im) => im.filepath);
    }
    setCopyingImages(true);
    setCopyMenuOpen(false);
    try {
      const res = await window.api.images.copyImagesToFolder({
        productId: activeProductId,
        // Renderer passes the SKU directly so the main handler doesn't
        // need to hit the DB — same code path works in standalone,
        // server, AND client mode (no local DB available on a client).
        sku: form.sku || 'product',
        filepaths,
      });
      if (res?.canceled) {
        // User cancelled the folder picker — silently exit; no toast,
        // they made an explicit choice.
        return;
      }
      const copied = res?.copied ?? 0;
      const failed = (res?.failures || []).length;
      if (copied > 0 && failed === 0) {
        addToast(`Copied ${copied} image${copied === 1 ? '' : 's'} to ${res.folder}`, 'success');
      } else if (copied > 0) {
        addToast(`Copied ${copied}, ${failed} failed.`, 'info');
      } else {
        addToast('No images copied — see Crash log for details.', 'error');
      }
    } catch (err) {
      addToast(`Copy failed: ${err.message}`, 'error');
    } finally {
      setCopyingImages(false);
    }
  }

  // Drag handle's onDragStart. preventDefault() is REQUIRED — without
  // it Chromium starts its OWN drag of the button's HTML and our IPC
  // races against that, so we get a weird mixed drag (Chromium's HTML
  // ghost + Electron's file drop) on some targets. preventDefault
  // suppresses the default; we then prepareDrag (which downloads
  // bytes to a temp dir in client mode, no-op resolve in standalone)
  // and ask main to start a proper native multi-file drag via
  // webContents.startDrag.
  //
  // v0.49.40 timing note: dragstart is fired by Chromium the moment
  // the user has moved enough pixels with the button held. We
  // preventDefault synchronously, then do async prep, then call
  // startDragOut. The OS keeps the gesture alive while the user
  // continues to hold the button — as long as startDragOut fires
  // before the user releases the mouse, the native drag begins. On
  // standalone this is sub-millisecond. On client with a fast
  // Tailscale link, ~200–800ms for typical product image sizes.
  async function handleDragOutStart(e, scope) {
    e.preventDefault();
    if (!activeProductId) return;
    let filepaths;
    if (scope === 'selected') {
      filepaths = images
        .filter((im) => selectedImageIds.has(im.id))
        .map((im) => im.filepath);
    } else { // 'all'
      filepaths = images.map((im) => im.filepath);
    }
    if (filepaths.length === 0) return;
    setDraggingPrep(true);
    try {
      const prep = await window.api.images.prepareDrag(activeProductId, filepaths);
      const paths = Array.isArray(prep?.files) ? prep.files : [];
      if (paths.length === 0) {
        addToast(
          (prep?.failed?.[0]?.error)
            ? `Drag prep failed: ${prep.failed[0].error}`
            : 'Drag prep returned no files.',
          'error',
        );
        return;
      }
      if (Array.isArray(prep.failed) && prep.failed.length) {
        addToast(`Drag prepared with ${prep.failed.length} skipped (server unreachable).`, 'info');
      }
      window.api.images.startDragOut(paths);
    } catch (err) {
      // Likely client-mode network error or the server rejected the
      // request. Surface plainly — the user's mouse is probably
      // already released; no live drag to cancel.
      addToast(`Drag prep failed: ${err.message}`, 'error');
    } finally {
      setDraggingPrep(false);
    }
  }

  /* 0.1.94: ⌘V imports EVERY pasted image (it took the first one), and it is
   * no longer limited to a click inside the form grid: the panel catches a
   * paste anywhere in it, and while it is open a paste anywhere on the page
   * also lands here — unless the focus is in a text field (that paste is text)
   * or a dialog is open (the bulk table takes its own pastes). */
  function handlePaste(e) {
    const files = [];
    for (const it of Array.from(e.clipboardData?.items ?? [])) {
      if (!String(it?.type ?? '').startsWith('image/')) continue;
      const file = it.getAsFile?.();
      if (file) files.push(file);
    }
    if (files.length === 0) return undefined;
    e.preventDefault();
    if (importingImages) {
      addToast('Still adding the last images — paste again in a moment.', 'info');
      return undefined;
    }
    return importImages(files.map((file) => ({ file })), { pasted: true });
  }
  const handlePasteRef = useRef(handlePaste);
  handlePasteRef.current = handlePaste;
  useEffect(() => {
    if (!visible || !activeProductId) return undefined;
    const onDocPaste = (e) => {
      if (e.defaultPrevented) return;
      if (panelRef.current?.contains?.(e.target)) return; // the panel's own onPaste ran
      if (pasteTargetIsTextField(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      handlePasteRef.current(e);
    };
    document.addEventListener('paste', onDocPaste);
    return () => document.removeEventListener('paste', onDocPaste);
  }, [visible, activeProductId]);

  /* 0.1.94: drop photos from Finder onto the panel. The bytes go through
   * images:importFromBytes, which works the same on a client Mac. A drag that
   * started inside the panel (a thumbnail, the "Drag N" pill) is ignored, so
   * dropping one of this product's own thumbnails back cannot add a low-res
   * copy of it. */
  const internalDragRef = useRef(false);
  function dragHasFiles(e) {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }
  function handleDragOver(e) {
    if (!activeProductId || internalDragRef.current || !dragHasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!dropActive) setDropActive(true);
  }
  function handleDragLeave(e) {
    if (panelRef.current?.contains?.(e.relatedTarget)) return;
    setDropActive(false);
  }
  function handleDrop(e) {
    if (internalDragRef.current) { internalDragRef.current = false; return undefined; }
    if (!dragHasFiles(e)) return undefined;
    e.preventDefault();
    setDropActive(false);
    if (!activeProductId) {
      addToast('Save the product first, then add images.', 'info');
      return undefined;
    }
    const files = importableImageFiles(e.dataTransfer?.files);
    if (files.length === 0) {
      addToast('Only image files can be dropped here.', 'info');
      return undefined;
    }
    return importImages(files.map((file) => ({ file })));
  }

  const title = isEmpty
    ? 'Product details'
    : isCreate
      ? 'New product'
      : `Edit product · ${form.sku}`;

  /* Esc clears the current selection (reverts to the empty placeholder).
   *
   * v0.1.29: SKIP when a modal is open. The old comment here claimed a no-op
   * when the panel was empty kept "other handlers on the page (e.g. modal
   * close)" in priority — but both this and <Modal> listen on `window`, and
   * `stopPropagation()` does not stop a SIBLING listener on the same target.
   * So pressing Esc inside, say, the import dialog closed the dialog AND
   * cleared the product panel behind it. Checking for an open dialog is
   * order-independent, which matters because listener order depends on which
   * component mounted first. (Lightbox uses stopImmediatePropagation for the
   * same reason, but that only works when it is registered FIRST; this is the
   * robust direction.) */
  /* A control that already handled Esc (a SearchableSelect closing its list,
   * the brand / category / supplier pickers) marks it defaultPrevented; that
   * Esc must not also close the panel. onClose lives in a ref so the listener
   * is registered once, not on every Library render. */
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (isEmpty || !visible) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (e.defaultPrevented) return;  // a focused control already used it
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;  // a modal owns Esc
      e.stopPropagation();
      onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEmpty, visible]);

  // 0.1.95: ⌘S saves an open, existing product (the same as its Save button).
  useSaveShortcut(() => { if (!saving) void handleSave(); }, visible && !isEmpty && !isCreate);

  /* ─── 0.1.129: managed pick-lists ─────────────────────────────── */

  // Rows for a pick-list. Subcategory comes from the Categories module
  // (children of the chosen category); Color / Finish, Unit and Country are
  // the new per-company option lists. A product's existing value is always
  // offered, so a value from before this change is never lost.
  function optionRows(kind) {
    let rows;
    if (kind === 'subcategory') {
      rows = categories
        .filter((c) => c.parentId && (!form.categoryId || c.parentId === form.categoryId))
        .map((c) => ({ name: c.name }));
    } else if (kind === 'unit') {
      const seen = new Set();
      rows = [];
      for (const u of sharedUnits) {
        const key = u.toLowerCase();
        if (!seen.has(key)) { seen.add(key); rows.push({ name: u }); }
      }
      for (const o of (productOptions?.unit ?? [])) {
        const key = String(o.name || '').toLowerCase();
        if (key && !seen.has(key)) { seen.add(key); rows.push({ name: o.name }); }
      }
    } else {
      rows = (productOptions?.[kind] ?? []).map((o) => ({ name: o.name }));
    }
    const current = {
      subcategory: form.subcategory,
      color_finish: form.colorFinish,
      unit: form.unit,
      country: form.countryOfOrigin,
    }[kind];
    if (current && !rows.some((r) => r.name === current)) rows = [{ name: current }, ...rows];
    return rows;
  }

  function pickList(id, { kind, value, onPick, emptyLabel, placeholder }) {
    if (inlineCreate?.kind === kind) return inlineCreateField(kind);
    return (
      <div className="field__row">
        <SearchableSelect
          id={id}
          value={value || ''}
          options={optionRows(kind)}
          getLabel={(o) => o.name}
          getValue={(o) => o.name}
          onChange={onPick}
          emptyLabel={emptyLabel}
          emptyValue=""
          placeholder={placeholder}
        />
        <button
          type="button"
          className="field__inline-btn"
          onClick={() => setInlineCreate({ kind, name: '' })}
          title="Add a new option"
          aria-label="Add a new option"
        >+</button>
      </div>
    );
  }

  /* ─── 0.1.129: barcode builder ────────────────────────────────── */

  function usedBarcodes() {
    const s = new Set();
    for (const p of allProducts ?? []) {
      if (p.barcode) s.add(String(p.barcode));
      if (p.secondaryCode) s.add(String(p.secondaryCode));
    }
    if (form.barcode) s.add(String(form.barcode).trim());
    if (form.secondaryCode) s.add(String(form.secondaryCode).trim());
    return s;
  }

  function prefixCandidates() {
    if (barcodeFormat === 'code128') return [barcodeCustomPrefix];
    if (barcodePrefix === 'custom') return [barcodeCustomPrefix];
    const opt = GS1_PREFIXES.find((p) => p.value === barcodePrefix);
    return opt?.range ?? [opt?.value ?? ''];
  }

  function handleGenerateBarcode() {
    const value = generateUnusedBarcode({
      format: barcodeFormat,
      prefixes: prefixCandidates(),
      used: usedBarcodes(),
    });
    if (!value) {
      addToast('Could not find an unused barcode — try another prefix.', 'error');
      return;
    }
    setForm((f) => ({ ...f, barcode: value }));
    addToast(`Generated ${value}`, 'success');
  }

  function barcodeConflict() {
    const value = String(form.barcode ?? '').trim().toLowerCase();
    if (!value) return null;
    for (const p of allProducts ?? []) {
      if (product?.id && p.id === product.id) continue;
      if (p.barcode && String(p.barcode).trim().toLowerCase() === value) {
        return p;
      }
    }
    return null;
  }

  function barcodeHint() {
    if (!form.barcode) return 'Pick a format and Generate, or type your own.';
    const conflict = barcodeConflict();
    if (conflict) {
      const label = conflict.name ? `${conflict.sku} (${conflict.name})` : conflict.sku;
      return `Duplicate barcode: already assigned to ${label}.`;
    }
    if (barcodeFormat === 'ean13') return isValidEan13(form.barcode) ? 'Valid EAN-13.' : 'Not a valid 13-digit EAN-13.';
    if (barcodeFormat === 'upca') return isValidUpca(form.barcode) ? 'Valid UPC-A.' : 'Not a valid 12-digit UPC-A.';
    return 'Code 128 accepts any value.';
  }

  /* ─── 0.1.129: custom fields ──────────────────────────────────── */

  function setCustomField(key, value) {
    setForm((f) => ({ ...f, customFields: { ...(f.customFields ?? {}), [key]: value } }));
  }
  function removeCustomField(key) {
    setForm((f) => {
      const next = { ...(f.customFields ?? {}) };
      delete next[key];
      return { ...f, customFields: next };
    });
  }
  function addCustomField() {
    const key = newCustomKey.trim();
    if (!key) return;
    setForm((f) => ({ ...f, customFields: { ...(f.customFields ?? {}), [key]: (f.customFields ?? {})[key] ?? '' } }));
    setNewCustomKey('');
  }

  /* ─── Bundle / Kit components ─────────────────────────────────── */

  const productsById = useMemo(
    () => new Map((allProducts ?? []).map((p) => [p.id, p])),
    [allProducts],
  );

  const eligibleBundleComponents = useMemo(() => {
    const added = new Set(bundleItems.map((b) => b.componentProductId));
    return (allProducts ?? []).filter((p) => (
      p.id !== activeProductId
      && p.productType !== 'service'
      && !added.has(p.id)
    ));
  }, [allProducts, activeProductId, bundleItems]);

  const bundleSummary = useMemo(
    () => computeBundleSummary(bundleItems, productsById),
    [bundleItems, productsById],
  );

  function addBundleComponent(productId) {
    if (!productId) return;
    const comp = productsById.get(productId);
    if (!comp) return;
    setBundleItems((prev) => {
      if (prev.some((r) => r.componentProductId === productId)) return prev;
      return [
        ...prev,
        {
          componentProductId: comp.id,
          componentSku: comp.sku,
          componentName: comp.name || comp.sku,
          componentStockQty: comp.stockQty ?? 0,
          componentPriceRetail: comp.priceRetail ?? 0,
          componentPriceWholesale: comp.priceWholesale ?? 0,
          qtyPerBundle: 1,
          slotName: '',
          isDefault: false,
        },
      ];
    });
  }

  function updateBundleRow(componentProductId, patch) {
    setBundleItems((prev) => prev.map((r) => (
      r.componentProductId === componentProductId ? { ...r, ...patch } : r
    )));
  }

  function removeBundleRow(componentProductId) {
    setBundleItems((prev) => prev.filter((r) => r.componentProductId !== componentProductId));
  }

  function addBundleComponentsByCategory() {
    if (!bulkBundleCatId) return;
    const catIds = getDescendantIds(categories, bulkBundleCatId);
    const matches = eligibleBundleComponents.filter((p) => p.categoryId && catIds.has(p.categoryId));
    if (matches.length === 0) {
      addToast('No eligible physical products left to add in that category.', 'info');
      return;
    }
    const cleanSlot = bulkBundleSlot.trim();
    setBundleItems((prev) => {
      const existingIds = new Set(prev.map((r) => r.componentProductId));
      const addedRows = matches
        .filter((comp) => !existingIds.has(comp.id))
        .map((comp) => ({
          componentProductId: comp.id,
          componentSku: comp.sku,
          componentName: comp.name || comp.sku,
          componentStockQty: comp.stockQty ?? 0,
          componentPriceRetail: comp.priceRetail ?? 0,
          componentPriceWholesale: comp.priceWholesale ?? 0,
          qtyPerBundle: 1,
          slotName: cleanSlot,
          isDefault: false,
        }));
      return [...prev, ...addedRows];
    });
    const catObj = flatCategories.find((c) => c.id === bulkBundleCatId);
    const catName = catObj?.name || 'selected category';
    const slotNote = cleanSlot ? ` (slot: ${cleanSlot})` : '';
    setBulkBundleCatId('');
    addToast(`Added ${matches.length} item${matches.length === 1 ? '' : 's'} from ${catName}${slotNote}`, 'success');
  }

  const TABS = [
    ['details', 'Details'],
    ...(form.productType === 'bundle' ? [['bundle', 'Bundle / Kit']] : []),
    ['pricing', 'Pricing'],
    ['logistics', 'Logistics'],
    ['images', 'Images'],
    ['barcodes', 'Barcodes'],
    ...(!isCreate && activeProductId ? [['labels', 'Labels']] : []),
    ['custom', 'Custom fields'],
  ];
  const effectiveTab = (tab === 'bundle' && form.productType !== 'bundle')
    || (tab === 'labels' && (isCreate || !activeProductId))
    ? 'details'
    : tab;

  async function handlePinLabelTemplate(nextTemplateId) {
    if (!activeProductId || isCreate) return;
    const val = nextTemplateId || null;
    const gen = selectionGen.current;
    setForm((f) => ({ ...f, defaultLabelTemplateId: val }));
    try {
      const updated = await updateProduct(activeProductId, {
        defaultLabelTemplateId: val,
        expectedUpdatedAt: lastSavedUpdatedAt.current,
      });
      if (gen === selectionGen.current) {
        noteSaved(gen, activeProductId, updated?.updatedAt);
        if (baselineRef.current) {
          const prev = JSON.parse(baselineRef.current);
          baselineRef.current = JSON.stringify({ ...prev, defaultLabelTemplateId: val });
        }
        setSaveState('saved');
        setSavedAt(Date.now());
        addToast(val ? 'Default label template saved for this product' : 'Default label template cleared', 'success');
      }
    } catch (err) {
      addToast(err.message, 'error');
    }
  }
  const pageTitle = isCreate ? 'New product' : (form.name?.trim() || form.sku?.trim() || 'Product');
  // 0.1.129: deliberate save — "Unsaved changes" while the form differs from
  // the last saved/loaded snapshot (a new product: once anything is typed).
  const bundleDirty = bundleSignature(bundleItems) !== bundleBaselineRef.current;
  const dirty = isCreate
    ? (newProductDraftHasContent(form) || bundleItems.length > 0)
    : ((baselineRef.current != null && JSON.stringify(form) !== baselineRef.current) || bundleDirty);
  const customEntries = Object.entries(form.customFields ?? {});

  if (isEmpty) {
    return (
      <aside className="lib-panel lib-panel--empty" role="complementary" aria-label={title}>
        <header className="lib-panel__head">
          <div className="lib-panel__title">{title}</div>
        </header>
        <div className="lib-panel__empty">
          <svg
            className="lib-panel__empty-icon"
            width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden
          >
            <rect x="8" y="10" width="40" height="36" rx="4" stroke="currentColor" strokeWidth="1.5" />
            <path d="M16 22h24M16 30h24M16 38h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <div className="lib-panel__empty-title">No product selected</div>
          <div className="lib-panel__empty-body">
            Click any product in the list to view and edit its details here,
            or start a new one.
          </div>
          {onStartCreate ? (
            <Button variant="primary" onClick={onStartCreate}>+ New product</Button>
          ) : null}
        </div>
      </aside>
    );
  }

  return (
    <div
      ref={panelRef}
      className={`product-editor${dropActive ? ' is-drop-target' : ''}`}
      onPaste={handlePaste}
      // Capture phase, so the "Drag N" pill (which starts a native drag of its
      // own and cancels this one) is told apart by its target.
      onDragStartCapture={(e) => { if (!e.target?.closest?.('.image-select-bar__drag')) internalDragRef.current = true; }}
      onDragEndCapture={() => { internalDragRef.current = false; }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <PageHeader
        title={pageTitle}
        subtitle={isCreate ? 'Fill in the details, then press Create.' : (form.sku ? `SKU ${form.sku}` : undefined)}
        backTo={{ label: 'Product Library', onClick: onClose }}
        actions={(
          <>
            <SaveStatus
              state={isCreate ? (dirty ? 'dirty' : 'idle') : (saving ? 'saving' : dirty ? 'dirty' : saveState)}
              savedAt={savedAt}
            />
            {!isCreate && product?.updatedAt ? (
              <button
                type="button"
                className="lib-panel__history-link"
                onClick={() => setHistoryOpen(true)}
                title="See every recorded edit to this product"
              >
                History →
              </button>
            ) : null}
            {!isCreate ? (
              <div className="copy-menu" data-product-more-menu>
                <Button
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  title="More actions"
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  aria-label="More actions"
                >
                  ⋯
                </Button>
                {moreMenuOpen ? (
                  <div className="copy-menu__panel copy-menu__panel--start" role="menu">
                    <button
                      type="button"
                      className="copy-menu__item"
                      role="menuitem"
                      disabled={duplicating}
                      onClick={() => { setMoreMenuOpen(false); handleDuplicate(); }}
                    >
                      <span className="copy-menu__label">{duplicating ? 'Duplicating…' : 'Duplicate…'}</span>
                      <span className="copy-menu__hint">A copy with the same fields and photos; its SKU ends in “(copy)”.</span>
                    </button>
                    <div className="copy-menu__sep" aria-hidden />
                    <button
                      type="button"
                      className="copy-menu__item copy-menu__item--danger"
                      role="menuitem"
                      onClick={() => { setMoreMenuOpen(false); handleDelete(); }}
                    >
                      <span className="copy-menu__label">Delete product…</span>
                      <span className="copy-menu__hint">It waits in Settings → Recently deleted so you can put it back; you will be asked to type the SKU to confirm.</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            <Button onClick={onClose}>{isCreate ? 'Cancel' : 'Close'}</Button>
            <Button variant="primary" disabled={!skuValid || saving} onClick={handleSave}>
              {saving ? 'Saving…' : isCreate ? 'Create' : 'Save'}
            </Button>
          </>
        )}
      />

      <div className="product-editor__tabs" role="tablist" aria-label="Product fields">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={effectiveTab === key}
            className={`product-editor__tab${effectiveTab === key ? ' is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
            {key === 'bundle' && bundleItems.length > 0 ? <span className="product-editor__tab-count">{bundleItems.length}</span> : null}
            {key === 'images' && images.length > 0 ? <span className="product-editor__tab-count">{images.length}</span> : null}
            {key === 'labels' && labelHistoryCount > 0 ? <span className="product-editor__tab-count">{labelHistoryCount}</span> : null}
          </button>
        ))}
      </div>

      <div className="product-editor__body">
        <div hidden={effectiveTab !== 'details'}>
          <div className="form-grid product-editor__grid">
            <Field
              label="Product Type"
              span="full"
              hint={PRODUCT_TYPE_OPTIONS.find((o) => o.value === (form.productType || 'goods'))?.hint}
            >
              <div className="segments" role="group" aria-label="Product type" style={{ alignSelf: 'flex-start' }}>
                {PRODUCT_TYPE_OPTIONS.map((opt) => {
                  const active = (form.productType || 'goods') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`segment${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setForm((f) => ({ ...f, productType: opt.value }))}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="SKU" required error={skuError}>
              {({ id }) => (
                <Input
                  id={id}
                  autoFocus
                  value={form.sku}
                  invalid={!!skuError}
                  onChange={(e) => { setField('sku')(e); if (skuError) setSkuError(null); }}
                  placeholder="e.g. BBC-TILE-001"
                />
              )}
            </Field>

            <Field label="Secondary Item Code" hint="Optional alt SKU / supplier code">
              {({ id }) => (
                <Input
                  id={id}
                  value={form.secondaryCode}
                  onChange={setField('secondaryCode')}
                  placeholder="e.g. FD22-R11SS"
                />
              )}
            </Field>

            <Field label="Name">
              {({ id }) => <Input id={id} value={form.name} onChange={setField('name')} />}
            </Field>

            <Field label="Status">
              {({ id }) => (
                <SearchableSelect
                  id={id}
                  value={form.status}
                  options={STATUS_OPTIONS}
                  getLabel={(o) => o.label}
                  getValue={(o) => o.value}
                  onChange={(v) => setForm((f) => ({ ...f, status: v || 'active' }))}
                  placeholder="Pick a status"
                />
              )}
            </Field>

            <Field label="Brand">
              {({ id }) => inlineCreateField('brand') ?? (
                <div className="field__row">
                  <SearchableSelect
                    id={id}
                    value={form.brandId || ''}
                    options={brands}
                    getLabel={(b) => b.name}
                    getValue={(b) => b.id}
                    onChange={(v) => setForm((f) => ({ ...f, brandId: v }))}
                    emptyLabel="— Unassigned —"
                    emptyValue=""
                    placeholder="Pick a brand"
                  />
                  <button type="button" className="field__inline-btn" onClick={() => setInlineCreate({ kind: 'brand', name: '' })} title="Create new brand" aria-label="Create new brand">
                    +
                  </button>
                </div>
              )}
            </Field>

            <Field label="Category">
              {({ id }) => inlineCreateField('category') ?? (
                <div className="field__row">
                  <SearchableSelect
                    id={id}
                    value={form.categoryId || ''}
                    options={flatCategories}
                    getLabel={(c) => c.pathLabel}
                    getValue={(c) => c.id}
                    getSearchText={(c) => `${c.pathLabel} ${c.name}`}
                    getSecondary={(c) => {
                      const count = c.hasChildren ? c.totalProductCount : (c.productCount ?? 0);
                      return `${count} product${count === 1 ? '' : 's'}${c.hasChildren ? ' total' : ''}`;
                    }}
                    onChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
                    emptyLabel="— Uncategorized —"
                    emptyValue=""
                  />
                  <button type="button" className="field__inline-btn" onClick={() => setInlineCreate({ kind: 'category', name: '' })} title="Create new category" aria-label="Create new category">
                    +
                  </button>
                </div>
              )}
            </Field>

            <Field label="Subcategory" hint={form.categoryId ? undefined : 'Pick a category to narrow this list.'}>
              {({ id }) => pickList(id, {
                kind: 'subcategory',
                value: form.subcategory,
                onPick: (v) => setForm((f) => ({ ...f, subcategory: v })),
                emptyLabel: '— None —',
                placeholder: 'Pick a subcategory',
              })}
            </Field>

            <Field label="Color / Finish">
              {({ id }) => pickList(id, {
                kind: 'color_finish',
                value: form.colorFinish,
                onPick: (v) => setForm((f) => ({ ...f, colorFinish: v })),
                emptyLabel: '— None —',
                placeholder: 'Pick a color or finish',
              })}
            </Field>

            <Field label="Variant" hint="Size, material, etc.">
              {({ id }) => <Input id={id} value={form.variant} onChange={setField('variant')} />}
            </Field>

            <Field label="Unit">
              {({ id }) => pickList(id, {
                kind: 'unit',
                value: form.unit,
                onPick: (v) => setForm((f) => ({ ...f, unit: v })),
                emptyLabel: '— None —',
                placeholder: 'e.g. piece, sqm, box',
              })}
            </Field>

            <Field label="Tags" hint="Comma-separated" span="full">
              {({ id }) => <Input id={id} value={form.tags} onChange={setField('tags')} />}
            </Field>

            <Field label="Description" span="full">
              {({ id }) => <Textarea id={id} value={form.description} onChange={setField('description')} rows={4} />}
            </Field>
          </div>
        </div>

        {form.productType === 'bundle' ? (
          <div hidden={effectiveTab !== 'bundle'}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                className="dash-panel"
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  minHeight: 0,
                  flexWrap: 'wrap',
                  gap: 20,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
                  <div>
                    <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Live Buildable Sets</div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                      {bundleSummary.buildableSets.toLocaleString()} {bundleSummary.buildableSets === 1 ? 'set' : 'sets'}
                    </div>
                  </div>
                  <div>
                    <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Estimated Component Cost</div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                      ${bundleSummary.wholesaleTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      {bundleSummary.retailTotal > 0 && Math.abs(bundleSummary.retailTotal - bundleSummary.wholesaleTotal) > 0.005 ? (
                        <span className="muted" style={{ fontSize: 12, fontWeight: 400, marginLeft: 8 }}>
                          (Retail: ${bundleSummary.retailTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div>
                    <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Composition</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      {bundleSummary.fixedCount} fixed{bundleSummary.slotCount > 0 ? ` · ${bundleSummary.slotCount} choice slot${bundleSummary.slotCount === 1 ? '' : 's'}` : ''}
                    </div>
                  </div>
                </div>
                <Badge tone={bundleSummary.buildableSets > 0 ? 'emerald' : 'amber'}>
                  {bundleItems.length === 0 ? 'No components yet' : bundleSummary.buildableSets > 0 ? 'In stock' : 'Out of stock'}
                </Badge>
              </div>

              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: 'var(--c-hover-bg, rgba(148, 163, 184, 0.08))',
                  border: '1px solid var(--c-border)',
                  fontSize: 12,
                  lineHeight: 1.5,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>How Bundle / Kit Options Work (Fixed vs. Swappable Choice)</div>
                <div className="muted">
                  • <strong>Fixed</strong>: Always included in every kit sold (stock is deducted automatically).<br />
                  • <strong>Choice (Group Label)</strong>: Give alternative parts the <strong>exact same label</strong> (for example <code style={{ fontSize: 11 }}>Outlet</code> or <code style={{ fontSize: 11 }}>Tile Finish</code>). On Invoices &amp; Quotations, they combine into one swappable dropdown — and that label is printed on the invoice, so rename &ldquo;Option 1&rdquo; to something clear for your customer.
                </div>
              </div>

              <div className="field">
                <span className="field__label">Add component product</span>
                <ProductPicker
                  products={eligibleBundleComponents}
                  value=""
                  onChange={addBundleComponent}
                  placeholder="Search & add a component product by SKU, name, or barcode…"
                  showInStockToggle={false}
                />
              </div>

              <div className="field">
                <span className="field__label">Or add all products from a Category / Sub-category</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <div style={{ flex: '1 1 200px', minWidth: 180 }}>
                    <SearchableSelect
                      value={bulkBundleCatId}
                      options={flatCategories}
                      getLabel={(c) => c.pathLabel}
                      getValue={(c) => c.id}
                      getSearchText={(c) => `${c.pathLabel} ${c.name}`}
                      getSecondary={(c) => {
                        const count = c.hasChildren ? c.totalProductCount : (c.productCount ?? 0);
                        return `${count} product${count === 1 ? '' : 's'}${c.hasChildren ? ' total' : ''}`;
                      }}
                      onChange={(v) => setBulkBundleCatId(v || '')}
                      emptyLabel="— Pick a category —"
                      emptyValue=""
                      placeholder="Pick a category or sub-category…"
                    />
                  </div>
                  <div style={{ flex: '0 1 185px', minWidth: 150 }}>
                    <Input
                      value={bulkBundleSlot}
                      onChange={(e) => setBulkBundleSlot(e.target.value)}
                      placeholder="Group label (optional)"
                      aria-label="Choice group label for added category products"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={addBundleComponentsByCategory}
                    disabled={!bulkBundleCatId}
                  >
                    + Add Category
                  </Button>
                </div>
              </div>

              {bundleItems.length === 0 ? (
                <div className="muted" style={{ padding: '20px 16px', textAlign: 'center', border: '1px dashed var(--line)', borderRadius: 8 }}>
                  No components added yet. Pick 2 or more products above to build this Bundle / Kit.
                </div>
              ) : (
                <div className="lib-table-wrap">
                  <datalist id="bundle-slot-suggestions">
                    {Array.from(new Set(bundleItems.map((b) => String(b.slotName || '').trim()).filter(Boolean))).map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                  <table className="lib-table">
                    <thead>
                      <tr>
                        <th>Component</th>
                        <th style={{ width: 96 }}>Stock</th>
                        <th style={{ width: 105 }}>Qty per Set</th>
                        <th style={{ width: 320 }}>Included Mode &amp; Choice Group</th>
                        <th style={{ width: 44 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {bundleItems.map((row) => {
                        const live = productsById.get(row.componentProductId);
                        const sku = live?.sku ?? row.componentSku ?? '';
                        const name = live?.name ?? row.componentName ?? sku;
                        const stock = Number(live?.stockQty ?? row.componentStockQty ?? 0) || 0;
                        const existingSlots = Array.from(
                          new Set(bundleItems.map((b) => String(b.slotName || '').trim()).filter(Boolean)),
                        );
                        const isChoice = Boolean(String(row.slotName || '').trim()) || choiceModeIds.has(row.componentProductId);
                        return (
                          <tr key={row.componentProductId}>
                            <td>
                              <div style={{ fontWeight: 500 }}>{name || sku}</div>
                              {sku && name !== sku ? <div className="muted" style={{ fontSize: 12 }}>{sku}</div> : null}
                            </td>
                            <td>
                              <Badge tone={stock > 0 ? 'emerald' : 'amber'}>
                                {stock.toLocaleString()}
                              </Badge>
                            </td>
                            <td>
                              <Input
                                type="number"
                                min="0.01"
                                step="1"
                                aria-label={`Quantity per set for ${name || sku}`}
                                value={row.qtyPerBundle}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  updateBundleRow(row.componentProductId, {
                                    qtyPerBundle: raw === '' ? '' : Math.max(0.01, Number(raw) || 1),
                                  });
                                }}
                                onBlur={() => {
                                  if (!row.qtyPerBundle || Number(row.qtyPerBundle) <= 0) {
                                    updateBundleRow(row.componentProductId, { qtyPerBundle: 1 });
                                  }
                                }}
                              />
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div className="segments" style={{ flexShrink: 0 }} role="group" aria-label={`Slot type for ${name || sku}`}>
                                  <button
                                    type="button"
                                    className={`segment${!isChoice ? ' is-active' : ''}`}
                                    aria-pressed={!isChoice}
                                    onClick={() => {
                                      setChoiceModeIds((prev) => {
                                        const next = new Set(prev);
                                        next.delete(row.componentProductId);
                                        return next;
                                      });
                                      updateBundleRow(row.componentProductId, { slotName: '' });
                                    }}
                                  >
                                    Fixed
                                  </button>
                                  <button
                                    type="button"
                                    className={`segment${isChoice ? ' is-active' : ''}`}
                                    aria-pressed={isChoice}
                                    onClick={() => {
                                      setChoiceModeIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(row.componentProductId);
                                        return next;
                                      });
                                      if (!String(row.slotName || '').trim()) {
                                        updateBundleRow(row.componentProductId, {
                                          slotName: existingSlots[0] || 'Option 1',
                                        });
                                      }
                                    }}
                                  >
                                    Choice
                                  </button>
                                </div>
                                {isChoice ? (
                                  <Input
                                    list="bundle-slot-suggestions"
                                    value={row.slotName ?? ''}
                                    aria-label={`Choice group label for ${name || sku}`}
                                    placeholder="Group label (e.g. Outlet, Color)"
                                    onChange={(e) => updateBundleRow(row.componentProductId, { slotName: e.target.value })}
                                    onBlur={() => {
                                      const cleaned = String(row.slotName ?? '').trim();
                                      if (!cleaned) {
                                        setChoiceModeIds((prev) => {
                                          const next = new Set(prev);
                                          next.delete(row.componentProductId);
                                          return next;
                                        });
                                        updateBundleRow(row.componentProductId, { slotName: '' });
                                      }
                                    }}
                                    style={{ minWidth: 0, flex: 1 }}
                                  />
                                ) : (
                                  <span className="muted" style={{ fontSize: 12 }}>Always included</span>
                                )}
                              </div>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Remove ${name || sku}`}
                                title="Remove component"
                                onClick={() => removeBundleRow(row.componentProductId)}
                              >
                                ×
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {bundleItems.length > 0 ? (() => {
                const fixedRows = [];
                const choiceGroups = new Map();
                for (const row of bundleItems) {
                  const slot = String(row.slotName || '').trim();
                  const live = productsById.get(row.componentProductId);
                  const label = live?.name || row.componentName || live?.sku || row.componentSku || 'Item';
                  const qty = Number(row.qtyPerBundle) || 1;
                  if (!slot) {
                    fixedRows.push({ key: row.componentProductId, qty, label });
                  } else {
                    if (!choiceGroups.has(slot)) choiceGroups.set(slot, []);
                    choiceGroups.get(slot).push({ qty, label });
                  }
                }
                return (
                  <div
                    style={{
                      border: '1px solid var(--c-border)',
                      borderRadius: 8,
                      padding: '10px 14px',
                      background: 'var(--c-surface)',
                    }}
                  >
                    <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                      Live Invoice &amp; Cashier Preview (Shown on Sales &amp; Printout)
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                      <span>{form.name || form.sku || 'This Bundle / Kit'}</span>
                      <Badge tone="sky">KIT</Badge>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 14, fontSize: 12 }}>
                      {fixedRows.map((f) => (
                        <div key={f.key}>
                          <span className="muted">↳</span> <strong>{f.qty} ×</strong> {f.label} <span className="muted">(Fixed — always included)</span>
                        </div>
                      ))}
                      {Array.from(choiceGroups.entries()).map(([slot, opts]) => {
                        const previewNames = opts.slice(0, 3).map((o) => o.label).join(', ');
                        const moreCount = opts.length - 3;
                        return (
                          <div key={slot} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="muted">↳ {slot}:</span>
                            <Badge tone={opts.length >= 2 ? 'emerald' : 'amber'}>
                              {opts.length >= 2 ? `Dropdown · Pick 1 of ${opts.length}` : 'Only 1 option — add another with this label to swap'}
                            </Badge>
                            <span className="muted">
                              ({previewNames}{moreCount > 0 ? `, +${moreCount} more` : ''})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })() : null}
            </div>
          </div>
        ) : null}

        <div hidden={effectiveTab !== 'pricing'}>
          <div className="form-grid product-editor__grid">
            <Field label="Retail price">
              {({ id }) => (
                <div className="price-row">
                  <Input id={id} {...numberField({ step: 0.01, min: 0 })} value={form.priceRetail} onChange={setField('priceRetail')} placeholder="0.00" />
                  <Select
                    value={form.priceRetailCurrency || 'USD'}
                    onChange={(e) => setForm((f) => ({ ...f, priceRetailCurrency: e.target.value }))}
                    aria-label="Retail price currency"
                    style={{ width: 118 }}
                  >
                    {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{`${c.symbol} ${c.code}`}</option>)}
                  </Select>
                </div>
              )}
            </Field>

            <Field label="Wholesale price">
              {({ id }) => (
                <div className="price-row">
                  <Input id={id} {...numberField({ step: 0.01, min: 0 })} value={form.priceWholesale} onChange={setField('priceWholesale')} placeholder="0.00" />
                  <Select
                    value={form.priceWholesaleCurrency || 'USD'}
                    onChange={(e) => setForm((f) => ({ ...f, priceWholesaleCurrency: e.target.value }))}
                    aria-label="Wholesale price currency"
                    style={{ width: 118 }}
                  >
                    {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{`${c.symbol} ${c.code}`}</option>)}
                  </Select>
                </div>
              )}
            </Field>

            {priceGroups.map((g) => {
              const cur = form.prices?.[g.key] ?? { amount: '', currency: 'USD' };
              return (
                <Field key={g.key} label={g.label}>
                  {({ id }) => (
                    <div className="price-row">
                      <Input
                        id={id}
                        {...numberField({ step: 0.01, min: 0 })}
                        value={cur.amount ?? ''}
                        placeholder="0.00"
                        onChange={(e) => setForm((f) => ({
                          ...f,
                          prices: { ...(f.prices ?? {}), [g.key]: { ...(f.prices?.[g.key] ?? {}), amount: e.target.value } },
                        }))}
                      />
                      <Select
                        value={cur.currency || 'USD'}
                        onChange={(e) => setForm((f) => ({
                          ...f,
                          prices: { ...(f.prices ?? {}), [g.key]: { ...(f.prices?.[g.key] ?? {}), currency: e.target.value } },
                        }))}
                        aria-label={`${g.label} currency`}
                        style={{ width: 118 }}
                      >
                        {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{`${c.symbol} ${c.code}`}</option>)}
                      </Select>
                    </div>
                  )}
                </Field>
              );
            })}

            <Field label="Tax rate" hint="Stored as entered">
              {({ id }) => <Input id={id} value={form.taxRate} onChange={setField('taxRate')} placeholder="e.g. 10%" />}
            </Field>
          </div>
        </div>

        <div hidden={effectiveTab !== 'logistics'}>
          {form.productType === 'service' ? (
            <div className="settings-note" role="note">
              <strong>Services do not track physical inventory.</strong> Stock levels, carton dimensions, and reorder points are not used for service items.
            </div>
          ) : (
            <div className="form-grid product-editor__grid">
              <Field label="Country of origin">
                {({ id }) => pickList(id, {
                  kind: 'country',
                  value: form.countryOfOrigin,
                  onPick: (v) => setForm((f) => ({ ...f, countryOfOrigin: v })),
                  emptyLabel: '— None —',
                  placeholder: 'Pick a country',
                })}
              </Field>

              <Field label="Expiry date">
                {({ id }) => <Input id={id} type="date" value={form.expiryDate} onChange={setField('expiryDate')} />}
              </Field>

              <Field label="Default supplier">
                {({ id }) => inlineCreateField('supplier') ?? (
                  <div className="field__row">
                    <SearchableSelect
                      id={id}
                      value={form.supplierId || ''}
                      options={suppliers}
                      getLabel={(s) => s.name}
                      getValue={(s) => s.id}
                      getSecondary={(s) => (s.status === 'archived' ? 'archived' : null)}
                      onChange={(v) => setForm((f) => ({ ...f, supplierId: v }))}
                      emptyLabel="— none —"
                      emptyValue=""
                      placeholder="Pick a supplier"
                    />
                    <button type="button" className="field__inline-btn" onClick={() => setInlineCreate({ kind: 'supplier', name: '' })} title="Create new supplier" aria-label="Create new supplier">
                      +
                    </button>
                  </div>
                )}
              </Field>

              <Field label="Supplier SKU" hint="The supplier's own item code">
                {({ id }) => <Input id={id} value={form.supplierSku} onChange={setField('supplierSku')} />}
              </Field>

              <Field label="HS code" hint="Customs tariff code">
                {({ id }) => <Input id={id} value={form.hsCode} onChange={setField('hsCode')} placeholder="e.g. 6907.21" />}
              </Field>

              <Field label="Units per carton">
                {({ id }) => <Input id={id} {...numberField({ step: 1, min: 0, allowDecimal: false })} value={form.cartonQty} onChange={setField('cartonQty')} />}
              </Field>

              <Field label="Carton W (cm)">
                {({ id }) => <Input id={id} {...numberField({ step: 0.1, min: 0 })} value={form.cartonWCm} onChange={setField('cartonWCm')} />}
              </Field>

              <Field label="Carton H (cm)">
                {({ id }) => <Input id={id} {...numberField({ step: 0.1, min: 0 })} value={form.cartonHCm} onChange={setField('cartonHCm')} />}
              </Field>

              <Field label="Carton D (cm)">
                {({ id }) => <Input id={id} {...numberField({ step: 0.1, min: 0 })} value={form.cartonDCm} onChange={setField('cartonDCm')} />}
              </Field>

              <Field label="Weight per unit (kg)">
                {({ id }) => <Input id={id} {...numberField({ step: 0.001, min: 0 })} value={form.weightPerUnitKg} onChange={setField('weightPerUnitKg')} />}
              </Field>

              <Field label="Reorder point">
                {({ id }) => <Input id={id} value={form.reorderPoint} onChange={setField('reorderPoint')} />}
              </Field>

              <Field label="Reorder quantity">
                {({ id }) => <Input id={id} value={form.reorderQuantity} onChange={setField('reorderQuantity')} />}
              </Field>

              {form.productType === 'bundle' ? (
                <Field label="Stock on hand" hint="Calculated live from component stock in the Bundle / Kit tab.">
                  <Input value={`${bundleSummary.buildableSets.toLocaleString()} buildable sets`} disabled />
                </Field>
              ) : (
                <Field label="Stock on hand" hint="How many you have now. Leave blank if you don't count it.">
                  {({ id }) => <Input id={id} {...numberField({ step: 1, min: 0 })} value={form.stockQty} onChange={setField('stockQty')} placeholder="e.g. 24" />}
                </Field>
              )}

              <Field label="Variant attributes">
                {({ id }) => <Input id={id} value={form.variantAttributes} onChange={setField('variantAttributes')} placeholder="Color: Red, Size: M" />}
              </Field>
            </div>
          )}
        </div>

        <div hidden={effectiveTab !== 'images'}>
          <div className="product-editor__images">
            <div className="image-grid__header">
              <span className="field__label">
                Images <span className="image-grid__count">
                  {images.length} / {MAX_IMAGES}
                  {(() => {
                    const totalSize = images.reduce((s, im) => s + (im.fileSize || 0), 0);
                    return totalSize > 0 ? ` · ${fmtBytes(totalSize)}` : '';
                  })()}
                </span>
              </span>
              {activeProductId && images.length > 0 ? (
                <div className="copy-menu" data-copy-menu>
                  <Button
                    onClick={() => setCopyMenuOpen((v) => !v)}
                    disabled={copyingImages}
                    title="Save copies of these images to a folder"
                    aria-expanded={copyMenuOpen}
                    aria-haspopup="menu"
                  >
                    {copyingImages ? 'Copying…' : 'Copy ▾'}
                  </Button>
                  {copyMenuOpen ? (
                    <div className="copy-menu__panel" data-copy-menu role="menu">
                      <button
                        type="button"
                        className="copy-menu__item"
                        role="menuitem"
                        onClick={() => handleCopyImagesToFolder('main')}
                        disabled={copyingImages}
                      >
                        <span className="copy-menu__label">Save main image to folder…</span>
                        <span className="copy-menu__hint">The first image only</span>
                      </button>
                      <button
                        type="button"
                        className="copy-menu__item"
                        role="menuitem"
                        onClick={() => handleCopyImagesToFolder('all')}
                        disabled={copyingImages}
                      >
                        <span className="copy-menu__label">Save all {images.length} images to folder…</span>
                        <span className="copy-menu__hint">Named {(form.sku || 'product').replace(/[^A-Za-z0-9._-]+/g, '-')}-001, -002, …</span>
                      </button>
                      <div className="copy-menu__sep" aria-hidden />
                      <button
                        type="button"
                        className="copy-menu__item"
                        role="menuitem"
                        onClick={() => {
                          selectAllImages();
                          setCopyMenuOpen(false);
                        }}
                        disabled={copyingImages}
                      >
                        <span className="copy-menu__label">Select all for multi-action</span>
                        <span className="copy-menu__hint">Tick boxes appear on each image — then Copy, Drag or Remove from the strip</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <Button onClick={handleProcess} disabled={!activeProductId} title="Open this product in Image Workspace, AI Studio, or Overlay Studio">
                Open in Studio…
              </Button>
              <Button onClick={handleAddImage} disabled={!activeProductId || images.length >= MAX_IMAGES || importingImages}>
                {importingImages ? 'Adding…' : '+ Add image'}
              </Button>
            </div>
            <p className="field__hint">
              {activeProductId
                ? 'Paste (⌘V) or drop photos here. The same photo is skipped automatically.'
                : 'Save the product first, then add images.'}
            </p>
            {selectedImageIds.size > 0 ? (
              <div className="image-select-bar">
                <span className="image-select-bar__count">
                  {selectedImageIds.size} selected
                </span>
                <Button
                  onClick={() => handleCopyImagesToFolder('selected')}
                  disabled={copyingImages}
                >
                  {copyingImages ? 'Copying…' : 'Copy to folder…'}
                </Button>
                <button
                  type="button"
                  className={`image-select-bar__drag${draggingPrep ? ' is-prepping' : ''}`}
                  draggable
                  onDragStart={(e) => handleDragOutStart(e, 'selected')}
                  onClick={(e) => e.preventDefault()}
                  title={appMode === 'client'
                    ? 'Click and drag onto any drop target — files download from the server on demand'
                    : 'Click and drag to copy these files to Finder, Mail, Slack, or any drop target'}
                >
                  {draggingPrep
                    ? `Preparing ${selectedImageIds.size}…`
                    : `⤴ Drag ${selectedImageIds.size}`}
                </button>
                <Button variant="danger" onClick={handleRemoveSelected} disabled={copyingImages}>
                  Remove selected…
                </Button>
                <Button variant="ghost" onClick={clearImageSelection}>Clear</Button>
              </div>
            ) : null}
            {images.length === 0 ? (
              <div className="image-grid__empty">No images yet.</div>
            ) : (
              <div className="image-grid">
                {images.map((img, i) => (
                  <ImageTile
                    key={img.id ?? img.filepath}
                    image={img}
                    index={i}
                    total={images.length}
                    onSetMain={() => handleSetMain(img.filepath)}
                    onMoveLeft={() => handleReorder(img.filepath, -1)}
                    onMoveRight={() => handleReorder(img.filepath, 1)}
                    onRemove={() => handleRemoveImage(img.filepath)}
                    onPreview={onPreview ? () => onPreview(i) : null}
                    onReframe={() => setReframeTarget(img)}
                    selected={selectedImageIds.has(img.id)}
                    onToggleSelected={() => toggleImageSelected(img.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <div hidden={effectiveTab !== 'barcodes'}>
          <div className="form-grid product-editor__grid">
            <Field label="Barcode" hint={barcodeConflict() ? undefined : barcodeHint()} error={barcodeConflict() ? barcodeHint() : undefined}>
              {({ id }) => <Input id={id} value={form.barcode} onChange={setField('barcode')} inputMode="numeric" />}
            </Field>

            <Field label="Secondary code" hint="Supplier code or alt SKU">
              {({ id }) => <Input id={id} value={form.secondaryCode} onChange={setField('secondaryCode')} />}
            </Field>

            <div className="field field--full barcode-builder">
              <div className="barcode-builder__head">
                <span className="field__label">Barcode builder</span>
                <span className="field__hint" style={{ marginTop: 0 }}>
                  Make a number with a valid check digit that no product uses yet, or type your own above.
                </span>
              </div>
              <div className="barcode-builder__controls">
                <Field label="Format">
                  {({ id }) => (
                    <Select id={id} value={barcodeFormat} onChange={(e) => setBarcodeFormat(e.target.value)}>
                      {BARCODE_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </Select>
                  )}
                </Field>
                {barcodeFormat !== 'code128' ? (
                  <Field label="Country prefix">
                    {({ id }) => (
                      <Select id={id} value={barcodePrefix} onChange={(e) => setBarcodePrefix(e.target.value)}>
                        {GS1_PREFIXES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                        <option value="custom">Custom…</option>
                      </Select>
                    )}
                  </Field>
                ) : null}
                {(barcodeFormat === 'code128' || barcodePrefix === 'custom') ? (
                  <Field label="Prefix digits" hint="Optional. Digits the code should start with.">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={barcodeCustomPrefix}
                        inputMode="numeric"
                        onChange={(e) => setBarcodeCustomPrefix(e.target.value.replace(/\D/g, ''))}
                        placeholder="e.g. 884"
                      />
                    )}
                  </Field>
                ) : null}
              </div>
              <div className="barcode-builder__actions">
                <Button variant="primary" onClick={handleGenerateBarcode}>Generate unused barcode</Button>
                {barcodePreview ? (
                  <img className="barcode-builder__preview" src={barcodePreview} alt="Barcode preview" />
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {!isCreate && activeProductId ? (
          <div hidden={effectiveTab !== 'labels'}>
            <ProductLabelsTab
              productId={activeProductId}
              companyId={activeCompanyId}
              productSnapshot={product}
              brand={brands.find((b) => b.id === (form.brandId || product?.brandId)) || null}
              defaultTemplateId={form.defaultLabelTemplateId || null}
              onPinDefaultTemplate={handlePinLabelTemplate}
              onHistoryCountChange={setLabelHistoryCount}
            />
          </div>
        ) : null}

        <div hidden={effectiveTab !== 'custom'}>
          <div className="product-editor__custom">
            <p className="field__hint">
              Free-form fields stored per product and included in the export workbook. Add any name and value.
            </p>
            {customEntries.length === 0 ? (
              <p className="muted">No custom fields yet.</p>
            ) : (
              <div className="custom-fields">
                {customEntries.map(([key, value]) => (
                  <div className="custom-fields__row" key={key}>
                    <span className="custom-fields__key">{key}</span>
                    <Input
                      value={value ?? ''}
                      onChange={(e) => setCustomField(key, e.target.value)}
                      aria-label={`Value for ${key}`}
                    />
                    <Button size="sm" variant="ghost" onClick={() => removeCustomField(key)} aria-label={`Remove ${key}`}>Remove</Button>
                  </div>
                ))}
              </div>
            )}
            <div className="custom-fields__add">
              <Input
                value={newCustomKey}
                onChange={(e) => setNewCustomKey(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomField(); } }}
                placeholder="New field name"
                aria-label="New custom field name"
              />
              <Button onClick={addCustomField} disabled={!newCustomKey.trim()}>+ Add field</Button>
            </div>
          </div>
        </div>
      </div>

      {!isCreate && product?.updatedAt ? (
        <div className="product-editor__foot">
          <Attribution updatedAt={product.updatedAt} updatedByUserId={product.updatedByUserId} />
        </div>
      ) : null}

      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entityType="product"
        entityId={activeProductId}
        title={`History — ${form.sku || 'product'}`}
      />

      <ReframeModal
        open={!!reframeTarget}
        productId={activeProductId}
        image={reframeTarget}
        onClose={() => setReframeTarget(null)}
        onSaved={() => {
          if (activeProductId) {
            const gen = selectionGen.current;
            window.api.images.listByProduct(activeProductId)
              .then((rows) => { if (gen === selectionGen.current) setImages(rows); })
              .catch(() => {});
          }
        }}
      />
    </div>
  );
});
function ImageTile({ image, index, total, onSetMain, onMoveLeft, onMoveRight, onRemove, onPreview, onReframe, selected, onToggleSelected }) {
  // v0.22.9: cache-bust strictly. Order of preference for the
  // version stamp:
  //   1. image.contentHash — content-addressed, definitive.
  //   2. image.id          — row-addressed, stable per row identity.
  //   3. image.filepath    — last resort, BROKEN by itself because
  //                          renumberFiles recycles paths across rows
  //                          (the row that used to be at /004 now
  //                          lives at /003 after a delete).
  //
  // v0.22.8 used (1) || (3), which broke for legacy rows that
  // predate the content_hash column backfill from v0.10.x — their
  // contentHash is null, the fallback to filepath defeats the
  // cache bust, and the user still sees stale pixels after delete.
  // v0.22.9 inserts row id between content hash and filepath: id
  // differs between the deleted row and the surviving row that
  // takes its filepath slot, so the URL ?v=<id> definitively
  // changes even without a content hash.
  // Side-panel tiles are ~100 px squares: the 320 tier, never the full photo.
  const src = appImageSrc(image.filepath, image.contentHash || image.id || image.filepath, { w: 320 });
  const isMain = index === 0;
  // v0.26.13: thumb is now clickable to open the Lightbox. We wrap the
  // <img> in a transparent button so it gets keyboard focus + an ARIA
  // role for free. The existing controls (Set as main / Remove / arrows)
  // are siblings outside this button so their own clicks aren't shadowed
  // — no stopPropagation gymnastics needed.
  return (
    <div className={`image-tile${isMain ? ' is-main' : ''}${selected ? ' is-selected' : ''}`}>
      {/* v0.49.39: per-image multi-select checkbox. Sits top-LEFT so
          it doesn't overlap the existing X remove (top-right) or the
          Reframe button. Visible on hover OR when ANY image on the
          product is selected (so the rest of the grid shows their
          empty boxes too — Mac Finder pattern: once selection mode
          starts, all targets become tickable). */}
      {onToggleSelected ? (
        <label
          className="image-tile__check"
          onClick={(e) => e.stopPropagation()}
          title="Select for multi-action (Copy, Drag or Remove)"
          aria-label={`Select image #${index + 1}`}
        >
          <input
            type="checkbox"
            checked={!!selected}
            onChange={onToggleSelected}
          />
          <span className="image-tile__check-box" aria-hidden />
        </label>
      ) : null}
      {onPreview ? (
        <button
          type="button"
          className="image-tile__preview-btn"
          onClick={onPreview}
          aria-label={`Preview image #${index + 1} full size`}
          title="Click to preview"
        >
          <ConnImg src={src} alt="" loading="lazy" draggable={false} />
        </button>
      ) : (
        <ConnImg src={src} alt="" loading="lazy" draggable={false} />
      )}
      {isMain ? <span className="image-tile__badge">Main</span> : (
        <button type="button" className="image-tile__set-main" onClick={onSetMain}>
          Set as main
        </button>
      )}
      <button
        type="button"
        className="image-tile__remove"
        aria-label={`Remove ${isMain ? 'main ' : ''}image ${index + 1}`}
        title={`Remove ${isMain ? 'main ' : ''}image ${index + 1}`}
        onClick={onRemove}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {onReframe ? (
        <button
          type="button"
          className="image-tile__reframe"
          onClick={onReframe}
          title="Reframe — shrink this image within its frame and fill the margin"
        >Reframe</button>
      ) : null}
      <div className="image-tile__nav">
        <button
          type="button"
          className="image-tile__nav-btn"
          onClick={onMoveLeft}
          disabled={index === 0}
          aria-label="Move earlier"
        >←</button>
        <span className="image-tile__pos">
          #{index + 1}{image.fileSize ? <span className="image-tile__size"> · {fmtBytes(image.fileSize)}</span> : null}
        </span>
        <button
          type="button"
          className="image-tile__nav-btn"
          onClick={onMoveRight}
          disabled={index === total - 1}
          aria-label="Move later"
        >→</button>
      </div>
    </div>
  );
}
