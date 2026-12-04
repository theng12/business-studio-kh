import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { ProductPicker } from '../../components/EntityPickers.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { BulkExcelImportModal } from '../../components/BulkExcelImportModal.jsx';

const STATUS_META = {
  draft:            { label: 'Draft',            tone: 'slate' },
  pending_approval: { label: 'Pending Approval', tone: 'amber' },
  approved:         { label: 'Approved & Posted', tone: 'emerald' },
  rejected:         { label: 'Rejected',         tone: 'rose' },
};

const TYPE_META = {
  set:    { label: 'Set Exact Qty (=)', short: 'Set Qty', tone: 'blue' },
  reduce: { label: 'Reduce / Deduct (-)', short: 'Reduction', tone: 'rose' },
  add:    { label: 'Add / Increase (+)', short: 'Addition', tone: 'emerald' },
};

const REASONS = [
  'Cycle count / physical stock-take',
  'Breakage / ceramic damage',
  'Shrinkage / missing stock',
  'Opening stock balance',
  'Showroom / sample display use',
  'Expired / obsolete write-off',
  'Found / recovered stock',
  'Other',
];

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

function fmtDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '—';
  }
}

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function calcLine(adjType, sysQty, inputQty) {
  const sys = Number(sysQty) || 0;
  const val = Number(inputQty) || 0;
  if (adjType === 'set') {
    const target = Math.max(0, val);
    const delta = target - sys;
    return { delta, newQty: target };
  }
  if (adjType === 'reduce') {
    const amt = Math.abs(val);
    return { delta: -amt, newQty: Math.max(0, sys - amt) };
  }
  const amt = Math.abs(val);
  return { delta: amt, newQty: Math.max(0, sys + amt) };
}

function buildAdjustmentPrintHtml(adj, { companyName, branchMap }) {
  const whName = adj.branchId ? (branchMap.get(adj.branchId) || adj.branchId) : 'All / Default Stock';
  const typeLabel = TYPE_META[adj.adjustmentType]?.label || adj.adjustmentType;
  const statusLabel = STATUS_META[adj.status]?.label || adj.status;
  const totalDelta = (adj.lines || []).reduce((s, l) => s + (Number(l.qtyDelta) || 0), 0);

  const rows = (adj.lines || []).map((l, idx) => {
    const d = Number(l.qtyDelta) || 0;
    const dStr = d > 0 ? `+${d}` : String(d);
    const dColor = d > 0 ? '#059669' : d < 0 ? '#dc2626' : '#555';
    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="font-family:monospace;font-size:11px;">${escHtml(l.sku || '—')}</td>
        <td>
          <strong>${escHtml(l.name || l.sku || 'Item')}</strong>
          ${l.notes ? `<div style="font-size:11px;color:#555;">${escHtml(l.notes)}</div>` : ''}
        </td>
        <td>${escHtml(l.batchLot || '—')}</td>
        <td style="text-align:right;">${l.systemQty != null ? Number(l.systemQty) : '—'}</td>
        <td style="text-align:right;">${l.inputQty != null ? Number(l.inputQty) : '—'}</td>
        <td style="text-align:right;font-weight:700;color:${dColor};">${dStr}</td>
        <td style="text-align:right;font-weight:600;">${l.newQty != null ? Number(l.newQty) : '—'}</td>
      </tr>
    `;
  }).join('');

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;color:#111;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px;">
        <div>
          <div style="font-size:18px;font-weight:700;">${escHtml(companyName || 'Business Studio KH')}</div>
          <div style="font-size:11px;color:#555;margin-top:2px;">INVENTORY ADJUSTMENT &amp; AUDIT VOUCHER</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:16px;font-weight:700;letter-spacing:0.03em;">STOCK ADJUSTMENT</div>
          <div style="font-size:13px;font-weight:600;margin-top:2px;">${escHtml(adj.adjustmentNumber)}</div>
          <div style="font-size:11px;color:#555;">Date: ${escHtml(adj.adjustmentDate || fmtDate(adj.createdAt))} · Status: ${escHtml(statusLabel.toUpperCase())}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:12px;">
        <tr>
          <td style="width:50%;padding:8px 10px;border:1px solid #d4d4d8;">
            <strong>Warehouse:</strong> ${escHtml(whName)}<br/>
            <strong>Adjustment Mode:</strong> ${escHtml(typeLabel)}<br/>
            <strong>Reason:</strong> ${escHtml(adj.reason || '—')}
          </td>
          <td style="width:50%;padding:8px 10px;border:1px solid #d4d4d8;">
            <strong>Requested By:</strong> ${escHtml(adj.requestedBy || '____________________')}<br/>
            <strong>Approver / Authority:</strong> ${escHtml(adj.approverName || '____________________')}<br/>
            ${adj.approvedAt ? `<strong>Approved On:</strong> ${escHtml(fmtDate(adj.approvedAt))}` : '<strong>Approval Status:</strong> Pending Sign-Off'}
          </td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px;">
        <thead>
          <tr style="background:#f4f4f5;">
            <th style="border:1px solid #d4d4d8;padding:6px;width:28px;">#</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">SKU</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">Product</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">Batch</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:64px;">System</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:68px;">${adj.adjustmentType === 'set' ? 'Counted' : 'Input'}</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:64px;">Variance</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:64px;">New Qty</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr style="background:#fafafa;font-weight:700;">
            <td colspan="6" style="border:1px solid #d4d4d8;padding:7px;text-align:right;">Net Quantity Variance (${(adj.lines || []).length} items)</td>
            <td style="border:1px solid #d4d4d8;padding:7px;text-align:right;">${totalDelta > 0 ? `+${totalDelta}` : totalDelta}</td>
            <td style="border:1px solid #d4d4d8;padding:7px;"></td>
          </tr>
        </tfoot>
      </table>

      ${adj.notes ? `<div style="border:1px solid #e4e4e7;padding:8px 10px;border-radius:4px;font-size:12px;margin-bottom:16px;"><strong>Audit Notes:</strong> ${escHtml(adj.notes)}</div>` : ''}

      <table style="width:100%;border-collapse:collapse;margin-top:26px;font-size:11px;text-align:center;">
        <tr>
          <td style="width:33.3%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 12px 6px;"></div>
            <strong>Requested By</strong><br/>
            <span style="color:#555;">${escHtml(adj.requestedBy || 'Name & Date')}</span>
          </td>
          <td style="width:33.3%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 12px 6px;"></div>
            <strong>Counted / Verified By</strong><br/>
            <span style="color:#555;">Warehouse Audit</span>
          </td>
          <td style="width:33.3%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 12px 6px;"></div>
            <strong>Approved By (Authority)</strong><br/>
            <span style="color:#555;">${escHtml(adj.approverName || 'Manager / Owner')}</span>
          </td>
        </tr>
      </table>
    </div>
  `;
}

export function StockAdjustmentPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const addToast = useAppStore((s) => s.addToast);

  const [adjustments, setAdjustments] = useState([]);
  const [branches, setBranches] = useState([]);
  const [products, setProducts] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  // Full-page composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingNumber, setEditingNumber] = useState('');
  const [branchId, setBranchId] = useState('');
  const [adjustmentType, setAdjustmentType] = useState('set'); // 'set' | 'reduce' | 'add'
  const [adjustmentDate, setAdjustmentDate] = useState(todayYmd);
  const [reason, setReason] = useState(REASONS[0]);
  const [requestedBy, setRequestedBy] = useState('');
  const [approverName, setApproverName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([]);
  const [pickProductId, setPickProductId] = useState('');
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // Detail / Approval / Print modal state
  const [detail, setDetail] = useState(null);
  const [approvalNameDraft, setApprovalNameDraft] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [acting, setActing] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) || null,
    [companies, activeCompanyId],
  );

  const branchMap = useMemo(() => {
    const m = new Map();
    for (const b of branches) m.set(b.id, b.name);
    return m;
  }, [branches]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    try {
      const [adjs, brs, prods, st] = await Promise.all([
        window.api.inventory.listAdjustments(activeCompanyId, {
          status: statusFilter,
          adjustmentType: typeFilter,
          search: search.trim() || undefined,
        }).catch(() => []),
        window.api.branches.list().catch(() => []),
        window.api.products.list(activeCompanyId, {}).catch(() => []),
        window.api.staff?.list?.({ status: 'active' }).catch(() => []) ?? Promise.resolve([]),
      ]);
      setAdjustments(Array.isArray(adjs) ? adjs : []);
      setBranches(Array.isArray(brs) ? brs : []);
      setProducts(Array.isArray(prods) ? prods : []);
      setStaffList(Array.isArray(st) ? st : []);
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, statusFilter, typeFilter, search]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    let drafts = 0; let pending = 0; let approved = 0;
    for (const a of adjustments) {
      if (a.status === 'draft') drafts += 1;
      else if (a.status === 'pending_approval') pending += 1;
      else if (a.status === 'approved') approved += 1;
    }
    return { total: adjustments.length, drafts, pending, approved };
  }, [adjustments]);

  function openNewComposer() {
    setEditingId(null);
    setEditingNumber('');
    setBranchId(branches[0]?.id || '');
    setAdjustmentType('set');
    setAdjustmentDate(todayYmd());
    setReason(REASONS[0]);
    setRequestedBy('');
    setApproverName('');
    setNotes('');
    setLines([]);
    setPickProductId('');
    setComposerOpen(true);
  }

  async function openEditComposer(id) {
    try {
      const full = await window.api.inventory.getAdjustment(id);
      if (!full) return;
      if (full.status !== 'draft' && full.status !== 'rejected') {
        addToast('Only draft or rejected adjustments can be edited', 'info');
        return;
      }
      setEditingId(full.id);
      setEditingNumber(full.adjustmentNumber);
      setBranchId(full.branchId || '');
      setAdjustmentType(full.adjustmentType || 'set');
      setAdjustmentDate(full.adjustmentDate || todayYmd());
      setReason(full.reason || REASONS[0]);
      setRequestedBy(full.requestedBy || '');
      setApproverName(full.approverName || '');
      setNotes(full.notes || '');
      setLines((full.lines || []).map((l) => ({
        productId: l.productId,
        sku: l.sku,
        name: l.name,
        batchLot: l.batchLot || '',
        unit: l.unit || 'pcs',
        systemQty: l.systemQty ?? 0,
        inputQty: l.inputQty ?? (full.adjustmentType === 'set' ? (l.newQty ?? 0) : Math.abs(l.qtyDelta || 0)),
        notes: l.notes || '',
      })));
      setDetail(null);
      setComposerOpen(true);
    } catch (err) {
      addToast(err.message || 'Could not load adjustment', 'error');
    }
  }

  async function openDetailModal(id) {
    try {
      const full = await window.api.inventory.getAdjustment(id);
      if (!full) return;
      setDetail(full);
      setApprovalNameDraft(full.approverName || '');
      setRejectReason('');
      setShowRejectBox(false);
    } catch (err) {
      addToast(err.message || 'Could not open adjustment', 'error');
    }
  }

  async function openPrintForId(id) {
    try {
      const full = await window.api.inventory.getAdjustment(id);
      if (full) setPrintDoc(full);
    } catch (err) {
      addToast(err.message || 'Could not open print preview', 'error');
    }
  }

  function addProductImmediately(prodId) {
    const p = products.find((x) => x.id === prodId);
    if (!p) return;
    const sysQty = Number(p.stockQty ?? 0);
    setLines((prev) => {
      if (prev.some((l) => l.productId === p.id && !l.batchLot)) return prev;
      return [
        ...prev,
        {
          productId: p.id,
          sku: p.sku || '',
          name: p.name || p.sku || 'Product',
          batchLot: '',
          unit: p.unit || 'pcs',
          systemQty: sysQty,
          inputQty: adjustmentType === 'set' ? sysQty : 1,
          notes: '',
        },
      ];
    });
    setPickProductId('');
  }

  function handleBulkImport(importedRows) {
    setLines((prev) => {
      const next = [...prev];
      for (const r of importedRows) {
        const p = r.product;
        const sysQty = Number(p.stockQty ?? 0);
        const val = adjustmentType === 'set' ? Math.max(0, Number(r.qty) || 0) : Math.abs(Number(r.qty) || 0);
        next.push({
          productId: p.id,
          sku: p.sku || '',
          name: p.name || p.sku || 'Product',
          batchLot: r.batchLot || '',
          unit: r.unit || p.unit || 'pcs',
          systemQty: sysQty,
          inputQty: val,
          notes: r.notes || '',
        });
      }
      return next;
    });
    addToast(`Imported ${importedRows.length} items from spreadsheet`, 'success');
  }

  function updateLine(idx, patch) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function removeLine(idx) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSave(targetStatus) {
    if (!lines.length) {
      addToast('Add at least one product line', 'error');
      return;
    }
    if (targetStatus === 'pending_approval' && !approverName.trim()) {
      addToast('Specify an Approver / Authority before requesting approval', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        companyId: activeCompanyId,
        branchId: branchId || null,
        adjustmentType,
        status: targetStatus,
        adjustmentDate,
        reason,
        requestedBy,
        approverName,
        notes,
        lines: lines.map((l) => {
          const c = calcLine(adjustmentType, l.systemQty, l.inputQty);
          return {
            ...l,
            qtyDelta: c.delta,
            newQty: c.newQty,
          };
        }),
      };
      let savedNum = editingNumber;
      if (editingId) {
        const res = await window.api.inventory.updateAdjustment(editingId, payload);
        savedNum = res?.adjustmentNumber || editingNumber;
      } else {
        const res = await window.api.inventory.createAdjustment(payload);
        savedNum = res?.adjustmentNumber;
      }
      addToast(
        targetStatus === 'draft' ? `Saved ${savedNum} as draft`
          : targetStatus === 'pending_approval' ? `Submitted ${savedNum} for approval (${approverName})`
          : `Approved & posted ${savedNum}`,
        'success',
      );
      setComposerOpen(false);
      await load();
    } catch (err) {
      addToast(err.message || 'Could not save adjustment', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(action) {
    if (!detail) return;
    if (action === 'reject' && !rejectReason.trim()) {
      addToast('Please enter a rejection reason', 'error');
      return;
    }
    setActing(true);
    try {
      const updated = await window.api.inventory.transitionAdjustment(detail.id, action, {
        approverName: approvalNameDraft || detail.approverName,
        rejectionReason: rejectReason,
      });
      setDetail(updated);
      setShowRejectBox(false);
      addToast(
        action === 'approve' ? `Approved & posted ${detail.adjustmentNumber}`
          : action === 'reject' ? `Rejected ${detail.adjustmentNumber}`
          : action === 'submit' ? `Submitted ${detail.adjustmentNumber} for approval`
          : `Reopened ${detail.adjustmentNumber} as draft`,
        'success',
      );
      await load();
    } catch (err) {
      addToast(err.message || 'Action failed', 'error');
    } finally {
      setActing(false);
    }
  }

  async function handleDelete(id) {
    setActing(true);
    try {
      await window.api.inventory.deleteAdjustment(id);
      addToast('Adjustment deleted', 'success');
      setDetail(null);
      await load();
    } catch (err) {
      addToast(err.message || 'Could not delete adjustment', 'error');
    } finally {
      setActing(false);
    }
  }

  const netVariance = useMemo(
    () => lines.reduce((sum, l) => sum + calcLine(adjustmentType, l.systemQty, l.inputQty).delta, 0),
    [lines, adjustmentType],
  );

  if (!activeCompanyId) {
    return <div className="page"><PageHeader title="Stock Adjustment" /><NoCompanyState purpose="adjust stock" /></div>;
  }

  /* ── FULL-PAGE 2-COLUMN COMPOSER ──────────────────────────────────────── */
  if (composerOpen) {
    return (
      <div className="page">
        <PageHeader
          title={editingId ? `Edit Adjustment ${editingNumber}` : 'New Stock Adjustment'}
          subtitle="Set exact counted stock, reduce breakage/shrinkage, or add stock — with manager approval and full audit trail."
          actions={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setImportOpen(true)}>Import Excel / CSV</Button>
              <Button variant="ghost" onClick={() => setComposerOpen(false)}>← Back to Adjustments</Button>
            </div>
          }
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 310px', gap: 20, alignItems: 'start' }}>
          {/* LEFT COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Mode & Reason Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <h3 className="setup-card__title">1. Adjustment Type &amp; Warehouse</h3>
              </div>

              <div style={{ marginBottom: 14 }}>
                <span className="field__label" style={{ display: 'block', marginBottom: 6 }}>Adjustment Mode</span>
                <div className="segments">
                  {(['set', 'reduce', 'add']).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`segment${adjustmentType === m ? ' is-active' : ''}`}
                      onClick={() => setAdjustmentType(m)}
                    >
                      {TYPE_META[m].label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 160px', gap: 12 }}>
                <label className="field">
                  <span className="field__label">Warehouse</span>
                  <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                    <option value="">All / Default Stock</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </label>
                <label className="field">
                  <span className="field__label">Reason</span>
                  <Select value={reason} onChange={(e) => setReason(e.target.value)}>
                    {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </Select>
                </label>
                <label className="field">
                  <span className="field__label">Date</span>
                  <Input type="date" value={adjustmentDate} onChange={(e) => setAdjustmentDate(e.target.value)} />
                </label>
              </div>
            </div>

            {/* Authority & Audit Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <div>
                  <h3 className="setup-card__title">2. Request &amp; Approval Authority</h3>
                  <p className="setup-card__sub">Assign a manager or owner to review and approve before stock balances are modified.</p>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <label className="field">
                  <span className="field__label">Requested By</span>
                  <Input
                    list="adj-staff-names"
                    value={requestedBy}
                    onChange={(e) => setRequestedBy(e.target.value)}
                    placeholder="Warehouse clerk / requester…"
                  />
                </label>
                <label className="field">
                  <span className="field__label">Approver / Authority</span>
                  <Input
                    list="adj-staff-names"
                    value={approverName}
                    onChange={(e) => setApproverName(e.target.value)}
                    placeholder="Manager / Owner name…"
                  />
                </label>
              </div>
              <datalist id="adj-staff-names">
                {staffList.map((s) => <option key={s.id} value={s.fullName || s.name || ''} />)}
              </datalist>
            </div>

            {/* Items Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <h3 className="setup-card__title">3. Products to Adjust</h3>
                <Button size="sm" variant="ghost" onClick={() => setImportOpen(true)}>Import Excel / CSV</Button>
              </div>

              <div style={{ marginBottom: 14 }}>
                <span className="field__label" style={{ display: 'block', marginBottom: 6 }}>Add Product (click an item to add immediately)</span>
                <ProductPicker
                  products={products}
                  value={pickProductId}
                  onChange={(id) => { if (id) addProductImmediately(id); }}
                  placeholder="Search by SKU, product name, or scan barcode…"
                />
              </div>

              {lines.length === 0 ? (
                <div className="muted" style={{ padding: '24px 12px', textAlign: 'center', border: '1px dashed var(--c-border)', borderRadius: 8 }}>
                  No products added yet. Pick items above or click <strong>Import Excel / CSV</strong> for bulk physical stock-take.
                </div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th style={{ width: 110 }}>Batch / Shade</th>
                        <th className="is-num" style={{ width: 76 }}>System</th>
                        <th style={{ width: 110 }}>{adjustmentType === 'set' ? 'Counted Qty' : adjustmentType === 'reduce' ? 'Reduce By' : 'Add Qty'}</th>
                        <th className="is-num" style={{ width: 82 }}>Variance</th>
                        <th className="is-num" style={{ width: 76 }}>New Qty</th>
                        <th style={{ width: 130 }}>Note</th>
                        <th style={{ width: 38 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l, idx) => {
                        const c = calcLine(adjustmentType, l.systemQty, l.inputQty);
                        return (
                          <tr key={`${l.productId || l.sku}-${idx}`}>
                            <td>
                              <strong>{l.name}</strong>
                              <div className="muted" style={{ fontSize: 11 }}>{l.sku}</div>
                            </td>
                            <td>
                              <Input value={l.batchLot} onChange={(e) => updateLine(idx, { batchLot: e.target.value })} placeholder="Lot" />
                            </td>
                            <td className="is-num muted">{l.systemQty}</td>
                            <td>
                              <Input type="number" min="0" step="any" value={l.inputQty} onChange={(e) => updateLine(idx, { inputQty: e.target.value })} />
                            </td>
                            <td className="is-num" style={{ fontWeight: 700, color: c.delta > 0 ? '#059669' : c.delta < 0 ? '#dc2626' : 'var(--c-text-muted)' }}>
                              {c.delta > 0 ? `+${c.delta}` : c.delta}
                            </td>
                            <td className="is-num"><strong>{c.newQty}</strong></td>
                            <td>
                              <Input value={l.notes} onChange={(e) => updateLine(idx, { notes: e.target.value })} placeholder="Optional…" />
                            </td>
                            <td>
                              <Button size="sm" variant="ghost" onClick={() => removeLine(idx)}>×</Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <label className="field" style={{ marginTop: 14 }}>
                <span className="field__label">Audit Notes / Evidence Reference</span>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Count sheet reference, breakage report, photo ref…" />
              </label>
            </div>
          </div>

          {/* RIGHT STICKY SUMMARY */}
          <div className="setup-card" style={{ position: 'sticky', top: 16 }}>
            <h3 className="setup-card__title" style={{ marginBottom: 12 }}>Adjustment Summary</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Mode</span>
                <Badge tone={TYPE_META[adjustmentType].tone}>{TYPE_META[adjustmentType].short}</Badge>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Warehouse</span>
                <strong>{branchId ? (branchMap.get(branchId) || branchId) : 'Default'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Lines</span>
                <strong>{lines.length}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Net Variance</span>
                <strong style={{ fontSize: 16, color: netVariance > 0 ? '#059669' : netVariance < 0 ? '#dc2626' : 'var(--c-text)' }}>
                  {netVariance > 0 ? `+${netVariance}` : netVariance}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Button variant="primary" onClick={() => handleSave('pending_approval')} disabled={saving || !lines.length}>
                {saving ? 'Saving…' : 'Request Approval'}
              </Button>
              <Button onClick={() => handleSave('approved')} disabled={saving || !lines.length}>
                Approve &amp; Post Immediately
              </Button>
              <Button variant="ghost" onClick={() => handleSave('draft')} disabled={saving || !lines.length}>
                Save as Draft
              </Button>
              <Button variant="ghost" onClick={() => setComposerOpen(false)} disabled={saving}>
                Cancel
              </Button>
            </div>
          </div>
        </div>

        <BulkExcelImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          mode="adjustment"
          products={products}
          onImport={handleBulkImport}
        />
      </div>
    );
  }

  /* ── LIST VIEW ────────────────────────────────────────────────────────── */
  return (
    <div className="page">
      <PageHeader
        title="Stock Adjustment"
        subtitle="Audit-ready physical counts, reductions, and additions with authority approval workflow and bulk Excel import."
        actions={<Button variant="primary" onClick={openNewComposer}>+ New Adjustment</Button>}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 16 }}>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Total Adjustments</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{stats.total}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Drafts</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{stats.drafts}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Pending Approval</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: '#d97706' }}>{stats.pending}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Approved &amp; Posted</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: '#059669' }}>{stats.approved}</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <Input
          style={{ flex: 1, minWidth: 220 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ADJ #, reason, requester, approver, notes…"
        />
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 170 }}>
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="approved">Approved &amp; Posted</option>
          <option value="rejected">Rejected</option>
        </Select>
        <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ width: 155 }}>
          <option value="all">All modes</option>
          <option value="set">Set Exact Qty</option>
          <option value="reduce">Reduction (-)</option>
          <option value="add">Addition (+)</option>
        </Select>
        <Button variant="ghost" onClick={load}>Refresh</Button>
      </div>

      {loading ? (
        <p className="muted">Loading adjustments…</p>
      ) : adjustments.length === 0 ? (
        <EmptyState
          title="No stock adjustments yet"
          body="Create an adjustment request or bulk-import a physical stock count sheet from Excel/CSV."
          action={<Button variant="primary" onClick={openNewComposer}>+ New Adjustment</Button>}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Adjustment #</th>
                <th>Mode</th>
                <th>Reason</th>
                <th>Requested / Approver</th>
                <th className="is-num">Net Variance</th>
                <th>Status</th>
                <th>Date</th>
                <th className="is-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {adjustments.map((a) => {
                const sm = STATUS_META[a.status] || { label: a.status, tone: 'slate' };
                const tm = TYPE_META[a.adjustmentType] || { short: a.adjustmentType, tone: 'slate' };
                return (
                  <tr key={a.id}>
                    <td><strong>{a.adjustmentNumber}</strong></td>
                    <td><Badge tone={tm.tone}>{tm.short}</Badge></td>
                    <td>{a.reason}</td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {a.requestedBy || '—'} → <strong>{a.approverName || '—'}</strong>
                    </td>
                    <td className="is-num" style={{ fontWeight: 700, color: a.netDelta > 0 ? '#059669' : a.netDelta < 0 ? '#dc2626' : 'var(--c-text)' }}>
                      {a.netDelta > 0 ? `+${a.netDelta}` : a.netDelta}
                    </td>
                    <td><Badge tone={sm.tone}>{sm.label}</Badge></td>
                    <td>{a.adjustmentDate || fmtDate(a.createdAt)}</td>
                    <td className="is-actions">
                      <Button size="sm" variant="ghost" onClick={() => openPrintForId(a.id)}>Print</Button>
                      {(a.status === 'draft' || a.status === 'rejected') ? (
                        <Button size="sm" variant="ghost" onClick={() => openEditComposer(a.id)}>Edit</Button>
                      ) : null}
                      <Button size="sm" onClick={() => openDetailModal(a.id)}>Open</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* DETAIL & APPROVAL MODAL */}
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.adjustmentNumber} · ${STATUS_META[detail.status]?.label || detail.status}` : 'Adjustment'}
        size="lg"
        confirmOnDirty={false}
      >
        {detail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: 12, background: 'var(--c-bg)', borderRadius: 8, border: '1px solid var(--c-border)', fontSize: 13 }}>
              <div>
                <div className="muted" style={{ fontSize: 11 }}>ADJUSTMENT DETAILS</div>
                <strong>{detail.reason}</strong>
                <div className="muted" style={{ marginTop: 3 }}>
                  Mode: {TYPE_META[detail.adjustmentType]?.label || detail.adjustmentType} · Warehouse: {detail.branchId ? (branchMap.get(detail.branchId) || detail.branchId) : 'Default'}
                </div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 11 }}>AUDIT &amp; AUTHORITY</div>
                <div>Requested by: <strong>{detail.requestedBy || '—'}</strong></div>
                <div>Approver: <strong>{detail.approverName || '—'}</strong>{detail.approvedAt ? ` (Approved ${fmtDate(detail.approvedAt)})` : ''}</div>
                {detail.rejectionReason ? <div style={{ color: '#dc2626', marginTop: 2 }}>Rejected: {detail.rejectionReason}</div> : null}
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Batch</th>
                    <th className="is-num">System</th>
                    <th className="is-num">{detail.adjustmentType === 'set' ? 'Counted' : 'Input'}</th>
                    <th className="is-num">Variance</th>
                    <th className="is-num">New Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td>
                        <strong>{l.name}</strong>
                        <div className="muted" style={{ fontSize: 11 }}>{l.sku}</div>
                      </td>
                      <td>{l.batchLot || '—'}</td>
                      <td className="is-num muted">{l.systemQty ?? '—'}</td>
                      <td className="is-num">{l.inputQty ?? '—'}</td>
                      <td className="is-num" style={{ fontWeight: 700, color: l.qtyDelta > 0 ? '#059669' : l.qtyDelta < 0 ? '#dc2626' : 'var(--c-text)' }}>
                        {l.qtyDelta > 0 ? `+${l.qtyDelta}` : l.qtyDelta}
                      </td>
                      <td className="is-num"><strong>{l.newQty ?? '—'}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detail.status === 'pending_approval' ? (
              <div style={{ padding: 12, background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.25)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'end', gap: 10 }}>
                  <label className="field" style={{ flex: 1, margin: 0 }}>
                    <span className="field__label">Approving Authority Name</span>
                    <Input value={approvalNameDraft} onChange={(e) => setApprovalNameDraft(e.target.value)} placeholder="Manager / Owner name…" />
                  </label>
                  <Button variant="primary" onClick={() => handleTransition('approve')} disabled={acting}>
                    {acting ? 'Posting…' : 'Approve & Post Stock'}
                  </Button>
                  <Button variant="ghost" onClick={() => setShowRejectBox((v) => !v)} disabled={acting}>
                    Reject…
                  </Button>
                </div>
                {showRejectBox ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Input style={{ flex: 1 }} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Enter rejection reason…" />
                    <Button onClick={() => handleTransition('reject')} disabled={acting}>Confirm Reject</Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {detail.notes ? <p className="muted" style={{ margin: 0 }}>Notes: {detail.notes}</p> : null}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 10, borderTop: '1px solid var(--c-border)' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={() => setPrintDoc(detail)}>Print Adjustment Voucher</Button>
                {(detail.status === 'draft' || detail.status === 'rejected') ? (
                  <>
                    <Button variant="ghost" onClick={() => openEditComposer(detail.id)}>Edit</Button>
                    <Button variant="primary" onClick={() => handleTransition('submit')} disabled={acting}>Submit for Approval</Button>
                  </>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {detail.status === 'pending_approval' ? (
                  <Button variant="ghost" onClick={() => handleTransition('reopen')} disabled={acting}>Return to Draft</Button>
                ) : null}
                {detail.status !== 'approved' ? (
                  <Button variant="ghost" onClick={() => handleDelete(detail.id)} disabled={acting}>Delete</Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <PrintPreviewModal
        open={printDoc !== null}
        onClose={() => setPrintDoc(null)}
        title={printDoc ? `Print Adjustment ${printDoc.adjustmentNumber}` : 'Print Adjustment'}
        defaultPaper="a4"
        bodyHtml={printDoc ? buildAdjustmentPrintHtml(printDoc, { companyName: activeCompany?.name, branchMap }) : ''}
      />
    </div>
  );
}
