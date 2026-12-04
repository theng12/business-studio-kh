import { useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Input } from '../../components/ui.jsx';

const BUILTIN_DEFAULTS = [
  { key: 'retail', label: 'Retail' },
  { key: 'wholesale', label: 'Wholesale' },
];
const RESERVED_KEYS = new Set(['retail', 'wholesale', 'retail-price', 'wholesale-price']);
const SUGGESTED_TIERS = ['VIP', 'Special', 'Project', 'Contractor', 'Export'];

/**
 * v0.1.55: named price groups for the active company.
 *
 * This is the missing half of "custom price": the catalog/social renderers
 * have always been able to read `product.prices[priceGroup]`, but nothing ever
 * wrote that map, and there was no UI to name a group — so the feature was
 * unreachable. Groups defined here become extra amount + currency rows on the
 * product form, and can be chosen when rendering a catalog or a social post.
 *
 * `key` is derived from the label once and then kept stable, because it is
 * stored per product in `prices` and referenced by `config.priceGroup`.
 * Edits are local until committed (blur / Add / Remove) so typing a name does
 * not write a row per keystroke.
 */
function normalizeKey(label) {
  return String(label ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function slugKey(label, taken) {
  const base = normalizeKey(label) || 'group';
  let key = base;
  let n = 2;
  while (taken.has(key)) { key = `${base}-${n}`; n += 1; }
  return key;
}

export function PriceGroupsPanel() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies) ?? [];
  const updateCompany = useAppStore((s) => s.updateCompany);
  const addToast = useAppStore((s) => s.addToast);

  const company = companies.find((c) => c.id === activeCompanyId) || null;

  const [rows, setRows] = useState(() => company?.priceGroups ?? []);
  const [draftLabel, setDraftLabel] = useState('');
  const [busy, setBusy] = useState(false);

  // Adopt the company's stored list on first load and on company switch.
  // Kept keyed on the id so an in-progress rename is not clobbered.
  useEffect(() => {
    setRows(company?.priceGroups ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id]);

  if (!company) {
    return (
      <div className="settings-note" role="note">
        Select a company first — price groups belong to a company.
      </div>
    );
  }

  async function persist(next, message) {
    setBusy(true);
    try {
      await updateCompany(company.id, { priceGroups: next });
      if (message) addToast(message, 'success');
    } catch (err) {
      addToast(err.message, 'error');
      setRows(company.priceGroups ?? []);
    } finally {
      setBusy(false);
    }
  }

  function addGroup(customName) {
    const label = String(customName ?? draftLabel).trim();
    if (!label) return;
    const norm = normalizeKey(label);
    if (RESERVED_KEYS.has(norm)) {
      addToast('Retail and Wholesale are built-in defaults already on every product.', 'info');
      return;
    }
    if (rows.some((g) => normalizeKey(g.label || g.key) === norm)) {
      addToast(`Price group “${label}” already exists.`, 'info');
      return;
    }
    const taken = new Set([...rows.map((g) => g.key), 'retail', 'wholesale']);
    const key = slugKey(label, taken);
    const next = [...rows, { key, label }];
    setRows(next);
    if (customName == null) setDraftLabel('');
    void persist(next, `Price group “${label}” added`);
  }

  function renameGroup(key, label) {
    setRows((cur) => cur.map((g) => (g.key === key ? { ...g, label } : g)));
  }

  function commitRename() {
    for (const g of rows) {
      const clean = String(g.label || '').trim();
      if (!clean || RESERVED_KEYS.has(normalizeKey(clean))) {
        addToast('Retail and Wholesale are built-in defaults — restored previous name.', 'info');
        setRows(company.priceGroups ?? []);
        return;
      }
    }
    void persist(rows, null);
  }

  function removeGroup(key, label) {
    const next = rows.filter((g) => g.key !== key);
    setRows(next);
    void persist(next, `Price group “${label}” removed`);
  }

  const unusedSuggestions = SUGGESTED_TIERS.filter((name) => (
    !rows.some((g) => normalizeKey(g.label || g.key) === normalizeKey(name))
  ));

  return (
    <div className="price-groups">
      <p className="settings-note" role="note">
        <strong>Retail</strong> and <strong>Wholesale</strong> are built-in on every product.
        Add custom price groups below — for example <strong>VIP</strong>, <strong>Special</strong>,
        {' '}<strong>Project</strong>, or <strong>Contractor</strong> — to add extra amount + currency
        rows on each product and pick them in catalogs or social posts.
      </p>

      <ul className="price-groups__list">
        {BUILTIN_DEFAULTS.map((g) => (
          <li key={g.key} className="price-groups__row price-groups__row--builtin">
            <span className="price-groups__builtin-label">{g.label}</span>
            <Badge tone="neutral">Built-in</Badge>
            <span className="price-groups__key" title="Built-in product price field">{g.key}</span>
          </li>
        ))}
        {rows.map((g) => (
          <li key={g.key} className="price-groups__row">
            <Input
              value={g.label}
              aria-label={`Rename ${g.label}`}
              onChange={(e) => renameGroup(g.key, e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            <span className="price-groups__key" title="Stored key — products reference this">{g.key}</span>
            <Button variant="ghost" disabled={busy} onClick={() => removeGroup(g.key, g.label)}>Remove</Button>
          </li>
        ))}
      </ul>

      {rows.length === 0 ? (
        <p className="setting-row__hint">
          No custom tiers yet. Add one below — for example “VIP”, “Special”, “Project”, or “Contractor”.
        </p>
      ) : null}

      <div className="price-groups__add">
        <Input
          value={draftLabel}
          placeholder="New custom price group (e.g. VIP, Contractor)"
          onChange={(e) => setDraftLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup(); } }}
        />
        <Button variant="primary" disabled={busy || !draftLabel.trim()} onClick={() => addGroup()}>
          Add group
        </Button>
      </div>

      {unusedSuggestions.length > 0 ? (
        <div className="pg-suggestions__chips">
          {unusedSuggestions.map((name) => (
            <Button key={name} size="sm" disabled={busy} onClick={() => addGroup(name)}>
              + {name}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
