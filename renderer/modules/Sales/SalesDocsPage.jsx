import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select, Textarea } from '../../components/ui.jsx';
import { CustomerPicker, ProductPicker } from '../../components/EntityPickers.jsx';
import { SearchableSelect } from '../../components/SearchableSelect.jsx';
import { HistoryModal } from '../../components/HistoryModal.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { DailySalesChecklistModal, extractSalesperson } from './DailySalesChecklistModal.jsx';
import { BulkExcelImportModal } from '../../components/BulkExcelImportModal.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { formatDate } from '../../lib/format.js';
import { computeLoyaltyEarned } from '../../lib/loyaltyMath.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

const CONFIG = {
  invoice: {
    title: 'Invoice Sales',
    subtitle: 'Formal customer invoices, payment status, and printable records.',
    createLabel: '+ New Invoice',
    composerTitle: 'New Invoice',
    dateLabel: 'Invoice Date',
    statuses: ['unpaid', 'partial', 'paid', 'void'],
  },
  quotation: {
    title: 'Quotations',
    subtitle: 'Prepare customer price quotes and convert accepted ones into Sales Orders or Invoices.',
    createLabel: '+ New Quotation',
    composerTitle: 'New Quotation',
    dateLabel: 'Quotation Date',
    statuses: ['draft', 'sent', 'accepted', 'converted', 'expired'],
  },
  order: {
    title: 'Sales Orders',
    subtitle: 'Confirmed customer orders ready for Pick & Pack, Delivery, or Invoicing.',
    createLabel: '+ New Sales Order',
    composerTitle: 'New Sales Order',
    dateLabel: 'Order Date',
    statuses: ['open', 'packing', 'fulfilled', 'cancelled'],
  },
  return: {
    title: 'Sales Returns',
    subtitle: 'Track returned merchandise, refunds, and optional stock restocking.',
    createLabel: '+ New Return',
    composerTitle: 'New Sales Return',
    dateLabel: 'Return Date',
    statuses: ['completed', 'void'],
  },
  delivery: {
    title: 'Delivery Orders',
    subtitle: 'Dispatch and track customer deliveries from warehouse to site.',
    createLabel: '+ New Delivery',
    composerTitle: 'New Delivery Order',
    dateLabel: 'Delivery Date',
    statuses: ['pending', 'dispatched', 'delivered', 'cancelled'],
  },
};

const PAYMENT_TERM_PRESETS = [
  'Cash on Delivery',
  '50% Deposit / 50% on Delivery',
  '30% Deposit / 70% before Delivery',
  'Net 7 Days',
  'Net 15 Days',
  'Net 30 Days',
  '100% Prepayment',
  'Custom',
];

const VALIDITY_PRESETS = [3, 7, 14, 30];

const DOC_TYPE_TABS = [
  { id: 'all', label: 'All Types' },
  { id: 'invoice', label: 'Invoices' },
  { id: 'pos', label: 'POS Sales' },
  { id: 'quotation', label: 'Quotations' },
  { id: 'order', label: 'Sales Orders' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'return', label: 'Returns' },
];

const DOC_TYPE_BADGE = {
  invoice: 'Invoice',
  pos: 'POS',
  quotation: 'Quote',
  order: 'Order',
  delivery: 'Delivery',
  return: 'Return',
};

const ALL_STATUSES = [
  'unpaid', 'partial', 'paid', 'draft', 'sent', 'accepted', 'converted', 'expired',
  'open', 'packing', 'fulfilled', 'pending', 'dispatched', 'delivered', 'completed', 'cancelled', 'void',
];

const FILTER_META = {
  search: { id: 'search', label: 'Search' },
  status: { id: 'status', label: 'Status' },
  salesperson: { id: 'salesperson', label: 'Salesperson' },
  createdBy: { id: 'createdBy', label: 'Created By' },
  date: { id: 'date', label: 'Date Range' },
  sort: { id: 'sort', label: 'Sort' },
};

const DEFAULT_FILTER_ORDER = ['search', 'status', 'salesperson', 'createdBy', 'date', 'sort'];
const DEFAULT_TAB_ORDER = DOC_TYPE_TABS.map((t) => t.id);

const DATE_PRESET_OPTIONS = [
  { value: 'all', label: 'All Dates' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 Days' },
  { value: 'month', label: 'This Month' },
  { value: 'custom', label: 'Pick Date…' },
];

const SORT_BY_OPTIONS = [
  { value: 'date', label: 'Date' },
  { value: 'docType', label: 'Document Type' },
  { value: 'total', label: 'Total Amount' },
  { value: 'status', label: 'Status' },
  { value: 'customer', label: 'Customer Name' },
  { value: 'number', label: 'Doc Number' },
];

function localIsoDate(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeOrder(saved, defaults) {
  const valid = new Set(defaults);
  const out = [];
  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (valid.has(id) && !out.includes(id)) out.push(id);
    }
  }
  for (const id of defaults) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function loadSalesPrefs(companyId, docType) {
  const key = `SalesDocs.prefs.${companyId || 'default'}.${docType}`;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      activeTypeTab: DOC_TYPE_TABS.some((t) => t.id === parsed.activeTypeTab) ? parsed.activeTypeTab : docType,
      statusFilter: typeof parsed.statusFilter === 'string' ? parsed.statusFilter : '',
      salespersonFilter: typeof parsed.salespersonFilter === 'string' ? parsed.salespersonFilter : '',
      createdByFilter: typeof parsed.createdByFilter === 'string' ? parsed.createdByFilter : '',
      datePreset: typeof parsed.datePreset === 'string' ? parsed.datePreset : 'all',
      customDate: typeof parsed.customDate === 'string' ? parsed.customDate : '',
      sortBy: SORT_BY_OPTIONS.some((o) => o.value === parsed.sortBy) ? parsed.sortBy : 'date',
      sortDir: parsed.sortDir === 'asc' ? 'asc' : 'desc',
      filterOrder: normalizeOrder(parsed.filterOrder, DEFAULT_FILTER_ORDER),
      hiddenFilters: Array.isArray(parsed.hiddenFilters) ? parsed.hiddenFilters : [],
      tabOrder: normalizeOrder(parsed.tabOrder, DEFAULT_TAB_ORDER),
    };
  } catch {
    return {
      activeTypeTab: docType,
      statusFilter: '',
      salespersonFilter: '',
      createdByFilter: '',
      datePreset: 'all',
      customDate: '',
      sortBy: 'date',
      sortDir: 'desc',
      filterOrder: DEFAULT_FILTER_ORDER,
      hiddenFilters: [],
      tabOrder: DEFAULT_TAB_ORDER,
    };
  }
}

function saveSalesPrefs(companyId, docType, prefs) {
  const key = `SalesDocs.prefs.${companyId || 'default'}.${docType}`;
  try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* ignore storage failure */ }
}

function statusTone(s) {
  if (['paid', 'completed', 'delivered', 'fulfilled', 'accepted', 'converted'].includes(s)) return 'emerald';
  if (['unpaid', 'pending', 'open', 'draft', 'sent', 'packing', 'dispatched', 'partial'].includes(s)) return 'amber';
  return 'muted';
}

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function addDaysIso(baseDateStr, days) {
  const ms = Date.parse(`${baseDateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + (Number(days) || 0) * 86_400_000).toISOString().slice(0, 10);
}

function diffDaysIso(fromStr, toStr) {
  const a = Date.parse(`${fromStr}T00:00:00Z`);
  const b = Date.parse(`${toStr}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '';
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function formatBundleQty(n) {
  const v = Number(n) || 0;
  return Math.round(v * 1000) / 1000;
}

function buildInitialBundleSelections(bundleItems) {
  if (!Array.isArray(bundleItems) || bundleItems.length === 0) return [];
  const selections = [];
  const seenSlots = new Set();
  for (const item of bundleItems) {
    const slotName = String(item.slotName || '').trim();
    if (!slotName) {
      selections.push({
        componentProductId: item.componentProductId,
        sku: item.componentSku || '',
        name: item.componentName || item.componentSku || 'Component',
        qtyPerBundle: Number(item.qtyPerBundle) || 1,
        slotName: '',
      });
    } else if (!seenSlots.has(slotName)) {
      seenSlots.add(slotName);
      const slotOptions = bundleItems.filter((x) => String(x.slotName || '').trim() === slotName);
      const chosen = slotOptions.find((x) => x.isDefault) || slotOptions[0];
      if (chosen) {
        selections.push({
          componentProductId: chosen.componentProductId,
          sku: chosen.componentSku || '',
          name: chosen.componentName || chosen.componentSku || 'Component',
          qtyPerBundle: Number(chosen.qtyPerBundle) || 1,
          slotName,
        });
      }
    }
  }
  return selections;
}

function getSlotOptionsForSelection(line, sel, products) {
  const slotName = String(sel.slotName || '').trim();
  const prod = products.find((p) => p.id === line.productId);
  const allItems = Array.isArray(prod?.bundleItems) ? prod.bundleItems : [];
  const options = allItems.filter((item) => String(item.slotName || '').trim() === slotName);
  if (sel.componentProductId && !options.some((o) => o.componentProductId === sel.componentProductId)) {
    return [
      {
        componentProductId: sel.componentProductId,
        componentSku: sel.sku || '',
        componentName: sel.name || sel.sku || 'Component',
        qtyPerBundle: Number(sel.qtyPerBundle) || 1,
        slotName,
        componentStockQty: null,
      },
      ...options,
    ];
  }
  return options;
}

export function SalesDocsPage({ docType }) {
  const cfg = CONFIG[docType] || CONFIG.invoice;
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const addToast = useAppStore((s) => s.addToast);
  const setActiveModule = useAppStore((s) => s.setActiveModule);

  const activeCompany = useMemo(
    () => (Array.isArray(companies) ? companies.find((c) => c.id === activeCompanyId) || null : null),
    [companies, activeCompanyId],
  );

  const [docs, setDocs] = useState([]);
  const [products, setProducts] = useState([]);
  const [branches, setBranches] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [loyaltySettings, setLoyaltySettings] = useState(null);
  const [selectedCustomerObj, setSelectedCustomerObj] = useState(null);
  const [search, setSearch] = useState('');
  const [prefs, setPrefs] = useState(() => loadSalesPrefs(activeCompanyId, docType));
  const [prefsLoadedKey, setPrefsLoadedKey] = useState(() => `${activeCompanyId || 'default'}:${docType}`);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  // Sync prefs when user switches company or sidebar docType page
  useEffect(() => {
    const k = `${activeCompanyId || 'default'}:${docType}`;
    setPrefs(loadSalesPrefs(activeCompanyId, docType));
    setPrefsLoadedKey(k);
  }, [activeCompanyId, docType]);

  // Persist prefs automatically whenever user changes any filter/sort/tab/order
  useEffect(() => {
    const k = `${activeCompanyId || 'default'}:${docType}`;
    if (prefsLoadedKey !== k) return;
    saveSalesPrefs(activeCompanyId, docType, prefs);
  }, [activeCompanyId, docType, prefs, prefsLoadedKey]);

  const patchPrefs = useCallback((patch) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const {
    activeTypeTab,
    statusFilter,
    salespersonFilter,
    createdByFilter,
    datePreset,
    customDate,
    sortBy,
    sortDir,
    filterOrder,
    hiddenFilters,
    tabOrder,
  } = prefs;

  const [createOpen, setCreateOpen] = useState(false);
  const [editingDocId, setEditingDocId] = useState(null);
  const [editingDocNumber, setEditingDocNumber] = useState('');
  const [detailDoc, setDetailDoc] = useState(null);
  const [detailPayments, setDetailPayments] = useState([]);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('aba');
  const [payRef, setPayRef] = useState('');
  const [historyDoc, setHistoryDoc] = useState(null);
  const [printDoc, setPrintDoc] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  // Full-page composer state
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [branchId, setBranchId] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [sellType, setSellType] = useState('retail'); // 'retail' | 'wholesale'
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [validityDays, setValidityDays] = useState(7);
  const [validUntil, setValidUntil] = useState(() => addDaysIso(new Date().toISOString().slice(0, 10), 7));
  const [paymentTerms, setPaymentTerms] = useState('Cash on Delivery');
  const [customPaymentTerms, setCustomPaymentTerms] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [restock, setRestock] = useState(true);
  const [orderDiscountMode, setOrderDiscountMode] = useState('usd'); // 'usd' | 'pct'
  const [orderDiscountVal, setOrderDiscountVal] = useState(0);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);

  const loadDocs = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    try {
      const list = await window.api.sales.listDocs(activeCompanyId, {
        docType: activeTypeTab || docType,
      });
      setDocs(Array.isArray(list) ? list : []);
    } catch (err) {
      addToast(`Failed to load ${cfg.title.toLowerCase()}: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, activeTypeTab, docType, addToast, cfg.title]);

  useEffect(() => { loadDocs(); }, [loadDocs]);

  useEffect(() => {
    if (!activeCompanyId) return;
    window.api.products.list(activeCompanyId, {})
      .then((list) => setProducts(Array.isArray(list) ? list : []))
      .catch(() => setProducts([]));
    window.api.branches?.list?.(activeCompanyId)
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        setBranches(arr);
        if (arr.length > 0) setBranchId((cur) => cur || arr[0].id);
      })
      .catch(() => setBranches([]));
    window.api.staff?.list?.({ companyId: activeCompanyId })
      .then((list) => setStaffList(Array.isArray(list) ? list : []))
      .catch(() => setStaffList([]));
    window.api.customers?.getLoyaltySettings?.(activeCompanyId)
      .then((s) => setLoyaltySettings(s || null))
      .catch(() => setLoyaltySettings(null));
  }, [activeCompanyId]);

  useEffect(() => {
    if (!customerId) { setSelectedCustomerObj(null); return; }
    window.api.customers?.get?.(customerId)
      .then((c) => setSelectedCustomerObj(c || null))
      .catch(() => setSelectedCustomerObj(null));
  }, [customerId]);

  function openCreate() {
    const today = new Date().toISOString().slice(0, 10);
    setEditingDocId(null);
    setEditingDocNumber('');
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCustomerAddress('');
    setBranchId(branches[0]?.id || '');
    setSalesperson('');
    setSellType('retail');
    setDocDate(today);
    setValidityDays(7);
    setValidUntil(addDaysIso(today, 7));
    setPaymentTerms('Cash on Delivery');
    setCustomPaymentTerms('');
    setDeliveryDate(today);
    setRestock(true);
    setOrderDiscountMode('usd');
    setOrderDiscountVal(0);
    setNotes('');
    setLines([]);
    setCreateOpen(true);
  }

  async function openEdit(docOrId) {
    try {
      const id = typeof docOrId === 'string' ? docOrId : docOrId?.id;
      if (!id) return;
      const full = await window.api.sales.getDoc(id);
      if (!full) return;
      const createdIso = full.createdAt ? new Date(full.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
      setDetailDoc(null);
      setEditingDocId(full.id);
      setEditingDocNumber(full.docNumber || '');
      setCustomerId(full.customerId || '');
      setCustomerName(full.customerName || '');
      setCustomerPhone(full.customerPhone || '');
      setCustomerEmail('');
      setCustomerAddress(full.customerAddress || '');
      setBranchId(full.branchId || branches[0]?.id || '');
      setSalesperson('');
      setSellType('retail');
      setDocDate(createdIso);
      setValidUntil(full.validUntil || addDaysIso(createdIso, 7));
      setValidityDays(full.validUntil ? (diffDaysIso(createdIso, full.validUntil) || 7) : 7);
      setPaymentTerms('Cash on Delivery');
      setCustomPaymentTerms('');
      setDeliveryDate(full.deliveryDate || createdIso);
      setRestock(Boolean(full.restock));
      setOrderDiscountMode('usd');
      setOrderDiscountVal(Number(full.discountTotal) || 0);
      setNotes(full.notes || '');
      setLines((full.lines || []).map((l) => {
        const isFree = Number(l.unitPrice) === 0 || /\[FREE\]$/i.test(l.name || '');
        const cleanName = String(l.name || '').replace(/\s*\[FREE\]$/i, '').trim();
        const prod = products.find((p) => p.id === l.productId);
        const savedSelections = Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0
          ? l.bundleSelections
          : null;
        const isBundle = Boolean(savedSelections) || (prod?.productType === 'bundle' && Array.isArray(prod?.bundleItems) && prod.bundleItems.length > 0);
        const bundleSelections = savedSelections
          || (isBundle ? buildInitialBundleSelections(prod?.bundleItems || []) : null);
        return {
          productId: l.productId || null,
          sku: l.sku || '',
          name: cleanName || l.sku || 'Item',
          unit: l.unit || '',
          qty: Number(l.qty) || 1,
          unitPrice: isFree ? 0 : (Number(l.unitPrice) || 0),
          basePrice: isFree ? (Number(prod?.priceRetail) || 0) : (Number(l.unitPrice) || 0),
          discountMode: 'pct',
          discountVal: Number(l.discountPct) || 0,
          isFree,
          isBundle,
          bundleSelections,
        };
      }));
      setCreateOpen(true);
    } catch (err) {
      addToast(`Could not open for editing: ${err.message}`, 'error');
    }
  }

  async function requestCancelComposer() {
    const hasEdits = Boolean(customerName.trim() || customerPhone.trim() || lines.length > 0 || notes.trim());
    if (hasEdits) {
      const ok = await confirm({
        title: 'Discard unsaved changes?',
        message: 'You have unsaved entries in this form. If you leave now, everything you entered will be lost.',
        confirmLabel: 'Discard & leave',
        cancelLabel: 'Keep editing',
        danger: true,
      });
      if (!ok) return;
    }
    setCreateOpen(false);
  }

  function handleSelectValidityDays(daysVal) {
    const n = Math.max(0, Number(daysVal) || 0);
    setValidityDays(n);
    setValidUntil(addDaysIso(docDate, n));
  }

  function handleValidUntilChange(dateStr) {
    setValidUntil(dateStr);
    const d = diffDaysIso(docDate, dateStr);
    if (d !== '') setValidityDays(d);
  }

  function handleDocDateChange(dateStr) {
    setDocDate(dateStr);
    if (docType === 'quotation' && Number.isFinite(Number(validityDays))) {
      setValidUntil(addDaysIso(dateStr, Number(validityDays)));
    }
  }

  function handleSellTypeChange(nextType) {
    setSellType(nextType);
    // Re-price existing non-free lines to match Retail / Wholesale switch
    setLines((prev) => prev.map((l) => {
      if (l.isFree) return l;
      const p = products.find((x) => x.id === l.productId);
      if (!p) return l;
      const nextPrice = nextType === 'wholesale'
        ? (Number(p.priceWholesale) || Number(p.priceRetail) || 0)
        : (Number(p.priceRetail) || 0);
      return { ...l, unitPrice: nextPrice, basePrice: nextPrice };
    }));
  }

  function addProductImmediate(productId) {
    if (!productId) return;
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    const price = sellType === 'wholesale'
      ? (Number(p.priceWholesale) || Number(p.priceRetail) || 0)
      : (Number(p.priceRetail) || 0);
    const isBundle = p.productType === 'bundle' && Array.isArray(p.bundleItems) && p.bundleItems.length > 0;
    const bundleSelections = isBundle ? buildInitialBundleSelections(p.bundleItems) : null;
    const hasChoiceSlots = isBundle && p.bundleItems.some((item) => Boolean(String(item.slotName || '').trim()));
    setLines((prev) => {
      if (!hasChoiceSlots) {
        const existingIdx = prev.findIndex((x) => x.productId === p.id && x.sku === p.sku && !x.isFree);
        if (existingIdx >= 0) {
          return prev.map((x, i) => (i === existingIdx ? { ...x, qty: (Number(x.qty) || 1) + 1 } : x));
        }
      }
      return [
        ...prev,
        {
          productId: p.id,
          sku: p.sku,
          name: p.name || p.sku,
          unit: p.unit || '',
          qty: 1,
          unitPrice: price,
          basePrice: price,
          discountMode: 'pct',
          discountVal: 0,
          isFree: false,
          isBundle,
          bundleSelections,
        },
      ];
    });
  }

  function handleSwapBundleSlot(lineIdx, slotName, nextComponentProductId) {
    setLines((prev) => prev.map((line, idx) => {
      if (idx !== lineIdx || !Array.isArray(line.bundleSelections)) return line;
      const prod = products.find((p) => p.id === line.productId);
      const opt = (prod?.bundleItems || []).find(
        (item) => String(item.slotName || '').trim() === slotName && item.componentProductId === nextComponentProductId,
      );
      if (!opt) return line;
      return {
        ...line,
        bundleSelections: line.bundleSelections.map((sel) => (
          String(sel.slotName || '').trim() === slotName
            ? {
                componentProductId: opt.componentProductId,
                sku: opt.componentSku || '',
                name: opt.componentName || opt.componentSku || 'Component',
                qtyPerBundle: Number(opt.qtyPerBundle) || 1,
                slotName,
              }
            : sel
        )),
      };
    }));
  }

  function toggleFreeLine(idx, nextFree) {
    setLines((prev) => prev.map((x, i) => {
      if (i !== idx) return x;
      if (nextFree) {
        return { ...x, isFree: true, basePrice: x.unitPrice > 0 ? x.unitPrice : (x.basePrice || 0), unitPrice: 0, discountVal: 0 };
      }
      return { ...x, isFree: false, unitPrice: x.basePrice || 0 };
    }));
  }

  function lineDiscountUsd(l) {
    if (l.isFree) return 0;
    const gross = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
    const val = Math.max(0, Number(l.discountVal) || 0);
    if (l.discountMode === 'usd') return Math.min(gross, val);
    return gross * (Math.min(100, val) / 100);
  }

  const lineSubtotal = lines.reduce((s, l) => s + ((Number(l.qty) || 0) * (Number(l.unitPrice) || 0)), 0);
  const lineDiscounts = lines.reduce((s, l) => s + lineDiscountUsd(l), 0);
  const afterLineDiscounts = Math.max(0, lineSubtotal - lineDiscounts);
  const extraDiscount = orderDiscountMode === 'pct'
    ? Math.round(afterLineDiscounts * (Math.min(100, Math.max(0, Number(orderDiscountVal) || 0)) / 100) * 100) / 100
    : Math.min(afterLineDiscounts, Math.max(0, Number(orderDiscountVal) || 0));
  const grandTotal = Math.max(0, afterLineDiscounts - extraDiscount);

  async function handleSaveComposer() {
    if (!lines.length) {
      addToast('Add at least one product line first', 'error');
      return;
    }
    setSaving(true);
    try {
      const resolvedTerms = paymentTerms === 'Custom' ? customPaymentTerms.trim() : paymentTerms;
      const metaParts = [];
      if (!editingDocId) {
        if (resolvedTerms) metaParts.push(`Payment terms: ${resolvedTerms}`);
        if (sellType === 'wholesale') metaParts.push('Price tier: Wholesale');
        if (salesperson) metaParts.push(`Salesperson: ${salesperson}`);
        if (customerEmail) metaParts.push(`Email: ${customerEmail}`);
      }
      if (notes.trim()) metaParts.push(notes.trim());

      const payloadLines = lines.map((l) => {
        const gross = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
        const discUsd = lineDiscountUsd(l);
        const effectivePct = (!l.isFree && gross > 0) ? Math.min(100, (discUsd / gross) * 100) : 0;
        const bundleSelections = (l.isBundle && Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0)
          ? l.bundleSelections.map((s) => ({
              componentProductId: s.componentProductId,
              sku: s.sku || '',
              name: s.name || s.sku || '',
              qtyPerBundle: Number(s.qtyPerBundle) || 1,
              slotName: s.slotName || '',
            }))
          : null;
        return {
          productId: l.productId,
          sku: l.sku,
          name: l.isFree ? `${l.name} [FREE]` : l.name,
          unit: l.unit,
          qty: Number(l.qty) || 1,
          unitPrice: l.isFree ? 0 : (Number(l.unitPrice) || 0),
          discountPct: effectivePct,
          bundleSelections,
        };
      });

      const payload = {
        companyId: activeCompanyId,
        branchId: branchId || null,
        docType,
        customerId: customerId || null,
        customerName,
        customerPhone,
        customerAddress,
        discountTotal: extraDiscount,
        notes: metaParts.join(' · '),
        validUntil: docType === 'quotation' ? (validUntil || null) : null,
        deliveryDate: docType === 'delivery' ? (deliveryDate || null) : null,
        restock: docType === 'return' ? restock : false,
        lines: payloadLines,
      };

      if (editingDocId) {
        const updated = await window.api.sales.updateDoc(editingDocId, payload);
        setCreateOpen(false);
        setEditingDocId(null);
        setEditingDocNumber('');
        addToast(`Updated ${updated.docNumber}`, 'success');
      } else {
        const created = await window.api.sales.createDoc(payload);
        setCreateOpen(false);
        addToast(`Created ${created.docNumber}`, 'success');
      }
      loadDocs();
    } catch (err) {
      addToast(`Could not save: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(id) {
    try {
      const [full, pays] = await Promise.all([
        window.api.sales.getDoc(id),
        window.api.sales.listPayments(id).catch(() => []),
      ]);
      setDetailDoc(full);
      setDetailPayments(Array.isArray(pays) ? pays : []);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleRecordPayment() {
    if (!detailDoc) return;
    const amt = Number(payAmount);
    if (!(amt > 0)) { addToast('Enter a valid payment amount', 'error'); return; }
    try {
      const res = await window.api.sales.recordPayment({
        documentId: detailDoc.id,
        amount: amt,
        method: payMethod,
        reference: payRef,
      });
      setDetailDoc(res.doc);
      setDetailPayments((prev) => [res.payment, ...prev]);
      setPayModalOpen(false);
      setPayAmount('');
      setPayRef('');
      addToast(`Recorded payment of ${fmtUsd(amt)}`, 'success');
      loadDocs();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleStatus(doc, nextStatus) {
    try {
      const patch = { status: nextStatus };
      if (doc.docType === 'invoice' && nextStatus === 'paid') patch.paidTotal = doc.grandTotal;
      const updated = await window.api.sales.updateDoc(doc.id, patch);
      setDetailDoc(updated);
      addToast(`${updated.docNumber} marked ${nextStatus}`, 'success');
      loadDocs();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleConvert(doc, targetType, targetPage) {
    try {
      const created = await window.api.sales.convertDoc(doc.id, targetType);
      addToast(`Created ${created.docNumber} from ${doc.docNumber}`, 'success');
      setDetailDoc(null);
      loadDocs();
      if (targetPage) setActiveModule(targetPage);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleSendToPacking(doc) {
    try {
      const validLines = (doc.lines || []).filter((l) => l.productId && Number(l.qty) > 0);
      if (!validLines.length) { addToast('No linked product lines to pack', 'error'); return; }
      await window.api.orders.quickAdd({
        companyId: activeCompanyId,
        source: 'manual',
        externalRef: doc.docNumber,
        customerName: doc.customerName || 'Walk-in Customer',
        customerPhone: doc.customerPhone || '',
        customerAddress: doc.customerAddress || '',
        value: String(doc.grandTotal || ''),
        currency: 'USD',
        notes: doc.notes || '',
        lines: validLines.map((l) => ({ productId: l.productId, quantity: Math.max(1, Math.round(Number(l.qty) || 1)) })),
      });
      if (doc.docType === 'order' && doc.status === 'open') {
        await window.api.sales.updateDoc(doc.id, { status: 'packing' }).catch(() => {});
      }
      addToast(`Sent ${doc.docNumber} to Packing queue`, 'success');
      setDetailDoc(null);
      loadDocs();
      setActiveModule('orders');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDelete(doc) {
    const ok = await confirm({
      title: `Delete ${doc.docNumber}?`,
      message: 'This removes the sales document record.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await window.api.sales.deleteDoc(doc.id);
    setDetailDoc(null);
    addToast(`Deleted ${doc.docNumber}`, 'info');
    loadDocs();
  }

  async function copyQuoteText(doc) {
    const lineRows = [];
    for (const l of (doc.lines || [])) {
      lineRows.push(`• ${l.name} (${l.sku}) × ${l.qty}${l.unit ? ` ${l.unit}` : ''} = ${l.lineTotal === 0 ? 'FREE' : fmtUsd(l.lineTotal)}`);
      if (Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0) {
        for (const s of l.bundleSelections) {
          const compQty = formatBundleQty((Number(l.qty) || 1) * (Number(s.qtyPerBundle) || 1));
          lineRows.push(`  ↳ ${compQty} × ${s.name || s.sku}${s.slotName ? ` (${s.slotName})` : ''}`);
        }
      }
    }
    const rows = [
      `${doc.docNumber}${doc.customerName ? ` — ${doc.customerName}` : ''}`,
      ...lineRows,
      `Total: ${fmtUsd(doc.grandTotal)}`,
    ];
    if (doc.validUntil) rows.push(`Valid until: ${doc.validUntil}`);
    if (doc.notes) rows.push(doc.notes);
    try {
      await navigator.clipboard.writeText(rows.join('\n'));
      addToast('Copied to clipboard for Telegram / WhatsApp', 'success');
    } catch {
      addToast('Could not access clipboard', 'error');
    }
  }

  const salespersonOptions = useMemo(() => {
    const names = new Set();
    for (const s of staffList) {
      if (s?.name) names.add(String(s.name).trim());
    }
    for (const d of docs) {
      const sp = extractSalesperson(d.notes);
      if (sp) names.add(sp);
    }
    return Array.from(names).sort().map((n) => ({ value: n, label: n }));
  }, [staffList, docs]);

  const createdByOptions = useMemo(() => {
    const names = new Set();
    for (const d of docs) {
      const cb = String(d.createdByName || '').trim() || 'Owner';
      names.add(cb);
    }
    return Array.from(names).sort().map((n) => ({ value: n, label: n }));
  }, [docs]);

  const statusOptions = useMemo(() => {
    const tabStatuses = CONFIG[activeTypeTab]?.statuses || ALL_STATUSES;
    return tabStatuses.map((s) => ({
      value: s,
      label: s.charAt(0).toUpperCase() + s.slice(1),
    }));
  }, [activeTypeTab]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const todayStr = localIsoDate();
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yesterdayStr = localIsoDate(yest.getTime());
    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    const monthPrefix = todayStr.slice(0, 7);

    const matching = docs.filter((d) => {
      if (statusFilter && d.status !== statusFilter) return false;
      if (salespersonFilter && extractSalesperson(d.notes) !== salespersonFilter) return false;
      if (createdByFilter) {
        const cb = String(d.createdByName || '').trim() || 'Owner';
        if (cb !== createdByFilter) return false;
      }
      if (datePreset === 'today' && localIsoDate(d.createdAt) !== todayStr) return false;
      if (datePreset === 'yesterday' && localIsoDate(d.createdAt) !== yesterdayStr) return false;
      if (datePreset === '7d' && (Number(d.createdAt) || 0) < sevenDaysAgo) return false;
      if (datePreset === 'month' && !localIsoDate(d.createdAt).startsWith(monthPrefix)) return false;
      if (datePreset === 'custom' && customDate && localIsoDate(d.createdAt) !== customDate) return false;
      if (q) {
        const hay = `${d.docNumber || ''} ${d.customerName || ''} ${d.customerPhone || ''} ${d.notes || ''} ${d.createdByName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...matching].sort((a, b) => {
      if (sortBy === 'docType') {
        const cmp = String(a.docType || '').localeCompare(String(b.docType || ''));
        return cmp !== 0 ? cmp * dir : ((b.createdAt || 0) - (a.createdAt || 0));
      }
      if (sortBy === 'total') {
        return ((Number(a.grandTotal) || 0) - (Number(b.grandTotal) || 0)) * dir;
      }
      if (sortBy === 'status') {
        return String(a.status || '').localeCompare(String(b.status || '')) * dir;
      }
      if (sortBy === 'customer') {
        return String(a.customerName || '').localeCompare(String(b.customerName || '')) * dir;
      }
      if (sortBy === 'number') {
        return String(a.docNumber || '').localeCompare(String(b.docNumber || ''), undefined, { numeric: true }) * dir;
      }
      return ((Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)) * dir;
    });
  }, [docs, statusFilter, salespersonFilter, createdByFilter, datePreset, customDate, search, sortBy, sortDir]);

  const orderedTabs = useMemo(
    () => normalizeOrder(tabOrder, DEFAULT_TAB_ORDER).map((id) => DOC_TYPE_TABS.find((t) => t.id === id)).filter(Boolean),
    [tabOrder],
  );

  const moveItemInList = useCallback((list, id, delta) => {
    const idx = list.indexOf(id);
    if (idx < 0) return list;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= list.length) return list;
    const copy = [...list];
    const [picked] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, picked);
    return copy;
  }, []);

  if (!activeCompanyId) {
    return (
      <div className="page">
        <PageHeader title={cfg.title} />
        <NoCompanyState purpose={`manage ${cfg.title.toLowerCase()}`} />
      </div>
    );
  }

  /* ─── Full-Page ERP Document Composer (replaces cramped modal) ──── */
  if (createOpen) {
    return (
      <div className="page">
        <PageHeader
          title={editingDocId ? `Edit ${editingDocNumber}` : cfg.composerTitle}
          subtitle="Pick a customer, set warehouse & terms, and search products to add line items."
          actions={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setImportOpen(true)}>Import Excel / CSV</Button>
              <Button variant="ghost" onClick={requestCancelComposer}>← Back to {cfg.title}</Button>
            </div>
          }
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 290px', gap: 16, alignItems: 'start' }}>
          {/* Main Left Composer Card */}
          <div className="dash-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              <label className="field">
                <span className="field__label">Customer / Member</span>
                <CustomerPicker
                  companyId={activeCompanyId}
                  value={customerId}
                  onSelect={(c) => {
                    setCustomerId(c?.id || '');
                    setCustomerName(c?.name || '');
                    setCustomerPhone(c?.phone || '');
                    setCustomerEmail(c?.email || '');
                    if (c?.address) setCustomerAddress(c.address);
                    if (c?.paymentTermsDays > 0) {
                      const match = `Net ${c.paymentTermsDays} Days`;
                      if (PAYMENT_TERM_PRESETS.includes(match)) setPaymentTerms(match);
                      else { setPaymentTerms('Custom'); setCustomPaymentTerms(match); }
                    }
                  }}
                />
              </label>
              <label className="field">
                <span className="field__label">Customer Name</span>
                <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in or customer name" />
              </label>
              <label className="field">
                <span className="field__label">Phone</span>
                <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="012 345 678" />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              <label className="field">
                <span className="field__label">Warehouse</span>
                <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Default warehouse</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </label>
              <label className="field">
                <span className="field__label">Email</span>
                <Input value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Optional email" />
              </label>
              <label className="field">
                <span className="field__label">Salesperson</span>
                <Select value={salesperson} onChange={(e) => setSalesperson(e.target.value)}>
                  <option value="">Unassigned</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.fullName || st.name}>{st.fullName || st.name}</option>
                  ))}
                </Select>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, alignItems: 'end' }}>
              <div className="field">
                <span className="field__label">Sell type</span>
                <div className="segments" role="group" aria-label="Sell type">
                  <button type="button" className={`segment${sellType === 'retail' ? ' is-active' : ''}`} onClick={() => handleSellTypeChange('retail')}>
                    Retail
                  </button>
                  <button type="button" className={`segment${sellType === 'wholesale' ? ' is-active' : ''}`} onClick={() => handleSellTypeChange('wholesale')}>
                    Wholesale
                  </button>
                </div>
              </div>

              <label className="field">
                <span className="field__label">{cfg.dateLabel}</span>
                <Input type="date" value={docDate} onChange={(e) => handleDocDateChange(e.target.value)} />
              </label>

              <label className="field">
                <span className="field__label">Payment Terms</span>
                <Select value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)}>
                  {PAYMENT_TERM_PRESETS.map((pt) => <option key={pt} value={pt}>{pt}</option>)}
                </Select>
              </label>
            </div>

            {paymentTerms === 'Custom' ? (
              <label className="field">
                <span className="field__label">Custom Payment Terms</span>
                <Input value={customPaymentTerms} onChange={(e) => setCustomPaymentTerms(e.target.value)} placeholder="e.g. 40% upon order, 60% after installation" />
              </label>
            ) : null}

            {docType === 'quotation' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) 100px minmax(0, 1fr)', gap: 12, alignItems: 'end' }}>
                <div className="field">
                  <span className="field__label">Quote Validity (quick select)</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {VALIDITY_PRESETS.map((d) => (
                      <Button
                        key={d}
                        size="sm"
                        variant={Number(validityDays) === d ? 'primary' : 'default'}
                        onClick={() => handleSelectValidityDays(d)}
                      >
                        {d} days
                      </Button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span className="field__label">Days</span>
                  <Input
                    type="number"
                    min="0"
                    value={validityDays}
                    onChange={(e) => handleSelectValidityDays(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field__label">Valid Until Date</span>
                  <Input type="date" value={validUntil} onChange={(e) => handleValidUntilChange(e.target.value)} />
                </label>
              </div>
            ) : null}

            {docType === 'delivery' ? (
              <div className="form-grid">
                <label className="field">
                  <span className="field__label">Delivery address</span>
                  <Input value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} placeholder="Site / street address" />
                </label>
                <label className="field">
                  <span className="field__label">Scheduled delivery date</span>
                  <Input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
                </label>
              </div>
            ) : null}

            {docType === 'return' ? (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                Return items back into product stock
              </label>
            ) : null}

            {/* Add Product Searchable Picker (instant add on select!) */}
            <label className="field">
              <span className="field__label">Add Product (click an item to add immediately)</span>
              <ProductPicker
                products={products}
                value=""
                onChange={(id) => addProductImmediate(id)}
                placeholder="Search by SKU, product name, or scan barcode…"
              />
            </label>

            {/* Line Items Table */}
            <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, overflow: 'hidden' }}>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '8px 10px' }}>Product</th>
                    <th style={{ textAlign: 'right', padding: '8px 8px', width: 78 }}>Qty</th>
                    <th style={{ textAlign: 'right', padding: '8px 8px', width: 100 }}>Price</th>
                    <th style={{ textAlign: 'right', padding: '8px 8px', width: 132 }}>Discount</th>
                    <th style={{ textAlign: 'right', padding: '8px 10px', width: 105 }}>Amount</th>
                    <th style={{ textAlign: 'center', padding: '8px 8px', width: 60 }}>Free</th>
                    <th style={{ width: 42 }} />
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted" style={{ padding: '24px 12px', textAlign: 'center' }}>
                        No items yet — search and select a product above to add it.
                      </td>
                    </tr>
                  ) : lines.map((l, idx) => {
                    const gross = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
                    const net = l.isFree ? 0 : Math.max(0, gross - lineDiscountUsd(l));
                    const hasBundleSubLines = Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0;
                    const prod = products.find((p) => p.id === l.productId);
                    const codeOptions = [];
                    const seenCodes = new Set();
                    const pushCode = (code, tag) => {
                      const c = String(code || '').trim();
                      if (!c || seenCodes.has(c)) return;
                      seenCodes.add(c);
                      codeOptions.push({ value: c, label: c, tag });
                    };
                    if (prod?.sku) pushCode(prod.sku, 'Primary SKU');
                    if (prod?.secondaryCode) pushCode(prod.secondaryCode, 'Secondary code');
                    if (l.sku) pushCode(l.sku, 'Selected code');
                    return (
                      <Fragment key={`${l.productId}-${idx}`}>
                        <tr style={{ borderTop: '1px solid var(--c-border)' }}>
                          <td style={{ padding: '8px 10px' }}>
                            <div style={{ fontWeight: 500, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{l.name}</span>
                              {l.isBundle || hasBundleSubLines ? <Badge tone="sky">KIT</Badge> : null}
                              {l.isFree ? <Badge tone="emerald">FREE</Badge> : null}
                            </div>
                            {codeOptions.length > 1 ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                                <div style={{ width: 170, maxWidth: '100%' }}>
                                  <SearchableSelect
                                    value={l.sku || codeOptions[0].value}
                                    options={codeOptions}
                                    getValue={(o) => o.value}
                                    getLabel={(o) => o.label}
                                    getSecondary={(o) => o.tag}
                                    onChange={(nextSku) => {
                                      if (!nextSku) return;
                                      setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, sku: nextSku } : x)));
                                    }}
                                    placeholder="Pick item code"
                                    searchPlaceholder="Filter item code…"
                                  />
                                </div>
                                {l.unit ? <span className="muted" style={{ fontSize: 11 }}>· {l.unit}</span> : null}
                              </div>
                            ) : (
                              <div className="muted" style={{ fontSize: 11 }}>{l.sku}{l.unit ? ` · ${l.unit}` : ''}</div>
                            )}
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <Input
                              type="number" min="1" step="1"
                              value={l.qty}
                              onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) || 1 } : x)))}
                              aria-label="Quantity"
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <Input
                              type="number" min="0" step="0.01"
                              disabled={l.isFree}
                              value={l.isFree ? 0 : l.unitPrice}
                              onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitPrice: Number(e.target.value) || 0, basePrice: Number(e.target.value) || 0 } : x)))}
                              aria-label="Unit price"
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                              <Input
                                type="number" min="0" step={l.discountMode === 'usd' ? '0.01' : '1'}
                                disabled={l.isFree}
                                value={l.isFree ? 0 : l.discountVal}
                                onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, discountVal: Math.max(0, Number(e.target.value) || 0) } : x)))}
                                aria-label="Line discount"
                                style={{ minWidth: 0, flex: 1 }}
                              />
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={l.isFree}
                                title="Switch discount between % and $"
                                style={{ minWidth: 32, padding: '0 6px', fontWeight: 700 }}
                                onClick={() => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, discountMode: x.discountMode === 'usd' ? 'pct' : 'usd', discountVal: 0 } : x)))}
                              >
                                {l.discountMode === 'usd' ? '$' : '%'}
                              </button>
                            </div>
                          </td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>
                            {l.isFree ? <span style={{ color: '#059669' }}>$ 0.00</span> : fmtUsd(net)}
                          </td>
                          <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(l.isFree)}
                              onChange={(e) => toggleFreeLine(idx, e.target.checked)}
                              title="Mark as free bonus item ($0 billed, stock & COGS still tracked)"
                              aria-label="Mark item as free"
                            />
                          </td>
                          <td style={{ padding: '6px 6px', textAlign: 'center' }}>
                            <Button size="sm" variant="ghost" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} aria-label="Remove item">✕</Button>
                          </td>
                        </tr>
                        {hasBundleSubLines ? l.bundleSelections.map((sel, selIdx) => {
                          const totalCompQty = formatBundleQty((Number(l.qty) || 1) * (Number(sel.qtyPerBundle) || 1));
                          const slotName = String(sel.slotName || '').trim();
                          if (!slotName) {
                            return (
                              <tr
                                key={`${l.productId}-${idx}-fixed-${sel.componentProductId}-${selIdx}`}
                                style={{ background: 'var(--c-surface-alt, rgba(148, 163, 184, 0.08))' }}
                              >
                                <td colSpan={7} style={{ padding: '5px 10px 5px 28px', fontSize: 12, borderTop: '1px dashed var(--c-border)' }}>
                                  <span className="muted" style={{ marginRight: 6 }}>↳</span>
                                  <strong style={{ fontWeight: 600 }}>{totalCompQty} ×</strong>{' '}
                                  <span>{sel.name || sel.sku}</span>
                                  {sel.sku ? <span className="muted"> ({sel.sku})</span> : null}
                                </td>
                              </tr>
                            );
                          }
                          const slotOptions = getSlotOptionsForSelection(l, sel, products);
                          return (
                            <tr
                              key={`${l.productId}-${idx}-slot-${slotName}-${selIdx}`}
                              style={{ background: 'var(--c-surface-alt, rgba(148, 163, 184, 0.08))' }}
                            >
                              <td colSpan={7} style={{ padding: '5px 10px 5px 28px', fontSize: 12, borderTop: '1px dashed var(--c-border)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span className="muted">↳ {slotName}:</span>
                                  <strong style={{ fontWeight: 600 }}>{totalCompQty} ×</strong>
                                  <div style={{ minWidth: 240, maxWidth: 380, flex: '1 1 240px' }}>
                                    <SearchableSelect
                                      value={sel.componentProductId}
                                      options={slotOptions}
                                      getValue={(opt) => opt.componentProductId}
                                      getLabel={(opt) => opt.componentName || opt.componentSku}
                                      getSecondary={(opt) => {
                                        const parts = [];
                                        if (opt.componentSku) parts.push(opt.componentSku);
                                        if (opt.componentStockQty != null) parts.push(`Stock: ${opt.componentStockQty}`);
                                        return parts.join(' · ');
                                      }}
                                      getSearchText={(opt) => `${opt.componentName || ''} ${opt.componentSku || ''}`}
                                      onChange={(nextId) => {
                                        if (nextId) handleSwapBundleSlot(idx, slotName, nextId);
                                      }}
                                      placeholder={`Choose ${slotName}…`}
                                      searchPlaceholder={`Search ${slotName} options…`}
                                    />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        }) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <label className="field">
              <span className="field__label">Remark / Delivery &amp; Terms Notes</span>
              <Textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery instructions, tile shade notes, or extra terms…"
              />
            </label>
          </div>

          {/* Right Sticky Summary Card */}
          <aside className="dash-panel" style={{ position: 'sticky', top: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span className="muted">Subtotal ({lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)} qty)</span>
              <strong>{fmtUsd(lineSubtotal)}</strong>
            </div>
            {lineDiscounts > 0 ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span className="muted">Line discounts</span>
                <span>− {fmtUsd(lineDiscounts)}</span>
              </div>
            ) : null}
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span className="field__label" style={{ margin: 0 }}>Extra Order Discount</span>
                <div style={{ display: 'inline-flex', border: '1px solid var(--c-border)', borderRadius: 6, overflow: 'hidden' }}>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    style={{ borderRadius: 0, padding: '2px 8px', background: orderDiscountMode === 'usd' ? 'var(--c-hover-bg)' : 'transparent', fontWeight: orderDiscountMode === 'usd' ? 700 : 400 }}
                    onClick={() => { setOrderDiscountMode('usd'); setOrderDiscountVal(0); }}
                  >$</button>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    style={{ borderRadius: 0, borderLeft: '1px solid var(--c-border)', padding: '2px 8px', background: orderDiscountMode === 'pct' ? 'var(--c-hover-bg)' : 'transparent', fontWeight: orderDiscountMode === 'pct' ? 700 : 400 }}
                    onClick={() => { setOrderDiscountMode('pct'); setOrderDiscountVal(0); }}
                  >%</button>
                </div>
              </div>
              <Input
                type="number"
                min="0"
                max={orderDiscountMode === 'pct' ? 100 : undefined}
                step={orderDiscountMode === 'pct' ? '1' : '0.01'}
                value={orderDiscountVal}
                onChange={(e) => setOrderDiscountVal(e.target.value)}
                aria-label="Extra order discount"
              />
              {extraDiscount > 0 ? (
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>Discount applied: − {fmtUsd(extraDiscount)}</div>
              ) : null}
            </div>

            <div style={{ borderTop: '1px solid var(--c-border)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Total</span>
              <strong style={{ fontSize: 20 }}>{fmtUsd(grandTotal)}</strong>
            </div>

            {docType === 'invoice' && loyaltySettings?.enabled && customerId && selectedCustomerObj ? (() => {
              const loy = computeLoyaltyEarned({
                invoiceTotalUsd: grandTotal,
                currentPoints: selectedCustomerObj.loyaltyPoints || 0,
                settings: loyaltySettings,
              });
              return (
                <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--c-surface-alt, rgba(148,163,184,0.1))', border: '1px solid var(--c-border)', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>★ Loyalty Points</span>
                    {loy.tier?.name ? <Badge tone="sky">{loy.tier.name}</Badge> : null}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span className="muted">Est. earn{loy.effectiveMultiplier > 1 ? ` (${loy.effectiveMultiplier}×)` : ''}</span>
                    <strong style={{ color: '#059669' }}>+{loy.earnedPoints.toLocaleString(undefined, { maximumFractionDigits: 2 })} pts</strong>
                  </div>
                  <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>
                    {loyaltySettings.awardTiming === 'on_invoice' ? 'Awards immediately on save' : 'Awards once invoice is marked Paid'}
                    {loyaltySettings.showOnInvoice !== false ? ' · Shown on invoice' : ''}
                  </div>
                </div>
              );
            })() : null}

            <Button
              variant="primary"
              disabled={saving || lines.length === 0}
              onClick={handleSaveComposer}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {saving ? 'Saving…' : (editingDocId ? 'Save Changes' : 'Confirm & Save')}
            </Button>
            <Button
              onClick={requestCancelComposer}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              Cancel
            </Button>
          </aside>
        </div>

        <BulkExcelImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          mode="sales"
          products={products}
          onImport={(importedRows) => {
            setLines((prev) => [
              ...prev,
              ...importedRows.map((r) => {
                const p = r.product;
                const defaultPrice = sellType === 'wholesale'
                  ? Number(p.priceWholesale || p.priceRetail || 0)
                  : Number(p.priceRetail || p.priceWholesale || 0);
                const price = r.unitPrice != null && Number.isFinite(r.unitPrice) ? r.unitPrice : defaultPrice;
                const isFree = Boolean(r.isFree);
                const isBundle = p.productType === 'bundle' && Array.isArray(p.bundleItems) && p.bundleItems.length > 0;
                return {
                  productId: p.id,
                  sku: p.sku || '',
                  name: p.name || p.sku || 'Product',
                  qty: Math.max(1, Number(r.qty) || 1),
                  unitPrice: isFree ? 0 : price,
                  basePrice: price,
                  discountMode: 'pct',
                  discountVal: isFree ? 0 : (Number(r.discount) || 0),
                  isFree,
                  isBundle,
                  bundleSelections: isBundle ? buildInitialBundleSelections(p.bundleItems) : null,
                };
              }),
            ]);
            addToast(`Imported ${importedRows.length} items from spreadsheet`, 'success');
          }}
        />
      </div>
    );
  }

  const hasActiveFilters = Boolean(search || statusFilter || salespersonFilter || createdByFilter || datePreset !== 'all');

  function clearAllFilters() {
    setSearch('');
    patchPrefs({
      statusFilter: '',
      salespersonFilter: '',
      createdByFilter: '',
      datePreset: 'all',
      customDate: '',
    });
  }

  return (
    <div className="page">
      <PageHeader
        title={cfg.title}
        subtitle={cfg.subtitle}
        actions={(
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button onClick={() => setChecklistOpen(true)}>Daily Checklist</Button>
            <Button variant="primary" onClick={openCreate}>
              {cfg.createLabel}
            </Button>
          </div>
        )}
      />

      {/* Reorderable Document Type Tabs */}
      <div className="product-editor__tabs" role="tablist" aria-label="Document types" style={{ marginBottom: 12 }}>
        {orderedTabs.map((t) => {
          const active = activeTypeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`product-editor__tab${active ? ' is-active' : ''}`}
              onClick={() => patchPrefs({ activeTypeTab: t.id })}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Remembered & Reorderable Filter / Sort Bar */}
      <div className="toolbar" style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {normalizeOrder(filterOrder, DEFAULT_FILTER_ORDER).map((fid) => {
          if (hiddenFilters.includes(fid)) return null;
          if (fid === 'search') {
            return (
              <div key="search" style={{ flex: '1 1 200px', minWidth: 190 }}>
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search number, customer, phone…"
                />
              </div>
            );
          }
          if (fid === 'status') {
            return (
              <div key="status" style={{ width: 150 }}>
                <SearchableSelect
                  value={statusFilter}
                  options={statusOptions}
                  onChange={(v) => patchPrefs({ statusFilter: v || '' })}
                  emptyLabel="All statuses"
                  emptyValue=""
                  placeholder="All statuses"
                />
              </div>
            );
          }
          if (fid === 'salesperson') {
            return (
              <div key="salesperson" style={{ width: 170 }}>
                <SearchableSelect
                  value={salespersonFilter}
                  options={salespersonOptions}
                  onChange={(v) => patchPrefs({ salespersonFilter: v || '' })}
                  emptyLabel="All salespersons"
                  emptyValue=""
                  placeholder="All salespersons"
                />
              </div>
            );
          }
          if (fid === 'createdBy') {
            return (
              <div key="createdBy" style={{ width: 165 }}>
                <SearchableSelect
                  value={createdByFilter}
                  options={createdByOptions}
                  onChange={(v) => patchPrefs({ createdByFilter: v || '' })}
                  emptyLabel="All creators"
                  emptyValue=""
                  placeholder="All creators"
                />
              </div>
            );
          }
          if (fid === 'date') {
            return (
              <div key="date" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <div style={{ width: 145 }}>
                  <SearchableSelect
                    value={datePreset}
                    options={DATE_PRESET_OPTIONS}
                    onChange={(v) => patchPrefs({ datePreset: v || 'all', customDate: v === 'custom' && !customDate ? localIsoDate() : customDate })}
                    placeholder="All Dates"
                  />
                </div>
                {datePreset === 'custom' ? (
                  <Input
                    type="date"
                    value={customDate}
                    onChange={(e) => patchPrefs({ customDate: e.target.value })}
                    style={{ width: 140 }}
                  />
                ) : null}
              </div>
            );
          }
          if (fid === 'sort') {
            return (
              <div key="sort" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <div style={{ width: 155 }}>
                  <SearchableSelect
                    value={sortBy}
                    options={SORT_BY_OPTIONS}
                    onChange={(v) => patchPrefs({ sortBy: v || 'date' })}
                    placeholder="Sort by…"
                  />
                </div>
                <Button
                  onClick={() => patchPrefs({ sortDir: sortDir === 'asc' ? 'desc' : 'asc' })}
                  title={sortDir === 'asc' ? 'Ascending (click to reverse)' : 'Descending (click to reverse)'}
                >
                  {sortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
                </Button>
              </div>
            );
          }
          return null;
        })}
        {hasActiveFilters ? (
          <Button variant="ghost" onClick={clearAllFilters}>Clear</Button>
        ) : null}
        <Button onClick={() => setCustomizeOpen((v) => !v)}>
          {customizeOpen ? 'Done Organizing' : 'Organize Filters & Tabs'}
        </Button>
        <Button onClick={loadDocs} disabled={loading}>Refresh</Button>
      </div>

      {/* Reorderable Filters & Tabs Organizer Panel */}
      {customizeOpen ? (
        <div className="setup-card" style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong style={{ fontSize: 13 }}>Customize Filters, Sort &amp; Tab Order</strong>
              <span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>Saved automatically for this company &amp; view.</span>
            </div>
            <Button
              size="sm"
              onClick={() => patchPrefs({ filterOrder: DEFAULT_FILTER_ORDER, hiddenFilters: [], tabOrder: DEFAULT_TAB_ORDER })}
            >
              Reset Default Order
            </Button>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', marginBottom: 6 }}>Filter Controls (check to show · arrows to reorder)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {normalizeOrder(filterOrder, DEFAULT_FILTER_ORDER).map((fid, idx, arr) => {
                const visible = !hiddenFilters.includes(fid);
                return (
                  <div
                    key={fid}
                    className="chip"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px' }}
                  >
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(e) => {
                          const nextHidden = e.target.checked
                            ? hiddenFilters.filter((x) => x !== fid)
                            : [...hiddenFilters, fid];
                          patchPrefs({ hiddenFilters: nextHidden });
                        }}
                      />
                      {FILTER_META[fid]?.label || fid}
                    </label>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      style={{ padding: '0 4px', height: 20 }}
                      disabled={idx === 0}
                      onClick={() => patchPrefs({ filterOrder: moveItemInList(arr, fid, -1) })}
                      aria-label={`Move ${FILTER_META[fid]?.label || fid} left`}
                    >←</button>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      style={{ padding: '0 4px', height: 20 }}
                      disabled={idx === arr.length - 1}
                      onClick={() => patchPrefs({ filterOrder: moveItemInList(arr, fid, 1) })}
                      aria-label={`Move ${FILTER_META[fid]?.label || fid} right`}
                    >→</button>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', marginBottom: 6 }}>Type Tabs Order</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {orderedTabs.map((t, idx) => (
                <div
                  key={t.id}
                  className="chip"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px', fontSize: 12 }}
                >
                  <span>{t.label}</span>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    style={{ padding: '0 4px', height: 20 }}
                    disabled={idx === 0}
                    onClick={() => patchPrefs({ tabOrder: moveItemInList(orderedTabs.map((x) => x.id), t.id, -1) })}
                    aria-label={`Move ${t.label} tab left`}
                  >←</button>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    style={{ padding: '0 4px', height: 20 }}
                    disabled={idx === orderedTabs.length - 1}
                    onClick={() => patchPrefs({ tabOrder: moveItemInList(orderedTabs.map((x) => x.id), t.id, 1) })}
                    aria-label={`Move ${t.label} tab right`}
                  >→</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {filteredDocs.length === 0 && !loading ? (
        <EmptyState
          title={hasActiveFilters ? 'No matching documents' : `No ${cfg.title.toLowerCase()} yet`}
          body={hasActiveFilters ? 'Try clearing or adjusting your active filters.' : `Create your first ${docType} to start tracking transactions and per-document history.`}
          action={hasActiveFilters
            ? <Button onClick={clearAllFilters}>Clear All Filters</Button>
            : <Button variant="primary" onClick={openCreate}>{cfg.createLabel}</Button>}
        />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden', minHeight: 0 }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Number</th>
                {activeTypeTab === 'all' ? <th style={{ textAlign: 'left', padding: '10px 14px' }}>Type</th> : null}
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Salesperson / By</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Items</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Total</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocs.map((d) => {
                const sp = extractSalesperson(d.notes);
                const creator = String(d.createdByName || '').trim() || 'Owner';
                return (
                  <tr key={d.id} style={{ borderTop: '1px solid var(--c-border)', cursor: 'pointer' }} onClick={() => openDetail(d.id)}>
                    <td style={{ padding: '10px 14px', fontWeight: 600 }}>{d.docNumber}</td>
                    {activeTypeTab === 'all' ? (
                      <td style={{ padding: '10px 14px' }}>
                        <Badge tone="neutral">{DOC_TYPE_BADGE[d.docType] || d.docType}</Badge>
                      </td>
                    ) : null}
                    <td style={{ padding: '10px 14px' }}>
                      <div>{d.customerName || 'Walk-in'}</div>
                      {d.customerPhone ? <div className="muted" style={{ fontSize: 11 }}>{d.customerPhone}</div> : null}
                    </td>
                    <td style={{ padding: '10px 14px', fontSize: 12 }}>
                      <div>{sp || '—'}</div>
                      <div className="muted" style={{ fontSize: 11 }}>By: {creator}</div>
                    </td>
                    <td style={{ padding: '10px 14px' }}><Badge tone={statusTone(d.status)}>{d.status}</Badge></td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{d.lineCount}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(d.grandTotal)}</td>
                    <td style={{ padding: '10px 14px' }}>{formatDate(d.createdAt)}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <Button size="sm" onClick={() => setHistoryDoc(d)}>History</Button>
                        <Button size="sm" onClick={() => openEdit(d)}>Edit</Button>
                        <Button size="sm" onClick={() => openDetail(d.id)}>Open</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      <Modal open={Boolean(detailDoc)} title={detailDoc ? `${detailDoc.docNumber} · ${detailDoc.status}` : ''} onClose={() => setDetailDoc(null)} size="xl">
        {detailDoc ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>{detailDoc.customerName || 'Walk-in customer'}</strong>
                {detailDoc.customerPhone ? <div className="muted" style={{ fontSize: 12 }}>{detailDoc.customerPhone}</div> : null}
                {detailDoc.customerAddress ? <div className="muted" style={{ fontSize: 12 }}>{detailDoc.customerAddress}</div> : null}
                {detailDoc.validUntil ? <div className="muted" style={{ fontSize: 12 }}>Valid until: {detailDoc.validUntil}</div> : null}
                <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                  {extractSalesperson(detailDoc.notes) ? `Salesperson: ${extractSalesperson(detailDoc.notes)} · ` : ''}
                  Created by: {String(detailDoc.createdByName || '').trim() || 'Owner'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', alignSelf: 'flex-start' }}>
                <Button size="sm" style={{ whiteSpace: 'nowrap' }} onClick={() => openEdit(detailDoc)}>Edit</Button>
                <Button size="sm" style={{ whiteSpace: 'nowrap' }} onClick={() => setHistoryDoc(detailDoc)}>History</Button>
                <Button size="sm" style={{ whiteSpace: 'nowrap' }} onClick={() => copyQuoteText(detailDoc)}>Copy for Chat</Button>
                <Button size="sm" variant="primary" style={{ whiteSpace: 'nowrap' }} onClick={() => setPrintDoc(detailDoc)}>Print Preview</Button>
              </div>
            </div>

            <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 12 }}>
              {(detailDoc.lines || []).map((l) => {
                const hasBundleSubLines = Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0;
                return (
                  <div key={l.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--c-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>
                        {l.name}{' '}
                        {hasBundleSubLines ? <Badge tone="sky">KIT</Badge> : null}{' '}
                        <span className="muted">({l.sku})</span> · {l.qty} × {fmtUsd(l.unitPrice)}
                      </span>
                      <strong>{l.lineTotal === 0 ? <Badge tone="emerald">FREE</Badge> : fmtUsd(l.lineTotal)}</strong>
                    </div>
                    {hasBundleSubLines ? (
                      <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {l.bundleSelections.map((sel, sIdx) => {
                          const totalCompQty = formatBundleQty((Number(l.qty) || 1) * (Number(sel.qtyPerBundle) || 1));
                          return (
                            <div
                              key={`${l.id}-sub-${sel.componentProductId}-${sIdx}`}
                              className="muted"
                              style={{
                                padding: '2px 8px 2px 24px',
                                fontSize: 12,
                                background: 'var(--c-surface-alt, rgba(148, 163, 184, 0.08))',
                                borderRadius: 4,
                              }}
                            >
                              ↳ <strong>{totalCompQty} ×</strong> {sel.name || sel.sku}
                              {sel.sku && sel.name ? ` (${sel.sku})` : ''}
                              {sel.slotName ? ` · ${sel.slotName}` : ''}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, fontSize: 16, fontWeight: 700 }}>
                <span>Total</span>
                <span>{fmtUsd(detailDoc.grandTotal)}</span>
              </div>
              {(detailDoc.docType === 'invoice' || detailDoc.docType === 'order') ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, fontSize: 13 }}>
                  <span className="muted">Paid / Deposit: {fmtUsd(detailDoc.paidTotal)}</span>
                  <strong>Balance due: {fmtUsd(Math.max(0, detailDoc.grandTotal - detailDoc.paidTotal))}</strong>
                </div>
              ) : null}
            </div>

            {detailPayments.length > 0 ? (
              <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Payment / Deposit History</div>
                {detailPayments.map((p) => (
                  <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}>
                    <span>{formatDate(p.paidAt)} · {p.method.toUpperCase()}{p.reference ? ` (${p.reference})` : ''}</span>
                    <strong>{fmtUsd(p.amount)}</strong>
                  </div>
                ))}
              </div>
            ) : null}

            {detailDoc.notes ? <p className="muted" style={{ margin: 0, fontSize: 13 }}>Notes: {detailDoc.notes}</p> : null}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderTop: '1px solid var(--c-border)', paddingTop: 12 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {detailDoc.docType === 'quotation' ? (
                  <>
                    <Button variant="primary" size="sm" onClick={() => handleConvert(detailDoc, 'order', 'salesorders')}>Convert to Sales Order</Button>
                    <Button size="sm" onClick={() => handleConvert(detailDoc, 'invoice', 'salesinvoices')}>Convert to Invoice</Button>
                  </>
                ) : null}
                {detailDoc.docType === 'order' ? (
                  <>
                    <Button variant="primary" size="sm" onClick={() => handleSendToPacking(detailDoc)}>Send to Packing</Button>
                    <Button size="sm" onClick={() => handleConvert(detailDoc, 'delivery', 'salesdeliveries')}>Create Delivery</Button>
                    <Button size="sm" onClick={() => handleConvert(detailDoc, 'invoice', 'salesinvoices')}>Create Invoice</Button>
                    <Button size="sm" onClick={() => { setPayAmount(String(Math.max(0, detailDoc.grandTotal - detailDoc.paidTotal))); setPayModalOpen(true); }}>Record Deposit</Button>
                  </>
                ) : null}
                {detailDoc.docType === 'invoice' && detailDoc.status !== 'paid' ? (
                  <>
                    <Button variant="primary" size="sm" onClick={() => { setPayAmount(String(Math.max(0, detailDoc.grandTotal - detailDoc.paidTotal))); setPayModalOpen(true); }}>Record Payment</Button>
                    <Button size="sm" onClick={() => handleStatus(detailDoc, 'paid')}>Mark Paid</Button>
                  </>
                ) : null}
                {detailDoc.docType === 'invoice' ? (
                  <>
                    <Button size="sm" onClick={() => handleSendToPacking(detailDoc)}>Send to Packing</Button>
                    <Button size="sm" onClick={() => handleConvert(detailDoc, 'return', 'salesreturns')}>Create Return</Button>
                  </>
                ) : null}
                {detailDoc.docType === 'delivery' && detailDoc.status === 'pending' ? (
                  <Button variant="primary" size="sm" onClick={() => handleStatus(detailDoc, 'dispatched')}>Mark Dispatched</Button>
                ) : null}
                {detailDoc.docType === 'delivery' && detailDoc.status === 'dispatched' ? (
                  <Button variant="primary" size="sm" onClick={() => handleStatus(detailDoc, 'delivered')}>Mark Delivered</Button>
                ) : null}
              </div>
              <Button size="sm" variant="danger" onClick={() => handleDelete(detailDoc)}>Delete</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Record Deposit / Payment Modal */}
      <Modal open={payModalOpen} title={`Record Payment · ${detailDoc?.docNumber || ''}`} onClose={() => setPayModalOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Amount (USD) *</span>
            <Input type="number" min="0" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">Payment method</span>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="aba">ABA / KHQR</option>
              <option value="cash">Cash</option>
              <option value="bank">Bank transfer</option>
              <option value="card">Card</option>
            </Select>
          </label>
          <label className="field">
            <span className="field__label">Reference / Note (optional)</span>
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="30% deposit / ABA ref" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setPayModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleRecordPayment}>Save Payment</Button>
          </div>
        </div>
      </Modal>

      {/* Per-transaction History modal */}
      <HistoryModal
        open={Boolean(historyDoc)}
        onClose={() => setHistoryDoc(null)}
        entityType="sales_doc"
        entityId={historyDoc?.id}
        title={historyDoc ? `History · ${historyDoc.docNumber}` : 'History'}
      />

      {/* Print Preview modal (A4 / A5 / 80mm / 58mm / Custom) */}
      <PrintPreviewModal
        open={Boolean(printDoc)}
        onClose={() => setPrintDoc(null)}
        doc={printDoc}
      />

      {/* Printable Daily Sales Check-off List */}
      <DailySalesChecklistModal
        open={checklistOpen}
        onClose={() => setChecklistOpen(false)}
        companyId={activeCompanyId}
        companyName={activeCompany?.name}
        defaultDocType={docType}
      />
    </div>
  );
}
