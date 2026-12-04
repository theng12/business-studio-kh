import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Select } from '../../components/ui.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtNum(n) {
  return (Number(n) || 0).toLocaleString();
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const TABS = [
  { id: 'cogs', label: 'COGS & Gross Margin P&L' },
  { id: 'valuation', label: 'Inventory Valuation' },
  { id: 'aging', label: 'Stock Aging (90+d)' },
  { id: 'suppliers', label: 'Supplier & Purchase' },
  { id: 'credit', label: 'Credit Exposure (AR)' },
];

export function ReportsHub({ initialTab = 'cogs' }) {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [tab, setTab] = useState(initialTab);
  const [days, setDays] = useState('30');
  const [data, setData] = useState(null);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => { setTab(initialTab); }, [initialTab]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.reports.executive(activeCompanyId, { days: Number(days) || 30 }).catch(() => null);
    setData(res);
  }, [activeCompanyId, days]);

  useEffect(() => { load(); }, [load]);

  function handleExportCsv() {
    if (!data) return;
    if (tab === 'cogs') {
      const p = data.cogsPnl;
      downloadCsv(`cogs-pnl-${days}d.csv`, ['Metric', 'USD'], [
        ['Gross Revenue', p.grossRevenueUsd],
        ['Sales Returns', p.returnsUsd],
        ['Net Revenue', p.netRevenueUsd],
        ['COGS (Landed / Wholesale)', p.cogsUsd],
        ['Gross Profit', p.grossProfitUsd],
        ['Gross Margin %', p.grossMarginPct],
        ['Operating Expenses', p.expensesUsd],
        ['Net Profit', p.netProfitUsd],
      ]);
    } else if (tab === 'valuation') {
      downloadCsv('inventory-valuation.csv', ['Category', 'SKUs', 'Qty', 'Cost Value USD', 'Retail Value USD'],
        data.inventoryValuation.byCategory.map((c) => [c.name, c.skuCount, c.qty, c.costValueUsd, c.retailValueUsd]));
    } else if (tab === 'aging') {
      downloadCsv('stock-aging-dead-stock.csv', ['SKU', 'Product', 'Category', 'On Hand', 'Cost Value USD', 'Days Since Last Sale'],
        data.stockAging.topDeadStock.map((i) => [i.sku, i.name, i.categoryName, i.qty, i.costValueUsd, i.daysSinceLastSale ?? 'Never']));
    } else if (tab === 'suppliers') {
      downloadCsv('supplier-analysis.csv', ['Supplier', 'Country', 'PO Count', 'Ordered USD', 'Paid USD', 'Balance AP USD'],
        data.supplierAnalysis.suppliers.map((s) => [s.name, s.country, s.poCount, s.orderedUsd, s.paidUsd, s.balanceUsd]));
    } else if (tab === 'credit') {
      downloadCsv('credit-exposure-ar.csv', ['Customer', 'Group', 'Billed USD', 'Paid USD', 'Balance Due USD', 'Overdue USD', 'Credit Limit USD'],
        data.creditExposure.customers.map((c) => [c.name, c.groupName, c.billedUsd, c.paidUsd, c.balanceDueUsd, c.overdueUsd, c.creditLimitUsd]));
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Executive Reports" /><NoCompanyState purpose="view executive reports" /></div>;

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Executive Reports"
        subtitle="Cross-module profitability, inventory valuation, dead-stock aging, supplier AP, and customer AR exposure."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Select value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 145 }}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 12 months</option>
            </Select>
            <Button size="sm" onClick={handleExportCsv} disabled={!data}>Export CSV</Button>
            <Button size="sm" onClick={() => setPrintOpen(true)} disabled={!data}>Print Preview</Button>
            <Button size="sm" onClick={load}>Refresh</Button>
          </div>
        }
      />

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid var(--c-border)', paddingBottom: 10 }}>
        {TABS.map((t) => (
          <Button key={t.id} size="sm" variant={tab === t.id ? 'primary' : 'ghost'} onClick={() => setTab(t.id)}>
            {t.label}
          </Button>
        ))}
      </div>

      {!data ? (
        <p className="muted">Loading report data…</p>
      ) : tab === 'cogs' ? (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Net Revenue ({days}d)</div><div className="stat-card__value">{fmtUsd(data.cogsPnl.netRevenueUsd)}</div><div className="stat-card__hint">{fmtNum(data.cogsPnl.orderCount)} sales orders</div></div>
            <div className="stat-card"><div className="stat-card__label">COGS</div><div className="stat-card__value">{fmtUsd(data.cogsPnl.cogsUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Gross Profit</div><div className="stat-card__value" style={{ color: '#059669' }}>{fmtUsd(data.cogsPnl.grossProfitUsd)}</div><div className="stat-card__hint">{data.cogsPnl.grossMarginPct}% margin</div></div>
            <div className="stat-card"><div className="stat-card__label">Net Profit</div><div className="stat-card__value" style={{ color: data.cogsPnl.netProfitUsd >= 0 ? '#059669' : '#dc2626' }}>{fmtUsd(data.cogsPnl.netProfitUsd)}</div><div className="stat-card__hint">After {fmtUsd(data.cogsPnl.expensesUsd)} expenses</div></div>
          </div>
          <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px' }}>Gross Sales Revenue</td><td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(data.cogsPnl.grossRevenueUsd)}</td></tr>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px' }}>Less: Sales Returns</td><td style={{ padding: '10px 14px', textAlign: 'right', color: '#dc2626' }}>− {fmtUsd(data.cogsPnl.returnsUsd)}</td></tr>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px', fontWeight: 600 }}>Net Revenue</td><td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(data.cogsPnl.netRevenueUsd)}</td></tr>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px' }}>Less: Cost of Goods Sold (Landed / Wholesale)</td><td style={{ padding: '10px 14px', textAlign: 'right' }}>− {fmtUsd(data.cogsPnl.cogsUsd)}</td></tr>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px', fontWeight: 600 }}>Gross Profit ({data.cogsPnl.grossMarginPct}%)</td><td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600, color: '#059669' }}>{fmtUsd(data.cogsPnl.grossProfitUsd)}</td></tr>
                <tr style={{ borderTop: '1px solid var(--c-border)' }}><td style={{ padding: '10px 14px' }}>Less: Operating Expenses</td><td style={{ padding: '10px 14px', textAlign: 'right' }}>− {fmtUsd(data.cogsPnl.expensesUsd)}</td></tr>
                <tr style={{ borderTop: '2px solid var(--c-border)' }}><td style={{ padding: '12px 14px', fontWeight: 700 }}>Estimated Net Profit</td><td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700 }}>{fmtUsd(data.cogsPnl.netProfitUsd)}</td></tr>
              </tbody>
            </table>
          </section>
        </>
      ) : tab === 'valuation' ? (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Total SKUs</div><div className="stat-card__value">{fmtNum(data.inventoryValuation.skuCount)}</div><div className="stat-card__hint">{fmtNum(data.inventoryValuation.totalQty)} units on hand</div></div>
            <div className="stat-card"><div className="stat-card__label">Stock Value (Cost)</div><div className="stat-card__value">{fmtUsd(data.inventoryValuation.totalCostValueUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Stock Value (Retail)</div><div className="stat-card__value">{fmtUsd(data.inventoryValuation.totalRetailValueUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Potential Gross Profit</div><div className="stat-card__value" style={{ color: '#059669' }}>{fmtUsd(data.inventoryValuation.potentialGrossProfitUsd)}</div></div>
          </div>
          <div className="dash-grid">
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Valuation by Category</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '8px 12px' }}>Category</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Qty</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Cost Value</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Retail Value</th>
                  </tr>
                </thead>
                <tbody>
                  {data.inventoryValuation.byCategory.map((c) => (
                    <tr key={c.name} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '8px 12px', fontWeight: 500 }}>{c.name}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtNum(c.qty)}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(c.costValueUsd)}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(c.retailValueUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Valuation by Brand</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '8px 12px' }}>Brand</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Qty</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Cost Value</th>
                    <th style={{ textAlign: 'right', padding: '8px 12px' }}>Retail Value</th>
                  </tr>
                </thead>
                <tbody>
                  {data.inventoryValuation.byBrand.map((b) => (
                    <tr key={b.name} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '8px 12px', fontWeight: 500 }}>{b.name}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtNum(b.qty)}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(b.costValueUsd)}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(b.retailValueUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      ) : tab === 'aging' ? (
        <>
          <div className="stat-grid">
            {data.stockAging.buckets.map((b) => (
              <div key={b.label} className="stat-card">
                <div className="stat-card__label">{b.label}</div>
                <div className="stat-card__value">{fmtUsd(b.valueUsd)}</div>
                <div className="stat-card__hint">{fmtNum(b.skuCount)} SKUs · {fmtNum(b.qty)} units</div>
              </div>
            ))}
          </div>
          {data.stockAging.topDeadStock.length === 0 ? (
            <EmptyState title="No dead stock over 90 days" body="All stocked items have sold within the past 90 days." />
          ) : (
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}>
                <h2 className="section-title" style={{ margin: 0 }}>Top Slow / Dead Stock (90+ Days or Never Sold)</h2>
              </div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '10px 14px' }}>Product</th>
                    <th style={{ textAlign: 'left', padding: '10px 14px' }}>Category</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>On Hand</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>Tied-up Cost</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>Days Idle</th>
                  </tr>
                </thead>
                <tbody>
                  {data.stockAging.topDeadStock.map((i) => (
                    <tr key={i.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><strong>{i.name}</strong> <span className="muted">({i.sku})</span></td>
                      <td style={{ padding: '10px 14px' }}>{i.categoryName}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(i.qty)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(i.costValueUsd)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <Badge tone="amber">{i.daysSinceLastSale == null ? 'Never sold' : `${i.daysSinceLastSale} d`}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : tab === 'suppliers' ? (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Suppliers</div><div className="stat-card__value">{fmtNum(data.supplierAnalysis.supplierCount)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Total Ordered</div><div className="stat-card__value">{fmtUsd(data.supplierAnalysis.totalOrderedUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Total Paid</div><div className="stat-card__value">{fmtUsd(data.supplierAnalysis.totalPaidUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Unpaid AP</div><div className="stat-card__value" style={{ color: data.supplierAnalysis.totalPayableUsd > 0 ? '#d97706' : undefined }}>{fmtUsd(data.supplierAnalysis.totalPayableUsd)}</div></div>
          </div>
          <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '10px 14px' }}>Supplier</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>POs</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Ordered</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Paid</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance AP</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Avg PO</th>
                </tr>
              </thead>
              <tbody>
                {data.supplierAnalysis.suppliers.map((s) => (
                  <tr key={s.supplierId} style={{ borderTop: '1px solid var(--c-border)' }}>
                    <td style={{ padding: '10px 14px' }}><strong>{s.name}</strong>{s.country ? <span className="muted"> · {s.country}</span> : null}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(s.poCount)}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(s.orderedUsd)}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(s.paidUsd)}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(s.balanceUsd)}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(s.avgOrderUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Current (Not Due)</div><div className="stat-card__value">{fmtUsd(data.creditExposure.buckets.current)}</div></div>
            <div className="stat-card"><div className="stat-card__label">1–30 Days Overdue</div><div className="stat-card__value" style={{ color: '#d97706' }}>{fmtUsd(data.creditExposure.buckets.d1_30)}</div></div>
            <div className="stat-card"><div className="stat-card__label">31–60 Days Overdue</div><div className="stat-card__value" style={{ color: '#ea580c' }}>{fmtUsd(data.creditExposure.buckets.d31_60)}</div></div>
            <div className="stat-card"><div className="stat-card__label">60+ Days Overdue</div><div className="stat-card__value" style={{ color: '#dc2626' }}>{fmtUsd(data.creditExposure.buckets.d60Plus)}</div></div>
          </div>
          {data.creditExposure.customers.length === 0 ? (
            <EmptyState title="No active credit exposure" body="Customers with unpaid balances or credit limits will appear here." />
          ) : (
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance Due</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>Overdue</th>
                    <th style={{ textAlign: 'right', padding: '10px 14px' }}>Credit Limit</th>
                    <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.creditExposure.customers.map((c, i) => (
                    <tr key={c.customerId || `${c.name}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px', fontWeight: 500 }}>{c.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(c.balanceDueUsd)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: c.overdueUsd > 0 ? '#dc2626' : undefined }}>{fmtUsd(c.overdueUsd)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>{c.creditLimitUsd > 0 ? fmtUsd(c.creditLimitUsd) : '—'}</td>
                      <td style={{ padding: '10px 14px' }}>
                        {c.overCreditLimit ? <Badge tone="amber">Over limit</Badge> : c.overdueUsd > 0 ? <Badge tone="amber">Overdue</Badge> : <Badge tone="emerald">OK</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      <PrintPreviewModal
        open={printOpen && Boolean(data)}
        onClose={() => setPrintOpen(false)}
        defaultPaperSize="A4"
        reportTitle={TABS.find((t) => t.id === tab)?.label || 'Executive Report'}
        reportSubtitle={`Period: Last ${days} days`}
        reportSections={data ? (
          tab === 'cogs' ? [{
            title: 'Profit & Loss Summary',
            headers: ['Metric', 'Amount (USD)'],
            rows: [
              ['Gross Sales Revenue', fmtUsd(data.cogsPnl.grossRevenueUsd)],
              ['Sales Returns', `- ${fmtUsd(data.cogsPnl.returnsUsd)}`],
              ['Net Revenue', fmtUsd(data.cogsPnl.netRevenueUsd)],
              ['Cost of Goods Sold (COGS)', `- ${fmtUsd(data.cogsPnl.cogsUsd)}`],
              ['Gross Profit', `${fmtUsd(data.cogsPnl.grossProfitUsd)} (${data.cogsPnl.grossMarginPct}%)`],
              ['Operating Expenses', `- ${fmtUsd(data.cogsPnl.expensesUsd)}`],
              ['Estimated Net Profit', fmtUsd(data.cogsPnl.netProfitUsd)],
            ],
          }] : tab === 'valuation' ? [{
            title: 'Inventory Valuation by Category',
            headers: ['Category', 'Qty', 'Cost Value', 'Retail Value'],
            rows: data.inventoryValuation.byCategory.map((c) => [c.name, fmtNum(c.qty), fmtUsd(c.costValueUsd), fmtUsd(c.retailValueUsd)]),
          }] : tab === 'aging' ? [{
            title: 'Slow / Dead Stock (90+ Days or Never Sold)',
            headers: ['Product', 'Category', 'On Hand', 'Tied-up Cost'],
            rows: data.stockAging.topDeadStock.map((i) => [`${i.name} (${i.sku})`, i.categoryName, fmtNum(i.qty), fmtUsd(i.costValueUsd)]),
          }] : tab === 'suppliers' ? [{
            title: 'Supplier & Purchase Analysis',
            headers: ['Supplier', 'POs', 'Ordered', 'Paid', 'Balance AP'],
            rows: data.supplierAnalysis.suppliers.map((s) => [s.name, fmtNum(s.poCount), fmtUsd(s.orderedUsd), fmtUsd(s.paidUsd), fmtUsd(s.balanceUsd)]),
          }] : [{
            title: 'Customer Credit Exposure (AR)',
            headers: ['Customer', 'Balance Due', 'Overdue', 'Credit Limit'],
            rows: data.creditExposure.customers.map((c) => [c.name, fmtUsd(c.balanceDueUsd), fmtUsd(c.overdueUsd), c.creditLimitUsd > 0 ? fmtUsd(c.creditLimitUsd) : '—']),
          }]
        ) : []}
      />
    </div>
  );
}

export function ReportCogsPnl() { return <ReportsHub initialTab="cogs" />; }
export function ReportValuation() { return <ReportsHub initialTab="valuation" />; }
export function ReportStockAging() { return <ReportsHub initialTab="aging" />; }
export function ReportSupplierAnalysis() { return <ReportsHub initialTab="suppliers" />; }
export function ReportCreditExposure() { return <ReportsHub initialTab="credit" />; }
