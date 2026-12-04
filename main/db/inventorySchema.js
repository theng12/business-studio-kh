/**
 * Additive schema for the Inventory ERP module:
 *   - Multi-warehouse stock balances (`warehouse_stock`) with optional tile batch/shade lot
 *   - Unified stock movement ledger (`stock_movements`)
 *   - Inter-warehouse stock transfers (`stock_transfers` + `stock_transfer_lines`)
 *   - Stock adjustments (`stock_adjustments` + `stock_adjustment_lines`)
 */

function ensureInventorySchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS warehouse_stock (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      batch_lot TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      UNIQUE (company_id, branch_id, product_id, batch_lot)
    );
    CREATE INDEX IF NOT EXISTS idx_warehouse_stock_company
      ON warehouse_stock(company_id, branch_id);
    CREATE INDEX IF NOT EXISTS idx_warehouse_stock_product
      ON warehouse_stock(product_id);

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      product_name TEXT,
      branch_id TEXT,
      movement_type TEXT NOT NULL,
      qty_delta REAL NOT NULL DEFAULT 0,
      balance_after REAL,
      batch_lot TEXT DEFAULT '',
      ref_type TEXT,
      ref_id TEXT,
      ref_number TEXT,
      notes TEXT,
      created_at INTEGER NOT NULL,
      created_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_stock_movements_company
      ON stock_movements(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS stock_transfers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      transfer_number TEXT NOT NULL,
      from_branch_id TEXT NOT NULL,
      to_branch_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by_user_id TEXT,
      UNIQUE (company_id, transfer_number)
    );
    CREATE INDEX IF NOT EXISTS idx_stock_transfers_company
      ON stock_transfers(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS stock_transfer_lines (
      id TEXT PRIMARY KEY,
      transfer_id TEXT NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      name TEXT NOT NULL,
      batch_lot TEXT DEFAULT '',
      qty REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      adjustment_number TEXT NOT NULL,
      branch_id TEXT,
      reason TEXT NOT NULL DEFAULT 'Cycle count',
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_by_user_id TEXT,
      UNIQUE (company_id, adjustment_number)
    );
    CREATE INDEX IF NOT EXISTS idx_stock_adjustments_company
      ON stock_adjustments(company_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
      id TEXT PRIMARY KEY,
      adjustment_id TEXT NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      sku TEXT,
      name TEXT NOT NULL,
      batch_lot TEXT DEFAULT '',
      qty_delta REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
  `);
}

module.exports = { ensureInventorySchema };
