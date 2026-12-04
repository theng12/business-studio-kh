import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Badge, Button, Modal } from './ui.jsx';

const MODE_CONFIG = {
  adjustment: {
    title: 'Bulk Import Stock Adjustment (Excel / CSV)',
    filename: 'stock_adjustment_template.xlsx',
    headers: ['SKU', 'Quantity', 'Batch', 'Notes'],
    hint: 'Upload an .xlsx or .csv file with SKU and Quantity (counted qty or adjustment amount depending on your selected mode).',
  },
  transfer: {
    title: 'Bulk Import Stock Transfer (Excel / CSV)',
    filename: 'stock_transfer_template.xlsx',
    headers: ['SKU', 'Qty', 'Batch', 'Unit', 'Notes'],
    hint: 'Upload an .xlsx or .csv file with SKU and Qty to populate transfer lines immediately.',
  },
  sales: {
    title: 'Bulk Import Sales Lines (Excel / CSV)',
    filename: 'sales_lines_template.xlsx',
    headers: ['SKU', 'Qty', 'Unit Price', 'Discount', 'Free'],
    hint: 'Upload an .xlsx or .csv file with SKU and Qty. Leave Unit Price blank to use the product catalog price.',
  },
  purchase: {
    title: 'Bulk Import Purchase Lines (Excel / CSV)',
    filename: 'purchase_lines_template.xlsx',
    headers: ['SKU', 'Qty', 'Unit Cost', 'Notes'],
    hint: 'Upload an .xlsx or .csv file with SKU, Qty, and optional Unit Cost.',
  },
};

function normKey(k) {
  return String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickCell(row, aliases) {
  for (const [k, v] of Object.entries(row)) {
    const nk = normKey(k);
    if (aliases.includes(nk) && v !== undefined && v !== null && String(v).trim() !== '') {
      return v;
    }
  }
  return '';
}

function parseBool(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'y' || s === 'free';
}

export function BulkExcelImportModal({ open, onClose, mode = 'adjustment', products = [], onImport }) {
  const cfg = MODE_CONFIG[mode] || MODE_CONFIG.adjustment;
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [parseError, setParseError] = useState('');

  const productIndex = useMemo(() => {
    const bySku = new Map();
    const byBarcode = new Map();
    for (const p of products) {
      if (p.sku) bySku.set(String(p.sku).trim().toLowerCase(), p);
      if (p.barcode) byBarcode.set(String(p.barcode).trim().toLowerCase(), p);
    }
    return { bySku, byBarcode };
  }, [products]);

  function reset() {
    setFileName('');
    setRows([]);
    setParseError('');
    if (fileRef.current) fileRef.current.value = '';
  }

  function handleClose() {
    reset();
    onClose?.();
  }

  function downloadTemplate() {
    const sample1 = products[0];
    const sample2 = products[1];
    const sampleRows = [];
    if (mode === 'adjustment') {
      sampleRows.push({ SKU: sample1?.sku || 'SKU-001', Quantity: 10, Batch: 'A1', Notes: 'Physical count' });
      if (sample2) sampleRows.push({ SKU: sample2.sku, Quantity: 5, Batch: '', Notes: '' });
    } else if (mode === 'transfer') {
      sampleRows.push({ SKU: sample1?.sku || 'SKU-001', Qty: 20, Batch: 'A1', Unit: sample1?.unit || 'box', Notes: 'Pallet 1' });
      if (sample2) sampleRows.push({ SKU: sample2.sku, Qty: 12, Batch: '', Unit: sample2?.unit || 'pcs', Notes: '' });
    } else if (mode === 'sales') {
      sampleRows.push({ SKU: sample1?.sku || 'SKU-001', Qty: 2, 'Unit Price': sample1?.priceRetail ?? '', Discount: 0, Free: 'No' });
      if (sample2) sampleRows.push({ SKU: sample2.sku, Qty: 1, 'Unit Price': '', Discount: 0, Free: 'Yes' });
    } else {
      sampleRows.push({ SKU: sample1?.sku || 'SKU-001', Qty: 50, 'Unit Cost': sample1?.priceWholesale ?? 10, Notes: '' });
      if (sample2) sampleRows.push({ SKU: sample2.sku, Qty: 25, 'Unit Cost': '', Notes: '' });
    }

    const ws = XLSX.utils.json_to_sheet(sampleRows, { header: cfg.headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Import');
    XLSX.writeFile(wb, cfg.filename);
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('The file contains no sheets');
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
      if (!raw.length) throw new Error('The sheet is empty');

      const parsed = raw.map((r, i) => {
        const skuRaw = String(pickCell(r, ['sku', 'itemcode', 'code', 'barcode', 'productcode', 'product']) || '').trim();
        const prod = productIndex.bySku.get(skuRaw.toLowerCase()) || productIndex.byBarcode.get(skuRaw.toLowerCase()) || null;
        const qtyVal = Number(pickCell(r, ['qty', 'quantity', 'counted', 'count', 'delta', 'amount']));
        const batchLot = String(pickCell(r, ['batch', 'batchlot', 'shade', 'lot']) || '').trim();
        const unit = String(pickCell(r, ['unit', 'uom']) || prod?.unit || 'pcs').trim();
        const notes = String(pickCell(r, ['notes', 'note', 'remark', 'remarks', 'reason']) || '').trim();
        const unitPriceRaw = pickCell(r, ['unitprice', 'price', 'sellingprice', 'rate']);
        const unitCostRaw = pickCell(r, ['unitcost', 'cost', 'costprice']);
        const discountRaw = pickCell(r, ['discount', 'disc']);
        const freeRaw = pickCell(r, ['free', 'isfree', 'foc', 'bonus']);

        let error = '';
        if (!skuRaw) error = 'Missing SKU';
        else if (!prod) error = `SKU "${skuRaw}" not found`;
        else if (!Number.isFinite(qtyVal) || (mode !== 'adjustment' && qtyVal <= 0)) error = 'Invalid qty';

        return {
          rowNum: i + 2,
          sku: prod?.sku || skuRaw,
          product: prod,
          qty: Number.isFinite(qtyVal) ? qtyVal : 0,
          batchLot,
          unit,
          notes,
          unitPrice: unitPriceRaw !== '' ? Number(unitPriceRaw) : null,
          unitCost: unitCostRaw !== '' ? Number(unitCostRaw) : null,
          discount: discountRaw !== '' ? Number(discountRaw) : 0,
          isFree: parseBool(freeRaw),
          error,
        };
      });
      setRows(parsed);
    } catch (err) {
      setParseError(err.message || 'Could not parse spreadsheet');
      setRows([]);
    }
  }

  const validRows = useMemo(() => rows.filter((r) => !r.error && r.product), [rows]);
  const errorCount = rows.length - validRows.length;

  function handleConfirmImport() {
    if (!validRows.length) return;
    onImport?.(validRows);
    handleClose();
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={cfg.title}
      size="lg"
      confirmOnDirty={false}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>Cancel</Button>
          <Button variant="primary" onClick={handleConfirmImport} disabled={!validRows.length}>
            Import {validRows.length} {validRows.length === 1 ? 'Item' : 'Items'}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{cfg.hint}</p>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 14, border: '1px dashed var(--c-border)', borderRadius: 10, background: 'var(--c-bg)' }}>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <Button variant="primary" size="sm" onClick={() => fileRef.current?.click()}>
            Choose Excel / CSV File…
          </Button>
          <Button size="sm" variant="ghost" onClick={downloadTemplate}>
            Download .xlsx Template
          </Button>
          {fileName ? <span className="muted" style={{ fontSize: 12 }}>Selected: <strong>{fileName}</strong></span> : null}
        </div>

        {parseError ? <div className="field__error">{parseError}</div> : null}

        {rows.length > 0 ? (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13 }}>
              <Badge tone="emerald">{validRows.length} Matched</Badge>
              {errorCount > 0 ? <Badge tone="rose">{errorCount} Skipped / Errors</Badge> : null}
            </div>
            <div className="data-table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>Row</th>
                    <th>SKU</th>
                    <th>Matched Product</th>
                    <th className="is-num">Qty</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.rowNum}>
                      <td className="muted">{r.rowNum}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sku || '—'}</td>
                      <td>{r.product ? r.product.name : <span className="muted">—</span>}</td>
                      <td className="is-num"><strong>{r.qty}</strong></td>
                      <td>
                        {r.error ? (
                          <Badge tone="rose">{r.error}</Badge>
                        ) : (
                          <Badge tone="emerald">Ready</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
