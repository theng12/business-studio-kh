import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * v0.26.0 (Phase 4): canvas-size presets shown in the editor toolbar.
 * Picked from real-world product-photo + social-media + label sizes
 * so the user doesn't have to type dimensions for the common cases.
 * Pixel-storage (matches our base unit choice — see v0.22.13 plan).
 */
const CANVAS_PRESETS = [
  { key: 'sq-2000',   label: 'Square 2000 × 2000',        w: 2000, h: 2000 },
  { key: 'sq-1080',   label: 'Square 1080 × 1080 (IG)',    w: 1080, h: 1080 },
  { key: 'story',     label: 'Story 1080 × 1920 (IG/TikTok)', w: 1080, h: 1920 },
  { key: 'photo-4-3', label: 'Photo 4:3 (2000 × 1500)',    w: 2000, h: 1500 },
  { key: 'photo-3-2', label: 'Photo 3:2 (2000 × 1333)',    w: 2000, h: 1333 },
  { key: 'banner',    label: 'Banner 3000 × 1000',         w: 3000, h: 1000 },
  { key: 'wide-fb',   label: 'Wide 1200 × 630 (FB / OG)',  w: 1200, h: 630  },
];
import { useAppStore } from '../../store/index.js';
import { Button, Field, Input, Select, SliderField } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SaveStatus } from '../../components/SaveStatus.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { OVERLAY_ELEMENT_PRESETS, createElementFromPreset, elementBox } from './elementDefaults.js';
import { EditorCanvas } from './EditorCanvas.jsx';
import { Inspector } from './Inspector.jsx';
import { EyeIcon, EyeOffIcon, LockIcon, UnlockIcon } from './icons.jsx';
import { BulkOverlayRunModal } from '../ProductLibrary/BulkOverlayRunModal.jsx';
import { priceEntry } from '../../lib/prices.js';
import { appImageSrc } from '../../lib/imageUrl.js';
import { createLatestSaveQueue } from '../../lib/latestSaveQueue.js';
import { registerCompanySwitchFlusher } from '../../lib/companySwitch.js';
import { parseConflictError, resolveSaveConflict } from '../../components/ConflictModal.jsx';
import { ProductCombobox } from '../AIStudio/ProductCombobox.jsx';

/** True while a modal dialog is open (the shared Modal / confirm() mark
 *  themselves `role="dialog" aria-modal="true"`). The editor's shortcuts
 *  stand down then: Backspace in the delete confirm must not delete again. */
function dialogOpen() {
  try { return !!globalThis.document?.querySelector?.('[role="dialog"][aria-modal="true"]'); } catch { return false; }
}

/**
 * Template editor — the heart of Overlay Studio.
 *
 * Layout:
 *   ┌────────────────────────────────────────────────────────┐
 *   │  Header strip: name · canvas size · backdrop picker     │
 *   ├──────────────┬─────────────────────────────────────────┤
 *   │   inspector  │   canvas (drag/drop elements)            │
 *   │   sidebar    │                                          │
 *   └──────────────┴─────────────────────────────────────────┘
 *
 * Auto-save: every change debounces to 500ms; the save-status pill in
 * the header surfaces the state. Explicit Save button forces a flush.
 * Per AGENTS.md §6 (updated 2026-05-20).
 *
 * Backdrop: optional. The user picks a product whose main image is shown
 * behind the elements so they can design in context. With nothing picked,
 * a transparent checkerboard backdrop appears.
 */
/**
 * v0.1.78/0.1.79: one price group's value for a product, as the token needs
 * it — the bare amount, matching what {price_retail} prints and what
 * main/ipc/templates.js puts in the context. Shared resolver
 * (renderer/lib/prices.js) so both shapes — `{ amount, currency }` and the
 * legacy bare number — are read the same way everywhere.
 */
function groupPriceToken(product, key) {
  const amount = priceEntry(product, key).amount;
  return amount == null ? '' : String(amount);
}

/** Pick the first product that actually has photos, falling back to list[0]. */
export function pickDefaultProductId(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return (list.find((p) => (p.imageCount ?? 0) > 0) ?? list[0])?.id ?? null;
}

export function TemplateEditor({ templateId, onClose, onChanged }) {
  const addToast = useAppStore((s) => s.addToast);
  // Every product in the company — `products` mirrors the Library's search
  // and filters, so "Preview against" lost products after a Library search.
  // (`?? s.products` only for component tests that stub the old field.)
  const storeProducts = useAppStore((s) => s.allProducts ?? s.products);
  const products = useMemo(() => storeProducts ?? [], [storeProducts]);
  const refreshAllProducts = useAppStore((s) => s.refreshAllProducts);
  const storeBrands = useAppStore((s) => s.brands);
  const brands = useMemo(() => storeBrands ?? [], [storeBrands]);
  const refreshBrands = useAppStore((s) => s.refreshBrands);
  const storeCategories = useAppStore((s) => s.categories);
  const categories = useMemo(() => storeCategories ?? [], [storeCategories]);
  const refreshCategories = useAppStore((s) => s.refreshCategories);
  // v0.1.78: the active company's price groups, so `{price_<key>}` tokens
  // resolve in the editor exactly as they will in the exported image.
  const companies = useAppStore((s) => s.companies);
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const overlayPreviewProductId = useAppStore((s) => s.overlayPreviewProductId);
  const clearOverlayPreviewProduct = useAppStore((s) => s.clearOverlayPreviewProduct);

  // Local state owns the in-progress template. Loaded from IPC on mount;
  // every change debounces back to disk via `templates:update`.
  const [template, setTemplate] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [backdropProductId, setBackdropProductId] = useState(null);
  // True while the backdrop is the editor's own pick (the first product),
  // not the user's — only then may it be replaced automatically.
  const backdropAuto = useRef(true);
  const [productImages, setProductImages] = useState([]);
  const [saveStatus, setSaveStatus] = useState({ state: 'idle', lastSavedAt: null });
  // v0.26.15: single-product apply modal. Reuses the same component
  // the Library bulk toolbar opens — when productIds has length 1,
  // the scope toggle just shows "Selected (1)" and skips the filter
  // path. Cleaner than building a parallel modal for one product.
  const [applyOpen, setApplyOpen] = useState(false);
  // v0.24.0 (Phase 2): snap-to-grid toggle. Defaults ON; the user can
  // turn it off if they need pixel-perfect placement against an irregular
  // backdrop. Stored in component state (not localStorage) since the
  // value is editor-session-local — when you close and reopen the editor
  // for a different template, defaulting back to "snap on" is the right
  // help most of the time.
  const [snapToGrid, setSnapToGrid] = useState(true);
  // v0.1.24: design view (placeholders) vs the real preview.
  //
  // Always starts OFF, so you open a template and see the real thing. The
  // preview is the viewing mode; placeholders are a design aid you switch on
  // while placing elements, and switching it back off returns you to the
  // preview. Not persisted, so every template opens the same way.
  const [placeholders, setPlaceholders] = useState(false);
  // v0.29.0: "Show bounds" outlines every element's box (not just the
  // selected one) so you can see the whole overlay footprint at once and
  // spot where elements will land on the product — a safe-zone guide.
  const [showBounds, setShowBounds] = useState(false);

  const saveTimer = useRef(null);
  const lastSavedJSON = useRef(null);
  const latest = useRef(null);
  const dirty = useRef(false);
  const saveQueue = useRef(null);
  const saveOperation = useRef(null);
  const resolvingConflict = useRef(false);
  const acknowledgedRevision = useRef(null);
  const editorGeneration = useRef(0);

  // Bounded, session-only history. A burst records its FIRST pre-edit state;
  // the timer only closes the burst, so Undo also works before it settles.
  const HISTORY_DEBOUNCE_MS = 300;
  const HISTORY_LIMIT = 50;
  const [history, setHistory] = useState({ past: [], future: [] });
  const historyRef = useRef(history);
  const historyTimer = useRef(null);
  const burstOpen = useRef(false);
  const clipboardRef = useRef(null);

  function resetHistory() {
    clearTimeout(historyTimer.current);
    burstOpen.current = false;
    historyRef.current = { past: [], future: [] };
    setHistory(historyRef.current);
  }

  // Invalidate old reads and save acknowledgments on template change/unmount.
  useEffect(() => {
    const generation = ++editorGeneration.current;
    latest.current = null;
    dirty.current = false;
    saveQueue.current = null;
    saveOperation.current = null;
    resolvingConflict.current = false;
    lastSavedJSON.current = null;
    setTemplate(null);
    setSelectedId(null);
    setApplyOpen(false);
    setSaveStatus({ state: 'saved', lastSavedAt: null });
    resetHistory();
    (async () => {
      try {
        const t = await window.api.templates.get(templateId);
        if (generation !== editorGeneration.current) return;
        if (!t) throw new Error('Template not found');
        latest.current = t;
        acknowledgedRevision.current = t.updatedAt;
        setTemplate(t);
        lastSavedJSON.current = JSON.stringify(stripEphemeral(t));
        setSaveStatus({ state: 'saved', lastSavedAt: t.updatedAt });
        setBackdropProductId(pickDefaultProductId(products));
        backdropAuto.current = true;
      } catch (err) {
        if (generation === editorGeneration.current) addToast(err.message, 'error');
      }
    })();
    return () => {
      editorGeneration.current += 1;
      clearTimeout(saveTimer.current);
      clearTimeout(historyTimer.current);
    };
    // The loaded products only choose the initial backdrop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  useEffect(() => {
    if (activeCompanyId && !products.length) refreshAllProducts?.();
    if (activeCompanyId && !brands.length) refreshBrands?.();
    if (activeCompanyId && !categories.length) refreshCategories?.();
    // Once per company: an empty company must not refetch on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId]);

  /* A company switch (or a delete) can leave the backdrop pointing at a
   * product this company does not have; the editor kept drawing the old
   * company's photo and filling its tokens. Such a backdrop falls back to the
   * first product (or the empty canvas while the list is still loading, and
   * then the first product once it arrives). A deliberate "Empty canvas"
   * stays empty. */
  useEffect(() => {
    if (overlayPreviewProductId && products.some((p) => p.id === overlayPreviewProductId)) {
      backdropAuto.current = true;
      setBackdropProductId(overlayPreviewProductId);
      clearOverlayPreviewProduct?.();
      return;
    }
    if (backdropProductId && products.some((p) => p.id === backdropProductId)) return;
    if (backdropProductId) {
      backdropAuto.current = true;
      setBackdropProductId(pickDefaultProductId(products));
    } else if (backdropAuto.current && products.length) {
      setBackdropProductId(pickDefaultProductId(products));
    }
  }, [products, backdropProductId, overlayPreviewProductId, clearOverlayPreviewProduct]);

  /** "Preview against" — takes a product id (or a change event). */
  function pickBackdrop(value) {
    const id = value && typeof value === 'object' ? value.target?.value : value;
    backdropAuto.current = false;
    setBackdropProductId(id || null);
  }

  useEffect(() => {
    let cancelled = false;
    setProductImages([]);
    if (!backdropProductId) return undefined;
    window.api.images.listByProduct(backdropProductId)
      .then((rows) => { if (!cancelled) setProductImages(rows); })
      .catch(() => { if (!cancelled) setProductImages([]); });
    return () => { cancelled = true; };
  }, [backdropProductId]);

  // Build the product context for token-filling in the live preview.
  const backdropProduct = products.find((p) => p.id === backdropProductId) ?? null;
  // Memoised so the context below does not rebuild (and re-fill every token)
  // on each render just because `.find()` returns a fresh array reference.
  const priceGroups = useMemo(
    () => (companies.find((c) => c.id === activeCompanyId)?.priceGroups) ?? [],
    [companies, activeCompanyId],
  );
  const productContext = useMemo(() => {
    if (!backdropProduct) return null;
    const brand = backdropProduct.brandId ? brands.find((b) => b.id === backdropProduct.brandId) : null;
    const category = backdropProduct.categoryId ? categories.find((c) => c.id === backdropProduct.categoryId) : null;
    // Price-group tokens, filled the way main/ipc/templates.js does it: the
    // product's own currency when it has one, otherwise the fallback symbol.
    const prices = {};
    for (const group of priceGroups) {
      const key = String(group?.key ?? '').toLowerCase();
      if (!key) continue;
      prices[key] = groupPriceToken(backdropProduct, group.key);
    }
    return {
      sku: backdropProduct.sku,
      name: backdropProduct.name,
      brand: brand?.name ?? '',
      brandIcon: brand?.icon ?? null,
      barcode: backdropProduct.barcode,
      colorFinish: backdropProduct.colorFinish,
      category: category?.name ?? '',
      description: backdropProduct.description,
      priceRetail: backdropProduct.priceRetail,
      priceWholesale: backdropProduct.priceWholesale,
      prices,
      productImages,
    };
  }, [backdropProduct, brands, categories, productImages, priceGroups]);

  const backdropSrc = useMemo(() => {
    if (!productImages.length) return null;
    // Prefer the processed main image so the user designs against the
    // final-looking photo, not the raw shot.
    const main = productImages.find((i) => i.isProcessed && i.processedFilepath) || productImages[0];
    const rel = main?.isProcessed && main.processedFilepath ? main.processedFilepath : main?.filepath;
    if (!rel) return null;
    // Stamped: renumbering and reprocessing rewrite the bytes behind the same
    // path. The processed file changes with each workspace revision.
    const stamp = main.isProcessed && main.processedFilepath
      ? `${main.contentHash || ''}-${main.workspaceRevision ?? 0}`
      : main.contentHash;
    return appImageSrc(rel, stamp);
  }, [productImages]);

  /* ── change handling ──────────────────────────────────────── */

  // Mirror edits synchronously: a Save/Apply in the same event turn must see
  // the newest draft. State updaters stay pure under React's replay behavior.
  function updateTemplate(mutator) {
    const prev = latest.current;
    if (!prev) return;
    const next = typeof mutator === 'function' ? mutator(prev) : mutator;
    if (JSON.stringify(stripEphemeral(next)) === JSON.stringify(stripEphemeral(prev))) return;
    if (!burstOpen.current) {
      historyRef.current = { past: [...historyRef.current.past, stripEphemeral(prev)].slice(-HISTORY_LIMIT), future: [] };
      burstOpen.current = true;
    } else {
      historyRef.current = { ...historyRef.current, future: [] };
    }
    setHistory(historyRef.current);
    clearTimeout(historyTimer.current);
    historyTimer.current = setTimeout(() => { burstOpen.current = false; }, HISTORY_DEBOUNCE_MS);
    latest.current = next;
    setTemplate(next);
    scheduleSave(next);
  }

  function navigateHistory(direction) {
    const current = latest.current;
    if (!current) return;
    clearTimeout(historyTimer.current);
    burstOpen.current = false;
    const h = historyRef.current;
    const from = direction === 'undo' ? h.past : h.future;
    if (!from.length) return;
    const target = from[from.length - 1];
    historyRef.current = direction === 'undo'
      ? { past: h.past.slice(0, -1), future: [...h.future, stripEphemeral(current)].slice(-HISTORY_LIMIT) }
      : { past: [...h.past, stripEphemeral(current)].slice(-HISTORY_LIMIT), future: h.future.slice(0, -1) };
    setHistory(historyRef.current);
    const restored = { ...current, ...target };
    latest.current = restored;
    setTemplate(restored);
    scheduleSave(restored);
  }

  function undo() { navigateHistory('undo'); }
  function redo() { navigateHistory('redo'); }

  // v0.25.0: Cmd+D duplicate / Cmd+C copy / Cmd+V paste.
  function duplicateElement(elementId) {
    if (!template) return null;
    const el = template.elements.find((e) => e.id === elementId);
    if (!el) return null;
    const copy = { ...el, id: `el-${Math.random().toString(36).slice(2, 9)}`,
      // Offset by 0.02 (≈ 2% of canvas) so the copy is visible, not
      // perfectly stacked on the original.
      x: Math.min(1, (el.x ?? 0.5) + 0.02),
      y: Math.min(1, (el.y ?? 0.5) + 0.02),
    };
    updateTemplate((prev) => ({ ...prev, elements: [...prev.elements, copy] }));
    setSelectedId(copy.id);
    return copy.id;
  }

  function duplicateElementWithPatch(elementId, patch) {
    if (!template) return null;
    const el = template.elements.find((e) => e.id === elementId);
    if (!el) return null;
    const copy = { ...el, ...patch, id: `el-${Math.random().toString(36).slice(2, 9)}` };
    updateTemplate((prev) => ({ ...prev, elements: [...prev.elements, copy] }));
    setSelectedId(copy.id);
    return copy.id;
  }

  function alignElement(elementId, mode) {
    if (!template) return;
    const el = template.elements.find((e) => e.id === elementId);
    if (!el) return;
    const box = elementBox(el, 1000, 1000, el.content ?? '', template.canvasWidth, template.canvasHeight);
    const wFrac = box.width / 1000;
    const hFrac = box.height / 1000;
    const anchor = el.anchor || 'tl';
    const offX = anchor === 'tl' || anchor === 'bl' || anchor === 'lc' ? 0
               : anchor === 'tc' || anchor === 'bc' || anchor === 'c'  ? 0.5
               : 1;
    const offY = anchor === 'tl' || anchor === 'tr' || anchor === 'tc' ? 0
               : anchor === 'lc' || anchor === 'rc' || anchor === 'c'  ? 0.5
               : 1;
    const MARGIN = 0.04;
    if (mode === 'left') updateElement(elementId, { x: MARGIN + wFrac * offX });
    else if (mode === 'centerH') updateElement(elementId, { x: (1 - wFrac) / 2 + wFrac * offX });
    else if (mode === 'right') updateElement(elementId, { x: 1 - MARGIN - wFrac + wFrac * offX });
    else if (mode === 'top') updateElement(elementId, { y: MARGIN + hFrac * offY });
    else if (mode === 'centerV') updateElement(elementId, { y: (1 - hFrac) / 2 + hFrac * offY });
    else if (mode === 'bottom') updateElement(elementId, { y: 1 - MARGIN - hFrac + hFrac * offY });
  }

  function stepBackdrop(delta) {
    if (!products.length) return;
    const curIdx = products.findIndex((p) => p.id === backdropProductId);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + products.length) % products.length;
    pickBackdrop(products[nextIdx]?.id ?? null);
  }

  function copySelected() {
    if (!selectedId || !template) return;
    const el = template.elements.find((e) => e.id === selectedId);
    if (el) clipboardRef.current = el;
  }

  function pasteFromClipboard() {
    const src = clipboardRef.current;
    if (!src || !template) return;
    const copy = { ...src, id: `el-${Math.random().toString(36).slice(2, 9)}`,
      x: Math.min(1, (src.x ?? 0.5) + 0.02),
      y: Math.min(1, (src.y ?? 0.5) + 0.02),
    };
    updateTemplate((prev) => ({ ...prev, elements: [...prev.elements, copy] }));
    setSelectedId(copy.id);
  }

  // v0.27.0: bulk-inset config helpers. `inset` lives on the template
  // ({ enabled, scale, fillMode, fillColor }); editing it goes through
  // updateTemplate so it auto-saves + joins the undo history like any
  // other change.
  function updateInset(patch) {
    updateTemplate((prev) => {
      const base = prev.inset || { enabled: false, scale: 0.85, fillMode: 'color', fillColor: '#FFFFFF' };
      return { ...prev, inset: { ...base, ...patch } };
    });
  }

  async function sampleInsetColor() {
    if (!backdropProductId) {
      addToast('Pick a product in "Preview against" first', 'info');
      return;
    }
    try {
      const hex = await window.api.templates.sampleBgColor(backdropProductId);
      updateInset({ fillMode: 'color', fillColor: hex });
      addToast(`Matched margin to image background ${hex}`, 'success');
    } catch (err) {
      addToast(`Couldn't sample colour: ${err.message}`, 'error');
    }
  }

  const ensureSaveQueue = useCallback(() => {
    if (!saveQueue.current) {
      const generation = editorGeneration.current;
      saveQueue.current = createLatestSaveQueue({
        initialRevision: acknowledgedRevision.current,
        persist: (value, expectedUpdatedAt) => {
          if (generation !== editorGeneration.current) throw new Error('Template editor changed before saving');
          return window.api.templates.update(value.id, { ...stripEphemeral(value), expectedUpdatedAt });
        },
        onStart: () => { if (generation === editorGeneration.current) setSaveStatus((s) => ({ ...s, state: 'saving', error: null })); },
        onSuccess: (row, value) => {
          if (generation !== editorGeneration.current) return;
          acknowledgedRevision.current = row.updatedAt;
          lastSavedJSON.current = JSON.stringify(stripEphemeral(value));
          if (latest.current === value) {
            latest.current = row;
            setTemplate(row);
            dirty.current = false;
            lastSavedJSON.current = JSON.stringify(stripEphemeral(row));
            setSaveStatus({ state: 'saved', lastSavedAt: row.updatedAt });
          } else {
            setSaveStatus((s) => ({ ...s, state: 'dirty' }));
          }
          onChanged?.();
        },
        onError: (err) => {
          if (generation !== editorGeneration.current) return;
          dirty.current = true;
          setSaveStatus((s) => ({ ...s, state: 'error', error: err.message }));
          if (!parseConflictError(err)) addToast(err.message, 'error');
        },
      });
    }
    return saveQueue.current;
  }, [addToast, onChanged]);

  function scheduleSave(next) {
    clearTimeout(saveTimer.current);
    // An active write can still change the saved row even if the user returned
    // to its previous value; keep that restoration queued behind the write.
    dirty.current = JSON.stringify(stripEphemeral(next)) !== lastSavedJSON.current || !!saveQueue.current?.hasPending();
    setSaveStatus((s) => ({ ...s, state: dirty.current ? 'dirty' : 'saved', error: null }));
    if (dirty.current && !resolvingConflict.current) saveTimer.current = setTimeout(() => ensureSaveQueue().enqueue(latest.current), 500);
  }

  const flushPending = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (!dirty.current || !latest.current) return Promise.resolve();
    return ensureSaveQueue().flush(() => dirty.current ? latest.current : null);
  }, [ensureSaveQueue]);

  const performSave = useCallback(async () => {
    const generation = editorGeneration.current;
    try {
      await flushPending();
      return generation === editorGeneration.current;
    } catch (error) {
      if (generation !== editorGeneration.current) return false;
      clearTimeout(saveTimer.current);
      resolvingConflict.current = true;
      let overwrittenDraft = null;
      try {
        const result = await resolveSaveConflict(error, {
          refresh: () => window.api.templates.get(templateId),
          overwrite: () => {
            if (generation !== editorGeneration.current) throw new Error('Template editor changed before conflict resolution', { cause: error });
            overwrittenDraft = latest.current;
            return window.api.templates.update(overwrittenDraft.id, stripEphemeral(overwrittenDraft));
          },
        });
        if (result.choice === 'cancel' || generation !== editorGeneration.current) return false;
        const row = result.row;
        if (!row) throw new Error('Template not found', { cause: error });
        acknowledgedRevision.current = row.updatedAt;
        ensureSaveQueue().setRevision(row.updatedAt);
        if (result.choice === 'refresh' || latest.current === overwrittenDraft) {
          clearTimeout(saveTimer.current);
          latest.current = row;
          setTemplate(row);
          dirty.current = false;
          lastSavedJSON.current = JSON.stringify(stripEphemeral(row));
          setSaveStatus({ state: 'saved', lastSavedAt: row.updatedAt });
          if (result.choice === 'refresh') resetHistory();
          onChanged?.();
        } else {
          await flushPending();
        }
        return true;
      } catch (nextError) {
        if (generation === editorGeneration.current) {
          setSaveStatus((s) => ({ ...s, state: 'error', error: nextError.message }));
          if (parseConflictError(error) || nextError !== error) addToast(nextError.message, 'error');
        }
        return false;
      } finally {
        if (generation === editorGeneration.current) resolvingConflict.current = false;
      }
    }
  }, [ensureSaveQueue, flushPending, templateId, addToast, onChanged]);

  // Save, Apply and navigation share the same drain/conflict resolution.
  const saveNow = useCallback(() => {
    if (saveOperation.current) return saveOperation.current;
    const operation = performSave().finally(() => {
      if (saveOperation.current === operation) saveOperation.current = null;
    });
    saveOperation.current = operation;
    return operation;
  }, [performSave]);

  useEffect(() => registerCompanySwitchFlusher(async () => {
    if (!await saveNow()) throw new Error('Save this template before leaving.');
  }), [saveNow]);

  async function leave() { if (await saveNow()) onClose?.(); }
  async function apply() { if (await saveNow()) setApplyOpen(true); }

  /* ── element ops ──────────────────────────────────────────── */

  function addPresetElement(presetKey) {
    const el = createElementFromPreset(presetKey);
    updateTemplate((prev) => ({ ...prev, elements: [...prev.elements, el] }));
    setSelectedId(el.id);
  }

  function updateElement(id, partial) {
    updateTemplate((prev) => ({
      ...prev,
      elements: prev.elements.map((el) => (el.id === id ? { ...el, ...partial } : el)),
    }));
  }

  async function deleteSelected() {
    if (!selectedId) return;
    const el = template?.elements.find((e) => e.id === selectedId);
    if (!el) return;
    // Skip the confirm dialog for empty elements — common when the user
    // adds one accidentally and immediately wants it gone.
    const isEmpty = !el.content && !el.source;
    const ok = isEmpty ? true : await confirm({
      title: 'Delete this element?',
      message: `Removes the ${el.type} element from the template.`,
      danger: true,
      confirmLabel: 'Delete element',
    });
    if (!ok) return;
    updateTemplate((prev) => ({ ...prev, elements: prev.elements.filter((e) => e.id !== selectedId) }));
    setSelectedId(null);
  }

  // Keyboard shortcuts in the editor:
  //   Delete / Backspace → delete selected element (skipped when typing).
  //   Cmd/Ctrl+Z          → undo
  //   Cmd/Ctrl+Shift+Z    → redo
  //   Cmd/Ctrl+D          → duplicate selected element
  //   Cmd/Ctrl+C          → copy selected element to clipboard
  //   Cmd/Ctrl+V          → paste clipboard element
  // All shortcuts skip when an input/textarea/select has focus so the
  // user can still type, paste text, etc. in the inspector fields.
  //
  // The listener is registered once and calls through `keyHandlerRef`, which
  // is reassigned every render. `undo`, `redo`, `duplicateElement` and
  // `copySelected` read `history` / `template` from the render that created
  // them; a listener keyed only on `[selectedId]` kept the ones from the
  // moment the selection last changed, so after two drags ⌘Z did nothing
  // (or restored a pre-selection snapshot and dropped later entries) while
  // the toolbar's Undo worked.
  const keyHandlerRef = useRef(null);
  keyHandlerRef.current = function onKey(e) {
    const tag = (e.target?.tagName ?? '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.target?.isContentEditable || e.defaultPrevented || dialogOpen()) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && (e.key === 'd' || e.key === 'D')) {
      if (selectedId) {
        e.preventDefault();
        duplicateElement(selectedId);
      }
      return;
    }
    if (mod && (e.key === 'c' || e.key === 'C')) {
      if (selectedId) {
        e.preventDefault();
        copySelected();
      }
      return;
    }
    if (mod && (e.key === 'v' || e.key === 'V')) {
      if (clipboardRef.current) {
        e.preventDefault();
        pasteFromClipboard();
      }
      return;
    }
    if (e.key === '[' || e.key === ']') {
      if (products.length) {
        e.preventDefault();
        stepBackdrop(e.key === '[' ? -1 : 1);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedId) { e.preventDefault(); deleteSelected(); }
    }
  };
  useEffect(() => {
    const onKey = (e) => keyHandlerRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ── render ──────────────────────────────────────────────── */

  // docs/UI_GUIDE.md: the editor's header is the page header — back to the
  // list via `backTo`, SaveStatus first in the actions, the primary last.
  const back = { label: 'All templates', onClick: leave };
  if (!template) {
    return (
      <>
        <PageHeader title="Overlay Studio" subtitle="Loading template…" backTo={back} />
        <div className="ovl-editor"><p className="muted">Loading template…</p></div>
      </>
    );
  }

  const selectedElement = template.elements.find((e) => e.id === selectedId) ?? null;
  const inset = template.inset || null;
  const insetPct = Math.round((inset?.scale ?? 0.85) * 100);
  const insetIsWhite = (inset?.fillColor || '').toUpperCase() === '#FFFFFF';

  const backdropIdx = products.findIndex((p) => p.id === backdropProductId);

  const canvasSettingsNode = (
    <>
      <div className="ovl-inspector__section">
        <div className="ovl-inspector__section-head">
          <h3 className="section-title">Add element</h3>
        </div>
        <div className="ovl-add-grid">
          {OVERLAY_ELEMENT_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="ovl-add-tile"
              onClick={() => addPresetElement(p.key)}
              title={`Add ${p.label}`}
            >
              <PresetIcon presetKey={p.key} />
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="ovl-inspector__section">
        <div className="ovl-inspector__section-head">
          <h3 className="section-title">Safe-margin inset</h3>
        </div>
        <div className="ovl-inspector__section-body">
          <label className="toggle">
            <input
              type="checkbox"
              checked={!!inset?.enabled}
              onChange={(e) => updateInset({ enabled: e.target.checked })}
            />
            <span>Shrink product photo inside margin</span>
          </label>
          <p className="ws-hint" style={{ marginTop: 0 }}>
            Leaves clear margin around the product so text, badges, and barcodes do not cover the item.
          </p>
          {inset?.enabled ? (
            <>
              <SliderField
                label="Product size"
                value={insetPct}
                min={40}
                max={100}
                suffix="%"
                hint="Lower % leaves a wider margin around the product."
                onChange={(v) => updateInset({ scale: v / 100 })}
              />
              <div className="ws-toolbar__group">
                <button
                  type="button"
                  className={`segment${inset.fillMode === 'blur' ? ' is-active' : ''}`}
                  onClick={() => updateInset({ fillMode: 'blur' })}
                >Blur</button>
                <button
                  type="button"
                  className={`segment${inset.fillMode === 'color' && insetIsWhite ? ' is-active' : ''}`}
                  onClick={() => updateInset({ fillMode: 'color', fillColor: '#FFFFFF' })}
                >White</button>
                <button
                  type="button"
                  className={`segment${inset.fillMode === 'color' && !insetIsWhite ? ' is-active' : ''}`}
                  onClick={() => updateInset({ fillMode: 'color', fillColor: insetIsWhite ? '#F2F2F2' : (inset.fillColor || '#F2F2F2') })}
                >Colour</button>
              </div>
              {inset.fillMode === 'color' ? (
                <div className="ovl-inset-color-row">
                  <input
                    type="color"
                    className="ovl-inset-swatch"
                    value={expandHex(inset.fillColor || '#FFFFFF')}
                    onChange={(e) => updateInset({ fillColor: e.target.value.toUpperCase() })}
                    title="Margin fill colour"
                    aria-label="Margin fill colour"
                  />
                  <Button
                    size="sm"
                    onClick={sampleInsetColor}
                    disabled={!backdropProductId}
                    title="Sample the previewed image's background colour so the margin blends seamlessly"
                  >
                    Match photo bg
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      <div className="ovl-inspector__section">
        <div className="ovl-inspector__section-head">
          <h3 className="section-title">Quick tips</h3>
        </div>
        <p className="ws-hint" style={{ marginTop: 0 }}>
          Click an element on the canvas or in Layers to edit its style and alignment. Hold Alt while dragging to duplicate, Shift + resize to keep aspect ratio, or [ / ] to step products.
        </p>
      </div>
    </>
  );

  return (
    <>
    <PageHeader
      title="Overlay Studio"
      subtitle={`Editing “${template.name || 'Untitled template'}” · ${template.canvasWidth} × ${template.canvasHeight}`}
      backTo={back}
      actions={(
        <>
          <SaveStatus status={saveStatus} error={saveStatus.error} onSave={() => saveNow()} />
          <div className="ovl-editor__backdrop-picker" title="The product the canvas is previewed against">
            <span className="muted">Preview against</span>
            <div className="ovl-backdrop-stepper">
              <button
                type="button"
                className="ovl-step-btn"
                disabled={products.length < 2}
                onClick={() => stepBackdrop(-1)}
                title="Previous product ([)"
                aria-label="Previous product"
              >‹</button>
              <ProductCombobox
                aria-label="Preview against"
                ariaLabel="Preview against"
                products={products}
                value={backdropProductId ?? ''}
                onChange={pickBackdrop}
                placeholder="Empty canvas"
                clearLabel="Empty canvas"
              />
              <button
                type="button"
                className="ovl-step-btn"
                disabled={products.length < 2}
                onClick={() => stepBackdrop(1)}
                title="Next product (])"
                aria-label="Next product"
              >›</button>
              {backdropIdx >= 0 ? (
                <span className="ovl-backdrop-counter muted">{backdropIdx + 1}/{products.length}</span>
              ) : null}
            </div>
          </div>
          <Button
            onClick={apply}
            disabled={!backdropProductId}
            title={backdropProductId
              ? 'Render this template against the previewed product and save the result.'
              : 'Pick a product in "Preview against" to enable Apply.'}
          >Apply…</Button>
          <Button variant="primary" onClick={leave}>Done</Button>
        </>
      )}
    />
    <div className="ovl-editor">
      <div className="ovl-editor__toolbar">
        <div className="ws-toolbar__group ovl-editor__identity">
          <Field label="Template name">
            {({ id }) => (
              <Input
                id={id}
                className="ovl-editor__name"
                value={template.name}
                onChange={(e) => updateTemplate({ ...template, name: e.target.value })}
                placeholder="Untitled template"
                title="Template name"
              />
            )}
          </Field>
          <Field label="Canvas W">
            {({ id }) => (
              <CanvasDimensionInput
                id={id}
                label="width"
                value={template.canvasWidth}
                otherDim={template.canvasHeight}
                onCommit={(next) => updateTemplate({ ...template, canvasWidth: next })}
              />
            )}
          </Field>
          <span className="muted" aria-hidden>×</span>
          <Field label="Canvas H">
            {({ id }) => (
              <CanvasDimensionInput
                id={id}
                label="height"
                value={template.canvasHeight}
                otherDim={template.canvasWidth}
                onCommit={(next) => updateTemplate({ ...template, canvasHeight: next })}
              />
            )}
          </Field>
        </div>
        <div className="ws-toolbar__group">
          <Select
            aria-label="Canvas size presets"
            value=""
            onChange={async (e) => {
              const key = e.target.value;
              if (!key) return;
              const preset = CANVAS_PRESETS.find((p) => p.key === key);
              if (!preset) return;
              e.target.value = '';
              if (preset.w === template.canvasWidth && preset.h === template.canvasHeight) return;
              const ok = await confirm({
                title: `Resize canvas to ${preset.w}×${preset.h}?`,
                message: `Current size is ${template.canvasWidth} × ${template.canvasHeight} px. New size will be ${preset.w} × ${preset.h} px.`,
                detail: 'Existing elements keep their x/y positions. Anything beyond the new canvas edge will be off-screen (still in the template, just clipped). You can drag them back into view after.',
                confirmLabel: 'Resize',
              });
              if (ok) {
                updateTemplate({ ...template, canvasWidth: preset.w, canvasHeight: preset.h });
              }
            }}
            title="Pre-configured canvas sizes"
          >
            <option value="">Presets…</option>
            {CANVAS_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </Select>
        </div>
        <span className="toolbar__spacer" />
        <div className="ws-toolbar__group">
          <button
            type="button"
            className={`segment${inset?.enabled ? ' is-active' : ''}`}
            onClick={() => {
              const nextEnabled = !(inset?.enabled);
              updateInset({ enabled: nextEnabled });
              if (nextEnabled) setSelectedId(null);
            }}
            aria-pressed={!!inset?.enabled}
            title="Shrink product photo inside a margin (opens framing options in left panel)"
          >
            Inset{inset?.enabled ? ` · ${insetPct}%` : ''}
          </button>
        </div>
      </div>

      <div className="ovl-editor__body">
        <aside className="ovl-editor__left" aria-label="Overlay editor inspector">
          <div className="ovl-panel__header">
            {selectedElement ? (
              <button
                type="button"
                className="ovl-panel__back-btn"
                onClick={() => setSelectedId(null)}
                title="Back to Add element & Canvas framing"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M9.5 3.5L5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Canvas &amp; Add</span>
              </button>
            ) : (
              <span className="ovl-panel__title">Editor</span>
            )}
            <div className="ws-panel__header-actions">
              <button
                type="button"
                className="ws-icon-btn"
                onClick={undo}
                disabled={history.past.length === 0}
                title="Undo last change (Cmd/Ctrl+Z)"
                aria-label="Undo"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.5 6.5H10a3.5 3.5 0 1 1 0 7H8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M6.5 4L4 6.5L6.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                className="ws-icon-btn"
                onClick={redo}
                disabled={history.future.length === 0}
                title="Redo (Cmd/Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M11.5 6.5H6a3.5 3.5 0 1 0 0 7h1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M9.5 4L12 6.5L9.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                className="ws-icon-btn"
                onClick={() => selectedId && duplicateElement(selectedId)}
                disabled={!selectedId}
                title="Duplicate selected element (Cmd/Ctrl+D)"
                aria-label="Duplicate selected element"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M10.5 3.5H4.5A1.5 1.5 0 0 0 3 5v6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
          {selectedElement ? (
            <div className="ovl-panel__quick-add">
              <Select
                aria-label="Quick add element"
                value=""
                onChange={(e) => {
                  const key = e.target.value;
                  if (!key) return;
                  e.target.value = '';
                  addPresetElement(key);
                }}
              >
                <option value="">+ Add element…</option>
                {OVERLAY_ELEMENT_PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>+ {p.label}</option>
                ))}
              </Select>
            </div>
          ) : null}
          <Inspector
            element={selectedElement}
            onChange={(patch) => updateElement(selectedElement.id, patch)}
            onDelete={deleteSelected}
            onAlign={(mode) => selectedElement && alignElement(selectedElement.id, mode)}
            canvasSettingsNode={canvasSettingsNode}
            priceGroups={priceGroups}
            productContext={productContext}
          />
        </aside>
        <EditorCanvas
          template={template}
          selectedId={selectedId}
          onSelectElement={setSelectedId}
          onChangeElement={updateElement}
          onDuplicateWithPatch={duplicateElementWithPatch}
          backdropSrc={backdropSrc}
          productContext={productContext}
          backdropProductId={backdropProductId}
          snapToGrid={snapToGrid}
          showBounds={showBounds}
          placeholders={placeholders}
          onToggleSnap={() => setSnapToGrid((v) => !v)}
          onToggleBounds={() => setShowBounds((v) => !v)}
          onTogglePlaceholders={() => setPlaceholders((v) => !v)}
        />
        <LayersPanel
          elements={template.elements}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onChange={updateElement}
          onDuplicate={duplicateElement}
          onReorder={(id, dir) => {
            updateTemplate((prev) => {
              const idx = prev.elements.findIndex((e) => e.id === id);
              if (idx === -1) return prev;
              const swap = dir === 'up' ? idx + 1 : idx - 1;
              if (swap < 0 || swap >= prev.elements.length) return prev;
              const next = [...prev.elements];
              [next[idx], next[swap]] = [next[swap], next[idx]];
              return { ...prev, elements: next };
            });
          }}
          onReorderTo={(fromArrIdx, toArrIdx) => {
            updateTemplate((prev) => {
              if (fromArrIdx === toArrIdx || fromArrIdx < 0 || toArrIdx < 0) return prev;
              if (fromArrIdx >= prev.elements.length || toArrIdx >= prev.elements.length) return prev;
              const next = [...prev.elements];
              const [moved] = next.splice(fromArrIdx, 1);
              next.splice(toArrIdx, 0, moved);
              return { ...prev, elements: next };
            });
          }}
          onDelete={(id) => {
            if (selectedId === id) setSelectedId(null);
            updateTemplate((prev) => ({ ...prev, elements: prev.elements.filter((e) => e.id !== id) }));
          }}
        />
      </div>

      {/* v0.26.15: single-product apply modal — reuses the Library
          bulk modal with a 1-element productIds array. Scope toggle
          will show "Selected (1)"; the user can still flip to
          "Current filter" if they want to fan out from here. */}
      <BulkOverlayRunModal
        open={applyOpen}
        initialTemplateId={templateId}
        productIds={backdropProductId ? [backdropProductId] : []}
        filters={null}
        onClose={() => setApplyOpen(false)}
        onDone={() => setApplyOpen(false)}
      />
    </div>
    </>
  );
}

/**
 * v0.26.1: Layers panel — modeled on label-studio-kh's left-sidebar
 * Layers section. Shows every element in the template, top-to-bottom
 * in REVERSE z-index order so the visually-topmost (last in array)
 * sits at the top of the list (Photoshop / Figma convention).
 *
 * Per-row controls:
 *   - Click row name → select
 *   - eye toggle    → flip element.visible
 *   - lock toggle   → flip element.locked
 *   - ↑ / ↓ arrows  → swap with neighbor in elements array (moves
 *     the layer forward / backward in the render order)
 *   - × delete      → drop the element entirely (no confirm — the
 *     row already has an explicit delete affordance separate from
 *     the canvas Delete-key flow, which DOES have a confirm)
 */
function LayersPanel({ elements, selectedId, onSelect, onChange, onDuplicate, onReorder, onReorderTo, onDelete }) {
  const [dragArrIdx, setDragArrIdx] = useState(null);
  const [overArrIdx, setOverArrIdx] = useState(null);
  const rows = [...elements].map((el, arrIdx) => ({ el, arrIdx })).reverse();
  return (
    <aside className="ovl-layers" aria-label="Overlay layers">
      <div className="ovl-layers__head">
        <span className="ovl-layers__title">Layers</span>
        <span className="ovl-layers__count">{elements.length}</span>
      </div>
      {elements.length === 0 ? (
        <p className="ovl-layers__empty muted">
          No layers yet. Add an element from the left panel.
        </p>
      ) : (
        <ul className="ovl-layers__list">
          {rows.map(({ el, arrIdx }) => {
            const isSelected = el.id === selectedId;
            const isHidden = el.visible === false;
            const isLocked = el.locked === true;
            const isTop = arrIdx === elements.length - 1;
            const isBottom = arrIdx === 0;
            const canDrag = elements.length > 1 && !!onReorderTo;
            return (
              <li
                key={el.id}
                className={`ovl-layer${isSelected ? ' is-selected' : ''}${isHidden ? ' is-hidden' : ''}${isLocked ? ' is-locked' : ''}${dragArrIdx === arrIdx ? ' is-dragging' : ''}${overArrIdx === arrIdx && dragArrIdx !== arrIdx ? ' is-drag-over' : ''}`}
                draggable={canDrag}
                onDragStart={canDrag ? (e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  setDragArrIdx(arrIdx);
                } : undefined}
                onDragOver={canDrag ? (e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragArrIdx !== null && dragArrIdx !== arrIdx && overArrIdx !== arrIdx) setOverArrIdx(arrIdx);
                } : undefined}
                onDragLeave={canDrag ? () => {
                  if (overArrIdx === arrIdx) setOverArrIdx(null);
                } : undefined}
                onDrop={canDrag ? (e) => {
                  e.preventDefault();
                  if (dragArrIdx !== null && dragArrIdx !== arrIdx) onReorderTo(dragArrIdx, arrIdx);
                  setDragArrIdx(null);
                  setOverArrIdx(null);
                } : undefined}
                onDragEnd={() => {
                  setDragArrIdx(null);
                  setOverArrIdx(null);
                }}
              >
                <button
                  type="button"
                  className="ovl-layer__name"
                  onClick={() => onSelect(el.id)}
                  title={canDrag ? 'Click to select · drag to reorder stack' : 'Select layer'}
                >
                  <span className="ovl-layer__name-label">{layerLabel(el)}</span>
                  <span className="ovl-layer__name-sub">{el.type}</span>
                </button>
                <button
                  type="button"
                  className={`ovl-layer__icon${isHidden ? ' is-off' : ''}`}
                  onClick={(e) => { e.stopPropagation(); onChange(el.id, { visible: isHidden }); }}
                  title={isHidden ? 'Show layer' : 'Hide layer'}
                  aria-label={isHidden ? 'Show layer' : 'Hide layer'}
                >{isHidden ? <EyeOffIcon /> : <EyeIcon />}</button>
                <button
                  type="button"
                  className={`ovl-layer__icon${isLocked ? ' is-on' : ''}`}
                  onClick={(e) => { e.stopPropagation(); onChange(el.id, { locked: !isLocked }); }}
                  title={isLocked ? 'Unlock layer' : 'Lock layer'}
                  aria-label={isLocked ? 'Unlock layer' : 'Lock layer'}
                >{isLocked ? <LockIcon /> : <UnlockIcon />}</button>
                {onDuplicate ? (
                  <button
                    type="button"
                    className="ovl-layer__icon"
                    onClick={(e) => { e.stopPropagation(); onDuplicate(el.id); }}
                    title="Duplicate layer"
                    aria-label="Duplicate layer"
                  >⎘</button>
                ) : null}
                <button
                  type="button"
                  className="ovl-layer__icon"
                  onClick={(e) => { e.stopPropagation(); onReorder(el.id, 'up'); }}
                  disabled={isTop}
                  title="Move layer up (forward in stack)"
                  aria-label="Move up"
                >↑</button>
                <button
                  type="button"
                  className="ovl-layer__icon"
                  onClick={(e) => { e.stopPropagation(); onReorder(el.id, 'down'); }}
                  disabled={isBottom}
                  title="Move layer down (backward in stack)"
                  aria-label="Move down"
                >↓</button>
                <button
                  type="button"
                  className="ovl-layer__icon ovl-layer__icon--danger"
                  onClick={(e) => { e.stopPropagation(); onDelete(el.id); }}
                  title="Delete layer"
                  aria-label="Delete layer"
                >×</button>
              </li>
            );
          })}
        </ul>
      )}
      {elements.length > 1 ? (
        <p className="ovl-layers__hint muted">Drag to reorder · Top is in front</p>
      ) : null}
    </aside>
  );
}

function PresetIcon({ presetKey }) {
  if (presetKey === 'text') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3.5 4h9M8 4v8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (presetKey === 'sku') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.5" y="4.5" width="11" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M5 8h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (presetKey === 'price') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8.5 2.5H13.5V7.5L7.5 13.5L2.5 8.5L8.5 2.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="10.7" cy="5.3" r="1" fill="currentColor" />
      </svg>
    );
  }
  if (presetKey === 'logo') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2.5l1.6 3.3 3.6.5-2.6 2.5.6 3.7L8 10.7 4.8 12.5l.6-3.7L2.8 6.3l3.6-.5L8 2.5Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      </svg>
    );
  }
  if (presetKey === 'watermark') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.5" y="4.5" width="11" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.5" />
        <path d="M5.5 9.5l5-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (presetKey === 'image') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M3 11l3.2-3 2.5 2.5 2-2 2.3 2.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="5.8" cy="6.2" r="1" fill="currentColor" />
      </svg>
    );
  }
  if (presetKey === 'barcode') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3 4v8M5.5 4v8M7.5 4v8M10 4v8M11.5 4v8M13.5 4v8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      </svg>
    );
  }
  if (presetKey === 'qrcode') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.5" y="2.5" width="4.5" height="4.5" stroke="currentColor" strokeWidth="1.3" />
        <rect x="9" y="2.5" width="4.5" height="4.5" stroke="currentColor" strokeWidth="1.3" />
        <rect x="2.5" y="9" width="4.5" height="4.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M9.5 9.5h1.8v1.8H9.5zM12 12h1.8v1.8H12zM12 9.5h1.5M9.5 12v1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Friendly label for a layer row. Text elements show their content
 *  (or token like {sku}); barcodes show "Barcode" + content; images
 *  show their source. Truncates long content. */
function layerLabel(el) {
  if (el.type === 'text') {
    const c = (el.content ?? '').trim();
    if (!c) return 'Text';
    return c.length > 24 ? c.slice(0, 22) + '…' : c;
  }
  if (el.type === 'barcode') {
    const c = (el.content ?? '').trim();
    return c ? `Barcode · ${c.length > 16 ? c.slice(0, 14) + '…' : c}` : 'Barcode';
  }
  if (el.type === 'image') {
    if (el.source === 'brand-icon') return 'Image · brand icon';
    if (el.source?.startsWith('product-image:')) return `Image · #${el.source.split(':')[1] ?? '0'}`;
    if (el.source?.startsWith('asset:')) {
      const rel = el.source.slice(6);
      return `Image · ${rel.length > 20 ? '…' + rel.slice(-18) : rel}`;
    }
    return 'Image';
  }
  return el.type;
}

/** Subset of the template that drives the save-equality check. Excludes
 *  ephemeral fields (timestamps) so the comparison doesn't ping-pong. */
/**
 * v0.22.17: dedicated input for Canvas W / Canvas H.
 *
 * Solves two problems with the old `<Input type="number">` direct-bind:
 *
 *   (1) Clamp-on-every-keystroke. The original onChange ran
 *       `Math.max(64, Math.min(8192, Number(e.target.value) || 0))`
 *       on every keystroke. Selecting all + Backspace gave
 *       `Number('') = NaN`, fell back to `|| 0`, then `Math.max(64, 0)`
 *       snapped the field to 64 — meaning you couldn't actually clear
 *       the input to retype it from scratch. You had to character-
 *       delete one digit at a time, which is the kind of thing you
 *       blame on a haunted Mac, not on app code.
 *
 *   (2) Live canvas resize on every keystroke. Typing "1024" did four
 *       resizes (1 → 10 → 102 → 1024), each one potentially pushing
 *       elements off the new canvas. No warning, no undo, no chance
 *       to back out.
 *
 * Now the field holds its own draft state until you blur or press
 * Enter. On commit it validates against the 64..8192 range, then
 * opens a confirm modal before actually mutating the template. Esc
 * reverts to the original value without committing.
 *
 * Empty string commits as "don't change" (treated like Esc); we never
 * silently store 64 just because the field is blank.
 */
function CanvasDimensionInput({ id, label, value, otherDim, onCommit }) {
  // Local draft = what's currently in the input. Seeded from the
  // template value; updates ONLY on commit (or external value change
  // from another source, e.g. an Undo).
  const [draft, setDraft] = useState(String(value ?? ''));
  // Track whether we've got an in-flight commit (the confirm modal is
  // open) so the value-sync effect below doesn't fight the user.
  const committingRef = useRef(false);

  // Keep the draft in sync with external changes (template loaded /
  // undo / reset) — but only when we're not in the middle of a commit.
  useEffect(() => {
    if (committingRef.current) return;
    setDraft(String(value ?? ''));
  }, [value]);

  async function commitDraft() {
    const raw = draft.trim();
    if (raw === '') {
      // Empty = the user cleared and didn't type anything else. Treat
      // as a cancel — restore the template's current value.
      setDraft(String(value ?? ''));
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      setDraft(String(value ?? ''));
      return;
    }
    const clamped = Math.max(64, Math.min(8192, Math.round(parsed)));
    if (clamped !== parsed) {
      // Reflect the clamp back to the input so the user sees what
      // they actually committed (e.g. typed 10000 → shows 8192).
      setDraft(String(clamped));
    }
    if (clamped === value) {
      // No-op; don't bother prompting.
      return;
    }
    committingRef.current = true;
    try {
      const ok = await confirm({
        title: `Resize canvas ${label} to ${clamped}px?`,
        message: `Current size is ${otherDim} × ${value} px. New size will be ${
          label === 'width' ? `${clamped} × ${otherDim}` : `${otherDim} × ${clamped}`
        } px.`,
        detail:
          'Existing text, barcode, and image elements stay at their current ' +
          'x/y positions. Anything beyond the new canvas edge will be off-screen ' +
          '(still in the template, just clipped in the preview). You can drag ' +
          'them back into view after the resize.',
        confirmLabel: 'Resize canvas',
      });
      if (ok) {
        onCommit(clamped);
      } else {
        // Cancelled — restore the field to the (unchanged) template value.
        setDraft(String(value ?? ''));
      }
    } finally {
      committingRef.current = false;
    }
  }

  return (
    <Input
      id={id}
      type="number"
      min="64"
      max="8192"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();   // triggers commitDraft via onBlur
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(String(value ?? ''));
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function stripEphemeral(t) {
  if (!t) return null;
  return {
    name: t.name,
    description: t.description,
    canvasWidth: t.canvasWidth,
    canvasHeight: t.canvasHeight,
    elements: t.elements,
    // v0.27.0: inset must be in the saved/compared shape, otherwise an
    // inset-only change looks like a no-op (no save) and undo/redo can't
    // capture it.
    inset: t.inset ?? null,
    tags: t.tags,
  };
}

/** Expand #RGB → #RRGGBB so <input type="color"> (which requires the
 *  6-digit form) shows the right swatch. Anything invalid falls back to
 *  white. */
function expandHex(hex) {
  const s = String(hex || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return ('#' + s.slice(1).split('').map((c) => c + c).join('')).toUpperCase();
  }
  return '#FFFFFF';
}

