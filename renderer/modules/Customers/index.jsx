import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { HistoryModal } from '../../components/HistoryModal.jsx';
import { formatDate } from '../../lib/format.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtNum(n) {
  return (Number(n) || 0).toLocaleString();
}

/* ─── 1. Customer Overview ────────────────────────────────────────── */

export function CustomerOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.customers.overview(activeCompanyId).catch(() => null);
    setData(res);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="Customer Overview" /><NoCompanyState purpose="view customers" /></div>;

  const d = data || {
    totalCustomers: 0, activeCustomers: 0, groupCount: 0, totalLoyaltyPoints: 0,
    totalReceivableUsd: 0, totalOverdueUsd: 0, totalBilledUsd: 0, overLimitCount: 0,
    topCustomers: [], groups: [],
  };

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Customer Overview"
        subtitle="Customer accounts, accounts receivable (AR) exposure, and loyalty engagement."
        actions={<Button size="sm" onClick={load}>Refresh</Button>}
      />

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-card__label">Customers</div>
          <div className="stat-card__value">{fmtNum(d.totalCustomers)}</div>
          <div className="stat-card__hint">{fmtNum(d.activeCustomers)} active · {fmtNum(d.groupCount)} groups</div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Total Billed</div>
          <div className="stat-card__value">{fmtUsd(d.totalBilledUsd)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Accounts Receivable</div>
          <div className="stat-card__value" style={{ color: d.totalReceivableUsd > 0 ? '#d97706' : undefined }}>{fmtUsd(d.totalReceivableUsd)}</div>
          <div className="stat-card__hint">
            {d.totalOverdueUsd > 0 ? `${fmtUsd(d.totalOverdueUsd)} overdue` : 'No overdue balances'}
            {d.overLimitCount > 0 ? ` · ${d.overLimitCount} over limit` : ''}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Loyalty Points</div>
          <div className="stat-card__value">{fmtNum(d.totalLoyaltyPoints)}</div>
        </div>
      </div>

      <div className="dash-grid">
        <section className="dash-panel">
          <header className="dash-panel__head">
            <h2 className="section-title">Top customers by revenue</h2>
            <button type="button" className="dash-panel__link" onClick={() => setActiveModule('customerstatements')}>AR Statements →</button>
          </header>
          {d.topCustomers.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No customer sales recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {d.topCustomers.map((c, idx) => (
                <div key={c.customerId || `${c.name}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                  <div>
                    <strong>{c.name}</strong>
                    {c.groupName ? <span className="muted" style={{ marginLeft: 6, fontSize: 11 }}>{c.groupName}</span> : null}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{fmtUsd(c.billedUsd)}</strong>
                    {c.balanceDueUsd > 0 ? <div className="muted" style={{ fontSize: 11, color: '#d97706' }}>Due {fmtUsd(c.balanceDueUsd)}</div> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="dash-panel">
          <header className="dash-panel__head">
            <h2 className="section-title">Customer groups &amp; tiers</h2>
            <button type="button" className="dash-panel__link" onClick={() => setActiveModule('customergroups')}>Manage Groups →</button>
          </header>
          {d.groups.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Create groups (e.g. Contractors, Wholesale, VIP) to apply default discounts and credit terms.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {d.groups.map((g) => (
                <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span><strong>{g.name}</strong> <span className="muted">({g.discountPct}% off)</span></span>
                  <span>{fmtNum(g.memberCount)} customers</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="dash-panel">
        <h2 className="section-title">Quick actions</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button size="sm" onClick={() => setActiveModule('customerlist')}>Customer List</Button>
          <Button size="sm" onClick={() => setActiveModule('customergroups')}>Customer Groups</Button>
          <Button size="sm" onClick={() => setActiveModule('customerstatements')}>Balance Statements (AR)</Button>
          <Button size="sm" onClick={() => setActiveModule('customerloyalty')}>Loyalty &amp; Points</Button>
        </div>
      </section>
    </div>
  );
}

/* ─── 2. Customer List (Grid & List views) ────────────────────────── */

const EMPTY_CUST = {
  id: null, code: '', name: '', phone: '', email: '', address: '', taxId: '',
  groupId: '', creditLimitUsd: 0, paymentTermsDays: 0, status: 'active', notes: '',
};

export function CustomerList() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [customers, setCustomers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState('');
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('Customers.viewMode') || 'list'; } catch (_) { return 'list'; }
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_CUST);
  const [historyItem, setHistoryItem] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [list, grps] = await Promise.all([
      window.api.customers.list(activeCompanyId, { search, groupId: groupId || undefined }).catch(() => []),
      window.api.customers.listGroups(activeCompanyId).catch(() => []),
    ]);
    setCustomers(Array.isArray(list) ? list : []);
    setGroups(Array.isArray(grps) ? grps : []);
  }, [activeCompanyId, search, groupId]);

  useEffect(() => { load(); }, [load]);

  function changeView(next) {
    setViewMode(next);
    try { localStorage.setItem('Customers.viewMode', next); } catch (_) {}
  }

  function openNew() {
    setForm(EMPTY_CUST);
    setModalOpen(true);
  }

  function openEdit(c) {
    setForm({
      id: c.id,
      code: c.code || '',
      name: c.name || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      taxId: c.taxId || '',
      groupId: c.groupId || '',
      creditLimitUsd: c.creditLimitUsd || 0,
      paymentTermsDays: c.paymentTermsDays || 0,
      status: c.status || 'active',
      notes: c.notes || '',
    });
    setModalOpen(true);
  }

  function onGroupSelect(nextGroupId) {
    const g = groups.find((x) => x.id === nextGroupId);
    setForm((f) => ({
      ...f,
      groupId: nextGroupId,
      creditLimitUsd: !f.id && g && !f.creditLimitUsd ? g.defaultCreditLimitUsd : f.creditLimitUsd,
      paymentTermsDays: !f.id && g && !f.paymentTermsDays ? g.defaultPaymentTermsDays : f.paymentTermsDays,
    }));
  }

  async function handleSave() {
    if (!form.name.trim()) { addToast('Customer name is required', 'error'); return; }
    try {
      await window.api.customers.save({ ...form, companyId: activeCompanyId });
      setModalOpen(false);
      addToast(form.id ? 'Customer updated' : 'Customer created', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDelete(c) {
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      message: 'This customer will be removed from the directory.',
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    await window.api.customers.delete(c.id);
    addToast('Customer deleted', 'success');
    load();
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Customer List" /><NoCompanyState purpose="manage customers" /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Customer List"
        subtitle="Manage walk-in buyers, contractors, wholesale dealers, credit limits, and contact details."
        actions={<Button variant="primary" onClick={openNew}>+ New Customer</Button>}
      />

      <div className="toolbar" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code, phone, email…" style={{ maxWidth: 280 }} />
        <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
        <div style={{ marginLeft: 'auto', display: 'inline-flex', border: '1px solid var(--c-border)', borderRadius: 6, overflow: 'hidden' }}>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            style={{ borderRadius: 0, background: viewMode === 'list' ? 'var(--c-hover-bg)' : 'transparent', fontWeight: viewMode === 'list' ? 600 : 400 }}
            onClick={() => changeView('list')}
          >List</button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            style={{ borderRadius: 0, borderLeft: '1px solid var(--c-border)', background: viewMode === 'grid' ? 'var(--c-hover-bg)' : 'transparent', fontWeight: viewMode === 'grid' ? 600 : 400 }}
            onClick={() => changeView('grid')}
          >Grid</button>
        </div>
      </div>

      {customers.length === 0 ? (
        <EmptyState
          title="No customers yet"
          body="Add your contractors, project buyers, and repeat customers to track AR balances, credit limits, and loyalty points."
          action={<Button variant="primary" onClick={openNew}>+ New Customer</Button>}
        />
      ) : viewMode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {customers.map((c) => (
            <div key={c.id} className="dash-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{c.code}{c.groupName ? ` · ${c.groupName}` : ''}</div>
                </div>
                <Badge tone={c.status === 'active' ? 'emerald' : 'slate'}>{c.status}</Badge>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {c.phone || 'No phone'}{c.email ? ` · ${c.email}` : ''}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, paddingTop: 6, borderTop: '1px solid var(--c-border)' }}>
                <span>Credit: <strong>{c.creditLimitUsd > 0 ? fmtUsd(c.creditLimitUsd) : 'Cash'}</strong></span>
                <span>Points: <strong>{fmtNum(c.loyaltyPoints)}</strong></span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <Button size="sm" onClick={() => openEdit(c)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setHistoryItem({ id: c.id, title: c.name })}>History</Button>
                <Button size="sm" variant="ghost" onClick={() => handleDelete(c)}>Delete</Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Code</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Group</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Phone</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Credit Limit</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Points</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{c.code}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 500 }}>{c.name}</div>
                    {c.address ? <div className="muted" style={{ fontSize: 11 }}>{c.address}</div> : null}
                  </td>
                  <td style={{ padding: '10px 14px' }}>{c.groupName || '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{c.phone || '—'}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{c.creditLimitUsd > 0 ? fmtUsd(c.creditLimitUsd) : 'Cash'}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(c.loyaltyPoints)}</td>
                  <td style={{ padding: '10px 14px' }}><Badge tone={c.status === 'active' ? 'emerald' : 'slate'}>{c.status}</Badge></td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <Button size="sm" onClick={() => openEdit(c)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setHistoryItem({ id: c.id, title: c.name })}>History</Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(c)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={form.id ? 'Edit Customer' : 'New Customer'} onClose={() => setModalOpen(false)} size="lg">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Customer Name *</span>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Sokha Construction Co." />
            </label>
            <label className="field">
              <span className="field__label">Customer Code</span>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Auto-generated (CUS-0001)" />
            </label>
            <label className="field">
              <span className="field__label">Phone</span>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="012 345 678" />
            </label>
            <label className="field">
              <span className="field__label">Email</span>
              <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="buyer@company.com" />
            </label>
            <label className="field">
              <span className="field__label">Customer Group</span>
              <Select value={form.groupId} onChange={(e) => onGroupSelect(e.target.value)}>
                <option value="">No group</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.discountPct}% off)</option>)}
              </Select>
            </label>
            <label className="field">
              <span className="field__label">VAT / Tax ID</span>
              <Input value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} placeholder="Optional VAT TIN" />
            </label>
            <label className="field">
              <span className="field__label">Credit Limit (USD)</span>
              <Input type="number" min="0" value={form.creditLimitUsd} onChange={(e) => setForm({ ...form, creditLimitUsd: Number(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span className="field__label">Payment Terms (days)</span>
              <Input type="number" min="0" value={form.paymentTermsDays} onChange={(e) => setForm({ ...form, paymentTermsDays: Number(e.target.value) || 0 })} />
            </label>
          </div>
          <label className="field">
            <span className="field__label">Address / Delivery Site</span>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Phnom Penh, Cambodia" />
          </label>
          <label className="field">
            <span className="field__label">Notes</span>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Preferred tile brands, delivery notes…" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave}>Save Customer</Button>
          </div>
        </div>
      </Modal>

      <HistoryModal
        open={Boolean(historyItem)}
        onClose={() => setHistoryItem(null)}
        entityType="customer"
        entityId={historyItem?.id}
        title={historyItem ? `History — ${historyItem.title}` : 'History'}
      />
    </div>
  );
}

/* ─── 3. Customer Groups ──────────────────────────────────────────── */

const EMPTY_GROUP = { id: null, name: '', code: '', discountPct: 0, defaultCreditLimitUsd: 0, defaultPaymentTermsDays: 0, notes: '' };

export function CustomerGroups() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const [groups, setGroups] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_GROUP);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.customers.listGroups(activeCompanyId).catch(() => []);
    setGroups(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function handleSave() {
    if (!form.name.trim()) { addToast('Group name is required', 'error'); return; }
    try {
      await window.api.customers.saveGroup({ ...form, companyId: activeCompanyId });
      setOpen(false);
      addToast('Customer group saved', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDelete(g) {
    const ok = await confirm({
      title: `Delete group "${g.name}"?`,
      message: 'Customers in this group will become ungrouped.',
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    await window.api.customers.deleteGroup(g.id);
    addToast('Group deleted', 'success');
    load();
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Customer Groups" /><NoCompanyState purpose="manage customer groups" /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Customer Groups"
        subtitle="Segment customers into Contractors, Wholesale Dealers, Retail, or VIP Projects with default discounts and credit terms."
        actions={<Button variant="primary" onClick={() => { setForm(EMPTY_GROUP); setOpen(true); }}>+ New Group</Button>}
      />
      {groups.length === 0 ? (
        <EmptyState title="No customer groups yet" body="Create pricing and credit tiers for contractors, dealers, and retail buyers." action={<Button variant="primary" onClick={() => { setForm(EMPTY_GROUP); setOpen(true); }}>+ New Group</Button>} />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Group</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Discount %</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Default Credit Limit</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Payment Terms</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Members</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px' }}>
                    <strong>{g.name}</strong>
                    {g.notes ? <div className="muted" style={{ fontSize: 11 }}>{g.notes}</div> : null}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{g.discountPct}%</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(g.defaultCreditLimitUsd)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{g.defaultPaymentTermsDays} days</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(g.memberCount)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <Button size="sm" onClick={() => { setForm(g); setOpen(true); }}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(g)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} title={form.id ? 'Edit Customer Group' : 'New Customer Group'} onClose={() => setOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Group Name *</span>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Contractors" />
            </label>
            <label className="field">
              <span className="field__label">Default Discount (%)</span>
              <Input type="number" min="0" max="100" value={form.discountPct} onChange={(e) => setForm({ ...form, discountPct: Number(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span className="field__label">Default Credit Limit (USD)</span>
              <Input type="number" min="0" value={form.defaultCreditLimitUsd} onChange={(e) => setForm({ ...form, defaultCreditLimitUsd: Number(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span className="field__label">Default Payment Terms (days)</span>
              <Input type="number" min="0" value={form.defaultPaymentTermsDays} onChange={(e) => setForm({ ...form, defaultPaymentTermsDays: Number(e.target.value) || 0 })} />
            </label>
          </div>
          <label className="field">
            <span className="field__label">Notes</span>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave}>Save Group</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ─── 4. Customer Balance Statements (AR) ─────────────────────────── */

export function CustomerStatements() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [rows, setRows] = useState([]);
  const [onlyDue, setOnlyDue] = useState(false);
  const [ledgerTarget, setLedgerTarget] = useState(null);
  const [ledgerRows, setLedgerRows] = useState([]);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.customers.statements(activeCompanyId).catch(() => []);
    setRows(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function openLedger(row) {
    setLedgerTarget(row);
    if (row.customerId) {
      const docs = await window.api.customers.ledger(activeCompanyId, row.customerId).catch(() => []);
      setLedgerRows(Array.isArray(docs) ? docs : []);
    } else {
      setLedgerRows([]);
    }
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Customer Balance Statements" /><NoCompanyState purpose="view AR statements" /></div>;

  const visible = onlyDue ? rows.filter((r) => r.balanceDueUsd > 0) : rows;
  const totalBilled = visible.reduce((s, r) => s + r.billedUsd, 0);
  const totalDue = visible.reduce((s, r) => s + r.balanceDueUsd, 0);
  const totalOverdue = visible.reduce((s, r) => s + r.overdueUsd, 0);

  return (
    <div className="page">
      <PageHeader
        title="Customer Balance Statements (AR)"
        subtitle="Track billed invoices, partial payments, overdue receivables, and credit-limit utilization."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} />
              Unpaid balances only
            </label>
            <Button size="sm" onClick={load}>Refresh</Button>
          </div>
        }
      />

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-card__label">Total Billed</div><div className="stat-card__value">{fmtUsd(totalBilled)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Total Receivable (AR)</div><div className="stat-card__value" style={{ color: totalDue > 0 ? '#d97706' : undefined }}>{fmtUsd(totalDue)}</div></div>
        <div className="stat-card"><div className="stat-card__label">Overdue Amount</div><div className="stat-card__value" style={{ color: totalOverdue > 0 ? '#dc2626' : undefined }}>{fmtUsd(totalOverdue)}</div></div>
      </div>

      {visible.length === 0 ? (
        <EmptyState title="No customer statements" body="Create invoices or POS sales to see customer AR balances here." />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Orders</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Billed</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Paid</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance Due</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Credit Limit</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={r.customerId || `${r.name}-${i}`} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 500 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{r.code}{r.phone ? ` · ${r.phone}` : ''}</div>
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(r.docCount)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.billedUsd)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtUsd(r.paidUsd)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600, color: r.balanceDueUsd > 0 ? '#d97706' : undefined }}>
                    {fmtUsd(r.balanceDueUsd)}
                    {r.overdueUsd > 0 ? <div style={{ fontSize: 11, color: '#dc2626' }}>Overdue {fmtUsd(r.overdueUsd)}</div> : null}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    {r.creditLimitUsd > 0 ? (
                      <>
                        {fmtUsd(r.creditLimitUsd)}
                        {r.overCreditLimit ? <div style={{ marginTop: 2 }}><Badge tone="amber">Over limit</Badge></div> : null}
                      </>
                    ) : '—'}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    {r.customerId ? <Button size="sm" onClick={() => openLedger(r)}>Ledger</Button> : <span className="muted" style={{ fontSize: 11 }}>Walk-in</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(ledgerTarget)} title={ledgerTarget ? `AR Ledger — ${ledgerTarget.name}` : 'AR Ledger'} onClose={() => setLedgerTarget(null)} size="lg">
        {ledgerRows.length === 0 ? (
          <p className="muted">No matched invoices for this customer yet.</p>
        ) : (
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Document</th>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Date</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Total</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Paid</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {ledgerRows.map((d) => (
                <tr key={d.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '8px 10px', fontWeight: 600 }}>{d.docNumber}</td>
                  <td style={{ padding: '8px 10px' }}>{formatDate(d.createdAt)}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{fmtUsd(d.totalUsd)}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{fmtUsd(d.paidUsd)}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(d.balanceDueUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>
    </div>
  );
}

/* ─── 5. Loyalty Points & Settings ────────────────────────────────── */

export { CustomerLoyalty } from './LoyaltyPage.jsx';
