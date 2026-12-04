/**
 * Phase 4: E-Commerce Storefront, Bakong KHQR, Telegram Channel, and Custom Document Layout Designer schema.
 * Additive only (no SCHEMA_VERSION bump).
 */

function ensureEcommerceSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ecommerce_settings (
      company_id TEXT PRIMARY KEY,
      storefront_enabled INTEGER NOT NULL DEFAULT 0,
      store_name TEXT NOT NULL DEFAULT '',
      store_slug TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'USD',
      telegram_handle TEXT NOT NULL DEFAULT '',
      facebook_url TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      banner_text TEXT NOT NULL DEFAULT '',
      show_prices INTEGER NOT NULL DEFAULT 1,
      show_stock INTEGER NOT NULL DEFAULT 1,
      khqr_enabled INTEGER NOT NULL DEFAULT 0,
      khqr_merchant_name TEXT NOT NULL DEFAULT '',
      khqr_account_id TEXT NOT NULL DEFAULT '',
      khqr_merchant_city TEXT NOT NULL DEFAULT 'Phnom Penh',
      khqr_currency TEXT NOT NULL DEFAULT 'USD',
      khqr_qr_note TEXT NOT NULL DEFAULT '',
      telegram_bot_token TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      notify_daily_summary INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ecommerce_orders (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      order_number TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'storefront',
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      total_usd REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      sales_doc_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ecommerce_orders_company ON ecommerce_orders(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS document_layouts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      company_title TEXT NOT NULL DEFAULT '',
      company_subtitle TEXT NOT NULL DEFAULT '',
      company_address TEXT NOT NULL DEFAULT '',
      company_phone TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#111827',
      paper_size TEXT NOT NULL DEFAULT 'A4',
      show_logo INTEGER NOT NULL DEFAULT 1,
      show_khqr INTEGER NOT NULL DEFAULT 1,
      show_sku INTEGER NOT NULL DEFAULT 1,
      show_barcode INTEGER NOT NULL DEFAULT 0,
      show_tax_row INTEGER NOT NULL DEFAULT 1,
      show_signature_lines INTEGER NOT NULL DEFAULT 1,
      header_note TEXT NOT NULL DEFAULT '',
      footer_terms TEXT NOT NULL DEFAULT 'Thank you for your business. Goods sold are subject to inspection on delivery.',
      bank_details TEXT NOT NULL DEFAULT '',
      layout_json TEXT,
      updated_at INTEGER NOT NULL,
      UNIQUE (company_id, doc_type)
    );

    CREATE TABLE IF NOT EXISTS document_layout_presets (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      paper_size TEXT NOT NULL DEFAULT 'a4',
      config_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_document_layout_presets_lookup
      ON document_layout_presets(company_id, doc_type, is_default DESC, updated_at DESC);
  `);

  // Additive column migration for existing databases created before layout_json existed.
  const layoutCols = db.prepare('PRAGMA table_info(document_layouts)').all();
  if (!layoutCols.some((c) => c.name === 'layout_json')) {
    db.exec('ALTER TABLE document_layouts ADD COLUMN layout_json TEXT');
  }

  // Additive column migration for uploaded static bank KHQR image path.
  const ecomCols = db.prepare('PRAGMA table_info(ecommerce_settings)').all();
  if (!ecomCols.some((c) => c.name === 'khqr_image_path')) {
    db.exec("ALTER TABLE ecommerce_settings ADD COLUMN khqr_image_path TEXT NOT NULL DEFAULT ''");
  }
}

module.exports = { ensureEcommerceSchema };
