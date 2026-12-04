import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

export function SalesPromotions() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [items, setItems] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [kind, setKind] = useState('percent');
  const [value, setValue] = useState('10');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.sales.listPromotions(activeCompanyId).catch(() => []);
    setItems(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  function openNew(item = null) {
    setEditing(item);
    setName(item?.name || '');
    setCode(item?.code || '');
    setKind(item?.kind || 'percent');
    setValue(String(item?.value ?? 10));
    setMinOrderAmount(String(item?.minOrderAmount ?? 0));
    setActive(item ? item.active : true);
    setModalOpen(true);
  }

  async function handleSave() {
    if (!name.trim()) { addToast('Promotion name is required', 'error'); return; }
    try {
      await window.api.sales.savePromotion({
        id: editing?.id,
        companyId: activeCompanyId,
        name,
        code,
        kind,
        value: Number(value) || 0,
        minOrderAmount: Number(minOrderAmount) || 0,
        active,
      });
      setModalOpen(false);
      addToast('Promotion saved', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDelete(id) {
    await window.api.sales.deletePromotion(id);
    addToast('Promotion deleted', 'info');
    load();
  }

  if (!activeCompanyId) {
    return <div className="page"><PageHeader title="Promotion Management" /><NoCompanyState purpose="manage promotions" /></div>;
  }

  return (
    <div className="page">
      <PageHeader
        title="Promotion Management"
        subtitle="Discounts and campaign codes applied automatically in POS Sale and Invoices."
        actions={<Button variant="primary" onClick={() => openNew()}>+ New Promotion</Button>}
      />
      {items.length === 0 ? (
        <EmptyState
          title="No promotions yet"
          body="Create percentage or fixed-amount promotions (e.g., Contractor 10% Off or New Year Sale)."
          action={<Button variant="primary" onClick={() => openNew()}>+ New Promotion</Button>}
        />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Name</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Code</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Discount</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Min Order</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{p.name}</td>
                  <td style={{ padding: '10px 14px' }}>{p.code || '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{p.kind === 'fixed' ? `$${p.value.toFixed(2)}` : `${p.value}%`}</td>
                  <td style={{ padding: '10px 14px' }}>{p.minOrderAmount > 0 ? `$${p.minOrderAmount.toFixed(2)}` : 'None'}</td>
                  <td style={{ padding: '10px 14px' }}><Badge tone={p.active ? 'emerald' : 'muted'}>{p.active ? 'Active' : 'Paused'}</Badge></td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <Button size="sm" onClick={() => openNew(p)}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(p.id)} style={{ marginLeft: 6 }}>Delete</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit Promotion' : 'New Promotion'} onClose={() => setModalOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Promotion name *</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Contractor Bulk Discount" />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Promo code (optional)</span>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="BUILD10" />
            </label>
            <label className="field">
              <span className="field__label">Discount type</span>
              <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed amount ($)</option>
              </Select>
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Value</span>
              <Input type="number" min="0" step="0.1" value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">Minimum order ($)</span>
              <Input type="number" min="0" step="1" value={minOrderAmount} onChange={(e) => setMinOrderAmount(e.target.value)} />
            </label>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave}>Save</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function SalesPriceRules() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [rules, setRules] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [tier, setTier] = useState('wholesale');
  const [minQty, setMinQty] = useState('10');
  const [adjustmentKind, setAdjustmentKind] = useState('percent_discount');
  const [adjustmentValue, setAdjustmentValue] = useState('10');
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const list = await window.api.sales.listPriceRules(activeCompanyId).catch(() => []);
    setRules(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  function openNew(item = null) {
    setEditing(item);
    setName(item?.name || '');
    setTier(item?.tier || 'wholesale');
    setMinQty(String(item?.minQty ?? 10));
    setAdjustmentKind(item?.adjustmentKind || 'percent_discount');
    setAdjustmentValue(String(item?.adjustmentValue ?? 10));
    setActive(item ? item.active : true);
    setModalOpen(true);
  }

  async function handleSave() {
    if (!name.trim()) { addToast('Rule name is required', 'error'); return; }
    try {
      await window.api.sales.savePriceRule({
        id: editing?.id,
        companyId: activeCompanyId,
        name,
        tier,
        minQty: Number(minQty) || 1,
        adjustmentKind,
        adjustmentValue: Number(adjustmentValue) || 0,
        active,
      });
      setModalOpen(false);
      addToast('Price rule saved', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDelete(id) {
    await window.api.sales.deletePriceRule(id);
    addToast('Price rule deleted', 'info');
    load();
  }

  if (!activeCompanyId) {
    return <div className="page"><PageHeader title="Price Rules" /><NoCompanyState purpose="manage pricing rules" /></div>;
  }

  return (
    <div className="page">
      <PageHeader
        title="Price Rules"
        subtitle="Define pricing strategy tiers (Retail, Wholesale, Contractor, VIP) and volume-break discounts."
        actions={<Button variant="primary" onClick={() => openNew()}>+ New Price Rule</Button>}
      />
      {rules.length === 0 ? (
        <EmptyState
          title="No price rules yet"
          body="Set up customer-tier or volume-based pricing rules (e.g., 10+ boxes → 8% contractor discount)."
          action={<Button variant="primary" onClick={() => openNew()}>+ New Price Rule</Button>}
        />
      ) : (
        <div className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Rule</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Tier</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Min Qty</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Adjustment</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{r.name}</td>
                  <td style={{ padding: '10px 14px', textTransform: 'capitalize' }}>{r.tier}</td>
                  <td style={{ padding: '10px 14px' }}>{r.minQty}+</td>
                  <td style={{ padding: '10px 14px' }}>
                    {r.adjustmentKind === 'percent_discount'
                      ? `${r.adjustmentValue}% off retail`
                      : r.adjustmentKind === 'markup_pct'
                        ? `+${r.adjustmentValue}% over cost`
                        : `$${r.adjustmentValue.toFixed(2)} fixed`}
                  </td>
                  <td style={{ padding: '10px 14px' }}><Badge tone={r.active ? 'emerald' : 'muted'}>{r.active ? 'Active' : 'Paused'}</Badge></td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <Button size="sm" onClick={() => openNew(r)}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(r.id)} style={{ marginLeft: 6 }}>Delete</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit Price Rule' : 'New Price Rule'} onClose={() => setModalOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Rule name *</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Contractor 10+ Boxes" />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Customer tier</span>
              <Select value={tier} onChange={(e) => setTier(e.target.value)}>
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
                <option value="contractor">Contractor</option>
                <option value="vip">VIP</option>
              </Select>
            </label>
            <label className="field">
              <span className="field__label">Minimum qty</span>
              <Input type="number" min="1" step="1" value={minQty} onChange={(e) => setMinQty(e.target.value)} />
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Adjustment type</span>
              <Select value={adjustmentKind} onChange={(e) => setAdjustmentKind(e.target.value)}>
                <option value="percent_discount">Discount off retail (%)</option>
                <option value="markup_pct">Markup over landed cost (%)</option>
                <option value="fixed_price">Fixed unit price ($)</option>
              </Select>
            </label>
            <label className="field">
              <span className="field__label">Value</span>
              <Input type="number" min="0" step="0.1" value={adjustmentValue} onChange={(e) => setAdjustmentValue(e.target.value)} />
            </label>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave}>Save</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
