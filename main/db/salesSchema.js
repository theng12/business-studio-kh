/**
 * Additive schema for the Selling / Sales ERP module.
 *
 * Covers:
 *   - POS Sales, Invoice Sales, Quotations, Sales Orders, Sales Returns,
 *     and Delivery Orders via `sales_documents` + `sales_document_lines`
 *   - Promotion Management (`sales_promotions`)
 *   - Price Rules (`sales_price_rules`)
 *
 * Designed for ERP extensibility: `branch_id` connects to `branches`,
 * `product_id` connects to `products`, `source_doc_id` chains
 * Quotation -> Sales Order -> Delivery / Invoice -> Sales Return, and
 * `customer_id` is reserved for a future dedicated Customers module.
 */

function ensureSalesSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sales_documents (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      branch_id TEXT,
      doc_type TEXT NOT NULL,
      doc_number TEXT NOT NULL,
      source_doc_id TEXT,
      customer_id TEXT,
      customer_name TEXT,
      customer_phone TEXT,
      customer_address TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      currency TEXT NOT NULL DEFAULT 'USD',
      subtotal REAL NOT NULL DEFAULT 0,
      discount_total REAL NOT NULL DEFAULT 0,
      tax_total REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      paid_total REAL NOT NULL DEFAULT 0,
      payment_method TEXT DEFAULT 'cash',
      promo_id TEXT,
      promo_code TEXT,
      notes TEXT,
      valid_until TEXT,
      delivery_date TEXT,
      restock INTEGER NOT NULL DEFAULT 0,
      stock_applied INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT,
      UNIQUE (company_id, doc_number)
    );
    CREATE INDEX IF NOT EXISTS idx_sales_docs_company_type
      ON sales_documents(company_id, doc_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_docs_source
      ON sales_documents(source_doc_id);

    CREATE TABLE IF NOT EXISTS sales_document_lines (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES sales_documents(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      name TEXT NOT NULL,
      unit TEXT,
      qty REAL NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_sales_lines_doc
      ON sales_document_lines(document_id, sort_order);

    CREATE TABLE IF NOT EXISTS sales_promotions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT,
      kind TEXT NOT NULL DEFAULT 'percent',
      value REAL NOT NULL DEFAULT 0,
      min_order_amount REAL NOT NULL DEFAULT 0,
      starts_at TEXT,
      ends_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sales_promos_company
      ON sales_promotions(company_id, active);

    CREATE TABLE IF NOT EXISTS sales_price_rules (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'retail',
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
      min_qty REAL NOT NULL DEFAULT 1,
      adjustment_kind TEXT NOT NULL DEFAULT 'percent_discount',
      adjustment_value REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sales_rules_company
      ON sales_price_rules(company_id, active);

    CREATE TABLE IF NOT EXISTS sales_payments (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES sales_documents(id) ON DELETE CASCADE,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      exchange_rate REAL NOT NULL DEFAULT 1,
      method TEXT NOT NULL DEFAULT 'cash',
      reference TEXT,
      notes TEXT,
      paid_at INTEGER NOT NULL,
      created_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sales_payments_doc
      ON sales_payments(document_id, paid_at DESC);
  `);
}

module.exports = { ensureSalesSchema };
