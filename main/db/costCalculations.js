/**
 * Multi-Industry Cost Calculator database layer.
 *
 * Persists saved cost calculations across business modes:
 *   trading | manufacturing | agriculture | hospitality | rental
 *
 * Table `cost_calculations` is created lazily on first call.
 */
const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId, parseJson } = require('./_util');

let _audit = null;
function getAudit() {
  if (!_audit) _audit = require('./auditLog');
  return _audit;
}

function newId() { return crypto.randomUUID(); }

const VALID_BUSINESS_MODES = new Set([
  'trading',
  'manufacturing',
  'agriculture',
  'hospitality',
  'rental',
]);

const VALID_STATUSES = new Set(['draft', 'applied', 'archived']);

function ensureTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cost_calculations (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      calc_number TEXT NOT NULL,
      name TEXT NOT NULL,
      business_mode TEXT NOT NULL DEFAULT 'trading',
      product_id TEXT,
      product_sku TEXT,
      product_name TEXT,
      supplier_id TEXT,
      supplier_name TEXT,
      batch_qty REAL DEFAULT 1,
      unit TEXT DEFAULT 'pcs',
      inputs_json TEXT NOT NULL,
      unit_cost_usd REAL DEFAULT 0,
      total_batch_cost_usd REAL DEFAULT 0,
      retail_margin_pct REAL DEFAULT 0,
      retail_price_usd REAL DEFAULT 0,
      wholesale_margin_pct REAL DEFAULT 0,
      wholesale_price_usd REAL DEFAULT 0,
      include_vat INTEGER DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_cost_calculations_company
      ON cost_calculations (company_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cost_calculations_mode
      ON cost_calculations (company_id, business_mode, status);
  `);
}

function nextCalcNumber(db, companyId) {
  const rows = db
    .prepare("SELECT calc_number FROM cost_calculations WHERE company_id = ? AND calc_number LIKE 'CC-%'")
    .all(companyId);
  let max = 0;
  for (const r of rows) {
    const n = Number.parseInt(String(r.calc_number || '').slice(3), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `CC-${String(max + 1).padStart(4, '0')}`;
}

function normalizeBusinessMode(mode, fallback = 'trading') {
  if (mode === undefined || mode === null || mode === '') return fallback;
  const val = String(mode).trim().toLowerCase();
  if (!VALID_BUSINESS_MODES.has(val)) {
    throw new Error(`Invalid businessMode: ${mode}`);
  }
  return val;
}

function normalizeStatus(status, fallback = 'draft') {
  if (status === undefined || status === null || status === '') return fallback;
  const val = String(status).trim().toLowerCase();
  if (!VALID_STATUSES.has(val)) {
    throw new Error(`Invalid status: ${status}`);
  }
  return val;
}

function serializeInputs(inputs, fallbackJson = '{}') {
  if (inputs === undefined) return fallbackJson;
  if (typeof inputs === 'string') {
    const parsed = parseJson(inputs, null);
    if (parsed && typeof parsed === 'object') return JSON.stringify(parsed);
    return '{}';
  }
  if (inputs && typeof inputs === 'object') {
    return JSON.stringify(inputs);
  }
  return '{}';
}

function toNumber(v, fallback = 0) {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function mapRow(r) {
  if (!r) return null;
  const inputs = parseJson(r.inputs_json, {});
  return {
    id: r.id,
    companyId: r.company_id,
    calcNumber: r.calc_number,
    name: r.name,
    businessMode: r.business_mode || 'trading',
    productId: r.product_id || null,
    productSku: r.product_sku || '',
    productName: r.product_name || '',
    supplierId: r.supplier_id || null,
    supplierName: r.supplier_name || '',
    batchQty: Number.isFinite(Number(r.batch_qty)) ? Number(r.batch_qty) : 1,
    unit: r.unit || 'pcs',
    inputs: inputs && typeof inputs === 'object' ? inputs : {},
    unitCostUsd: Number(r.unit_cost_usd) || 0,
    totalBatchCostUsd: Number(r.total_batch_cost_usd) || 0,
    retailMarginPct: Number(r.retail_margin_pct) || 0,
    retailPriceUsd: Number(r.retail_price_usd) || 0,
    wholesaleMarginPct: Number(r.wholesale_margin_pct) || 0,
    wholesalePriceUsd: Number(r.wholesale_price_usd) || 0,
    includeVat: Boolean(r.include_vat),
    status: r.status || 'draft',
    notes: r.notes || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    updatedByUserId: r.updated_by_user_id || null,
  };
}

function list(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  ensureTable(db);

  const where = ['company_id = ?'];
  const params = [companyId];

  if (opts && opts.businessMode && opts.businessMode !== 'all') {
    where.push('business_mode = ?');
    params.push(String(opts.businessMode).trim().toLowerCase());
  }
  if (opts && opts.status && opts.status !== 'all') {
    where.push('status = ?');
    params.push(String(opts.status).trim().toLowerCase());
  }
  if (opts && opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim().toLowerCase()}%`;
    where.push(`(
      LOWER(name) LIKE ?
      OR LOWER(calc_number) LIKE ?
      OR LOWER(COALESCE(product_sku, '')) LIKE ?
      OR LOWER(COALESCE(product_name, '')) LIKE ?
      OR LOWER(COALESCE(supplier_name, '')) LIKE ?
      OR LOWER(COALESCE(notes, '')) LIKE ?
    )`);
    params.push(q, q, q, q, q, q);
  }

  const rows = db.prepare(`
    SELECT *
      FROM cost_calculations
     WHERE ${where.join(' AND ')}
     ORDER BY updated_at DESC, created_at DESC
  `).all(...params);

  return rows.map(mapRow);
}

function get(id) {
  if (!id) return null;
  const db = getDb();
  ensureTable(db);
  const row = db.prepare('SELECT * FROM cost_calculations WHERE id = ?').get(id);
  return mapRow(row);
}

function save(input = {}) {
  if (!input || typeof input !== 'object') {
    throw new Error('Calculation input is required');
  }
  const db = getDb();
  ensureTable(db);

  const now = Date.now();
  const userId = getCallerUserId();

  if (input.id) {
    const existingRow = db.prepare('SELECT * FROM cost_calculations WHERE id = ?').get(input.id);
    if (!existingRow) {
      throw new Error('Cost calculation not found');
    }
    const before = mapRow(existingRow);

    const name = input.name !== undefined ? String(input.name || '').trim() : existingRow.name;
    if (!name) throw new Error('Calculation name is required');

    const businessMode = normalizeBusinessMode(input.businessMode, existingRow.business_mode || 'trading');
    const status = normalizeStatus(input.status, existingRow.status || 'draft');
    const inputsJson = serializeInputs(
      input.inputs !== undefined ? input.inputs : input.inputsJson,
      existingRow.inputs_json,
    );

    db.prepare(`
      UPDATE cost_calculations
         SET name = ?,
             business_mode = ?,
             product_id = ?,
             product_sku = ?,
             product_name = ?,
             supplier_id = ?,
             supplier_name = ?,
             batch_qty = ?,
             unit = ?,
             inputs_json = ?,
             unit_cost_usd = ?,
             total_batch_cost_usd = ?,
             retail_margin_pct = ?,
             retail_price_usd = ?,
             wholesale_margin_pct = ?,
             wholesale_price_usd = ?,
             include_vat = ?,
             status = ?,
             notes = ?,
             updated_at = ?,
             updated_by_user_id = ?
       WHERE id = ?
    `).run(
      name,
      businessMode,
      input.productId !== undefined ? (input.productId || null) : existingRow.product_id,
      input.productSku !== undefined ? String(input.productSku || '').trim() : (existingRow.product_sku || ''),
      input.productName !== undefined ? String(input.productName || '').trim() : (existingRow.product_name || ''),
      input.supplierId !== undefined ? (input.supplierId || null) : existingRow.supplier_id,
      input.supplierName !== undefined ? String(input.supplierName || '').trim() : (existingRow.supplier_name || ''),
      input.batchQty !== undefined ? toNumber(input.batchQty, 1) : existingRow.batch_qty,
      input.unit !== undefined ? (String(input.unit || '').trim() || 'pcs') : (existingRow.unit || 'pcs'),
      inputsJson,
      input.unitCostUsd !== undefined ? toNumber(input.unitCostUsd, 0) : existingRow.unit_cost_usd,
      input.totalBatchCostUsd !== undefined ? toNumber(input.totalBatchCostUsd, 0) : existingRow.total_batch_cost_usd,
      input.retailMarginPct !== undefined ? toNumber(input.retailMarginPct, 0) : existingRow.retail_margin_pct,
      input.retailPriceUsd !== undefined ? toNumber(input.retailPriceUsd, 0) : existingRow.retail_price_usd,
      input.wholesaleMarginPct !== undefined ? toNumber(input.wholesaleMarginPct, 0) : existingRow.wholesale_margin_pct,
      input.wholesalePriceUsd !== undefined ? toNumber(input.wholesalePriceUsd, 0) : existingRow.wholesale_price_usd,
      input.includeVat !== undefined ? (input.includeVat ? 1 : 0) : existingRow.include_vat,
      status,
      input.notes !== undefined ? String(input.notes || '').trim() : (existingRow.notes || ''),
      now,
      userId,
      input.id,
    );

    const after = get(input.id);
    getAudit().log({
      entityType: 'cost_calculation',
      entityId: input.id,
      action: 'update',
      before,
      after,
      userId,
    });
    return after;
  }

  const companyId = input.companyId;
  if (!companyId) throw new Error('Company is required');

  const name = String(input.name || '').trim();
  if (!name) throw new Error('Calculation name is required');

  const id = newId();
  const calcNumber = nextCalcNumber(db, companyId);
  const businessMode = normalizeBusinessMode(input.businessMode, 'trading');
  const status = normalizeStatus(input.status, 'draft');
  const inputsJson = serializeInputs(
    input.inputs !== undefined ? input.inputs : input.inputsJson,
    '{}',
  );

  db.prepare(`
    INSERT INTO cost_calculations (
      id, company_id, calc_number, name, business_mode,
      product_id, product_sku, product_name,
      supplier_id, supplier_name,
      batch_qty, unit, inputs_json,
      unit_cost_usd, total_batch_cost_usd,
      retail_margin_pct, retail_price_usd,
      wholesale_margin_pct, wholesale_price_usd,
      include_vat, status, notes,
      created_at, updated_at, updated_by_user_id
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?,
      ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?
    )
  `).run(
    id,
    companyId,
    calcNumber,
    name,
    businessMode,
    input.productId || null,
    String(input.productSku || '').trim(),
    String(input.productName || '').trim(),
    input.supplierId || null,
    String(input.supplierName || '').trim(),
    toNumber(input.batchQty, 1),
    String(input.unit || '').trim() || 'pcs',
    inputsJson,
    toNumber(input.unitCostUsd, 0),
    toNumber(input.totalBatchCostUsd, 0),
    toNumber(input.retailMarginPct, 0),
    toNumber(input.retailPriceUsd, 0),
    toNumber(input.wholesaleMarginPct, 0),
    toNumber(input.wholesalePriceUsd, 0),
    input.includeVat ? 1 : 0,
    status,
    String(input.notes || '').trim(),
    now,
    now,
    userId,
  );

  const created = get(id);
  getAudit().log({
    entityType: 'cost_calculation',
    entityId: id,
    action: 'create',
    after: created,
    userId,
  });
  return created;
}

function duplicate(id) {
  if (!id) throw new Error('Calculation id is required');
  const db = getDb();
  ensureTable(db);

  const existingRow = db.prepare('SELECT * FROM cost_calculations WHERE id = ?').get(id);
  if (!existingRow) {
    throw new Error('Cost calculation not found');
  }

  const now = Date.now();
  const userId = getCallerUserId();
  const copyId = newId();
  const calcNumber = nextCalcNumber(db, existingRow.company_id);
  const copyName = `${existingRow.name} (Copy)`;

  db.prepare(`
    INSERT INTO cost_calculations (
      id, company_id, calc_number, name, business_mode,
      product_id, product_sku, product_name,
      supplier_id, supplier_name,
      batch_qty, unit, inputs_json,
      unit_cost_usd, total_batch_cost_usd,
      retail_margin_pct, retail_price_usd,
      wholesale_margin_pct, wholesale_price_usd,
      include_vat, status, notes,
      created_at, updated_at, updated_by_user_id
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?,
      ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?
    )
  `).run(
    copyId,
    existingRow.company_id,
    calcNumber,
    copyName,
    existingRow.business_mode,
    existingRow.product_id,
    existingRow.product_sku,
    existingRow.product_name,
    existingRow.supplier_id,
    existingRow.supplier_name,
    existingRow.batch_qty,
    existingRow.unit,
    existingRow.inputs_json,
    existingRow.unit_cost_usd,
    existingRow.total_batch_cost_usd,
    existingRow.retail_margin_pct,
    existingRow.retail_price_usd,
    existingRow.wholesale_margin_pct,
    existingRow.wholesale_price_usd,
    existingRow.include_vat,
    'draft',
    existingRow.notes,
    now,
    now,
    userId,
  );

  const created = get(copyId);
  getAudit().log({
    entityType: 'cost_calculation',
    entityId: copyId,
    action: 'duplicate',
    before: { sourceId: id, sourceCalcNumber: existingRow.calc_number },
    after: created,
    userId,
  });
  return created;
}

function markApplied(id) {
  if (!id) throw new Error('Calculation id is required');
  const db = getDb();
  ensureTable(db);

  const existingRow = db.prepare('SELECT * FROM cost_calculations WHERE id = ?').get(id);
  if (!existingRow) {
    throw new Error('Cost calculation not found');
  }

  const now = Date.now();
  const userId = getCallerUserId();

  db.prepare(`
    UPDATE cost_calculations
       SET status = 'applied',
           updated_at = ?,
           updated_by_user_id = ?
     WHERE id = ?
  `).run(now, userId, id);

  const updated = get(id);
  getAudit().log({
    entityType: 'cost_calculation',
    entityId: id,
    action: 'mark_applied',
    before: { status: existingRow.status },
    after: { status: 'applied' },
    userId,
  });
  return updated;
}

function deleteCalc(id) {
  if (!id) throw new Error('Calculation id is required');
  const db = getDb();
  ensureTable(db);

  const existing = get(id);
  if (!existing) {
    return { ok: true, id, deleted: false };
  }

  db.prepare('DELETE FROM cost_calculations WHERE id = ?').run(id);
  getAudit().log({
    entityType: 'cost_calculation',
    entityId: id,
    action: 'delete',
    before: existing,
    userId: getCallerUserId(),
  });
  return { ok: true, id, deleted: true };
}

module.exports = {
  VALID_BUSINESS_MODES,
  VALID_STATUSES,
  list,
  get,
  save,
  duplicate,
  markApplied,
  delete: deleteCalc,
  remove: deleteCalc,
};
