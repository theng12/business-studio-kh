/**
 * Customers CRM & Loyalty schema (additive only, no SCHEMA_VERSION bump).
 */

function ensureCustomersSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customer_groups (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      discount_pct REAL NOT NULL DEFAULT 0,
      default_credit_limit_usd REAL NOT NULL DEFAULT 0,
      default_payment_terms_days INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_customer_groups_company ON customer_groups(company_id);

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      group_id TEXT,
      credit_limit_usd REAL NOT NULL DEFAULT 0,
      payment_terms_days INTEGER NOT NULL DEFAULT 0,
      loyalty_points REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company_id);
    CREATE INDEX IF NOT EXISTS idx_customers_group ON customers(group_id);

    CREATE TABLE IF NOT EXISTS customer_loyalty_ledger (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      points_delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      ref_number TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      created_by_user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_customer ON customer_loyalty_ledger(customer_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS loyalty_settings (
      company_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      points_per_usd REAL NOT NULL DEFAULT 1,
      usd_per_point REAL NOT NULL DEFAULT 0.01,
      min_redeem_points REAL NOT NULL DEFAULT 100,
      tier_silver_points REAL NOT NULL DEFAULT 500,
      tier_gold_points REAL NOT NULL DEFAULT 2000,
      tier_vip_points REAL NOT NULL DEFAULT 5000,
      updated_at INTEGER NOT NULL
    );
  `);

  const ensureColumn = (table, col, ddl) => {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!existing.includes(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    }
  };

  ensureColumn('loyalty_settings', 'award_timing', "award_timing TEXT NOT NULL DEFAULT 'on_paid'");
  ensureColumn('loyalty_settings', 'tiers_json', 'tiers_json TEXT');
  ensureColumn('loyalty_settings', 'spend_rules_json', 'spend_rules_json TEXT');
  ensureColumn('loyalty_settings', 'multiplier_stack_mode', "multiplier_stack_mode TEXT NOT NULL DEFAULT 'multiply'");
  ensureColumn('loyalty_settings', 'expiry_enabled', 'expiry_enabled INTEGER NOT NULL DEFAULT 0');
  ensureColumn('loyalty_settings', 'expiry_days', 'expiry_days INTEGER NOT NULL DEFAULT 365');
  ensureColumn('loyalty_settings', 'renew_expiry_on_earn', 'renew_expiry_on_earn INTEGER NOT NULL DEFAULT 1');
  ensureColumn('loyalty_settings', 'show_on_invoice', 'show_on_invoice INTEGER NOT NULL DEFAULT 1');

  ensureColumn('customers', 'loyalty_expires_at', 'loyalty_expires_at INTEGER');

  ensureColumn('customer_loyalty_ledger', 'expires_at', 'expires_at INTEGER');
  ensureColumn('customer_loyalty_ledger', 'doc_id', 'doc_id TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_doc ON customer_loyalty_ledger(doc_id)');
}

module.exports = { ensureCustomersSchema };
