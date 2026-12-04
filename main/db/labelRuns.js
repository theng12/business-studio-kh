const crypto = require('node:crypto');
const { getDb } = require('./index');
const { parseJson } = require('./_util');

function rowToRun(row) {
  if (!row) return null;
  return {
    id: row.id, companyId: row.company_id, templateId: row.template_id,
    templateName: row.template_name, format: row.format, layoutMode: row.layout_mode,
    productCount: row.product_count, outputPath: row.output_path,
    settings: parseJson(row.settings, {}), status: row.status,
    errorMessage: row.error_message, createdAt: row.created_at,
  };
}

function list(companyId, limit = 100) {
  return getDb().prepare(
    'SELECT * FROM label_runs WHERE company_id = ? ORDER BY created_at DESC LIMIT ?',
  ).all(companyId, Math.max(1, Math.min(500, Number(limit) || 100))).map(rowToRun);
}

function create(input) {
  const id = crypto.randomUUID();
  getDb().prepare(`INSERT INTO label_runs
    (id, company_id, template_id, template_name, format, layout_mode, product_count,
     output_path, settings, status, error_message, created_at)
    VALUES (@id,@companyId,@templateId,@templateName,@format,@layoutMode,@productCount,
     @outputPath,@settings,@status,@errorMessage,@createdAt)`
  ).run({ id, companyId: input.companyId, templateId: input.templateId ?? null,
    templateName: input.templateName ?? null, format: input.format || 'pdf',
    layoutMode: input.layoutMode || 'single', productCount: input.productCount || 0,
    outputPath: input.outputPath ?? null, settings: JSON.stringify(input.settings || {}),
    status: input.status || 'completed', errorMessage: input.errorMessage ?? null,
    createdAt: Date.now() });
  return rowToRun(getDb().prepare('SELECT * FROM label_runs WHERE id = ?').get(id));
}

const ADD_ITEM_SQL = `INSERT INTO label_generation_items
    (id, run_id, product_id, sku, file_path, product_snapshot, template_snapshot, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

function insertItem(stmt, runId, input) {
  const id = crypto.randomUUID();
  stmt.run(id, runId, input.productId ?? null, input.sku ?? null, input.filePath ?? null,
    JSON.stringify(input.productSnapshot || {}), JSON.stringify(input.templateSnapshot || {}), Date.now());
  return id;
}

function addItem(runId, input) {
  return insertItem(getDb().prepare(ADD_ITEM_SQL), runId, input);
}

/** A whole run's items in one transaction: one commit for the batch rather
 *  than one per label, and a run never keeps half its items. */
function addItems(runId, inputs) {
  const db = getDb();
  const stmt = db.prepare(ADD_ITEM_SQL);
  return db.transaction(() => (inputs || []).map((input) => insertItem(stmt, runId, input)))();
}

function listForProduct(productId, limit = 50) {
  if (!productId) return [];
  const rows = getDb().prepare(`
    SELECT i.id, i.run_id, i.product_id, i.sku, i.file_path, i.created_at,
           r.template_id, r.template_name, r.format, r.layout_mode, r.output_path, r.settings
      FROM label_generation_items i
      JOIN label_runs r ON r.id = i.run_id
     WHERE i.product_id = ?
     ORDER BY i.created_at DESC
     LIMIT ?
  `).all(productId, Math.max(1, Math.min(200, Number(limit) || 50)));
  return rows.map((row) => {
    const settings = parseJson(row.settings, {});
    return {
      id: row.id,
      runId: row.run_id,
      productId: row.product_id,
      sku: row.sku,
      filePath: row.file_path ?? null,
      outputPath: row.file_path || row.output_path || null,
      templateId: row.template_id ?? null,
      templateName: row.template_name || 'Label template',
      format: row.format || 'pdf',
      layoutMode: row.layout_mode || 'single',
      copies: Number(settings?.copies ?? settings?.layout?.copies) || 1,
      originHost: settings?.originHost || null,
      createdAt: row.created_at,
    };
  });
}

function countsByProduct(companyId) {
  if (!companyId) return {};
  const rows = getDb().prepare(`
    SELECT i.product_id,
           COUNT(*) AS total_count,
           MAX(i.created_at) AS last_created_at
      FROM label_generation_items i
      JOIN label_runs r ON r.id = i.run_id
     WHERE r.company_id = ? AND i.product_id IS NOT NULL
     GROUP BY i.product_id
  `).all(companyId);
  const out = {};
  for (const row of rows) {
    out[row.product_id] = {
      count: Number(row.total_count ?? 0),
      lastCreatedAt: row.last_created_at ?? null,
    };
  }
  return out;
}

function remove(id) { return getDb().prepare('DELETE FROM label_runs WHERE id = ?').run(id).changes > 0; }

module.exports = { list, create, addItem, addItems, listForProduct, countsByProduct, remove };
