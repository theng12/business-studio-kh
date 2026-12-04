import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { ProductPicker, SupplierPicker } from '../../components/EntityPickers.jsx';
import { HistoryModal } from '../../components/HistoryModal.jsx';
import { formatDate } from '../../lib/format.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/* ─── Purchase-In (Goods Receipt with Damage/Shortage Tracking) ────── */

export function PurchaseIn() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [branches, setBranches] = useState([]);
  const [summary, setSummary] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [receivedDate, setReceivedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [pickProductId, setPickProductId] = useState('');
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const [historyItem, setHistoryItem] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [recs, sups, prods, brs, sum] = await Promise.all([
      window.api.purchasingOps.listReceipts(activeCompanyId).catch(() => []),
      window.api.suppliers?.list?.(activeCompanyId).catch(() => []) ?? Promise.resolve([]),
      window.api.products.list(activeCompanyId, {}).catch(() => []),
      window.api.branches?.list?.(activeCompanyId).catch(() => []) ?? Promise.resolve([]),
      window.api.purchasingOps.summary(activeCompanyId).catch(() => null),
    ]);
    setReceipts(Array.isArray(recs) ? recs : []);
    setSuppliers(Array.isArray(sups) ? sups : []);
    setProducts(Array.isArray(prods) ? prods : []);
    setBranches(Array.isArray(brs) ? brs : []);
    setSummary(sum);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  function addLine() {
    const p = products.find((x) => x.id === pickProductId);
    if (!p) return;
    setLines((prev) => [
      ...prev,
      { productId: p.id, sku: p.sku, name: p.name || p.sku, receivedQty: 1, damagedQty: 0, unitCost: Number(p.priceWholesale || p.priceRetail || 0) },
    ]);
    setPickProductId('');
  }

  async function handleSave() {
    if (!lines.length) { addToast('Add at least one received product line', 'error'); return; }
    setSaving(true);
    try {
      const rec = await window.api.purchasingOps.createReceipt({
        companyId: activeCompanyId,
        supplierId: supplierId || null,
        branchId: branchId || null,
        receivedDate,
        notes,
        lines,
      });
      setCreateOpen(false);
      setLines([]);
      setNotes('');
      addToast(`Recorded ${rec.receiptNumber} — stock updated`, 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Purchase-In" /><NoCompanyState purpose="receive stock" /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Purchase-In (Goods Receipt)"
        subtitle="Receive incoming supplier shipments into warehouse stock and log any damaged or broken items."
        actions={<Button variant="primary" onClick={() => setCreateOpen(true)}>+ Receive Stock</Button>}
      />

      {summary ? (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          <div className="stat-card"><div className="stat-card__label">Open POs</div><div className="stat-card__value">{summary.openOrders}</div></div>
          <div className="stat-card"><div className="stat-card__label">Open PO Value</div><div className="stat-card__value">{fmtUsd(summary.openOrderValue)}</div></div>
          <div className="stat-card"><div className="stat-card__label">Low Stock SKUs</div><div className="stat-card__value">{summary.lowStockCount}</div></div>
          <div className="stat-card"><div className="stat-card__label">Missing Product Photos</div><div className="stat-card__value">{summary.missingPhotoCount}</div></div>
        </div>
      ) : null}

      {receipts.length === 0 ? (
        <EmptyState
          title="No Purchase-In receipts yet"
          body="Record incoming container or local supplier deliveries here. Stock counts increment automatically."
          action={<Button variant="primary" onClick={() => setCreateOpen(true)}>+ Receive Stock</Button>}
        />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Receipt #</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Supplier</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Lines</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Damaged</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Total</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{r.receiptNumber}</td>
                  <td style={{ padding: '10px 14px' }}>{r.supplierName || '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{r.receivedDate || formatDate(r.createdAt)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{r.lineCount}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    {r.damagedQty > 0 ? <Badge tone="amber">{r.damagedQty} damaged</Badge> : '0'}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.totalAmount)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryItem(r)}>History</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} title="Receive Stock (Purchase-In)" onClose={() => setCreateOpen(false)} size="xl">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Supplier</span>
              <SupplierPicker
                companyId={activeCompanyId}
                value={supplierId}
                onSelect={(s) => setSupplierId(s?.id || '')}
              />
            </label>
            <label className="field">
              <span className="field__label">Warehouse / Branch</span>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">Default warehouse</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </label>
          </div>
          <label className="field">
            <span className="field__label">Received date</span>
            <Input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: 1 }}>
              <span className="field__label">Add received product</span>
              <ProductPicker products={products} value={pickProductId} onChange={(id) => setPickProductId(id)} />
            </label>
            <Button onClick={addLine} disabled={!pickProductId}>+ Add</Button>
          </div>
          {lines.length > 0 ? (
            <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 74px 74px 92px 60px', gap: 8, fontSize: 11 }} className="muted">
                <span>Product</span><span>Good Qty</span><span>Damaged</span><span>Unit Cost</span><span />
              </div>
              {lines.map((l, idx) => (
                <div key={`${l.productId}-${idx}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 74px 74px 92px 60px', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontSize: 12, fontWeight: 500 }}>{l.name} <span className="muted">({l.sku})</span></div>
                  <Input type="number" min="0" value={l.receivedQty} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, receivedQty: Number(e.target.value) || 0 } : x)))} />
                  <Input type="number" min="0" value={l.damagedQty} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, damagedQty: Number(e.target.value) || 0 } : x)))} />
                  <Input type="number" min="0" step="0.01" value={l.unitCost} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitCost: Number(e.target.value) || 0 } : x)))} />
                  <Button size="sm" variant="ghost" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>✕</Button>
                </div>
              ))}
            </div>
          ) : null}
          <label className="field">
            <span className="field__label">Receiving / Damage Notes</span>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Container #, broken box claim notes…" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={saving || !lines.length} onClick={handleSave}>{saving ? 'Saving…' : 'Confirm Receipt'}</Button>
          </div>
        </div>
      </Modal>

      <HistoryModal
        open={Boolean(historyItem)}
        onClose={() => setHistoryItem(null)}
        entityType="purchase_receipt"
        entityId={historyItem?.id}
        title={historyItem ? `History · ${historyItem.receiptNumber}` : 'History'}
      />
    </div>
  );
}

/* ─── Purchase Return ─────────────────────────────────────────────── */

export function PurchaseReturn() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [returns, setReturns] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [reason, setReason] = useState('');
  const [deductStock, setDeductStock] = useState(true);
  const [pickProductId, setPickProductId] = useState('');
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const [historyItem, setHistoryItem] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [rets, sups, prods] = await Promise.all([
      window.api.purchasingOps.listReturns(activeCompanyId).catch(() => []),
      window.api.suppliers?.list?.(activeCompanyId).catch(() => []) ?? Promise.resolve([]),
      window.api.products.list(activeCompanyId, {}).catch(() => []),
    ]);
    setReturns(Array.isArray(rets) ? rets : []);
    setSuppliers(Array.isArray(sups) ? sups : []);
    setProducts(Array.isArray(prods) ? prods : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  function addLine() {
    const p = products.find((x) => x.id === pickProductId);
    if (!p) return;
    setLines((prev) => [...prev, { productId: p.id, sku: p.sku, name: p.name || p.sku, qty: 1, unitCost: Number(p.priceWholesale || p.priceRetail || 0) }]);
    setPickProductId('');
  }

  async function handleSave() {
    if (!lines.length) { addToast('Add at least one item to return', 'error'); return; }
    setSaving(true);
    try {
      const ret = await window.api.purchasingOps.createReturn({
        companyId: activeCompanyId,
        supplierId: supplierId || null,
        reason,
        deductStock,
        lines,
      });
      setCreateOpen(false);
      setLines([]);
      setReason('');
      addToast(`Recorded ${ret.returnNumber}`, 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Purchase Return" /><NoCompanyState purpose="record supplier returns" /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Purchase Return"
        subtitle="Return damaged, defective, or wrong items to suppliers and credit your supplier statement."
        actions={<Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Purchase Return</Button>}
      />

      {returns.length === 0 ? (
        <EmptyState
          title="No purchase returns yet"
          body="Log supplier returns here to deduct stock and reduce the supplier payable balance."
          action={<Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Purchase Return</Button>}
        />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Return #</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Supplier</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Reason</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Credit Value</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{r.returnNumber}</td>
                  <td style={{ padding: '10px 14px' }}>{r.supplierName || '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{r.reason || '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{r.returnDate || formatDate(r.createdAt)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.totalAmount)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryItem(r)}>History</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} title="New Purchase Return" onClose={() => setCreateOpen(false)} size="xl">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Supplier</span>
            <SupplierPicker
              companyId={activeCompanyId}
              value={supplierId}
              onSelect={(s) => setSupplierId(s?.id || '')}
            />
          </label>
          <label className="field">
            <span className="field__label">Reason</span>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged in transit, wrong model, defective…" />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={deductStock} onChange={(e) => setDeductStock(e.target.checked)} />
            Deduct returned quantity from inventory stock
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: 1 }}>
              <span className="field__label">Add item</span>
              <ProductPicker products={products} value={pickProductId} onChange={(id) => setPickProductId(id)} />
            </label>
            <Button onClick={addLine} disabled={!pickProductId}>+ Add</Button>
          </div>
          {lines.length > 0 ? (
            <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lines.map((l, idx) => (
                <div key={`${l.productId}-${idx}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 74px 92px 60px', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontSize: 12, fontWeight: 500 }}>{l.name} <span className="muted">({l.sku})</span></div>
                  <Input type="number" min="1" value={l.qty} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) || 1 } : x)))} />
                  <Input type="number" min="0" step="0.01" value={l.unitCost} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitCost: Number(e.target.value) || 0 } : x)))} />
                  <Button size="sm" variant="ghost" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>✕</Button>
                </div>
              ))}
            </div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={saving || !lines.length} onClick={handleSave}>{saving ? 'Saving…' : 'Save Return'}</Button>
          </div>
        </div>
      </Modal>

      <HistoryModal
        open={Boolean(historyItem)}
        onClose={() => setHistoryItem(null)}
        entityType="purchase_return"
        entityId={historyItem?.id}
        title={historyItem ? `History · ${historyItem.returnNumber}` : 'History'}
      />
    </div>
  );
}

/* ─── Supplier Statement (Payables Ledger) ────────────────────────── */

export function SupplierStatement() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('bank');
  const [payRef, setPayRef] = useState('');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.purchasingOps.supplierStatements(activeCompanyId).catch(() => []);
    setRows(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function openSupplier(row) {
    setSelected(row);
    const entries = await window.api.purchasingOps.supplierLedger(activeCompanyId, row.supplierId).catch(() => []);
    setLedger(Array.isArray(entries) ? entries : []);
  }

  async function handlePay() {
    if (!selected) return;
    const amt = Number(payAmount);
    if (!(amt > 0)) { addToast('Enter a valid amount', 'error'); return; }
    try {
      await window.api.purchasingOps.recordSupplierPayment({
        companyId: activeCompanyId,
        supplierId: selected.supplierId,
        amount: amt,
        method: payMethod,
        reference: payRef,
      });
      setPayOpen(false);
      setPayAmount('');
      setPayRef('');
      addToast(`Recorded supplier payment of ${fmtUsd(amt)}`, 'success');
      await load();
      await openSupplier(selected);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Supplier Statement" /><NoCompanyState purpose="view supplier statements" /></div>;

  const totalPayable = rows.reduce((s, r) => s + r.balanceDue, 0);

  return (
    <div className="page">
      <PageHeader
        title="Supplier Statement"
        subtitle="Track goods received, returns, payments, and balance due per supplier."
        actions={<Badge tone={totalPayable > 0 ? 'amber' : 'emerald'}>Total Payable: {fmtUsd(totalPayable)}</Badge>}
      />

      {rows.length === 0 ? (
        <EmptyState title="No suppliers yet" body="Add suppliers in Supplier List to track their statements and payments." />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Supplier</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>POs</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Received</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Returned</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Paid</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance Due</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.supplierId} style={{ borderTop: '1px solid var(--c-border)', cursor: 'pointer' }} onClick={() => openSupplier(r)}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>
                    <div>{r.supplierName}</div>
                    {r.country ? <div className="muted" style={{ fontSize: 11 }}>{r.country}</div> : null}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{r.poCount}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.totalReceived)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.totalReturned)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.totalPaid)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700 }}>{fmtUsd(r.balanceDue)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" onClick={() => openSupplier(r)}>Statement</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(selected)} title={`Statement · ${selected?.supplierName || ''}`} onClose={() => setSelected(null)} size="xl">
        {selected ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>Balance Due: <strong>{fmtUsd(selected.balanceDue)}</strong></div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button size="sm" onClick={() => window.print()}>Print</Button>
                <Button size="sm" variant="primary" onClick={() => { setPayAmount(String(selected.balanceDue || '')); setPayOpen(true); }}>+ Record Payment</Button>
              </div>
            </div>
            {ledger.length === 0 ? (
              <p className="muted">No receipts, returns, or payments recorded for this supplier yet.</p>
            ) : (
              <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, overflow: 'hidden' }}>
                <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Date</th>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Type</th>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Ref</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>Debit (+)</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>Credit (−)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((e) => (
                      <tr key={e.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                        <td style={{ padding: '8px 12px' }}>{e.date || formatDate(e.ts)}</td>
                        <td style={{ padding: '8px 12px', textTransform: 'capitalize' }}>{e.kind}</td>
                        <td style={{ padding: '8px 12px' }}>{e.ref}{e.notes ? ` · ${e.notes}` : ''}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>{e.debit > 0 ? fmtUsd(e.debit) : '—'}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>{e.credit > 0 ? fmtUsd(e.credit) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal open={payOpen} title={`Pay ${selected?.supplierName || ''}`} onClose={() => setPayOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Amount (USD) *</span>
            <Input type="number" min="0" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">Method</span>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="bank">Bank / TT Wire</option>
              <option value="aba">ABA</option>
              <option value="cash">Cash</option>
            </Select>
          </label>
          <label className="field">
            <span className="field__label">Reference</span>
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Wire ref / TT slip #" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handlePay}>Save Payment</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
