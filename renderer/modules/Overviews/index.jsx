import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button, Select } from '../../components/ui.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtNum(n) {
  return (Number(n) || 0).toLocaleString();
}

/* ─── Sales Overview ──────────────────────────────────────────────── */

export function SalesOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [days, setDays] = useState('30');
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.inventory.salesOverview(activeCompanyId, { days: Number(days) || 30 }).catch(() => null);
    setData(res);
  }, [activeCompanyId, days]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Sales Overview" /><NoCompanyState purpose="view sales overview" /></div>;

  const d = data || { revenue: 0, netSales: 0, returnTotal: 0, unpaidBalance: 0, posCount: 0, invoiceCount: 0, quotationCount: 0, orderCount: 0, topSelling: [] };

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Sales Overview"
        subtitle="Revenue, receivables, order pipeline, and top-selling products."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Select value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 150 }}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 12 months</option>
            </Select>
            <Button variant="primary" size="sm" onClick={() => setActiveModule('possale')}>Open POS</Button>
          </div>
        }
      />

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-card__label">Gross Sales</div><div className="stat-card__value">{fmtUsd(d.revenue)}</div><div className="stat-card__hint">{d.posCount} POS · {d.invoiceCount} Invoices</div></div>
        <div className="stat-card"><div className="stat-card__label">Net Sales</div><div className="stat-card__value">{fmtUsd(d.netSales)}</div><div className="stat-card__hint">Returns: {fmtUsd(d.returnTotal)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Unpaid Receivables</div><div className="stat-card__value">{fmtUsd(d.unpaidBalance)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Pipeline</div><div className="stat-card__value">{d.quotationCount + d.orderCount}</div><div className="stat-card__hint">{d.quotationCount} quotes · {d.orderCount} orders</div></div>
      </div>

      <section className="dash-panel">
        <h2 className="section-title">Top selling products</h2>
        {d.topSelling.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Complete a POS sale or invoice to see top products here.</p>
        ) : (
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Product</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Qty Sold</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {d.topSelling.map((t) => (
                <tr key={`${t.sku}-${t.name}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '8px 10px' }}><strong>{t.name}</strong> <span className="muted">({t.sku})</span></td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{fmtNum(t.qty)}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(t.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

/* ─── Purchasing Overview ─────────────────────────────────────────── */

export function PurchasingOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [summary, setSummary] = useState(null);
  const [statements, setStatements] = useState([]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [sum, stmts] = await Promise.all([
      window.api.purchasingOps.summary(activeCompanyId).catch(() => null),
      window.api.purchasingOps.supplierStatements(activeCompanyId).catch(() => []),
    ]);
    setSummary(sum);
    setStatements(Array.isArray(stmts) ? stmts : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Purchasing Overview" /><NoCompanyState purpose="view purchasing overview" /></div>;

  const s = summary || { openOrders: 0, openOrderValue: 0, orderedThisMonth: 0, lateDeliveries: 0, lowStockCount: 0, missingPhotoCount: 0 };
  const totalPayable = statements.reduce((acc, r) => acc + r.balanceDue, 0);

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Purchasing Overview"
        subtitle="Open purchase orders, supplier payables, late deliveries, and replenishment alerts."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button size="sm" onClick={() => setActiveModule('purchasein')}>Receive Stock</Button>
            <Button variant="primary" size="sm" onClick={() => setActiveModule('purchaseorders')}>Purchase Orders</Button>
          </div>
        }
      />

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-card__label">Open Orders</div><div className="stat-card__value">{fmtNum(s.openOrders)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Open Order Value</div><div className="stat-card__value">{fmtUsd(s.openOrderValue)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Ordered This Month</div><div className="stat-card__value">{fmtUsd(s.orderedThisMonth)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Late Deliveries</div><div className="stat-card__value">{fmtNum(s.lateDeliveries)}</div></div>
      </div>

      <div className="dash-grid">
        <section className="dash-panel">
          <h2 className="section-title">Replenishment &amp; Catalogue Alerts</h2>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <div><div className="muted" style={{ fontSize: 12 }}>Low Stock SKUs</div><strong style={{ fontSize: 20 }}>{fmtNum(s.lowStockCount)}</strong></div>
            <div><div className="muted" style={{ fontSize: 12 }}>SKUs Missing Photos</div><strong style={{ fontSize: 20 }}>{fmtNum(s.missingPhotoCount)}</strong></div>
            <div><div className="muted" style={{ fontSize: 12 }}>Supplier Payable Balance</div><strong style={{ fontSize: 20 }}>{fmtUsd(totalPayable)}</strong></div>
          </div>
        </section>

        <section className="dash-panel">
          <header className="dash-panel__head">
            <h2 className="section-title">Supplier Balances</h2>
            <button type="button" className="dash-panel__link" onClick={() => setActiveModule('supplierstatement')}>Full Statements →</button>
          </header>
          {statements.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No suppliers yet.</p>
          ) : (
            <ul className="dash-list">
              {statements.slice(0, 6).map((st) => (
                <li key={st.supplierId} className="dash-list__row">
                  <span className="dash-list__name">{st.supplierName}</span>
                  <span className="dash-list__meta">Due: <strong>{fmtUsd(st.balanceDue)}</strong></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/* ─── Product Overview (with Price Checks Health Panel) ───────────── */

export function ProductOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const allProducts = useAppStore((s) => s.allProducts) ?? [];
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const setCompanyAttentionFilter = useAppStore((s) => s.setCompanyAttentionFilter);
  const setHasImagesFilter = useAppStore((s) => s.setHasImagesFilter);
  const [days, setDays] = useState('30');
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.inventory.productOverview(activeCompanyId, { days: Number(days) || 30 }).catch(() => null);
    setData(res);
  }, [activeCompanyId, days]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Product Overview" /><NoCompanyState purpose="view product overview" /></div>;

  const d = data || {
    totalProducts: 0, productsSold: 0, salesRevenue: 0, grossProfit: 0, marginPct: 0, qtySold: 0,
    notSoldInPeriod: 0, neverSold: 0, withVariants: 0, missingImages: 0,
    priceChecks: { noRetailPrice: 0, noWholesalePrice: 0, wholesaleAboveRetail: 0, costAtOrAboveRetail: 0, marginUnder10: 0 },
  };
  const pc = d.priceChecks;

  const bundleCount = allProducts.filter((p) => p.productType === 'bundle').length;
  const serviceCount = allProducts.filter((p) => p.productType === 'service').length;
  const goodsCount = Math.max(0, (d.totalProducts || allProducts.length) - bundleCount - serviceCount);

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Product Overview"
        subtitle="Sales performance, catalogue completeness, and automated price health checks."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Select value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 150 }}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 12 months</option>
            </Select>
            <Button size="sm" onClick={load}>Refresh</Button>
          </div>
        }
      />

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-card__label">Products</div><div className="stat-card__value">{fmtNum(d.totalProducts)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Products Sold</div><div className="stat-card__value">{fmtNum(d.productsSold)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Sales ({days}d)</div><div className="stat-card__value">{fmtUsd(d.salesRevenue)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Gross Profit</div><div className="stat-card__value">{fmtUsd(d.grossProfit)}</div><div className="stat-card__hint">{d.marginPct}% margin · {fmtNum(d.qtySold)} qty</div></div>
      </div>

      <div className="dash-grid">
        <section className="dash-panel" style={{ minHeight: 0 }}>
          <header className="dash-panel__head">
            <h2 className="section-title">Catalogue Health</h2>
            <button
              type="button"
              className="dash-panel__link"
              onClick={() => { setHasImagesFilter('without'); setActiveModule('library'); }}
            >
              Missing photos →
            </button>
          </header>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
            <div><div className="muted" style={{ fontSize: 11 }}>Physical Goods</div><strong style={{ fontSize: 18 }}>{fmtNum(goodsCount)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Bundles / Kits</div><strong style={{ fontSize: 18 }}>{fmtNum(bundleCount)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Services</div><strong style={{ fontSize: 18 }}>{fmtNum(serviceCount)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Not sold ({days}d)</div><strong style={{ fontSize: 18 }}>{fmtNum(d.notSoldInPeriod)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Never sold</div><strong style={{ fontSize: 18, color: '#d97706' }}>{fmtNum(d.neverSold)}</strong></div>
            <div><div className="muted" style={{ fontSize: 11 }}>Missing images</div><strong style={{ fontSize: 18, color: d.missingImages > 0 ? '#d97706' : undefined }}>{fmtNum(d.missingImages)}</strong></div>
          </div>
        </section>

        <section className="dash-panel" style={{ minHeight: 0 }}>
          <header className="dash-panel__head">
            <h2 className="section-title">Price checks</h2>
            <button
              type="button"
              className="dash-panel__link"
              onClick={() => { setCompanyAttentionFilter('missingPrice'); setActiveModule('library'); }}
            >
              Fix in Library →
            </button>
          </header>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
            <div><strong style={{ color: pc.noRetailPrice > 0 ? '#dc2626' : undefined, fontSize: 18 }}>{fmtNum(pc.noRetailPrice)}</strong> <span className="muted" style={{ fontSize: 12 }}>No retail price</span></div>
            <div><strong style={{ color: pc.wholesaleAboveRetail > 0 ? '#dc2626' : undefined, fontSize: 18 }}>{fmtNum(pc.wholesaleAboveRetail)}</strong> <span className="muted" style={{ fontSize: 12 }}>Wholesale &gt; retail</span></div>
            <div><strong style={{ color: pc.costAtOrAboveRetail > 0 ? '#dc2626' : undefined, fontSize: 18 }}>{fmtNum(pc.costAtOrAboveRetail)}</strong> <span className="muted" style={{ fontSize: 12 }}>Cost &ge; retail</span></div>
            <div><strong style={{ color: pc.marginUnder10 > 0 ? '#d97706' : undefined, fontSize: 18 }}>{fmtNum(pc.marginUnder10)}</strong> <span className="muted" style={{ fontSize: 12 }}>Margin under 10%</span></div>
            <div><strong style={{ color: pc.noWholesalePrice > 0 ? '#d97706' : undefined, fontSize: 18 }}>{fmtNum(pc.noWholesalePrice)}</strong> <span className="muted" style={{ fontSize: 12 }}>No wholesale price</span></div>
          </div>
        </section>
      </div>
    </div>
  );
}
