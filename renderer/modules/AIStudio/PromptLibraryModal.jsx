/**
 * Overhauled Prompt & Preset Library Modal:
 *   - Browse & filter Built-in presets alongside your Custom presets
 *   - Filter tabs: All / My Custom / Built-in / Enabled
 *   - Create (`+ New preset`), Edit, Duplicate, and Delete Custom presets directly inside the modal
 *   - Enable / Disable which presets appear as quick pills in AI Studio Composer
 *   - Visual effect swatches & "what it changes" badges on every preset
 */

import { useMemo, useState } from 'react';
import { Modal, Button, Input, Textarea, Badge } from '../../components/ui.jsx';
import { useAppStore } from '../../store/index.js';
import { confirm } from '../../components/ConfirmModal.jsx';
import {
  PROMPT_LIBRARY,
  PROMPT_CATEGORIES,
  loadPresetPrefs,
  savePresetPrefs,
} from '../../lib/promptLibrary.js';

const VARIABLE_TOKENS = ['{sku}', '{name}', '{brand}', '{color}', '{category}', '{description}'];

export function PromptLibraryModal({
  open,
  onClose,
  onUse,
  companyId,
  customPrompts: propCustomPrompts,
  presetPrefs: propPresetPrefs,
  onPresetPrefsChange,
  onSaved,
}) {
  const storePrompts = useAppStore((s) => s.aiPrompts);
  const addToast = useAppStore((s) => s.addToast);

  const customPrompts = useMemo(
    () => propCustomPrompts ?? storePrompts ?? [],
    [propCustomPrompts, storePrompts],
  );
  const [localPrefs, setLocalPrefs] = useState(() => loadPresetPrefs(companyId));
  const presetPrefs = propPresetPrefs ?? localPrefs;

  const [sourceTab, setSourceTab] = useState('all'); // 'all' | 'custom' | 'builtin' | 'enabled'
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState(null);

  // Inline create / edit form state (`null` when closed)
  const [editor, setEditor] = useState(null); // null | { id?: string, name: string, body: string }
  const [editorSaving, setEditorSaving] = useState(false);

  const disabledCustomSet = useMemo(
    () => new Set(presetPrefs?.disabledCustomIds || []),
    [presetPrefs],
  );
  const enabledBuiltinSet = useMemo(
    () => new Set(presetPrefs?.enabledBuiltinIds || []),
    [presetPrefs],
  );

  function updatePrefs(nextPrefs) {
    savePresetPrefs(companyId, nextPrefs);
    setLocalPrefs(nextPrefs);
    onPresetPrefsChange?.(nextPrefs);
  }

  function togglePresetEnabled(item, checked) {
    if (item.source === 'custom') {
      const next = new Set(disabledCustomSet);
      if (checked) next.delete(item.id);
      else next.add(item.id);
      updatePrefs({ ...presetPrefs, disabledCustomIds: [...next] });
    } else {
      const next = new Set(enabledBuiltinSet);
      if (checked) next.add(item.id);
      else next.delete(item.id);
      updatePrefs({ ...presetPrefs, enabledBuiltinIds: [...next] });
    }
  }

  const allItems = useMemo(() => {
    const customList = (customPrompts || []).map((p) => ({
      id: p.id,
      source: 'custom',
      category: 'My Custom Presets',
      label: p.name,
      body: p.body,
      effect: null,
      swatch: null,
      enabled: !disabledCustomSet.has(p.id),
      raw: p,
    }));
    const builtinList = PROMPT_LIBRARY.map((b) => ({
      id: b.id,
      source: 'builtin',
      category: b.category,
      label: b.label,
      body: b.body,
      effect: b.effect,
      swatch: b.swatch,
      enabled: enabledBuiltinSet.has(b.id),
      raw: b,
    }));
    return [...customList, ...builtinList];
  }, [customPrompts, disabledCustomSet, enabledBuiltinSet]);

  const enabledCount = useMemo(() => allItems.filter((i) => i.enabled).length, [allItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems.filter((item) => {
      if (sourceTab === 'custom' && item.source !== 'custom') return false;
      if (sourceTab === 'builtin' && item.source !== 'builtin') return false;
      if (sourceTab === 'enabled' && !item.enabled) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q)
        || item.body.toLowerCase().includes(q)
        || item.category.toLowerCase().includes(q)
        || (item.effect || '').toLowerCase().includes(q)
      );
    });
  }, [allItems, sourceTab, categoryFilter, query]);

  const grouped = useMemo(() => {
    const order = ['My Custom Presets', ...PROMPT_CATEGORIES];
    const map = new Map();
    for (const c of order) map.set(c, []);
    for (const item of filtered) {
      if (!map.has(item.category)) map.set(item.category, []);
      map.get(item.category).push(item);
    }
    return Array.from(map.entries()).filter(([, items]) => items.length > 0);
  }, [filtered]);

  function handleBulkToggleVisible(enable) {
    const nextDisabled = new Set(disabledCustomSet);
    const nextEnabledBuiltin = new Set(enabledBuiltinSet);
    for (const item of filtered) {
      if (item.source === 'custom') {
        if (enable) nextDisabled.delete(item.id);
        else nextDisabled.add(item.id);
      } else {
        if (enable) nextEnabledBuiltin.add(item.id);
        else nextEnabledBuiltin.delete(item.id);
      }
    }
    updatePrefs({
      disabledCustomIds: [...nextDisabled],
      enabledBuiltinIds: [...nextEnabledBuiltin],
    });
  }

  function handleUse(item) {
    onUse?.(item.body);
    addToast(`Loaded "${item.label}" into prompt`, 'info');
    onClose?.();
  }

  async function handleSaveEditor(e) {
    e?.preventDefault?.();
    if (!companyId) { addToast('Select a company first', 'error'); return; }
    const name = (editor?.name ?? '').trim();
    const body = (editor?.body ?? '').trim();
    if (!name || !body) return;
    setEditorSaving(true);
    try {
      if (editor?.id) {
        await window.api.ai.updatePrompt(editor.id, { name, body });
        addToast(`Updated preset "${name}"`, 'success');
      } else {
        await window.api.ai.createPrompt({ companyId, name, body });
        addToast(`Created preset "${name}"`, 'success');
      }
      setEditor(null);
      await onSaved?.();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setEditorSaving(false);
    }
  }

  async function handleCloneBuiltin(item) {
    if (!companyId) { addToast('Select a company first', 'error'); return; }
    setSavingId(item.id);
    try {
      await window.api.ai.createPrompt({ companyId, name: item.label, body: item.body });
      addToast(`Cloned "${item.label}" to My Custom Presets`, 'success');
      await onSaved?.();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function handleDuplicateCustom(item) {
    if (!companyId) return;
    setSavingId(item.id);
    try {
      await window.api.ai.createPrompt({
        companyId,
        name: `${item.label} (copy)`,
        body: item.body,
      });
      addToast(`Duplicated "${item.label}"`, 'success');
      await onSaved?.();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteCustom(item) {
    const ok = await confirm({
      title: `Delete preset "${item.label}"?`,
      detail: 'This removes the custom preset from this company.',
      danger: true,
      confirmLabel: 'Delete preset',
    });
    if (!ok) return;
    try {
      await window.api.ai.removePrompt(item.id);
      if (disabledCustomSet.has(item.id)) {
        const next = new Set(disabledCustomSet);
        next.delete(item.id);
        updatePrefs({ ...presetPrefs, disabledCustomIds: [...next] });
      }
      await onSaved?.();
      addToast('Preset deleted', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  if (!open) return null;

  return (
    <Modal
      open={open}
      title="Preset & Prompt Library"
      onClose={onClose}
      size="xxl"
      footer={
        <>
          <span className="muted" style={{ fontSize: 12 }}>
            {enabledCount} preset{enabledCount === 1 ? '' : 's'} enabled as quick pills in Composer
          </span>
          <div style={{ flex: 1 }} />
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="promptlib">
        <div className="promptlib__topbar">
          <div className="segments" role="tablist" aria-label="Preset source filter">
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'all'}
              className={`segment${sourceTab === 'all' ? ' is-active' : ''}`}
              onClick={() => setSourceTab('all')}
            >All ({allItems.length})</button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'custom'}
              className={`segment${sourceTab === 'custom' ? ' is-active' : ''}`}
              onClick={() => setSourceTab('custom')}
            >My Custom ({customPrompts.length})</button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'builtin'}
              className={`segment${sourceTab === 'builtin' ? ' is-active' : ''}`}
              onClick={() => setSourceTab('builtin')}
            >Built-in ({PROMPT_LIBRARY.length})</button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'enabled'}
              className={`segment${sourceTab === 'enabled' ? ' is-active' : ''}`}
              onClick={() => setSourceTab('enabled')}
            >Enabled ({enabledCount})</button>
          </div>

          <div className="promptlib__top-actions">
            {filtered.length > 0 ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => handleBulkToggleVisible(true)}>
                  Enable visible
                </Button>
                <Button size="sm" variant="ghost" onClick={() => handleBulkToggleVisible(false)}>
                  Disable visible
                </Button>
              </>
            ) : null}
            <Button
              variant="primary"
              disabled={!companyId}
              onClick={() => setEditor({ name: '', body: '' })}
            >+ Preset</Button>
          </div>
        </div>

        {editor ? (
          <form className="promptlib__editor" onSubmit={handleSaveEditor}>
            <div className="promptlib__editor-head">
              <strong>{editor.id ? `Edit "${editor.name}"` : 'New custom preset'}</strong>
              <Button size="sm" variant="ghost" type="button" onClick={() => setEditor(null)}>Cancel</Button>
            </div>
            <Input
              autoFocus
              value={editor.name}
              onChange={(e) => setEditor((cur) => ({ ...cur, name: e.target.value }))}
              placeholder="Preset name (e.g. Clean White + Floor Shadow)"
            />
            <Textarea
              rows={3}
              value={editor.body}
              onChange={(e) => setEditor((cur) => ({ ...cur, body: e.target.value }))}
              placeholder="Describe how AI should transform the product image…"
            />
            <div className="promptlib__editor-foot">
              <div className="ai-token-row">
                {VARIABLE_TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    className="token-chip"
                    onClick={() => setEditor((cur) => ({ ...cur, body: cur.body ? `${cur.body} ${tok}` : tok }))}
                  >{tok}</button>
                ))}
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={editorSaving || !editor.name.trim() || !editor.body.trim()}
              >
                {editorSaving ? 'Saving…' : editor.id ? 'Save changes' : 'Create preset'}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="promptlib__filters">
          <input
            className="promptlib__search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search presets, effects, or keywords…"
            aria-label="Search preset library"
          />
          <div className="promptlib__cats">
            <button
              type="button"
              className={`chip${categoryFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setCategoryFilter('all')}
            >All categories</button>
            {customPrompts.length > 0 ? (
              <button
                type="button"
                className={`chip${categoryFilter === 'My Custom Presets' ? ' is-active' : ''}`}
                onClick={() => setCategoryFilter(categoryFilter === 'My Custom Presets' ? 'all' : 'My Custom Presets')}
              >My Custom</button>
            ) : null}
            {PROMPT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip${categoryFilter === cat ? ' is-active' : ''}`}
                onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
              >{cat}</button>
            ))}
          </div>
        </div>

        <div className="promptlib__groups">
          {grouped.length === 0 ? (
            <p className="muted" style={{ padding: '20px 0', textAlign: 'center' }}>
              No presets match this filter.
            </p>
          ) : grouped.map(([cat, items]) => (
            <section key={cat} className="promptlib__group">
              <h4 className="promptlib__cat">{cat}</h4>
              {items.map((item) => (
                <div key={`${item.source}:${item.id}`} className={`promptlib__row${item.enabled ? '' : ' is-disabled'}`}>
                  <label className="promptlib__toggle" title={item.enabled ? 'Enabled in Composer pills (click to hide)' : 'Disabled in Composer pills (click to enable)'}>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) => togglePresetEnabled(item, e.target.checked)}
                    />
                  </label>
                  <span
                    className="promptlib__swatch"
                    style={{ background: item.swatch || 'linear-gradient(135deg, #e0e7ff 0%, #f8fafc 100%)' }}
                    aria-hidden="true"
                  />
                  <div className="promptlib__text">
                    <div className="promptlib__head-line">
                      <span className="promptlib__label">{item.label}</span>
                      <Badge tone={item.source === 'custom' ? 'blue' : 'slate'}>
                        {item.source === 'custom' ? 'Custom' : 'Built-in'}
                      </Badge>
                      {item.effect ? (
                        <span className="promptlib__effect">{item.effect}</span>
                      ) : null}
                    </div>
                    <div className="promptlib__body" title={item.body}>{item.body}</div>
                  </div>
                  <div className="promptlib__actions">
                    <Button size="sm" variant="primary" onClick={() => handleUse(item)}>Use</Button>
                    {item.source === 'custom' ? (
                      <>
                        <Button size="sm" onClick={() => setEditor({ id: item.id, name: item.label, body: item.body })}>Edit</Button>
                        <Button
                          size="sm"
                          onClick={() => handleDuplicateCustom(item)}
                          disabled={savingId === item.id || !companyId}
                        >Copy</Button>
                        <Button size="sm" variant="danger" onClick={() => handleDeleteCustom(item)}>×</Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => handleCloneBuiltin(item)}
                        disabled={savingId === item.id || !companyId}
                        title="Save a customizable copy into My Custom Presets"
                      >
                        {savingId === item.id ? 'Saving…' : 'Clone'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
