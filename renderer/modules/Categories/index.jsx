/**
 * Categories — Multi-Layer Category Tree Manager.
 *
 * Embeddable `CategoriesBody` is mounted inside Settings → Categories;
 * `Categories` wraps it with `.page` + `PageHeader` for standalone routes.
 *
 * Supports:
 * - Hierarchical parent/child categories with collapsible tree view
 * - Quick add with parent selector + inline `+ Sub` creation under any node
 * - Per-row inline `Move`, `Rename` (with optimistic-concurrency conflict
 *   resolution), and `Delete` (children safely re-parented up one level)
 * - Bulk Organize toolbar when 1+ categories are checked: bulk move under
 *   any valid parent (`window.api.categories.bulkSetParent`) or bulk delete
 * - Search across names & full breadcrumb paths (`Tiles › 300x600mm`)
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import {
  Button, EmptyState, Input, Modal, Pagination, paginate,
} from '../../components/ui.jsx';
import { SearchableSelect } from '../../components/SearchableSelect.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { resolveSaveConflict } from '../../components/ConflictModal.jsx';
import { allIds, nextSelection } from '../../lib/listTools.js';
import {
  buildCategoryTree,
  flattenCategoryTree,
  getInvalidParentIds,
} from '../../lib/categoryTree.js';
import './categories.css';

const SORT_OPTIONS = [
  { value: 'name', label: 'Name A–Z' },
  { value: 'nameDesc', label: 'Name Z–A' },
  { value: 'usage', label: 'Most products first' },
];

function compareBySortKey(a, b, sortKey) {
  if (sortKey === 'usage') {
    const diff = (b.totalProductCount || 0) - (a.totalProductCount || 0);
    if (diff !== 0) return diff;
  }
  const cmp = String(a?.name ?? '').localeCompare(String(b?.name ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  return sortKey === 'nameDesc' ? -cmp : cmp;
}

/**
 * Flatten a category tree in depth-first order, sorting siblings at each level
 * by `sortKey` and skipping children of any node in `collapsedIds`.
 */
function buildVisibleTreeRows(roots, sortKey, collapsedIds) {
  const rows = [];
  function visit(nodes) {
    const ordered = [...nodes].sort((a, b) => compareBySortKey(a, b, sortKey));
    for (const node of ordered) {
      rows.push(node);
      if (node.children.length > 0 && !collapsedIds.has(node.id)) {
        visit(node.children);
      }
    }
  }
  visit(roots);
  return rows;
}

/**
 * Embeddable body — no PageHeader, no outer .page wrapper.
 */
export function CategoriesBody({ autoFocus = false, addModalOpen, onOpenAddModal, onCloseAddModal }) {
  const categories = useAppStore((s) => s.categories);
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const allProducts = useAppStore((s) => s.allProducts);
  const createCategory = useAppStore((s) => s.createCategory);
  const updateCategory = useAppStore((s) => s.updateCategory);
  const removeCategory = useAppStore((s) => s.removeCategory);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const setCategoryFilterUnassigned = useAppStore((s) => s.setCategoryFilterUnassigned);
  const addToast = useAppStore((s) => s.addToast);
  const refreshCategories = useAppStore((s) => s.refreshCategories);
  const refreshProducts = useAppStore((s) => s.refreshProducts);

  // Add Category modal & inputs
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const isAddOpen = addModalOpen !== undefined ? addModalOpen : internalAddOpen;
  const closeAdd = () => {
    setNewName('');
    setNewParentId('');
    if (onCloseAddModal) onCloseAddModal();
    else setInternalAddOpen(false);
  };
  const openAdd = () => {
    if (onOpenAddModal) onOpenAddModal();
    else setInternalAddOpen(true);
  };
  const [newName, setNewName] = useState('');
  const [newParentId, setNewParentId] = useState('');

  // Inline rename
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const editContext = useRef(null);

  // Inline move
  const [movingId, setMovingId] = useState(null);
  const [moveTargetId, setMoveTargetId] = useState('');

  // Inline "+ Sub" creation right under a parent row
  const [addingSubParentId, setAddingSubParentId] = useState(null);
  const [subName, setSubName] = useState('');

  // Tree collapse state (Set of collapsed parent IDs)
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());

  // Bulk organize state
  const [bulkParentId, setBulkParentId] = useState('');
  const [bulkMoving, setBulkMoving] = useState(false);

  const [busy, setBusy] = useState(false);

  // Search / sort / multi-select state
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('name');
  const [selection, setSelection] = useState({ ids: [], lastIndex: null });
  const selected = selection.ids;
  const [deleting, setDeleting] = useState(false);

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    editContext.current = null;
    setEditingId(null);
    setEditingName('');
    setMovingId(null);
    setMoveTargetId('');
    setAddingSubParentId(null);
    setSubName('');
    setNewParentId('');
    setBulkParentId('');
    setCollapsedIds(new Set());
  }, [activeCompanyId]);

  // Tree structures
  const { roots, byId } = useMemo(() => buildCategoryTree(categories), [categories]);
  const flatTree = useMemo(() => flattenCategoryTree(categories), [categories]);

  const parentIdsWithChildren = useMemo(
    () => flatTree.filter((n) => n.hasChildren).map((n) => n.id),
    [flatTree],
  );
  const hasAnyHierarchy = parentIdsWithChildren.length > 0;
  const allCollapsed = hasAnyHierarchy && parentIdsWithChildren.every((id) => collapsedIds.has(id));
  const allExpanded = !hasAnyHierarchy || parentIdsWithChildren.every((id) => !collapsedIds.has(id));

  const trimmedSearch = search.trim().toLowerCase();
  const isSearching = trimmedSearch.length > 0;

  // Ordered rows to display (tree-ordered when browsing, flat breadcrumb matches when searching)
  const displayRows = useMemo(() => {
    if (isSearching) {
      const matches = flatTree.filter(
        (node) =>
          String(node.name ?? '').toLowerCase().includes(trimmedSearch)
          || String(node.pathLabel ?? '').toLowerCase().includes(trimmedSearch),
      );
      return matches.sort((a, b) => compareBySortKey(a, b, sortKey));
    }
    return buildVisibleTreeRows(roots, sortKey, collapsedIds);
  }, [isSearching, flatTree, trimmedSearch, roots, sortKey, collapsedIds]);

  const { currentPage, maxPage, pageStart, pageEnd } = useMemo(
    () => paginate(displayRows.length, page, pageSize),
    [displayRows.length, page, pageSize],
  );
  const visible = useMemo(
    () => displayRows.slice(pageStart, pageEnd),
    [displayRows, pageStart, pageEnd],
  );
  const visibleIds = useMemo(() => allIds(visible), [visible]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));

  useEffect(() => {
    setSelection({ ids: [], lastIndex: null });
  }, [search, sortKey, page, pageSize]);

  // Valid parent targets for bulk move (exclude selected items + their descendants)
  const bulkInvalidParentIds = useMemo(
    () => getInvalidParentIds(categories, selected),
    [categories, selected],
  );
  const bulkValidTargets = useMemo(
    () => flatTree.filter((n) => !bulkInvalidParentIds.has(n.id)),
    [flatTree, bulkInvalidParentIds],
  );

  // Reset stale parent selections if a category is deleted
  useEffect(() => {
    if (newParentId && !byId.has(newParentId)) setNewParentId('');
  }, [newParentId, byId]);

  // Reset bulkParentId if it becomes invalid due to selection changes
  useEffect(() => {
    if (bulkParentId && (bulkInvalidParentIds.has(bulkParentId) || !byId.has(bulkParentId))) {
      setBulkParentId('');
    }
  }, [bulkParentId, bulkInvalidParentIds, byId]);

  // Valid parent targets for single-row Move
  const singleMoveInvalidIds = useMemo(
    () => (movingId ? getInvalidParentIds(categories, movingId) : new Set()),
    [categories, movingId],
  );
  const singleMoveValidTargets = useMemo(
    () => (movingId ? flatTree.filter((n) => !singleMoveInvalidIds.has(n.id)) : []),
    [flatTree, movingId, singleMoveInvalidIds],
  );

  const unassignedCount = useMemo(
    () => allProducts.filter((p) => !p.categoryId).length,
    [allProducts],
  );

  function expandId(id) {
    if (!id) return;
    setCollapsedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function toggleCollapse(id) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function expandAll() {
    setCollapsedIds(new Set());
  }

  function collapseAll() {
    setCollapsedIds(new Set(parentIdsWithChildren));
  }

  function onRowSelect(index, e) {
    const shiftKey = !!(e.shiftKey ?? e.nativeEvent?.shiftKey);
    const metaKey = !!(e.metaKey || e.ctrlKey || e.nativeEvent?.metaKey || e.nativeEvent?.ctrlKey);
    setSelection((prev) => {
      const next = nextSelection({
        selected: prev.ids,
        ids: visibleIds,
        index,
        lastIndex: prev.lastIndex,
        shiftKey,
        metaKey,
      });
      return { ids: next.selected, lastIndex: next.lastIndex };
    });
  }

  function toggleAllVisible() {
    setSelection((prev) => {
      const all = visibleIds.length > 0 && visibleIds.every((id) => prev.ids.includes(id));
      const ids = all
        ? prev.ids.filter((id) => !visibleIds.includes(id))
        : Array.from(new Set([...prev.ids, ...visibleIds]));
      return { ids, lastIndex: prev.lastIndex };
    });
  }

  useEffect(() => {
    function onKey(e) {
      const typing = e.target?.matches?.('input, textarea, select, [contenteditable="true"]');
      if (e.key === 'Escape' && !typing) { setSelection({ ids: [], lastIndex: null }); return; }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'a' || e.key === 'A') && !typing) {
        e.preventDefault();
        setSelection((prev) => ({ ids: visibleIds, lastIndex: prev.lastIndex }));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visibleIds]);

  const selectedCategories = useMemo(
    () => flatTree.filter((c) => selected.includes(c.id)),
    [flatTree, selected],
  );

  if (!activeCompanyId) {
    return <NoCompanyState purpose="manage its categories" />;
  }

  async function handleAdd() {
    const name = newName.trim();
    if (!name) return;
    const parentId = newParentId || null;
    setBusy(true);
    try {
      await createCategory({ name, parentId });
      setNewName('');
      if (parentId) expandId(parentId);
      const parentName = parentId ? byId.get(parentId)?.name : null;
      addToast(parentName ? `Added ${name} under ${parentName}` : `Added ${name}`, 'success');
      closeAdd();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function startAddSub(parentCat) {
    cancelEdit();
    cancelMove();
    expandId(parentCat.id);
    setAddingSubParentId(parentCat.id);
    setSubName('');
  }

  function cancelAddSub() {
    setAddingSubParentId(null);
    setSubName('');
  }

  async function saveAddSub(parentCat) {
    const name = subName.trim();
    if (!name) return;
    setBusy(true);
    try {
      await createCategory({ name, parentId: parentCat.id });
      setSubName('');
      expandId(parentCat.id);
      addToast(`Added ${name} under ${parentCat.name}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(c) {
    cancelMove();
    cancelAddSub();
    editContext.current = { id: c.id, updatedAt: c.updatedAt };
    setEditingId(c.id);
    setEditingName(c.name);
  }

  async function saveEdit() {
    if (!editingId) return;
    const next = editingName.trim();
    if (!next) { addToast('Name can\'t be empty', 'error'); return; }
    setBusy(true);
    try {
      const snapshot = editContext.current;
      try {
        await updateCategory(snapshot.id, { name: next, expectedUpdatedAt: snapshot.updatedAt });
      } catch (error) {
        const result = await resolveSaveConflict(error, {
          refresh: async () => {
            const latest = await window.api.categories.list(activeCompanyId);
            const fresh = latest.find((c) => c.id === snapshot.id);
            await refreshCategories();
            if (!fresh) throw new Error('Category no longer exists');
            if (editContext.current === snapshot) {
              editContext.current = { id: fresh.id, updatedAt: fresh.updatedAt };
              setEditingName(fresh.name);
            }
            return fresh;
          },
          overwrite: () => updateCategory(snapshot.id, { name: next }),
        });
        if (result.choice !== 'overwrite') return;
      }
      addToast('Saved', 'success');
      if (editContext.current === snapshot) cancelEdit();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function cancelEdit() {
    editContext.current = null;
    setEditingId(null);
    setEditingName('');
  }

  function startMove(c) {
    cancelEdit();
    cancelAddSub();
    setMovingId(c.id);
    setMoveTargetId(c.parentId || '');
  }

  function cancelMove() {
    setMovingId(null);
    setMoveTargetId('');
  }

  async function saveMove(c) {
    const nextParentId = moveTargetId || null;
    if ((c.parentId || null) === nextParentId) {
      cancelMove();
      return;
    }
    setBusy(true);
    try {
      await window.api.categories.setParent(c.id, nextParentId);
      await Promise.all([refreshCategories?.(), refreshProducts?.()]);
      if (nextParentId) expandId(nextParentId);
      const targetName = nextParentId ? byId.get(nextParentId)?.name : null;
      addToast(
        targetName ? `Moved "${c.name}" under ${targetName}` : `Moved "${c.name}" to top level`,
        'success',
      );
      cancelMove();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkMove() {
    if (selected.length === 0) return;
    const targetParentId = bulkParentId || null;
    setBulkMoving(true);
    try {
      await window.api.categories.bulkSetParent(selected, targetParentId);
      await Promise.all([refreshCategories?.(), refreshProducts?.()]);
      if (targetParentId) expandId(targetParentId);
      const count = selected.length;
      const noun = count === 1 ? 'category' : 'categories';
      const targetName = targetParentId ? byId.get(targetParentId)?.name : null;
      addToast(
        targetName
          ? `Moved ${count} ${noun} under ${targetName}`
          : `Moved ${count} ${noun} to top level`,
        'success',
      );
      setSelection({ ids: [], lastIndex: null });
      setBulkParentId('');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBulkMoving(false);
    }
  }

  async function handleDelete(c) {
    const inUse = (c.productCount ?? 0) > 0;
    const childCount = c.children?.length || 0;
    const parts = [];
    if (inUse) {
      parts.push(
        `${c.productCount} product${c.productCount === 1 ? '' : 's'} reference this category. Their category will be cleared (the products themselves are kept).`,
      );
    } else {
      parts.push('No products directly reference this category.');
    }
    if (childCount > 0) {
      parts.push(
        `${childCount} sub-categor${childCount === 1 ? 'y' : 'ies'} will be moved up one level.`,
      );
    }
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      message: parts.join(' '),
      detail: 'This cannot be undone.',
      danger: true,
      confirmLabel: 'Delete category',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await removeCategory(c.id);
      if (newParentId === c.id) setNewParentId('');
      if (addingSubParentId === c.id) cancelAddSub();
      if (movingId === c.id) cancelMove();
      addToast(`Deleted ${c.name}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedCategories.length === 0) return;
    const count = selectedCategories.length;
    const affected = selectedCategories.reduce((n, c) => n + (c.productCount || 0), 0);
    const noun = count === 1 ? 'category' : 'categories';
    const ok = await confirm({
      title: `Delete ${count} ${noun}?`,
      message: affected > 0
        ? `${count} ${noun} will be deleted. ${affected} product${affected === 1 ? ' uses' : 's use'} them and will lose their category — their photos and other details are not affected.`
        : `${count} ${noun} will be deleted. No products use them.`,
      detail: 'This cannot be undone.',
      danger: true,
      confirmLabel: `Delete ${count}`,
    });
    if (!ok) return;

    setDeleting(true);
    let deleted = 0;
    const failed = [];
    for (const c of selectedCategories) {
      try {
        await window.api.categories.remove(c.id);
        deleted += 1;
      } catch (err) {
        failed.push({ name: c.name, error: err.message });
      }
    }
    await Promise.all([refreshCategories?.(), refreshProducts?.()]);
    setSelection({ ids: [], lastIndex: null });
    setDeleting(false);

    if (failed.length === 0) {
      addToast(`Deleted ${deleted} ${deleted === 1 ? 'category' : 'categories'}`, 'success');
    } else {
      const first = failed[0];
      const more = failed.length > 1 ? ` (and ${failed.length - 1} more)` : '';
      addToast(`Deleted ${deleted} of ${count} — “${first.name}” ${first.error}${more}`, 'info');
    }
  }

  const bulkBusy = deleting || bulkMoving;

  return (
    <section className="categories-page">
      {categories.length === 0 ? (
        <EmptyState
          title="No categories yet"
          body="Organize products in layers, e.g. Tiles › 300x600mm or Faucet & Accessories."
          action={<Button variant="primary" onClick={openAdd}>+ New category</Button>}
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
                placeholder="Search categories…"
                aria-label="Search categories"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              />
            </div>
            <div style={{ width: 175 }}>
              <SearchableSelect
                value={sortKey}
                options={SORT_OPTIONS}
                onChange={(v) => { setSortKey(v || 'name'); setPage(0); }}
                placeholder="Sort categories"
              />
            </div>
            {hasAnyHierarchy && !isSearching ? (
              <div className="categories-toolbar__tree-btns">
                <Button size="sm" onClick={expandAll} disabled={allExpanded}>
                  Expand all
                </Button>
                <Button size="sm" onClick={collapseAll} disabled={allCollapsed}>
                  Collapse all
                </Button>
              </div>
            ) : null}
            <label className="list-tools__all">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} />
              <span>Select all visible</span>
            </label>
            <div className="toolbar__spacer" />
            {addModalOpen === undefined ? (
              <Button size="sm" variant="primary" onClick={openAdd}>+ New category</Button>
            ) : null}
            <button
              type="button"
              className="chip list-tools__unassigned"
              onClick={() => { setCategoryFilterUnassigned?.(); setActiveModule('library'); }}
              title={`${unassignedCount} product${unassignedCount === 1 ? '' : 's'} have no category — open them in the Product Library to fix them`}
            >
              All · Uncategorized ({unassignedCount})
            </button>
          </div>

          {selected.length > 0 ? (
            <div className="list-bulk-bar categories-bulk-bar">
              <span className="list-bulk-bar__count">{selected.length} selected</span>
              <div className="categories-bulk-bar__move">
                <span className="categories-bulk-bar__label">Move under:</span>
                <div className="categories-bulk-bar__select">
                  <SearchableSelect
                    value={bulkParentId}
                    options={bulkValidTargets}
                    getValue={(c) => c.id}
                    getLabel={(c) => c.pathLabel}
                    getSearchText={(c) => `${c.pathLabel} ${c.name}`}
                    onChange={(v) => setBulkParentId(v || '')}
                    emptyLabel="Top-level (no parent)"
                    emptyValue=""
                    placeholder="Pick target parent…"
                    disabled={bulkBusy}
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleBulkMove}
                  disabled={bulkBusy}
                >
                  {bulkMoving ? 'Moving…' : 'Move selected'}
                </Button>
              </div>
              <div className="list-bulk-bar__spacer" />
              <Button size="sm" variant="danger" onClick={handleBulkDelete} disabled={bulkBusy}>
                {deleting ? 'Deleting…' : `Delete ${selected.length}`}
              </Button>
              <Button
                size="sm"
                onClick={() => setSelection({ ids: [], lastIndex: null })}
                disabled={bulkBusy}
              >
                Clear
              </Button>
            </div>
          ) : null}

          {displayRows.length === 0 ? (
            <EmptyState title="No matches" body={`Nothing matches "${search}". Try a shorter search.`} />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table categories-table">
                <thead>
                  <tr>
                    <th className="is-check">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleAllVisible}
                        aria-label="Select all visible"
                        title="Select all visible"
                      />
                    </th>
                    <th>Category</th>
                    <th className="is-num">Products</th>
                    <th className="is-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((c, index) => {
                    const isEditing = editingId === c.id;
                    const isMoving = movingId === c.id;
                    const isSelected = selected.includes(c.id);
                    const isCollapsed = collapsedIds.has(c.id);
                    const indentPx = isSearching ? 0 : c.depth * 24;
                    const directCount = c.productCount || 0;

                    return (
                      <Fragment key={c.id}>
                        <tr className={isSelected ? 'is-selected' : undefined}>
                          <td className="is-check">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => onRowSelect(index, e)}
                              aria-label={`Select ${c.name}`}
                            />
                          </td>

                          {isEditing ? (
                            <>
                              <td>
                                <div
                                  className="categories-tree__cell"
                                  style={indentPx > 0 ? { paddingLeft: indentPx } : undefined}
                                >
                                  <Input
                                    aria-label={`Rename ${c.name}`}
                                    value={editingName}
                                    onChange={(e) => setEditingName(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') saveEdit();
                                      if (e.key === 'Escape') cancelEdit();
                                    }}
                                    disabled={busy}
                                    autoFocus
                                  />
                                </div>
                              </td>
                              <td className="is-num categories-tree__count">
                                {directCount}
                                {c.hasChildren ? (
                                  <span className="categories-tree__count-total">
                                    {c.totalProductCount} total
                                  </span>
                                ) : null}
                              </td>
                              <td className="is-actions">
                                <Button size="sm" onClick={cancelEdit} disabled={busy}>Cancel</Button>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={saveEdit}
                                  disabled={busy || !editingName.trim()}
                                >
                                  Save
                                </Button>
                              </td>
                            </>
                          ) : isMoving ? (
                            <>
                              <td>
                                <div
                                  className="categories-tree__cell"
                                  style={indentPx > 0 ? { paddingLeft: indentPx } : undefined}
                                >
                                  <div className="categories-tree__move-row">
                                    <span className="categories-list__name">{c.name}</span>
                                    <span className="muted">→</span>
                                    <div className="categories-tree__move-select">
                                      <SearchableSelect
                                        value={moveTargetId}
                                        options={singleMoveValidTargets}
                                        getValue={(target) => target.id}
                                        getLabel={(target) => target.pathLabel}
                                        getSearchText={(target) => `${target.pathLabel} ${target.name}`}
                                        onChange={(v) => setMoveTargetId(v || '')}
                                        emptyLabel="Top-level (no parent)"
                                        emptyValue=""
                                        placeholder="Pick target parent…"
                                        disabled={busy}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="is-num categories-tree__count">
                                {directCount}
                                {c.hasChildren ? (
                                  <span className="categories-tree__count-total">
                                    {c.totalProductCount} total
                                  </span>
                                ) : null}
                              </td>
                              <td className="is-actions">
                                <Button size="sm" onClick={cancelMove} disabled={busy}>Cancel</Button>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={() => saveMove(c)}
                                  disabled={busy}
                                >
                                  Move
                                </Button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td>
                                <div
                                  className="categories-tree__cell"
                                  style={indentPx > 0 ? { paddingLeft: indentPx } : undefined}
                                >
                                  {!isSearching ? (
                                    <span
                                      className={
                                        c.depth > 0
                                          ? 'categories-tree__branch categories-tree__branch--nested'
                                          : 'categories-tree__branch'
                                      }
                                    >
                                      {c.hasChildren ? (
                                        <button
                                          type="button"
                                          className="categories-tree__toggle"
                                          onClick={() => toggleCollapse(c.id)}
                                          aria-label={isCollapsed ? `Expand ${c.name}` : `Collapse ${c.name}`}
                                          aria-expanded={!isCollapsed}
                                          title={isCollapsed ? 'Expand sub-categories' : 'Collapse sub-categories'}
                                        >
                                          {isCollapsed ? '▸' : '▾'}
                                        </button>
                                      ) : (
                                        <span className="categories-tree__toggle-spacer" aria-hidden="true" />
                                      )}
                                    </span>
                                  ) : null}
                                  <div className="categories-tree__name-wrap">
                                    <div className="categories-tree__name-row">
                                      <button
                                        type="button"
                                        className="categories-list__name"
                                        onClick={() => startEdit(c)}
                                        title="Click to rename"
                                      >
                                        {isSearching && c.depth > 0 ? c.pathLabel : c.name}
                                      </button>
                                      {c.hasChildren ? (
                                        <span
                                          className="categories-tree__sub-badge"
                                          title={`${c.children.length} direct sub-categor${c.children.length === 1 ? 'y' : 'ies'}`}
                                        >
                                          {c.children.length} sub
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="is-num categories-tree__count">
                                {directCount} {directCount === 1 ? 'product' : 'products'}
                                {c.hasChildren ? (
                                  <span className="categories-tree__count-total">
                                    {c.totalProductCount} total
                                  </span>
                                ) : null}
                              </td>
                              <td className="is-actions">
                                <Button
                                  size="sm"
                                  onClick={() => startAddSub(c)}
                                  disabled={busy}
                                  title={`Add a sub-category under "${c.name}"`}
                                >
                                  + Sub
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => startMove(c)}
                                  disabled={busy}
                                  title={`Change parent of "${c.name}"`}
                                >
                                  Move
                                </Button>
                                <Button size="sm" onClick={() => startEdit(c)} disabled={busy}>
                                  Rename
                                </Button>
                                <Button size="sm" variant="danger" onClick={() => handleDelete(c)} disabled={busy}>
                                  Delete
                                </Button>
                              </td>
                            </>
                          )}
                        </tr>

                        {addingSubParentId === c.id ? (
                          <tr className="categories-tree__inline-sub-row">
                            <td />
                            <td colSpan={2}>
                              <div
                                className="categories-tree__inline-sub"
                                style={{ paddingLeft: (isSearching ? 1 : c.depth + 1) * 24 }}
                              >
                                <span className="muted" aria-hidden="true">└</span>
                                <Input
                                  aria-label={`New sub-category under ${c.name}`}
                                  placeholder={`New sub-category under ${c.name}, then press Enter`}
                                  value={subName}
                                  onChange={(e) => setSubName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') saveAddSub(c);
                                    if (e.key === 'Escape') cancelAddSub();
                                  }}
                                  disabled={busy}
                                  autoFocus
                                />
                              </div>
                            </td>
                            <td className="is-actions">
                              <Button size="sm" onClick={cancelAddSub} disabled={busy}>Done</Button>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => saveAddSub(c)}
                                disabled={busy || !subName.trim()}
                              >
                                Add
                              </Button>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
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

      <Modal open={isAddOpen} title="New Category" onClose={closeAdd}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Category Name *</span>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) handleAdd(); }}
              aria-label="New category name"
              placeholder="e.g. Porcelain Tiles or 600x600mm"
              disabled={busy}
              autoFocus={autoFocus || isAddOpen}
            />
          </label>
          <label className="field">
            <span className="field__label">Parent Category (optional)</span>
            <SearchableSelect
              value={newParentId}
              options={flatTree}
              getValue={(c) => c.id}
              getLabel={(c) => c.pathLabel}
              getSearchText={(c) => `${c.pathLabel} ${c.name}`}
              onChange={(v) => setNewParentId(v || '')}
              emptyLabel="Top-level category"
              emptyValue=""
              placeholder="Top-level category"
              disabled={busy}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <Button onClick={closeAdd} disabled={busy}>Cancel</Button>
            <Button variant="primary" onClick={handleAdd} disabled={busy || !newName.trim()}>
              {busy ? 'Creating…' : 'Create Category'}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}

/**
 * Stand-alone page variant — wraps CategoriesBody with the usual
 * .page chrome + PageHeader matching Brands.
 */
export function Categories() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  return (
    <div className="page">
      <PageHeader
        title="Categories"
        subtitle="Organize products in layers (e.g. Tiles › 300x600mm). Select rows to bulk-move or click a name to rename."
        actions={(
          <Button variant="primary" onClick={() => setAddModalOpen(true)}>
            + New category
          </Button>
        )}
      />
      <CategoriesBody
        addModalOpen={addModalOpen}
        onOpenAddModal={() => setAddModalOpen(true)}
        onCloseAddModal={() => setAddModalOpen(false)}
      />
    </div>
  );
}
