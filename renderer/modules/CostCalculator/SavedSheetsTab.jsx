import { Badge, Button, EmptyState, Input, Select } from '../../components/ui.jsx';
import { COST_MODES, COST_MODE_MAP, fmtUsd } from './costMath.js';

const STATUS_META = {
  draft: { label: 'Draft', tone: 'slate' },
  applied: { label: 'Applied', tone: 'emerald' },
  archived: { label: 'Archived', tone: 'amber' },
};

function fmtDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '—';
  }
}

export function SavedSheetsTab({
  sheets = [],
  loading = false,
  search = '',
  modeFilter = '',
  statusFilter = '',
  onSearchChange,
  onModeFilterChange,
  onStatusFilterChange,
  onLoad,
  onDuplicate,
  onPrint,
  onDelete,
  onNewSheet,
}) {
  return (
    <div>
      <div className="cc-saved-toolbar">
        <Input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search ref #, sheet name, product, or supplier…"
          style={{ flex: '1 1 260px', maxWidth: 380 }}
        />
        <Select
          value={modeFilter}
          onChange={(e) => onModeFilterChange(e.target.value)}
          style={{ width: 190 }}
          aria-label="Filter by business mode"
        >
          <option value="">All Industry Modes</option>
          {COST_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
          style={{ width: 150 }}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="applied">Applied</option>
          <option value="archived">Archived</option>
        </Select>
        <div style={{ marginLeft: 'auto' }}>
          <Button variant="primary" onClick={onNewSheet}>+ New Costing Sheet</Button>
        </div>
      </div>

      {loading ? (
        <div className="setup-card" style={{ textAlign: 'center', padding: 32 }}>
          <span className="muted">Loading saved costing sheets…</span>
        </div>
      ) : sheets.length === 0 ? (
        <div className="setup-card">
          <EmptyState
            title="No costing sheets found"
            body={search || modeFilter || statusFilter
              ? 'Try clearing your search or filters.'
              : 'Save a costing calculation from the Calculator tab to build a reusable pricing history.'}
            action={<Button variant="primary" onClick={onNewSheet}>Create First Costing Sheet</Button>}
          />
        </div>
      ) : (
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr>
                <th>Ref #</th>
                <th>Sheet Name</th>
                <th>Mode</th>
                <th>Product / Supplier</th>
                <th className="num">Unit Cost</th>
                <th className="num">Retail</th>
                <th className="num">Wholesale</th>
                <th className="num">Margin %</th>
                <th>Status</th>
                <th>Date</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sheets.map((row) => {
                const modeId = row.businessMode || row.business_mode || 'trading';
                const modeMeta = COST_MODE_MAP[modeId] || COST_MODES[0];
                const stKey = row.status || 'draft';
                const stMeta = STATUS_META[stKey] || STATUS_META.draft;
                const calcNum = row.calcNumber || row.calc_number || '—';
                const prodSku = row.productSku || row.product_sku || '';
                const prodName = row.productName || row.product_name || '';
                const suppName = row.supplierName || row.supplier_name || '';
                const unitCost = row.unitCostUsd ?? row.unit_cost_usd ?? 0;
                const retail = row.retailPriceUsd ?? row.retail_price_usd ?? 0;
                const wholesale = row.wholesalePriceUsd ?? row.wholesale_price_usd ?? 0;
                const margin = row.retailMarginPct ?? row.retail_margin_pct ?? 0;
                const updatedAt = row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at;

                return (
                  <tr key={row.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {calcNum}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--c-text)' }}>{row.name}</div>
                      {row.notes ? (
                        <div style={{ fontSize: 11, color: 'var(--c-text-muted)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.notes}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <Badge tone={modeMeta.tone}>{modeMeta.shortLabel}</Badge>
                    </td>
                    <td>
                      {prodSku || prodName ? (
                        <div style={{ fontWeight: 500 }}>
                          {prodSku ? `${prodSku}${prodName ? ` — ${prodName}` : ''}` : prodName}
                        </div>
                      ) : (
                        <span className="muted">Manual item</span>
                      )}
                      {suppName ? (
                        <div style={{ fontSize: 11, color: 'var(--c-text-muted)' }}>{suppName}</div>
                      ) : null}
                    </td>
                    <td className="num">{fmtUsd(unitCost, 2)}</td>
                    <td className="num"><strong>{retail > 0 ? fmtUsd(retail) : '—'}</strong></td>
                    <td className="num">{wholesale > 0 ? fmtUsd(wholesale) : '—'}</td>
                    <td className="num">
                      {retail > 0 ? (
                        <span style={{ color: Number(margin) >= 0 ? 'var(--c-emerald)' : 'var(--c-rose)', fontWeight: 600 }}>
                          {Number(margin).toFixed(1)}%
                        </span>
                      ) : '—'}
                    </td>
                    <td>
                      <Badge tone={stMeta.tone}>{stMeta.label}</Badge>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', color: 'var(--c-text-muted)' }}>
                      {fmtDate(updatedAt)}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        <Button size="sm" onClick={() => onLoad(row)}>Load</Button>
                        <Button size="sm" variant="ghost" onClick={() => onDuplicate(row)}>Duplicate</Button>
                        <Button size="sm" variant="ghost" onClick={() => onPrint(row)}>Print</Button>
                        <Button size="sm" variant="danger" onClick={() => onDelete(row)}>Delete</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
