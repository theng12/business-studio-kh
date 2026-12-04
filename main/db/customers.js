/**
 * Customers CRM, Loyalty, AR Statements, and Executive Reports database layer.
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

function nextCustomerCode(db, companyId) {
  const rows = db.prepare("SELECT code FROM customers WHERE company_id = ? AND code LIKE 'CUS-%'").all(companyId);
  let max = 0;
  for (const r of rows) {
    const n = Number.parseInt(String(r.code || '').slice(4), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `CUS-${String(max + 1).padStart(4, '0')}`;
}

/* ─── Customer Groups ─────────────────────────────────────────────── */

function listGroups(companyId) {
  if (!companyId) return [];
  const db = getDb();
  const rows = db.prepare(`
    SELECT g.*, (SELECT COUNT(*) FROM customers c WHERE c.group_id = g.id) AS member_count
      FROM customer_groups g
     WHERE g.company_id = ?
     ORDER BY g.name ASC
  `).all(companyId);
  return rows.map((r) => ({
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    code: r.code || '',
    discountPct: Number(r.discount_pct) || 0,
    defaultCreditLimitUsd: Number(r.default_credit_limit_usd) || 0,
    defaultPaymentTermsDays: Number(r.default_payment_terms_days) || 0,
    notes: r.notes || '',
    memberCount: Number(r.member_count) || 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

function saveGroup(input) {
  const db = getDb();
  const now = Date.now();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Group name is required');
  if (input.id) {
    db.prepare(`
      UPDATE customer_groups
         SET name = ?, code = ?, discount_pct = ?, default_credit_limit_usd = ?,
             default_payment_terms_days = ?, notes = ?, updated_at = ?
       WHERE id = ?
    `).run(
      name,
      String(input.code || '').trim(),
      Number(input.discountPct) || 0,
      Number(input.defaultCreditLimitUsd) || 0,
      Number(input.defaultPaymentTermsDays) || 0,
      String(input.notes || '').trim(),
      now,
      input.id,
    );
    return listGroups(input.companyId).find((g) => g.id === input.id);
  }
  const id = newId();
  db.prepare(`
    INSERT INTO customer_groups (
      id, company_id, name, code, discount_pct, default_credit_limit_usd,
      default_payment_terms_days, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.companyId,
    name,
    String(input.code || '').trim(),
    Number(input.discountPct) || 0,
    Number(input.defaultCreditLimitUsd) || 0,
    Number(input.defaultPaymentTermsDays) || 0,
    String(input.notes || '').trim(),
    now,
    now,
  );
  return listGroups(input.companyId).find((g) => g.id === id);
}

function deleteGroup(id) {
  const db = getDb();
  db.prepare('UPDATE customers SET group_id = NULL WHERE group_id = ?').run(id);
  db.prepare('DELETE FROM customer_groups WHERE id = ?').run(id);
  return { ok: true };
}

/* ─── Customers ───────────────────────────────────────────────────── */

function mapCustomer(r) {
  if (!r) return null;
  return {
    id: r.id,
    companyId: r.company_id,
    code: r.code || '',
    name: r.name,
    phone: r.phone || '',
    email: r.email || '',
    address: r.address || '',
    taxId: r.tax_id || '',
    groupId: r.group_id || null,
    groupName: r.group_name || '',
    groupDiscountPct: Number(r.group_discount_pct) || 0,
    creditLimitUsd: Number(r.credit_limit_usd) || 0,
    paymentTermsDays: Number(r.payment_terms_days) || 0,
    loyaltyPoints: Number(r.loyalty_points) || 0,
    loyaltyExpiresAt: r.loyalty_expires_at ?? null,
    status: r.status || 'active',
    notes: r.notes || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function listCustomers(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  const where = ['c.company_id = ?'];
  const params = [companyId];
  if (opts.groupId) { where.push('c.group_id = ?'); params.push(opts.groupId); }
  if (opts.status) { where.push('c.status = ?'); params.push(opts.status); }
  if (opts.search && String(opts.search).trim()) {
    const q = `%${String(opts.search).trim().toLowerCase()}%`;
    where.push('(LOWER(c.name) LIKE ? OR LOWER(c.code) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.email) LIKE ?)');
    params.push(q, q, q, q);
  }
  const rows = db.prepare(`
    SELECT c.*, g.name AS group_name, g.discount_pct AS group_discount_pct
      FROM customers c
      LEFT JOIN customer_groups g ON g.id = c.group_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.name ASC
  `).all(...params);
  return rows.map(mapCustomer);
}

function getCustomer(id) {
  if (!id) return null;
  const db = getDb();
  const row = db.prepare(`
    SELECT c.*, g.name AS group_name, g.discount_pct AS group_discount_pct
      FROM customers c
      LEFT JOIN customer_groups g ON g.id = c.group_id
     WHERE c.id = ?
  `).get(id);
  return mapCustomer(row);
}

function saveCustomer(input) {
  const db = getDb();
  const now = Date.now();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Customer name is required');
  if (input.id) {
    db.prepare(`
      UPDATE customers
         SET code = ?, name = ?, phone = ?, email = ?, address = ?, tax_id = ?,
             group_id = ?, credit_limit_usd = ?, payment_terms_days = ?,
             status = ?, notes = ?, updated_at = ?
       WHERE id = ?
    `).run(
      String(input.code || '').trim(),
      name,
      String(input.phone || '').trim(),
      String(input.email || '').trim(),
      String(input.address || '').trim(),
      String(input.taxId || '').trim(),
      input.groupId || null,
      Number(input.creditLimitUsd) || 0,
      Number(input.paymentTermsDays) || 0,
      input.status || 'active',
      String(input.notes || '').trim(),
      now,
      input.id,
    );
    try {
      getAudit().log({
        entityType: 'customer',
        entityId: input.id,
        action: 'update',
        summary: `Updated customer ${name}`,
        companyId: input.companyId,
      });
    } catch (_) {}
    return getCustomer(input.id);
  }
  const id = newId();
  const code = String(input.code || '').trim() || nextCustomerCode(db, input.companyId);
  db.prepare(`
    INSERT INTO customers (
      id, company_id, code, name, phone, email, address, tax_id, group_id,
      credit_limit_usd, payment_terms_days, loyalty_points, status, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.companyId,
    code,
    name,
    String(input.phone || '').trim(),
    String(input.email || '').trim(),
    String(input.address || '').trim(),
    String(input.taxId || '').trim(),
    input.groupId || null,
    Number(input.creditLimitUsd) || 0,
    Number(input.paymentTermsDays) || 0,
    Number(input.loyaltyPoints) || 0,
    input.status || 'active',
    String(input.notes || '').trim(),
    now,
    now,
  );
  try {
    getAudit().log({
      entityType: 'customer',
      entityId: id,
      action: 'create',
      summary: `Created customer ${name} (${code})`,
      companyId: input.companyId,
    });
  } catch (_) {}
  return getCustomer(id);
}

function deleteCustomer(id) {
  const db = getDb();
  const existing = getCustomer(id);
  db.prepare('DELETE FROM customer_loyalty_ledger WHERE customer_id = ?').run(id);
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  if (existing) {
    try {
      getAudit().log({
        entityType: 'customer',
        entityId: id,
        action: 'delete',
        summary: `Deleted customer ${existing.name}`,
        companyId: existing.companyId,
      });
    } catch (_) {}
  }
  return { ok: true };
}

/* ─── Loyalty Settings & Points ───────────────────────────────────── */

const DEFAULT_LOYALTY_TIERS = [
  { id: 'bronze', name: 'Bronze', minPoints: 0, multiplier: 1, color: '#92400e', perks: 'Base member rate' },
  { id: 'silver', name: 'Silver', minPoints: 500, multiplier: 1.2, color: '#475569', perks: '1.2× points on every order' },
  { id: 'gold', name: 'Gold', minPoints: 2000, multiplier: 1.5, color: '#b45309', perks: '1.5× points + priority service' },
  { id: 'vip', name: 'VIP', minPoints: 5000, multiplier: 2, color: '#6d28d9', perks: '2.0× points + VIP pricing' },
];

const DEFAULT_SPEND_RULES = [
  { id: 'spend_500', minAmountUsd: 500, multiplier: 1.2, label: 'Invoice $500+' },
  { id: 'spend_1000', minAmountUsd: 1000, multiplier: 1.3, label: 'Invoice $1,000+' },
];

function normalizeTiers(tiers, legacyRow) {
  let list = Array.isArray(tiers) && tiers.length > 0 ? tiers : null;
  if (!list) {
    list = DEFAULT_LOYALTY_TIERS.map((t) => {
      if (legacyRow && t.id === 'silver' && legacyRow.tier_silver_points != null) {
        return { ...t, minPoints: Number(legacyRow.tier_silver_points) || 500 };
      }
      if (legacyRow && t.id === 'gold' && legacyRow.tier_gold_points != null) {
        return { ...t, minPoints: Number(legacyRow.tier_gold_points) || 2000 };
      }
      if (legacyRow && t.id === 'vip' && legacyRow.tier_vip_points != null) {
        return { ...t, minPoints: Number(legacyRow.tier_vip_points) || 5000 };
      }
      return t;
    });
  }
  return list
    .map((t, idx) => ({
      id: String(t?.id || `tier_${idx + 1}`).trim(),
      name: String(t?.name || `Tier ${idx + 1}`).trim() || `Tier ${idx + 1}`,
      minPoints: Math.max(0, Number(t?.minPoints) || 0),
      multiplier: Math.max(0.1, Number(t?.multiplier) || 1),
      color: String(t?.color || '#475569').trim() || '#475569',
      perks: String(t?.perks || '').trim(),
    }))
    .sort((a, b) => a.minPoints - b.minPoints);
}

function normalizeSpendRules(rules) {
  const list = Array.isArray(rules) ? rules : DEFAULT_SPEND_RULES;
  return list
    .map((r, idx) => {
      const minAmountUsd = Math.max(0, Number(r?.minAmountUsd) || 0);
      return {
        id: String(r?.id || `spend_${idx + 1}`).trim(),
        minAmountUsd,
        multiplier: Math.max(0.1, Number(r?.multiplier) || 1),
        label: String(r?.label || `Invoice $${minAmountUsd.toLocaleString()}+`).trim(),
      };
    })
    .filter((r) => r.minAmountUsd > 0)
    .sort((a, b) => a.minAmountUsd - b.minAmountUsd);
}

function parseJsonSafe(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function computeLoyaltyEarned({ invoiceTotalUsd, currentPoints = 0, settings = {} }) {
  const total = Math.max(0, Number(invoiceTotalUsd) || 0);
  const pointsPerUsd = Math.max(0, Number(settings?.pointsPerUsd ?? 1) || 0);
  const basePoints = total * pointsPerUsd;

  const tiers = normalizeTiers(settings?.tiers);
  const pts = Math.max(0, Number(currentPoints) || 0);
  let tier = tiers[0];
  for (const t of tiers) {
    if (pts >= t.minPoints) tier = t;
  }
  const tierMultiplier = Math.max(0.1, Number(tier?.multiplier) || 1);

  const spendRules = normalizeSpendRules(settings?.spendRules);
  let spendRule = null;
  for (const r of spendRules) {
    if (total >= r.minAmountUsd) spendRule = r;
  }
  const spendMultiplier = spendRule ? Math.max(0.1, Number(spendRule.multiplier) || 1) : 1;

  const stackMode = settings?.multiplierStackMode || 'multiply';
  let rawMult;
  if (stackMode === 'highest') {
    rawMult = Math.max(tierMultiplier, spendMultiplier);
  } else if (stackMode === 'add_bonus') {
    rawMult = 1 + (tierMultiplier - 1) + (spendMultiplier - 1);
  } else {
    rawMult = tierMultiplier * spendMultiplier;
  }

  const effectiveMultiplier = Math.round(rawMult * 1000) / 1000;
  const earnedPoints = Math.round(basePoints * effectiveMultiplier * 100) / 100;

  return {
    basePoints: round2(basePoints),
    tier,
    tierMultiplier,
    spendRule,
    spendMultiplier,
    effectiveMultiplier,
    earnedPoints,
  };
}

function getLoyaltySettings(companyId) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM loyalty_settings WHERE company_id = ?').get(companyId);
  if (!row) {
    return {
      companyId,
      enabled: true,
      pointsPerUsd: 1,
      usdPerPoint: 0.01,
      minRedeemPoints: 100,
      tierSilverPoints: 500,
      tierGoldPoints: 2000,
      tierVipPoints: 5000,
      awardTiming: 'on_paid',
      tiers: normalizeTiers(DEFAULT_LOYALTY_TIERS),
      spendRules: normalizeSpendRules(DEFAULT_SPEND_RULES),
      multiplierStackMode: 'multiply',
      expiryEnabled: false,
      expiryDays: 365,
      renewExpiryOnEarn: true,
      showOnInvoice: true,
    };
  }
  const parsedTiers = parseJsonSafe(row.tiers_json);
  const parsedRules = parseJsonSafe(row.spend_rules_json);
  const tiers = normalizeTiers(parsedTiers, row);
  const spendRules = row.spend_rules_json != null
    ? normalizeSpendRules(parsedRules || [])
    : normalizeSpendRules(DEFAULT_SPEND_RULES);
  return {
    companyId: row.company_id,
    enabled: Boolean(row.enabled),
    pointsPerUsd: Number(row.points_per_usd) || 0,
    usdPerPoint: Number(row.usd_per_point) || 0,
    minRedeemPoints: Number(row.min_redeem_points) || 0,
    tierSilverPoints: Number(row.tier_silver_points) || 500,
    tierGoldPoints: Number(row.tier_gold_points) || 2000,
    tierVipPoints: Number(row.tier_vip_points) || 5000,
    awardTiming: row.award_timing === 'on_invoice' ? 'on_invoice' : 'on_paid',
    tiers,
    spendRules,
    multiplierStackMode: ['multiply', 'highest', 'add_bonus'].includes(row.multiplier_stack_mode)
      ? row.multiplier_stack_mode
      : 'multiply',
    expiryEnabled: Boolean(row.expiry_enabled),
    expiryDays: Math.max(1, Number(row.expiry_days) || 365),
    renewExpiryOnEarn: row.renew_expiry_on_earn == null ? true : Boolean(row.renew_expiry_on_earn),
    showOnInvoice: row.show_on_invoice == null ? true : Boolean(row.show_on_invoice),
    updatedAt: row.updated_at,
  };
}

function saveLoyaltySettings(input) {
  const db = getDb();
  const now = Date.now();
  const tiers = normalizeTiers(input.tiers);
  const spendRules = normalizeSpendRules(input.spendRules);
  const findTierPoints = (id, fallback) => {
    const match = tiers.find((t) => t.id === id || t.name.toLowerCase() === id);
    return match ? match.minPoints : fallback;
  };
  const silverPts = input.tierSilverPoints != null ? Number(input.tierSilverPoints) : findTierPoints('silver', 500);
  const goldPts = input.tierGoldPoints != null ? Number(input.tierGoldPoints) : findTierPoints('gold', 2000);
  const vipPts = input.tierVipPoints != null ? Number(input.tierVipPoints) : findTierPoints('vip', 5000);
  const awardTiming = input.awardTiming === 'on_invoice' ? 'on_invoice' : 'on_paid';
  const stackMode = ['multiply', 'highest', 'add_bonus'].includes(input.multiplierStackMode)
    ? input.multiplierStackMode
    : 'multiply';
  const expiryEnabled = input.expiryEnabled ? 1 : 0;
  const expiryDays = Math.max(1, Math.round(Number(input.expiryDays) || 365));
  const renewExpiryOnEarn = input.renewExpiryOnEarn === false ? 0 : 1;
  const showOnInvoice = input.showOnInvoice === false ? 0 : 1;

  db.prepare(`
    INSERT INTO loyalty_settings (
      company_id, enabled, points_per_usd, usd_per_point, min_redeem_points,
      tier_silver_points, tier_gold_points, tier_vip_points,
      award_timing, tiers_json, spend_rules_json, multiplier_stack_mode,
      expiry_enabled, expiry_days, renew_expiry_on_earn, show_on_invoice, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_id) DO UPDATE SET
      enabled = excluded.enabled,
      points_per_usd = excluded.points_per_usd,
      usd_per_point = excluded.usd_per_point,
      min_redeem_points = excluded.min_redeem_points,
      tier_silver_points = excluded.tier_silver_points,
      tier_gold_points = excluded.tier_gold_points,
      tier_vip_points = excluded.tier_vip_points,
      award_timing = excluded.award_timing,
      tiers_json = excluded.tiers_json,
      spend_rules_json = excluded.spend_rules_json,
      multiplier_stack_mode = excluded.multiplier_stack_mode,
      expiry_enabled = excluded.expiry_enabled,
      expiry_days = excluded.expiry_days,
      renew_expiry_on_earn = excluded.renew_expiry_on_earn,
      show_on_invoice = excluded.show_on_invoice,
      updated_at = excluded.updated_at
  `).run(
    input.companyId,
    input.enabled ? 1 : 0,
    Number(input.pointsPerUsd) || 0,
    Number(input.usdPerPoint) || 0,
    Number(input.minRedeemPoints) || 0,
    silverPts,
    goldPts,
    vipPts,
    awardTiming,
    JSON.stringify(tiers),
    JSON.stringify(spendRules),
    stackMode,
    expiryEnabled,
    expiryDays,
    renewExpiryOnEarn,
    showOnInvoice,
    now,
  );
  return getLoyaltySettings(input.companyId);
}

function adjustLoyaltyPoints({ companyId, customerId, pointsDelta, reason = '', refNumber = '', docId = null }) {
  const db = getDb();
  const delta = Number(pointsDelta) || 0;
  if (!delta) throw new Error('Points adjustment cannot be zero');
  const cust = getCustomer(customerId);
  if (!cust) throw new Error('Customer not found');
  const effectiveCompanyId = companyId || cust.companyId;
  const settings = getLoyaltySettings(effectiveCompanyId);
  const now = Date.now();
  const dayMs = 86400000;

  let baseBalance = cust.loyaltyPoints;
  let nextExpiresAt = cust.loyaltyExpiresAt ?? null;

  const tx = db.transaction(() => {
    // Expire stale points before crediting or debiting if expiry is active and passed.
    if (settings.expiryEnabled && nextExpiresAt && nextExpiresAt < now && baseBalance > 0) {
      db.prepare(`
        INSERT INTO customer_loyalty_ledger (
          id, company_id, customer_id, points_delta, balance_after, reason, ref_number, expires_at, doc_id, created_at, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(newId(), effectiveCompanyId, customerId, -baseBalance, 0, 'Points expired', '', nextExpiresAt, null, now, getCallerUserId());
      baseBalance = 0;
      nextExpiresAt = null;
    }

    if (delta > 0 && settings.expiryEnabled && settings.expiryDays > 0) {
      if (settings.renewExpiryOnEarn || !nextExpiresAt || nextExpiresAt < now) {
        nextExpiresAt = now + settings.expiryDays * dayMs;
      }
    }

    const nextBal = Math.max(0, round2(baseBalance + delta));
    db.prepare('UPDATE customers SET loyalty_points = ?, loyalty_expires_at = ?, updated_at = ? WHERE id = ?')
      .run(nextBal, nextExpiresAt, now, customerId);
    db.prepare(`
      INSERT INTO customer_loyalty_ledger (
        id, company_id, customer_id, points_delta, balance_after, reason, ref_number, expires_at, doc_id, created_at, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(newId(), effectiveCompanyId, customerId, delta, nextBal, String(reason).trim(), String(refNumber).trim(), delta > 0 ? nextExpiresAt : null, docId || null, now, getCallerUserId());
  });
  tx();
  return getCustomer(customerId);
}

function awardLoyaltyForDocument(dbOrNull, doc) {
  if (!doc || !doc.id || !doc.companyId || !doc.customerId) return null;
  if (doc.docType !== 'invoice' && doc.docType !== 'pos') return null;
  if (doc.status === 'void' || doc.status === 'cancelled') return null;
  const totalUsd = Number(doc.grandTotal) || 0;
  if (totalUsd <= 0) return null;

  const db = dbOrNull || getDb();
  const settings = getLoyaltySettings(doc.companyId);
  if (!settings.enabled || settings.pointsPerUsd <= 0) return null;

  if (settings.awardTiming === 'on_paid' && doc.status !== 'paid') {
    return null;
  }

  // Idempotent guard: never award positive loyalty points twice for the same document.
  const already = db.prepare(
    'SELECT id FROM customer_loyalty_ledger WHERE doc_id = ? AND points_delta > 0 LIMIT 1',
  ).get(doc.id);
  if (already) return null;

  const cust = getCustomer(doc.customerId);
  if (!cust) return null;

  const now = Date.now();
  const isExpired = Boolean(settings.expiryEnabled && cust.loyaltyExpiresAt && cust.loyaltyExpiresAt < now);
  const activePoints = isExpired ? 0 : cust.loyaltyPoints;

  const calc = computeLoyaltyEarned({
    invoiceTotalUsd: totalUsd,
    currentPoints: activePoints,
    settings,
  });
  if (calc.earnedPoints <= 0) return null;

  const parts = [`Earned from ${doc.docNumber || doc.docType}`];
  if (calc.tier?.name) parts.push(`${calc.tier.name} (${calc.tierMultiplier}×)`);
  if (calc.spendRule) parts.push(`${calc.spendRule.label} (${calc.spendMultiplier}×)`);
  if (calc.effectiveMultiplier > 1) parts.push(`Total ${calc.effectiveMultiplier}×`);

  return adjustLoyaltyPoints({
    companyId: doc.companyId,
    customerId: doc.customerId,
    pointsDelta: calc.earnedPoints,
    reason: parts.join(' · '),
    refNumber: doc.docNumber || '',
    docId: doc.id,
  });
}

function listLoyaltyLedger(companyId, customerId) {
  const db = getDb();
  const where = ['l.company_id = ?'];
  const params = [companyId];
  if (customerId) { where.push('l.customer_id = ?'); params.push(customerId); }
  return db.prepare(`
    SELECT l.*, c.name AS customer_name, c.code AS customer_code
      FROM customer_loyalty_ledger l
      LEFT JOIN customers c ON c.id = l.customer_id
     WHERE ${where.join(' AND ')}
     ORDER BY l.created_at DESC
     LIMIT 200
  `).all(...params).map((r) => ({
    id: r.id,
    customerId: r.customer_id,
    customerName: r.customer_name || 'Customer',
    customerCode: r.customer_code || '',
    pointsDelta: Number(r.points_delta) || 0,
    balanceAfter: Number(r.balance_after) || 0,
    reason: r.reason || '',
    refNumber: r.ref_number || '',
    expiresAt: r.expires_at ?? null,
    docId: r.doc_id ?? null,
    createdAt: r.created_at,
  }));
}

/* ─── AR Customer Statements & Customer Overview ──────────────────── */

function getCustomerStatements(companyId) {
  if (!companyId) return [];
  const db = getDb();
  const customers = listCustomers(companyId);
  const docs = db.prepare(`
    SELECT id, doc_type, doc_number, status, customer_name, customer_phone,
           grand_total AS total_usd, paid_total AS paid_usd, valid_until AS due_date, created_at
      FROM sales_documents
     WHERE company_id = ? AND doc_type IN ('pos', 'invoice', 'return') AND status != 'void'
  `).all(companyId);

  const today = new Date().toISOString().slice(0, 10);
  const byName = new Map();
  const byPhone = new Map();

  const statsMap = new Map();
  for (const c of customers) {
    const rec = {
      customerId: c.id,
      code: c.code,
      name: c.name,
      phone: c.phone,
      groupName: c.groupName,
      creditLimitUsd: c.creditLimitUsd,
      paymentTermsDays: c.paymentTermsDays,
      loyaltyPoints: c.loyaltyPoints,
      docCount: 0,
      billedUsd: 0,
      returnedUsd: 0,
      paidUsd: 0,
      balanceDueUsd: 0,
      overdueUsd: 0,
      lastOrderAt: null,
    };
    statsMap.set(c.id, rec);
    if (c.name) byName.set(c.name.trim().toLowerCase(), rec);
    if (c.phone) byPhone.set(c.phone.replace(/\s+/g, ''), rec);
  }

  for (const d of docs) {
    const keyName = String(d.customer_name || '').trim().toLowerCase();
    const keyPhone = String(d.customer_phone || '').replace(/\s+/g, '');
    let rec = (keyPhone && byPhone.get(keyPhone)) || (keyName && byName.get(keyName));
    if (!rec) {
      const syntheticKey = `walkin:${keyName || keyPhone || 'walk-in'}`;
      rec = statsMap.get(syntheticKey);
      if (!rec) {
        rec = {
          customerId: null,
          code: 'WALK-IN',
          name: d.customer_name || 'Walk-in Customer',
          phone: d.customer_phone || '',
          groupName: '',
          creditLimitUsd: 0,
          paymentTermsDays: 0,
          loyaltyPoints: 0,
          docCount: 0,
          billedUsd: 0,
          returnedUsd: 0,
          paidUsd: 0,
          balanceDueUsd: 0,
          overdueUsd: 0,
          lastOrderAt: null,
        };
        statsMap.set(syntheticKey, rec);
      }
    }
    rec.docCount += 1;
    if (!rec.lastOrderAt || d.created_at > rec.lastOrderAt) rec.lastOrderAt = d.created_at;
    const total = Number(d.total_usd) || 0;
    const paid = Number(d.paid_usd) || 0;
    if (d.doc_type === 'return') {
      rec.returnedUsd = round2(rec.returnedUsd + total);
    } else {
      rec.billedUsd = round2(rec.billedUsd + total);
      rec.paidUsd = round2(rec.paidUsd + paid);
      const due = Math.max(0, round2(total - paid));
      rec.balanceDueUsd = round2(rec.balanceDueUsd + due);
      if (due > 0 && d.due_date && String(d.due_date) < today) {
        rec.overdueUsd = round2(rec.overdueUsd + due);
      }
    }
  }

  return Array.from(statsMap.values())
    .map((r) => ({
      ...r,
      creditUtilizationPct: r.creditLimitUsd > 0 ? Math.round((r.balanceDueUsd / r.creditLimitUsd) * 100) : null,
      overCreditLimit: r.creditLimitUsd > 0 && r.balanceDueUsd > r.creditLimitUsd,
    }))
    .sort((a, b) => b.balanceDueUsd - a.balanceDueUsd || b.billedUsd - a.billedUsd);
}

function getCustomerLedger(companyId, customerId) {
  if (!companyId || !customerId) return [];
  const db = getDb();
  const cust = getCustomer(customerId);
  if (!cust) return [];
  const nameKey = cust.name.trim().toLowerCase();
  const phoneKey = cust.phone.replace(/\s+/g, '');
  const docs = db.prepare(`
    SELECT id, doc_type, doc_number, status, customer_name, customer_phone,
           grand_total AS total_usd, paid_total AS paid_usd, valid_until AS due_date, created_at
      FROM sales_documents
     WHERE company_id = ? AND doc_type IN ('pos', 'invoice', 'return') AND status != 'void'
     ORDER BY created_at DESC
  `).all(companyId);
  return docs
    .filter((d) => {
      const dn = String(d.customer_name || '').trim().toLowerCase();
      const dp = String(d.customer_phone || '').replace(/\s+/g, '');
      return (nameKey && dn === nameKey) || (phoneKey && dp === phoneKey);
    })
    .map((d) => ({
      id: d.id,
      docType: d.doc_type,
      docNumber: d.doc_number,
      status: d.status,
      totalUsd: Number(d.total_usd) || 0,
      paidUsd: Number(d.paid_usd) || 0,
      balanceDueUsd: d.doc_type === 'return' ? 0 : Math.max(0, round2((Number(d.total_usd) || 0) - (Number(d.paid_usd) || 0))),
      dueDate: d.due_date || null,
      createdAt: d.created_at,
    }));
}

function getCustomerOverview(companyId) {
  if (!companyId) return null;
  const customers = listCustomers(companyId);
  const groups = listGroups(companyId);
  const statements = getCustomerStatements(companyId);

  const totalCustomers = customers.length;
  const activeCustomers = customers.filter((c) => c.status === 'active').length;
  const totalLoyaltyPoints = round2(customers.reduce((s, c) => s + c.loyaltyPoints, 0));
  const totalReceivableUsd = round2(statements.reduce((s, r) => s + r.balanceDueUsd, 0));
  const totalOverdueUsd = round2(statements.reduce((s, r) => s + r.overdueUsd, 0));
  const totalBilledUsd = round2(statements.reduce((s, r) => s + r.billedUsd, 0));
  const overLimitCount = statements.filter((r) => r.overCreditLimit).length;

  const topCustomers = [...statements]
    .sort((a, b) => b.billedUsd - a.billedUsd)
    .slice(0, 8);

  return {
    totalCustomers,
    activeCustomers,
    groupCount: groups.length,
    totalLoyaltyPoints,
    totalReceivableUsd,
    totalOverdueUsd,
    totalBilledUsd,
    overLimitCount,
    topCustomers,
    groups: groups.map((g) => ({ id: g.id, name: g.name, discountPct: g.discountPct, memberCount: g.memberCount })),
  };
}

/* ─── Executive Reports Hub ───────────────────────────────────────── */

function getExecutiveReports(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  const days = Math.max(1, Number(opts.days) || 30);
  const now = Date.now();
  const since = now - days * 86_400_000;

  // 1. Stock Aging & Dead Stock
  const products = db.prepare(`
    SELECT p.id, p.sku, p.name, p.stock_qty, p.price_retail, p.price_wholesale,
           c.name AS category_name, b.name AS brand_name,
           COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0) AS unit_cost
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
     WHERE p.company_id = ?
  `).all(companyId);

  const lastSaleMap = new Map();
  for (const r of db.prepare(`
    SELECT l.product_id, MAX(d.created_at) AS last_at
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND l.product_id IS NOT NULL
     GROUP BY l.product_id
  `).all(companyId)) {
    lastSaleMap.set(r.product_id, Number(r.last_at));
  }

  const agingBuckets = {
    active30: { label: '0–30 days', skuCount: 0, qty: 0, valueUsd: 0 },
    slow60: { label: '31–60 days', skuCount: 0, qty: 0, valueUsd: 0 },
    aging90: { label: '61–90 days', skuCount: 0, qty: 0, valueUsd: 0 },
    dead90Plus: { label: '90+ days / Never sold', skuCount: 0, qty: 0, valueUsd: 0 },
  };
  const deadStockItems = [];

  // 2. Inventory Valuation accumulators
  let valSkus = 0;
  let valQty = 0;
  let valCost = 0;
  let valRetail = 0;
  const catMap = new Map();
  const brandMap = new Map();

  for (const p of products) {
    const qty = Number(p.stock_qty) || 0;
    const cost = Number(p.unit_cost) || 0;
    const retail = Number(p.price_retail) || 0;
    const costVal = qty * cost;
    const retailVal = qty * retail;

    valSkus += 1;
    valQty += qty;
    valCost += costVal;
    valRetail += retailVal;

    const cat = p.category_name || 'Uncategorized';
    const cRec = catMap.get(cat) || { name: cat, skuCount: 0, qty: 0, costValueUsd: 0, retailValueUsd: 0 };
    cRec.skuCount += 1;
    cRec.qty += qty;
    cRec.costValueUsd += costVal;
    cRec.retailValueUsd += retailVal;
    catMap.set(cat, cRec);

    const br = p.brand_name || 'Unassigned';
    const bRec = brandMap.get(br) || { name: br, skuCount: 0, qty: 0, costValueUsd: 0, retailValueUsd: 0 };
    bRec.skuCount += 1;
    bRec.qty += qty;
    bRec.costValueUsd += costVal;
    bRec.retailValueUsd += retailVal;
    brandMap.set(br, bRec);

    if (qty > 0) {
      const lastAt = lastSaleMap.get(p.id) || null;
      const daysSince = lastAt ? Math.floor((now - lastAt) / 86_400_000) : null;
      let bucket = agingBuckets.dead90Plus;
      if (daysSince != null && daysSince <= 30) bucket = agingBuckets.active30;
      else if (daysSince != null && daysSince <= 60) bucket = agingBuckets.slow60;
      else if (daysSince != null && daysSince <= 90) bucket = agingBuckets.aging90;
      bucket.skuCount += 1;
      bucket.qty += qty;
      bucket.valueUsd = round2(bucket.valueUsd + costVal);
      if (daysSince == null || daysSince > 90) {
        deadStockItems.push({
          id: p.id,
          sku: p.sku,
          name: p.name || p.sku,
          categoryName: cat,
          qty,
          costValueUsd: round2(costVal),
          daysSinceLastSale: daysSince,
        });
      }
    }
  }
  deadStockItems.sort((a, b) => b.costValueUsd - a.costValueUsd);

  // 3. COGS & Gross Margin P&L
  const salesRows = db.prepare(`
    SELECT doc_type, COALESCE(SUM(grand_total), 0) AS total_usd, COUNT(*) AS cnt
      FROM sales_documents
     WHERE company_id = ? AND status != 'void' AND created_at >= ?
       AND doc_type IN ('pos', 'invoice', 'return')
     GROUP BY doc_type
  `).all(companyId, since);
  let grossRevenueUsd = 0;
  let returnsUsd = 0;
  let orderCount = 0;
  for (const r of salesRows) {
    if (r.doc_type === 'return') returnsUsd += Number(r.total_usd) || 0;
    else {
      grossRevenueUsd += Number(r.total_usd) || 0;
      orderCount += Number(r.cnt) || 0;
    }
  }
  const netRevenueUsd = round2(grossRevenueUsd - returnsUsd);

  const cogsRow = db.prepare(`
    SELECT COALESCE(SUM(l.qty * COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0)), 0) AS cogs
      FROM sales_document_lines l
      JOIN sales_documents d ON d.id = l.document_id
      LEFT JOIN products p ON p.id = l.product_id
      LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
     WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void' AND d.created_at >= ?
  `).get(companyId, since);
  const cogsUsd = round2(cogsRow?.cogs || 0);
  const grossProfitUsd = round2(netRevenueUsd - cogsUsd);
  const grossMarginPct = netRevenueUsd > 0 ? round2((grossProfitUsd / netRevenueUsd) * 100) : 0;

  let expensesUsd = 0;
  try {
    const sinceDate = new Date(since).toISOString().slice(0, 10);
    const expRow = db.prepare(`
      SELECT COALESCE(SUM(amount_usd), 0) AS total
        FROM finance_expenses
       WHERE company_id = ? AND status != 'void' AND expense_date >= ?
    `).get(companyId, sinceDate);
    expensesUsd = round2(expRow?.total || 0);
  } catch (_) {}
  const netProfitUsd = round2(grossProfitUsd - expensesUsd);

  // 4. Supplier & Purchase Analysis
  const suppliers = db.prepare('SELECT id, name, country FROM suppliers WHERE company_id = ? ORDER BY name ASC').all(companyId);
  const poAgg = new Map();
  for (const r of db.prepare(`
    SELECT po.supplier_id, COUNT(DISTINCT po.id) AS po_count,
           COALESCE(SUM(l.qty * COALESCE(l.unit_price_usd_at_po, 0)), 0) AS total_usd
      FROM purchase_orders po
      LEFT JOIN po_lines l ON l.po_id = po.id
     WHERE po.company_id = ? AND po.status != 'cancelled'
     GROUP BY po.supplier_id
  `).all(companyId)) {
    poAgg.set(r.supplier_id, { poCount: Number(r.po_count) || 0, orderedUsd: round2(r.total_usd) });
  }
  const payAgg = new Map();
  try {
    for (const r of db.prepare(`
      SELECT supplier_id, COALESCE(SUM(amount_usd), 0) AS paid_usd
        FROM supplier_payments
       WHERE company_id = ?
       GROUP BY supplier_id
    `).all(companyId)) {
      payAgg.set(r.supplier_id, round2(r.paid_usd));
    }
  } catch (_) {}

  const supplierRows = suppliers.map((s) => {
    const po = poAgg.get(s.id) || { poCount: 0, orderedUsd: 0 };
    const paidUsd = payAgg.get(s.id) || 0;
    const balanceUsd = Math.max(0, round2(po.orderedUsd - paidUsd));
    return {
      supplierId: s.id,
      name: s.name,
      country: s.country || '',
      poCount: po.poCount,
      orderedUsd: po.orderedUsd,
      paidUsd,
      balanceUsd,
      avgOrderUsd: po.poCount > 0 ? round2(po.orderedUsd / po.poCount) : 0,
    };
  }).sort((a, b) => b.orderedUsd - a.orderedUsd);

  // 5. Credit Exposure & AR Aging
  const statements = getCustomerStatements(companyId);
  const unpaidDocs = db.prepare(`
    SELECT doc_number, customer_name, grand_total AS total_usd, paid_total AS paid_usd, valid_until AS due_date, created_at
      FROM sales_documents
     WHERE company_id = ? AND doc_type IN ('pos', 'invoice') AND status != 'void' AND (grand_total - paid_total) > 0.01
  `).all(companyId);

  const arBuckets = { current: 0, d1_30: 0, d31_60: 0, d60Plus: 0 };
  const todayMs = Date.now();
  for (const d of unpaidDocs) {
    const dueAmt = Math.max(0, round2((Number(d.total_usd) || 0) - (Number(d.paid_usd) || 0)));
    const refMs = d.due_date ? Date.parse(d.due_date) : d.created_at;
    const overdueDays = Number.isFinite(refMs) ? Math.floor((todayMs - refMs) / 86_400_000) : 0;
    if (overdueDays <= 0) arBuckets.current = round2(arBuckets.current + dueAmt);
    else if (overdueDays <= 30) arBuckets.d1_30 = round2(arBuckets.d1_30 + dueAmt);
    else if (overdueDays <= 60) arBuckets.d31_60 = round2(arBuckets.d31_60 + dueAmt);
    else arBuckets.d60Plus = round2(arBuckets.d60Plus + dueAmt);
  }

  return {
    days,
    stockAging: {
      buckets: Object.values(agingBuckets),
      deadStockCount: deadStockItems.length,
      deadStockValueUsd: round2(deadStockItems.reduce((s, i) => s + i.costValueUsd, 0)),
      topDeadStock: deadStockItems.slice(0, 30),
    },
    cogsPnl: {
      orderCount,
      grossRevenueUsd: round2(grossRevenueUsd),
      returnsUsd: round2(returnsUsd),
      netRevenueUsd,
      cogsUsd,
      grossProfitUsd,
      grossMarginPct,
      expensesUsd,
      netProfitUsd,
    },
    inventoryValuation: {
      skuCount: valSkus,
      totalQty: round2(valQty),
      totalCostValueUsd: round2(valCost),
      totalRetailValueUsd: round2(valRetail),
      potentialGrossProfitUsd: round2(valRetail - valCost),
      byCategory: Array.from(catMap.values())
        .map((c) => ({ ...c, costValueUsd: round2(c.costValueUsd), retailValueUsd: round2(c.retailValueUsd) }))
        .sort((a, b) => b.costValueUsd - a.costValueUsd),
      byBrand: Array.from(brandMap.values())
        .map((b) => ({ ...b, costValueUsd: round2(b.costValueUsd), retailValueUsd: round2(b.retailValueUsd) }))
        .sort((a, b) => b.costValueUsd - a.costValueUsd),
    },
    supplierAnalysis: {
      supplierCount: supplierRows.length,
      totalOrderedUsd: round2(supplierRows.reduce((s, r) => s + r.orderedUsd, 0)),
      totalPaidUsd: round2(supplierRows.reduce((s, r) => s + r.paidUsd, 0)),
      totalPayableUsd: round2(supplierRows.reduce((s, r) => s + r.balanceUsd, 0)),
      suppliers: supplierRows,
    },
    creditExposure: {
      totalReceivableUsd: round2(arBuckets.current + arBuckets.d1_30 + arBuckets.d31_60 + arBuckets.d60Plus),
      buckets: arBuckets,
      customers: statements.filter((s) => s.balanceDueUsd > 0 || s.creditLimitUsd > 0),
    },
  };
}

module.exports = {
  listGroups,
  saveGroup,
  deleteGroup,
  listCustomers,
  getCustomer,
  saveCustomer,
  deleteCustomer,
  getLoyaltySettings,
  saveLoyaltySettings,
  adjustLoyaltyPoints,
  listLoyaltyLedger,
  computeLoyaltyEarned,
  awardLoyaltyForDocument,
  getCustomerStatements,
  getCustomerLedger,
  getCustomerOverview,
  getExecutiveReports,
};
