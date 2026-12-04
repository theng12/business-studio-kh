/**
 * Products module configuration pages:
 *   - ProductUnitsPage: Manage standard + custom units of measure
 *   - PriceGroupsPage:  Manage company price groups (Retail, Wholesale, Export, …)
 *   - ProductSetupPage: Product display, picker, and inventory-tracking preferences
 */
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, EmptyState, Input, Modal, Pagination, paginate } from '../../components/ui.jsx';
import { SearchableSelect } from '../../components/SearchableSelect.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { loadHoverPreview, saveHoverPreview } from './index.jsx';
import { useUnits } from '../../lib/units.js';

const IN_STOCK_KEY = 'ProductPicker.inStockOnly';
const TRACK_ALL_GOODS_KEY = 'Inventory.trackAllGoods';

const SUGGESTED_CUSTOM_UNITS = [
  'pallet', 'crate', 'ton', 'sack', 'bundle', 'lot', 'bottle', 'can', 'jar', 'room', 'week', 'month',
];

const SUGGESTED_COLORS_FINISHES = [
  'Matte Black', 'Glossy White', 'Brushed Brass', 'Brushed Nickel', 'Chrome',
  'Satin', 'Antique Brass', 'Matte Grey', 'Beige', 'Wood Grain', 'Stainless Steel',
];

const SORT_OPTIONS = [
  { value: 'name', label: 'Name A–Z' },
  { value: 'nameDesc', label: 'Name Z–A' },
  { value: 'usage', label: 'Most products first' },
];

function sortRowsByKey(rows, sortKey) {
  return [...rows].sort((a, b) => {
    if (sortKey === 'usage') {
      const diff = (b.productCount || 0) - (a.productCount || 0);
      if (diff !== 0) return diff;
    }
    const cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' });
    return sortKey === 'nameDesc' ? -cmp : cmp;
  });
}

/* ── 1b. Products → Colors & Finishes ────────────────────────────────────── */

export function ColorFinishesPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const allProducts = useAppStore((s) => s.allProducts);
  const productOptions = useAppStore((s) => s.productOptions);
  const createProductOption = useAppStore((s) => s.createProductOption);
  const removeProductOption = useAppStore((s) => s.removeProductOption);
  const refreshProductOptions = useAppStore((s) => s.refreshProductOptions);
  const addToast = useAppStore((s) => s.addToast);

  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('name');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshProductOptions?.();
  }, [activeCompanyId, refreshProductOptions]);

  const items = useMemo(
    () => productOptions?.color_finish ?? [],
    [productOptions?.color_finish],
  );
  const existingLower = useMemo(
    () => new Set(items.map((o) => String(o.name || '').trim().toLowerCase())),
    [items],
  );

  const usageByName = useMemo(() => {
    const counts = new Map();
    for (const p of allProducts || []) {
      const k = String(p?.colorFinish || '').trim().toLowerCase();
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [allProducts]);

  const displayRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const mapped = items
      .filter((o) => !q || String(o.name || '').toLowerCase().includes(q))
      .map((o) => ({
        ...o,
        productCount: usageByName.get(String(o.name || '').trim().toLowerCase()) || 0,
      }));
    return sortRowsByKey(mapped, sortKey);
  }, [items, search, sortKey, usageByName]);

  const { currentPage, maxPage, pageStart, pageEnd } = useMemo(
    () => paginate(displayRows.length, page, pageSize),
    [displayRows.length, page, pageSize],
  );
  const visible = useMemo(
    () => displayRows.slice(pageStart, pageEnd),
    [displayRows, pageStart, pageEnd],
  );

  async function handleAdd(raw) {
    const clean = String(raw ?? draft).trim();
    if (!clean || busy) return;
    if (existingLower.has(clean.toLowerCase())) {
      addToast(`Color / finish “${clean}” already exists`, 'info');
      setDraft('');
      return;
    }
    setBusy(true);
    try {
      await createProductOption({ kind: 'color_finish', name: clean });
      setDraft('');
      setModalOpen(false);
      addToast(`Added “${clean}”`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(opt) {
    if (!opt?.id || busy) return;
    setBusy(true);
    try {
      await removeProductOption(opt.id);
      addToast(`Removed “${opt.name}”`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const unusedSuggestions = SUGGESTED_COLORS_FINISHES.filter(
    (s) => !existingLower.has(s.toLowerCase()),
  );

  return (
    <div className="page">
      <PageHeader
        title="Colors & Finishes"
        subtitle="Manage reusable colors and surface finishes synced live with every product's Color / Finish picker."
        actions={(
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + New color / finish
          </Button>
        )}
      />

      {items.length === 0 ? (
        <EmptyState
          title="No colors or finishes yet"
          body="Add your reusable colors and finishes (e.g. Matte Black, Glossy White, Chrome) so products share clean options."
          action={<Button variant="primary" onClick={() => setModalOpen(true)}>+ New color / finish</Button>}
        />
      ) : (
        <>
          <div className="toolbar">
            <div className="search-wrap">
              <svg className="search-wrap__icon" width="14" height="14" viewBox="0 0 14 14" fill="none">
                <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" />
                <path d="M9 9l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                className="search-input"
                placeholder="Search colors & finishes…"
                aria-label="Search colors & finishes"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              />
            </div>
            <div style={{ width: 175 }}>
              <SearchableSelect
                value={sortKey}
                options={SORT_OPTIONS}
                onChange={(v) => { setSortKey(v || 'name'); setPage(0); }}
                placeholder="Sort options"
              />
            </div>
            <div className="toolbar__spacer" />
            <span className="chip">{items.length} option{items.length === 1 ? '' : 's'}</span>
          </div>

          {displayRows.length === 0 ? (
            <EmptyState title="No matches" body={`Nothing matches "${search}". Try a shorter search.`} />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Color / Finish</th>
                    <th className="is-num">Products</th>
                    <th className="is-actions" style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((opt) => (
                    <tr key={opt.id}>
                      <td style={{ fontWeight: 500 }}>{opt.name}</td>
                      <td className="is-num">
                        {opt.productCount} {opt.productCount === 1 ? 'product' : 'products'}
                      </td>
                      <td className="is-actions" style={{ textAlign: 'right' }}>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={() => handleRemove(opt)}
                          aria-label={`Delete ${opt.name}`}
                        >
                          Delete
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {displayRows.length > 0 ? (
            <Pagination
              total={displayRows.length}
              pageStart={pageStart}
              pageEnd={pageEnd}
              currentPage={currentPage}
              maxPage={maxPage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(s) => { setPageSize(s); setPage(0); }}
            />
          ) : null}
        </>
      )}

      <Modal open={modalOpen} title="New Color / Finish" onClose={() => { setModalOpen(false); setDraft(''); }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="field">
            <span className="field__label">Color / Finish Name *</span>
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && draft.trim()) { e.preventDefault(); handleAdd(); } }}
              placeholder="e.g. Matte Black, Calacatta Gold, Brushed Brass"
              aria-label="New color or finish"
              autoFocus
            />
          </label>
          {unusedSuggestions.length > 0 ? (
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Quick-add common finishes:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {unusedSuggestions.map((s) => (
                  <Button key={s} size="sm" disabled={busy} onClick={() => handleAdd(s)}>
                    + {s}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => { setModalOpen(false); setDraft(''); }} disabled={busy}>Cancel</Button>
            <Button variant="primary" onClick={() => handleAdd()} disabled={busy || !draft.trim()}>
              + Add Option
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ── 1. Products → Units ─────────────────────────────────────────────────── */

export function ProductUnitsPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const allProducts = useAppStore((s) => s.allProducts);
  const addToast = useAppStore((s) => s.addToast);
  const { defaultUnits, customUnits, addUnit, removeUnit } = useUnits(activeCompanyId);

  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('name');
  const [kindFilter, setKindFilter] = useState('all'); // 'all' | 'builtin' | 'custom'
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);

  const allLower = useMemo(
    () => new Set([...defaultUnits, ...customUnits].map((u) => u.toLowerCase())),
    [defaultUnits, customUnits],
  );

  const usageByUnit = useMemo(() => {
    const counts = new Map();
    for (const p of allProducts || []) {
      const k = String(p?.unit || '').trim().toLowerCase();
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [allProducts]);

  const combinedRows = useMemo(() => {
    const built = defaultUnits.map((u) => ({
      name: u,
      kind: 'builtin',
      productCount: usageByUnit.get(u.toLowerCase()) || 0,
    }));
    const custom = customUnits.map((u) => ({
      name: u,
      kind: 'custom',
      productCount: usageByUnit.get(u.toLowerCase()) || 0,
    }));
    return [...custom, ...built];
  }, [defaultUnits, customUnits, usageByUnit]);

  const displayRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = combinedRows.filter((row) => {
      if (kindFilter === 'builtin' && row.kind !== 'builtin') return false;
      if (kindFilter === 'custom' && row.kind !== 'custom') return false;
      if (q && !row.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortRowsByKey(filtered, sortKey);
  }, [combinedRows, kindFilter, search, sortKey]);

  const { currentPage, maxPage, pageStart, pageEnd } = useMemo(
    () => paginate(displayRows.length, page, pageSize),
    [displayRows.length, page, pageSize],
  );
  const visible = useMemo(
    () => displayRows.slice(pageStart, pageEnd),
    [displayRows, pageStart, pageEnd],
  );

  function handleAdd(raw) {
    const clean = String(raw ?? draft).trim();
    if (!clean) return;
    if (allLower.has(clean.toLowerCase())) {
      addToast(`Unit “${clean}” already exists`, 'info');
      setDraft('');
      return;
    }
    addUnit(clean);
    setDraft('');
    setModalOpen(false);
    addToast(`Added unit “${clean}”`, 'success');
  }

  function handleRemove(unit) {
    removeUnit(unit);
    addToast(`Removed custom unit “${unit}”`, 'success');
  }

  const unusedSuggestions = SUGGESTED_CUSTOM_UNITS.filter((u) => !allLower.has(u.toLowerCase()));

  return (
    <div className="page">
      <PageHeader
        title="Units"
        subtitle="Standard and custom units of measure available on every product (tiles, factory, farm, hotel, rentals)."
        actions={(
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + New unit
          </Button>
        )}
      />

      <div className="toolbar">
        <div className="search-wrap">
          <svg className="search-wrap__icon" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" />
            <path d="M9 9l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            className="search-input"
            placeholder="Search units…"
            aria-label="Search units"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          />
        </div>
        <div style={{ width: 175 }}>
          <SearchableSelect
            value={sortKey}
            options={SORT_OPTIONS}
            onChange={(v) => { setSortKey(v || 'name'); setPage(0); }}
            placeholder="Sort units"
          />
        </div>
        <div className="toolbar__spacer" />
        <div className="segments">
          <button type="button" className={`segment${kindFilter === 'all' ? ' is-active' : ''}`} onClick={() => { setKindFilter('all'); setPage(0); }}>
            All ({combinedRows.length})
          </button>
          <button type="button" className={`segment${kindFilter === 'custom' ? ' is-active' : ''}`} onClick={() => { setKindFilter('custom'); setPage(0); }}>
            Custom ({customUnits.length})
          </button>
          <button type="button" className={`segment${kindFilter === 'builtin' ? ' is-active' : ''}`} onClick={() => { setKindFilter('builtin'); setPage(0); }}>
            Built-in ({defaultUnits.length})
          </button>
        </div>
      </div>

      {displayRows.length === 0 ? (
        <EmptyState
          title="No units match"
          body={kindFilter === 'custom' ? 'No custom units added yet. Click "+ New unit" to add one.' : `Nothing matches "${search}".`}
          action={<Button variant="primary" onClick={() => setModalOpen(true)}>+ New unit</Button>}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Unit</th>
                <th style={{ width: 140 }}>Type</th>
                <th className="is-num">Products</th>
                <th className="is-actions" style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.name}>
                  <td style={{ fontWeight: 500 }}>{row.name}</td>
                  <td>
                    <Badge tone={row.kind === 'custom' ? 'sky' : 'neutral'}>
                      {row.kind === 'custom' ? 'Custom' : 'Built-in'}
                    </Badge>
                  </td>
                  <td className="is-num">
                    {row.productCount} {row.productCount === 1 ? 'product' : 'products'}
                  </td>
                  <td className="is-actions" style={{ textAlign: 'right' }}>
                    {row.kind === 'custom' ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleRemove(row.name)}
                        aria-label={`Delete ${row.name}`}
                      >
                        Delete
                      </Button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>Standard</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {displayRows.length > 0 ? (
        <Pagination
          total={displayRows.length}
          pageStart={pageStart}
          pageEnd={pageEnd}
          currentPage={currentPage}
          maxPage={maxPage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(0); }}
        />
      ) : null}

      <Modal open={modalOpen} title="New Custom Unit" onClose={() => { setModalOpen(false); setDraft(''); }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="field">
            <span className="field__label">Unit Name *</span>
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && draft.trim()) { e.preventDefault(); handleAdd(); } }}
              placeholder="e.g. pallet, ton, crate, room, month"
              aria-label="New custom unit"
              autoFocus
            />
          </label>
          {unusedSuggestions.length > 0 ? (
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Quick-add industry suggestions:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {unusedSuggestions.map((u) => (
                  <Button key={u} size="sm" onClick={() => handleAdd(u)}>
                    + {u}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => { setModalOpen(false); setDraft(''); }}>Cancel</Button>
            <Button variant="primary" onClick={() => handleAdd()} disabled={!draft.trim()}>
              + Add Unit
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ── 2. Products → Price Groups ──────────────────────────────────────────── */

const BUILTIN_PRICE_GROUPS = [
  { key: 'retail', label: 'Retail', description: 'Standard customer price', builtin: true },
  { key: 'wholesale', label: 'Wholesale', description: 'Bulk / trade buyer price', builtin: true },
];
const RESERVED_PRICE_KEYS = new Set(['retail', 'wholesale', 'retail-price', 'wholesale-price']);
const SUGGESTED_PRICE_GROUPS = ['VIP', 'Special', 'Project', 'Contractor', 'Dealer', 'Export'];

function normalizePriceKey(label) {
  return String(label ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function slugGroupKey(label, taken) {
  const base = normalizePriceKey(label) || 'group';
  let key = base;
  let n = 2;
  while (taken.has(key)) { key = `${base}-${n}`; n += 1; }
  return key;
}

export function PriceGroupsPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies) ?? [];
  const updateCompany = useAppStore((s) => s.updateCompany);
  const allProducts = useAppStore((s) => s.allProducts);
  const addToast = useAppStore((s) => s.addToast);

  const company = companies.find((c) => c.id === activeCompanyId) || null;
  const groups = useMemo(() => (Array.isArray(company?.priceGroups) ? company.priceGroups : []), [company?.priceGroups]);

  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('name');
  const [kindFilter, setKindFilter] = useState('all'); // 'all' | 'custom' | 'builtin'
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [modalMode, setModalMode] = useState(null); // null | { type: 'create' } | { type: 'edit', group }
  const [draftLabel, setDraftLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const countByKey = useMemo(() => {
    const map = new Map();
    for (const p of (allProducts || [])) {
      if (p?.priceRetail != null && p.priceRetail !== '' && Number.isFinite(Number(p.priceRetail))) {
        map.set('retail', (map.get('retail') || 0) + 1);
      }
      if (p?.priceWholesale != null && p.priceWholesale !== '' && Number.isFinite(Number(p.priceWholesale))) {
        map.set('wholesale', (map.get('wholesale') || 0) + 1);
      }
      if (!p?.prices || typeof p.prices !== 'object') continue;
      for (const [k, v] of Object.entries(p.prices)) {
        const amt = v && typeof v === 'object' ? v.amount : v;
        if (amt != null && amt !== '' && Number.isFinite(Number(amt))) {
          map.set(k, (map.get(k) || 0) + 1);
        }
      }
    }
    return map;
  }, [allProducts]);

  const allRows = useMemo(() => {
    const builtins = BUILTIN_PRICE_GROUPS.map((g) => ({
      ...g,
      name: g.label,
      productCount: countByKey.get(g.key) || 0,
    }));
    const customs = groups.map((g) => ({
      ...g,
      builtin: false,
      name: g.label || g.key,
      productCount: countByKey.get(g.key) || 0,
    }));
    return [...builtins, ...customs];
  }, [groups, countByKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (g) => {
      if (kindFilter === 'custom' && g.builtin) return false;
      if (kindFilter === 'builtin' && !g.builtin) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q)
        || g.key.toLowerCase().includes(q)
        || String(g.description || '').toLowerCase().includes(q)
      );
    };
    const matching = allRows.filter(match);
    // Keep built-in Retail & Wholesale visible at the top as default showcase tiers.
    const builtins = sortRowsByKey(matching.filter((g) => g.builtin), sortKey);
    const customs = sortRowsByKey(matching.filter((g) => !g.builtin), sortKey);
    return [...builtins, ...customs];
  }, [allRows, kindFilter, search, sortKey]);

  const unusedSuggestions = useMemo(() => {
    const usedKeys = new Set(groups.map((g) => normalizePriceKey(g.label || g.key)));
    const usedLower = new Set(groups.map((g) => String(g.label || g.key).trim().toLowerCase()));
    return SUGGESTED_PRICE_GROUPS.filter((name) => (
      !usedKeys.has(normalizePriceKey(name)) && !usedLower.has(name.toLowerCase())
    ));
  }, [groups]);

  const { pageStart, pageEnd, currentPage, maxPage } = paginate(filtered.length, page, pageSize);
  const visible = filtered.slice(pageStart, pageEnd);

  async function persistGroups(next, message) {
    if (!company) return;
    setBusy(true);
    try {
      await updateCompany(company.id, { priceGroups: next });
      if (message) addToast(message, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function openCreate() {
    setDraftLabel('');
    setModalMode({ type: 'create' });
  }

  function openEdit(group) {
    setDraftLabel(group.label || group.key);
    setModalMode({ type: 'edit', group });
  }

  const draftNorm = normalizePriceKey(draftLabel);
  const isReserved = Boolean(draftNorm) && RESERVED_PRICE_KEYS.has(draftNorm);
  const isDuplicate = Boolean(draftNorm) && groups.some((g) => (
    normalizePriceKey(g.label || g.key) === draftNorm
    && (modalMode?.type !== 'edit' || g.key !== modalMode.group.key)
  ));

  async function quickAddGroup(name, { closeModal = false } = {}) {
    if (!company || busy) return;
    const label = String(name || '').trim();
    const norm = normalizePriceKey(label);
    if (!label || !norm || RESERVED_PRICE_KEYS.has(norm)) return;
    if (groups.some((g) => normalizePriceKey(g.label || g.key) === norm)) return;
    const taken = new Set([...groups.map((g) => g.key), 'retail', 'wholesale']);
    const key = slugGroupKey(label, taken);
    await persistGroups([...groups, { key, label }], `Added price group “${label}”`);
    if (closeModal) setModalMode(null);
  }

  async function handleSubmitModal(e) {
    e?.preventDefault?.();
    const label = draftLabel.trim();
    if (!label || !company || isReserved || isDuplicate) return;
    if (modalMode?.type === 'edit') {
      const targetKey = modalMode.group.key;
      const next = groups.map((g) => (g.key === targetKey ? { ...g, label } : g));
      await persistGroups(next, `Renamed price group to “${label}”`);
    } else {
      const taken = new Set([...groups.map((g) => g.key), 'retail', 'wholesale']);
      const key = slugGroupKey(label, taken);
      const next = [...groups, { key, label }];
      await persistGroups(next, `Added price group “${label}”`);
    }
    setModalMode(null);
  }

  async function handleDelete(group) {
    if (group.builtin) return;
    const count = countByKey.get(group.key) || 0;
    const ok = await confirm({
      title: `Delete price group “${group.label || group.key}”?`,
      message: count > 0
        ? `${count} product${count === 1 ? ' still stores' : 's still store'} a price under “${group.key}”. Removing the group hides that row from editors and exports.`
        : 'This removes the price tier from your company.',
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    await persistGroups(groups.filter((g) => g.key !== group.key), `Removed “${group.label || group.key}”`);
  }

  return (
    <div className="page">
      <PageHeader
        title="Price Groups"
        subtitle="Built-in Retail & Wholesale prices are included on every product. Add custom tiers (e.g. VIP, Special, Project, Contractor) for Sales, Catalogs, and Social Posts."
        actions={company ? (
          <Button variant="primary" onClick={openCreate}>+ New price group</Button>
        ) : null}
      />

      {!company ? (
        <EmptyState
          title="No company selected"
          body="Select a company first — price groups belong to a company."
        />
      ) : (
        <>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            <div className="toolbar__search">
              <Input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                placeholder="Search price groups…"
                style={{ width: 240 }}
              />
            </div>
            <div style={{ width: 190 }}>
              <SearchableSelect
                value={sortKey}
                options={SORT_OPTIONS}
                onChange={(v) => setSortKey(v || 'name')}
                placeholder="Sort…"
              />
            </div>
            <div className="toolbar__spacer" />
            <div className="segments">
              <button
                type="button"
                className={`segment${kindFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => { setKindFilter('all'); setPage(0); }}
              >
                All ({allRows.length})
              </button>
              <button
                type="button"
                className={`segment${kindFilter === 'custom' ? ' is-active' : ''}`}
                onClick={() => { setKindFilter('custom'); setPage(0); }}
              >
                Custom ({groups.length})
              </button>
              <button
                type="button"
                className={`segment${kindFilter === 'builtin' ? ' is-active' : ''}`}
                onClick={() => { setKindFilter('builtin'); setPage(0); }}
              >
                Built-in ({BUILTIN_PRICE_GROUPS.length})
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={search ? 'No matching price groups' : 'No custom price groups yet'}
              body={search
                ? 'Try clearing the search box.'
                : 'Retail and Wholesale are built-in on every product. Add custom tiers such as VIP, Special, Project, or Contractor.'}
              action={!search ? <Button variant="primary" onClick={openCreate}>+ New price group</Button> : null}
            />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Price Group</th>
                    <th style={{ width: 130 }}>Type</th>
                    <th>Key</th>
                    <th className="is-num">Products</th>
                    <th className="is-actions" style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((g) => (
                    <tr key={g.key}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{g.label || g.key}</div>
                        {g.description ? (
                          <div className="muted" style={{ fontSize: 11.5 }}>{g.description}</div>
                        ) : null}
                      </td>
                      <td>
                        <Badge tone={g.builtin ? 'neutral' : 'sky'}>
                          {g.builtin ? 'Built-in' : 'Custom'}
                        </Badge>
                      </td>
                      <td>
                        <code style={{ fontSize: 12, color: 'var(--c-text-muted)' }}>{g.key}</code>
                      </td>
                      <td className="is-num muted">
                        {g.productCount.toLocaleString()} {g.productCount === 1 ? 'product' : 'products'}
                      </td>
                      <td className="is-actions" style={{ textAlign: 'right' }}>
                        {g.builtin ? (
                          <span className="muted" style={{ fontSize: 12 }}>Default</span>
                        ) : (
                          <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                            <Button size="sm" onClick={() => openEdit(g)} disabled={busy}>Edit</Button>
                            <Button size="sm" variant="danger" onClick={() => handleDelete(g)} disabled={busy}>Delete</Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {unusedSuggestions.length > 0 && kindFilter !== 'builtin' ? (
            <div className="pg-suggestions">
              <span className="pg-suggestions__label muted">Quick-add custom tiers:</span>
              <div className="pg-suggestions__chips">
                {unusedSuggestions.map((name) => (
                  <Button
                    key={name}
                    size="sm"
                    disabled={busy}
                    onClick={() => quickAddGroup(name)}
                    title={`Add “${name}” custom price group`}
                  >
                    + {name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {filtered.length > 0 ? (
            <Pagination
              total={filtered.length}
              pageStart={pageStart}
              pageEnd={pageEnd}
              currentPage={currentPage}
              maxPage={maxPage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
            />
          ) : null}
        </>
      )}

      <Modal
        open={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        title={modalMode?.type === 'edit' ? `Rename “${modalMode.group.label || modalMode.group.key}”` : 'New price group'}
        footer={
          <>
            <Button onClick={() => setModalMode(null)} disabled={busy}>Cancel</Button>
            <Button
              variant="primary"
              disabled={busy || !draftLabel.trim() || isReserved || isDuplicate}
              onClick={handleSubmitModal}
            >
              {busy ? 'Saving…' : modalMode?.type === 'edit' ? 'Save' : 'Create'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmitModal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Group name *</span>
            <Input
              autoFocus
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder="e.g. VIP, Special, Project, Contractor"
            />
          </label>
          {isReserved ? (
            <p className="pg-warn">
              Retail and Wholesale are built-in defaults already included on every product.
            </p>
          ) : isDuplicate ? (
            <p className="pg-warn">
              A price group with that name already exists.
            </p>
          ) : null}
          {modalMode?.type === 'create' && unusedSuggestions.length > 0 ? (
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Quick-add suggestions:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {unusedSuggestions.map((name) => (
                  <Button
                    key={name}
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => quickAddGroup(name, { closeModal: true })}
                  >
                    + {name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Retail and Wholesale are already included on every product. Custom price groups add extra amount + currency fields on each product’s Pricing tab.
          </p>
        </form>
      </Modal>
    </div>
  );
}

/* ── 3. Products → Product Setup ─────────────────────────────────────────── */

export function ProductSetupPage() {
  const addToast = useAppStore((s) => s.addToast);
  const [trackAllGoods, setTrackAllGoods] = useState(() => {
    try { return localStorage.getItem(TRACK_ALL_GOODS_KEY) !== 'off'; } catch { return true; }
  });
  const [loadingConfig, setLoadingConfig] = useState(true);

  useEffect(() => {
    let alive = true;
    window.api?.settings?.getAll?.()
      .then((cfg) => {
        if (!alive) return;
        const enabled = cfg?.trackInventoryForGoods !== false;
        setTrackAllGoods(enabled);
        try { localStorage.setItem(TRACK_ALL_GOODS_KEY, enabled ? 'on' : 'off'); } catch {}
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoadingConfig(false); });
    return () => { alive = false; };
  }, []);

  async function handleTrackChange(next) {
    try {
      await window.api.settings.setOne('trackInventoryForGoods', next);
      setTrackAllGoods(next);
      try { localStorage.setItem(TRACK_ALL_GOODS_KEY, next ? 'on' : 'off'); } catch {}
      addToast(next ? 'Inventory tracking enabled for physical goods' : 'Inventory tracking turned off', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Product Setup"
        subtitle="Display preferences, product picker defaults, and inventory tracking behavior."
      />
      <div className="setup-card">
        <h2 className="section-title" style={{ marginTop: 0 }}>Display &amp; Pickers</h2>
        <SetupRow
          label="Grid hover preview"
          hint="When on, hovering a product card with multiple images cycles through all of them. When off, only the main image is shown."
        >
          <HoverPreviewSegment />
        </SetupRow>
        <SetupRow
          label="In-stock only in product pickers"
          hint="When on, product pickers across Sales, Quotations, Invoices, POS, and Packing hide items with 0 stock by default. You can still toggle it live inside any picker."
        >
          <InStockOnlySegment />
        </SetupRow>

        <h2 className="section-title">Inventory Tracking</h2>
        <SetupRow
          label="Track inventory for all physical goods"
          hint="When on (default), all Physical Goods automatically track stock on sales, purchases, transfers, and adjustments. Services are never tracked; Bundles calculate stock live from their components."
        >
          <TrackAllGoodsSegment
            value={trackAllGoods}
            disabled={loadingConfig}
            onChange={handleTrackChange}
          />
        </SetupRow>
      </div>
    </div>
  );
}

function SetupRow({ label, hint, children }) {
  return (
    <div className="setting-row">
      <div className="setting-row__label">
        <div className="setting-row__title">{label}</div>
        {hint ? <div className="setting-row__hint">{hint}</div> : null}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

function HoverPreviewSegment() {
  const [on, setOn] = useState(loadHoverPreview);
  function toggle(next) {
    setOn(next);
    saveHoverPreview(next);
  }
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      <button type="button" className={`segment${on ? ' is-active' : ''}`} onClick={() => toggle(true)}>On</button>
      <button type="button" className={`segment${!on ? ' is-active' : ''}`} onClick={() => toggle(false)}>Off</button>
    </div>
  );
}

function InStockOnlySegment() {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem(IN_STOCK_KEY) === 'on'; } catch { return false; }
  });
  function toggle(next) {
    setOn(next);
    try { localStorage.setItem(IN_STOCK_KEY, next ? 'on' : 'off'); } catch {}
  }
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      <button type="button" className={`segment${on ? ' is-active' : ''}`} onClick={() => toggle(true)}>In-stock only</button>
      <button type="button" className={`segment${!on ? ' is-active' : ''}`} onClick={() => toggle(false)}>Show all (incl. 0)</button>
    </div>
  );
}

function TrackAllGoodsSegment({ value, disabled, onChange }) {
  const [busy, setBusy] = useState(false);
  async function toggle(next) {
    if (busy || disabled || next === value) return;
    setBusy(true);
    try {
      await onChange(next);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      <button type="button" className={`segment${value ? ' is-active' : ''}`} disabled={busy || disabled} onClick={() => toggle(true)}>On (Track all physical goods)</button>
      <button type="button" className={`segment${!value ? ' is-active' : ''}`} disabled={busy || disabled} onClick={() => toggle(false)}>Off</button>
    </div>
  );
}
