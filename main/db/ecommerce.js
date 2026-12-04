/**
 * Phase 4 database layer:
 *   - E-Commerce Storefront & Online Orders
 *   - Bakong KHQR Merchant Settings
 *   - Telegram Channel / Bot Notifications
 *   - Custom Document Layout Designer (Invoice, Quotation, POS Receipt, Delivery, PO)
 */
const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId } = require('./_util');
const { ensureEcommerceSchema } = require('./ecommerceSchema');
const sales = require('./sales');

function newId() { return crypto.randomUUID(); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

const LEGACY_DEFAULT_DOC_TYPES = ['invoice', 'quotation', 'receipt', 'delivery', 'purchase_order'];
const DOC_TYPES = [
  'invoice',
  'quotation',
  'pos',
  'receipt',
  'delivery',
  'stock_transfer',
  'stock_adjustment',
  'sales_return',
  'purchase_order',
  'customer_statement',
  'cost_sheet',
];
const SUPPORTED_DOC_TYPES = new Set(DOC_TYPES);

function safeParseJson(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function defaultSettings(companyId, companyName = '') {
  return {
    companyId,
    storefrontEnabled: false,
    storeName: companyName || 'KT Ceramic Store',
    storeSlug: (companyName || 'kt-ceramic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    currency: 'USD',
    telegramHandle: '',
    facebookUrl: '',
    phone: '',
    bannerText: 'Quality ceramic tiles & sanitaryware delivered across Cambodia.',
    showPrices: true,
    showStock: true,
    khqrEnabled: false,
    khqrMerchantName: companyName || 'KT Ceramic',
    khqrAccountId: '',
    khqrMerchantCity: 'Phnom Penh',
    khqrCurrency: 'USD',
    khqrQrNote: 'Scan with ABA, ACLEDA, Wing, or any Bakong app',
    khqrImagePath: '',
    telegramBotToken: '',
    telegramChatId: '',
    notifyNewOrder: true,
    notifyLowStock: true,
    notifyDailySummary: false,
  };
}

function getSettings(companyId) {
  if (!companyId) return null;
  const db = getDb();
  ensureEcommerceSchema(db);
  const co = db.prepare('SELECT name FROM companies WHERE id = ?').get(companyId);
  const row = db.prepare('SELECT * FROM ecommerce_settings WHERE company_id = ?').get(companyId);
  if (!row) return defaultSettings(companyId, co?.name || '');
  return {
    companyId: row.company_id,
    storefrontEnabled: Boolean(row.storefront_enabled),
    storeName: row.store_name || co?.name || '',
    storeSlug: row.store_slug || '',
    currency: row.currency || 'USD',
    telegramHandle: row.telegram_handle || '',
    facebookUrl: row.facebook_url || '',
    phone: row.phone || '',
    bannerText: row.banner_text || '',
    showPrices: Boolean(row.show_prices),
    showStock: Boolean(row.show_stock),
    khqrEnabled: Boolean(row.khqr_enabled),
    khqrMerchantName: row.khqr_merchant_name || '',
    khqrAccountId: row.khqr_account_id || '',
    khqrMerchantCity: row.khqr_merchant_city || 'Phnom Penh',
    khqrCurrency: row.khqr_currency || 'USD',
    khqrQrNote: row.khqr_qr_note || '',
    khqrImagePath: row.khqr_image_path || '',
    telegramBotToken: row.telegram_bot_token || '',
    telegramChatId: row.telegram_chat_id || '',
    notifyNewOrder: Boolean(row.notify_new_order),
    notifyLowStock: Boolean(row.notify_low_stock),
    notifyDailySummary: Boolean(row.notify_daily_summary),
    updatedAt: row.updated_at,
  };
}

function saveSettings(companyId, patch = {}) {
  if (!companyId) throw new Error('Company is required');
  const db = getDb();
  ensureEcommerceSchema(db);
  const cur = getSettings(companyId);
  const next = { ...cur, ...patch };
  const now = Date.now();
  db.prepare(`
    INSERT INTO ecommerce_settings (
      company_id, storefront_enabled, store_name, store_slug, currency,
      telegram_handle, facebook_url, phone, banner_text, show_prices, show_stock,
      khqr_enabled, khqr_merchant_name, khqr_account_id, khqr_merchant_city, khqr_currency, khqr_qr_note, khqr_image_path,
      telegram_bot_token, telegram_chat_id, notify_new_order, notify_low_stock, notify_daily_summary, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_id) DO UPDATE SET
      storefront_enabled = excluded.storefront_enabled,
      store_name = excluded.store_name,
      store_slug = excluded.store_slug,
      currency = excluded.currency,
      telegram_handle = excluded.telegram_handle,
      facebook_url = excluded.facebook_url,
      phone = excluded.phone,
      banner_text = excluded.banner_text,
      show_prices = excluded.show_prices,
      show_stock = excluded.show_stock,
      khqr_enabled = excluded.khqr_enabled,
      khqr_merchant_name = excluded.khqr_merchant_name,
      khqr_account_id = excluded.khqr_account_id,
      khqr_merchant_city = excluded.khqr_merchant_city,
      khqr_currency = excluded.khqr_currency,
      khqr_qr_note = excluded.khqr_qr_note,
      khqr_image_path = excluded.khqr_image_path,
      telegram_bot_token = excluded.telegram_bot_token,
      telegram_chat_id = excluded.telegram_chat_id,
      notify_new_order = excluded.notify_new_order,
      notify_low_stock = excluded.notify_low_stock,
      notify_daily_summary = excluded.notify_daily_summary,
      updated_at = excluded.updated_at
  `).run(
    companyId,
    next.storefrontEnabled ? 1 : 0,
    String(next.storeName || '').trim(),
    String(next.storeSlug || '').trim(),
    String(next.currency || 'USD').trim(),
    String(next.telegramHandle || '').trim(),
    String(next.facebookUrl || '').trim(),
    String(next.phone || '').trim(),
    String(next.bannerText || '').trim(),
    next.showPrices ? 1 : 0,
    next.showStock ? 1 : 0,
    next.khqrEnabled ? 1 : 0,
    String(next.khqrMerchantName || '').trim(),
    String(next.khqrAccountId || '').trim(),
    String(next.khqrMerchantCity || 'Phnom Penh').trim(),
    String(next.khqrCurrency || 'USD').trim(),
    String(next.khqrQrNote || '').trim(),
    String(next.khqrImagePath || '').trim(),
    String(next.telegramBotToken || '').trim(),
    String(next.telegramChatId || '').trim(),
    next.notifyNewOrder ? 1 : 0,
    next.notifyLowStock ? 1 : 0,
    next.notifyDailySummary ? 1 : 0,
    now,
  );
  return getSettings(companyId);
}

/* ─── Online / E-Commerce Orders ──────────────────────────────────── */

function nextOrderNumber(db, companyId) {
  const rows = db.prepare("SELECT order_number FROM ecommerce_orders WHERE company_id = ? AND order_number LIKE 'WEB-%'").all(companyId);
  let max = 0;
  for (const r of rows) {
    const n = Number.parseInt(String(r.order_number || '').slice(4), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `WEB-${String(max + 1).padStart(4, '0')}`;
}

function mapOrder(r) {
  let items = [];
  try { items = JSON.parse(r.items_json || '[]'); } catch (_) {}
  return {
    id: r.id,
    companyId: r.company_id,
    orderNumber: r.order_number,
    channel: r.channel || 'storefront',
    customerName: r.customer_name,
    customerPhone: r.customer_phone || '',
    deliveryAddress: r.delivery_address || '',
    status: r.status || 'new',
    paymentStatus: r.payment_status || 'unpaid',
    totalUsd: Number(r.total_usd) || 0,
    notes: r.notes || '',
    items,
    salesDocId: r.sales_doc_id || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function listOrders(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  const where = ['company_id = ?'];
  const params = [companyId];
  if (opts.status) { where.push('status = ?'); params.push(opts.status); }
  if (opts.channel) { where.push('channel = ?'); params.push(opts.channel); }
  return db.prepare(`
    SELECT * FROM ecommerce_orders WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 200
  `).all(...params).map(mapOrder);
}

function createOrder(companyId, input = {}) {
  if (!companyId) throw new Error('Company is required');
  const customerName = String(input.customerName || '').trim();
  if (!customerName) throw new Error('Customer name is required');
  const items = Array.isArray(input.items) ? input.items : [];
  const computedTotal = items.length > 0
    ? round2(items.reduce((s, it) => s + (Number(it.qty) || 1) * (Number(it.unitPrice) || 0), 0))
    : round2(Number(input.totalUsd) || 0);

  const db = getDb();
  const id = newId();
  const orderNumber = nextOrderNumber(db, companyId);
  const now = Date.now();
  db.prepare(`
    INSERT INTO ecommerce_orders (
      id, company_id, order_number, channel, customer_name, customer_phone,
      delivery_address, status, payment_status, total_usd, notes, items_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    companyId,
    orderNumber,
    input.channel || 'storefront',
    customerName,
    String(input.customerPhone || '').trim(),
    String(input.deliveryAddress || '').trim(),
    input.status || 'new',
    input.paymentStatus || 'unpaid',
    computedTotal,
    String(input.notes || '').trim(),
    JSON.stringify(items),
    now,
    now,
  );
  return mapOrder(db.prepare('SELECT * FROM ecommerce_orders WHERE id = ?').get(id));
}

function updateOrderStatus(id, patch = {}) {
  const db = getDb();
  const cur = db.prepare('SELECT * FROM ecommerce_orders WHERE id = ?').get(id);
  if (!cur) throw new Error('Order not found');
  db.prepare(`
    UPDATE ecommerce_orders
       SET status = ?, payment_status = ?, updated_at = ?
     WHERE id = ?
  `).run(
    patch.status || cur.status,
    patch.paymentStatus || cur.payment_status,
    Date.now(),
    id,
  );
  return mapOrder(db.prepare('SELECT * FROM ecommerce_orders WHERE id = ?').get(id));
}

function convertOrderToInvoice(orderId) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM ecommerce_orders WHERE id = ?').get(orderId);
  if (!row) throw new Error('Online order not found');
  const ord = mapOrder(row);
  if (ord.salesDocId) return { order: ord, alreadyConverted: true };

  const lines = ord.items.length > 0
    ? ord.items.map((it) => ({
        productId: it.productId || null,
        sku: it.sku || '',
        name: it.name || 'Online item',
        qty: Number(it.qty) || 1,
        unitPrice: Number(it.unitPrice) || 0,
      }))
    : [{ name: `Online Order ${ord.orderNumber}`, qty: 1, unitPrice: ord.totalUsd }];

  const doc = sales.createDoc({
    companyId: ord.companyId,
    docType: 'invoice',
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    customerAddress: ord.deliveryAddress,
    paidTotal: ord.paymentStatus === 'paid' ? ord.totalUsd : 0,
    notes: `Converted from ${ord.channel} order ${ord.orderNumber}${ord.notes ? ` — ${ord.notes}` : ''}`,
    lines,
  });

  db.prepare('UPDATE ecommerce_orders SET sales_doc_id = ?, status = ?, updated_at = ? WHERE id = ?')
    .run(doc.id, 'confirmed', Date.now(), ord.id);

  return { order: mapOrder(db.prepare('SELECT * FROM ecommerce_orders WHERE id = ?').get(ord.id)), invoice: doc };
}

/* ─── Custom Document Layout Designer ─────────────────────────────── */

function defaultLayout(companyId, docType, companyName = '') {
  const isThermal = docType === 'receipt' || docType === 'pos';
  const companyTitle = companyName || 'KT Ceramic';
  const companySubtitle = 'Ceramic Tiles & Sanitaryware Supply';
  const companyAddress = 'Phnom Penh, Cambodia';
  const paperSize = isThermal ? '80mm' : 'A4';
  const showKhqr = docType === 'invoice' || docType === 'receipt' || docType === 'pos';
  const showTaxRow = docType === 'invoice' || docType === 'quotation';
  const showSignatureLines = !isThermal;
  const footerTerms = 'Thank you for your business. Please inspect tiles and sanitaryware upon delivery.';

  return {
    companyId,
    docType,
    companyTitle,
    companySubtitle,
    companyAddress,
    companyPhone: '',
    taxId: '',
    // Aliases used by the visual block designer
    headerTitle: companyTitle,
    headerSubtitle: companySubtitle,
    address: companyAddress,
    phone: '',
    vatTin: '',
    bankInfo: '',
    accentColor: '#111827',
    paperSize,
    fontSize: isThermal ? 11 : 12,
    presetKey: 'standard',
    showLogo: true,
    showKhqr,
    showSku: true,
    showBarcode: false,
    showTaxRow,
    showVatRow: showTaxRow,
    showSignatureLines,
    showSignatures: showSignatureLines,
    headerNote: '',
    footerTerms,
    bankDetails: '',
    layoutJson: null,
    layout: null,
    blocks: null,
  };
}

function mapLayoutRow(r, companyName = '') {
  const parsedLayout = safeParseJson(r.layout_json, null);
  const companyTitle = r.company_title || companyName || '';
  const companySubtitle = r.company_subtitle || '';
  const companyAddress = r.company_address || '';
  const companyPhone = r.company_phone || '';
  const taxId = r.tax_id || '';
  const bankDetails = r.bank_details || '';
  const showTaxRow = Boolean(r.show_tax_row);
  const showSignatureLines = Boolean(r.show_signature_lines);

  return {
    id: r.id,
    companyId: r.company_id,
    docType: r.doc_type,
    companyTitle,
    companySubtitle,
    companyAddress,
    companyPhone,
    taxId,
    // Visual block designer aliases
    headerTitle: companyTitle,
    headerSubtitle: companySubtitle,
    address: companyAddress,
    phone: companyPhone,
    vatTin: taxId,
    bankInfo: bankDetails,
    accentColor: r.accent_color || '#111827',
    paperSize: r.paper_size || 'A4',
    fontSize: parsedLayout && Number.isFinite(Number(parsedLayout.fontSize)) ? Number(parsedLayout.fontSize) : null,
    presetKey: parsedLayout?.presetKey || null,
    showLogo: Boolean(r.show_logo),
    showKhqr: Boolean(r.show_khqr),
    showSku: Boolean(r.show_sku),
    showBarcode: Boolean(r.show_barcode),
    showTaxRow,
    showVatRow: showTaxRow,
    showSignatureLines,
    showSignatures: showSignatureLines,
    headerNote: r.header_note || '',
    footerTerms: r.footer_terms || '',
    bankDetails,
    layoutJson: r.layout_json || null,
    layout: parsedLayout,
    blocks: Array.isArray(parsedLayout?.blocks) ? parsedLayout.blocks : null,
    updatedAt: r.updated_at,
  };
}

function resolveLayoutJson(docType, input, normalized) {
  if (input.layoutJson !== undefined) {
    if (input.layoutJson === null || input.layoutJson === '') return null;
    return typeof input.layoutJson === 'string' ? input.layoutJson : JSON.stringify(input.layoutJson);
  }
  if (input.config !== undefined) {
    if (input.config === null) return null;
    return typeof input.config === 'string' ? input.config : JSON.stringify(input.config);
  }
  if (input.layout !== undefined) {
    if (input.layout === null) return null;
    return typeof input.layout === 'string' ? input.layout : JSON.stringify(input.layout);
  }
  if (Array.isArray(input.blocks) || input.fontSize !== undefined || input.presetKey !== undefined) {
    const rich = {
      docType,
      presetKey: input.presetKey || 'standard',
      paperSize: normalized.paperSize,
      accentColor: normalized.accentColor,
      fontSize: Number.isFinite(Number(input.fontSize)) ? Number(input.fontSize) : 12,
      headerTitle: normalized.companyTitle,
      headerSubtitle: normalized.companySubtitle,
      phone: normalized.companyPhone,
      vatTin: normalized.taxId,
      address: normalized.companyAddress,
      bankInfo: normalized.bankDetails,
      footerTerms: normalized.footerTerms,
      headerNote: normalized.headerNote,
      showLogo: Boolean(normalized.showLogo),
      showKhqr: Boolean(normalized.showKhqr),
      showSku: Boolean(normalized.showSku),
      showBarcode: Boolean(normalized.showBarcode),
      showVatRow: Boolean(normalized.showTaxRow),
      showSignatures: Boolean(normalized.showSignatureLines),
      blocks: Array.isArray(input.blocks) ? input.blocks : [],
    };
    return JSON.stringify(rich);
  }
  return null;
}

function listLayouts(companyId) {
  if (!companyId) return [];
  const db = getDb();
  ensureEcommerceSchema(db);
  const co = db.prepare('SELECT name FROM companies WHERE id = ?').get(companyId);
  const rows = db.prepare('SELECT * FROM document_layouts WHERE company_id = ?').all(companyId);
  const byType = new Map(rows.map((r) => [r.doc_type, r]));

  const out = LEGACY_DEFAULT_DOC_TYPES.map((dt) => {
    const r = byType.get(dt);
    if (!r) return defaultLayout(companyId, dt, co?.name || '');
    return mapLayoutRow(r, co?.name || '');
  });

  // Include any saved layouts for the extended ERP doc types (pos, stock_transfer, etc.)
  for (const r of rows) {
    if (!LEGACY_DEFAULT_DOC_TYPES.includes(r.doc_type)) {
      out.push(mapLayoutRow(r, co?.name || ''));
    }
  }

  return out;
}

function saveLayout(companyId, docType, input = {}) {
  if (!companyId) throw new Error('Company is required');
  if (!SUPPORTED_DOC_TYPES.has(docType)) throw new Error(`Unsupported document type: ${docType}`);
  const db = getDb();
  ensureEcommerceSchema(db);
  const now = Date.now();
  const isThermal = docType === 'receipt' || docType === 'pos';

  const normalized = {
    companyTitle: String(input.companyTitle ?? input.headerTitle ?? '').trim(),
    companySubtitle: String(input.companySubtitle ?? input.headerSubtitle ?? '').trim(),
    companyAddress: String(input.companyAddress ?? input.address ?? '').trim(),
    companyPhone: String(input.companyPhone ?? input.phone ?? '').trim(),
    taxId: String(input.taxId ?? input.vatTin ?? '').trim(),
    accentColor: String(input.accentColor || '#111827').trim(),
    paperSize: String(input.paperSize || (isThermal ? '80mm' : 'A4')).trim(),
    showLogo: input.showLogo !== undefined ? (input.showLogo ? 1 : 0) : 1,
    showKhqr: input.showKhqr !== undefined ? (input.showKhqr ? 1 : 0) : 0,
    showSku: input.showSku !== undefined ? (input.showSku ? 1 : 0) : 1,
    showBarcode: input.showBarcode !== undefined ? (input.showBarcode ? 1 : 0) : 0,
    showTaxRow: (input.showTaxRow ?? input.showVatRow) !== undefined ? ((input.showTaxRow ?? input.showVatRow) ? 1 : 0) : 1,
    showSignatureLines: (input.showSignatureLines ?? input.showSignatures) !== undefined
      ? ((input.showSignatureLines ?? input.showSignatures) ? 1 : 0)
      : (isThermal ? 0 : 1),
    headerNote: String(input.headerNote || '').trim(),
    footerTerms: String(input.footerTerms || '').trim(),
    bankDetails: String(input.bankDetails ?? input.bankInfo ?? '').trim(),
  };

  const layoutJson = resolveLayoutJson(docType, input, normalized);

  db.prepare(`
    INSERT INTO document_layouts (
      id, company_id, doc_type, company_title, company_subtitle, company_address, company_phone,
      tax_id, accent_color, paper_size, show_logo, show_khqr, show_sku, show_barcode,
      show_tax_row, show_signature_lines, header_note, footer_terms, bank_details, layout_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_id, doc_type) DO UPDATE SET
      company_title = excluded.company_title,
      company_subtitle = excluded.company_subtitle,
      company_address = excluded.company_address,
      company_phone = excluded.company_phone,
      tax_id = excluded.tax_id,
      accent_color = excluded.accent_color,
      paper_size = excluded.paper_size,
      show_logo = excluded.show_logo,
      show_khqr = excluded.show_khqr,
      show_sku = excluded.show_sku,
      show_barcode = excluded.show_barcode,
      show_tax_row = excluded.show_tax_row,
      show_signature_lines = excluded.show_signature_lines,
      header_note = excluded.header_note,
      footer_terms = excluded.footer_terms,
      bank_details = excluded.bank_details,
      layout_json = excluded.layout_json,
      updated_at = excluded.updated_at
  `).run(
    newId(),
    companyId,
    docType,
    normalized.companyTitle,
    normalized.companySubtitle,
    normalized.companyAddress,
    normalized.companyPhone,
    normalized.taxId,
    normalized.accentColor,
    normalized.paperSize,
    normalized.showLogo,
    normalized.showKhqr,
    normalized.showSku,
    normalized.showBarcode,
    normalized.showTaxRow,
    normalized.showSignatureLines,
    normalized.headerNote,
    normalized.footerTerms,
    normalized.bankDetails,
    layoutJson,
    now,
  );
  return listLayouts(companyId).find((l) => l.docType === docType);
}

/* ─── Document Layout Presets ──────────────────────────────────────── */

function mapLayoutPreset(r) {
  if (!r) return null;
  const config = safeParseJson(r.config_json, {});
  return {
    id: r.id,
    companyId: r.company_id,
    docType: r.doc_type,
    name: r.name,
    isDefault: Boolean(r.is_default),
    paperSize: r.paper_size || 'a4',
    config: config && typeof config === 'object' ? config : {},
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    updatedByUserId: r.updated_by_user_id || null,
  };
}

function syncPresetToDocumentLayout(row) {
  const config = safeParseJson(row.config_json, {}) || {};
  return saveLayout(row.company_id, row.doc_type, {
    ...config,
    paperSize: config.paperSize || row.paper_size || ((row.doc_type === 'pos' || row.doc_type === 'receipt') ? '80mm' : 'A4'),
    layoutJson: row.config_json,
  });
}

function listLayoutPresets(companyId, docType = null) {
  if (!companyId) return [];
  const db = getDb();
  ensureEcommerceSchema(db);
  if (docType) {
    return db.prepare(`
      SELECT * FROM document_layout_presets
       WHERE company_id = ? AND doc_type = ?
       ORDER BY is_default DESC, updated_at DESC, created_at DESC
    `).all(companyId, docType).map(mapLayoutPreset);
  }
  return db.prepare(`
    SELECT * FROM document_layout_presets
     WHERE company_id = ?
     ORDER BY is_default DESC, updated_at DESC, created_at DESC
  `).all(companyId).map(mapLayoutPreset);
}

function saveLayoutPreset(input = {}) {
  const db = getDb();
  ensureEcommerceSchema(db);

  const existing = input.id
    ? db.prepare('SELECT * FROM document_layout_presets WHERE id = ?').get(input.id)
    : null;

  const companyId = input.companyId || existing?.company_id;
  if (!companyId) throw new Error('Company is required');

  const docType = input.docType || existing?.doc_type;
  if (!docType || !SUPPORTED_DOC_TYPES.has(docType)) {
    throw new Error(`Unsupported document type: ${docType}`);
  }

  const name = String(input.name ?? existing?.name ?? '').trim();
  if (!name) throw new Error('Preset name is required');

  let configObj;
  if (input.config !== undefined) {
    configObj = typeof input.config === 'string' ? safeParseJson(input.config, {}) : (input.config || {});
  } else if (input.configJson !== undefined) {
    configObj = typeof input.configJson === 'string' ? safeParseJson(input.configJson, {}) : (input.configJson || {});
  } else if (existing) {
    configObj = safeParseJson(existing.config_json, {});
  } else {
    configObj = {};
  }

  const paperSize = String(
    input.paperSize || configObj.paperSize || existing?.paper_size || ((docType === 'pos' || docType === 'receipt') ? '80mm' : 'a4'),
  ).trim();
  const isDefault = input.isDefault !== undefined ? Boolean(input.isDefault) : Boolean(existing?.is_default);
  const configJson = JSON.stringify(configObj);
  const now = Date.now();
  const updatedByUserId = input.updatedByUserId ?? getCallerUserId() ?? existing?.updated_by_user_id ?? null;
  const id = existing ? existing.id : (input.id || newId());

  const runTx = db.transaction(() => {
    if (isDefault) {
      db.prepare(`
        UPDATE document_layout_presets
           SET is_default = 0
         WHERE company_id = ? AND doc_type = ? AND id != ?
      `).run(companyId, docType, id);
    }

    if (existing) {
      db.prepare(`
        UPDATE document_layout_presets
           SET name = ?,
               doc_type = ?,
               is_default = ?,
               paper_size = ?,
               config_json = ?,
               updated_at = ?,
               updated_by_user_id = ?
         WHERE id = ?
      `).run(name, docType, isDefault ? 1 : 0, paperSize, configJson, now, updatedByUserId, id);
    } else {
      db.prepare(`
        INSERT INTO document_layout_presets (
          id, company_id, doc_type, name, is_default, paper_size, config_json,
          created_at, updated_at, updated_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, companyId, docType, name, isDefault ? 1 : 0, paperSize, configJson, now, now, updatedByUserId);
    }

    const savedRow = db.prepare('SELECT * FROM document_layout_presets WHERE id = ?').get(id);
    if (isDefault && savedRow) {
      syncPresetToDocumentLayout(savedRow);
    }
    return savedRow;
  });

  return mapLayoutPreset(runTx());
}

function setDefaultLayoutPreset(id) {
  if (!id) throw new Error('Preset id is required');
  const db = getDb();
  ensureEcommerceSchema(db);
  const row = db.prepare('SELECT * FROM document_layout_presets WHERE id = ?').get(id);
  if (!row) throw new Error('Layout preset not found');

  const now = Date.now();
  const updatedByUserId = getCallerUserId() ?? row.updated_by_user_id ?? null;

  const runTx = db.transaction(() => {
    db.prepare(`
      UPDATE document_layout_presets
         SET is_default = 0
       WHERE company_id = ? AND doc_type = ?
    `).run(row.company_id, row.doc_type);

    db.prepare(`
      UPDATE document_layout_presets
         SET is_default = 1, updated_at = ?, updated_by_user_id = ?
       WHERE id = ?
    `).run(now, updatedByUserId, id);

    const updatedRow = db.prepare('SELECT * FROM document_layout_presets WHERE id = ?').get(id);
    const syncedLayout = syncPresetToDocumentLayout(updatedRow);
    return { updatedRow, syncedLayout };
  });

  const { updatedRow, syncedLayout } = runTx();
  return {
    ...mapLayoutPreset(updatedRow),
    layout: syncedLayout,
  };
}

function deleteLayoutPreset(id) {
  if (!id) return { deleted: false, id: null };
  const db = getDb();
  ensureEcommerceSchema(db);
  const info = db.prepare('DELETE FROM document_layout_presets WHERE id = ?').run(id);
  return { deleted: info.changes > 0, id };
}

async function sendTelegramTest(companyId, message) {
  const s = getSettings(companyId);
  if (!s?.telegramBotToken || !s?.telegramChatId) {
    throw new Error('Configure Telegram Bot Token and Chat ID in Settings → Studio & Export → Telegram first.');
  }
  const text = String(message || `Test notification from ${s.storeName || 'Business Studio KH'}`).trim();
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(s.telegramBotToken)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: s.telegramChatId, text }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    throw new Error(json.description || `Telegram API returned HTTP ${res.status}`);
  }
  return { ok: true, messageId: json.result?.message_id };
}

async function postTelegramMedia(companyId, method, fieldName, { buffer, fileName, mime, caption } = {}) {
  const s = getSettings(companyId);
  if (!s?.telegramBotToken || !s?.telegramChatId) {
    throw new Error('Configure Telegram Bot Token and Chat ID in Settings → Studio & Export → Telegram first.');
  }
  if (!buffer || !buffer.length) {
    throw new Error('Nothing to send — generated media is empty.');
  }
  const form = new FormData();
  form.append('chat_id', s.telegramChatId);
  form.append(fieldName, new Blob([buffer], { type: mime || 'application/octet-stream' }), fileName || 'file');
  const trimmedCaption = String(caption || '').trim();
  if (trimmedCaption) {
    form.append('caption', trimmedCaption.slice(0, 1024));
  }
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(s.telegramBotToken)}/${method}`, {
    method: 'POST',
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    throw new Error(json.description || `Telegram API returned HTTP ${res.status}`);
  }
  return { ok: true, messageId: json.result?.message_id, fileName };
}

async function sendTelegramPhoto(companyId, { buffer, fileName = 'social-grid.png', mime = 'image/png', caption = '' } = {}) {
  return postTelegramMedia(companyId, 'sendPhoto', 'photo', { buffer, fileName, mime, caption });
}

async function sendTelegramDocument(companyId, { buffer, fileName = 'catalog.pdf', mime = 'application/pdf', caption = '' } = {}) {
  return postTelegramMedia(companyId, 'sendDocument', 'document', { buffer, fileName, mime, caption });
}

module.exports = {
  DOC_TYPES,
  getSettings,
  saveSettings,
  listOrders,
  createOrder,
  updateOrderStatus,
  convertOrderToInvoice,
  listLayouts,
  saveLayout,
  listLayoutPresets,
  saveLayoutPreset,
  setDefaultLayoutPreset,
  deleteLayoutPreset,
  sendTelegramTest,
  sendTelegramPhoto,
  sendTelegramDocument,
};
