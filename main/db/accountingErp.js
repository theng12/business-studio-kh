/**
 * Accounting & Finance ERP Statements + Cambodia 10% VAT + People (HR) Overview.
 * Builds directly on top of the double-entry core in `main/db/ledger.js`.
 */
const crypto = require('node:crypto');
const { getDb } = require('./index');
const ledger = require('./ledger');
const { getCallerUserId } = require('./_util');

function newId() { return crypto.randomUUID(); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function toUsd(minor) { return round2((Number(minor) || 0) / 100); }
function toMinor(usd) { return Math.round((Number(usd) || 0) * 100); }

const VALID_TYPES = ['asset', 'contra_asset', 'liability', 'equity', 'income', 'expense'];

/* ─── Chart of Accounts ───────────────────────────────────────────── */

function listChartOfAccounts(companyId) {
  if (!companyId) return [];
  const db = getDb();
  ledger.ensureChart(companyId);
  const rows = db.prepare(`
    SELECT a.*,
           COALESCE((SELECT SUM(l.debit_minor) FROM journal_lines l WHERE l.account_id = a.id), 0) AS debit_minor,
           COALESCE((SELECT SUM(l.credit_minor) FROM journal_lines l WHERE l.account_id = a.id), 0) AS credit_minor
      FROM gl_accounts a
     WHERE a.company_id = ?
     ORDER BY a.code COLLATE NOCASE ASC
  `).all(companyId);

  return rows.map((r) => {
    const debitUsd = toUsd(r.debit_minor);
    const creditUsd = toUsd(r.credit_minor);
    const isDebitNormal = r.normal_balance === 'debit';
    const balanceUsd = round2(isDebitNormal ? debitUsd - creditUsd : creditUsd - debitUsd);
    return {
      id: r.id,
      companyId: r.company_id,
      code: r.code,
      nameEn: r.name_en,
      nameKm: r.name_km || '',
      type: r.type,
      normalBalance: r.normal_balance,
      systemKey: r.system_key || null,
      isPostable: Boolean(r.is_postable),
      archived: Boolean(r.archived_at),
      debitUsd,
      creditUsd,
      balanceUsd,
    };
  });
}

function createAccount(companyId, input = {}) {
  if (!companyId) throw new Error('Company is required');
  const code = String(input.code || '').trim();
  const nameEn = String(input.nameEn || '').trim();
  const nameKm = String(input.nameKm || '').trim() || null;
  const type = String(input.type || '').trim();
  if (!code) throw new Error('Account code is required');
  if (!nameEn) throw new Error('Account name is required');
  if (!VALID_TYPES.includes(type)) throw new Error(`Invalid account type: ${type}`);

  const db = getDb();
  const normalBalance = ['asset', 'expense'].includes(type) ? 'debit' : 'credit';
  const id = newId();
  const now = Date.now();
  db.prepare(`
    INSERT INTO gl_accounts (
      id, company_id, code, name_en, name_km, type, normal_balance,
      is_postable, created_at, updated_at, updated_by_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(id, companyId, code, nameEn, nameKm, type, normalBalance, now, now, getCallerUserId());

  return listChartOfAccounts(companyId).find((a) => a.id === id);
}

/* ─── Journal Entries ─────────────────────────────────────────────── */

function listJournals(companyId, opts = {}) {
  if (!companyId) return [];
  const db = getDb();
  const where = ['e.company_id = ?'];
  const params = [companyId];
  if (opts.period) { where.push('e.period = ?'); params.push(opts.period); }
  if (opts.sourceKind) { where.push('e.source_kind = ?'); params.push(opts.sourceKind); }
  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 100));

  const entries = db.prepare(`
    SELECT e.*
      FROM journal_entries e
     WHERE ${where.join(' AND ')}
     ORDER BY e.entry_date DESC, e.created_at DESC
     LIMIT ?
  `).all(...params, limit);

  if (entries.length === 0) return [];
  const lineStmt = db.prepare(`
    SELECT l.*, a.code AS account_code, a.name_en AS account_name
      FROM journal_lines l
      JOIN gl_accounts a ON a.id = l.account_id
     WHERE l.entry_id = ?
     ORDER BY l.line_no ASC
  `);

  return entries.map((e) => ({
    id: e.id,
    entryNo: e.entry_no,
    entryDate: e.entry_date,
    period: e.period,
    sourceKind: e.source_kind,
    memo: e.memo || '',
    totalUsd: toUsd(e.total_minor),
    fxKhrPerUsd: Number(e.fx_khr_per_usd) || 4000,
    reversedByEntryId: e.reversed_by_entry_id || null,
    reversesEntryId: e.reverses_entry_id || null,
    createdAt: e.created_at,
    lines: lineStmt.all(e.id).map((l) => ({
      id: l.id,
      accountId: l.account_id,
      accountCode: l.account_code,
      accountName: l.account_name,
      debitUsd: toUsd(l.debit_minor),
      creditUsd: toUsd(l.credit_minor),
      memo: l.memo || '',
    })),
  }));
}

function postManualJournal(companyId, input = {}) {
  if (!companyId) throw new Error('Company is required');
  const entryDate = String(input.entryDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const memo = String(input.memo || '').trim() || 'Manual journal entry';
  const rawLines = Array.isArray(input.lines) ? input.lines : [];
  if (rawLines.length < 2) throw new Error('A journal entry requires at least 2 lines');

  const lines = rawLines.map((l) => ({
    accountId: l.accountId,
    debitMinor: toMinor(l.debitUsd || 0),
    creditMinor: toMinor(l.creditUsd || 0),
    lineRole: 'manual',
    memo: String(l.memo || '').trim() || undefined,
  }));

  const res = ledger.post({
    companyId,
    entryDate,
    sourceKind: 'manual',
    idempotencyKey: `manual:${newId()}`,
    memo,
    lines,
  });
  return res;
}

function reverseJournal(entryId, reason) {
  return ledger.reverse(entryId, String(reason || 'Manual reversal').trim());
}

/* ─── Financial Statements (Trial Balance, P&L, Balance Sheet) ────── */

function getFinancialStatements(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  ledger.ensureChart(companyId);

  const today = new Date().toISOString().slice(0, 10);
  const defaultFrom = `${today.slice(0, 4)}-01-01`;
  const from = String(opts.from || defaultFrom).slice(0, 10);
  const to = String(opts.to || today).slice(0, 10);

  // 1. Trial Balance from posted GL lines up to `to`
  const glRows = db.prepare(`
    SELECT a.id, a.code, a.name_en, a.type, a.normal_balance,
           COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.debit_minor ELSE 0 END), 0) AS debit_minor,
           COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.credit_minor ELSE 0 END), 0) AS credit_minor,
           COALESCE(SUM(CASE WHEN e.entry_date >= ? AND e.entry_date <= ? THEN l.debit_minor ELSE 0 END), 0) AS period_debit_minor,
           COALESCE(SUM(CASE WHEN e.entry_date >= ? AND e.entry_date <= ? THEN l.credit_minor ELSE 0 END), 0) AS period_credit_minor
      FROM gl_accounts a
      LEFT JOIN journal_lines l ON l.account_id = a.id
      LEFT JOIN journal_entries e ON e.id = l.entry_id
     WHERE a.company_id = ?
     GROUP BY a.id
     ORDER BY a.code COLLATE NOCASE ASC
  `).all(to, to, from, to, from, to, companyId);

  const trialBalanceRows = [];
  let tbTotalDebits = 0;
  let tbTotalCredits = 0;

  const plIncomeRows = [];
  const plExpenseRows = [];
  const bsAssets = [];
  const bsLiabilities = [];
  const bsEquity = [];

  for (const r of glRows) {
    const dr = toUsd(r.debit_minor);
    const cr = toUsd(r.credit_minor);
    const pDr = toUsd(r.period_debit_minor);
    const pCr = toUsd(r.period_credit_minor);
    const netDr = round2(dr - cr);

    if (dr !== 0 || cr !== 0) {
      const endingDebit = netDr > 0 ? netDr : 0;
      const endingCredit = netDr < 0 ? Math.abs(netDr) : 0;
      tbTotalDebits = round2(tbTotalDebits + endingDebit);
      tbTotalCredits = round2(tbTotalCredits + endingCredit);
      trialBalanceRows.push({
        id: r.id,
        code: r.code,
        nameEn: r.name_en,
        type: r.type,
        debitUsd: dr,
        creditUsd: cr,
        endingDebitUsd: endingDebit,
        endingCreditUsd: endingCredit,
      });
    }

    if (r.type === 'income' && (pCr - pDr) !== 0) {
      plIncomeRows.push({ code: r.code, name: r.name_en, amountUsd: round2(pCr - pDr) });
    } else if (r.type === 'expense' && (pDr - pCr) !== 0) {
      plExpenseRows.push({ code: r.code, name: r.name_en, amountUsd: round2(pDr - pCr) });
    } else if ((r.type === 'asset' || r.type === 'contra_asset') && netDr !== 0) {
      bsAssets.push({ code: r.code, name: r.name_en, amountUsd: netDr });
    } else if (r.type === 'liability' && (cr - dr) !== 0) {
      bsLiabilities.push({ code: r.code, name: r.name_en, amountUsd: round2(cr - dr) });
    } else if (r.type === 'equity' && (cr - dr) !== 0) {
      bsEquity.push({ code: r.code, name: r.name_en, amountUsd: round2(cr - dr) });
    }
  }

  // Operational ERP figures in period [from, to] (so P&L & Balance Sheet reflect live Sales/Inventory/AR/AP)
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T23:59:59.999Z`);
  let salesRevenueUsd = 0;
  let salesReturnsUsd = 0;
  let cogsUsd = 0;
  try {
    const sRows = db.prepare(`
      SELECT doc_type, COALESCE(SUM(grand_total), 0) AS total
        FROM sales_documents
       WHERE company_id = ? AND status != 'void' AND created_at >= ? AND created_at <= ?
         AND doc_type IN ('pos', 'invoice', 'return')
       GROUP BY doc_type
    `).all(companyId, fromMs, toMs);
    for (const s of sRows) {
      if (s.doc_type === 'return') salesReturnsUsd = round2(salesReturnsUsd + Number(s.total || 0));
      else salesRevenueUsd = round2(salesRevenueUsd + Number(s.total || 0));
    }
    const cogsRow = db.prepare(`
      SELECT COALESCE(SUM(l.qty * COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0)), 0) AS cogs
        FROM sales_document_lines l
        JOIN sales_documents d ON d.id = l.document_id
        LEFT JOIN products p ON p.id = l.product_id
        LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
       WHERE d.company_id = ? AND d.doc_type IN ('pos', 'invoice') AND d.status != 'void'
         AND d.created_at >= ? AND d.created_at <= ?
    `).get(companyId, fromMs, toMs);
    cogsUsd = round2(cogsRow?.cogs || 0);
  } catch (_) {}

  const netSalesUsd = round2(salesRevenueUsd - salesReturnsUsd);
  if (netSalesUsd !== 0) plIncomeRows.unshift({ code: '4000', name: 'Sales Revenue (POS & Invoices)', amountUsd: netSalesUsd });
  if (cogsUsd !== 0) plExpenseRows.unshift({ code: '5000', name: 'Cost of Goods Sold (COGS)', amountUsd: cogsUsd });

  const totalIncomeUsd = round2(plIncomeRows.reduce((s, r) => s + r.amountUsd, 0));
  const totalExpensesUsd = round2(plExpenseRows.reduce((s, r) => s + r.amountUsd, 0));
  const netIncomeUsd = round2(totalIncomeUsd - totalExpensesUsd);

  // Operational Balance Sheet items (Inventory on hand + Customer AR + Supplier AP)
  let inventoryValueUsd = 0;
  let arReceivableUsd = 0;
  let apPayableUsd = 0;
  try {
    const invRow = db.prepare(`
      SELECT COALESCE(SUM(p.stock_qty * COALESCE(lc.latest_landed_cost_usd, p.price_wholesale, 0)), 0) AS val
        FROM products p
        LEFT JOIN product_landed_costs lc ON lc.product_id = p.id
       WHERE p.company_id = ? AND p.stock_qty > 0
    `).get(companyId);
    inventoryValueUsd = round2(invRow?.val || 0);

    const arRow = db.prepare(`
      SELECT COALESCE(SUM(MAX(0, grand_total - paid_total)), 0) AS ar
        FROM sales_documents
       WHERE company_id = ? AND doc_type IN ('pos', 'invoice') AND status != 'void'
    `).get(companyId);
    arReceivableUsd = round2(arRow?.ar || 0);

    const poTotal = db.prepare(`
      SELECT COALESCE(SUM(l.qty * COALESCE(l.unit_price_usd_at_po, 0)), 0) AS total
        FROM po_lines l JOIN purchase_orders po ON po.id = l.po_id
       WHERE po.company_id = ? AND po.status != 'cancelled'
    `).get(companyId)?.total || 0;
    const paidSupp = db.prepare(`
      SELECT COALESCE(SUM(amount_usd), 0) AS paid FROM supplier_payments WHERE company_id = ?
    `).get(companyId)?.paid || 0;
    apPayableUsd = Math.max(0, round2(poTotal - paidSupp));
  } catch (_) {}

  if (inventoryValueUsd > 0) bsAssets.unshift({ code: '1200', name: 'Inventory On Hand (at Cost)', amountUsd: inventoryValueUsd });
  if (arReceivableUsd > 0) bsAssets.unshift({ code: '1120', name: 'Accounts Receivable (Customers)', amountUsd: arReceivableUsd });
  if (apPayableUsd > 0) bsLiabilities.unshift({ code: '2100', name: 'Accounts Payable (Suppliers)', amountUsd: apPayableUsd });
  if (netIncomeUsd !== 0) bsEquity.push({ code: '3900', name: 'Current Period Net Income', amountUsd: netIncomeUsd });

  const totalAssetsUsd = round2(bsAssets.reduce((s, r) => s + r.amountUsd, 0));
  const totalLiabilitiesUsd = round2(bsLiabilities.reduce((s, r) => s + r.amountUsd, 0));
  const totalEquityUsd = round2(bsEquity.reduce((s, r) => s + r.amountUsd, 0));

  return {
    from,
    to,
    trialBalance: {
      rows: trialBalanceRows,
      totalDebitsUsd: tbTotalDebits,
      totalCreditsUsd: tbTotalCredits,
      balanced: Math.abs(tbTotalDebits - tbTotalCredits) < 0.01,
    },
    profitAndLoss: {
      incomeRows: plIncomeRows,
      expenseRows: plExpenseRows,
      totalIncomeUsd,
      totalExpensesUsd,
      netIncomeUsd,
    },
    balanceSheet: {
      assets: bsAssets,
      liabilities: bsLiabilities,
      equity: bsEquity,
      totalAssetsUsd,
      totalLiabilitiesUsd,
      totalEquityUsd,
      totalLiabilitiesAndEquityUsd: round2(totalLiabilitiesUsd + totalEquityUsd),
    },
  };
}

/* ─── Cambodia 10% VAT Return Summary ─────────────────────────────── */

function getVatReturn(companyId, opts = {}) {
  if (!companyId) return null;
  const db = getDb();
  const month = String(opts.month || new Date().toISOString().slice(0, 7)).slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const startMs = Date.UTC(y, (m || 1) - 1, 1, 0, 0, 0);
  const endMs = Date.UTC(y, m || 1, 0, 23, 59, 59, 999);
  const nextMonthDate = new Date(Date.UTC(y, m || 1, 20));
  const filingDueDate = nextMonthDate.toISOString().slice(0, 10);

  const salesDocs = db.prepare(`
    SELECT id, doc_number, doc_type, customer_name, subtotal, tax_total, grand_total, created_at
      FROM sales_documents
     WHERE company_id = ? AND doc_type IN ('pos', 'invoice') AND status != 'void'
       AND created_at >= ? AND created_at <= ?
     ORDER BY created_at DESC
  `).all(companyId, startMs, endMs);

  let taxableSalesUsd = 0;
  let outputVatUsd = 0;
  const salesLines = salesDocs.map((d) => {
    const grand = Number(d.grand_total) || 0;
    const explicitTax = Number(d.tax_total) || 0;
    // Cambodia standard VAT is 10%: use explicit tax_total if recorded, else extract 10/110 inclusive estimate
    const vat = explicitTax > 0 ? round2(explicitTax) : round2(grand - grand / 1.1);
    const base = round2(grand - vat);
    taxableSalesUsd = round2(taxableSalesUsd + base);
    outputVatUsd = round2(outputVatUsd + vat);
    return {
      id: d.id,
      docNumber: d.doc_number,
      customerName: d.customer_name || 'Walk-in',
      date: new Date(d.created_at).toISOString().slice(0, 10),
      baseUsd: base,
      vatUsd: vat,
      totalUsd: round2(grand),
    };
  });

  // Input VAT from Purchase Orders & posted Finance Expenses in the month
  const monthStartStr = `${month}-01`;
  const monthEndStr = `${month}-31`;
  let taxablePurchasesUsd = 0;
  let inputVatUsd = 0;
  const purchaseLines = [];

  try {
    const pos = db.prepare(`
      SELECT po.id, po.po_number, po.order_date, s.name AS supplier_name,
             COALESCE(SUM(l.qty * COALESCE(l.unit_price_usd_at_po, 0)), 0) AS total_usd
        FROM purchase_orders po
        LEFT JOIN suppliers s ON s.id = po.supplier_id
        LEFT JOIN po_lines l ON l.po_id = po.id
       WHERE po.company_id = ? AND po.status != 'cancelled'
         AND po.order_date >= ? AND po.order_date <= ?
       GROUP BY po.id
    `).all(companyId, monthStartStr, monthEndStr);
    for (const po of pos) {
      const total = round2(po.total_usd);
      const vat = round2(total * 0.1);
      taxablePurchasesUsd = round2(taxablePurchasesUsd + total);
      inputVatUsd = round2(inputVatUsd + vat);
      purchaseLines.push({
        id: po.id,
        refNumber: po.po_number || po.id.slice(0, 8),
        partyName: po.supplier_name || 'Supplier',
        date: po.order_date || monthStartStr,
        baseUsd: total,
        vatUsd: vat,
        totalUsd: round2(total + vat),
      });
    }
  } catch (_) {}

  const netVatPayableUsd = round2(outputVatUsd - inputVatUsd);

  return {
    month,
    vatRatePct: 10,
    filingDueDate,
    taxableSalesUsd,
    outputVatUsd,
    taxablePurchasesUsd,
    inputVatUsd,
    netVatPayableUsd,
    salesLines,
    purchaseLines,
  };
}

/* ─── People (HR) Overview ────────────────────────────────────────── */

function getPeopleOverview(companyId) {
  if (!companyId) return null;
  const db = getDb();
  let totalStaff = 0;
  let activeStaff = 0;
  let pendingLeave = 0;
  let openLoansCount = 0;
  let openLoansUsd = 0;
  let activeVehicles = 0;
  let fillsLast30d = 0;

  try {
    const s = db.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN left_on IS NULL OR left_on = '' THEN 1 ELSE 0 END) AS active
        FROM employees
       WHERE company_id = ?
    `).get(companyId);
    totalStaff = Number(s?.total) || 0;
    activeStaff = Number(s?.active) || 0;
  } catch (_) {}

  try {
    pendingLeave = Number(db.prepare(
      "SELECT COUNT(*) AS n FROM leave_requests WHERE company_id = ? AND status = 'pending'",
    ).get(companyId)?.n) || 0;
  } catch (_) {}

  try {
    const l = db.prepare(`
      SELECT COUNT(*) AS n, COALESCE(SUM(remaining_minor), 0) AS rem
        FROM employee_loans
       WHERE company_id = ? AND status = 'active'
    `).get(companyId);
    openLoansCount = Number(l?.n) || 0;
    openLoansUsd = toUsd(l?.rem || 0);
  } catch (_) {}

  try {
    activeVehicles = Number(db.prepare(
      'SELECT COUNT(*) AS n FROM fuel_assets WHERE company_id = ? AND archived_at IS NULL',
    ).get(companyId)?.n) || 0;
    const sinceDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    fillsLast30d = Number(db.prepare(
      "SELECT COUNT(*) AS n FROM fuel_fills WHERE company_id = ? AND status != 'void' AND fill_date >= ?",
    ).get(companyId, sinceDate)?.n) || 0;
  } catch (_) {}

  return {
    totalStaff,
    activeStaff,
    pendingLeave,
    openLoansCount,
    openLoansUsd,
    activeVehicles,
    fillsLast30d,
  };
}

module.exports = {
  listChartOfAccounts,
  createAccount,
  listJournals,
  postManualJournal,
  reverseJournal,
  getFinancialStatements,
  getVatReturn,
  getPeopleOverview,
};
