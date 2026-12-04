/**
 * Reusable internal searchable pickers with inline "+ Add New" modals:
 *   - ProductPicker  (searches SKU, name, barcode; shows price & stock; never uses native OS <select>)
 *   - CustomerPicker (pulls from Customers directory + inline "+ New Customer" modal)
 *   - SupplierPicker (pulls from Suppliers directory + inline "+ New Supplier" modal)
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/index.js';
import { Button, Input, Modal } from './ui.jsx';
import { SearchableSelect } from './SearchableSelect.jsx';

/* ─── Product Picker ──────────────────────────────────────────────── */

const IN_STOCK_KEY = 'ProductPicker.inStockOnly';

export function ProductPicker({
  products = [],
  value = '',
  onChange,
  placeholder = 'Search & select product by SKU, name, or barcode…',
  disabled = false,
  showInStockToggle = true,
}) {
  const [inStockOnly, setInStockOnly] = useState(() => {
    try { return localStorage.getItem(IN_STOCK_KEY) === 'on'; } catch { return false; }
  });

  function toggleInStockOnly(next) {
    setInStockOnly(next);
    try { localStorage.setItem(IN_STOCK_KEY, next ? 'on' : 'off'); } catch {}
  }

  const filteredProducts = useMemo(() => {
    if (!showInStockToggle || !inStockOnly) return products;
    return products.filter((p) => p.productType === 'service' || (Number(p.stockQty) || 0) > 0);
  }, [products, inStockOnly, showInStockToggle]);

  return (
    <SearchableSelect
      value={value}
      options={filteredProducts}
      onChange={onChange}
      getValue={(p) => p.id}
      getLabel={(p) => `${p.sku}${p.name ? ` — ${p.name}` : ''}`}
      getSecondary={(p) => {
        const price = Number(p.priceRetail) || 0;
        const stock = Number(p.stockQty) || 0;
        if (p.productType === 'service') return `$${price.toFixed(2)} · Service`;
        if (p.productType === 'bundle') return `$${price.toFixed(2)} · Kit (${stock.toLocaleString()} sets)`;
        return `$${price.toFixed(2)} · Stock: ${stock.toLocaleString()}`;
      }}
      getSearchText={(p) => `${p.sku || ''} ${p.secondaryCode || ''} ${p.name || ''} ${p.barcode || ''} ${p.colorFinish || ''}`}
      placeholder={placeholder}
      searchPlaceholder="Type SKU, alt code, product name, or barcode…"
      disabled={disabled}
      maxVisible={80}
      headerExtra={showInStockToggle ? (
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            userSelect: 'none',
            padding: '0 4px',
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            data-ignore-dirty="true"
            checked={inStockOnly}
            onChange={(e) => toggleInStockOnly(e.target.checked)}
          />
          <span>In stock only</span>
        </label>
      ) : null}
    />
  );
}

/* ─── Customer Picker + Inline Quick-Add ──────────────────────────── */

export function CustomerPicker({
  companyId,
  value = '',
  onSelect,
  placeholder = 'Select customer or add new…',
  emptyLabel = 'Walk-in / Unlinked customer',
  disabled = false,
}) {
  const addToast = useAppStore((s) => s.addToast);
  const [customers, setCustomers] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    const list = await window.api.customers?.list?.(companyId, {}).catch(() => []);
    setCustomers(Array.isArray(list) ? list : []);
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  function openQuickCreate(prefill = '') {
    setName(prefill);
    setPhone('');
    setAddress('');
    setCreateOpen(true);
  }

  async function handleQuickSave() {
    if (!name.trim()) { addToast('Customer name is required', 'error'); return; }
    setSaving(true);
    try {
      const created = await window.api.customers.save({
        companyId,
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        status: 'active',
      });
      await load();
      onSelect?.(created);
      setCreateOpen(false);
      addToast(`Added customer ${created.name}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SearchableSelect
        value={value}
        options={customers}
        onChange={(id) => {
          if (!id) { onSelect?.(null); return; }
          const found = customers.find((c) => c.id === id) || null;
          onSelect?.(found);
        }}
        getValue={(c) => c.id}
        getLabel={(c) => `${c.name}${c.code ? ` (${c.code})` : ''}`}
        getSecondary={(c) => [c.phone, c.groupName].filter(Boolean).join(' · ')}
        getSearchText={(c) => `${c.name || ''} ${c.code || ''} ${c.phone || ''} ${c.email || ''}`}
        placeholder={placeholder}
        searchPlaceholder="Search customer name, code, or phone…"
        emptyLabel={emptyLabel}
        emptyValue=""
        disabled={disabled}
        onCreateNew={openQuickCreate}
        createLabel="+ New Customer"
      />

      <Modal open={createOpen} title="Quick Add Customer" onClose={() => setCreateOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Customer Name *</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sokha Construction Co." autoFocus />
          </label>
          <label className="field">
            <span className="field__label">Phone</span>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="012 345 678" />
          </label>
          <label className="field">
            <span className="field__label">Address</span>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Phnom Penh, Cambodia" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={handleQuickSave} disabled={saving}>{saving ? 'Saving…' : 'Create & Select'}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/* ─── Supplier Picker + Inline Quick-Add ──────────────────────────── */

export function SupplierPicker({
  companyId,
  value = '',
  onSelect,
  placeholder = 'Select supplier or add new…',
  emptyLabel = '— No supplier —',
  disabled = false,
}) {
  const addToast = useAppStore((s) => s.addToast);
  const [suppliers, setSuppliers] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    const list = await window.api.suppliers?.list?.(companyId).catch(() => []);
    setSuppliers(Array.isArray(list) ? list : []);
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  function openQuickCreate(prefill = '') {
    setName(prefill);
    setCountry('');
    setPhone('');
    setCreateOpen(true);
  }

  async function handleQuickSave() {
    if (!name.trim()) { addToast('Supplier name is required', 'error'); return; }
    setSaving(true);
    try {
      const created = await window.api.suppliers.create({
        companyId,
        name: name.trim(),
        country: country.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      await load();
      onSelect?.(created);
      setCreateOpen(false);
      addToast(`Added supplier ${created.name}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SearchableSelect
        value={value}
        options={suppliers}
        onChange={(id) => {
          if (!id) { onSelect?.(null); return; }
          const found = suppliers.find((s) => s.id === id) || null;
          onSelect?.(found);
        }}
        getValue={(s) => s.id}
        getLabel={(s) => s.name}
        getSecondary={(s) => [s.country, s.phone].filter(Boolean).join(' · ')}
        getSearchText={(s) => `${s.name || ''} ${s.country || ''} ${s.phone || ''}`}
        placeholder={placeholder}
        searchPlaceholder="Search supplier name or country…"
        emptyLabel={emptyLabel}
        emptyValue=""
        disabled={disabled}
        onCreateNew={openQuickCreate}
        createLabel="+ New Supplier"
      />

      <Modal open={createOpen} title="Quick Add Supplier" onClose={() => setCreateOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Supplier Name *</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Foshan Ceramics Co., Ltd" autoFocus />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Country</span>
              <Input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="China / Vietnam / Cambodia" />
            </label>
            <label className="field">
              <span className="field__label">Phone / WeChat</span>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={handleQuickSave} disabled={saving}>{saving ? 'Saving…' : 'Create & Select'}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
