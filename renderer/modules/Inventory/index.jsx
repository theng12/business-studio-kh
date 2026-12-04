import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Select } from '../../components/ui.jsx';
import { selectSettingsTab } from '../Settings/settingsTabs.js';
import { formatDate } from '../../lib/format.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
function fmtNum(n) {
  return (Number(n) || 0).toLocaleString();
}

/* ─── 1. Inventory Overview ───────────────────────────────────────── */

export function InventoryOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const categories = useAppStore((s) => s.categories) ?? [];
  const brands = useAppStore((s) => s.brands) ?? [];
  const setActiveModule = useAppStore((s) => s.setActiveModule);

  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [days, setDays] = useState('30');
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!activeCompanyId) return;
    window.api.branches?.list?.(activeCompanyId)
      .then((b) => setBranches(Array.isArray(b) ? b : []))
      .catch(() => {});
  }, [activeCompanyId]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.inventory.overview(activeCompanyId, {
      branchId: branchId || undefined,
      categoryId: categoryId || undefined,
      brandId: brandId || undefined,
      days: Number(days) || 30,
    }).catch(() => null);
    setData(res);
  }, [activeCompanyId, branchId, categoryId, brandId, days]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Inventory Overview" /><NoCompanyState purpose="view inventory" /></div>;

  const d = data || {
    productCount: 0, onHandQty: 0, stockCostValue: 0, stockRetailValue: 0,
    onPurchaseOrder: 0, delivering: 0, soldInPeriod: 0, daysOfInventory: null,
    outOfStock: 0, lowStock: 0, noSale90: 0, topProducts: [], categoryBreakdown: [],
  };
  const maxOnHand = Math.max(1, ...d.topProducts.map((p) => p.onHand));
  const totalCatVal = Math.max(1, d.categoryBreakdown.reduce((s, c) => s + c.value, 0));

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Inventory Overview"
        subtitle="Multi-warehouse stock valuation, movement velocity, and dead-stock alerts."
        actions={<Button size="sm" onClick={load}>Refresh</Button>}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {branches.length > 0 ? (
          <label className="field">
            <span className="field__label">Warehouse</span>
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All warehouses</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </label>
        ) : null}
        <label className="field">
          <span className="field__label">Category</span>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </label>
        <label className="field">
          <span className="field__label">Brand</span>
          <Select value={brandId} onChange={(e) => setBrandId(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </label>
        <label className="field">
          <span className="field__label">Sales period</span>
          <Select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last 12 months</option>
          </Select>
        </label>
      </div>

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-card__label">Products</div><div className="stat-card__value">{fmtNum(d.productCount)}</div></div>
        <div className="stat-card"><div className="stat-card__label">On Hand (qty)</div><div className="stat-card__value">{fmtNum(d.onHandQty)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Stock Value (cost)</div><div className="stat-card__value">{fmtUsd(d.stockCostValue)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Retail Value</div><div className="stat-card__value">{fmtUsd(d.stockRetailValue)}</div></div>
      </div>

      <div className="dash-grid">
        <section className="dash-panel">
          <h2 className="section-title">Stock activity</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
            <div><div className="muted" style={{ fontSize: 11 }}>On Purchase Order</div><strong style={{ fontSize: 18 }}>{fmtNum(d.onPurchaseOrder)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Delivering</div><strong style={{ fontSize: 18 }}>{fmtNum(d.delivering)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Sold ({days}d)</div><strong style={{ fontSize: 18 }}>{fmtNum(d.soldInPeriod)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Days of Inventory</div><strong style={{ fontSize: 18 }}>{d.daysOfInventory != null ? `${fmtNum(d.daysOfInventory)} d` : '—'}</strong></div>
          </div>
        </section>

        <section className="dash-panel">
          <h2 className="section-title">Stock alerts</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div style={{ cursor: 'pointer' }} onClick={() => setActiveModule('stocklist')}>
              <div className="muted" style={{ fontSize: 11 }}>Out of Stock</div>
              <strong style={{ fontSize: 18, color: d.outOfStock > 0 ? '#dc2626' : undefined }}>{fmtNum(d.outOfStock)}</strong>
            </div>
            <div style={{ cursor: 'pointer' }} onClick={() => setActiveModule('stocklist')}>
              <div className="muted" style={{ fontSize: 11 }}>Low Stock</div>
              <strong style={{ fontSize: 18, color: d.lowStock > 0 ? '#d97706' : undefined }}>{fmtNum(d.lowStock)}</strong>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 11 }}>No Sale 90+ Days</div>
              <strong style={{ fontSize: 18, color: d.noSale90 > 0 ? '#d97706' : undefined }}>{fmtNum(d.noSale90)}</strong>
            </div>
          </div>
        </section>
      </div>

      <div className="dash-grid">
        <section className="dash-panel">
          <header className="dash-panel__head">
            <h2 className="section-title">Stock by product</h2>
            <button type="button" className="dash-panel__link" onClick={() => setActiveModule('stocklist')}>Stock List →</button>
          </header>
          {d.topProducts.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No stock quantities recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {d.topProducts.map((p) => (
                <div key={p.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ fontWeight: 500 }}>{p.name} <span className="muted">({p.sku})</span></span>
                    <strong>{fmtNum(p.onHand)}</strong>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: 'var(--c-hover-bg)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.max(2, (p.onHand / maxOnHand) * 100)}%`, background: '#6366f1', borderRadius: 99 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="dash-panel">
          <h2 className="section-title">Stock value by category</h2>
          {d.categoryBreakdown.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Assign categories &amp; costs to see valuation breakdown.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {d.categoryBreakdown.map((c) => (
                <div key={c.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span>{c.name}</span>
                    <strong>{fmtUsd(c.value)} ({Math.round((c.value / totalCatVal) * 100)}%)</strong>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: 'var(--c-hover-bg)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.max(2, (c.value / totalCatVal) * 100)}%`, background: '#10b981', borderRadius: 99 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ─── 2. Stock List ───────────────────────────────────────────────── */

export function StockList() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [list, brs] = await Promise.all([
      window.api.inventory.listStock(activeCompanyId, { search }).catch(() => []),
      window.api.branches?.list?.(activeCompanyId).catch(() => []) ?? Promise.resolve([]),
    ]);
    setRows(Array.isArray(list) ? list : []);
    setBranches(Array.isArray(brs) ? brs : []);
  }, [activeCompanyId, search]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Stock List" /><NoCompanyState purpose="view stock" /></div>;

  const visible = rows
    .map((r) => {
      if (!branchId) return r;
      const whQty = (r.warehouses || [])
        .filter((w) => w.branchId === branchId)
        .reduce((s, w) => s + (Number(w.qty) || 0), 0);
      return { ...r, stockQty: whQty };
    })
    .filter((r) => {
      if (statusFilter === 'out') return r.stockQty <= 0;
      if (statusFilter === 'low') return r.reorderPoint != null && r.stockQty > 0 && r.stockQty <= r.reorderPoint;
      if (statusFilter === 'in') return r.stockQty > 0;
      return true;
    });

  return (
    <div className="page">
      <PageHeader title="Stock List" subtitle="On-hand quantities, reorder points, and stock valuation across warehouses." />
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, name, barcode…" style={{ flex: 1, minWidth: 220 }} />
        {branches.length > 0 ? (
          <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} style={{ width: 190 }}>
            <option value="">All warehouses</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        ) : null}
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 160 }}>
          <option value="">All stock levels</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </Select>
        <Button onClick={load}>Refresh</Button>
      </div>
      {visible.length === 0 ? (
        <EmptyState title="No products found" body="Add products in Product Library or adjust your filter." />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Product</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Category</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>On Hand</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Unit Cost</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Stock Value</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 600 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{r.sku}{r.barcode ? ` · ${r.barcode}` : ''}</div>
                  </td>
                  <td style={{ padding: '10px 14px' }}>{r.categoryName || '—'}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtNum(r.stockQty)} {r.unit}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.unitCost)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.stockQty * r.unitCost)}</td>
                  <td style={{ padding: '10px 14px' }}>
                    {r.stockQty <= 0 ? <Badge tone="amber">Out of stock</Badge>
                      : r.reorderPoint != null && r.stockQty <= r.reorderPoint ? <Badge tone="amber">Low stock</Badge>
                        : <Badge tone="emerald">In stock</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ─── 3. Stock Transfer (Full-page 2-column ERP Composer & Dispatch Voucher) ─ */
export { StockTransferPage as StockTransfer } from './StockTransferPage.jsx';

/* ─── 4. Stock Adjustment (Full-page ERP Composer, Approval & Print Voucher) ─ */
export { StockAdjustmentPage as StockAdjustment } from './StockAdjustmentPage.jsx';

/* ─── 5. Stock History ────────────────────────────────────────────── */

export function StockHistory() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.inventory.listMovements(activeCompanyId, { search }).catch(() => []);
    setRows(Array.isArray(list) ? list : []);
  }, [activeCompanyId, search]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Stock History" /><NoCompanyState purpose="view stock history" /></div>;

  return (
    <div className="page">
      <PageHeader title="Stock History" subtitle="Chronological stock ledger across transfers, adjustments, and warehouse movements." />
      <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, product, ref #, batch lot…" style={{ flex: 1 }} />
        <Button onClick={load}>Refresh</Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No stock movements recorded yet" body="Stock transfers and adjustments appear here automatically." />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Product</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Type</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Ref / Batch</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Change</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px' }}>{formatDate(m.createdAt)}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 500 }}>{m.productName}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{m.sku}</div>
                  </td>
                  <td style={{ padding: '10px 14px', textTransform: 'capitalize' }}>{m.movementType.replace('_', ' ')}</td>
                  <td style={{ padding: '10px 14px' }}>{m.refNumber || '—'}{m.batchLot ? ` · Lot ${m.batchLot}` : ''}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{m.balanceAfter != null ? fmtNum(m.balanceAfter) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ─── 6. Expiry Report ────────────────────────────────────────────── */

export function ExpiryReport() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [rows, setRows] = useState([]);

  useEffect(() => {
    if (!activeCompanyId) return;
    window.api.inventory.expiryReport(activeCompanyId).then((r) => setRows(Array.isArray(r) ? r : [])).catch(() => {});
  }, [activeCompanyId]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Expiry Report" /><NoCompanyState purpose="view expiring stock" /></div>;

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="page">
      <PageHeader title="Expiry Report" subtitle="Track expiry dates for adhesives, tile grout, sealants, and waterproofing materials." />
      {rows.length === 0 ? (
        <EmptyState title="No products with expiry dates" body="Set an expiry date on adhesives, grout, or chemical products in Product Library to track them here." />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Product</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>On Hand</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Expiry Date</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px' }}><strong>{p.name}</strong> <span className="muted">({p.sku})</span></td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(p.stockQty)}</td>
                  <td style={{ padding: '10px 14px' }}>{p.expiryDate}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <Badge tone={p.expiryDate <= today ? 'amber' : 'emerald'}>{p.expiryDate <= today ? 'Expired' : 'Active'}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ─── 7. Warehouse List (connects to existing Branches) ───────────── */

export function WarehouseList() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [branches, setBranches] = useState([]);

  useEffect(() => {
    if (!activeCompanyId) return;
    window.api.branches?.list?.(activeCompanyId).then((r) => setBranches(Array.isArray(r) ? r : [])).catch(() => {});
  }, [activeCompanyId]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Warehouse List" /><NoCompanyState purpose="manage warehouses" /></div>;

  function openBranchesSettings() {
    selectSettingsTab('branches');
    setActiveModule('settings');
  }

  return (
    <div className="page">
      <PageHeader
        title="Warehouse & Location List"
        subtitle="Unified locations: every branch can hold stock as a warehouse, while storage-only warehouses do not need POS sales."
        actions={<Button onClick={openBranchesSettings}>Manage Locations in Settings → Branches</Button>}
      />
      {branches.length === 0 ? (
        <EmptyState title="No warehouses yet" body="Add your warehouses and sales branches (e.g. KienSvay, VengSreng, Temp Warehouse) in Settings → Company & Branches." action={<Button variant="primary" onClick={openBranchesSettings}>Open Branches &amp; Warehouses</Button>} />
      ) : (
        <div className="stat-grid">
          {branches.map((b) => (
            <div key={b.id} className="stat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div className="stat-card__label">Location</div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Badge tone="blue">Warehouse</Badge>
                  {!/temp|storage|warehouse\s*only/i.test(b.name || '') ? <Badge tone="emerald">Sales Branch</Badge> : null}
                </div>
              </div>
              <div className="stat-card__value" style={{ fontSize: 18 }}>{b.name}</div>
              {b.address ? <div className="stat-card__hint">{b.address}</div> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
