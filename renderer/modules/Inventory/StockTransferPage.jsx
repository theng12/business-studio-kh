import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { ProductPicker } from '../../components/EntityPickers.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { BulkExcelImportModal } from '../../components/BulkExcelImportModal.jsx';

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATUS_META = {
  draft:      { label: 'Draft',      tone: 'slate' },
  in_transit: { label: 'In Transit', tone: 'amber' },
  completed:  { label: 'Completed',  tone: 'emerald' },
  cancelled:  { label: 'Cancelled',  tone: 'rose' },
};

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

function buildTransferPrintHtml(t, { companyName, branchMap }) {
  const fromName = branchMap.get(t.fromBranchId) || t.fromBranchId || '—';
  const toName = branchMap.get(t.toBranchId) || t.toBranchId || '—';
  const isCompleted = t.status === 'completed';
  const totalSent = (t.lines || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const totalRecv = (t.lines || []).reduce((s, l) => s + (l.receivedQty != null ? Number(l.receivedQty) : 0), 0);

  const rows = (t.lines || []).map((l, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td style="font-family:monospace;font-size:11px;">${escHtml(l.sku || '—')}</td>
      <td>
        <strong>${escHtml(l.name || l.sku || 'Item')}</strong>
        ${l.notes ? `<div style="font-size:11px;color:#555;">${escHtml(l.notes)}</div>` : ''}
      </td>
      <td>${escHtml(l.batchLot || '—')}</td>
      <td style="text-align:center;">${escHtml(l.unit || 'pcs')}</td>
      <td style="text-align:right;font-weight:600;">${Number(l.qty || 0)}</td>
      <td style="text-align:right;">${isCompleted ? Number(l.receivedQty ?? l.qty ?? 0) : '<span style="display:inline-block;width:44px;border-bottom:1px solid #888;">&nbsp;</span>'}</td>
    </tr>
  `).join('');

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;color:#111;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px;">
        <div>
          <div style="font-size:18px;font-weight:700;">${escHtml(companyName || 'Business Studio KH')}</div>
          <div style="font-size:11px;color:#555;margin-top:2px;">INTERNAL WAREHOUSE DISPATCH &amp; TRANSFER VOUCHER</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:16px;font-weight:700;letter-spacing:0.03em;">STOCK TRANSFER</div>
          <div style="font-size:13px;font-weight:600;margin-top:2px;">${escHtml(t.transferNumber)}</div>
          <div style="font-size:11px;color:#555;">Date: ${escHtml(t.transferDate || fmtDate(t.createdAt))} · Status: ${escHtml((STATUS_META[t.status]?.label || t.status || '').toUpperCase())}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:12px;">
        <tr>
          <td style="width:50%;padding:8px 10px;border:1px solid #d4d4d8;vertical-align:top;">
            <div style="font-size:10px;text-transform:uppercase;color:#666;font-weight:700;">From Warehouse (Source)</div>
            <div style="font-size:14px;font-weight:700;margin-top:3px;">${escHtml(fromName)}</div>
          </td>
          <td style="width:50%;padding:8px 10px;border:1px solid #d4d4d8;vertical-align:top;">
            <div style="font-size:10px;text-transform:uppercase;color:#666;font-weight:700;">To Warehouse (Destination)</div>
            <div style="font-size:14px;font-weight:700;margin-top:3px;">${escHtml(toName)}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border:1px solid #d4d4d8;">
            <strong>Driver:</strong> ${escHtml(t.driverName || '____________________')}<br/>
            <strong>Vehicle / Plate #:</strong> ${escHtml(t.vehiclePlate || '____________________')}
          </td>
          <td style="padding:7px 10px;border:1px solid #d4d4d8;">
            <strong>Prepared By:</strong> ${escHtml(t.preparedBy || '____________________')}<br/>
            <strong>Inspector:</strong> ${escHtml(t.inspectorName || '____________________')}
          </td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px;">
        <thead>
          <tr style="background:#f4f4f5;">
            <th style="border:1px solid #d4d4d8;padding:6px;width:30px;">#</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">SKU</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">Product Description</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:left;">Batch / Shade</th>
            <th style="border:1px solid #d4d4d8;padding:6px;width:54px;">Unit</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:66px;">Sent Qty</th>
            <th style="border:1px solid #d4d4d8;padding:6px;text-align:right;width:76px;">Recv Qty</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
        <tfoot>
          <tr style="background:#fafafa;font-weight:700;">
            <td colspan="5" style="border:1px solid #d4d4d8;padding:7px;text-align:right;">Total (${(t.lines || []).length} items)</td>
            <td style="border:1px solid #d4d4d8;padding:7px;text-align:right;">${totalSent}</td>
            <td style="border:1px solid #d4d4d8;padding:7px;text-align:right;">${isCompleted ? totalRecv : ''}</td>
          </tr>
        </tfoot>
      </table>

      ${t.notes ? `<div style="border:1px solid #e4e4e7;padding:8px 10px;border-radius:4px;font-size:12px;margin-bottom:18px;"><strong>Notes / Special Instructions:</strong> ${escHtml(t.notes)}</div>` : ''}

      <table style="width:100%;border-collapse:collapse;margin-top:26px;font-size:11px;text-align:center;">
        <tr>
          <td style="width:25%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 8px 6px;"></div>
            <strong>Prepared By</strong><br/>
            <span style="color:#555;">${escHtml(t.preparedBy || 'Name & Date')}</span>
          </td>
          <td style="width:25%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 8px 6px;"></div>
            <strong>Warehouse Inspector</strong><br/>
            <span style="color:#555;">${escHtml(t.inspectorName || 'Checked & Approved')}</span>
          </td>
          <td style="width:25%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 8px 6px;"></div>
            <strong>Driver / Carrier</strong><br/>
            <span style="color:#555;">${escHtml([t.driverName, t.vehiclePlate].filter(Boolean).join(' · ') || 'Name & Plate #')}</span>
          </td>
          <td style="width:25%;padding:6px;vertical-align:bottom;">
            <div style="height:44px;border-bottom:1px solid #444;margin:0 8px 6px;"></div>
            <strong>Received By</strong><br/>
            <span style="color:#555;">${escHtml(t.receiverName || 'Dest. Warehouse')}</span>
          </td>
        </tr>
      </table>
    </div>
  `;
}

export function StockTransferPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const addToast = useAppStore((s) => s.addToast);

  const [transfers, setTransfers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [products, setProducts] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('');

  // Composer state (full-page 2-column like Sales/Quotation)
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingNumber, setEditingNumber] = useState('');
  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [transferDate, setTransferDate] = useState(todayYmd);
  const [driverName, setDriverName] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [preparedBy, setPreparedBy] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([]);
  const [pickProductId, setPickProductId] = useState('');
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // Detail / Receive / Print modal state
  const [detail, setDetail] = useState(null);
  const [receiverName, setReceiverName] = useState('');
  const [receiveDrafts, setReceiveDrafts] = useState({});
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
      const [tr, br, pr, st] = await Promise.all([
        window.api.inventory.listTransfers(activeCompanyId, {
          status: statusFilter,
          warehouseId: warehouseFilter || undefined,
          search: search.trim() || undefined,
        }).catch(() => []),
        window.api.branches.list().catch(() => []),
        window.api.products.list(activeCompanyId, {}).catch(() => []),
        window.api.staff?.list?.({ status: 'active' }).catch(() => []) ?? Promise.resolve([]),
      ]);
      setTransfers(Array.isArray(tr) ? tr : []);
      setBranches(Array.isArray(br) ? br : []);
      setProducts(Array.isArray(pr) ? pr : []);
      setStaffList(Array.isArray(st) ? st : []);
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, statusFilter, warehouseFilter, search]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    let drafts = 0; let transit = 0; let done = 0;
    for (const t of transfers) {
      if (t.status === 'draft') drafts += 1;
      else if (t.status === 'in_transit') transit += 1;
      else if (t.status === 'completed') done += 1;
    }
    return { total: transfers.length, drafts, transit, done };
  }, [transfers]);

  function openNewComposer() {
    setEditingId(null);
    setEditingNumber('');
    setFromBranchId(branches[0]?.id || '');
    setToBranchId(branches[1]?.id || '');
    setTransferDate(todayYmd());
    setDriverName('');
    setVehiclePlate('');
    setPreparedBy('');
    setInspectorName('');
    setNotes('');
    setLines([]);
    setPickProductId('');
    setComposerOpen(true);
  }

  async function openEditComposer(id) {
    try {
      const full = await window.api.inventory.getTransfer(id);
      if (!full) return;
      if (full.status !== 'draft') {
        addToast('Only draft transfers can be edited', 'info');
        return;
      }
      setEditingId(full.id);
      setEditingNumber(full.transferNumber);
      setFromBranchId(full.fromBranchId || '');
      setToBranchId(full.toBranchId || '');
      setTransferDate(full.transferDate || todayYmd());
      setDriverName(full.driverName || '');
      setVehiclePlate(full.vehiclePlate || '');
      setPreparedBy(full.preparedBy || '');
      setInspectorName(full.inspectorName || '');
      setNotes(full.notes || '');
      setLines((full.lines || []).map((l) => ({
        productId: l.productId,
        sku: l.sku,
        name: l.name,
        batchLot: l.batchLot || '',
        unit: l.unit || 'pcs',
        qty: l.qty || 1,
        notes: l.notes || '',
      })));
      setPickProductId('');
      setDetail(null);
      setComposerOpen(true);
    } catch (err) {
      addToast(err.message || 'Could not load transfer', 'error');
    }
  }

  async function openDetailModal(id) {
    try {
      const full = await window.api.inventory.getTransfer(id);
      if (!full) return;
      setDetail(full);
      setReceiverName(full.receiverName || '');
      const drafts = {};
      for (const l of full.lines || []) {
        drafts[l.id] = { receivedQty: l.receivedQty ?? l.qty, damageQty: l.damageQty ?? 0 };
      }
      setReceiveDrafts(drafts);
    } catch (err) {
      addToast(err.message || 'Could not open transfer', 'error');
    }
  }

  async function openPrintForId(id) {
    try {
      const full = await window.api.inventory.getTransfer(id);
      if (full) setPrintDoc(full);
    } catch (err) {
      addToast(err.message || 'Could not prepare print preview', 'error');
    }
  }

  function addProductImmediately(prodId) {
    const p = products.find((x) => x.id === prodId);
    if (!p) return;
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id && !l.batchLot);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, qty: (Number(l.qty) || 0) + 1 } : l));
      }
      return [
        ...prev,
        {
          productId: p.id,
          sku: p.sku || '',
          name: p.name || p.sku || 'Product',
          batchLot: '',
          unit: p.unit || 'pcs',
          qty: 1,
          notes: '',
        },
      ];
    });
    setPickProductId('');
  }

  function updateLine(idx, patch) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function removeLine(idx) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  function swapWarehouses() {
    setFromBranchId(toBranchId);
    setToBranchId(fromBranchId);
  }

  async function handleSaveTransfer(targetStatus) {
    if (!fromBranchId || !toBranchId) {
      addToast('Select both source and destination warehouses', 'error');
      return;
    }
    if (fromBranchId === toBranchId) {
      addToast('Source and destination warehouses must be different', 'error');
      return;
    }
    if (!lines.length) {
      addToast('Add at least one product to transfer', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        companyId: activeCompanyId,
        fromBranchId,
        toBranchId,
        status: targetStatus,
        transferDate,
        driverName,
        vehiclePlate,
        preparedBy,
        inspectorName,
        notes,
        lines,
      };
      let savedId = editingId;
      let savedNum = editingNumber;
      if (editingId) {
        const res = await window.api.inventory.updateTransfer(editingId, payload);
        savedId = res?.id || editingId;
        savedNum = res?.transferNumber || editingNumber;
      } else {
        const res = await window.api.inventory.createTransfer(payload);
        savedId = res?.id;
        savedNum = res?.transferNumber;
      }
      const msg = targetStatus === 'draft'
        ? `Transfer ${savedNum} saved as draft`
        : targetStatus === 'in_transit'
        ? `Transfer ${savedNum} dispatched (In Transit)`
        : `Transfer ${savedNum} completed`;
      addToast(msg, 'success');
      setComposerOpen(false);
      await load();
      if (targetStatus === 'in_transit' && savedId) {
        // Immediately offer print voucher for driver/inspector signature!
        await openPrintForId(savedId);
      }
    } catch (err) {
      addToast(err.message || 'Could not save transfer', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(action) {
    if (!detail) return;
    setActing(true);
    try {
      const payload = action === 'receive'
        ? {
            receiverName,
            lines: (detail.lines || []).map((l) => ({
              id: l.id,
              receivedQty: receiveDrafts[l.id]?.receivedQty ?? l.qty,
              damageQty: receiveDrafts[l.id]?.damageQty ?? 0,
            })),
          }
        : {};
      const updated = await window.api.inventory.transitionTransfer(detail.id, action, payload);
      setDetail(updated);
      addToast(
        action === 'dispatch' ? `Dispatched ${detail.transferNumber} — stock deducted from source`
          : action === 'receive' ? `Confirmed receipt for ${detail.transferNumber}`
          : `Cancelled ${detail.transferNumber}`,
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
      await window.api.inventory.deleteTransfer(id);
      addToast('Transfer deleted', 'success');
      setDetail(null);
      await load();
    } catch (err) {
      addToast(err.message || 'Could not delete transfer', 'error');
    } finally {
      setActing(false);
    }
  }

  const totalUnits = useMemo(() => lines.reduce((s, l) => s + (Number(l.qty) || 0), 0), [lines]);

  if (!activeCompanyId) {
    return <div className="page"><PageHeader title="Stock Transfer" /><NoCompanyState purpose="transfer stock between warehouses" /></div>;
  }

  /* ── FULL-PAGE 2-COLUMN COMPOSER (like Quotations / Invoices) ─────────── */
  if (composerOpen) {
    const fromName = branchMap.get(fromBranchId) || 'Select source';
    const toName = branchMap.get(toBranchId) || 'Select destination';
    return (
      <div className="page">
        <PageHeader
          title={editingId ? `Edit Transfer ${editingNumber}` : 'New Stock Transfer'}
          subtitle="Move stock between warehouses with driver, truck, inspector tracking and printable dispatch voucher."
          actions={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setImportOpen(true)}>Import Excel / CSV</Button>
              <Button variant="ghost" onClick={() => setComposerOpen(false)}>← Back to Transfers</Button>
            </div>
          }
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 310px', gap: 20, alignItems: 'start' }}>
          {/* LEFT COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Route & Date Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <h3 className="setup-card__title">1. Transfer Route &amp; Date</h3>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr 170px', gap: 12, alignItems: 'end' }}>
                <label className="field">
                  <span className="field__label">From Warehouse *</span>
                  <Select value={fromBranchId} onChange={(e) => setFromBranchId(e.target.value)}>
                    <option value="">Select source warehouse…</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </label>
                <Button variant="ghost" size="sm" onClick={swapWarehouses} title="Swap warehouses" style={{ marginBottom: 2 }}>⇄</Button>
                <label className="field">
                  <span className="field__label">To Warehouse *</span>
                  <Select value={toBranchId} onChange={(e) => setToBranchId(e.target.value)}>
                    <option value="">Select destination warehouse…</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </label>
                <label className="field">
                  <span className="field__label">Transfer Date</span>
                  <Input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
                </label>
              </div>
            </div>

            {/* Dispatch & Chain of Custody Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <div>
                  <h3 className="setup-card__title">2. Dispatch &amp; Chain of Custody</h3>
                  <p className="setup-card__sub">Printed on the Transfer Voucher for driver and warehouse inspector signatures.</p>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                <label className="field">
                  <span className="field__label">Driver Name</span>
                  <Input
                    list="transfer-staff-names"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Driver name…"
                  />
                </label>
                <label className="field">
                  <span className="field__label">Truck / Plate #</span>
                  <Input value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} placeholder="e.g. PP 2AB-1234" />
                </label>
                <label className="field">
                  <span className="field__label">Prepared By</span>
                  <Input
                    list="transfer-staff-names"
                    value={preparedBy}
                    onChange={(e) => setPreparedBy(e.target.value)}
                    placeholder="Warehouse clerk…"
                  />
                </label>
                <label className="field">
                  <span className="field__label">Warehouse Inspector</span>
                  <Input
                    list="transfer-staff-names"
                    value={inspectorName}
                    onChange={(e) => setInspectorName(e.target.value)}
                    placeholder="Supervisor / QC…"
                  />
                </label>
              </div>
              <datalist id="transfer-staff-names">
                {staffList.map((s) => (
                  <option key={s.id} value={s.fullName || s.name || ''} />
                ))}
              </datalist>
            </div>

            {/* Items Card */}
            <div className="setup-card">
              <div className="setup-card__head">
                <h3 className="setup-card__title">3. Products to Transfer</h3>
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
                  No products added yet. Search above to add items to this transfer.
                </div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th style={{ width: 130 }}>Shade / Batch</th>
                        <th style={{ width: 80 }}>Unit</th>
                        <th style={{ width: 90 }}>Qty</th>
                        <th style={{ width: 150 }}>Line Note</th>
                        <th style={{ width: 40 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l, idx) => (
                        <tr key={`${l.productId || l.sku}-${idx}`}>
                          <td>
                            <strong>{l.name}</strong>
                            <div className="muted" style={{ fontSize: 11 }}>{l.sku}</div>
                          </td>
                          <td>
                            <Input value={l.batchLot} onChange={(e) => updateLine(idx, { batchLot: e.target.value })} placeholder="Lot / Shade" />
                          </td>
                          <td>
                            <Input value={l.unit} onChange={(e) => updateLine(idx, { unit: e.target.value })} placeholder="box / pcs" />
                          </td>
                          <td>
                            <Input type="number" min="0.01" step="any" value={l.qty} onChange={(e) => updateLine(idx, { qty: e.target.value })} />
                          </td>
                          <td>
                            <Input value={l.notes} onChange={(e) => updateLine(idx, { notes: e.target.value })} placeholder="Optional…" />
                          </td>
                          <td>
                            <Button size="sm" variant="ghost" onClick={() => removeLine(idx)}>×</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <label className="field" style={{ marginTop: 14 }}>
                <span className="field__label">Transfer Notes / Special Instructions</span>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Handling instructions, fragile items, delivery timing…" />
              </label>
            </div>
          </div>

          {/* RIGHT STICKY SUMMARY CARD */}
          <div className="setup-card" style={{ position: 'sticky', top: 16 }}>
            <h3 className="setup-card__title" style={{ marginBottom: 12 }}>Transfer Summary</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, marginBottom: 16 }}>
              <div style={{ padding: '10px 12px', background: 'var(--c-bg)', borderRadius: 8, border: '1px solid var(--c-border)' }}>
                <div className="muted" style={{ fontSize: 11 }}>ROUTE</div>
                <div style={{ fontWeight: 600, marginTop: 3 }}>{fromName} → {toName}</div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Date</span>
                <strong>{transferDate}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Total SKUs</span>
                <strong>{lines.length}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Total Units</span>
                <strong style={{ fontSize: 16 }}>{totalUnits}</strong>
              </div>
              {driverName || vehiclePlate ? (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="muted">Driver / Truck</span>
                  <span>{[driverName, vehiclePlate].filter(Boolean).join(' · ')}</span>
                </div>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Button variant="primary" onClick={() => handleSaveTransfer('in_transit')} disabled={saving || !lines.length}>
                {saving ? 'Saving…' : 'Dispatch & Print Voucher'}
              </Button>
              <Button onClick={() => handleSaveTransfer('completed')} disabled={saving || !lines.length}>
                Complete Transfer Now
              </Button>
              <Button variant="ghost" onClick={() => handleSaveTransfer('draft')} disabled={saving || !lines.length}>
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
          mode="transfer"
          products={products}
          onImport={(importedRows) => {
            setLines((prev) => [
              ...prev,
              ...importedRows.map((r) => ({
                productId: r.product.id,
                sku: r.product.sku || '',
                name: r.product.name || r.product.sku || 'Product',
                batchLot: r.batchLot || '',
                unit: r.unit || r.product.unit || 'pcs',
                qty: Math.max(1, Number(r.qty) || 1),
                notes: r.notes || '',
              })),
            ]);
            addToast(`Imported ${importedRows.length} items from spreadsheet`, 'success');
          }}
        />
      </div>
    );
  }

  /* ── LIST VIEW ────────────────────────────────────────────────────────── */
  return (
    <div className="page">
      <PageHeader
        title="Stock Transfer"
        subtitle="Move stock between warehouses with In-Transit tracking, receiving verification, and printable driver/inspector vouchers."
        actions={<Button variant="primary" onClick={openNewComposer}>+ New Transfer</Button>}
      />

      {/* KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 16 }}>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Total Transfers</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{stats.total}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Drafts</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{stats.drafts}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>In Transit</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: '#d97706' }}>{stats.transit}</div>
        </div>
        <div className="setup-card" style={{ padding: '12px 16px' }}>
          <div className="muted" style={{ fontSize: 12 }}>Completed</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: '#059669' }}>{stats.done}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <Input
          style={{ flex: 1, minWidth: 220 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search transfer #, driver, truck plate, notes…"
        />
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 150 }}>
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="in_transit">In Transit</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        <Select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)} style={{ width: 190 }}>
          <option value="">All warehouses</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Button variant="ghost" onClick={load}>Refresh</Button>
      </div>

      {loading ? (
        <p className="muted">Loading transfers…</p>
      ) : transfers.length === 0 ? (
        <EmptyState
          title="No stock transfers yet"
          body="Create a transfer to dispatch tiles or sanitaryware between warehouses with a printable driver & inspector voucher."
          action={<Button variant="primary" onClick={openNewComposer}>+ New Transfer</Button>}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Transfer #</th>
                <th>Route (From → To)</th>
                <th>Date</th>
                <th>Driver / Truck</th>
                <th className="is-num">Items / Qty</th>
                <th>Status</th>
                <th className="is-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {transfers.map((t) => {
                const sm = STATUS_META[t.status] || { label: t.status, tone: 'slate' };
                return (
                  <tr key={t.id}>
                    <td><strong>{t.transferNumber}</strong></td>
                    <td>{branchMap.get(t.fromBranchId) || t.fromBranchId} → {branchMap.get(t.toBranchId) || t.toBranchId}</td>
                    <td>{t.transferDate || fmtDate(t.createdAt)}</td>
                    <td className="muted">{[t.driverName, t.vehiclePlate].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="is-num">{t.lineCount} items · <strong>{t.totalQty}</strong></td>
                    <td><Badge tone={sm.tone}>{sm.label}</Badge></td>
                    <td className="is-actions">
                      <Button size="sm" variant="ghost" onClick={() => openPrintForId(t.id)}>Print</Button>
                      {t.status === 'draft' ? (
                        <Button size="sm" variant="ghost" onClick={() => openEditComposer(t.id)}>Edit</Button>
                      ) : null}
                      <Button size="sm" onClick={() => openDetailModal(t.id)}>Open</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* DETAIL & RECEIVE MODAL */}
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.transferNumber} · ${STATUS_META[detail.status]?.label || detail.status}` : 'Transfer'}
        size="lg"
        confirmOnDirty={false}
      >
        {detail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: 12, background: 'var(--c-bg)', borderRadius: 8, border: '1px solid var(--c-border)', fontSize: 13 }}>
              <div>
                <div className="muted" style={{ fontSize: 11 }}>ROUTE</div>
                <strong>{branchMap.get(detail.fromBranchId) || detail.fromBranchId} → {branchMap.get(detail.toBranchId) || detail.toBranchId}</strong>
                <div className="muted" style={{ marginTop: 4 }}>Date: {detail.transferDate}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 11 }}>DISPATCH &amp; CUSTODY</div>
                <div>Driver: <strong>{detail.driverName || '—'}</strong> {detail.vehiclePlate ? `(${detail.vehiclePlate})` : ''}</div>
                <div className="muted" style={{ marginTop: 2 }}>Prepared: {detail.preparedBy || '—'} · Inspector: {detail.inspectorName || '—'}</div>
                {detail.receiverName ? <div className="muted">Received by: <strong>{detail.receiverName}</strong></div> : null}
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Batch / Shade</th>
                    <th>Unit</th>
                    <th className="is-num">Sent Qty</th>
                    {(detail.status === 'in_transit' || detail.status === 'completed') ? <th className="is-num">Received Qty</th> : null}
                    {(detail.status === 'in_transit' || detail.status === 'completed') ? <th className="is-num">Damage</th> : null}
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
                      <td>{l.unit || 'pcs'}</td>
                      <td className="is-num"><strong>{l.qty}</strong></td>
                      {detail.status === 'in_transit' ? (
                        <>
                          <td style={{ width: 95 }}>
                            <Input
                              type="number" min="0" step="any"
                              value={receiveDrafts[l.id]?.receivedQty ?? l.qty}
                              onChange={(e) => setReceiveDrafts((prev) => ({
                                ...prev,
                                [l.id]: { ...(prev[l.id] || {}), receivedQty: e.target.value },
                              }))}
                            />
                          </td>
                          <td style={{ width: 80 }}>
                            <Input
                              type="number" min="0" step="any"
                              value={receiveDrafts[l.id]?.damageQty ?? 0}
                              onChange={(e) => setReceiveDrafts((prev) => ({
                                ...prev,
                                [l.id]: { ...(prev[l.id] || {}), damageQty: e.target.value },
                              }))}
                            />
                          </td>
                        </>
                      ) : detail.status === 'completed' ? (
                        <>
                          <td className="is-num">{l.receivedQty ?? l.qty}</td>
                          <td className="is-num">{l.damageQty || 0}</td>
                        </>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detail.status === 'in_transit' ? (
              <div style={{ display: 'flex', alignItems: 'end', gap: 12, padding: 12, background: 'rgba(16, 185, 129, 0.06)', border: '1px solid rgba(16, 185, 129, 0.2)', borderRadius: 8 }}>
                <label className="field" style={{ flex: 1, margin: 0 }}>
                  <span className="field__label">Received By (Destination Warehouse)</span>
                  <Input
                    list="transfer-staff-names"
                    value={receiverName}
                    onChange={(e) => setReceiverName(e.target.value)}
                    placeholder="Receiver name…"
                  />
                </label>
                <Button variant="primary" onClick={() => handleTransition('receive')} disabled={acting}>
                  {acting ? 'Confirming…' : 'Confirm Receipt & Credit Stock'}
                </Button>
              </div>
            ) : null}

            {detail.notes ? <p className="muted" style={{ margin: 0 }}>Notes: {detail.notes}</p> : null}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 10, borderTop: '1px solid var(--c-border)' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={() => setPrintDoc(detail)}>Print Transfer Voucher</Button>
                {detail.status === 'draft' ? (
                  <>
                    <Button variant="ghost" onClick={() => openEditComposer(detail.id)}>Edit</Button>
                    <Button variant="primary" onClick={() => handleTransition('dispatch')} disabled={acting}>Dispatch (In Transit)</Button>
                    <Button onClick={() => handleTransition('receive')} disabled={acting}>Complete Now</Button>
                  </>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(detail.status === 'draft' || detail.status === 'in_transit') ? (
                  <Button variant="ghost" onClick={() => handleTransition('cancel')} disabled={acting}>Cancel Transfer</Button>
                ) : null}
                {(detail.status === 'draft' || detail.status === 'cancelled') ? (
                  <Button variant="ghost" onClick={() => handleDelete(detail.id)} disabled={acting}>Delete</Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* UNIVERSAL PRINT PREVIEW (A4 / A5 / 80mm / Custom) */}
      <PrintPreviewModal
        open={printDoc !== null}
        onClose={() => setPrintDoc(null)}
        title={printDoc ? `Print Transfer ${printDoc.transferNumber}` : 'Print Transfer'}
        defaultPaper="a4"
        bodyHtml={printDoc ? buildTransferPrintHtml(printDoc, { companyName: activeCompany?.name, branchMap }) : ''}
      />
    </div>
  );
}
