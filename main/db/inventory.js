/**
 * Inventory ERP & Cross-Module Overview database layer:
 *   - Inventory Overview (KPIs, Stock Activity, Alerts, Stock by Product & Category)
 *   - Product Overview (Sales & Pricing, Catalog, Price Checks health panel)
 *   - Sales Overview (Revenue, Gross Profit, Orders, Unpaid AR, Top Products)
 *   - Multi-warehouse Stock List, Transfers, Adjustments, Stock History, Expiry Report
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

function upsertWarehouseQty(db, { companyId, branchId, productId, batchLot = '', delta }) {
  const now = Date.now();
  const lot = String(batchLot || '').trim();
  const existing = db.prepare(
    'SELECT id, qty FROM warehouse_stock WHERE company_id = ? AND branch_id = ? AND product_id = ? AND batch_lot = ?',
  ).get(companyId, branchId, productId, lot);
  if (existing) {
    const nextQty = Math.max(0, round2(Number(existing.qty) + delta));
    db.prepare('UPDATE warehouse_stock SET qty = ?, updated_at = ? WHERE id = ?').run(nextQty, now, existing.id);
    return nextQty;
  }
  const nextQty = Math.max(0, round2(delta));
  db.prepare(`
    INSERT INTO warehouse_stock (id, company_id, branch_id, product_id, batch_lot, qty, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(newId(), companyId, branchId, productId, lot, nextQty, now);
  return nextQty;
}

function recordMovement(db, m) {
  db.prepare(`
    INSERT INTO stock_movements (
      id, company_id, product_id, sku, product_name, branch_id,
      movement_type, qty_delta, balance_after, batch_lot,
      ref_type, ref_id, ref_number, notes, created_at, created_by_user_id
    ) VALUES (
      @id, @companyId, @productId, @sku, @productName, @branchId,
      @movementType, @qtyDelta, @balanceAfter, @batchLot,
      @refType, @refId, @refNumber, @notes, @createdAt, @createdByUserId
    )
  `).run({
    id: newId(),
    companyId: m.companyId,
    productId: m.productId || null,
    sku: m.sku || '',
    productName: m.productName || '',
    branchId: m.branchId || null,
    movementType: m.movementType,
    qtyDelta: Number(m.qtyDelta) || 0,
    balanceAfter: m.balanceAfter != null ? Number(m.balanceAfter) : null,
    batchLot: String(m.batchLot || '').trim(),
    refType: m.refType || null,
    refId: m.refId || null,
    refNumber: m.refNumber || '',
    notes: String(m.notes || '').trim(),
    createdAt: Date.now(),
    createdByUserId: getCallerUserId(),
  });
}

/* ─── Inventory Overview ──────────────────────────────────────────── */

function getInventoryOverview(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  const days = Math.max(1, Number(opts.days) || 30);
  const since = Date.now() - days * 86_400_000;
  const since90 = Date.now() - 90 * 86_400_000;

  const where = ['p.company_id = ?'];
  const params = [companyId];
  if (opts.categoryId) { where.push('p.category_id = ?'); params.push(opts.categoryId); }
  if (opts.brandId) { where.push('p.brand_id = ?'); params.push(opts.brandId); }

  const products = db.prepare(`
    SELECT p.id, p.sku, p.name, p.stock_qty, p.reorder_point, p.price_retail, p.price_wholesale,
           c.name AS category_name,
           COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0) AS unit_cost
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
     WHERE ${where.join(' AND ')}
  `).all(...params);

  // Sold qty in period + last sold timestamp per product
  const soldInPeriod = new Map();
  const soldIn90 = new Set();
  for (const r of db.prepare(`
    SELECT l.product_id, SUM(l.qty) AS qty, MAX(d.created_at) AS last_at
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND l.product_id IS NOT NULL
     GROUP BY l.product_id
  `).all(companyId)) {
    if (Number(r.last_at) >= since90) soldIn90.add(r.product_id);
  }
  for (const r of db.prepare(`
    SELECT l.product_id, SUM(l.qty) AS qty
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void'
       AND d.created_at >= ? AND l.product_id IS NOT NULL
     GROUP BY l.product_id
  `).all(companyId, since)) {
    soldInPeriod.set(r.product_id, Number(r.qty || 0));
  }

  // On PO qty + Delivering qty
  const onPo = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS qty
      FROM po_lines l
      JOIN purchase_orders po ON po.id = l.po_id
     WHERE po.company_id = ? AND po.status IN ('ordered', 'in_transit')
  `).get(companyId)?.qty || 0;

  const delivering = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS qty
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type = 'delivery' AND d.status IN ('pending', 'dispatched')
  `).get(companyId)?.qty || 0;

  // Optional per-warehouse qty lookup when filtering by a specific branch/warehouse
  let whQtyByProduct = null;
  if (opts.branchId) {
    whQtyByProduct = new Map();
    for (const r of db.prepare(
      'SELECT product_id, SUM(qty) AS qty FROM warehouse_stock WHERE company_id = ? AND branch_id = ? GROUP BY product_id',
    ).all(companyId, opts.branchId)) {
      whQtyByProduct.set(r.product_id, Number(r.qty || 0));
    }
  }
  const qtyOf = (p) => (whQtyByProduct ? (whQtyByProduct.get(p.id) || 0) : (Number(p.stock_qty) || 0));

  let onHandQty = 0;
  let stockCostValue = 0;
  let stockRetailValue = 0;
  let outOfStock = 0;
  let lowStock = 0;
  let noSale90 = 0;
  let totalSoldPeriod = 0;
  const byCategory = new Map();

  for (const p of products) {
    const qty = qtyOf(p);
    const cost = Number(p.unit_cost) || 0;
    const retail = Number(p.price_retail) || 0;
    onHandQty += qty;
    stockCostValue += qty * cost;
    stockRetailValue += qty * retail;
    if (qty <= 0) outOfStock += 1;
    else if (p.reorder_point != null && qty <= Number(p.reorder_point)) lowStock += 1;
    if (qty > 0 && !soldIn90.has(p.id)) noSale90 += 1;
    totalSoldPeriod += soldInPeriod.get(p.id) || 0;

    const cat = p.category_name || 'Uncategorized';
    byCategory.set(cat, (byCategory.get(cat) || 0) + qty * cost);
  }

  const dailyRate = totalSoldPeriod / days;
  const daysOfInventory = dailyRate > 0 ? Math.round(onHandQty / dailyRate) : null;

  const topProducts = [...products]
    .sort((a, b) => qtyOf(b) - qtyOf(a))
    .slice(0, 12)
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name || p.sku,
      onHand: qtyOf(p),
      costValue: round2(qtyOf(p) * (Number(p.unit_cost) || 0)),
    }));

  const categoryBreakdown = Array.from(byCategory.entries())
    .map(([name, value]) => ({ name, value: round2(value) }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  return {
    productCount: products.length,
    onHandQty: round2(onHandQty),
    stockCostValue: round2(stockCostValue),
    stockRetailValue: round2(stockRetailValue),
    onPurchaseOrder: round2(onPo),
    delivering: round2(delivering),
    soldInPeriod: round2(totalSoldPeriod),
    daysOfInventory,
    outOfStock,
    lowStock,
    noSale90,
    topProducts,
    categoryBreakdown,
  };
}

/* ─── Product Overview & Price Checks ─────────────────────────────── */

function getProductOverview(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  const days = Math.max(1, Number(opts.days) || 30);
  const since = Date.now() - days * 86_400_000;

  const products = db.prepare(`
    SELECT p.id, p.sku, p.name, p.price_retail, p.price_wholesale, p.stock_qty, p.variant,
           COALESCE(lc.latest_landed_cost_usd, 0) AS landed_cost,
           (SELECT COUNT(*) FROM product_images i WHERE i.product_id = p.id) AS img_count
      FROM products p
      LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
     WHERE p.company_id = ?
  `).all(companyId);

  const salesRows = db.prepare(`
    SELECT l.product_id, SUM(l.qty) AS qty, SUM(l.line_total) AS revenue
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND d.created_at >= ?
     GROUP BY l.product_id
  `).all(companyId, since);

  const allTimeSold = new Set(
    db.prepare(`
      SELECT DISTINCT l.product_id
        FROM sales_document_lines l
        JOIN sales_documents d ON d.id = l.document_id
       WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND l.product_id IS NOT NULL
    `).all(companyId).map((r) => r.product_id),
  );

  const costById = new Map(products.map((p) => [p.id, Number(p.landed_cost || p.price_wholesale || 0)]));
  let salesRevenue = 0;
  let grossProfit = 0;
  let qtySold = 0;
  const soldIdsPeriod = new Set();
  for (const r of salesRows) {
    const rev = Number(r.revenue || 0);
    const q = Number(r.qty || 0);
    const unitCost = costById.get(r.product_id) || 0;
    salesRevenue += rev;
    grossProfit += rev - (q * unitCost);
    qtySold += q;
    if (r.product_id) soldIdsPeriod.add(r.product_id);
  }

  let noRetailPrice = 0;
  let noWholesalePrice = 0;
  let wholesaleAboveRetail = 0;
  let costAtOrAboveRetail = 0;
  let marginUnder10 = 0;
  let withVariants = 0;
  let missingImages = 0;
  let neverSold = 0;
  let notSoldInPeriod = 0;

  for (const p of products) {
    const retail = p.price_retail != null ? Number(p.price_retail) : null;
    const wholesale = p.price_wholesale != null ? Number(p.price_wholesale) : null;
    const cost = Number(p.landed_cost || 0);

    if (retail == null || retail <= 0) noRetailPrice += 1;
    if (wholesale == null || wholesale <= 0) noWholesalePrice += 1;
    if (retail != null && wholesale != null && wholesale > retail) wholesaleAboveRetail += 1;
    if (retail != null && cost > 0 && cost >= retail) costAtOrAboveRetail += 1;
    if (retail != null && retail > 0 && cost > 0 && ((retail - cost) / retail) < 0.1) marginUnder10 += 1;
    if (p.variant && String(p.variant).trim()) withVariants += 1;
    if (Number(p.img_count || 0) === 0) missingImages += 1;
    if (!allTimeSold.has(p.id)) neverSold += 1;
    if (!soldIdsPeriod.has(p.id)) notSoldInPeriod += 1;
  }

  return {
    totalProducts: products.length,
    productsSold: soldIdsPeriod.size,
    salesRevenue: round2(salesRevenue),
    grossProfit: round2(grossProfit),
    marginPct: salesRevenue > 0 ? round2((grossProfit / salesRevenue) * 100) : 0,
    qtySold: round2(qtySold),
    notSoldInPeriod,
    neverSold,
    withVariants,
    missingImages,
    priceChecks: {
      noRetailPrice,
      noWholesalePrice,
      wholesaleAboveRetail,
      costAtOrAboveRetail,
      marginUnder10,
    },
  };
}

/* ─── Sales Overview ──────────────────────────────────────────────── */

function getSalesOverview(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  const days = Math.max(1, Number(opts.days) || 30);
  const since = Date.now() - days * 86_400_000;

  const docs = db.prepare(`
    SELECT doc_type, status, grand_total, paid_total, created_at
      FROM sales_documents
     WHERE company_id = ? AND status != 'void' AND created_at >= ?
  `).all(companyId, since);

  let revenue = 0;
  let posCount = 0;
  let invoiceCount = 0;
  let quotationCount = 0;
  let orderCount = 0;
  let returnTotal = 0;
  let unpaidBalance = 0;

  for (const d of docs) {
    const gt = Number(d.grand_total || 0);
    const pt = Number(d.paid_total || 0);
    if (d.doc_type === 'pos') { revenue += gt; posCount += 1; }
    else if (d.doc_type === 'invoice') {
      revenue += gt;
      invoiceCount += 1;
      unpaidBalance += Math.max(0, gt - pt);
    } else if (d.doc_type === 'quotation') { quotationCount += 1; }
    else if (d.doc_type === 'order') { orderCount += 1; }
    else if (d.doc_type === 'return') { returnTotal += gt; }
  }

  const topSelling = db.prepare(`
    SELECT l.sku, l.name, SUM(l.qty) AS qty, SUM(l.line_total) AS revenue
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND d.created_at >= ?
     GROUP BY l.sku, l.name
     ORDER BY revenue DESC
     LIMIT 10
  `).all(companyId, since).map((r) => ({
    sku: r.sku || '',
    name: r.name || r.sku || 'Item',
    qty: round2(r.qty),
    revenue: round2(r.revenue),
  }));

  return {
    revenue: round2(revenue),
    netSales: round2(revenue - returnTotal),
    returnTotal: round2(returnTotal),
    unpaidBalance: round2(unpaidBalance),
    posCount,
    invoiceCount,
    quotationCount,
    orderCount,
    topSelling,
  };
}

/* ─── Stock List, Transfers, Adjustments, History, Expiry ─────────── */

function listStock(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  const where = ['p.company_id = ?'];
  const params = [companyId];
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim()}%`;
    where.push('(p.sku LIKE ? OR p.name LIKE ? OR p.barcode LIKE ?)');
    params.push(q, q, q);
  }
  const rows = db.prepare(`
    SELECT p.id, p.sku, p.name, p.barcode, p.unit, p.stock_qty, p.reorder_point,
           p.price_retail, p.expiry_date, c.name AS category_name,
           COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0) AS unit_cost
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
     WHERE ${where.join(' AND ')}
     ORDER BY p.name ASC
     LIMIT 500
  `).all(...params);

  const whByProduct = new Map();
  for (const w of db.prepare('SELECT product_id, branch_id, batch_lot, qty FROM warehouse_stock WHERE company_id = ?').all(companyId)) {
    if (!whByProduct.has(w.product_id)) whByProduct.set(w.product_id, []);
    whByProduct.get(w.product_id).push({ branchId: w.branch_id, batchLot: w.batch_lot, qty: Number(w.qty) });
  }

  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name || r.sku,
    barcode: r.barcode || '',
    unit: r.unit || '',
    categoryName: r.category_name || '',
    stockQty: r.stock_qty != null ? Number(r.stock_qty) : 0,
    reorderPoint: r.reorder_point != null ? Number(r.reorder_point) : null,
    unitCost: Number(r.unit_cost || 0),
    priceRetail: Number(r.price_retail || 0),
    expiryDate: r.expiry_date || null,
    warehouses: whByProduct.get(r.id) || [],
  }));
}

let transferSchemaChecked = false;
function ensureTransferColumns(db) {
  if (transferSchemaChecked) return;
  try {
    const tCols = new Set(db.prepare('PRAGMA table_info(stock_transfers)').all().map((c) => c.name));
    const addT = [
      ['transfer_date', 'TEXT'],
      ['driver_name', 'TEXT'],
      ['vehicle_plate', 'TEXT'],
      ['prepared_by', 'TEXT'],
      ['inspector_name', 'TEXT'],
      ['receiver_name', 'TEXT'],
      ['dispatched_at', 'INTEGER'],
      ['received_at', 'INTEGER'],
    ];
    for (const [col, type] of addT) {
      if (!tCols.has(col)) db.prepare(`ALTER TABLE stock_transfers ADD COLUMN ${col} ${type}`).run();
    }
    const lCols = new Set(db.prepare('PRAGMA table_info(stock_transfer_lines)').all().map((c) => c.name));
    const addL = [
      ['unit', 'TEXT'],
      ['received_qty', 'REAL'],
      ['damage_qty', 'REAL DEFAULT 0'],
      ['notes', 'TEXT'],
    ];
    for (const [col, type] of addL) {
      if (!lCols.has(col)) db.prepare(`ALTER TABLE stock_transfer_lines ADD COLUMN ${col} ${type}`).run();
    }
    transferSchemaChecked = true;
  } catch (_) { /* ignore if table does not exist yet */ }
}

function mapTransferRow(t) {
  return {
    id: t.id,
    companyId: t.company_id,
    transferNumber: t.transfer_number,
    fromBranchId: t.from_branch_id,
    toBranchId: t.to_branch_id,
    status: t.status || 'completed',
    transferDate: t.transfer_date || new Date(t.created_at || Date.now()).toISOString().slice(0, 10),
    driverName: t.driver_name || '',
    vehiclePlate: t.vehicle_plate || '',
    preparedBy: t.prepared_by || '',
    inspectorName: t.inspector_name || '',
    receiverName: t.receiver_name || '',
    dispatchedAt: t.dispatched_at || null,
    receivedAt: t.received_at || null,
    notes: t.notes || '',
    lineCount: Number(t.line_count || 0),
    totalQty: Number(t.total_qty || 0),
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  };
}

function listTransfers(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  ensureTransferColumns(db);
  const where = ['t.company_id = ?'];
  const params = [companyId];
  if (opts.status && opts.status !== 'all') {
    where.push('t.status = ?');
    params.push(opts.status);
  }
  if (opts.warehouseId) {
    where.push('(t.from_branch_id = ? OR t.to_branch_id = ?)');
    params.push(opts.warehouseId, opts.warehouseId);
  }
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim().toLowerCase()}%`;
    where.push(`(LOWER(t.transfer_number) LIKE ? OR LOWER(COALESCE(t.driver_name, '')) LIKE ? OR LOWER(COALESCE(t.vehicle_plate, '')) LIKE ? OR LOWER(COALESCE(t.notes, '')) LIKE ?)`);
    params.push(q, q, q, q);
  }
  return db.prepare(`
    SELECT t.*,
           (SELECT COUNT(*) FROM stock_transfer_lines l WHERE l.transfer_id = t.id) AS line_count,
           (SELECT COALESCE(SUM(qty), 0) FROM stock_transfer_lines l WHERE l.transfer_id = t.id) AS total_qty
      FROM stock_transfers t
     WHERE ${where.join(' AND ')}
     ORDER BY t.created_at DESC
     LIMIT 300
  `).all(...params).map(mapTransferRow);
}

function getTransfer(id) {
  if (!id) return null;
  const db = getDb();
  ensureTransferColumns(db);
  const row = db.prepare(`
    SELECT t.*,
           (SELECT COUNT(*) FROM stock_transfer_lines l WHERE l.transfer_id = t.id) AS line_count,
           (SELECT COALESCE(SUM(qty), 0) FROM stock_transfer_lines l WHERE l.transfer_id = t.id) AS total_qty
      FROM stock_transfers t
     WHERE t.id = ?
  `).get(id);
  if (!row) return null;
  const lines = db.prepare(`
    SELECT * FROM stock_transfer_lines WHERE transfer_id = ? ORDER BY sort_order ASC, id ASC
  `).all(id).map((l) => ({
    id: l.id,
    productId: l.product_id || null,
    sku: l.sku || '',
    name: l.name || '',
    batchLot: l.batch_lot || '',
    unit: l.unit || '',
    qty: Number(l.qty || 0),
    receivedQty: l.received_qty != null ? Number(l.received_qty) : null,
    damageQty: Number(l.damage_qty || 0),
    notes: l.notes || '',
  }));
  return { ...mapTransferRow(row), lines };
}

function createTransfer(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  if (!input.fromBranchId || !input.toBranchId) throw new Error('Source and destination warehouses are required');
  if (input.fromBranchId === input.toBranchId) throw new Error('Source and destination warehouses must be different');
  const db = getDb();
  ensureTransferColumns(db);
  const id = newId();
  const now = Date.now();
  const transferNumber = nextNumber(db, 'stock_transfers', 'transfer_number', input.companyId, 'TR');
  const status = ['draft', 'in_transit', 'completed'].includes(input.status) ? input.status : 'completed';
  const transferDate = String(input.transferDate || new Date(now).toISOString().slice(0, 10)).slice(0, 10);
  const dispatchedAt = (status === 'in_transit' || status === 'completed') ? now : null;
  const receivedAt = status === 'completed' ? now : null;

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO stock_transfers (
        id, company_id, transfer_number, from_branch_id, to_branch_id, status,
        transfer_date, driver_name, vehicle_plate, prepared_by, inspector_name, receiver_name,
        dispatched_at, received_at, notes, created_at, updated_at, updated_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.companyId, transferNumber, input.fromBranchId, input.toBranchId, status,
      transferDate,
      String(input.driverName || '').trim(),
      String(input.vehiclePlate || '').trim(),
      String(input.preparedBy || '').trim(),
      String(input.inspectorName || '').trim(),
      String(input.receiverName || '').trim(),
      dispatchedAt, receivedAt,
      String(input.notes || '').trim(),
      now, now, getCallerUserId(),
    );

    const insLine = db.prepare(`
      INSERT INTO stock_transfer_lines (id, transfer_id, product_id, sku, name, batch_lot, unit, qty, received_qty, damage_qty, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    (input.lines || []).forEach((l, idx) => {
      const qty = Math.max(0, Number(l.qty) || 0);
      if (!(qty > 0)) return;
      const recQty = status === 'completed' ? (l.receivedQty != null ? Math.max(0, Number(l.receivedQty) || 0) : qty) : null;
      const dmgQty = Math.max(0, Number(l.damageQty) || 0);
      insLine.run(
        newId(), id, l.productId || null, l.sku || '', l.name || l.sku || 'Item',
        String(l.batchLot || '').trim(), String(l.unit || '').trim(),
        qty, recQty, dmgQty, String(l.notes || '').trim(), idx,
      );
      if (l.productId && (status === 'in_transit' || status === 'completed')) {
        const balFrom = upsertWarehouseQty(db, { companyId: input.companyId, branchId: input.fromBranchId, productId: l.productId, batchLot: l.batchLot, delta: -qty });
        recordMovement(db, { companyId: input.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: input.fromBranchId, movementType: 'transfer_out', qtyDelta: -qty, balanceAfter: balFrom, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: transferNumber, notes: input.notes });
      }
      if (l.productId && status === 'completed' && recQty > 0) {
        const balTo = upsertWarehouseQty(db, { companyId: input.companyId, branchId: input.toBranchId, productId: l.productId, batchLot: l.batchLot, delta: recQty });
        recordMovement(db, { companyId: input.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: input.toBranchId, movementType: 'transfer_in', qtyDelta: recQty, balanceAfter: balTo, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: transferNumber, notes: input.notes });
      }
    });
  });
  tx();

  try {
    getAudit().log({ entityType: 'stock_transfer', entityId: id, action: 'create', after: { transferNumber, status } });
  } catch (_) { /* ignore */ }
  return { id, transferNumber, status };
}

function updateTransfer(id, input) {
  const db = getDb();
  ensureTransferColumns(db);
  const existing = getTransfer(id);
  if (!existing) throw new Error('Stock transfer not found');
  if (existing.status !== 'draft') throw new Error('Only draft transfers can be edited directly');
  if (!input.fromBranchId || !input.toBranchId) throw new Error('Source and destination warehouses are required');
  if (input.fromBranchId === input.toBranchId) throw new Error('Source and destination warehouses must be different');
  const now = Date.now();
  const nextStatus = ['draft', 'in_transit', 'completed'].includes(input.status) ? input.status : 'draft';
  const dispatchedAt = (nextStatus === 'in_transit' || nextStatus === 'completed') ? now : null;
  const receivedAt = nextStatus === 'completed' ? now : null;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE stock_transfers
         SET from_branch_id = ?, to_branch_id = ?, status = ?, transfer_date = ?,
             driver_name = ?, vehicle_plate = ?, prepared_by = ?, inspector_name = ?, receiver_name = ?,
             dispatched_at = ?, received_at = ?, notes = ?, updated_at = ?, updated_by_user_id = ?
       WHERE id = ?
    `).run(
      input.fromBranchId, input.toBranchId, nextStatus,
      String(input.transferDate || existing.transferDate).slice(0, 10),
      String(input.driverName ?? existing.driverName ?? '').trim(),
      String(input.vehiclePlate ?? existing.vehiclePlate ?? '').trim(),
      String(input.preparedBy ?? existing.preparedBy ?? '').trim(),
      String(input.inspectorName ?? existing.inspectorName ?? '').trim(),
      String(input.receiverName ?? existing.receiverName ?? '').trim(),
      dispatchedAt, receivedAt,
      String(input.notes ?? existing.notes ?? '').trim(),
      now, getCallerUserId(), id,
    );

    db.prepare('DELETE FROM stock_transfer_lines WHERE transfer_id = ?').run(id);
    const insLine = db.prepare(`
      INSERT INTO stock_transfer_lines (id, transfer_id, product_id, sku, name, batch_lot, unit, qty, received_qty, damage_qty, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    (input.lines || []).forEach((l, idx) => {
      const qty = Math.max(0, Number(l.qty) || 0);
      if (!(qty > 0)) return;
      const recQty = nextStatus === 'completed' ? (l.receivedQty != null ? Math.max(0, Number(l.receivedQty) || 0) : qty) : null;
      const dmgQty = Math.max(0, Number(l.damageQty) || 0);
      insLine.run(
        newId(), id, l.productId || null, l.sku || '', l.name || l.sku || 'Item',
        String(l.batchLot || '').trim(), String(l.unit || '').trim(),
        qty, recQty, dmgQty, String(l.notes || '').trim(), idx,
      );
      if (l.productId && (nextStatus === 'in_transit' || nextStatus === 'completed')) {
        const balFrom = upsertWarehouseQty(db, { companyId: existing.companyId, branchId: input.fromBranchId, productId: l.productId, batchLot: l.batchLot, delta: -qty });
        recordMovement(db, { companyId: existing.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: input.fromBranchId, movementType: 'transfer_out', qtyDelta: -qty, balanceAfter: balFrom, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: existing.transferNumber, notes: input.notes });
      }
      if (l.productId && nextStatus === 'completed' && recQty > 0) {
        const balTo = upsertWarehouseQty(db, { companyId: existing.companyId, branchId: input.toBranchId, productId: l.productId, batchLot: l.batchLot, delta: recQty });
        recordMovement(db, { companyId: existing.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: input.toBranchId, movementType: 'transfer_in', qtyDelta: recQty, balanceAfter: balTo, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: existing.transferNumber, notes: input.notes });
      }
    });
  });
  tx();
  return getTransfer(id);
}

function transitionTransfer(id, action, payload = {}) {
  const db = getDb();
  ensureTransferColumns(db);
  const t = getTransfer(id);
  if (!t) throw new Error('Stock transfer not found');
  const now = Date.now();

  const tx = db.transaction(() => {
    if (action === 'dispatch') {
      if (t.status !== 'draft') throw new Error('Only draft transfers can be dispatched');
      db.prepare(`
        UPDATE stock_transfers
           SET status = 'in_transit',
               driver_name = COALESCE(NULLIF(?, ''), driver_name),
               vehicle_plate = COALESCE(NULLIF(?, ''), vehicle_plate),
               inspector_name = COALESCE(NULLIF(?, ''), inspector_name),
               dispatched_at = ?, updated_at = ?, updated_by_user_id = ?
         WHERE id = ?
      `).run(
        String(payload.driverName || '').trim(),
        String(payload.vehiclePlate || '').trim(),
        String(payload.inspectorName || '').trim(),
        now, now, getCallerUserId(), id,
      );
      for (const l of t.lines) {
        if (!l.productId || !(l.qty > 0)) continue;
        const balFrom = upsertWarehouseQty(db, { companyId: t.companyId, branchId: t.fromBranchId, productId: l.productId, batchLot: l.batchLot, delta: -l.qty });
        recordMovement(db, { companyId: t.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: t.fromBranchId, movementType: 'transfer_out', qtyDelta: -l.qty, balanceAfter: balFrom, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: t.transferNumber, notes: t.notes });
      }
    } else if (action === 'receive') {
      if (t.status !== 'draft' && t.status !== 'in_transit') throw new Error('Transfer is already completed or cancelled');
      const overrides = new Map((payload.lines || []).map((x) => [x.id, x]));
      db.prepare(`
        UPDATE stock_transfers
           SET status = 'completed',
               receiver_name = COALESCE(NULLIF(?, ''), receiver_name),
               dispatched_at = COALESCE(dispatched_at, ?),
               received_at = ?, updated_at = ?, updated_by_user_id = ?
         WHERE id = ?
      `).run(String(payload.receiverName || '').trim(), now, now, now, getCallerUserId(), id);

      const updLine = db.prepare('UPDATE stock_transfer_lines SET received_qty = ?, damage_qty = ? WHERE id = ?');
      for (const l of t.lines) {
        const ov = overrides.get(l.id);
        const recQty = ov && ov.receivedQty != null ? Math.max(0, Number(ov.receivedQty) || 0) : l.qty;
        const dmgQty = ov && ov.damageQty != null ? Math.max(0, Number(ov.damageQty) || 0) : (l.damageQty || 0);
        updLine.run(recQty, dmgQty, l.id);
        if (!l.productId) continue;
        if (t.status === 'draft' && l.qty > 0) {
          const balFrom = upsertWarehouseQty(db, { companyId: t.companyId, branchId: t.fromBranchId, productId: l.productId, batchLot: l.batchLot, delta: -l.qty });
          recordMovement(db, { companyId: t.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: t.fromBranchId, movementType: 'transfer_out', qtyDelta: -l.qty, balanceAfter: balFrom, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: t.transferNumber, notes: t.notes });
        }
        if (recQty > 0) {
          const balTo = upsertWarehouseQty(db, { companyId: t.companyId, branchId: t.toBranchId, productId: l.productId, batchLot: l.batchLot, delta: recQty });
          recordMovement(db, { companyId: t.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: t.toBranchId, movementType: 'transfer_in', qtyDelta: recQty, balanceAfter: balTo, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: t.transferNumber, notes: t.notes });
        }
      }
    } else if (action === 'cancel') {
      if (t.status === 'completed') throw new Error('Completed transfers cannot be cancelled');
      if (t.status === 'cancelled') return;
      db.prepare('UPDATE stock_transfers SET status = ?, updated_at = ?, updated_by_user_id = ? WHERE id = ?')
        .run('cancelled', now, getCallerUserId(), id);
      if (t.status === 'in_transit') {
        for (const l of t.lines) {
          if (!l.productId || !(l.qty > 0)) continue;
          const balFrom = upsertWarehouseQty(db, { companyId: t.companyId, branchId: t.fromBranchId, productId: l.productId, batchLot: l.batchLot, delta: l.qty });
          recordMovement(db, { companyId: t.companyId, productId: l.productId, sku: l.sku, productName: l.name, branchId: t.fromBranchId, movementType: 'transfer_in', qtyDelta: l.qty, balanceAfter: balFrom, batchLot: l.batchLot, refType: 'transfer', refId: id, refNumber: t.transferNumber, notes: `Cancelled ${t.transferNumber}` });
        }
      }
    } else {
      throw new Error(`Unknown transfer action: ${action}`);
    }
  });
  tx();
  return getTransfer(id);
}

function deleteTransfer(id) {
  const db = getDb();
  const t = getTransfer(id);
  if (!t) return { ok: false };
  if (t.status !== 'draft' && t.status !== 'cancelled') {
    throw new Error('Only draft or cancelled transfers can be deleted');
  }
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM stock_transfer_lines WHERE transfer_id = ?').run(id);
    db.prepare('DELETE FROM stock_transfers WHERE id = ?').run(id);
  });
  tx();
  return { ok: true };
}

let adjustmentSchemaChecked = false;
function ensureAdjustmentColumns(db) {
  if (adjustmentSchemaChecked) return;
  try {
    const aCols = new Set(db.prepare('PRAGMA table_info(stock_adjustments)').all().map((c) => c.name));
    const addA = [
      ['adjustment_type', "TEXT DEFAULT 'set'"],
      ['status', "TEXT DEFAULT 'approved'"],
      ['adjustment_date', 'TEXT'],
      ['requested_by', 'TEXT'],
      ['approver_name', 'TEXT'],
      ['approved_by_user_id', 'TEXT'],
      ['approved_at', 'INTEGER'],
      ['rejected_at', 'INTEGER'],
      ['rejection_reason', 'TEXT'],
      ['updated_at', 'INTEGER'],
    ];
    for (const [col, type] of addA) {
      if (!aCols.has(col)) db.prepare(`ALTER TABLE stock_adjustments ADD COLUMN ${col} ${type}`).run();
    }
    const lCols = new Set(db.prepare('PRAGMA table_info(stock_adjustment_lines)').all().map((c) => c.name));
    const addL = [
      ['unit', 'TEXT'],
      ['system_qty', 'REAL'],
      ['input_qty', 'REAL'],
      ['new_qty', 'REAL'],
      ['notes', 'TEXT'],
    ];
    for (const [col, type] of addL) {
      if (!lCols.has(col)) db.prepare(`ALTER TABLE stock_adjustment_lines ADD COLUMN ${col} ${type}`).run();
    }
    adjustmentSchemaChecked = true;
  } catch (_) { /* ignore */ }
}

function mapAdjustmentRow(a) {
  return {
    id: a.id,
    companyId: a.company_id,
    adjustmentNumber: a.adjustment_number,
    branchId: a.branch_id || null,
    adjustmentType: a.adjustment_type || 'set',
    status: a.status || 'approved',
    adjustmentDate: a.adjustment_date || new Date(a.created_at || Date.now()).toISOString().slice(0, 10),
    reason: a.reason || 'Cycle count',
    requestedBy: a.requested_by || '',
    approverName: a.approver_name || '',
    approvedByUserId: a.approved_by_user_id || null,
    approvedAt: a.approved_at || null,
    rejectedAt: a.rejected_at || null,
    rejectionReason: a.rejection_reason || '',
    notes: a.notes || '',
    lineCount: Number(a.line_count || 0),
    netDelta: Number(a.net_delta || 0),
    createdAt: a.created_at,
    updatedAt: a.updated_at || a.created_at,
  };
}

function listAdjustments(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  ensureAdjustmentColumns(db);
  const where = ['a.company_id = ?'];
  const params = [companyId];
  if (opts.status && opts.status !== 'all') {
    where.push("COALESCE(a.status, 'approved') = ?");
    params.push(opts.status);
  }
  if (opts.adjustmentType && opts.adjustmentType !== 'all') {
    where.push("COALESCE(a.adjustment_type, 'set') = ?");
    params.push(opts.adjustmentType);
  }
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim().toLowerCase()}%`;
    where.push(`(LOWER(a.adjustment_number) LIKE ? OR LOWER(COALESCE(a.reason, '')) LIKE ? OR LOWER(COALESCE(a.requested_by, '')) LIKE ? OR LOWER(COALESCE(a.approver_name, '')) LIKE ? OR LOWER(COALESCE(a.notes, '')) LIKE ?)`);
    params.push(q, q, q, q, q);
  }
  return db.prepare(`
    SELECT a.*,
           (SELECT COUNT(*) FROM stock_adjustment_lines l WHERE l.adjustment_id = a.id) AS line_count,
           (SELECT COALESCE(SUM(qty_delta), 0) FROM stock_adjustment_lines l WHERE l.adjustment_id = a.id) AS net_delta
      FROM stock_adjustments a
     WHERE ${where.join(' AND ')}
     ORDER BY a.created_at DESC
     LIMIT 300
  `).all(...params).map(mapAdjustmentRow);
}

function getAdjustment(id) {
  if (!id) return null;
  const db = getDb();
  ensureAdjustmentColumns(db);
  const row = db.prepare(`
    SELECT a.*,
           (SELECT COUNT(*) FROM stock_adjustment_lines l WHERE l.adjustment_id = a.id) AS line_count,
           (SELECT COALESCE(SUM(qty_delta), 0) FROM stock_adjustment_lines l WHERE l.adjustment_id = a.id) AS net_delta
      FROM stock_adjustments a
     WHERE a.id = ?
  `).get(id);
  if (!row) return null;
  const lines = db.prepare(`
    SELECT * FROM stock_adjustment_lines WHERE adjustment_id = ? ORDER BY sort_order ASC, id ASC
  `).all(id).map((l) => ({
    id: l.id,
    productId: l.product_id || null,
    sku: l.sku || '',
    name: l.name || '',
    batchLot: l.batch_lot || '',
    unit: l.unit || '',
    systemQty: l.system_qty != null ? Number(l.system_qty) : null,
    inputQty: l.input_qty != null ? Number(l.input_qty) : null,
    qtyDelta: Number(l.qty_delta || 0),
    newQty: l.new_qty != null ? Number(l.new_qty) : null,
    notes: l.notes || '',
  }));
  return { ...mapAdjustmentRow(row), lines };
}

function computeAdjustmentLine(db, adjType, l) {
  let systemQty = l.systemQty != null ? Number(l.systemQty) : null;
  if (systemQty == null && l.productId) {
    const p = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(l.productId);
    systemQty = Number(p?.stock_qty ?? 0);
  }
  const sys = Number.isFinite(systemQty) ? systemQty : 0;
  let delta = Number(l.qtyDelta);
  let inputQty = l.inputQty != null ? Number(l.inputQty) : null;
  if (adjType === 'set') {
    const target = Math.max(0, Number(inputQty != null ? inputQty : (sys + (Number(l.qtyDelta) || 0))));
    inputQty = target;
    delta = target - sys;
  } else if (adjType === 'reduce') {
    const amt = Math.abs(Number(inputQty != null ? inputQty : (Number(l.qtyDelta) || 0)));
    inputQty = amt;
    delta = -amt;
  } else if (adjType === 'add') {
    const amt = Math.abs(Number(inputQty != null ? inputQty : (Number(l.qtyDelta) || 0)));
    inputQty = amt;
    delta = amt;
  } else {
    delta = Number.isFinite(delta) ? delta : 0;
    inputQty = inputQty != null ? inputQty : delta;
  }
  const newQty = Math.max(0, sys + delta);
  return { systemQty: sys, inputQty, delta, newQty };
}

function postAdjustmentStock(db, adj, lines, now) {
  const updProd = db.prepare(`
    UPDATE products
       SET stock_qty = CASE WHEN stock_qty IS NULL THEN MAX(0, ?) ELSE MAX(0, stock_qty + ?) END,
           updated_at = ?
     WHERE id = ?
  `);
  for (const l of lines) {
    const delta = Number(l.qtyDelta) || 0;
    if (!l.productId || delta === 0) continue;
    updProd.run(delta, delta, now, l.productId);
    let balanceAfter = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(l.productId)?.stock_qty ?? null;
    if (adj.branchId) {
      balanceAfter = upsertWarehouseQty(db, {
        companyId: adj.companyId,
        branchId: adj.branchId,
        productId: l.productId,
        batchLot: l.batchLot,
        delta,
      });
    }
    recordMovement(db, {
      companyId: adj.companyId,
      productId: l.productId,
      sku: l.sku,
      productName: l.name,
      branchId: adj.branchId || null,
      movementType: 'adjustment',
      qtyDelta: delta,
      balanceAfter,
      batchLot: l.batchLot,
      refType: 'adjustment',
      refId: adj.id,
      refNumber: adj.adjustmentNumber,
      notes: `${adj.reason}${adj.approverName ? ` (Approved: ${adj.approverName})` : ''}`,
    });
  }
}

function createAdjustment(input) {
  if (!input?.companyId) throw new Error('companyId is required');
  const db = getDb();
  ensureAdjustmentColumns(db);
  const id = newId();
  const now = Date.now();
  const adjustmentNumber = nextNumber(db, 'stock_adjustments', 'adjustment_number', input.companyId, 'ADJ');
  const adjType = ['add', 'reduce', 'set'].includes(input.adjustmentType) ? input.adjustmentType : 'set';
  const status = ['draft', 'pending_approval', 'approved'].includes(input.status) ? input.status : 'approved';
  const adjustmentDate = String(input.adjustmentDate || new Date(now).toISOString().slice(0, 10)).slice(0, 10);
  const caller = getCallerUserId();
  const approvedAt = status === 'approved' ? now : null;
  const approvedByUserId = status === 'approved' ? caller : null;

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO stock_adjustments (
        id, company_id, adjustment_number, branch_id, adjustment_type, status, adjustment_date,
        reason, requested_by, approver_name, approved_by_user_id, approved_at, notes,
        created_at, updated_at, updated_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.companyId, adjustmentNumber, input.branchId || null, adjType, status, adjustmentDate,
      String(input.reason || 'Cycle count').trim(),
      String(input.requestedBy || '').trim(),
      String(input.approverName || '').trim(),
      approvedByUserId, approvedAt,
      String(input.notes || '').trim(),
      now, now, caller,
    );

    const insLine = db.prepare(`
      INSERT INTO stock_adjustment_lines (
        id, adjustment_id, product_id, sku, name, batch_lot, unit,
        system_qty, input_qty, qty_delta, new_qty, notes, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const computedLines = [];
    (input.lines || []).forEach((l, idx) => {
      const calc = computeAdjustmentLine(db, adjType, l);
      if (adjType !== 'set' && calc.delta === 0) return;
      insLine.run(
        newId(), id, l.productId || null, l.sku || '', l.name || l.sku || 'Item',
        String(l.batchLot || '').trim(), String(l.unit || '').trim(),
        calc.systemQty, calc.inputQty, calc.delta, calc.newQty,
        String(l.notes || '').trim(), idx,
      );
      computedLines.push({
        productId: l.productId || null,
        sku: l.sku || '',
        name: l.name || l.sku || 'Item',
        batchLot: String(l.batchLot || '').trim(),
        qtyDelta: calc.delta,
      });
    });

    if (status === 'approved') {
      postAdjustmentStock(db, {
        id, companyId: input.companyId, adjustmentNumber,
        branchId: input.branchId || null,
        reason: String(input.reason || 'Cycle count').trim(),
        approverName: String(input.approverName || '').trim(),
      }, computedLines, now);
    }
  });
  tx();

  try {
    getAudit().log({
      entityType: 'stock_adjustment',
      entityId: id,
      action: status === 'approved' ? 'approve' : 'create',
      after: { adjustmentNumber, adjustmentType: adjType, status, reason: input.reason, requestedBy: input.requestedBy, approverName: input.approverName },
    });
  } catch (_) { /* ignore */ }
  return { id, adjustmentNumber, status };
}

function updateAdjustment(id, input) {
  const db = getDb();
  ensureAdjustmentColumns(db);
  const existing = getAdjustment(id);
  if (!existing) throw new Error('Stock adjustment not found');
  if (existing.status !== 'draft' && existing.status !== 'rejected') {
    throw new Error('Only draft or rejected adjustments can be edited');
  }
  const now = Date.now();
  const adjType = ['add', 'reduce', 'set'].includes(input.adjustmentType) ? input.adjustmentType : existing.adjustmentType;
  const status = ['draft', 'pending_approval', 'approved'].includes(input.status) ? input.status : 'draft';
  const caller = getCallerUserId();
  const approvedAt = status === 'approved' ? now : null;
  const approvedByUserId = status === 'approved' ? caller : null;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE stock_adjustments
         SET branch_id = ?, adjustment_type = ?, status = ?, adjustment_date = ?,
             reason = ?, requested_by = ?, approver_name = ?,
             approved_by_user_id = ?, approved_at = ?, rejection_reason = '',
             notes = ?, updated_at = ?, updated_by_user_id = ?
       WHERE id = ?
    `).run(
      input.branchId || null, adjType, status,
      String(input.adjustmentDate || existing.adjustmentDate).slice(0, 10),
      String(input.reason ?? existing.reason ?? 'Cycle count').trim(),
      String(input.requestedBy ?? existing.requestedBy ?? '').trim(),
      String(input.approverName ?? existing.approverName ?? '').trim(),
      approvedByUserId, approvedAt,
      String(input.notes ?? existing.notes ?? '').trim(),
      now, caller, id,
    );

    db.prepare('DELETE FROM stock_adjustment_lines WHERE adjustment_id = ?').run(id);
    const insLine = db.prepare(`
      INSERT INTO stock_adjustment_lines (
        id, adjustment_id, product_id, sku, name, batch_lot, unit,
        system_qty, input_qty, qty_delta, new_qty, notes, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const computedLines = [];
    (input.lines || []).forEach((l, idx) => {
      const calc = computeAdjustmentLine(db, adjType, l);
      if (adjType !== 'set' && calc.delta === 0) return;
      insLine.run(
        newId(), id, l.productId || null, l.sku || '', l.name || l.sku || 'Item',
        String(l.batchLot || '').trim(), String(l.unit || '').trim(),
        calc.systemQty, calc.inputQty, calc.delta, calc.newQty,
        String(l.notes || '').trim(), idx,
      );
      computedLines.push({
        productId: l.productId || null,
        sku: l.sku || '',
        name: l.name || l.sku || 'Item',
        batchLot: String(l.batchLot || '').trim(),
        qtyDelta: calc.delta,
      });
    });

    if (status === 'approved') {
      postAdjustmentStock(db, {
        id, companyId: existing.companyId, adjustmentNumber: existing.adjustmentNumber,
        branchId: input.branchId || null,
        reason: String(input.reason ?? existing.reason ?? 'Cycle count').trim(),
        approverName: String(input.approverName ?? existing.approverName ?? '').trim(),
      }, computedLines, now);
    }
  });
  tx();

  try {
    getAudit().log({ entityType: 'stock_adjustment', entityId: id, action: status === 'approved' ? 'approve' : 'update', after: { adjustmentNumber: existing.adjustmentNumber, status } });
  } catch (_) { /* ignore */ }
  return getAdjustment(id);
}

function transitionAdjustment(id, action, payload = {}) {
  const db = getDb();
  ensureAdjustmentColumns(db);
  const adj = getAdjustment(id);
  if (!adj) throw new Error('Stock adjustment not found');
  const now = Date.now();
  const caller = getCallerUserId();

  const tx = db.transaction(() => {
    if (action === 'submit') {
      if (adj.status !== 'draft' && adj.status !== 'rejected') throw new Error('Only draft or rejected adjustments can be submitted for approval');
      db.prepare(`
        UPDATE stock_adjustments
           SET status = 'pending_approval',
               approver_name = COALESCE(NULLIF(?, ''), approver_name),
               rejection_reason = '', updated_at = ?, updated_by_user_id = ?
         WHERE id = ?
      `).run(String(payload.approverName || '').trim(), now, caller, id);
    } else if (action === 'approve') {
      if (adj.status === 'approved') throw new Error('Adjustment is already approved');
      const approverName = String(payload.approverName || adj.approverName || '').trim();
      db.prepare(`
        UPDATE stock_adjustments
           SET status = 'approved',
               approver_name = ?,
               approved_by_user_id = ?,
               approved_at = ?,
               rejection_reason = '',
               updated_at = ?, updated_by_user_id = ?
         WHERE id = ?
      `).run(approverName, caller, now, now, caller, id);
      postAdjustmentStock(db, { ...adj, approverName }, adj.lines, now);
    } else if (action === 'reject') {
      if (adj.status === 'approved') throw new Error('Approved adjustments cannot be rejected');
      db.prepare(`
        UPDATE stock_adjustments
           SET status = 'rejected',
               rejected_at = ?,
               rejection_reason = ?,
               updated_at = ?, updated_by_user_id = ?
         WHERE id = ?
      `).run(now, String(payload.rejectionReason || 'Rejected by approver').trim(), now, caller, id);
    } else if (action === 'reopen') {
      if (adj.status !== 'rejected' && adj.status !== 'pending_approval') throw new Error('Cannot reopen this adjustment');
      db.prepare("UPDATE stock_adjustments SET status = 'draft', updated_at = ?, updated_by_user_id = ? WHERE id = ?")
        .run(now, caller, id);
    } else {
      throw new Error(`Unknown adjustment action: ${action}`);
    }
  });
  tx();

  try {
    getAudit().log({
      entityType: 'stock_adjustment',
      entityId: id,
      action,
      after: { adjustmentNumber: adj.adjustmentNumber, approverName: payload.approverName || adj.approverName, rejectionReason: payload.rejectionReason || '' },
    });
  } catch (_) { /* ignore */ }
  return getAdjustment(id);
}

function deleteAdjustment(id) {
  const db = getDb();
  const adj = getAdjustment(id);
  if (!adj) return { ok: false };
  if (adj.status === 'approved') throw new Error('Approved adjustments cannot be deleted for audit integrity');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM stock_adjustment_lines WHERE adjustment_id = ?').run(id);
    db.prepare('DELETE FROM stock_adjustments WHERE id = ?').run(id);
  });
  tx();
  try {
    getAudit().log({ entityType: 'stock_adjustment', entityId: id, action: 'delete', after: { adjustmentNumber: adj.adjustmentNumber } });
  } catch (_) { /* ignore */ }
  return { ok: true };
}

function listMovements(companyId, opts = {}) {
  if (!companyId) return [];
  const where = ['company_id = ?'];
  const params = [companyId];
  if (opts.movementType) { where.push('movement_type = ?'); params.push(opts.movementType); }
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim()}%`;
    where.push('(sku LIKE ? OR product_name LIKE ? OR ref_number LIKE ? OR batch_lot LIKE ?)');
    params.push(q, q, q, q);
  }
  return getDb().prepare(`
    SELECT * FROM stock_movements
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT 300
  `).all(...params).map((m) => ({
    id: m.id,
    productId: m.product_id,
    sku: m.sku || '',
    productName: m.product_name || '',
    branchId: m.branch_id || null,
    movementType: m.movement_type,
    qtyDelta: Number(m.qty_delta || 0),
    balanceAfter: m.balance_after != null ? Number(m.balance_after) : null,
    batchLot: m.batch_lot || '',
    refNumber: m.ref_number || '',
    notes: m.notes || '',
    createdAt: m.created_at,
  }));
}

function listExpiringProducts(companyId) {
  if (!companyId) return [];
  return getDb().prepare(`
    SELECT id, sku, name, stock_qty, expiry_date
      FROM products
     WHERE company_id = ? AND expiry_date IS NOT NULL AND TRIM(expiry_date) != ''
     ORDER BY expiry_date ASC
  `).all(companyId).map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name || p.sku,
    stockQty: Number(p.stock_qty || 0),
    expiryDate: p.expiry_date,
  }));
}

module.exports = {
  getInventoryOverview,
  getProductOverview,
  getSalesOverview,
  listStock,
  listTransfers,
  getTransfer,
  createTransfer,
  updateTransfer,
  transitionTransfer,
  deleteTransfer,
  listAdjustments,
  getAdjustment,
  createAdjustment,
  updateAdjustment,
  transitionAdjustment,
  deleteAdjustment,
  listMovements,
  listExpiringProducts,
};
