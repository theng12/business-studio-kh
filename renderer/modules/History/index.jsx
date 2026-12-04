/**
 * v0.26.31: global History feed.
 *
 * Lists every audit_log row across all entities and all users
 * (standalone admin, server admin, every connected client) newest
 * first. Paginated. Filterable by entity type. Each row is clickable
 * and opens the relevant entity if it still exists.
 *
 * What's the right place for this in the app?
 *   Sidebar under SYSTEM, above Settings. It's a system-level read-
 *   only view — comparable to Settings in mental model but visited
 *   often ("what did my assistant change yesterday?") whereas
 *   Settings is configure-once. Always-available (works even before
 *   any company is created — just shows an empty list).
 *
 * Why not a tab inside an existing page?
 *   - Per-product / per-brand history already lives in the side-
 *     panel "History" button → opens the existing HistoryModal.
 *   - Cross-entity history needs its own page because there's no
 *     single entity context to anchor it to.
 *
 * Data sources:
 *   - window.api.audit.listRecent({ limit, offset, entityType })
 *   - window.api.audit.countRecent({ entityType })
 *   - store: products / brands / categories (for entity-name lookup)
 *   - store: attributionUsers (for user-name lookup)
 */

import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button, EmptyState, Input, Pagination, Select } from '../../components/ui.jsx';
import { HistoryModal } from '../../components/HistoryModal.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { useUserCaps } from '../../components/Sidebar.jsx';
import { hasCap } from '../../lib/capabilities.js';
import { formatDateTime, timeAgo } from '../../lib/format.js';

/** v0.1.89: the "Who" filter's value for rows written with no account —
 *  this Mac itself (standalone / server admin). Mirrors NO_USER in
 *  main/db/auditLog.js. */
export const NO_USER = '@local';

/**
 * v0.1.89: the feed filters as the IPC wants them. Dates come from
 * <input type="date"> as YYYY-MM-DD in the viewer's own time zone; "to" is
 * inclusive, so it becomes the start of the NEXT day.
 */
export function historyQuery({ entityType = '', userId = '', from = '', to = '', q = '' } = {}) {
  const out = {};
  if (entityType) out.entityType = entityType;
  if (userId) out.userId = userId;
  const day = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  const f = day(from);
  if (f) out.since = f.getTime();
  const t = day(to);
  if (t) { t.setDate(t.getDate() + 1); out.until = t.getTime(); }
  const text = String(q || '').trim();
  if (text) out.q = text;
  return out;
}

const DEFAULT_PAGE_SIZE = 50;

// Entity-type options in the filter dropdown. 'image' rows are
// children of products — they show up in the global feed because the
// audit_log stores them under entity_type='image', entity_id=<productId>.
// Worth surfacing as its own filter so the user can find "every flip
// or set-main someone did" without the product mutations interleaved.
const ENTITY_TYPE_OPTIONS = [
  { value: '',         label: 'All entity types' },
  { value: 'product',  label: 'Products' },
  { value: 'image',    label: 'Images (add/remove/flip/set-main)' },
  { value: 'brand',    label: 'Brands' },
  { value: 'category', label: 'Categories' },
];

// Human-readable label per action — matches the per-entity HistoryModal
// vocabulary so users see consistent wording wherever they look.
const ACTION_LABELS = {
  create: 'Created',
  update: 'Edited',
  delete: 'Deleted',
  'bulk-update': 'Bulk edited',
  'image:add':       'Added image',
  'image:remove':    'Removed image',
  'image:set-main':  'Set as main image',
  'image:reorder':   'Reordered images',
  'image:promote':   'Promoted AI variant',
  'image:flip':      'Flipped image',
  'template:apply':  'Applied overlay template',
};
function actionLabel(action) { return ACTION_LABELS[action] ?? action; }

// Sentence-case names for the entity chip (it used to read PROD / IMG).
const KIND_LABELS = { product: 'Product', image: 'Image', brand: 'Brand', category: 'Category' };

// Every other audited kind (hr_settings, fx_rate, fuel_fill …) has no label of
// its own. Title-case the key — "HR Settings", never "hr_settings".
const TYPE_WORDS = { i: 'I', hr: 'HR', fx: 'FX', po: 'PO', gl: 'GL', khr: 'KHR', usd: 'USD' };
function typeLabel(et) {
  return String(et).split(/[_-]+/).filter(Boolean)
    .map((w) => TYPE_WORDS[w] || w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function History({ embedded = false, initialEntityType = '' } = {}) {
  const attributionUsers = useAppStore((s) => s.attributionUsers);
  const allProducts = useAppStore((s) => s.allProducts);
  const brands = useAppStore((s) => s.brands);
  const categories = useAppStore((s) => s.categories);
  const addToast = useAppStore((s) => s.addToast);
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);

  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [entityType, setEntityType] = useState(initialEntityType);
  // v0.1.89: who / when / text filters.
  const [userFilter, setUserFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  // Clearing history is a System & data settings action on the server
  // (audit:clearHistory → system.manage); the control is hidden from anyone
  // the server would refuse.
  const canClear = hasCap(useUserCaps(), 'system.manage');
  const filters = useMemo(
    () => historyQuery({ entityType, userId: userFilter, from: fromDate, to: toDate, q: debouncedSearch }),
    [entityType, userFilter, fromDate, toDate, debouncedSearch],
  );
  const filtersKey = JSON.stringify(filters);
  const anyFilter = Object.keys(filters).length > 0;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Per-entity drilldown — clicking the entity cell opens the existing
  // HistoryModal scoped to that product/brand. Keeps the cross-entity
  // overview and the deep-dive on separate surfaces.
  const [entityModal, setEntityModal] = useState(null); // { entityType, entityId, title } | null
  // v0.33.0: bump to force the load effect to re-run (after a clear).
  const [reloadNonce, setReloadNonce] = useState(0);

  // Reset to page 1 when the filter changes.
  useEffect(() => { setPage(0); }, [filtersKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const opts = { ...filters, limit: pageSize, offset: page * pageSize };
    Promise.all([
      window.api?.audit.listRecent(opts) ?? Promise.resolve([]),
      window.api?.audit.countRecent(filters) ?? Promise.resolve(0),
    ])
      .then(([rows, count]) => {
        if (cancelled) return;
        const nextTotal = Math.max(0, Number(count) || 0);
        setTotal(nextTotal);
        const nextLastPage = Math.max(0, Math.ceil(nextTotal / pageSize) - 1);
        if (page > nextLastPage) {
          setPage(nextLastPage);
          return; // The page effect fetches the surviving rows with the same stale-request guard.
        }
        setEntries(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        addToast?.(err.message, 'error');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- filtersKey stands for filters
  }, [page, pageSize, filtersKey, addToast, reloadNonce]);

  // v0.33.0: clear / retention. days > 0 deletes entries older than that
  // many days; days === 0 wipes the whole log. Runs server-side, so it
  // clears the shared history for every connected Mac.
  async function handleClearHistory(days) {
    const ok = await confirm({
      title: days > 0 ? `Clear history older than ${days} days?` : 'Clear ALL history?',
      message: days > 0
        ? `Permanently deletes every audit-log entry older than ${days} days. Recent activity is kept.`
        : 'Permanently deletes the ENTIRE history log for every company.',
      detail: 'This affects the shared log on the server — every connected Mac. It can\'t be undone.',
      confirmLabel: days > 0 ? `Clear older than ${days}d` : 'Clear everything',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await window.api.audit.clearHistory(days);
      addToast(`Cleared ${res.deleted} history entr${res.deleted === 1 ? 'y' : 'ies'}`, 'success');
      setPage(0);
      setReloadNonce((n) => n + 1);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  // Build lookup indexes once per data slice so each row render is O(1).
  // allProducts is preferred because it spans all companies — the global
  // History feed shows events from any company the user has access to.
  const productById = useMemo(() => {
    const m = new Map();
    for (const p of allProducts ?? []) m.set(p.id, p);
    return m;
  }, [allProducts]);
  const brandById = useMemo(() => {
    const m = new Map();
    for (const b of brands ?? []) m.set(b.id, b);
    return m;
  }, [brands]);
  const categoryById = useMemo(() => {
    const m = new Map();
    for (const c of categories ?? []) m.set(c.id, c);
    return m;
  }, [categories]);

  function entityLabel(entry) {
    const { entityType: et, entityId } = entry;
    // The server names each row from the live tables across EVERY company
    // (main/db/auditLog.js attachEntityNames). The store's lists below only
    // hold the active company, so they are the fallback for an older server.
    const live = entry.entity;
    const otherCompany = live?.companyName && live.companyId !== activeCompanyId ? live.companyName : null;
    if (live && (et === 'product' || et === 'image')) {
      const kind = et === 'image' ? 'image' : 'product';
      if (live.exists) {
        const subtitle = [live.name, otherCompany].filter(Boolean).join(' · ') || null;
        return { kind, text: live.sku || '(no SKU)', subtitle, productId: entityId };
      }
      const recordedSku = entry.before?.sku || entry.after?.sku || null;
      return { kind, text: recordedSku ? `${recordedSku} (deleted)` : '(deleted product)', subtitle: null, productId: null };
    }
    if (live && (et === 'brand' || et === 'category')) {
      const recorded = entry.before?.name || entry.after?.name || null;
      const gone = et === 'brand' ? '(deleted brand)' : '(deleted category)';
      return {
        kind: et,
        text: live.exists ? (live.name || '(no name)') : (recorded ? `${recorded} (deleted)` : gone),
        subtitle: live.exists ? otherCompany : null,
      };
    }
    if (et === 'product' || et === 'image') {
      const p = productById.get(entityId);
      if (p) return { kind: et === 'image' ? 'image' : 'product', text: p.sku || '(no SKU)', subtitle: p.name || null, productId: p.id };
      return { kind: et === 'image' ? 'image' : 'product', text: '(deleted product)', subtitle: null, productId: null };
    }
    // A deleted brand/category is named from its own audit row when the
    // row carries the name (create/delete snapshots do).
    const recorded = entry.before?.name || entry.after?.name || null;
    if (et === 'brand') {
      const b = brandById.get(entityId);
      return { kind: 'brand', text: b?.name || (recorded ? `${recorded} (deleted)` : '(deleted brand)'), subtitle: null };
    }
    if (et === 'category') {
      const c = categoryById.get(entityId);
      return { kind: 'category', text: c?.name || (recorded ? `${recorded} (deleted)` : '(deleted category)'), subtitle: null };
    }
    // Any other kind (supplier, purchase order, expense …) has no name in the
    // store: show what the audit row recorded, never the raw entity id.
    const recordedName = entry.before?.name || entry.after?.name
      || entry.after?.poNumber || entry.after?.reference || entry.after?.number || null;
    return { kind: et, text: recordedName || (KIND_LABELS[et] || typeLabel(et)), subtitle: null };
  }

  function userLabel(entry) {
    if (!entry.userId) return 'Server admin';
    return attributionUsers?.[entry.userId] ?? 'Unknown user';
  }

  // Click handler — clicking the entity cell drills into that entity's
  // full per-entity history modal. Same component the side-panel uses
  // so the UX is consistent and no extra UI to build.
  function openEntity(entry) {
    const label = entityLabel(entry);
    if (label.kind === 'product' || label.kind === 'image') {
      // For image events the entity_id is the productId, so the
      // entity modal needs entityType='product' to interleave images.
      setEntityModal({
        entityType: 'product',
        entityId: entry.entityId,
        title: label.text + (label.subtitle ? ` · ${label.subtitle}` : ''),
      });
    } else if (label.kind === 'brand') {
      setEntityModal({ entityType: 'brand', entityId: entry.entityId, title: `Brand · ${label.text}` });
    } else if (label.kind === 'category') {
      setEntityModal({ entityType: 'category', entityId: entry.entityId, title: `Category · ${label.text}` });
    }
  }

  function clearFilters() {
    setEntityType(''); setUserFilter(''); setFromDate(''); setToDate(''); setSearch(''); setDebouncedSearch('');
  }

  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const pageStart = total === 0 ? 0 : page * pageSize + 1;
  const pageEnd = Math.min(total, (page + 1) * pageSize);

  return (
    <div className={embedded ? 'settings-page page--history' : 'page page--history'}>
      {embedded ? (
        <div className="section-head" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title" style={{ marginBottom: 2 }}>History</h2>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              System-wide audit log. Per-record history is also available inside each module.
            </p>
          </div>
          <div className="section-head__actions">
            <Button onClick={() => setReloadNonce((n) => n + 1)}>Refresh</Button>
            {canClear ? (
              <Select
                value=""
                aria-label="Clear history"
                title="Delete old audit-log entries to keep the history (and the database) tidy."
                onChange={(e) => {
                  const v = e.target.value;
                  e.target.value = '';
                  if (v === '') return;
                  handleClearHistory(v === 'all' ? 0 : Number(v));
                }}
              >
                <option value="">Clear history…</option>
                <option value="15">Older than 15 days</option>
                <option value="30">Older than 30 days</option>
                <option value="90">Older than 90 days</option>
                <option value="all">Everything</option>
              </Select>
            ) : null}
          </div>
        </div>
      ) : (
      <PageHeader
        title="History"
        subtitle="Every edit anyone made, across all companies. Entries can't be edited; an admin can clear old ones."
        actions={
          <>
            <Button onClick={() => setReloadNonce((n) => n + 1)}>Refresh</Button>
            {/* v0.33.0: retention / clear. Picking an option confirms then
                deletes; the Select snaps back to its placeholder so the
                same option can be re-picked. */}
            {canClear ? (
            <Select
              value=""
              aria-label="Clear history"
              title="Delete old audit-log entries to keep the history (and the database) tidy."
              onChange={(e) => {
                const v = e.target.value;
                e.target.value = '';
                if (v === '') return;
                handleClearHistory(v === 'all' ? 0 : Number(v));
              }}
            >
              <option value="">Clear history…</option>
              <option value="15">Older than 15 days</option>
              <option value="30">Older than 30 days</option>
              <option value="90">Older than 90 days</option>
              <option value="all">Everything</option>
            </Select>
            ) : null}
          </>
        }
      />
      )}

      {/* v0.1.89: what, who, when, and free text. */}
      <div className="toolbar history-page__filters">
        <Select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          aria-label="Filter by entity type"
        >
          {ENTITY_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>
        <Select value={userFilter} onChange={(e) => setUserFilter(e.target.value)} aria-label="Filter by who made the change">
          <option value="">Everyone</option>
          <option value={NO_USER}>Server admin (this Mac)</option>
          {Object.entries(attributionUsers ?? {})
            .sort((a, b) => String(a[1]).localeCompare(String(b[1])))
            .map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Select>
        <label className="history-page__date">
          <span>From</span>
          <Input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} aria-label="From date" />
        </label>
        <label className="history-page__date">
          <span>To</span>
          <Input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} aria-label="To date" />
        </label>
        <Input
          type="search"
          className="history-page__search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search SKU, name or value"
          aria-label="Search history"
        />
        {anyFilter || search ? (
          <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>
        ) : null}
      </div>

      {error ? (
        <div className="history-page__error">{error}</div>
      ) : null}

      {!loading && entries.length === 0 ? (
        <EmptyState
          title={anyFilter ? 'Nothing matches these filters' : 'No history yet'}
          body={anyFilter ? 'Widen the dates, pick everyone, or clear the search.' : "Make an edit anywhere in the app — products, brands, categories, images — and it'll show up here."}
          action={anyFilter ? <Button onClick={clearFilters}>Clear filters</Button> : null}
        />
      ) : (
        <>
          <div className="history-page__count">
            {loading
              ? 'Loading…'
              : total === 0
                ? '0 events'
                : `Showing ${pageStart}–${pageEnd} of ${total.toLocaleString()} event${total === 1 ? '' : 's'}`}
          </div>

          <div className="data-table-wrap">
            <table className="data-table history-page__table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Entity</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const lbl = entityLabel(entry);
                  const drillable = lbl.kind === 'product' || lbl.kind === 'image' || lbl.kind === 'brand' || lbl.kind === 'category';
                  return (
                    <tr key={entry.id}>
                      <td className="history-page__when" title={formatDateTime(entry.createdAt)}>
                        {timeAgo(entry.createdAt)}
                      </td>
                      <td>{userLabel(entry)}</td>
                      <td>
                        {drillable ? (
                          <button
                            type="button"
                            className="history-page__entity-link"
                            onClick={() => openEntity(entry)}
                            title={`Open full history for ${lbl.text}`}
                          >
                            <span className={`history-page__entity-kind history-page__entity-kind--${lbl.kind}`}>
                              {KIND_LABELS[lbl.kind] || lbl.kind}
                            </span>
                            <span className="history-page__entity-text">
                              {lbl.text}
                              {lbl.subtitle ? <span className="muted"> · {lbl.subtitle}</span> : null}
                            </span>
                          </button>
                        ) : (
                          <span className="history-page__entity-text muted">{lbl.text}</span>
                        )}
                      </td>
                      <td>{actionLabel(entry.action)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {total > 0 ? (
            <Pagination
              total={total}
              pageStart={pageStart - 1}
              pageEnd={pageEnd}
              currentPage={page}
              maxPage={lastPage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
            />
          ) : null}
        </>
      )}

      {entityModal ? (
        <HistoryModal
          open={!!entityModal}
          onClose={() => setEntityModal(null)}
          entityType={entityModal.entityType}
          entityId={entityModal.entityId}
          title={entityModal.title}
        />
      ) : null}
    </div>
  );
}
