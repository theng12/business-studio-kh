/**
 * Purchasing ERP operations — Purchase-In (Goods Receipts with damage tracking),
 * Purchase Returns, Supplier Payments & Statements, and PO KPI Summary.
 */
const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId } = require('./_util');

let _audit = null;
function getAudit() {
  if (!_audit) _audit = require('./auditLog');
  return _audit;
}

function newId() { return crypto.randomUUID(); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function nextNumber(db, table, col, companyId, prefix) {
  const rows = db.prepare(`SELECT ${col} AS num FROM ${table} WHERE company_id = ? AND ${col} LIKE ?`)
    .all(companyId, `${prefix}-%`);
  let max = 0;
  for (const r of rows) {
    const n = Number.parseInt(String(r.num || '').slice(prefix.length + 1), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

function adjustStock(db, lines, qtyField, direction) {
  const stmt = db.prepare(
    `UPDATE products
        SET stock_qty = CASE WHEN stock_qty IS NULL THEN MAX(0, ?) ELSE MAX(0, stock_qty + ?) END,
            updated_at = ?
      WHERE id = ?`,
  );
  const now = Date.now();
  for (const l of lines) {
    const q = Number(l[qtyField]) || 0;
    if (!l.productId || !(q > 0)) continue;
    const delta = direction * q;
    stmt.run(delta, delta, now, l.productId);
  }
}

/* ─── Purchase-In (Goods Receipts) ────────────────────────────────── */

function listReceipts(companyId) {
  if (!companyId) return [];
  const db = getDb();
  return db.prepare(`
    SELECT r.*, s.name AS supplier_name,
           (SELECT COUNT(*) FROM purchase_receipt_lines l WHERE l.receipt_id = r.id) AS line_count
      FROM purchase_receipts r
      LEFT JOIN suppliers s ON s.id = r.supplier_id
     WHERE r.company_id = ?
     ORDER BY r.created_at DESC
     LIMIT 300
  `).all(companyId).map((r) => ({
    id: r.id,
    companyId: r.company_id,
    poId: r.po_id ?? null,
    supplierId: r.supplier_id ?? null,
    supplierName: r.supplier_name ?? '',
    branchId: r.branch_id ?? null,
    receiptNumber: r.receipt_number,
    receivedDate: r.received_date ?? null,
    status: r.status,
    totalAmount: Number(r.total_amount ?? 0),
    damagedQty: Number(r.damaged_qty ?? 0),
    notes: r.notes ?? '',
    lineCount: Number(r.line_count ?? 0),
    createdAt: r.created_at,
  }));
}

function getReceipt(id) {
  if (!id) return null;
  const db = getDb();
  const r = db.prepare(`
    SELECT r.*, s.name AS supplier_name
      FROM purchase_receipts r
      LEFT JOIN suppliers s ON s.id = r.supplier_id
     WHERE r.id = ?
  `).get(id);
  if (!r) return null;
  const lines = db.prepare('SELECT * FROM purchase_receipt_lines WHERE receipt_id = ? ORDER BY sort_order ASC').all(id).map((l) => ({
    id: l.id,
    productId: l.product_id ?? null,
    sku: l.sku ?? '',
    name: l.name ?? '',
    orderedQty: Number(l.ordered_qty ?? 0),
    receivedQty: Number(l.received_qty ?? 0),
    damagedQty: Number(l.damaged_qty ?? 0),
    unitCost: Number(l.unit_cost ?? 0),
    lineTotal: Number(l.line_total ?? 0),
  }));
  return {
    id: r.id,
    companyId: r.company_id,
    poId: r.po_id ?? null,
    supplierId: r.supplier_id ?? null,
    supplierName: r.supplier_name ?? '',
    branchId: r.branch_id ?? null,
    receiptNumber: r.receipt_number,
    receivedDate: r.received_date ?? null,
    status: r.status,
    totalAmount: Number(r.total_amount ?? 0),
    damagedQty: Number(r.damaged_qty ?? 0),
    notes: r.notes ?? '',
    lines,
    createdAt: r.created_at,
  };
}

function createReceipt(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const db = getDb();
  const id = newId();
  const now = Date.now();
  const receiptNumber = nextNumber(db, 'purchase_receipts', 'receipt_number', input.companyId, 'PI');
  let totalAmount = 0;
  let damagedQty = 0;
  const lines = (input.lines || []).map((l, idx) => {
    const receivedQty = Math.max(0, Number(l.receivedQty) || 0);
    const dmg = Math.max(0, Number(l.damagedQty) || 0);
    const unitCost = Math.max(0, Number(l.unitCost) || 0);
    const lineTotal = round2(receivedQty * unitCost);
    totalAmount += lineTotal;
    damagedQty += dmg;
    return {
      id: newId(),
      productId: l.productId || null,
      sku: String(l.sku ?? '').trim(),
      name: String(l.name ?? '').trim() || String(l.sku ?? 'Item'),
      orderedQty: Math.max(0, Number(l.orderedQty) || receivedQty),
      receivedQty,
      damagedQty: dmg,
      unitCost,
      lineTotal,
      sortOrder: idx,
    };
  });
  totalAmount = round2(totalAmount);

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO purchase_receipts (
        id, company_id, po_id, supplier_id, branch_id, receipt_number,
        received_date, status, total_amount, damaged_qty, notes,
        created_at, updated_at, updated_by_user_id
      ) VALUES (
        @id, @companyId, @poId, @supplierId, @branchId, @receiptNumber,
        @receivedDate, @status, @totalAmount, @damagedQty, @notes,
        @createdAt, @updatedAt, @updatedByUserId
      )
    `).run({
      id,
      companyId: input.companyId,
      poId: input.poId || null,
      supplierId: input.supplierId || null,
      branchId: input.branchId || null,
      receiptNumber,
      receivedDate: input.receivedDate || new Date().toISOString().slice(0, 10),
      status: input.status || 'completed',
      totalAmount,
      damagedQty,
      notes: String(input.notes ?? '').trim(),
      createdAt: now,
      updatedAt: now,
      updatedByUserId: getCallerUserId(),
    });
    const ins = db.prepare(`
      INSERT INTO purchase_receipt_lines (
        id, receipt_id, product_id, sku, name, ordered_qty, received_qty, damaged_qty, unit_cost, line_total, sort_order
      ) VALUES (
        @id, @receiptId, @productId, @sku, @name, @orderedQty, @receivedQty, @damagedQty, @unitCost, @lineTotal, @sortOrder
      )
    `);
    for (const l of lines) ins.run({ ...l, receiptId: id });
    adjustStock(db, lines, 'receivedQty', 1);
  });
  tx();

  const created = getReceipt(id);
  try {
    getAudit().log({
      entityType: 'purchase_receipt',
      entityId: id,
      action: 'create',
      after: { receiptNumber, totalAmount, damagedQty },
    });
  } catch (_) { /* ignore */ }
  return created;
}

function deleteReceipt(id) {
  if (!id) return false;
  return getDb().prepare('DELETE FROM purchase_receipts WHERE id = ?').run(id).changes > 0;
}

/* ─── Purchase Returns ────────────────────────────────────────────── */

function listReturns(companyId) {
  if (!companyId) return [];
  return getDb().prepare(`
    SELECT r.*, s.name AS supplier_name,
           (SELECT COUNT(*) FROM purchase_return_lines l WHERE l.return_id = r.id) AS line_count
      FROM purchase_returns r
      LEFT JOIN suppliers s ON s.id = r.supplier_id
     WHERE r.company_id = ?
     ORDER BY r.created_at DESC
     LIMIT 300
  `).all(companyId).map((r) => ({
    id: r.id,
    companyId: r.company_id,
    poId: r.po_id ?? null,
    supplierId: r.supplier_id ?? null,
    supplierName: r.supplier_name ?? '',
    branchId: r.branch_id ?? null,
    returnNumber: r.return_number,
    returnDate: r.return_date ?? null,
    status: r.status,
    totalAmount: Number(r.total_amount ?? 0),
    reason: r.reason ?? '',
    deductStock: Boolean(r.deduct_stock),
    notes: r.notes ?? '',
    lineCount: Number(r.line_count ?? 0),
    createdAt: r.created_at,
  }));
}

function createReturn(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const db = getDb();
  const id = newId();
  const now = Date.now();
  const returnNumber = nextNumber(db, 'purchase_returns', 'return_number', input.companyId, 'PR');
  let totalAmount = 0;
  const lines = (input.lines || []).map((l, idx) => {
    const qty = Math.max(0, Number(l.qty) || 0);
    const unitCost = Math.max(0, Number(l.unitCost) || 0);
    const lineTotal = round2(qty * unitCost);
    totalAmount += lineTotal;
    return {
      id: newId(),
      productId: l.productId || null,
      sku: String(l.sku ?? '').trim(),
      name: String(l.name ?? '').trim() || String(l.sku ?? 'Item'),
      qty,
      unitCost,
      lineTotal,
      sortOrder: idx,
    };
  });
  totalAmount = round2(totalAmount);
  const deductStock = input.deductStock !== false ? 1 : 0;

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO purchase_returns (
        id, company_id, po_id, supplier_id, branch_id, return_number,
        return_date, status, total_amount, reason, deduct_stock, notes,
        created_at, updated_at, updated_by_user_id
      ) VALUES (
        @id, @companyId, @poId, @supplierId, @branchId, @returnNumber,
        @returnDate, @status, @totalAmount, @reason, @deductStock, @notes,
        @createdAt, @updatedAt, @updatedByUserId
      )
    `).run({
      id,
      companyId: input.companyId,
      poId: input.poId || null,
      supplierId: input.supplierId || null,
      branchId: input.branchId || null,
      returnNumber,
      returnDate: input.returnDate || new Date().toISOString().slice(0, 10),
      status: 'completed',
      totalAmount,
      reason: String(input.reason ?? '').trim(),
      deductStock,
      notes: String(input.notes ?? '').trim(),
      createdAt: now,
      updatedAt: now,
      updatedByUserId: getCallerUserId(),
    });
    const ins = db.prepare(`
      INSERT INTO purchase_return_lines (
        id, return_id, product_id, sku, name, qty, unit_cost, line_total, sort_order
      ) VALUES (
        @id, @returnId, @productId, @sku, @name, @qty, @unitCost, @lineTotal, @sortOrder
      )
    `);
    for (const l of lines) ins.run({ ...l, returnId: id });
    if (deductStock) adjustStock(db, lines, 'qty', -1);
  });
  tx();

  try {
    getAudit().log({
      entityType: 'purchase_return',
      entityId: id,
      action: 'create',
      after: { returnNumber, totalAmount, reason: input.reason || '' },
    });
  } catch (_) { /* ignore */ }
  return listReturns(input.companyId).find((x) => x.id === id) || { id, returnNumber, totalAmount };
}

function deleteReturn(id) {
  if (!id) return false;
  return getDb().prepare('DELETE FROM purchase_returns WHERE id = ?').run(id).changes > 0;
}

/* ─── Supplier Statements & Payments ──────────────────────────────── */

function recordSupplierPayment(input) {
  if (!input?.companyId || !input?.supplierId) throw new Error('companyId and supplierId are required');
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (!(amount > 0)) throw new Error('Payment amount must be greater than 0');
  const db = getDb();
  const id = newId();
  const now = Date.now();
  db.prepare(`
    INSERT INTO supplier_payments (
      id, company_id, supplier_id, po_id, amount, method, reference, paid_date, notes, created_at, updated_by_user_id
    ) VALUES (
      @id, @companyId, @supplierId, @poId, @amount, @method, @reference, @paidDate, @notes, @createdAt, @updatedByUserId
    )
  `).run({
    id,
    companyId: input.companyId,
    supplierId: input.supplierId,
    poId: input.poId || null,
    amount,
    method: input.method || 'bank',
    reference: String(input.reference ?? '').trim(),
    paidDate: input.paidDate || new Date().toISOString().slice(0, 10),
    notes: String(input.notes ?? '').trim(),
    createdAt: now,
    updatedByUserId: getCallerUserId(),
  });
  return { id, supplierId: input.supplierId, amount };
}

function getSupplierStatements(companyId) {
  if (!companyId) return [];
  const db = getDb();
  const suppliers = db.prepare('SELECT id, name, country, contact_phone FROM suppliers WHERE company_id = ? ORDER BY name ASC').all(companyId);

  const receiptsBySup = new Map();
  for (const r of db.prepare('SELECT supplier_id, SUM(total_amount) AS amt FROM purchase_receipts WHERE company_id = ? AND supplier_id IS NOT NULL GROUP BY supplier_id').all(companyId)) {
    receiptsBySup.set(r.supplier_id, Number(r.amt || 0));
  }
  const returnsBySup = new Map();
  for (const r of db.prepare('SELECT supplier_id, SUM(total_amount) AS amt FROM purchase_returns WHERE company_id = ? AND supplier_id IS NOT NULL GROUP BY supplier_id').all(companyId)) {
    returnsBySup.set(r.supplier_id, Number(r.amt || 0));
  }
  const paymentsBySup = new Map();
  for (const r of db.prepare('SELECT supplier_id, SUM(amount) AS amt FROM supplier_payments WHERE company_id = ? GROUP BY supplier_id').all(companyId)) {
    paymentsBySup.set(r.supplier_id, Number(r.amt || 0));
  }
  const poCountBySup = new Map();
  for (const r of db.prepare('SELECT supplier_id, COUNT(*) AS cnt FROM purchase_orders WHERE company_id = ? GROUP BY supplier_id').all(companyId)) {
    poCountBySup.set(r.supplier_id, Number(r.cnt || 0));
  }

  return suppliers.map((s) => {
    const received = round2(receiptsBySup.get(s.id) || 0);
    const returned = round2(returnsBySup.get(s.id) || 0);
    const paid = round2(paymentsBySup.get(s.id) || 0);
    const balance = round2(Math.max(0, received - returned - paid));
    return {
      supplierId: s.id,
      supplierName: s.name,
      country: s.country || '',
      phone: s.contact_phone || '',
      poCount: poCountBySup.get(s.id) || 0,
      totalReceived: received,
      totalReturned: returned,
      totalPaid: paid,
      balanceDue: balance,
    };
  });
}

function getSupplierLedger(companyId, supplierId) {
  if (!companyId || !supplierId) return [];
  const db = getDb();
  const entries = [];
  for (const r of db.prepare('SELECT id, receipt_number, received_date, total_amount, notes, created_at FROM purchase_receipts WHERE company_id = ? AND supplier_id = ?').all(companyId, supplierId)) {
    entries.push({ id: r.id, kind: 'receipt', ref: r.receipt_number, date: r.received_date, debit: Number(r.total_amount || 0), credit: 0, notes: r.notes || '', ts: r.created_at });
  }
  for (const r of db.prepare('SELECT id, return_number, return_date, total_amount, reason, created_at FROM purchase_returns WHERE company_id = ? AND supplier_id = ?').all(companyId, supplierId)) {
    entries.push({ id: r.id, kind: 'return', ref: r.return_number, date: r.return_date, debit: 0, credit: Number(r.total_amount || 0), notes: r.reason || '', ts: r.created_at });
  }
  for (const p of db.prepare('SELECT id, reference, paid_date, amount, method, notes, created_at FROM supplier_payments WHERE company_id = ? AND supplier_id = ?').all(companyId, supplierId)) {
    entries.push({ id: p.id, kind: 'payment', ref: p.reference || p.method.toUpperCase(), date: p.paid_date, debit: 0, credit: Number(p.amount || 0), notes: p.notes || '', ts: p.created_at });
  }
  entries.sort((a, b) => b.ts - a.ts);
  return entries;
}

/* ─── Purchasing KPI Summary & Smart Alerts ───────────────────────── */

function getPurchasingSummary(companyId) {
  if (!companyId) {
    return { openOrders: 0, openOrderValue: 0, orderedThisMonth: 0, lateDeliveries: 0, lowStockCount: 0, missingPhotoCount: 0 };
  }
  const db = getDb();
  const now = Date.now();
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const openRows = db.prepare(`
    SELECT po.id, po.eta,
           COALESCE((SELECT SUM(qty * unit_price_usd_at_po) FROM po_lines l WHERE l.po_id = po.id), 0) AS usd_total
      FROM purchase_orders po
     WHERE po.company_id = ? AND po.status IN ('draft', 'ordered', 'in_transit')
  `).all(companyId);

  let openOrderValue = 0;
  let lateDeliveries = 0;
  for (const r of openRows) {
    openOrderValue += Number(r.usd_total) || 0;
    if (r.eta && Number(r.eta) < now) lateDeliveries += 1;
  }

  const monthRows = db.prepare(`
    SELECT COALESCE((SELECT SUM(qty * unit_price_usd_at_po) FROM po_lines l WHERE l.po_id = po.id), 0) AS usd_total
      FROM purchase_orders po
     WHERE po.company_id = ? AND po.created_at >= ?
  `).all(companyId, monthStart.getTime());
  const orderedThisMonth = monthRows.reduce((s, r) => s + (Number(r.usd_total) || 0), 0);

  const lowStockCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM products
     WHERE company_id = ? AND reorder_point IS NOT NULL AND stock_qty IS NOT NULL AND stock_qty <= reorder_point
  `).get(companyId)?.cnt || 0;

  const missingPhotoCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM products p
     WHERE p.company_id = ?
       AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)
  `).get(companyId)?.cnt || 0;

  return {
    openOrders: openRows.length,
    openOrderValue: round2(openOrderValue),
    orderedThisMonth: round2(orderedThisMonth),
    lateDeliveries,
    lowStockCount: Number(lowStockCount),
    missingPhotoCount: Number(missingPhotoCount),
  };
}

module.exports = {
  listReceipts,
  getReceipt,
  createReceipt,
  deleteReceipt,
  listReturns,
  createReturn,
  deleteReturn,
  recordSupplierPayment,
  getSupplierStatements,
  getSupplierLedger,
  getPurchasingSummary,
};
