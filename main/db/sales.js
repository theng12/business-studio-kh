/**
 * Sales ERP database layer — POS Sales, Invoices, Quotations, Sales Orders,
 * Sales Returns, Delivery Orders, Promotions, and Price Rules.
 */
const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId } = require('./_util');

let _audit = null;
function getAudit() {
  if (!_audit) _audit = require('./auditLog');
  return _audit;
}

const DOC_PREFIX = {
  pos: 'POS',
  invoice: 'INV',
  quotation: 'QT',
  order: 'SO',
  return: 'RET',
  delivery: 'DO',
};

const DEFAULT_STATUS = {
  pos: 'completed',
  invoice: 'unpaid',
  quotation: 'draft',
  order: 'open',
  return: 'completed',
  delivery: 'pending',
};

function newId() { return crypto.randomUUID(); }

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function nextDocNumber(db, companyId, docType) {
  const prefix = DOC_PREFIX[docType] || 'DOC';
  const rows = db.prepare(
    `SELECT doc_number FROM sales_documents
      WHERE company_id = ? AND doc_type = ? AND doc_number LIKE ?`,
  ).all(companyId, docType, `${prefix}-%`);
  let maxSeq = 0;
  for (const r of rows) {
    const tail = String(r.doc_number || '').slice(prefix.length + 1);
    const n = Number.parseInt(tail, 10);
    if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
  }
  return `${prefix}-${String(maxSeq + 1).padStart(4, '0')}`;
}

function rowToDoc(row, lines = null) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id ?? null,
    docType: row.doc_type,
    docNumber: row.doc_number,
    sourceDocId: row.source_doc_id ?? null,
    customerId: row.customer_id ?? null,
    customerName: row.customer_name ?? '',
    customerPhone: row.customer_phone ?? '',
    customerAddress: row.customer_address ?? '',
    status: row.status,
    currency: row.currency || 'USD',
    subtotal: Number(row.subtotal ?? 0),
    discountTotal: Number(row.discount_total ?? 0),
    taxTotal: Number(row.tax_total ?? 0),
    grandTotal: Number(row.grand_total ?? 0),
    paidTotal: Number(row.paid_total ?? 0),
    paymentMethod: row.payment_method ?? 'cash',
    promoId: row.promo_id ?? null,
    promoCode: row.promo_code ?? '',
    notes: row.notes ?? '',
    validUntil: row.valid_until ?? null,
    deliveryDate: row.delivery_date ?? null,
    restock: Boolean(row.restock),
    stockApplied: Boolean(row.stock_applied),
    lineCount: row.line_count != null ? Number(row.line_count) : (lines ? lines.length : 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedByUserId: row.updated_by_user_id ?? null,
    createdByName: row.created_by_name ?? '',
    ...(lines ? { lines } : {}),
  };
}

function normalizeBundleSelections(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned = [];
  for (const s of raw) {
    if (!s || !s.componentProductId) continue;
    const qtyPerBundle = Number(s.qtyPerBundle);
    cleaned.push({
      componentProductId: String(s.componentProductId),
      sku: String(s.sku ?? s.componentSku ?? '').trim(),
      name: String(s.name ?? s.componentName ?? '').trim(),
      qtyPerBundle: Number.isFinite(qtyPerBundle) && qtyPerBundle > 0 ? qtyPerBundle : 1,
      slotName: String(s.slotName ?? '').trim(),
    });
  }
  return cleaned.length > 0 ? cleaned : null;
}

function rowToLine(r) {
  let bundleSelections = null;
  if (r.bundle_selections_json) {
    try {
      const parsed = JSON.parse(r.bundle_selections_json);
      if (Array.isArray(parsed) && parsed.length > 0) bundleSelections = parsed;
    } catch (_) { /* ignore malformed JSON */ }
  }
  return {
    id: r.id,
    documentId: r.document_id,
    productId: r.product_id ?? null,
    sku: r.sku ?? '',
    name: r.name ?? '',
    unit: r.unit ?? '',
    qty: Number(r.qty ?? 0),
    unitPrice: Number(r.unit_price ?? 0),
    discountPct: Number(r.discount_pct ?? 0),
    lineTotal: Number(r.line_total ?? 0),
    sortOrder: Number(r.sort_order ?? 0),
    bundleSelections,
  };
}

function computeTotals(lines, { discountTotal = 0, taxTotal = 0 } = {}) {
  let subtotal = 0;
  const normalized = (lines || []).map((l, idx) => {
    const qty = Math.max(0, Number(l.qty) || 0);
    const unitPrice = Math.max(0, Number(l.unitPrice) || 0);
    const discountPct = Math.max(0, Math.min(100, Number(l.discountPct) || 0));
    const lineTotal = round2(qty * unitPrice * (1 - discountPct / 100));
    subtotal += lineTotal;
    const bundleSelections = normalizeBundleSelections(l.bundleSelections);
    return {
      id: l.id || newId(),
      productId: l.productId ?? null,
      sku: String(l.sku ?? '').trim(),
      name: String(l.name ?? '').trim() || String(l.sku ?? 'Item'),
      unit: String(l.unit ?? '').trim(),
      qty,
      unitPrice,
      discountPct,
      lineTotal,
      sortOrder: idx,
      bundleSelections,
      bundleSelectionsJson: bundleSelections ? JSON.stringify(bundleSelections) : null,
    };
  });
  subtotal = round2(subtotal);
  const disc = Math.max(0, round2(discountTotal));
  const tax = Math.max(0, round2(taxTotal));
  const grandTotal = round2(Math.max(0, subtotal - disc + tax));
  return { lines: normalized, subtotal, discountTotal: disc, taxTotal: tax, grandTotal };
}

function resolveDefaultBundleSelections(db, bundleProductId) {
  const rows = db.prepare(
    `SELECT component_product_id, qty_per_bundle, slot_name, is_default
       FROM product_bundle_items
      WHERE bundle_product_id = ?
      ORDER BY sort_order ASC, id ASC`,
  ).all(bundleProductId);
  if (!rows.length) return [];

  const selections = [];
  const slotGroups = new Map();
  for (const r of rows) {
    const slot = String(r.slot_name ?? '').trim();
    if (!slot) {
      selections.push({
        componentProductId: r.component_product_id,
        qtyPerBundle: Number(r.qty_per_bundle) > 0 ? Number(r.qty_per_bundle) : 1,
        slotName: '',
      });
    } else {
      const list = slotGroups.get(slot);
      if (list) list.push(r);
      else slotGroups.set(slot, [r]);
    }
  }
  for (const [slot, group] of slotGroups.entries()) {
    const chosen = group.find((r) => Boolean(r.is_default)) || group[0];
    if (chosen) {
      selections.push({
        componentProductId: chosen.component_product_id,
        qtyPerBundle: Number(chosen.qty_per_bundle) > 0 ? Number(chosen.qty_per_bundle) : 1,
        slotName: slot,
      });
    }
  }
  return selections;
}

function adjustWarehouseStockRow(db, companyId, branchId, productId, delta, now) {
  if (!companyId || !productId || !delta) return;
  const row = branchId
    ? db.prepare(
        `SELECT id, qty FROM warehouse_stock
          WHERE company_id = ? AND branch_id = ? AND product_id = ?
          ORDER BY CASE WHEN batch_lot = '' THEN 0 ELSE 1 END, qty DESC
          LIMIT 1`,
      ).get(companyId, branchId, productId)
    : db.prepare(
        `SELECT id, qty FROM warehouse_stock
          WHERE company_id = ? AND product_id = ?
          ORDER BY CASE WHEN batch_lot = '' THEN 0 ELSE 1 END, qty DESC
          LIMIT 1`,
      ).get(companyId, productId);
  if (row) {
    const nextQty = Math.max(0, round2(Number(row.qty) + delta));
    db.prepare('UPDATE warehouse_stock SET qty = ?, updated_at = ? WHERE id = ?')
      .run(nextQty, now, row.id);
  }
}

function adjustProductStock(db, lines, direction, ctx = {}) {
  // direction: -1 deduct (sale), +1 add back (return restock)
  const getProdStmt = db.prepare('SELECT id, product_type, stock_qty FROM products WHERE id = ?');
  const updStmt = db.prepare(
    `UPDATE products
        SET stock_qty = MAX(0, stock_qty + ?),
            updated_at = ?
      WHERE id = ? AND stock_qty IS NOT NULL`,
  );
  const now = Date.now();
  const { companyId = null, branchId = null } = ctx;

  for (const line of lines) {
    if (!line.productId || !(line.qty > 0)) continue;
    const prod = getProdStmt.get(line.productId);
    if (!prod) continue;
    const productType = prod.product_type || 'goods';

    if (productType === 'service') {
      // Services never touch inventory stock.
      continue;
    }

    if (productType === 'bundle') {
      const components = Array.isArray(line.bundleSelections) && line.bundleSelections.length > 0
        ? line.bundleSelections
        : resolveDefaultBundleSelections(db, line.productId);
      for (const item of components) {
        if (!item?.componentProductId) continue;
        const comp = getProdStmt.get(item.componentProductId);
        if (!comp || (comp.product_type || 'goods') === 'service') continue;
        const qtyPer = Number(item.qtyPerBundle) > 0 ? Number(item.qtyPerBundle) : 1;
        const delta = direction * line.qty * qtyPer;
        updStmt.run(delta, now, item.componentProductId);
        adjustWarehouseStockRow(db, companyId, branchId, item.componentProductId, delta, now);
      }
      continue;
    }

    const delta = direction * line.qty;
    updStmt.run(delta, now, line.productId);
    adjustWarehouseStockRow(db, companyId, branchId, line.productId, delta, now);
  }
}

function listDocs(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  const where = ['d.company_id = ?'];
  const params = [companyId];
  if (opts.docType && opts.docType !== 'all') {
    where.push('d.doc_type = ?');
    params.push(opts.docType);
  }
  if (opts.status) {
    where.push('d.status = ?');
    params.push(opts.status);
  }
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim()}%`;
    where.push('(d.doc_number LIKE ? OR d.customer_name LIKE ? OR d.customer_phone LIKE ? OR d.notes LIKE ?)');
    params.push(q, q, q, q);
  }
  const rows = db.prepare(`
    SELECT d.*,
           u.name AS created_by_name,
           (SELECT COUNT(*) FROM sales_document_lines l WHERE l.document_id = d.id) AS line_count
      FROM sales_documents d
      LEFT JOIN users u ON u.id = d.updated_by_user_id
     WHERE ${where.join(' AND ')}
     ORDER BY d.created_at DESC
     LIMIT 500
  `).all(...params);
  return rows.map((r) => rowToDoc(r));
}

function getDoc(id) {
  if (!id) return null;
  const db = getDb();
  const row = db.prepare(`
    SELECT d.*, u.name AS created_by_name
      FROM sales_documents d
      LEFT JOIN users u ON u.id = d.updated_by_user_id
     WHERE d.id = ?
  `).get(id);
  if (!row) return null;
  const lines = db.prepare(
    'SELECT * FROM sales_document_lines WHERE document_id = ? ORDER BY sort_order ASC',
  ).all(id).map(rowToLine);
  return rowToDoc(row, lines);
}

function createDoc(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const docType = input.docType;
  if (!DOC_PREFIX[docType]) throw new Error(`Unsupported sales document type: ${docType}`);
  const db = getDb();
  const id = newId();
  const now = Date.now();
  const docNumber = input.docNumber?.trim() || nextDocNumber(db, input.companyId, docType);
  const { lines, subtotal, discountTotal, taxTotal, grandTotal } = computeTotals(input.lines, {
    discountTotal: input.discountTotal,
    taxTotal: input.taxTotal,
  });
  const status = input.status || DEFAULT_STATUS[docType];
  const paidTotal = docType === 'pos'
    ? round2(input.paidTotal ?? grandTotal)
    : round2(input.paidTotal ?? 0);
  const restock = docType === 'return' ? (input.restock ? 1 : 0) : 0;
  const shouldDeductStock = (docType === 'pos' || docType === 'invoice') && !input.skipStock && status !== 'void';
  const shouldRestock = docType === 'return' && restock === 1 && status !== 'void';

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO sales_documents (
        id, company_id, branch_id, doc_type, doc_number, source_doc_id,
        customer_id, customer_name, customer_phone, customer_address,
        status, currency, subtotal, discount_total, tax_total, grand_total, paid_total,
        payment_method, promo_id, promo_code, notes, valid_until, delivery_date,
        restock, stock_applied, created_at, updated_at, updated_by_user_id
      ) VALUES (
        @id, @companyId, @branchId, @docType, @docNumber, @sourceDocId,
        @customerId, @customerName, @customerPhone, @customerAddress,
        @status, @currency, @subtotal, @discountTotal, @taxTotal, @grandTotal, @paidTotal,
        @paymentMethod, @promoId, @promoCode, @notes, @validUntil, @deliveryDate,
        @restock, @stockApplied, @createdAt, @updatedAt, @updatedByUserId
      )
    `).run({
      id,
      companyId: input.companyId,
      branchId: input.branchId ?? null,
      docType,
      docNumber,
      sourceDocId: input.sourceDocId ?? null,
      customerId: input.customerId ?? null,
      customerName: String(input.customerName ?? '').trim(),
      customerPhone: String(input.customerPhone ?? '').trim(),
      customerAddress: String(input.customerAddress ?? '').trim(),
      status,
      currency: input.currency || 'USD',
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      paidTotal,
      paymentMethod: input.paymentMethod || 'cash',
      promoId: input.promoId ?? null,
      promoCode: String(input.promoCode ?? '').trim(),
      notes: String(input.notes ?? '').trim(),
      validUntil: input.validUntil ?? null,
      deliveryDate: input.deliveryDate ?? null,
      restock,
      stockApplied: (shouldDeductStock || shouldRestock) ? 1 : 0,
      createdAt: now,
      updatedAt: now,
      updatedByUserId: getCallerUserId(),
    });

    const insertLine = db.prepare(`
      INSERT INTO sales_document_lines (
        id, document_id, product_id, sku, name, unit, qty, unit_price, discount_pct, line_total, sort_order, bundle_selections_json
      ) VALUES (
        @id, @documentId, @productId, @sku, @name, @unit, @qty, @unitPrice, @discountPct, @lineTotal, @sortOrder, @bundleSelectionsJson
      )
    `);
    for (const l of lines) {
      insertLine.run({ ...l, documentId: id });
    }
    const stockCtx = { companyId: input.companyId, branchId: input.branchId ?? null };
    if (shouldDeductStock) adjustProductStock(db, lines, -1, stockCtx);
    if (shouldRestock) adjustProductStock(db, lines, 1, stockCtx);
  });
  tx();

  const created = getDoc(id);
  try {
    getAudit().log({
      entityType: 'sales_doc',
      entityId: id,
      action: 'create',
      after: {
        docType: created.docType,
        docNumber: created.docNumber,
        status: created.status,
        grandTotal: created.grandTotal,
        customerName: created.customerName,
      },
    });
  } catch (_) { /* audit failure should not break create */ }
  try { require('./customers').awardLoyaltyForDocument(db, created); } catch (_) { /* non-blocking */ }
  return created;
}

function updateDoc(id, patch) {
  const existing = getDoc(id);
  if (!existing) throw new Error('Sales document not found');
  const db = getDb();
  const now = Date.now();
  const nextLines = Array.isArray(patch.lines) ? patch.lines : existing.lines;
  const { lines, subtotal, discountTotal, taxTotal, grandTotal } = computeTotals(nextLines, {
    discountTotal: 'discountTotal' in patch ? patch.discountTotal : existing.discountTotal,
    taxTotal: 'taxTotal' in patch ? patch.taxTotal : existing.taxTotal,
  });
  const nextStatus = patch.status ?? existing.status;
  const nextPaid = 'paidTotal' in patch ? round2(patch.paidTotal) : existing.paidTotal;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE sales_documents
         SET branch_id = @branchId,
             customer_id = @customerId,
             customer_name = @customerName,
             customer_phone = @customerPhone,
             customer_address = @customerAddress,
             status = @status,
             subtotal = @subtotal,
             discount_total = @discountTotal,
             tax_total = @taxTotal,
             grand_total = @grandTotal,
             paid_total = @paidTotal,
             payment_method = @paymentMethod,
             notes = @notes,
             valid_until = @validUntil,
             delivery_date = @deliveryDate,
             updated_at = @updatedAt,
             updated_by_user_id = @updatedByUserId
       WHERE id = @id
    `).run({
      id,
      branchId: 'branchId' in patch ? patch.branchId : existing.branchId,
      customerId: 'customerId' in patch ? patch.customerId : existing.customerId,
      customerName: 'customerName' in patch ? String(patch.customerName ?? '').trim() : existing.customerName,
      customerPhone: 'customerPhone' in patch ? String(patch.customerPhone ?? '').trim() : existing.customerPhone,
      customerAddress: 'customerAddress' in patch ? String(patch.customerAddress ?? '').trim() : existing.customerAddress,
      status: nextStatus,
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      paidTotal: nextPaid,
      paymentMethod: patch.paymentMethod ?? existing.paymentMethod,
      notes: 'notes' in patch ? String(patch.notes ?? '').trim() : existing.notes,
      validUntil: 'validUntil' in patch ? patch.validUntil : existing.validUntil,
      deliveryDate: 'deliveryDate' in patch ? patch.deliveryDate : existing.deliveryDate,
      updatedAt: now,
      updatedByUserId: getCallerUserId(),
    });

    if (Array.isArray(patch.lines)) {
      if (existing.stockApplied) {
        const prevDir = existing.docType === 'return' ? -1 : 1;
        adjustProductStock(db, existing.lines, prevDir, {
          companyId: existing.companyId,
          branchId: existing.branchId,
        });
      }
      db.prepare('DELETE FROM sales_document_lines WHERE document_id = ?').run(id);
      const insertLine = db.prepare(`
        INSERT INTO sales_document_lines (
          id, document_id, product_id, sku, name, unit, qty, unit_price, discount_pct, line_total, sort_order, bundle_selections_json
        ) VALUES (
          @id, @documentId, @productId, @sku, @name, @unit, @qty, @unitPrice, @discountPct, @lineTotal, @sortOrder, @bundleSelectionsJson
        )
      `);
      for (const l of lines) insertLine.run({ ...l, documentId: id });
      if (existing.stockApplied) {
        const nextDir = existing.docType === 'return' ? 1 : -1;
        adjustProductStock(db, lines, nextDir, {
          companyId: existing.companyId,
          branchId: 'branchId' in patch ? patch.branchId : existing.branchId,
        });
      }
    }
  });
  tx();

  const updated = getDoc(id);
  try {
    getAudit().log({
      entityType: 'sales_doc',
      entityId: id,
      action: 'update',
      before: { status: existing.status, grandTotal: existing.grandTotal, paidTotal: existing.paidTotal },
      after: { status: updated.status, grandTotal: updated.grandTotal, paidTotal: updated.paidTotal },
    });
  } catch (_) { /* ignore */ }
  try { require('./customers').awardLoyaltyForDocument(db, updated); } catch (_) { /* non-blocking */ }
  return updated;
}

function convertDoc(sourceId, targetDocType) {
  const source = getDoc(sourceId);
  if (!source) throw new Error('Source document not found');
  if (!DOC_PREFIX[targetDocType]) throw new Error(`Unsupported target type: ${targetDocType}`);
  const created = createDoc({
    companyId: source.companyId,
    branchId: source.branchId,
    docType: targetDocType,
    sourceDocId: source.id,
    customerId: source.customerId,
    customerName: source.customerName,
    customerPhone: source.customerPhone,
    customerAddress: source.customerAddress,
    currency: source.currency,
    discountTotal: source.discountTotal,
    taxTotal: source.taxTotal,
    paymentMethod: source.paymentMethod,
    promoId: source.promoId,
    promoCode: source.promoCode,
    notes: source.notes ? `From ${source.docNumber} — ${source.notes}` : `Converted from ${source.docNumber}`,
    lines: source.lines.map((l) => ({
      productId: l.productId,
      sku: l.sku,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      bundleSelections: l.bundleSelections ?? null,
    })),
  });
  if (source.docType === 'quotation' && source.status !== 'converted') {
    updateDoc(source.id, { status: 'converted' });
  }
  return created;
}

function deleteDoc(id) {
  const existing = getDoc(id);
  if (!existing) return false;
  getDb().prepare('DELETE FROM sales_documents WHERE id = ?').run(id);
  try {
    getAudit().log({
      entityType: 'sales_doc',
      entityId: id,
      action: 'delete',
      before: { docType: existing.docType, docNumber: existing.docNumber, grandTotal: existing.grandTotal },
    });
  } catch (_) { /* ignore */ }
  return true;
}

/* ─── Promotions ──────────────────────────────────────────────────── */

function rowToPromo(r) {
  if (!r) return null;
  return {
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    code: r.code ?? '',
    kind: r.kind || 'percent',
    value: Number(r.value ?? 0),
    minOrderAmount: Number(r.min_order_amount ?? 0),
    startsAt: r.starts_at ?? null,
    endsAt: r.ends_at ?? null,
    active: Boolean(r.active),
    notes: r.notes ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function listPromotions(companyId) {
  if (!companyId) return [];
  return getDb()
    .prepare('SELECT * FROM sales_promotions WHERE company_id = ? ORDER BY active DESC, updated_at DESC')
    .all(companyId)
    .map(rowToPromo);
}

function savePromotion(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Promotion name is required');
  const db = getDb();
  const now = Date.now();
  const id = input.id || newId();
  const existing = input.id ? db.prepare('SELECT id FROM sales_promotions WHERE id = ?').get(input.id) : null;
  const payload = {
    id,
    companyId: input.companyId,
    name,
    code: String(input.code ?? '').trim().toUpperCase(),
    kind: input.kind === 'fixed' ? 'fixed' : 'percent',
    value: Math.max(0, Number(input.value) || 0),
    minOrderAmount: Math.max(0, Number(input.minOrderAmount) || 0),
    startsAt: input.startsAt || null,
    endsAt: input.endsAt || null,
    active: input.active === false ? 0 : 1,
    notes: String(input.notes ?? '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  if (existing) {
    db.prepare(`
      UPDATE sales_promotions
         SET name = @name, code = @code, kind = @kind, value = @value,
             min_order_amount = @minOrderAmount, starts_at = @startsAt, ends_at = @endsAt,
             active = @active, notes = @notes, updated_at = @updatedAt
       WHERE id = @id
    `).run(payload);
  } else {
    db.prepare(`
      INSERT INTO sales_promotions (
        id, company_id, name, code, kind, value, min_order_amount,
        starts_at, ends_at, active, notes, created_at, updated_at
      ) VALUES (
        @id, @companyId, @name, @code, @kind, @value, @minOrderAmount,
        @startsAt, @endsAt, @active, @notes, @createdAt, @updatedAt
      )
    `).run(payload);
  }
  return rowToPromo(db.prepare('SELECT * FROM sales_promotions WHERE id = ?').get(id));
}

function deletePromotion(id) {
  if (!id) return false;
  return getDb().prepare('DELETE FROM sales_promotions WHERE id = ?').run(id).changes > 0;
}

/* ─── Price Rules ─────────────────────────────────────────────────── */

function rowToPriceRule(r) {
  if (!r) return null;
  return {
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    tier: r.tier || 'retail',
    categoryId: r.category_id ?? null,
    brandId: r.brand_id ?? null,
    minQty: Number(r.min_qty ?? 1),
    adjustmentKind: r.adjustment_kind || 'percent_discount',
    adjustmentValue: Number(r.adjustment_value ?? 0),
    active: Boolean(r.active),
    notes: r.notes ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function listPriceRules(companyId) {
  if (!companyId) return [];
  return getDb()
    .prepare('SELECT * FROM sales_price_rules WHERE company_id = ? ORDER BY active DESC, updated_at DESC')
    .all(companyId)
    .map(rowToPriceRule);
}

function savePriceRule(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Price rule name is required');
  const db = getDb();
  const now = Date.now();
  const id = input.id || newId();
  const existing = input.id ? db.prepare('SELECT id FROM sales_price_rules WHERE id = ?').get(input.id) : null;
  const payload = {
    id,
    companyId: input.companyId,
    name,
    tier: input.tier || 'retail',
    categoryId: input.categoryId || null,
    brandId: input.brandId || null,
    minQty: Math.max(1, Number(input.minQty) || 1),
    adjustmentKind: ['percent_discount', 'markup_pct', 'fixed_price'].includes(input.adjustmentKind)
      ? input.adjustmentKind
      : 'percent_discount',
    adjustmentValue: Math.max(0, Number(input.adjustmentValue) || 0),
    active: input.active === false ? 0 : 1,
    notes: String(input.notes ?? '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  if (existing) {
    db.prepare(`
      UPDATE sales_price_rules
         SET name = @name, tier = @tier, category_id = @categoryId, brand_id = @brandId,
             min_qty = @minQty, adjustment_kind = @adjustmentKind,
             adjustment_value = @adjustmentValue, active = @active,
             notes = @notes, updated_at = @updatedAt
       WHERE id = @id
    `).run(payload);
  } else {
    db.prepare(`
      INSERT INTO sales_price_rules (
        id, company_id, name, tier, category_id, brand_id, min_qty,
        adjustment_kind, adjustment_value, active, notes, created_at, updated_at
      ) VALUES (
        @id, @companyId, @name, @tier, @categoryId, @brandId, @minQty,
        @adjustmentKind, @adjustmentValue, @active, @notes, @createdAt, @updatedAt
      )
    `).run(payload);
  }
  return rowToPriceRule(db.prepare('SELECT * FROM sales_price_rules WHERE id = ?').get(id));
}

function deletePriceRule(id) {
  if (!id) return false;
  return getDb().prepare('DELETE FROM sales_price_rules WHERE id = ?').run(id).changes > 0;
}

/* ─── Deposits & Partial Payments ─────────────────────────────────── */

function rowToPayment(r) {
  if (!r) return null;
  return {
    id: r.id,
    documentId: r.document_id,
    companyId: r.company_id,
    amount: Number(r.amount ?? 0),
    currency: r.currency || 'USD',
    exchangeRate: Number(r.exchange_rate ?? 1),
    method: r.method || 'cash',
    reference: r.reference ?? '',
    notes: r.notes ?? '',
    paidAt: r.paid_at,
    createdByUserId: r.created_by_user_id ?? null,
  };
}

function listPayments(documentId) {
  if (!documentId) return [];
  return getDb()
    .prepare('SELECT * FROM sales_payments WHERE document_id = ? ORDER BY paid_at DESC')
    .all(documentId)
    .map(rowToPayment);
}

function recordPayment(input) {
  const doc = getDoc(input?.documentId);
  if (!doc) throw new Error('Sales document not found');
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (!(amount > 0)) throw new Error('Payment amount must be greater than 0');
  const db = getDb();
  const id = newId();
  const now = Date.now();
  const nextPaid = round2(doc.paidTotal + amount);
  let nextStatus = doc.status;
  if (doc.docType === 'invoice') {
    nextStatus = nextPaid >= doc.grandTotal ? 'paid' : 'partial';
  }

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO sales_payments (
        id, document_id, company_id, amount, currency, exchange_rate,
        method, reference, notes, paid_at, created_by_user_id
      ) VALUES (
        @id, @documentId, @companyId, @amount, @currency, @exchangeRate,
        @method, @reference, @notes, @paidAt, @createdByUserId
      )
    `).run({
      id,
      documentId: doc.id,
      companyId: doc.companyId,
      amount,
      currency: input.currency || 'USD',
      exchangeRate: Number(input.exchangeRate) || 1,
      method: input.method || 'cash',
      reference: String(input.reference ?? '').trim(),
      notes: String(input.notes ?? '').trim(),
      paidAt: input.paidAt || now,
      createdByUserId: getCallerUserId(),
    });
    db.prepare(`
      UPDATE sales_documents
         SET paid_total = ?, status = ?, updated_at = ?, updated_by_user_id = ?
       WHERE id = ?
    `).run(nextPaid, nextStatus, now, getCallerUserId(), doc.id);
  });
  tx();

  try {
    getAudit().log({
      entityType: 'sales_doc',
      entityId: doc.id,
      action: 'payment',
      after: { amount, method: input.method || 'cash', paidTotal: nextPaid, status: nextStatus },
    });
  } catch (_) { /* ignore */ }
  const updatedDoc = getDoc(doc.id);
  try { require('./customers').awardLoyaltyForDocument(db, updatedDoc); } catch (_) { /* non-blocking */ }
  return { payment: rowToPayment(db.prepare('SELECT * FROM sales_payments WHERE id = ?').get(id)), doc: updatedDoc };
}

module.exports = {
  listDocs,
  getDoc,
  createDoc,
  updateDoc,
  convertDoc,
  deleteDoc,
  listPromotions,
  savePromotion,
  deletePromotion,
  listPriceRules,
  savePriceRule,
  deletePriceRule,
  listPayments,
  recordPayment,
};
