import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Modal } from '../../components/ui.jsx';
import { SearchableSelect } from '../../components/SearchableSelect.jsx';

function localDateIso(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function yesterdayIso() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDateIso(d.getTime());
}

export function extractSalesperson(notes) {
  const m = String(notes || '').match(/Salesperson:\s*([^·\n]+)/i);
  return m ? m[1].trim() : '';
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const DOC_TYPE_LABELS = {
  invoice: 'Invoice',
  pos: 'POS Sale',
  quotation: 'Quotation',
  order: 'Sales Order',
  delivery: 'Delivery',
  return: 'Return',
};

const TYPE_SCOPE_OPTIONS = [
  { value: 'sales_only', label: 'Invoices & POS' },
  { value: 'invoice', label: 'Invoices Only' },
  { value: 'all', label: 'All Types' },
];

export function DailySalesChecklistModal({ open, onClose, companyId, companyName, defaultDocType = 'invoice' }) {
  const [allDocs, setAllDocs] = useState([]);
  const [dateStr, setDateStr] = useState(() => localDateIso());
  const [typeScope, setTypeScope] = useState(() => (
    defaultDocType === 'invoice' || defaultDocType === 'pos' ? 'sales_only' : 'all'
  ));
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [createdByFilter, setCreatedByFilter] = useState('');
  const [paperSize, setPaperSize] = useState('A4');

  useEffect(() => {
    if (!open || !companyId) return;
    setDateStr(localDateIso());
    window.api.sales?.listDocs?.(companyId, { docType: 'all' })
      .then((list) => setAllDocs(Array.isArray(list) ? list : []))
      .catch(() => setAllDocs([]));
  }, [open, companyId]);

  const salespersonOptions = useMemo(() => {
    const names = new Set();
    for (const d of allDocs) {
      const sp = extractSalesperson(d.notes);
      if (sp) names.add(sp);
    }
    return Array.from(names).sort().map((name) => ({ value: name, label: name }));
  }, [allDocs]);

  const createdByOptions = useMemo(() => {
    const names = new Set();
    for (const d of allDocs) {
      const cb = String(d.createdByName || '').trim() || 'Owner';
      names.add(cb);
    }
    return Array.from(names).sort().map((name) => ({ value: name, label: name }));
  }, [allDocs]);

  const matchingDocs = useMemo(() => {
    return allDocs
      .filter((d) => {
        if (dateStr && localDateIso(d.createdAt) !== dateStr) return false;
        if (typeScope === 'sales_only' && d.docType !== 'invoice' && d.docType !== 'pos') return false;
        if (typeScope === 'invoice' && d.docType !== 'invoice') return false;
        if (salespersonFilter && extractSalesperson(d.notes) !== salespersonFilter) return false;
        if (createdByFilter) {
          const cb = String(d.createdByName || '').trim() || 'Owner';
          if (cb !== createdByFilter) return false;
        }
        return true;
      })
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }, [allDocs, dateStr, typeScope, salespersonFilter, createdByFilter]);

  const html = useMemo(() => {
    const isA5 = paperSize === 'A5';
    const pageRule = isA5
      ? '@page { size: 148mm 210mm; margin: 8mm; }'
      : '@page { size: A4 portrait; margin: 10mm; }';

    const totalSales = matchingDocs.reduce((s, d) => (d.status === 'void' ? s : s + (Number(d.grandTotal) || 0)), 0);
    const totalPaid = matchingDocs.reduce((s, d) => (d.status === 'void' ? s : s + (Number(d.paidTotal) || 0)), 0);
    const totalUnpaid = Math.max(0, totalSales - totalPaid);

    const filterBadges = [
      `Date: ${dateStr || 'All'}`,
      TYPE_SCOPE_OPTIONS.find((o) => o.value === typeScope)?.label || typeScope,
      salespersonFilter ? `Salesperson: ${salespersonFilter}` : null,
      createdByFilter ? `Created By: ${createdByFilter}` : null,
    ].filter(Boolean).join(' · ');

    const rowsHtml = matchingDocs.length === 0
      ? '<tr><td colspan="10" style="text-align:center;padding:24px;color:#6b7280;">No sales documents match this date and filter.</td></tr>'
      : matchingDocs.map((d, idx) => {
          const sp = extractSalesperson(d.notes) || (String(d.createdByName || '').trim() || '—');
          const timeStr = d.createdAt
            ? new Date(d.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '';
          return `
            <tr>
              <td style="text-align:center;"><span class="chk"></span></td>
              <td class="muted">${idx + 1}</td>
              <td><strong>${escHtml(d.docNumber)}</strong>${timeStr ? `<div class="muted" style="font-size:9px;">${escHtml(timeStr)}</div>` : ''}</td>
              <td>${escHtml(DOC_TYPE_LABELS[d.docType] || d.docType)}</td>
              <td>${escHtml(d.customerName || 'Walk-in')}${d.customerPhone ? `<div class="muted" style="font-size:9px;">${escHtml(d.customerPhone)}</div>` : ''}</td>
              <td>${escHtml(sp)}</td>
              <td style="text-transform:capitalize;">${escHtml(d.status)}</td>
              <td class="num"><strong>${fmtUsd(d.grandTotal)}</strong></td>
              <td class="num">${fmtUsd(d.paidTotal)}</td>
              <td style="border-bottom:1px solid #d1d5db;"></td>
            </tr>
          `;
        }).join('');

    return `<!doctype html><html><head><meta charset="utf-8"><title>Daily Sales Checklist ${escHtml(dateStr)}</title><style>
      ${pageRule}
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: ${isA5 ? '12px' : '18px'};
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Khmer", sans-serif;
        color: #111827;
        background: #ffffff;
        font-size: ${isA5 ? '10px' : '11px'};
        line-height: 1.35;
      }
      .hdr {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        border-bottom: 2px solid #111827;
        padding-bottom: 8px;
        margin-bottom: 10px;
      }
      .title { font-size: ${isA5 ? '14px' : '17px'}; font-weight: 800; letter-spacing: 0.02em; }
      .muted { color: #6b7280; font-size: ${isA5 ? '9px' : '10px'}; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
      th {
        background: #f3f4f6;
        border-top: 1px solid #d1d5db;
        border-bottom: 1.5px solid #9ca3af;
        text-align: left;
        padding: 5px 6px;
        font-size: ${isA5 ? '9px' : '10px'};
        text-transform: uppercase;
        color: #374151;
      }
      td {
        border-bottom: 1px solid #e5e7eb;
        padding: 6px;
        vertical-align: middle;
      }
      .num { text-align: right; white-space: nowrap; }
      .chk {
        display: inline-block;
        width: 15px;
        height: 15px;
        border: 1.6px solid #111827;
        border-radius: 3px;
        vertical-align: middle;
        background: #fff;
      }
      .summary {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        border: 1px solid #d1d5db;
        background: #f9fafb;
        border-radius: 6px;
        padding: 8px 12px;
        margin-bottom: 22px;
      }
      .sigs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 36px;
        margin-top: 26px;
      }
      .sig-line {
        border-top: 1px solid #6b7280;
        padding-top: 4px;
        font-size: 10px;
        color: #4b5563;
        text-align: center;
      }
    </style></head><body>
      <div class="hdr">
        <div>
          <div class="title">${escHtml(companyName || 'Business Studio KH')} — DAILY SALES CHECKLIST</div>
          <div class="muted">${escHtml(filterBadges)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:700;">Physical Verification Sheet</div>
          <div class="muted">Printed: ${escHtml(new Date().toLocaleString())}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:28px;text-align:center;">✓</th>
            <th style="width:28px;">#</th>
            <th>Doc #</th>
            <th>Type</th>
            <th>Customer</th>
            <th>Salesperson</th>
            <th>Status</th>
            <th class="num">Total</th>
            <th class="num">Paid</th>
            <th style="width:110px;">Tick / Note</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="summary">
        <div><span class="muted">Documents:</span> <strong>${matchingDocs.length}</strong></div>
        <div><span class="muted">Total Sales:</span> <strong>${fmtUsd(totalSales)}</strong></div>
        <div><span class="muted">Total Paid:</span> <strong>${fmtUsd(totalPaid)}</strong></div>
        <div><span class="muted">Unpaid / Balance:</span> <strong>${fmtUsd(totalUnpaid)}</strong></div>
      </div>

      <div class="sigs">
        <div class="sig-line">Prepared By (Cashier / Sales)</div>
        <div class="sig-line">Checked &amp; Verified By (Received All Copies)</div>
      </div>
    </body></html>`;
  }, [matchingDocs, dateStr, typeScope, salespersonFilter, createdByFilter, paperSize, companyName]);

  function handlePrint() {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const idoc = iframe.contentWindow?.document;
    if (!idoc) { document.body.removeChild(iframe); return; }
    idoc.open();
    idoc.write(html);
    idoc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 150);
  }

  return (
    <Modal open={open} title="Printable Daily Sales Check-off List" onClose={onClose} size="xl">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
          <label className="field" style={{ width: 150 }}>
            <span className="field__label">Date</span>
            <Input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: 4 }}>
            <Button size="sm" onClick={() => setDateStr(localDateIso())}>Today</Button>
            <Button size="sm" onClick={() => setDateStr(yesterdayIso())}>Yesterday</Button>
          </div>
          <div style={{ width: 155 }}>
            <span className="field__label" style={{ display: 'block', marginBottom: 4 }}>Types</span>
            <SearchableSelect
              value={typeScope}
              options={TYPE_SCOPE_OPTIONS}
              onChange={(v) => setTypeScope(v || 'sales_only')}
              placeholder="Types"
            />
          </div>
          <div style={{ width: 170 }}>
            <span className="field__label" style={{ display: 'block', marginBottom: 4 }}>Salesperson</span>
            <SearchableSelect
              value={salespersonFilter}
              options={salespersonOptions}
              onChange={(v) => setSalespersonFilter(v || '')}
              emptyLabel="All salespersons"
              emptyValue=""
              placeholder="All salespersons"
            />
          </div>
          <div style={{ width: 165 }}>
            <span className="field__label" style={{ display: 'block', marginBottom: 4 }}>Created By</span>
            <SearchableSelect
              value={createdByFilter}
              options={createdByOptions}
              onChange={(v) => setCreatedByFilter(v || '')}
              emptyLabel="All users"
              emptyValue=""
              placeholder="All users"
            />
          </div>
          <div className="segments" style={{ flexShrink: 0 }}>
            {['A4', 'A5'].map((p) => (
              <button
                key={p}
                type="button"
                className={`segment${paperSize === p ? ' is-active' : ''}`}
                onClick={() => setPaperSize(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <Button variant="primary" onClick={handlePrint}>
            Print Checklist ({matchingDocs.length})
          </Button>
        </div>

        <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, overflow: 'hidden', background: '#f3f4f6', height: 470 }}>
          <iframe
            title="Daily Sales Checklist Preview"
            srcDoc={html}
            style={{ width: '100%', height: '100%', border: 'none', background: '#ffffff' }}
          />
        </div>
      </div>
    </Modal>
  );
}
