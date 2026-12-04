import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Field, Input, Modal, Pagination, paginate, Select, Textarea } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { appImageSrc } from '../../lib/imageUrl.js';
import { confirm } from '../../components/ConfirmModal.jsx';
import { BulkSourcePanel } from './BulkSourcePanel.jsx';
import { BulkGallery } from './BulkGallery.jsx';
import { PromptLibraryModal } from './PromptLibraryModal.jsx';
import { ProductCombobox } from './ProductCombobox.jsx';
import { selectSettingsTab } from '../Settings/settingsTabs.js';
import { AiModelPicker, formatRatioLabel, formatPerImageCost } from '../../components/AiModelPicker.jsx';
import { AiProviderIcon } from '../../components/AiProviderIcon.jsx';
import { PROMPT_LIBRARY, loadPresetPrefs, matchPresetForPrompt } from '../../lib/promptLibrary.js';

const MODE_STORAGE_KEY = 'AIStudio.mode';
const BULK_EXPORT_DIR_STORAGE_KEY = 'AIStudio.bulkExportDir';

function loadMode() {
  try {
    const v = localStorage.getItem(MODE_STORAGE_KEY);
    if (v === 'bulk' || v === 'product') return v;
  } catch {}
  return 'product';
}

function loadBulkExportDir() {
  try { return localStorage.getItem(BULK_EXPORT_DIR_STORAGE_KEY) || null; }
  catch { return null; }
}

const STATUS_TONE = {
  queued:    { tone: 'slate',   label: 'Queued' },
  running:   { tone: 'blue',    label: 'Running' },
  done:      { tone: 'emerald', label: 'Done' },
  failed:    { tone: 'rose',    label: 'Failed' },
  cancelled: { tone: 'slate',   label: 'Cancelled' },
};

const VARIABLE_TOKENS = ['{sku}', '{name}', '{brand}', '{color}', '{category}', '{description}'];

const QUICK_MODIFIERS = [
  { label: '+ Pure white bg', text: 'pure white seamless studio background' },
  { label: '+ Soft shadow', text: 'subtle natural contact shadow underneath' },
  { label: '+ Keep label sharp', text: 'keep all logos, text, and product details sharp and unchanged' },
  { label: '+ Studio daylight', text: 'soft diffused studio daylight, true-to-life colors' },
  { label: '+ Modern showroom', text: 'tasteful modern architectural showroom setting' },
];

function fillTemplate(body, ctx) {
  if (!body) return '';
  return body
    .replace(/\{sku\}/gi,         ctx.sku ?? '')
    .replace(/\{name\}/gi,        ctx.name ?? '')
    .replace(/\{brand\}/gi,       ctx.brand ?? '')
    .replace(/\{color\}/gi,       ctx.colorFinish ?? '')
    .replace(/\{category\}/gi,    ctx.category ?? '')
    .replace(/\{description\}/gi, ctx.description ?? '')
    .trim();
}

export function AIStudio() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  // v0.11.3: read from `allProducts` (filter-agnostic) so the Source
  // picker isn't surprised when the Library is filtered. Previously the
  // combobox showed `products` which mirrors the Library's filters — new
  // products outside the active filter were invisible from AI Studio.
  const products = useAppStore((s) => s.allProducts);
  const brands = useAppStore((s) => s.brands);
  const categories = useAppStore((s) => s.categories);
  const models = useAppStore((s) => s.aiModels);
  const tasks = useAppStore((s) => s.aiTasks);
  const prompts = useAppStore((s) => s.aiPrompts);
  const galleryByProduct = useAppStore((s) => s.aiGalleryByProduct);
  const sourceProductId = useAppStore((s) => s.aiSourceProductId);
  const sourceImagePath = useAppStore((s) => s.aiSourceImagePath);
  const selectedModelKey = useAppStore((s) => s.aiSelectedModelKey);
  const promptText = useAppStore((s) => s.aiPromptText);
  const aiOptions = useAppStore((s) => s.aiOptions);
  const setAiSourceProduct = useAppStore((s) => s.setAiSourceProduct);
  const setAiSourceImage = useAppStore((s) => s.setAiSourceImage);
  const setAiSelectedModel = useAppStore((s) => s.setAiSelectedModel);
  const setAiPrompt = useAppStore((s) => s.setAiPrompt);
  const setAiOptions = useAppStore((s) => s.setAiOptions);
  const queueAiTask = useAppStore((s) => s.queueAiTask);
  const repairAiTask = useAppStore((s) => s.repairAiTask);
  const queueFreshAiTask = useAppStore((s) => s.queueFreshAiTask);
  const cancelAiTask = useAppStore((s) => s.cancelAiTask);
  const removeAiTask = useAppStore((s) => s.removeAiTask);
  const refreshAiGalleryFor = useAppStore((s) => s.refreshAiGalleryFor);
  const refreshAiPrompts = useAppStore((s) => s.refreshAiPrompts);
  const refreshAiTasks = useAppStore((s) => s.refreshAiTasks);
  const refreshAiModels = useAppStore((s) => s.refreshAiModels);
  // v0.1.21: in client mode several panels show where their settings live
  // rather than offering a control that cannot work.
  const isClientMode = useAppStore((s) => s.appMode) === 'client';
  const addToast = useAppStore((s) => s.addToast);
  // v0.11.1: lets the user jump from AI Studio's Source picker straight
  // into Image Workspace for the selected product — mirrors the Library's
  // table row "Process →" action so users don't have to navigate back.
  const openProductInWorkspace = useAppStore((s) => s.openProductInWorkspace);
  const openLibraryProduct = useAppStore((s) => s.openLibraryProduct);
  const setActiveModule = useAppStore((s) => s.setActiveModule);

  const [providersInfo, setProvidersInfo] = useState(null);

  const [sourceImages, setSourceImages] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState(null);
  // v0.39.0: built-in prompt-library browser.
  const [promptLibraryOpen, setPromptLibraryOpen] = useState(false);
  const [costEstimate, setCostEstimate] = useState(null);
  // Pixel dimensions of the selected source image — priced as image input
  // tokens in the cost estimate (see main/ai/pricing.js).
  const [sourceDims, setSourceDims] = useState(null);
  const [previewingPath, setPreviewingPath] = useState(null);
  const [previewItem, setPreviewItem] = useState(null); // { entry, initialMode }
  const [presetPrefs, setPresetPrefs] = useState(() => loadPresetPrefs(activeCompanyId));
  useEffect(() => {
    setPresetPrefs(loadPresetPrefs(activeCompanyId));
  }, [activeCompanyId]);
  const [queuePage, setQueuePage] = useState(0);

  // v0.11.0: bulk mode. `mode` toggles between the existing per-product
  // flow and the new folder/bulk flow. `bulkFiles` is the list of source
  // files picked for the next batch (each { abs, rel, name, size }).
  // `bulkRefreshKey` bumps after a successful enqueue so BulkGallery
  // re-fetches once the runner finishes the new tasks.
  const [mode, setMode] = useState(loadMode);
  const [stageTab, setStageTab] = useState('gallery'); // 'gallery' | 'queue'
  const [bulkFiles, setBulkFiles] = useState([]);
  const [bulkRefreshKey, setBulkRefreshKey] = useState(0);
  // v0.11.5: optional external export folder. When set, the runner copies
  // each bulk result here (in addition to the internal gallery) using the
  // input file's basename. Persisted so users don't pick every session.
  const [bulkExportDir, setBulkExportDir] = useState(loadBulkExportDir);
  useEffect(() => {
    try { localStorage.setItem(MODE_STORAGE_KEY, mode); } catch {}
  }, [mode]);
  useEffect(() => {
    try {
      if (bulkExportDir) localStorage.setItem(BULK_EXPORT_DIR_STORAGE_KEY, bulkExportDir);
      else localStorage.removeItem(BULK_EXPORT_DIR_STORAGE_KEY);
    } catch {}
  }, [bulkExportDir]);
  // Small default (10) keeps the queue compact — the gallery above stays
  // visible without scrolling once a few generations are running.
  const [queuePageSize, setQueuePageSize] = useState(10);
  // Local cache for products referenced by queue tasks but missing from
  // the store's product list (e.g. fetched lazily, paginated out, or
  // belonging to a no-longer-active filter). Maps productId → product|null.
  // null means "we asked and the product genuinely doesn't exist anymore".
  const [extraProducts, setExtraProducts] = useState(() => new Map());

  // Initial loads.
  useEffect(() => {
    if (models.length === 0) refreshAiModels();
    // v0.11.3: ensure the filter-agnostic product list is populated. It's
    // normally seeded by setActiveCompany on boot, but a defensive
    // refresh on AI Studio mount guards against stale state from very
    // long sessions or future call paths that skip the company switch.
    if (products.length === 0) useAppStore.getState().refreshAllProducts();
    refreshAiTasks();
    refreshAiPrompts();
    if (window.api?.ai?.listProviders) {
      window.api.ai.listProviders()
        .then((list) => setProvidersInfo(Array.isArray(list) ? list : []))
        .catch(() => {});
    }
    // v0.26.41 (audit pass): `[]` is intentional. We want a single
    // mount-time kickoff of the AI page's data. The conditional
    // `models.length === 0` guards inside the effect mean adding
    // models.length to deps would cause a flicker (effect re-runs
    // when list changes from empty to non-empty). The refreshX
    // functions are zustand selector outputs — stable refs, so
    // listing them wouldn't cause re-fires, but listing them
    // without models.length / products.length wouldn't lint clean
    // either. Cleanest: keep `[]` + document why.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // If the saved/default model key isn't in the catalog (e.g. a model was
  // removed between releases, or a fresh install hits a stale config), snap
  // to the first available model so the <Select> doesn't show a phantom
  // value the user can't actually pick.
  useEffect(() => {
    if (!models.length) return;
    if (!models.some((m) => m.key === selectedModelKey)) {
      setAiSelectedModel(models[0].key);
    }
  }, [models, selectedModelKey, setAiSelectedModel]);

  // Whenever the source product changes, fetch its images + gallery.
  useEffect(() => {
    if (!sourceProductId) { setSourceImages([]); return undefined; }
    /* v0.1.27: ignore a response for a product we have already navigated away
     * from. Without this, switching quickly from product A to B could paint A's
     * thumbnails into B's panel — and since the panel queues whichever source
     * image is selected, the next task would use A's image path against B's
     * product id. */
    let cancelled = false;
    window.api.images.listByProduct(sourceProductId)
      .then((imgs) => { if (!cancelled) setSourceImages(imgs); })
      .catch(() => { if (!cancelled) setSourceImages([]); });
    refreshAiGalleryFor(sourceProductId);
    return () => { cancelled = true; };
  }, [sourceProductId, refreshAiGalleryFor]);

  /* v0.1.11: this was an early `return`, which made every hook declared
   * below it conditional. React requires the same hooks in the same order on
   * every render, so switching to (or away from) a company with no active
   * selection changed the hook count and React threw. The empty state now
   * branches inside the single return, below all hooks. */
  const noCompanySelected = !activeCompanyId;

  const selectedModel = models.find((m) => m.key === selectedModelKey) ?? models[0];
  const supportsSource = Boolean(selectedModel?.supportsSource);
  const usingSource = supportsSource && Boolean(sourceImagePath);
  const sourceImg = sourceImages.find((i) => i.filepath === sourceImagePath);
  // Memoize a products-by-id Map so the queue row loop below doesn't do
  // products.find() (O(N) per row → O(N×M) per render — really bites at
  // 100 tasks × 500 products).
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  /**
   * Resolve a task's product. Hits the local store first; falls back to the
   * `extraProducts` cache for ones we've lazy-fetched. Returns:
   *   - product object if known
   *   - null if we've checked and the product genuinely no longer exists
   *   - undefined if we haven't tried yet (the backfill effect below
   *     will fetch it on the next tick)
   */
  function resolveTaskProduct(t) {
    if (!t?.productId) return null;
    if (productsById.has(t.productId)) return productsById.get(t.productId);
    if (extraProducts.has(t.productId)) return extraProducts.get(t.productId);
    return undefined;
  }

  // Backfill: any task whose productId isn't in the local products list and
  // hasn't been resolved yet gets a single IPC fetch. Caches the result
  // (including null for "gone") in `extraProducts` so we never re-fetch.
  // Without this, deleted products / paginated-out products leave the queue
  // showing an unhelpful "—" with no way to recover the SKU.
  useEffect(() => {
    const missing = new Set();
    for (const t of tasks) {
      if (!t.productId) continue;
      if (productsById.has(t.productId)) continue;
      if (extraProducts.has(t.productId)) continue;
      missing.add(t.productId);
    }
    if (missing.size === 0) return;
    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        [...missing].map(async (id) => {
          try {
            const p = await window.api.products.get(id);
            return [id, p ?? null];
          } catch {
            return [id, null];
          }
        }),
      );
      if (cancelled) return;
      setExtraProducts((prev) => {
        const next = new Map(prev);
        for (const [id, p] of results) next.set(id, p);
        return next;
      });
    })();
    return () => { cancelled = true; };
  }, [tasks, productsById, extraProducts]);

  const sourceProduct = productsById.get(sourceProductId);

  const productCtx = sourceProduct ? {
    sku: sourceProduct.sku,
    name: sourceProduct.name,
    brand: brands.find((b) => b.id === sourceProduct.brandId)?.name,
    colorFinish: sourceProduct.colorFinish,
    category: categories.find((c) => c.id === sourceProduct.categoryId)?.name,
    description: sourceProduct.description,
  } : {};

  const filledPrompt = fillTemplate(promptText, productCtx);

  /* Source image pixel dimensions. Loading it through the app-image protocol
   * is the cheapest way to learn its real size without a main-process read;
   * the estimate turns that into image input tokens. */
  useEffect(() => {
    if (!usingSource) { setSourceDims(null); return undefined; }
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setSourceDims({ width: img.naturalWidth, height: img.naturalHeight }); };
    img.onerror = () => { if (!cancelled) setSourceDims(null); };
    img.src = appImageSrc(sourceImagePath, sourceImg?.contentHash);
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  }, [usingSource, sourceImagePath, sourceImg?.contentHash]);

  /* Pre-flight cost estimate — text input + image input + image output
   * tokens, priced with OpenAI's published rates (main/ai/pricing.js). The
   * exact cost is recorded from the API's `usage` block after each run. */
  useEffect(() => {
    const count = aiOptions.numImages ?? aiOptions.nVariants ?? 1;
    if (!window.api || !selectedModelKey) return undefined;
    let cancelled = false;
    window.api.ai
      .estimateCost(selectedModelKey, count, {
        quality: aiOptions.quality,
        size: aiOptions.size,
        prompt: filledPrompt,
        sourceWidth: usingSource ? sourceDims?.width : undefined,
        sourceHeight: usingSource ? sourceDims?.height : undefined,
      })
      .then((est) => { if (!cancelled) setCostEstimate(est); })
      .catch(() => { if (!cancelled) setCostEstimate(null); });
    return () => { cancelled = true; };
  }, [
    selectedModelKey, aiOptions.numImages, aiOptions.nVariants, aiOptions.quality,
    aiOptions.size, filledPrompt, usingSource, sourceDims,
  ]);

  function handleApplyTemplate(tpl) {
    setAiPrompt(tpl.body);
    addToast(`Applied template "${tpl.name}"`, 'info');
  }

  function openConfirm() {
    if (!filledPrompt) { addToast('Prompt is empty', 'error'); return; }
    if (mode === 'bulk') {
      if (bulkFiles.length === 0) { addToast('Pick at least one image first', 'error'); return; }
    }
    setConfirmOpen(true);
  }

  async function handleQueue() {
    setConfirmOpen(false);
    try {
      const opts = { ...aiOptions };
      // Attach the source image's pixel size so the stored cost estimate
      // prices image input tokens (the runner re-reads the file anyway).
      if (usingSource && sourceDims) {
        opts.sourceWidth = sourceDims.width;
        opts.sourceHeight = sourceDims.height;
      }
      if (mode === 'bulk') {
        const sourcePaths = bulkFiles.map((f) => f.abs);
        // v0.11.5: thread the export folder into each task's options so
        // the runner can mirror outputs there. Trim trailing slashes for
        // path consistency on the main process side.
        const optionsWithExport = bulkExportDir
          ? { ...opts, exportDir: bulkExportDir.replace(/\/+$/, '') }
          : opts;
        const res = await window.api.ai.queueBulkBatch({
          companyId: activeCompanyId,
          sourcePaths,
          provider: selectedModel.provider,
          model: selectedModel.key,
          prompt: filledPrompt,
          options: optionsWithExport,
        });
        // Refresh the on-page task list so they show up immediately in the queue.
        await refreshAiTasks();
        if (res.skipped?.length) {
          addToast(`Queued ${res.queued} · ${res.skipped.length} skipped (import failed)`, 'info');
        } else {
          addToast(`Queued ${res.queued} bulk task${res.queued === 1 ? '' : 's'}`, 'success');
        }
        setBulkFiles([]);
        setBulkRefreshKey((k) => k + 1);
      } else {
        const count = opts.numImages ?? opts.nVariants ?? 1;
        await queueAiTask({
          productId: sourceProductId,
          sourceImagePath: usingSource ? sourceImagePath : null,
          provider: selectedModel.provider,
          model: selectedModel.key,
          prompt: filledPrompt,
          options: opts,
        });
        addToast(`Queued ${count} generation${count === 1 ? '' : 's'}`, 'success');
      }
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  function openNewPrompt() {
    setEditingPrompt({});
    setPromptModalOpen(true);
  }
  function openEditPrompt(tpl) {
    setEditingPrompt(tpl);
    setPromptModalOpen(true);
  }
  async function handleSavePrompt(payload) {
    try {
      if (editingPrompt?.id) {
        await window.api.ai.updatePrompt(editingPrompt.id, payload);
        addToast('Template saved', 'success');
      } else {
        await window.api.ai.createPrompt({ companyId: activeCompanyId, ...payload });
        addToast('Template created', 'success');
      }
      await refreshAiPrompts();
      setPromptModalOpen(false);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }
  async function handleDeletePrompt(id) {
    const ok = await confirm({
      title: 'Delete this template?',
      detail: 'This cannot be undone.',
      danger: true,
      confirmLabel: 'Delete template',
    });
    if (!ok) return;
    try {
      await window.api.ai.removePrompt(id);
      await refreshAiPrompts();
      addToast('Template deleted', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handlePromoteGallery(entryId, { asMain = false } = {}) {
    try {
      await window.api.ai.promoteGallery({ galleryId: entryId, asMain });
      refreshAiGalleryFor(sourceProductId);
      useAppStore.getState().refreshProducts();
      // Refresh tasks too so the "promoted N/M" badge updates immediately,
      // without waiting for the next ai:taskUpdate event from the runner.
      refreshAiTasks();
      addToast(asMain ? 'Set as main image' : 'Added to product images', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleFavoriteGallery(entryId, isFavorite) {
    try {
      await window.api.ai.favoriteGallery(entryId, isFavorite);
      refreshAiGalleryFor(sourceProductId);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  /**
   * Click a queue row's SKU → load that task's product (and its source image,
   * if any) back into the Source picker at the top of the page so the user
   * can keep iterating with the same input. We also smooth-scroll the page
   * back to the top so the Source section is visible — without this, on a
   * long page the picker change is invisible and the click feels broken.
   */
  function jumpToTaskSource(task) {
    if (!task?.productId) return;
    setAiSourceProduct(task.productId);
    if (task.sourceImagePath) {
      // Set the source image too — the store clears it on setAiSourceProduct,
      // so we have to re-set after.
      setTimeout(() => setAiSourceImage(task.sourceImagePath), 0);
    }
    try {
      // Scroll the AI Studio scroll container to the top. Fall back to
      // window scroll for layouts where the page itself scrolls.
      const root = document.querySelector('.page--ai, .ai-layout, .page');
      if (root) root.scrollTo({ top: 0, behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (_) { /* not fatal */ }
  }

  async function handleRemoveGallery(entryId) {
    const ok = await confirm({
      title: 'Delete this generation?',
      message: 'It leaves the AI gallery, and its image file moves to the Trash on the Mac that holds the data.',
      detail: 'To get it back, open the Trash in Finder and choose Put Back — the gallery entry itself is not restored.',
      danger: true,
      confirmLabel: 'Delete generation',
    });
    if (!ok) return;
    try {
      await window.api.ai.removeGallery(entryId);
      refreshAiGalleryFor(sourceProductId);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  const queueLen = tasks.filter((t) => t.status === 'queued' || t.status === 'running').length;

  const enabledPresets = useMemo(() => {
    const disabledCustom = new Set(presetPrefs?.disabledCustomIds || []);
    const enabledBuiltin = new Set(presetPrefs?.enabledBuiltinIds || []);
    const enabledCustom = (prompts || [])
      .filter((p) => !disabledCustom.has(p.id))
      .map((p) => ({
        id: p.id,
        source: 'custom',
        name: p.name,
        body: p.body,
        swatch: null,
        raw: p,
      }));
    const enabledBuiltins = PROMPT_LIBRARY
      .filter((b) => enabledBuiltin.has(b.id))
      .map((b) => ({
        id: b.id,
        source: 'builtin',
        name: b.label,
        body: b.body,
        swatch: b.swatch,
        effect: b.effect,
        raw: b,
      }));
    return [...enabledCustom, ...enabledBuiltins];
  }, [prompts, presetPrefs]);

  const recentProducts = useMemo(() => {
    const out = [];
    const byPid = new Map();
    for (const t of (tasks || [])) {
      if (!t?.productId) continue;
      const p = productsById.get(t.productId);
      if (!p) continue;
      let entry = byPid.get(p.id);
      if (!entry) {
        if (out.length >= 6) continue;
        entry = { product: p, runCount: 0, lastStatus: t.status };
        byPid.set(p.id, entry);
        out.push(entry);
      }
      entry.runCount += 1;
    }
    return out;
  }, [tasks, productsById]);

  const quickStartProducts = useMemo(() => {
    if (recentProducts.length > 0) return recentProducts;
    return (products || [])
      .filter((p) => p?.mainImagePath && (p.imageCount ?? 0) > 0)
      .slice(0, 6)
      .map((p) => ({ product: p, runCount: 0, lastStatus: null }));
  }, [recentProducts, products]);

  function appendModifier(snippet) {
    const cur = String(promptText || '').trim();
    if (!cur) {
      setAiPrompt(snippet);
      return;
    }
    if (cur.toLowerCase().includes(snippet.toLowerCase())) return;
    const sep = cur.endsWith(',') || cur.endsWith('.') ? ' ' : ', ';
    setAiPrompt(`${cur}${sep}${snippet}`);
  }

  // Queue pagination — newest first (the store already returns tasks in DESC order).
  const queuePager = useMemo(
    () => paginate(tasks.length, queuePage, queuePageSize),
    [tasks.length, queuePage, queuePageSize],
  );
  const visibleTasks = useMemo(
    () => tasks.slice(queuePager.pageStart, queuePager.pageEnd),
    [tasks, queuePager.pageStart, queuePager.pageEnd],
  );
  const gallery = sourceProductId ? (galleryByProduct[sourceProductId] ?? []) : [];

  return (
    noCompanySelected ? (
      <div className="page">
        <PageHeader title="AI Studio" />
        <NoCompanyState purpose="generate images for its products" />
      </div>
    ) : (
      <>
    <div className="page page--ai">
      <PageHeader
        title="AI Studio"
        backTo={sourceProductId ? { module: 'library', label: 'Product Library' } : undefined}
        subtitle={mode === 'bulk'
          ? 'Bulk mode — pick a folder or drop images to run them through any model.'
          : 'Edit product photos or generate new images across connected AI providers.'}
        actions={
          <>
            <div className="segments" role="tablist" aria-label="AI Studio mode">
              <button
                type="button"
                className={`segment${mode === 'product' ? ' is-active' : ''}`}
                onClick={() => setMode('product')}
                title="Generate for a specific product"
                role="tab"
                aria-selected={mode === 'product'}
              >Per product</button>
              <button
                type="button"
                className={`segment${mode === 'bulk' ? ' is-active' : ''}`}
                onClick={() => setMode('bulk')}
                title="Run a folder of images through any model"
                role="tab"
                aria-selected={mode === 'bulk'}
              >Bulk / Folder</button>
            </div>
          </>
        }
      />

      {Array.isArray(providersInfo) && providersInfo.every((p) => !p.configured) ? (
        <div
          role="note"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            padding: '10px 14px',
            marginBottom: 12,
            borderRadius: 8,
            background: 'var(--c-surface)',
            border: '1px solid var(--c-border)',
          }}
        >
          <span style={{ fontSize: 13 }}>
            <strong>No AI provider connected yet</strong> — add a Google Gemini, OpenAI, Together AI, fal.ai, or custom API key to generate images.
          </span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              selectSettingsTab('studio', 'ai');
              setActiveModule('settings');
            }}
          >
            Open AI Settings →
          </Button>
        </div>
      ) : null}

      <div className="ai-studio-split">
        {/* ─── LEFT PANE: Compact Composer ─── */}
        <aside className="ai-composer">
          <div className="ai-composer__body">
            {/* 1. Source */}
            {mode === 'bulk' ? (
              <div className="ai-composer__section">
                <div className="ai-composer__head">
                  <span className="ai-composer__title">1. Source images</span>
                </div>
                <BulkSourcePanel
                  files={bulkFiles}
                  onFilesChange={setBulkFiles}
                  onError={(msg) => addToast(msg, 'error')}
                  exportDir={bulkExportDir}
                  isClient={isClientMode}
                  onExportDirChange={setBulkExportDir}
                />
              </div>
            ) : (
              <div className="ai-composer__section">
                <div className="ai-composer__head">
                  <span className="ai-composer__title">1. Source product</span>
                  {sourceProductId ? (
                    <div className="ai-composer__head-actions">
                      <Button
                        size="sm"
                        onClick={() => openLibraryProduct(sourceProductId)}
                        title="Open this product record in Product Library"
                      >Edit</Button>
                      <Button
                        size="sm"
                        onClick={() => openProductInWorkspace(sourceProductId)}
                        title="Open this product in Image Workspace (crop, watermark, bg removal)"
                      >Workspace</Button>
                    </div>
                  ) : null}
                </div>
                <ProductCombobox
                  products={products}
                  value={sourceProductId}
                  onChange={setAiSourceProduct}
                  ariaLabel="Source product"
                />
                {!sourceProductId && recentProducts.length > 0 ? (
                  <div className="ai-recent-pills" aria-label="Recent products">
                    <span className="ai-recent-pills__label muted">Recent</span>
                    {recentProducts.slice(0, 5).map(({ product: p }) => (
                      <button
                        key={p.id}
                        type="button"
                        className="ai-recent-pill"
                        onClick={() => setAiSourceProduct(p.id)}
                        title={p.name ? `${p.sku} · ${p.name}` : p.sku}
                      >
                        {p.sku}
                      </button>
                    ))}
                  </div>
                ) : null}
                {sourceProductId ? (
                  sourceImages.length === 0 ? (
                    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                      No photos on this product yet — generating will create a fresh image from text.
                    </p>
                  ) : (
                    <>
                      <div className="ai-source-thumbs">
                        {sourceImages.map((img) => {
                          const src = appImageSrc(img.filepath, img.contentHash);
                          const active = sourceImagePath === img.filepath;
                          return (
                            <button
                              key={img.filepath}
                              type="button"
                              className={`ai-thumb${active ? ' is-active' : ''}`}
                              onClick={() => setAiSourceImage(active ? null : img.filepath)}
                              title={active ? `Unselect ${img.filename} (switch to text-to-image)` : `Use ${img.filename} as reference`}
                            >
                              <img src={src} alt="" loading="lazy" />
                            </button>
                          );
                        })}
                      </div>
                      <div className="ai-composer__hint-row">
                        <span className="muted ai-selected-ref" style={{ fontSize: 11.5 }}>
                          {sourceImagePath
                            ? `Reference: ${sourceImg?.filename ?? 'Selected photo'}`
                            : 'Click a photo to edit it, or leave empty for text-to-image'}
                        </span>
                        {sourceImagePath ? (
                          <button
                            type="button"
                            className="ai-link-btn"
                            onClick={() => setAiSourceImage(null)}
                          >Clear</button>
                        ) : null}
                      </div>
                    </>
                  )
                ) : null}
              </div>
            )}

            {/* 2. Prompt & Compact Preset Pills */}
            <div className="ai-composer__section ai-composer__section--prompt">
              <div className="ai-composer__head">
                <span className="ai-composer__title">2. Prompt</span>
                <div className="ai-composer__head-actions">
                  <Button size="sm" onClick={() => setPromptLibraryOpen(true)}>
                    Library ({enabledPresets.length})
                  </Button>
                  <Button size="sm" onClick={openNewPrompt}>+ Preset</Button>
                </div>
              </div>

              {(() => {
                const activeMatch = matchPresetForPrompt(promptText, prompts, productCtx);

                return enabledPresets.length > 0 ? (
                  <div className="ai-preset-chips" role="list" aria-label="Prompt presets">
                    {enabledPresets.map((p) => {
                      const isActive = activeMatch && activeMatch.id === p.id && activeMatch.source === p.source;
                      return (
                        <div key={`${p.source}:${p.id}`} className={`ai-preset-chip${isActive ? ' is-active' : ''}`} role="listitem">
                          <button
                            type="button"
                            className="ai-preset-chip__btn"
                            onClick={() => handleApplyTemplate({ name: p.name, body: p.body })}
                            title={`${p.effect ? `${p.effect} — ` : ''}${p.body}`}
                          >
                            {p.swatch ? (
                              <span className="ai-preset-chip__dot" style={{ background: p.swatch }} aria-hidden="true" />
                            ) : null}
                            <span>{p.name}</span>
                          </button>
                          {p.source === 'custom' ? (
                            <span className="ai-preset-chip__actions">
                              <button
                                type="button"
                                className="ai-preset-chip__icon"
                                onClick={() => openEditPrompt(p.raw)}
                                title={`Edit "${p.name}"`}
                                aria-label={`Edit preset ${p.name}`}
                              >✎</button>
                              <button
                                type="button"
                                className="ai-preset-chip__icon ai-preset-chip__icon--danger"
                                onClick={() => handleDeletePrompt(p.id)}
                                title={`Delete "${p.name}"`}
                                aria-label={`Delete preset ${p.name}`}
                              >×</button>
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <span className="muted" style={{ fontSize: 12 }}>
                    No quick presets enabled — click Library above to enable or create one.
                  </span>
                );
              })()}

              <div className="ai-prompt-subhead">
                <span className="muted" style={{ fontSize: 11.5 }}>Instructions</span>
                {promptText.trim() ? (
                  <button
                    type="button"
                    className="ai-link-btn"
                    onClick={() => setAiPrompt('')}
                  >Clear prompt</button>
                ) : null}
              </div>

              <Textarea
                className="ai-prompt-textarea"
                rows={5}
                value={promptText}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Studio photo of the product on a clean white background, soft daylight, no shadows…"
                aria-label="Prompt"
              />

              {sourceProduct && /\{(sku|name|brand|color|category|description)\}/i.test(promptText) ? (
                <div className="ai-prompt-preview">
                  <span className="section-hint">After filling</span>
                  <div className="ai-prompt-preview__body">{filledPrompt}</div>
                </div>
              ) : null}

              <div className="ai-token-row">
                {VARIABLE_TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    className="token-chip"
                    onClick={() => setAiPrompt(promptText ? `${promptText} ${tok}` : tok)}
                    title={`Insert ${tok} placeholder`}
                  >{tok}</button>
                ))}
              </div>
              <div className="ai-modifier-row" aria-label="Quick modifiers">
                {QUICK_MODIFIERS.map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    className="ai-modifier-chip"
                    onClick={() => appendModifier(m.text)}
                    title={`Append "${m.text}"`}
                  >{m.label}</button>
                ))}
              </div>
            </div>

            {/* 3. Model & Compact Options */}
            <div className="ai-composer__section">
              <div className="ai-composer__head">
                <span className="ai-composer__title">3. Model &amp; Output</span>
                <div className="ai-composer__head-actions">
                  {selectedModel?.providerLabel ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--c-text-muted)' }}>
                      <AiProviderIcon provider={selectedModel.provider} size={14} />
                      <span>{selectedModel.providerLabel}</span>
                    </span>
                  ) : null}
                  <Button
                    size="sm"
                    onClick={async () => {
                      await useAppStore.getState().refreshAiModels({ forceRefresh: true });
                      addToast('Refreshed live models from configured providers', 'success');
                    }}
                    title="Fetch latest live models from configured AI providers"
                  >
                    ↻ Refresh
                  </Button>
                </div>
              </div>

              {models.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', border: '1px dashed var(--c-border)', borderRadius: 6 }}>
                  <span className="muted" style={{ fontSize: 12 }}>All models disabled.</span>
                  <Button
                    size="sm"
                    onClick={() => { selectSettingsTab('studio', 'ai'); setActiveModule('settings'); }}
                  >Enable models →</Button>
                </div>
              ) : (
                <AiModelPicker
                  models={models}
                  value={selectedModelKey ?? ''}
                  onChange={(k) => setAiSelectedModel(k)}
                />
              )}

              <div className="ai-options-grid">
                {selectedModel?.sizes?.length ? (
                  <Field label="Ratio / size">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={selectedModel.sizes.includes(aiOptions.size) ? aiOptions.size : selectedModel.sizes[0]}
                        onChange={(e) => setAiOptions({ size: e.target.value })}
                      >
                        {selectedModel.sizes.map((s) => (
                          <option key={s} value={s}>{formatRatioLabel(s)}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ) : null}

                {selectedModel?.qualities?.length ? (
                  <Field label="Quality">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={selectedModel.qualities.includes(aiOptions.quality) ? aiOptions.quality : selectedModel.qualities[0]}
                        onChange={(e) => setAiOptions({ quality: e.target.value })}
                      >
                        {selectedModel.qualities.map((q) => <option key={q} value={q}>{q}</option>)}
                      </Select>
                    )}
                  </Field>
                ) : null}

                {selectedModel?.nMax > 1 ? (
                  <Field label="Count">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="number"
                        min="1"
                        max={selectedModel.nMax}
                        value={Math.min(aiOptions.numImages ?? 1, selectedModel.nMax)}
                        onChange={(e) => setAiOptions({ numImages: Math.max(1, Math.min(selectedModel.nMax, Number(e.target.value) || 1)) })}
                        title={`Number of images (1–${selectedModel.nMax})`}
                      />
                    )}
                  </Field>
                ) : null}
              </div>

              {mode === 'product' && sourceProductId ? (
                <div className="ai-attach-compact">
                  <label
                    className="ai-attach-compact__item"
                    title="When the task finishes, append the first successful image onto this product automatically."
                  >
                    <input
                      type="checkbox"
                      checked={!!aiOptions.autoAddToProduct || !!aiOptions.autoPromoteAsMain}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setAiOptions({
                          autoAddToProduct: next,
                          autoPromoteAsMain: next ? !!aiOptions.autoPromoteAsMain : false,
                        });
                      }}
                    />
                    <span>Auto-add to product</span>
                  </label>
                  <label
                    className="ai-attach-compact__item"
                    title="Also set the added generation as the product's main photo (position 0)."
                  >
                    <input
                      type="checkbox"
                      checked={!!aiOptions.autoPromoteAsMain}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setAiOptions({
                          autoPromoteAsMain: next,
                          autoAddToProduct: next || !!aiOptions.autoAddToProduct,
                        });
                      }}
                    />
                    <span>Set as main image</span>
                  </label>
                </div>
              ) : null}

              {selectedModel ? (
                <div className="ai-model-status muted">
                  <span>{selectedModel.supportsSource ? 'Photo edit & text' : 'Text-to-image only'}</span>
                  <span aria-hidden>·</span>
                  <span>
                    {aiOptions.autoPromoteAsMain
                      ? 'Auto-add as main'
                      : aiOptions.autoAddToProduct
                        ? 'Auto-add to product'
                        : 'Gallery only'}
                  </span>
                  <span aria-hidden>·</span>
                  <span>{queueLen > 0 ? `${queueLen} running` : 'Queue idle'}</span>
                </div>
              ) : null}
            </div>
          </div>

          <footer className="ai-composer__footer">
            <div className="ai-composer__est">
              {costEstimate?.usd != null ? (
                <span className="ai-cost-line__money">
                  Est. {costEstimate.billingMode === 'approx' ? '~' : ''}${costEstimate.usd.toFixed(4)}
                  {costEstimate.perImageUsd != null ? ` (${formatPerImageCost(costEstimate.perImageUsd) || ''})` : ''}
                </span>
              ) : selectedModel?.estimatedPerImageUsd != null ? (
                <span className="ai-cost-line__money">{formatPerImageCost(selectedModel.estimatedPerImageUsd)}</span>
              ) : (
                <span className="muted">{queueLen > 0 ? `${queueLen} running` : 'Ready'}</span>
              )}
            </div>
            <Button
              variant="primary"
              onClick={openConfirm}
              disabled={
                !selectedModel ||
                (mode === 'product' && !sourceProductId) ||
                (mode === 'bulk' && bulkFiles.length === 0)
              }
              title={!selectedModel
                ? 'Pick a model first'
                : mode === 'product' && !sourceProductId
                  ? 'Pick a product first'
                  : mode === 'bulk' && bulkFiles.length === 0
                    ? 'Add source images first'
                    : undefined}
            >
              {mode === 'bulk'
                ? `Review & queue ${bulkFiles.length || ''} →`
                : 'Review & generate →'}
            </Button>
          </footer>
        </aside>

        {/* ─── RIGHT PANE: Live Results Stage & Queue ─── */}
        <section className="ai-stage">
          <div className="ai-stage__head">
            <div className="segments" role="tablist" aria-label="Studio output view">
              <button
                type="button"
                role="tab"
                aria-selected={stageTab === 'gallery'}
                className={`segment${stageTab === 'gallery' ? ' is-active' : ''}`}
                onClick={() => setStageTab('gallery')}
              >
                {mode === 'bulk' ? 'Bulk Results' : `Results Gallery${sourceProductId ? ` (${gallery.length})` : ''}`}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stageTab === 'queue'}
                className={`segment${stageTab === 'queue' ? ' is-active' : ''}`}
                onClick={() => setStageTab('queue')}
              >
                Queue ({queueLen > 0 ? `${queueLen} active` : tasks.length})
              </button>
            </div>
            <div className="section-head__actions">
              {stageTab === 'gallery' && mode === 'product' && sourceProductId ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => refreshAiGalleryFor(sourceProductId)}
                  title="Refresh gallery"
                >↻ Refresh</Button>
              ) : stageTab === 'queue' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => refreshAiTasks()}
                  title="Refresh queue"
                >↻ Refresh</Button>
              ) : null}
            </div>
          </div>

          <div className="ai-stage__body">
            {stageTab === 'gallery' ? (
              mode === 'bulk' ? (
                <BulkGallery
                  refreshKey={bulkRefreshKey}
                  addToast={addToast}
                />
              ) : !sourceProductId ? (
                <div className="ai-stage__welcome">
                  <div className="ai-stage__welcome-head">
                    <h3 className="ai-stage__welcome-title">
                      {recentProducts.length > 0 ? 'Recent AI studio products' : 'Quick start — pick a product'}
                    </h3>
                    <p className="muted ai-stage__welcome-sub">
                      {recentProducts.length > 0
                        ? 'Jump back into a product gallery or search for any SKU on the left.'
                        : 'Select one of your products below or search by SKU on the left to start generating.'}
                    </p>
                  </div>
                  {quickStartProducts.length > 0 ? (
                    <div className="ai-recent-grid">
                      {quickStartProducts.map(({ product: p, runCount }) => (
                        <button
                          key={p.id}
                          type="button"
                          className="ai-recent-card"
                          onClick={() => setAiSourceProduct(p.id)}
                          title={p.name ? `${p.sku} · ${p.name}` : p.sku}
                        >
                          <div className="ai-recent-card__thumb">
                            {p.mainImagePath ? (
                              <img
                                src={appImageSrc(p.mainImagePath, p.contentHash || p.updatedAt, { w: 160 })}
                                alt=""
                                loading="lazy"
                              />
                            ) : (
                              <span className="muted" style={{ fontSize: 12 }}>No photo</span>
                            )}
                          </div>
                          <div className="ai-recent-card__body">
                            <span className="ai-recent-card__sku">{p.sku}</span>
                            {p.name ? <span className="ai-recent-card__name muted">{p.name}</span> : null}
                            <span className="ai-recent-card__meta">
                              {runCount > 0
                                ? `${runCount} AI run${runCount === 1 ? '' : 's'}`
                                : `${p.imageCount ?? 0} photo${(p.imageCount ?? 0) === 1 ? '' : 's'}`}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  {sourceImagePath ? (
                    <div className="ai-ref-banner">
                      <button
                        type="button"
                        className="ai-ref-banner__thumb"
                        onClick={() => setPreviewingPath(sourceImagePath)}
                        title="Click for full-size preview"
                      >
                        <img
                          src={appImageSrc(sourceImagePath, sourceImg?.contentHash)}
                          alt="Reference source"
                        />
                      </button>
                      <div className="ai-ref-banner__info">
                        <span className="ai-ref-banner__kicker">Reference photo</span>
                        <strong className="ai-ref-banner__name">
                          {sourceImages.find((i) => i.filepath === sourceImagePath)?.filename ?? 'Selected source'}
                        </strong>
                      </div>
                      <div className="ai-ref-banner__actions">
                        <Button size="sm" variant="ghost" onClick={() => setPreviewingPath(sourceImagePath)}>Zoom</Button>
                        <Button size="sm" variant="ghost" onClick={() => setAiSourceImage(null)}>Clear</Button>
                      </div>
                    </div>
                  ) : null}

                  {gallery.length === 0 ? (
                    <div className="ai-stage__empty">
                      <p className="muted">No generations for {sourceProduct?.sku || 'this product'} yet. Pick a preset or write a prompt and click Review &amp; generate.</p>
                    </div>
                  ) : (
                    <div className="ai-gallery">
                      {gallery.map((g) => {
                        const src = appImageSrc(g.filepath, g.id, { w: 420 });
                        const srcImgObj = g.sourceImagePath ? sourceImages.find((i) => i.filepath === g.sourceImagePath) : null;
                        const beforeSrc = g.sourceImagePath ? appImageSrc(g.sourceImagePath, srcImgObj?.contentHash, { w: 120 }) : null;
                        const matchedPreset = matchPresetForPrompt(g.prompt, prompts, productCtx);
                        const modelEntry = models.find((m) => m.key === `${g.provider}:${g.model}` || m.modelId === g.model);
                        const modelShort = modelEntry?.displayName || g.model;
                        return (
                          <div key={g.id} className={`ai-gallery__tile${g.isFavorite ? ' is-fav' : ''}${g.promotedToProduct ? ' is-promoted' : ''}`}>
                            <div className="ai-gallery__thumb-wrap">
                              <button
                                type="button"
                                className="ai-gallery__open"
                                onClick={() => setPreviewItem({ entry: g, initialMode: g.sourceImagePath ? 'slider' : 'result' })}
                                title={g.sourceImagePath ? 'Click to compare Before vs After' : 'Click to inspect full size'}
                              >
                                <img src={src} alt="" loading="lazy" />
                              </button>
                              {beforeSrc ? (
                                <button
                                  type="button"
                                  className="ai-gallery__before-pip"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewItem({ entry: g, initialMode: 'slider' });
                                  }}
                                  title="Original source photo — click to compare Before vs After"
                                >
                                  <img src={beforeSrc} alt="Original" loading="lazy" />
                                  <span className="ai-gallery__before-arrow">→ Fix</span>
                                </button>
                              ) : null}
                              <span className="ai-gallery__model-pill" title={`${g.provider}: ${g.model}`}>
                                <AiProviderIcon provider={g.provider} size={11} />
                                <span>{modelShort}</span>
                              </span>
                            </div>

                            <div className="ai-gallery__meta">
                              <div className="ai-gallery__meta-top">
                                {matchedPreset ? (
                                  <Badge tone={matchedPreset.source === 'custom' ? 'blue' : 'slate'}>
                                    {matchedPreset.name}
                                  </Badge>
                                ) : (
                                  <Badge tone="slate">Custom prompt</Badge>
                                )}
                                <button
                                  type="button"
                                  className="ai-link-btn"
                                  onClick={() => {
                                    if (g.prompt) setAiPrompt(g.prompt);
                                    if (g.sourceImagePath) setAiSourceImage(g.sourceImagePath);
                                    addToast('Loaded prompt & reference photo into Composer', 'info');
                                  }}
                                  title="Load this exact prompt (and source photo) back into the Composer"
                                >↺ Reuse</button>
                              </div>
                              <div className="ai-gallery__caption" title={g.prompt}>
                                {g.prompt ? g.prompt : '(no prompt)'}
                              </div>
                            </div>

                            <div className="ai-gallery__actions">
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={g.isFavorite ? 'Unfavorite' : 'Favorite'}
                                title={g.isFavorite ? 'Unfavorite' : 'Favorite'}
                                onClick={() => handleFavoriteGallery(g.id, !g.isFavorite)}
                              >{g.isFavorite ? '★' : '☆'}</Button>
                              {g.sourceImagePath ? (
                                <Button
                                  size="sm"
                                  onClick={() => setPreviewItem({ entry: g, initialMode: 'sideBySide' })}
                                  title="Compare Original vs AI Fix side by side"
                                >Compare</Button>
                              ) : null}
                              {!g.promotedToProduct ? (
                                <>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    title="Add to product images AND set as the main image (position 0)"
                                    onClick={() => handlePromoteGallery(g.id, { asMain: true })}
                                  >Set as main</Button>
                                  <Button
                                    size="sm"
                                    title="Add to product images (appended to the end)"
                                    onClick={() => handlePromoteGallery(g.id)}
                                  >Add to product</Button>
                                </>
                              ) : (
                                <>
                                  <Badge tone="emerald">On product</Badge>
                                  <Button
                                    size="sm"
                                    title="Re-import and set as the main image (handy if the product already has this generation but you want it on top)"
                                    onClick={() => handlePromoteGallery(g.id, { asMain: true })}
                                  >Set as main</Button>
                                </>
                              )}
                              <Button
                                variant="danger"
                                size="sm"
                                aria-label="Delete generation"
                                title="Delete"
                                onClick={() => handleRemoveGallery(g.id)}
                              >×</Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )
            ) : (
              <>
                {tasks.length === 0 ? (
                  <p className="section-hint">No tasks yet. Queue your first generation on the left.</p>
                ) : (
                  <div className="data-table-wrap">
                  <table className="data-table ai-queue">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Prompt</th>
                        <th>Status</th>
                        <th>On product</th>
                        <th className="is-num">Cost</th>
                        <th className="is-num">Progress</th>
                        <th className="is-actions" aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                    {visibleTasks.map((t) => {
                      const productResolved = resolveTaskProduct(t);
                      const product = productResolved && typeof productResolved === 'object' ? productResolved : null;
                      const isStuckDone = t.status === 'done' && (t.galleryCount ?? 0) === 0;
                      const needsRecovery = t.status === 'failed' || t.status === 'cancelled';
                      let status = STATUS_TONE[t.status] ?? STATUS_TONE.queued;
                      if (isStuckDone) status = { tone: 'amber', label: 'No saved images' };
                      else if (t.status === 'done' && t.errorMessage) status = { tone: 'amber', label: 'Done · warnings' };
                      const errorOrPrompt = t.errorMessage
                        || (isStuckDone ? 'No images are saved in the gallery. Queue fresh submits a new paid generation.' : null);
                      return (
                        <tr key={t.id}>
                          <td className="ai-queue__product">
                          <div className="ai-queue__col">
                            {product ? (
                              <button
                                type="button"
                                className="ai-queue__sku-link col-sku"
                                onClick={() => { jumpToTaskSource(t); setStageTab('gallery'); }}
                                title={`Open ${product.sku} in Composer`}
                              >
                                {product.sku}
                              </button>
                            ) : !t.productId ? (
                              <span className="col-sku muted" title="This task was queued without a source product">(no product)</span>
                            ) : productResolved === null ? (
                              <span className="col-sku muted" title={`Product ${t.productId} no longer exists in this company`}>(product removed)</span>
                            ) : (
                              <span className="col-sku muted">…</span>
                            )}
                            <span className="muted">{t.model}</span>
                          </div>
                          </td>
                          <td className="ai-queue__prompt">
                          {errorOrPrompt ? (
                            <span className="ai-queue__error" title={errorOrPrompt}>{errorOrPrompt}</span>
                          ) : (
                            <span className="muted" title={t.prompt}>{t.prompt.slice(0, 50)}{t.prompt.length > 50 ? '…' : ''}</span>
                          )}
                          </td>
                          <td><Badge tone={status.tone}>{status.label}</Badge></td>
                          <td className="ai-queue__promo">
                            {(t.galleryCount ?? 0) > 0 ? (
                              <Badge tone={t.promotedCount >= t.galleryCount ? 'emerald'
                                        : t.promotedCount > 0                ? 'amber'
                                                                             : 'slate'}>
                                {t.promotedCount >= t.galleryCount
                                  ? `★ All ${t.galleryCount} on product`
                                  : t.promotedCount > 0
                                    ? `★ ${t.promotedCount}/${t.galleryCount} on product`
                                    : `${t.galleryCount} awaiting review`}
                              </Badge>
                            ) : null}
                          </td>
                          <td className="is-num">
                          {t.costActual != null || t.costEstimate != null ? (
                            <span
                              className="ai-queue__cost"
                              title={t.costActual != null
                                ? 'Recorded cost from returned token usage across this task’s submissions'
                                : 'Estimated cost — the actual cost is recorded when the run finishes'}
                            >
                              {t.costActual != null
                                ? `$${Number(t.costActual).toFixed(4)}`
                                : `≈$${Number(t.costEstimate).toFixed(4)}`}
                            </span>
                          ) : null}
                          </td>
                          <td className="is-num ai-queue__progress">
                            {t.status === 'running' ? `${Math.round((t.progress ?? 0) * 100)}%` : null}
                          </td>
                          <td className="is-actions">
                            {needsRecovery || isStuckDone ? (
                              <>
                                {needsRecovery ? <Button
                                  size="sm"
                                  title="After the request settles, submit this task again (charged again)"
                                  onClick={() => Promise.resolve(repairAiTask(t.id)).catch((e) => addToast(e.message, 'error'))}
                                >Repair</Button> : null}
                                <Button
                                  size="sm"
                                  title="Submit a new paid generation with the same parameters"
                                  onClick={() => Promise.resolve(queueFreshAiTask(t.id)).catch((e) => addToast(e.message, 'error'))}
                                >Queue fresh</Button>
                              </>
                            ) : null}
                            {t.status === 'running' || t.status === 'queued' ? (
                              <Button size="sm" title="Stop accepting results; provider charges and earlier saves remain" onClick={() => Promise.resolve(cancelAiTask(t.id)).catch((e) => addToast(e.message, 'error'))}>Cancel</Button>
                            ) : null}
                            <Button variant="danger" size="sm" title="Remove from the queue" onClick={() => Promise.resolve(removeAiTask(t.id)).catch((e) => addToast(e.message, 'error'))}>Remove</Button>
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                  </div>
                )}
                {tasks.length > queuePageSize ? (
                  <Pagination
                    total={tasks.length}
                    pageStart={queuePager.pageStart}
                    pageEnd={queuePager.pageEnd}
                    currentPage={queuePager.currentPage}
                    maxPage={queuePager.maxPage}
                    pageSize={queuePageSize}
                    onPageChange={setQueuePage}
                    onPageSizeChange={(n) => { setQueuePageSize(n); setQueuePage(0); }}
                  />
                ) : null}
                <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
                  Results appear in the gallery after they are saved. Repair and Queue fresh submit a new paid generation; Cancel stops accepting further results without reversing prior provider charges.
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Confirmation dialog */}
      <ConfirmDialog
        open={confirmOpen}
        model={selectedModel}
        product={sourceProduct}
        sourceImg={sourceImg}
        prompt={filledPrompt}
        options={aiOptions}
        cost={costEstimate}
        onConfirm={handleQueue}
        onCancel={() => setConfirmOpen(false)}
        bulkCount={mode === 'bulk' ? bulkFiles.length : null}
      />

      {/* Prompt template editor */}
      <PromptTemplateModal
        open={promptModalOpen}
        template={editingPrompt}
        onClose={() => setPromptModalOpen(false)}
        onSave={handleSavePrompt}
      />

      {/* Preset & Prompt library manager */}
      <PromptLibraryModal
        open={promptLibraryOpen}
        companyId={activeCompanyId}
        customPrompts={prompts}
        presetPrefs={presetPrefs}
        onPresetPrefsChange={setPresetPrefs}
        onClose={() => setPromptLibraryOpen(false)}
        onUse={(body) => setAiPrompt(body)}
        onSaved={() => refreshAiPrompts()}
      />

      {/* Interactive Before -> After Visual Compare Modal */}
      {previewItem ? (
        <GalleryCompareModal
          open={true}
          entry={previewItem.entry}
          initialMode={previewItem.initialMode}
          sourceImages={sourceImages}
          customPrompts={prompts}
          productCtx={productCtx}
          models={models}
          onReuse={(entry) => {
            if (entry.prompt) setAiPrompt(entry.prompt);
            if (entry.sourceImagePath) setAiSourceImage(entry.sourceImagePath);
            addToast('Loaded prompt & reference photo into Composer', 'info');
            setPreviewItem(null);
          }}
          onPromote={(id, opts) => {
            handlePromoteGallery(id, opts);
            setPreviewItem(null);
          }}
          onClose={() => setPreviewItem(null)}
        />
      ) : null}

      {/* Raw image preview (reference photo zoom) */}
      {previewingPath ? (
        <Modal
          open={true}
          onClose={() => setPreviewingPath(null)}
          title="Reference Photo"
          size="xl"
        >
          <div className="ai-preview">
            <img
              src={appImageSrc(previewingPath, sourceImages.find((i) => i.filepath === previewingPath)?.contentHash)}
              alt=""
            />
          </div>
        </Modal>
      ) : null}
    </div>
      </>
    )
  );
}

function ConfirmDialog({ open, model, product, sourceImg, prompt, options, cost, onConfirm, onCancel, bulkCount }) {
  if (!open) return null;
  const perTaskCount = options?.numImages ?? options?.nVariants ?? 1;
  const isBulk = typeof bulkCount === 'number' && bulkCount > 0;
  // In bulk mode the user is queueing N tasks, each producing perTaskCount
  // generations. Total = bulkCount × perTaskCount.
  const totalGenerations = isBulk ? bulkCount * perTaskCount : perTaskCount;
  // `cost` is the detailed estimate for ONE task (input tokens once + output
  // tokens × perTaskCount), so bulk multiplies it by the number of tasks.
  const perTaskUsd = cost?.usd ?? null;
  const totalCost = perTaskUsd != null ? (isBulk ? perTaskUsd * bulkCount : perTaskUsd) : null;
  const tokens = cost?.tokens;
  const srcUrl = sourceImg ? appImageSrc(sourceImg.filepath, sourceImg.contentHash) : null;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={isBulk ? 'Confirm bulk queue' : 'Confirm generation'}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm}>
            {isBulk
              ? `Queue ${bulkCount} task${bulkCount === 1 ? '' : 's'} (${totalGenerations} image${totalGenerations === 1 ? '' : 's'})`
              : `Queue ${totalGenerations} generation${totalGenerations === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="ai-confirm">
        {isBulk ? (
          <div className="ai-confirm__source ai-confirm__source--empty">{bulkCount} source image{bulkCount === 1 ? '' : 's'}</div>
        ) : srcUrl ? (
          <img src={srcUrl} alt="source" className="ai-confirm__source" />
        ) : (
          <div className="ai-confirm__source ai-confirm__source--empty">No source (text-to-image)</div>
        )}
        <div className="ai-confirm__body">
          <div className="detail-card">
            <div className="detail-card__label">{isBulk ? 'Mode' : 'Product'}</div>
            <div className="detail-card__value">{isBulk ? 'Bulk (no product)' : (product?.sku ?? '—')}</div>
          </div>
          <div className="detail-card">
            <div className="detail-card__label">Provider</div>
            <div className="detail-card__value" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {model?.provider ? <AiProviderIcon provider={model.provider} size={14} /> : null}
              <span>{model?.providerLabel || model?.provider || '—'}</span>
            </div>
          </div>
          <div className="detail-card">
            <div className="detail-card__label">Model</div>
            <div className="detail-card__value">{model?.displayName ?? '—'}</div>
          </div>
          <div className="detail-card">
            <div className="detail-card__label">Count</div>
            <div className="detail-card__value">
              {isBulk
                ? `${bulkCount} × ${perTaskCount} = ${totalGenerations}`
                : totalGenerations}
            </div>
          </div>
          {options.size ? (
            <div className="detail-card">
              <div className="detail-card__label">Size</div>
              <div className="detail-card__value">{options.size}</div>
            </div>
          ) : null}
          {totalCost != null ? (
            <div className="detail-card">
              <div className="detail-card__label">Est. cost</div>
              <div className="detail-card__value">
                {cost?.billingMode === 'approx' ? '~' : ''}${totalCost.toFixed(4)}
                {cost?.billingMode === 'approx' ? ' (approx)' : ''}
              </div>
            </div>
          ) : null}
          {tokens ? (
            <div className="detail-card detail-card--wide">
              <div className="detail-card__label">Tokens (per task)</div>
              <div className="detail-card__value">
                {tokens.textIn} text in · {tokens.imageIn} image in · {tokens.output} × {tokens.count} image out
              </div>
            </div>
          ) : null}
          <div className="detail-card detail-card--wide">
            <div className="detail-card__label">Prompt</div>
            <div className="detail-card__value">{prompt}</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function GalleryCompareModal({
  open,
  entry,
  initialMode = 'slider',
  sourceImages,
  customPrompts,
  productCtx,
  models,
  onReuse,
  onPromote,
  onClose,
}) {
  const [viewMode, setViewMode] = useState(initialMode);
  const [splitPct, setSplitPct] = useState(50);

  useEffect(() => {
    setViewMode(entry?.sourceImagePath ? initialMode : 'result');
    setSplitPct(50);
  }, [entry?.id, entry?.sourceImagePath, initialMode]);

  if (!open || !entry) return null;

  const hasBefore = Boolean(entry.sourceImagePath);
  const srcImgObj = hasBefore ? sourceImages.find((i) => i.filepath === entry.sourceImagePath) : null;
  const beforeUrl = hasBefore ? appImageSrc(entry.sourceImagePath, srcImgObj?.contentHash) : null;
  const afterUrl = appImageSrc(entry.filepath, entry.id);
  const matchedPreset = matchPresetForPrompt(entry.prompt, customPrompts, productCtx);
  const modelEntry = models.find((m) => m.key === `${entry.provider}:${entry.model}` || m.modelId === entry.model);
  const modelName = modelEntry?.displayName || entry.model;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={hasBefore ? 'Before → After Visual Compare' : 'AI Result Preview'}
      size="xl"
      footer={
        <>
          <Button onClick={() => onReuse(entry)}>↺ Reuse prompt{hasBefore ? ' & photo' : ''}</Button>
          <div style={{ flex: 1 }} />
          {!entry.promotedToProduct ? (
            <Button onClick={() => onPromote(entry.id, {})}>Add to product</Button>
          ) : null}
          <Button variant="primary" onClick={() => onPromote(entry.id, { asMain: true })}>Set as main</Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="ai-compare">
        {hasBefore ? (
          <div className="ai-compare__toolbar">
            <div className="segments" role="tablist" aria-label="Comparison view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'slider'}
                className={`segment${viewMode === 'slider' ? ' is-active' : ''}`}
                onClick={() => setViewMode('slider')}
              >Slider</button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'sideBySide'}
                className={`segment${viewMode === 'sideBySide' ? ' is-active' : ''}`}
                onClick={() => setViewMode('sideBySide')}
              >Side by Side</button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'result'}
                className={`segment${viewMode === 'result' ? ' is-active' : ''}`}
                onClick={() => setViewMode('result')}
              >Result Only</button>
            </div>
            {viewMode === 'slider' ? (
              <label className="ai-compare__scrubber">
                <span className="muted">Original</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                  aria-label="Before and after split position"
                />
                <span className="muted">AI Fix</span>
              </label>
            ) : null}
          </div>
        ) : null}

        {viewMode === 'slider' && hasBefore ? (
          <div className="ai-compare__slider-stage">
            <img src={afterUrl} alt="AI result" className="ai-compare__img" />
            <div className="ai-compare__before-clip" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
              <img src={beforeUrl} alt="Original source" className="ai-compare__img" />
            </div>
            <div className="ai-compare__divider" style={{ left: `${splitPct}%` }} aria-hidden="true">
              <div className="ai-compare__handle">↔</div>
            </div>
            <span className="ai-compare__tag ai-compare__tag--left">Before (Original)</span>
            <span className="ai-compare__tag ai-compare__tag--right">After (AI Fix)</span>
          </div>
        ) : viewMode === 'sideBySide' && hasBefore ? (
          <div className="ai-compare__pair">
            <div className="ai-compare__pane">
              <div className="ai-compare__pane-label">Before · Original</div>
              <div className="ai-preview">
                <img src={beforeUrl} alt="Original source" />
              </div>
            </div>
            <div className="ai-compare__pane">
              <div className="ai-compare__pane-label">After · AI Fix</div>
              <div className="ai-preview">
                <img src={afterUrl} alt="AI result" />
              </div>
            </div>
          </div>
        ) : (
          <div className="ai-preview">
            <img src={afterUrl} alt="AI result" />
          </div>
        )}

        <div className="ai-compare__details">
          <div className="ai-compare__badges">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 500 }}>
              <AiProviderIcon provider={entry.provider} size={14} />
              <span>{modelName}</span>
            </span>
            {matchedPreset ? (
              <Badge tone={matchedPreset.source === 'custom' ? 'blue' : 'slate'}>
                Preset: {matchedPreset.name}
              </Badge>
            ) : (
              <Badge tone="slate">Custom prompt</Badge>
            )}
            {matchedPreset?.effect ? (
              <span className="promptlib__effect">{matchedPreset.effect}</span>
            ) : null}
          </div>
          <div className="ai-compare__prompt">{entry.prompt || '(no prompt recorded)'}</div>
        </div>
      </div>
    </Modal>
  );
}

function PromptTemplateModal({ open, template, onClose, onSave }) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  useEffect(() => {
    if (!open) return;
    setName(template?.name ?? '');
    setBody(template?.body ?? '');
  }, [open, template]);
  const isEdit = !!template?.id;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit "${template.name}"` : 'New prompt template'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim() || !body.trim()} onClick={() => onSave({ name: name.trim(), body: body.trim() })}>
            {isEdit ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <Field label="Name" required>
        {({ id }) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Studio shot" autoFocus />}
      </Field>
      <Field label="Body" hint="Use placeholders: {sku}, {name}, {color}, {brand}, {category}, {description}." span="full">
        {({ id }) => <Textarea id={id} rows={5} value={body} onChange={(e) => setBody(e.target.value)} />}
      </Field>
    </Modal>
  );
}
