const crypto = require('node:crypto');
const { getDb } = require('./index');
const { parseJson, prepareOptimisticPatch, nextUpdatedAt } = require('./_util');

function rowToTemplate(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    brandId: row.brand_id ?? null,
    name: row.name,
    description: row.description,
    widthMm: row.width_mm,
    heightMm: row.height_mm,
    backgroundColor: row.background_color,
    elements: parseJson(row.elements, []),
    // Designer workspace settings (guides, grid, bleed/safe-area). Null for
    // every template written before they existed — the canvas then uses its
    // own defaults, so an old template opens exactly as it did.
    canvas: parseJson(row.canvas, null),
    isStarter: !!row.is_starter,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function list(companyId) {
  return getDb().prepare(
    'SELECT * FROM label_templates WHERE company_id = ? ORDER BY updated_at DESC',
  ).all(companyId).map(rowToTemplate);
}

function get(id) {
  return rowToTemplate(getDb().prepare('SELECT * FROM label_templates WHERE id = ?').get(id));
}

function create(input) {
  const id = crypto.randomUUID();
  const ts = Date.now();
  getDb().prepare(`
    INSERT INTO label_templates
      (id, company_id, brand_id, name, description, width_mm, height_mm, background_color,
       elements, canvas, is_starter, created_at, updated_at)
    VALUES
      (@id, @companyId, @brandId, @name, @description, @widthMm, @heightMm, @backgroundColor,
       @elements, @canvas, @isStarter, @createdAt, @updatedAt)
  `).run({
    id,
    companyId: input.companyId,
    brandId: input.brandId || null,
    name: String(input.name || 'Untitled label').trim(),
    description: input.description ?? null,
    widthMm: Number(input.widthMm) || 50,
    heightMm: Number(input.heightMm) || 30,
    backgroundColor: input.backgroundColor || '#ffffff',
    elements: JSON.stringify(input.elements || []),
    canvas: input.canvas && typeof input.canvas === 'object' ? JSON.stringify(input.canvas) : null,
    isStarter: input.isStarter ? 1 : 0,
    createdAt: ts,
    updatedAt: ts,
  });
  return get(id);
}

function update(id, patch) {
  const current = get(id);
  if (!current) throw new Error('Label template not found');
  const editable = prepareOptimisticPatch(current, patch, 'labelTemplate');
  const next = { ...current, ...editable };
  getDb().prepare(`
    UPDATE label_templates SET
      brand_id = @brandId, name = @name, description = @description, width_mm = @widthMm,
      height_mm = @heightMm, background_color = @backgroundColor,
      elements = @elements, canvas = @canvas, updated_at = @updatedAt
    WHERE id = @id
  `).run({
    id,
    brandId: next.brandId || null,
    name: String(next.name || 'Untitled label').trim(),
    description: next.description ?? null,
    widthMm: Math.max(5, Number(next.widthMm) || 50),
    heightMm: Math.max(5, Number(next.heightMm) || 30),
    backgroundColor: next.backgroundColor || '#ffffff',
    elements: JSON.stringify(next.elements || []),
    canvas: next.canvas && typeof next.canvas === 'object' ? JSON.stringify(next.canvas) : null,
    updatedAt: nextUpdatedAt(current.updatedAt),
  });
  return get(id);
}

function remove(id) {
  return getDb().prepare('DELETE FROM label_templates WHERE id = ?').run(id).changes > 0;
}

function duplicate(id) {
  const source = get(id);
  if (!source) throw new Error('Label template not found');
  return create({ ...source, name: `${source.name} copy`, isStarter: false });
}

const STARTERS = [
  {
    starterId: 'starter-70x50',
    name: 'Packaging sticker (70×50 mm)',
    description: 'Brand-aware box sticker: logo & tagline, EAN-13 barcode, SKU, color, Khmer/EN name, QR + website, framed description, and distributor footer.',
    widthMm: 70,
    heightMm: 50,
    elements: [
      { id: 'accent-top', type: 'colorbar', brandAccent: true, brandAccentPosition: 'top', fill: '#111827', x: 0, y: 0, width: 70, height: 3.5, zIndex: 1 },
      { id: 'accent-bottom', type: 'colorbar', brandAccent: true, brandAccentPosition: 'bottom', fill: '#111827', x: 0, y: 47, width: 70, height: 3, zIndex: 1 },
      { id: 'logo', type: 'logo', x: 3, y: 4.5, width: 28, height: 9.5, fit: 'contain', zIndex: 2 },
      { id: 'tagline', type: 'text', field: 'brand.tagline', hideWhenEmpty: true, x: 3, y: 14, width: 28, height: 3.2, fontSize: 6.5, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'barcode', type: 'barcode', field: 'barcode', format: 'ean13', showText: true, x: 36, y: 4.5, width: 31, height: 12, zIndex: 2 },
      { id: 'sku', type: 'sku', field: 'sku', x: 3, y: 18, width: 36, height: 5.2, fontSize: 11, fontWeight: 800, shrinkToFit: true, zIndex: 2 },
      { id: 'color', type: 'text', field: 'colorFinish', hideWhenEmpty: true, x: 3, y: 23.5, width: 34, height: 3.8, fontSize: 8.5, zIndex: 2 },
      { id: 'name', type: 'text', field: 'name', x: 3, y: 27.5, width: 45, height: 5, fontSize: 8, shrinkToFit: true, zIndex: 2 },
      { id: 'qr', type: 'qr', field: 'brand.website', hideWhenEmpty: true, x: 52, y: 17.5, width: 12, height: 12, zIndex: 2 },
      { id: 'website', type: 'text', field: 'brand.website', hideWhenEmpty: true, x: 46, y: 29.8, width: 22, height: 2.8, fontSize: 5, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'desc-box', type: 'rect', fill: '', strokeWidth: 1, strokeColor: '#111827', x: 3, y: 33.2, width: 64, height: 5.4, zIndex: 2 },
      { id: 'desc', type: 'text', field: 'description', x: 4.5, y: 33.7, width: 61, height: 4.4, fontSize: 7.5, shrinkToFit: true, zIndex: 3 },
      { id: 'dist', type: 'text', field: 'brand.distributor', hideWhenEmpty: true, x: 3, y: 39.2, width: 64, height: 2.7, fontSize: 5.8, fontWeight: 700, shrinkToFit: true, zIndex: 2 },
      { id: 'addr', type: 'text', field: 'brand.address', hideWhenEmpty: true, x: 3, y: 41.8, width: 64, height: 2.5, fontSize: 5, shrinkToFit: true, zIndex: 2 },
      { id: 'contact', type: 'text', field: 'brand.contactLine', hideWhenEmpty: true, x: 3, y: 44.3, width: 64, height: 2.4, fontSize: 4.8, shrinkToFit: true, zIndex: 2 },
    ],
  },
  {
    starterId: 'starter-40x30',
    name: 'Compact product tag (40×30 mm)',
    description: 'Compact shelf & item sticker with brand logo, retail price, SKU, product name, and EAN-13 barcode.',
    widthMm: 40,
    heightMm: 30,
    elements: [
      { id: 'accent-top', type: 'colorbar', brandAccent: true, brandAccentPosition: 'top', fill: '#111827', x: 0, y: 0, width: 40, height: 2, zIndex: 1 },
      { id: 'accent-bottom', type: 'colorbar', brandAccent: true, brandAccentPosition: 'bottom', fill: '#111827', x: 0, y: 28, width: 40, height: 2, zIndex: 1 },
      { id: 'logo', type: 'logo', x: 2, y: 2.5, width: 16, height: 6, fit: 'contain', zIndex: 2 },
      { id: 'price', type: 'price', field: 'priceRetail', prefix: '$', x: 20, y: 2.5, width: 18, height: 6, fontSize: 10, fontWeight: 800, align: 'right', zIndex: 2 },
      { id: 'sku', type: 'sku', field: 'sku', x: 2, y: 9.2, width: 36, height: 4, fontSize: 8.5, fontWeight: 700, shrinkToFit: true, zIndex: 2 },
      { id: 'name', type: 'text', field: 'name', x: 2, y: 13.4, width: 36, height: 4.2, fontSize: 6.5, shrinkToFit: true, zIndex: 2 },
      { id: 'barcode', type: 'barcode', field: 'barcode', format: 'ean13', showText: true, x: 2, y: 18, width: 36, height: 9.5, zIndex: 2 },
    ],
  },
  {
    starterId: 'starter-80x20',
    name: 'Slim shelf & edge strip (80×20 mm)',
    description: 'Wide strip label for shelves, trims, and slim boxes with left brand edge, SKU, product name, price, and EAN-13 barcode.',
    widthMm: 80,
    heightMm: 20,
    elements: [
      { id: 'accent-edge', type: 'colorbar', brandAccent: true, brandAccentPosition: 'any', fill: '#111827', x: 0, y: 0, width: 2.5, height: 20, zIndex: 1 },
      { id: 'logo', type: 'logo', x: 4, y: 2, width: 18, height: 5.5, fit: 'contain', zIndex: 2 },
      { id: 'price', type: 'price', field: 'priceRetail', prefix: '$', x: 24, y: 2, width: 22, height: 5.5, fontSize: 10, fontWeight: 800, align: 'right', zIndex: 2 },
      { id: 'sku', type: 'sku', field: 'sku', x: 4, y: 8.4, width: 42, height: 4.6, fontSize: 9.5, fontWeight: 800, shrinkToFit: true, zIndex: 2 },
      { id: 'name', type: 'text', field: 'name', x: 4, y: 13.2, width: 42, height: 4.8, fontSize: 7, shrinkToFit: true, zIndex: 2 },
      { id: 'barcode', type: 'barcode', field: 'barcode', format: 'ean13', showText: true, x: 48, y: 2.5, width: 30, height: 15, zIndex: 2 },
    ],
  },
  {
    starterId: 'starter-100x70',
    name: 'Carton / box master label (100×70 mm)',
    description: 'Medium carton sticker with brand header, large EAN-13, SKU, color, Khmer/EN name, cert badge slot, QR, and customer care footer.',
    widthMm: 100,
    heightMm: 70,
    elements: [
      { id: 'accent-top', type: 'colorbar', brandAccent: true, brandAccentPosition: 'top', fill: '#111827', x: 0, y: 0, width: 100, height: 4.5, zIndex: 1 },
      { id: 'accent-bottom', type: 'colorbar', brandAccent: true, brandAccentPosition: 'bottom', fill: '#111827', x: 0, y: 65.5, width: 100, height: 4.5, zIndex: 1 },
      { id: 'logo', type: 'logo', x: 4, y: 6, width: 40, height: 13, fit: 'contain', zIndex: 2 },
      { id: 'tagline', type: 'text', field: 'brand.tagline', hideWhenEmpty: true, x: 4, y: 19.2, width: 40, height: 4, fontSize: 8.5, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'barcode', type: 'barcode', field: 'barcode', format: 'ean13', showText: true, x: 52, y: 6, width: 44, height: 17, zIndex: 2 },
      { id: 'sku', type: 'sku', field: 'sku', x: 4, y: 24.5, width: 44, height: 7, fontSize: 15, fontWeight: 800, shrinkToFit: true, zIndex: 2 },
      { id: 'color', type: 'text', field: 'colorFinish', hideWhenEmpty: true, x: 4, y: 32, width: 44, height: 5, fontSize: 11, zIndex: 2 },
      { id: 'name', type: 'text', field: 'name', x: 4, y: 37.5, width: 46, height: 7.5, fontSize: 10.5, shrinkToFit: true, zIndex: 2 },
      { id: 'cert', type: 'cert', x: 52, y: 25, width: 15, height: 15, fit: 'contain', zIndex: 2 },
      { id: 'qr', type: 'qr', field: 'brand.website', hideWhenEmpty: true, x: 75, y: 25, width: 17, height: 17, zIndex: 2 },
      { id: 'website', type: 'text', field: 'brand.website', hideWhenEmpty: true, x: 69, y: 42.3, width: 28, height: 3.5, fontSize: 6.5, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'desc-box', type: 'rect', fill: '', strokeWidth: 1.2, strokeColor: '#111827', x: 4, y: 46.8, width: 92, height: 7.8, zIndex: 2 },
      { id: 'desc', type: 'text', field: 'description', x: 6, y: 47.5, width: 88, height: 6.4, fontSize: 10, shrinkToFit: true, zIndex: 3 },
      { id: 'dist', type: 'text', field: 'brand.distributor', hideWhenEmpty: true, x: 4, y: 55.4, width: 92, height: 3.4, fontSize: 7.5, fontWeight: 700, shrinkToFit: true, zIndex: 2 },
      { id: 'addr', type: 'text', field: 'brand.address', hideWhenEmpty: true, x: 4, y: 58.8, width: 92, height: 3.3, fontSize: 6.5, shrinkToFit: true, zIndex: 2 },
      { id: 'contact', type: 'text', field: 'brand.contactLine', hideWhenEmpty: true, x: 4, y: 62.1, width: 92, height: 3, fontSize: 6.2, shrinkToFit: true, zIndex: 2 },
    ],
  },
  {
    starterId: 'starter-100x100',
    name: 'Large square carton label (100×100 mm)',
    description: 'Full master-carton sticker with brand banner, EAN-13, SKU, product visual / diagram slot, cert badge, secondary code, QR, and distributor footer.',
    widthMm: 100,
    heightMm: 100,
    elements: [
      { id: 'accent-top', type: 'colorbar', brandAccent: true, brandAccentPosition: 'top', fill: '#111827', x: 0, y: 0, width: 100, height: 5, zIndex: 1 },
      { id: 'accent-bottom', type: 'colorbar', brandAccent: true, brandAccentPosition: 'bottom', fill: '#111827', x: 0, y: 95, width: 100, height: 5, zIndex: 1 },
      { id: 'logo', type: 'logo', x: 4, y: 7, width: 42, height: 14, fit: 'contain', zIndex: 2 },
      { id: 'tagline', type: 'text', field: 'brand.tagline', hideWhenEmpty: true, x: 4, y: 21.5, width: 42, height: 4.5, fontSize: 9, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'barcode', type: 'barcode', field: 'barcode', format: 'ean13', showText: true, x: 52, y: 7, width: 44, height: 18, zIndex: 2 },
      { id: 'sku', type: 'sku', field: 'sku', x: 4, y: 28, width: 38, height: 8, fontSize: 16, fontWeight: 800, shrinkToFit: true, zIndex: 2 },
      { id: 'color', type: 'text', field: 'colorFinish', hideWhenEmpty: true, x: 4, y: 36.5, width: 38, height: 5.5, fontSize: 11.5, zIndex: 2 },
      { id: 'name', type: 'text', field: 'name', x: 4, y: 42.5, width: 38, height: 14, fontSize: 10.5, shrinkToFit: true, zIndex: 2 },
      { id: 'cert', type: 'cert', x: 45, y: 28, width: 15, height: 15, fit: 'contain', zIndex: 2 },
      { id: 'qr', type: 'qr', field: 'brand.website', hideWhenEmpty: true, x: 44.5, y: 45, width: 16, height: 16, zIndex: 2 },
      { id: 'website', type: 'text', field: 'brand.website', hideWhenEmpty: true, x: 40, y: 61.5, width: 25, height: 3.5, fontSize: 6.2, align: 'center', shrinkToFit: true, zIndex: 2 },
      { id: 'photo', type: 'productImage', x: 64, y: 28, width: 32, height: 32, fit: 'contain', zIndex: 2 },
      { id: 'secondary', type: 'text', field: 'secondaryCode', hideWhenEmpty: true, x: 64, y: 61.5, width: 32, height: 4.5, fontSize: 8.5, align: 'right', shrinkToFit: true, zIndex: 2 },
      { id: 'desc-box', type: 'rect', fill: '', strokeWidth: 1.2, strokeColor: '#111827', x: 4, y: 67.5, width: 92, height: 10, zIndex: 2 },
      { id: 'desc', type: 'text', field: 'description', x: 6, y: 68.5, width: 88, height: 8, fontSize: 10.5, shrinkToFit: true, zIndex: 3 },
      { id: 'dist', type: 'text', field: 'brand.distributor', hideWhenEmpty: true, x: 4, y: 79.2, width: 92, height: 4.2, fontSize: 8.2, fontWeight: 700, shrinkToFit: true, zIndex: 2 },
      { id: 'addr', type: 'text', field: 'brand.address', hideWhenEmpty: true, x: 4, y: 84, width: 92, height: 4.8, fontSize: 7.2, shrinkToFit: true, zIndex: 2 },
      { id: 'contact', type: 'text', field: 'brand.contactLine', hideWhenEmpty: true, x: 4, y: 89.4, width: 92, height: 3.8, fontSize: 6.8, shrinkToFit: true, zIndex: 2 },
    ],
  },
];

function listStarters() {
  return STARTERS.map((s) => ({ ...s, elements: JSON.parse(JSON.stringify(s.elements)) }));
}

function createFromStarter(companyId, starterId, opts = {}) {
  if (!companyId) throw new Error('companyId is required');
  if (starterId === 'all') {
    const existing = list(companyId);
    const haveDims = new Set(existing.map((t) => `${Number(t.widthMm)}x${Number(t.heightMm)}`));
    const created = [];
    for (const s of STARTERS) {
      if (haveDims.has(`${s.widthMm}x${s.heightMm}`)) continue;
      created.push(create({ ...s, companyId, brandId: opts.brandId || null, isStarter: true }));
    }
    return created;
  }
  const starter = STARTERS.find((s) => s.starterId === starterId);
  if (!starter) throw new Error('Starter template not found');
  return create({ ...starter, companyId, brandId: opts.brandId || null, isStarter: true });
}

function ensureStarters(companyId) {
  const count = getDb().prepare('SELECT COUNT(*) AS n FROM label_templates WHERE company_id = ?').get(companyId)?.n || 0;
  if (count > 0) return list(companyId);
  for (const starter of STARTERS) create({ ...starter, companyId, isStarter: true });
  return list(companyId);
}

module.exports = { list, get, create, update, remove, duplicate, ensureStarters, listStarters, createFromStarter, STARTERS };
