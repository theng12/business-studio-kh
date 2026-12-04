import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const TYPE_TONES = {
  asset: 'blue',
  contra_asset: 'slate',
  liability: 'amber',
  equity: 'emerald',
  income: 'emerald',
  expense: 'slate',
};

/* ─── 1. Chart of Accounts ────────────────────────────────────────── */

export function ChartOfAccounts() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const [accounts, setAccounts] = useState([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', nameEn: '', nameKm: '', type: 'expense' });

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.accounting.listAccounts(activeCompanyId).catch(() => []);
    setAccounts(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function handleCreate() {
    if (!form.code.trim() || !form.nameEn.trim()) {
      addToast('Account code and name are required', 'error');
      return;
    }
    try {
      await window.api.accounting.createAccount(activeCompanyId, form);
      setOpen(false);
      setForm({ code: '', nameEn: '', nameKm: '', type: 'expense' });
      addToast('Account created', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Chart of Accounts" /><NoCompanyState purpose="view chart of accounts" /></div>;

  const q = search.trim().toLowerCase();
  const visible = accounts.filter((a) => {
    if (typeFilter && a.type !== typeFilter) return false;
    if (q && !a.code.toLowerCase().includes(q) && !a.nameEn.toLowerCase().includes(q) && !(a.nameKm || '').toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="page">
      <PageHeader
        title="Chart of Accounts"
        subtitle="Double-entry general ledger accounts with live debit, credit, and normal balances."
        actions={<Button variant="primary" onClick={() => setOpen(true)}>+ New Account</Button>}
      />

      <div className="toolbar" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or account name…" style={{ maxWidth: 260 }} />
        <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ maxWidth: 180 }}>
          <option value="">All account types</option>
          <option value="asset">Assets</option>
          <option value="contra_asset">Contra Assets</option>
          <option value="liability">Liabilities</option>
          <option value="equity">Equity</option>
          <option value="income">Income</option>
          <option value="expense">Expenses</option>
        </Select>
      </div>

      <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>Code</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>Account Name</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>Type</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>Debits</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>Credits</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                <td style={{ padding: '10px 14px', fontWeight: 600 }}>{a.code}</td>
                <td style={{ padding: '10px 14px' }}>
                  <div>{a.nameEn}</div>
                  {a.nameKm ? <div className="muted" style={{ fontSize: 11 }}>{a.nameKm}</div> : null}
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <Badge tone={TYPE_TONES[a.type] || 'slate'}>{a.type.replace('_', ' ')}</Badge>
                </td>
                <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(a.debitUsd)}</td>
                <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(a.creditUsd)}</td>
                <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(a.balanceUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={open} title="New GL Account" onClose={() => setOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Account Code *</span>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. 1010" />
            </label>
            <label className="field">
              <span className="field__label">Account Type *</span>
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="asset">Asset</option>
                <option value="contra_asset">Contra Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </Select>
            </label>
          </div>
          <label className="field">
            <span className="field__label">Account Name (English) *</span>
            <Input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} placeholder="e.g. Cash on Hand — Showroom" />
          </label>
          <label className="field">
            <span className="field__label">Account Name (Khmer)</span>
            <Input value={form.nameKm} onChange={(e) => setForm({ ...form, nameKm: e.target.value })} placeholder="Optional Khmer name" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreate}>Create Account</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ─── 2. Journal Entries ──────────────────────────────────────────── */

export function JournalEntries() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const [journals, setJournals] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [open, setOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [memo, setMemo] = useState('');
  const [lines, setLines] = useState([
    { accountId: '', debitUsd: '', creditUsd: '', memo: '' },
    { accountId: '', debitUsd: '', creditUsd: '', memo: '' },
  ]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [j, a] = await Promise.all([
      window.api.accounting.listJournals(activeCompanyId, { limit: 100 }).catch(() => []),
      window.api.accounting.listAccounts(activeCompanyId).catch(() => []),
    ]);
    setJournals(Array.isArray(j) ? j : []);
    setAccounts(Array.isArray(a) ? a : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  const totalDr = lines.reduce((s, l) => s + (Number(l.debitUsd) || 0), 0);
  const totalCr = lines.reduce((s, l) => s + (Number(l.creditUsd) || 0), 0);
  const isBalanced = totalDr > 0 && Math.abs(totalDr - totalCr) < 0.005;

  async function handlePost() {
    if (!isBalanced) { addToast('Debits must equal Credits and be greater than zero', 'error'); return; }
    try {
      await window.api.accounting.postJournal(activeCompanyId, {
        entryDate,
        memo,
        lines: lines
          .filter((l) => l.accountId && ((Number(l.debitUsd) || 0) > 0 || (Number(l.creditUsd) || 0) > 0))
          .map((l) => ({
            accountId: l.accountId,
            debitUsd: Number(l.debitUsd) || 0,
            creditUsd: Number(l.creditUsd) || 0,
            memo: l.memo,
          })),
      });
      setOpen(false);
      setMemo('');
      setLines([
        { accountId: '', debitUsd: '', creditUsd: '', memo: '' },
        { accountId: '', debitUsd: '', creditUsd: '', memo: '' },
      ]);
      addToast('Journal entry posted', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleReverse(entry) {
    const ok = await confirm({
      title: `Reverse ${entry.entryNo}?`,
      message: `Post a reversing journal entry for ${entry.entryNo}?`,
      confirmLabel: 'Post reversal',
    });
    if (!ok) return;
    try {
      await window.api.accounting.reverseJournal(entry.id, `Reversal of ${entry.entryNo}`);
      addToast(`Reversed ${entry.entryNo}`, 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Journal Entries" /><NoCompanyState purpose="view journal entries" /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Journal Entries"
        subtitle="Permanent double-entry ledger postings (automatic & manual) with full reversal audit trail."
        actions={<Button variant="primary" onClick={() => setOpen(true)}>+ Manual Journal</Button>}
      />

      {journals.length === 0 ? (
        <EmptyState
          title="No journal entries yet"
          body="Posted expenses, fixed-asset depreciation, and manual double-entry adjustments appear here."
          action={<Button variant="primary" onClick={() => setOpen(true)}>+ Manual Journal</Button>}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {journals.map((j) => (
            <section key={j.id} className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-border)', background: 'var(--c-hover-bg)' }}>
                <div>
                  <strong>{j.entryNo}</strong>
                  <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>{j.entryDate} · {j.sourceKind}</span>
                  {j.memo ? <div style={{ fontSize: 12, marginTop: 2 }}>{j.memo}</div> : null}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <strong>{fmtUsd(j.totalUsd)}</strong>
                  {j.reversedByEntryId ? (
                    <Badge tone="slate">Reversed</Badge>
                  ) : j.reversesEntryId ? (
                    <Badge tone="amber">Reversal</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => handleReverse(j)}>Reverse</Button>
                  )}
                </div>
              </div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {j.lines.map((l) => (
                    <tr key={l.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '7px 14px', width: 90, fontWeight: 500 }}>{l.accountCode}</td>
                      <td style={{ padding: '7px 14px' }}>{l.accountName}{l.memo ? <span className="muted"> — {l.memo}</span> : null}</td>
                      <td style={{ padding: '7px 14px', textAlign: 'right', width: 120 }}>{l.debitUsd > 0 ? fmtUsd(l.debitUsd) : ''}</td>
                      <td style={{ padding: '7px 14px', textAlign: 'right', width: 120 }}>{l.creditUsd > 0 ? fmtUsd(l.creditUsd) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}

      <Modal open={open} title="Post Manual Journal Entry" onClose={() => setOpen(false)} size="xl">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Entry Date *</span>
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">Memo / Description *</span>
              <Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="e.g. Monthly accrual or bank transfer" />
            </label>
          </div>
          <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lines.map((l, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.8fr) 110px 110px minmax(0, 1fr) 36px', gap: 8, alignItems: 'center' }}>
                <Select
                  value={l.accountId}
                  onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, accountId: e.target.value } : x)))}
                >
                  <option value="">Select account…</option>
                  {accounts.filter((a) => a.isPostable && !a.archived).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.nameEn}</option>
                  ))}
                </Select>
                <Input type="number" min="0" step="0.01" placeholder="Debit $" value={l.debitUsd} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, debitUsd: e.target.value, creditUsd: e.target.value ? '' : x.creditUsd } : x)))} />
                <Input type="number" min="0" step="0.01" placeholder="Credit $" value={l.creditUsd} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, creditUsd: e.target.value, debitUsd: e.target.value ? '' : x.debitUsd } : x)))} />
                <Input placeholder="Line note" value={l.memo} onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, memo: e.target.value } : x)))} />
                <Button size="sm" variant="ghost" onClick={() => setLines((prev) => (prev.length > 2 ? prev.filter((_, i) => i !== idx) : prev))}>✕</Button>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--c-border)' }}>
              <Button size="sm" onClick={() => setLines((prev) => [...prev, { accountId: '', debitUsd: '', creditUsd: '', memo: '' }])}>+ Add line</Button>
              <div style={{ fontSize: 13 }}>
                Debits: <strong>{fmtUsd(totalDr)}</strong> · Credits: <strong>{fmtUsd(totalCr)}</strong>{' '}
                <Badge tone={isBalanced ? 'emerald' : 'amber'}>{isBalanced ? 'Balanced' : 'Out of balance'}</Badge>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!isBalanced} onClick={handlePost}>Post Journal</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ─── 3. Financial Statements (P&L, Balance Sheet, Trial Balance) ─── */

export function FinancialStatements({ initialTab = 'pl' }) {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [tab, setTab] = useState(initialTab);
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => { setTab(initialTab); }, [initialTab]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.accounting.statements(activeCompanyId, { from, to }).catch(() => null);
    setData(res);
  }, [activeCompanyId, from, to]);

  useEffect(() => { load(); }, [load]);

  function exportCsv() {
    if (!data) return;
    if (tab === 'pl') {
      downloadCsv(`profit-loss-${from}-to-${to}.csv`, ['Section', 'Code', 'Account', 'Amount USD'], [
        ...data.profitAndLoss.incomeRows.map((r) => ['Income', r.code, r.name, r.amountUsd]),
        ...data.profitAndLoss.expenseRows.map((r) => ['Expense', r.code, r.name, r.amountUsd]),
        ['Summary', '', 'Net Income', data.profitAndLoss.netIncomeUsd],
      ]);
    } else if (tab === 'bs') {
      downloadCsv(`balance-sheet-${to}.csv`, ['Section', 'Code', 'Account', 'Amount USD'], [
        ...data.balanceSheet.assets.map((r) => ['Asset', r.code, r.name, r.amountUsd]),
        ...data.balanceSheet.liabilities.map((r) => ['Liability', r.code, r.name, r.amountUsd]),
        ...data.balanceSheet.equity.map((r) => ['Equity', r.code, r.name, r.amountUsd]),
      ]);
    } else {
      downloadCsv(`trial-balance-${to}.csv`, ['Code', 'Account', 'Type', 'Ending Debit USD', 'Ending Credit USD'],
        data.trialBalance.rows.map((r) => [r.code, r.nameEn, r.type, r.endingDebitUsd, r.endingCreditUsd]));
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Financial Statements" /><NoCompanyState purpose="view financial statements" /></div>;

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Financial Statements"
        subtitle="Live Profit & Loss, Balance Sheet, and Trial Balance combining general ledger & ERP operations."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 140 }} />
            <span className="muted">to</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 140 }} />
            <Button size="sm" onClick={exportCsv} disabled={!data}>Export CSV</Button>
            <Button size="sm" onClick={() => setPrintOpen(true)} disabled={!data}>Print Preview</Button>
          </div>
        }
      />

      <div style={{ display: 'flex', gap: 6, borderBottom: '1px solid var(--c-border)', paddingBottom: 10 }}>
        <Button size="sm" variant={tab === 'pl' ? 'primary' : 'ghost'} onClick={() => setTab('pl')}>Profit &amp; Loss</Button>
        <Button size="sm" variant={tab === 'bs' ? 'primary' : 'ghost'} onClick={() => setTab('bs')}>Balance Sheet</Button>
        <Button size="sm" variant={tab === 'tb' ? 'primary' : 'ghost'} onClick={() => setTab('tb')}>Trial Balance</Button>
      </div>

      {!data ? (
        <p className="muted">Loading financial statements…</p>
      ) : tab === 'pl' ? (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Total Income</div><div className="stat-card__value">{fmtUsd(data.profitAndLoss.totalIncomeUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Total Expenses &amp; COGS</div><div className="stat-card__value">{fmtUsd(data.profitAndLoss.totalExpensesUsd)}</div></div>
            <div className="stat-card">
              <div className="stat-card__label">Net Income</div>
              <div className="stat-card__value" style={{ color: data.profitAndLoss.netIncomeUsd >= 0 ? '#059669' : '#dc2626' }}>
                {fmtUsd(data.profitAndLoss.netIncomeUsd)}
              </div>
            </div>
          </div>
          <div className="dash-grid">
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Income / Revenue</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {data.profitAndLoss.incomeRows.length === 0 ? (
                    <tr><td style={{ padding: 14 }} className="muted">No income recorded in this period.</td></tr>
                  ) : data.profitAndLoss.incomeRows.map((r, i) => (
                    <tr key={`${r.code}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><span className="muted" style={{ marginRight: 8 }}>{r.code}</span>{r.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.amountUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Expenses &amp; COGS</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {data.profitAndLoss.expenseRows.length === 0 ? (
                    <tr><td style={{ padding: 14 }} className="muted">No expenses recorded in this period.</td></tr>
                  ) : data.profitAndLoss.expenseRows.map((r, i) => (
                    <tr key={`${r.code}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><span className="muted" style={{ marginRight: 8 }}>{r.code}</span>{r.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.amountUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      ) : tab === 'bs' ? (
        <>
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-card__label">Total Assets</div><div className="stat-card__value">{fmtUsd(data.balanceSheet.totalAssetsUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Total Liabilities</div><div className="stat-card__value">{fmtUsd(data.balanceSheet.totalLiabilitiesUsd)}</div></div>
            <div className="stat-card"><div className="stat-card__label">Total Equity</div><div className="stat-card__value">{fmtUsd(data.balanceSheet.totalEquityUsd)}</div></div>
          </div>
          <div className="dash-grid">
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Assets</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {data.balanceSheet.assets.map((r, i) => (
                    <tr key={`${r.code}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><span className="muted" style={{ marginRight: 8 }}>{r.code}</span>{r.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.amountUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Liabilities &amp; Equity</h2></div>
              <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {data.balanceSheet.liabilities.map((r, i) => (
                    <tr key={`l-${r.code}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><span className="muted" style={{ marginRight: 8 }}>{r.code}</span>{r.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.amountUsd)}</td>
                    </tr>
                  ))}
                  {data.balanceSheet.equity.map((r, i) => (
                    <tr key={`e-${r.code}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '10px 14px' }}><span className="muted" style={{ marginRight: 8 }}>{r.code}</span>{r.name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.amountUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      ) : (
        <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}>
            <h2 className="section-title" style={{ margin: 0 }}>Trial Balance (as of {to})</h2>
            <Badge tone={data.trialBalance.balanced ? 'emerald' : 'amber'}>
              {data.trialBalance.balanced ? 'Balanced' : 'Check entries'}
            </Badge>
          </div>
          {data.trialBalance.rows.length === 0 ? (
            <p className="muted" style={{ padding: 14, margin: 0 }}>No posted journal entries up to {to}.</p>
          ) : (
            <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '10px 14px' }}>Code</th>
                  <th style={{ textAlign: 'left', padding: '10px 14px' }}>Account</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Ending Debit</th>
                  <th style={{ textAlign: 'right', padding: '10px 14px' }}>Ending Credit</th>
                </tr>
              </thead>
              <tbody>
                {data.trialBalance.rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                    <td style={{ padding: '10px 14px', fontWeight: 600 }}>{r.code}</td>
                    <td style={{ padding: '10px 14px' }}>{r.nameEn}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{r.endingDebitUsd > 0 ? fmtUsd(r.endingDebitUsd) : '—'}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{r.endingCreditUsd > 0 ? fmtUsd(r.endingCreditUsd) : '—'}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: '2px solid var(--c-border)', fontWeight: 700 }}>
                  <td colSpan={2} style={{ padding: '12px 14px' }}>Total</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right' }}>{fmtUsd(data.trialBalance.totalDebitsUsd)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right' }}>{fmtUsd(data.trialBalance.totalCreditsUsd)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>
      )}

      <PrintPreviewModal
        open={printOpen && Boolean(data)}
        onClose={() => setPrintOpen(false)}
        defaultPaperSize="A4"
        reportTitle={tab === 'pl' ? 'Profit & Loss Statement' : tab === 'bs' ? 'Balance Sheet' : 'Trial Balance'}
        reportSubtitle={`${from} to ${to}`}
        reportSections={data ? (
          tab === 'pl' ? [
            { title: 'Income / Revenue', headers: ['Account', 'Amount'], rows: data.profitAndLoss.incomeRows.map((r) => [`${r.code} ${r.name}`, fmtUsd(r.amountUsd)]) },
            { title: 'Expenses & COGS', headers: ['Account', 'Amount'], rows: data.profitAndLoss.expenseRows.map((r) => [`${r.code} ${r.name}`, fmtUsd(r.amountUsd)]) },
            { title: 'Summary', headers: ['Metric', 'Amount'], rows: [['Total Income', fmtUsd(data.profitAndLoss.totalIncomeUsd)], ['Total Expenses', fmtUsd(data.profitAndLoss.totalExpensesUsd)], ['Net Income', fmtUsd(data.profitAndLoss.netIncomeUsd)]] },
          ] : tab === 'bs' ? [
            { title: 'Assets', headers: ['Account', 'Amount'], rows: data.balanceSheet.assets.map((r) => [`${r.code} ${r.name}`, fmtUsd(r.amountUsd)]) },
            { title: 'Liabilities', headers: ['Account', 'Amount'], rows: data.balanceSheet.liabilities.map((r) => [`${r.code} ${r.name}`, fmtUsd(r.amountUsd)]) },
            { title: 'Equity', headers: ['Account', 'Amount'], rows: data.balanceSheet.equity.map((r) => [`${r.code} ${r.name}`, fmtUsd(r.amountUsd)]) },
          ] : [{
            title: `Trial Balance (as of ${to})`,
            headers: ['Account', 'Ending Debit', 'Ending Credit'],
            rows: [
              ...data.trialBalance.rows.map((r) => [`${r.code} ${r.nameEn}`, r.endingDebitUsd > 0 ? fmtUsd(r.endingDebitUsd) : '—', r.endingCreditUsd > 0 ? fmtUsd(r.endingCreditUsd) : '—']),
              ['TOTAL', fmtUsd(data.trialBalance.totalDebitsUsd), fmtUsd(data.trialBalance.totalCreditsUsd)],
            ],
          }]
        ) : []}
      />
    </div>
  );
}

/* ─── 4. Cambodia 10% VAT Return ──────────────────────────────────── */

export function VatReturn() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState(null);
  const [printOpen, setPrintOpen] = useState(false);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.accounting.vatReturn(activeCompanyId, { month }).catch(() => null);
    setData(res);
  }, [activeCompanyId, month]);

  useEffect(() => { load(); }, [load]);

  function exportCsv() {
    if (!data) return;
    downloadCsv(`cambodia-vat-10pct-${month}.csv`, ['Direction', 'Document', 'Party', 'Date', 'Taxable Base USD', 'VAT 10% USD', 'Total USD'], [
      ...data.salesLines.map((l) => ['Output (Sale)', l.docNumber, l.customerName, l.date, l.baseUsd, l.vatUsd, l.totalUsd]),
      ...data.purchaseLines.map((l) => ['Input (Purchase)', l.refNumber, l.partyName, l.date, l.baseUsd, l.vatUsd, l.totalUsd]),
    ]);
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="VAT 10% Return (Cambodia)" /><NoCompanyState purpose="view VAT return" /></div>;

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Cambodia 10% VAT Return"
        subtitle="Monthly Output VAT (Sales) vs Input VAT (Purchases) summary for GDT filing."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 165 }} />
            <Button size="sm" onClick={exportCsv} disabled={!data}>Export CSV</Button>
            <Button size="sm" onClick={() => setPrintOpen(true)} disabled={!data}>Print Preview</Button>
          </div>
        }
      />

      {data ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="stat-card__label">Output VAT (Sales 10%)</div>
              <div className="stat-card__value">{fmtUsd(data.outputVatUsd)}</div>
              <div className="stat-card__hint">Taxable base {fmtUsd(data.taxableSalesUsd)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card__label">Input VAT (Purchases 10%)</div>
              <div className="stat-card__value">{fmtUsd(data.inputVatUsd)}</div>
              <div className="stat-card__hint">Taxable base {fmtUsd(data.taxablePurchasesUsd)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card__label">{data.netVatPayableUsd >= 0 ? 'Net VAT Payable' : 'VAT Credit Carry-Forward'}</div>
              <div className="stat-card__value" style={{ color: data.netVatPayableUsd >= 0 ? '#d97706' : '#059669' }}>
                {fmtUsd(Math.abs(data.netVatPayableUsd))}
              </div>
              <div className="stat-card__hint">GDT Filing Due: {data.filingDueDate}</div>
            </div>
          </div>

          <div className="dash-grid">
            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Output VAT — Sales ({data.salesLines.length})</h2></div>
              {data.salesLines.length === 0 ? (
                <p className="muted" style={{ padding: 14, margin: 0 }}>No sales documents in {month}.</p>
              ) : (
                <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Document</th>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Customer</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>Base</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>VAT 10%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.salesLines.map((l) => (
                      <tr key={l.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                        <td style={{ padding: '8px 12px', fontWeight: 500 }}>{l.docNumber}</td>
                        <td style={{ padding: '8px 12px' }}>{l.customerName}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(l.baseUsd)}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(l.vatUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}><h2 className="section-title" style={{ margin: 0 }}>Input VAT — Purchases ({data.purchaseLines.length})</h2></div>
              {data.purchaseLines.length === 0 ? (
                <p className="muted" style={{ padding: 14, margin: 0 }}>No purchase orders dated in {month}.</p>
              ) : (
                <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>PO</th>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Supplier</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>Base</th>
                      <th style={{ textAlign: 'right', padding: '8px 12px' }}>VAT 10%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.purchaseLines.map((l) => (
                      <tr key={l.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                        <td style={{ padding: '8px 12px', fontWeight: 500 }}>{l.refNumber}</td>
                        <td style={{ padding: '8px 12px' }}>{l.partyName}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>{fmtUsd(l.baseUsd)}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(l.vatUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      ) : null}

      <PrintPreviewModal
        open={printOpen && Boolean(data)}
        onClose={() => setPrintOpen(false)}
        defaultPaperSize="A4"
        reportTitle={`Cambodia 10% VAT Return — ${month}`}
        reportSubtitle={`GDT Filing Due: ${data?.filingDueDate || ''}`}
        reportSections={data ? [
          {
            title: 'Monthly VAT Summary',
            headers: ['Item', 'Amount (USD)'],
            rows: [
              ['Taxable Sales Base', fmtUsd(data.taxableSalesUsd)],
              ['Output VAT (10%)', fmtUsd(data.outputVatUsd)],
              ['Taxable Purchases Base', fmtUsd(data.taxablePurchasesUsd)],
              ['Input VAT (10%)', fmtUsd(data.inputVatUsd)],
              [data.netVatPayableUsd >= 0 ? 'Net VAT Payable' : 'VAT Credit Carry-Forward', fmtUsd(Math.abs(data.netVatPayableUsd))],
            ],
          },
          ...(data.salesLines.length > 0 ? [{
            title: 'Output VAT — Sales',
            headers: ['Document', 'Customer', 'Base', 'VAT 10%'],
            rows: data.salesLines.map((l) => [l.docNumber, l.customerName, fmtUsd(l.baseUsd), fmtUsd(l.vatUsd)]),
          }] : []),
        ] : []}
      />
    </div>
  );
}
