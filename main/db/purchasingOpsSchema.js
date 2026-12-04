/**
 * Additive schema for Purchasing ERP extensions:
 *   - Purchase-In (Goods Receipts with damage/shortage tracking)
 *   - Purchase Returns (supplier returns with optional stock deduction)
 *   - Supplier Payments (for Supplier Statement & Payables)
 */

function ensurePurchasingOpsSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS purchase_receipts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      po_id TEXT REFERENCES purchase_orders(id) ON DELETE SET NULL,
      supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
      branch_id TEXT,
      receipt_number TEXT NOT NULL,
      received_date TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      total_amount REAL NOT NULL DEFAULT 0,
      damaged_qty REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT,
      UNIQUE (company_id, receipt_number)
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_receipts_company
      ON purchase_receipts(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS purchase_receipt_lines (
      id TEXT PRIMARY KEY,
      receipt_id TEXT NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      name TEXT NOT NULL,
      ordered_qty REAL NOT NULL DEFAULT 0,
      received_qty REAL NOT NULL DEFAULT 0,
      damaged_qty REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_receipt_lines_rec
      ON purchase_receipt_lines(receipt_id, sort_order);

    CREATE TABLE IF NOT EXISTS purchase_returns (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      po_id TEXT REFERENCES purchase_orders(id) ON DELETE SET NULL,
      supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
      branch_id TEXT,
      return_number TEXT NOT NULL,
      return_date TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      total_amount REAL NOT NULL DEFAULT 0,
      reason TEXT,
      deduct_stock INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT,
      UNIQUE (company_id, return_number)
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_returns_company
      ON purchase_returns(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS purchase_return_lines (
      id TEXT PRIMARY KEY,
      return_id TEXT NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      name TEXT NOT NULL,
      qty REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_return_lines_ret
      ON purchase_return_lines(return_id, sort_order);

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      po_id TEXT REFERENCES purchase_orders(id) ON DELETE SET NULL,
      amount REAL NOT NULL DEFAULT 0,
      method TEXT NOT NULL DEFAULT 'bank',
      reference TEXT,
      paid_date TEXT,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_supplier_payments_sup
      ON supplier_payments(company_id, supplier_id, created_at DESC);
  `);
}

module.exports = { ensurePurchasingOpsSchema };
