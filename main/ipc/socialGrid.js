/**
 * v0.1.25 — Social Grid.
 *
 * Turns a saved recipe ("this brand / category, sorted this way, square, with
 * prices") into one or more square images sized for a Facebook or Instagram
 * post.
 *
 * Three things worth knowing about how this is wired:
 *
 * 1. **The images are rendered HERE, where the data is.** A product photo
 *    lives on the Mac that owns the database, so a client Mac cannot build a
 *    grid — it has no images to inline. This is the same handover the catalog
 *    PDFs use (`catalogStudio:exportBytes`): the server renders, the client
 *    only writes the finished bytes to its own disk.
 *
 * 2. **The bytes travel, not the HTML.** A 3x3 grid inlines nine base64
 *    photos into the document — megabytes of text. The finished PNG is
 *    compressed and usually smaller than the markup that produced it, so
 *    `exportBytes` returns finished images.
 *
 * 3. **A preview is a scaled-down render, not a separate implementation.**
 *    The React side does not re-draw the grid in CSS; it asks for a small
 *    real render. Two layout implementations would drift, and the user would
 *    see a preview that does not match the file.
 */

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
require('../util/sharpLimits');   // process-wide libvips cache cap (perf audit 2026-10)
const presets = require('../db/socialGridPresets');
const templates = require('../db/socialGridTemplates');
const productsDb = require('../db/products');
const brandsDb = require('../db/brands');
const companies = require('../db/companies');
const { buildPageHtml, seriesSlug, freeSeriesSlug, fileNameFor } = require('../socialGridRenderer');
const { assetDataUri } = require('../studioRenderer');
const { withWindow } = require('../renderWindow');
const events = require('../events');
const ecom = require('../db/ecommerce');
const {
  normalizeConfig, selectProducts, paginate, summarize,
} = require('../util/socialGridModel');

/** Longest side of a preview render. Small enough to feel instant and to keep
 *  the base64 payload over IPC reasonable, large enough to judge the layout. */
const PREVIEW_MAX = 560;

/**
 * 0.1.95: running Social Grid exports that may be cancelled, keyed by the
 * run id the renderer chose (`social-…`). The export checks its entry between
 * images, so Cancel stops after the image in progress and keeps what was
 * already written. The same registry serves the client path: a client Mac's
 * `socialGrid:exportBytes` call registers the same id here on the server, and
 * its Cancel is proxied to `socialGrid:cancelExport` on this Mac.
 */
const SOCIAL_RUN_ID_RE = /^social-[A-Za-z0-9-]{1,64}$/;
const activeExports = new Map();
/* A Cancel can arrive before its run is registered — the renderer shows the
 * button while it is still flushing the post, and the export itself first
 * reads the products and makes the folder (on a client Mac the request is
 * also in flight). Such a cancel is remembered for a minute and the run, when
 * it starts, stops before its first image. Finished ids are remembered for the
 * same minute, so a late Cancel stays a no-op instead of arming a pre-cancel.
 * Both maps are bounded. */
const EARLY_CANCEL_TTL_MS = 60_000;
const MAX_REMEMBERED = 200;
const earlyCancels = new Map();     // runId → expiresAt
const finishedExports = new Map();  // runId → expiresAt
function isSocialRunId(runId) { return typeof runId === 'string' && SOCIAL_RUN_ID_RE.test(runId); }
function remember(map, runId, now) {
  for (const [id, expiresAt] of map) if (expiresAt <= now) map.delete(id);
  while (map.size >= MAX_REMEMBERED) map.delete(map.keys().next().value);
  map.set(runId, now + EARLY_CANCEL_TTL_MS);
}
function startExport(runId, now = Date.now()) {
  const run = { cancelled: false };
  if (!isSocialRunId(runId)) return run;
  const early = earlyCancels.get(runId);
  if (early != null) {
    earlyCancels.delete(runId);
    if (early > now) run.cancelled = true;
  }
  activeExports.set(runId, run);
  return run;
}
function endExport(runId, run, now = Date.now()) {
  if (activeExports.get(runId) === run) {
    activeExports.delete(runId);
    remember(finishedExports, runId, now);
  }
}
function cancelExport(runId, now = Date.now()) {
  if (!isSocialRunId(runId)) return { ok: false };
  const run = activeExports.get(runId);
  if (run) { run.cancelled = true; return { ok: true }; }
  const finished = finishedExports.get(runId);
  if (finished != null && finished > now) return { ok: false };
  remember(earlyCancels, runId, now);
  return { ok: true, early: true };
}

/** Everything one run needs: the company's products, its brands, and the
 *  normalized config. */
function contextFor(rawConfig) {
  const companyId = companies.getActiveId();
  const config = normalizeConfig(rawConfig);
  const products = productsDb.list(companyId);
  const brands = brandsDb.list(companyId);
  const brandNames = new Map(brands.map((b) => [b.id, b.name]));
  const selected = selectProducts(products, config, brandNames);
  return { companyId, config, products, brands, brandNames, selected };
}

/**
 * Capture one page at the configured canvas size, then return bytes at that
 * size or, when maxPx is supplied, resize them to a capped final size.
 *
 * `capturePage()` returns the window's pixels at the display's scale factor,
 * so on a Retina Mac a "1080x1080" window yields 2160x2160. That is
 * machine-dependent — the same preset would export different file sizes on
 * two Macs. Resizing to the requested dimensions with sharp makes the output
 * identical everywhere. `fit: 'fill'` cannot distort anything here because
 * the capture has the same aspect ratio as the target.
 */
async function renderPageBytes(products, brands, config, pageIndex, pageCount, format, quality, maxPx = null, resolveImage = assetDataUri) {
  const html = buildPageHtml({
    products, brands, config, pageIndex, pageCount, resolveImage,
  });
  const raw = await withWindow(html, { width: config.width, height: config.height, zoomFactor: 1 },
    (win) => win.webContents.capturePage());
  const factor = maxPx ? Math.min(1, maxPx / Math.max(config.width, config.height)) : 1;
  const width = Math.max(1, Math.round(config.width * factor));
  const height = Math.max(1, Math.round(config.height * factor));
  const base = sharp(raw.toPNG()).resize(width, height, { fit: 'fill' });
  return format === 'jpeg'
    ? base.jpeg({ quality }).toBuffer()
    : base.png({ compressionLevel: 9 }).toBuffer();
}

/**
 * Preview only: product photos come from the shared thumbnail cache (640 px
 * WebP, main/util/thumbCache.js) instead of being read and base64'd at full
 * size — a 9-tile preview used to inline nine 1200–1600 px originals into the
 * capture window on every debounced edit (perf audit 2026-10). The preview is
 * 560 px wide, so nothing visible is lost. Anything the cache cannot serve
 * falls back to the original, exactly as the export reads it.
 */
async function previewImageResolver(products) {
  const { readArtwork } = require('../util/mediaPaths');
  const { getThumbnail } = require('../util/thumbCache');
  const { getDataDir } = require('../db');
  const map = new Map();
  const rels = [...new Set((products || []).map((p) => p?.mainImagePath).filter(Boolean))];
  await Promise.all(rels.map(async (rel) => {
    try {
      const image = readArtwork(getDataDir(), rel, { headerOnly: true });
      if (!image) { map.set(rel, ''); return; }
      const thumb = await getThumbnail(image.abs, { w: 640 });
      if (thumb) map.set(rel, `data:image/webp;base64,${(await fs.promises.readFile(thumb)).toString('base64')}`);
    } catch (_) { /* fall back to the original below */ }
  }));
  return (rel) => (map.has(rel) ? map.get(rel) : assetDataUri(rel));
}

function register({ expose, exposeLocal, emitCatalogChange, assertEntityInActiveCompany }) {
  /* ── saved post presets ─────────────────────────────────────────── */

  expose('socialGrid:list', ({ companyId } = {}) => {
    const activeId = companies.getActiveId();
    if (companyId && companyId !== activeId) return [];
    return presets.list(companyId || activeId);
  });
  expose('socialGrid:get', ({ id } = {}) => assertEntityInActiveCompany(presets.get(id), 'Post preset'));
  expose('socialGrid:create', (input = {}) => {
    if (input.companyId !== companies.getActiveId()) throw new Error('Cross-company create blocked');
    const row = presets.create(input);
    emitCatalogChange('socialGrid', 'create', row.id);
    return row;
  });
  expose('socialGrid:update', ({ id, patch } = {}) => {
    assertEntityInActiveCompany(presets.get(id), 'Post preset');
    const row = presets.update(id, patch);
    emitCatalogChange('socialGrid', 'update', id);
    return row;
  });
  expose('socialGrid:delete', ({ id } = {}) => {
    assertEntityInActiveCompany(presets.get(id), 'Post preset');
    const ok = presets.remove(id);
    emitCatalogChange('socialGrid', 'delete', id);
    return ok;
  });
  expose('socialGrid:duplicate', ({ id } = {}) => {
    assertEntityInActiveCompany(presets.get(id), 'Post preset');
    const row = presets.duplicate(id);
    emitCatalogChange('socialGrid', 'create', row.id);
    return row;
  });

  /* ── reusable templates (v0.1.62) ─────────────────────────────────
   *
   * Templates are the design half of a post, with no products in them. The
   * Product Library applies one to whatever the user has selected; the editor
   * saves one so the next post can start from it. */

  expose('socialGrid:listTemplates', ({ companyId } = {}) => {
    const activeId = companies.getActiveId();
    if (companyId && companyId !== activeId) return [];
    return templates.list(companyId || activeId);
  });
  expose('socialGrid:getTemplate', ({ id } = {}) => assertEntityInActiveCompany(templates.get(id), 'Social template'));
  expose('socialGrid:saveTemplate', (input = {}) => {
    if (input.companyId !== companies.getActiveId()) throw new Error('Cross-company create blocked');
    const row = templates.create(input);
    emitCatalogChange('socialGrid', 'template:create', row.id);
    return row;
  });
  expose('socialGrid:updateTemplate', ({ id, patch } = {}) => {
    assertEntityInActiveCompany(templates.get(id), 'Social template');
    const row = templates.update(id, patch);
    emitCatalogChange('socialGrid', 'template:update', id);
    return row;
  });
  expose('socialGrid:deleteTemplate', ({ id } = {}) => {
    assertEntityInActiveCompany(templates.get(id), 'Social template');
    const ok = templates.remove(id);
    emitCatalogChange('socialGrid', 'template:delete', id);
    return ok;
  });
  expose('socialGrid:duplicateTemplate', ({ id } = {}) => {
    assertEntityInActiveCompany(templates.get(id), 'Social template');
    const row = templates.duplicate(id);
    emitCatalogChange('socialGrid', 'template:create', row.id);
    return row;
  });

  /**
   * Count what a config would produce WITHOUT rendering anything.
   *
   * The Product Library's apply modal has to say "9 products → 1 image" before
   * the user commits, and it must not pay for a real render to do it. Same
   * selection code as the export, so the number it promises is the number the
   * export delivers.
   */
  expose('socialGrid:plan', ({ config } = {}) => {
    const ctx = contextFor(config);
    const pages = paginate(ctx.selected, ctx.config);
    const summary = summarize(ctx.products, ctx.config, ctx.brandNames);
    return {
      productCount: ctx.selected.length,
      pageCount: ctx.selected.length ? pages.length : 0,
      perPage: summary.perPage,
      columns: ctx.config.columns,
      rows: ctx.config.rows,
      width: ctx.config.width,
      height: ctx.config.height,
      format: ctx.config.format,
      sample: ctx.selected.slice(0, 5).map((p) => p.name || p.sku),
    };
  });

  /** A real render of the saved design, resized only after capture for the
   *  preview pane. */
  expose('socialGrid:preview', async ({ config, pageIndex = 0 } = {}) => {
    const ctx = contextFor(config);
    const pages = paginate(ctx.selected, ctx.config);
    const pageCount = pages.length;
    const idx = Math.min(Math.max(0, Number(pageIndex) || 0), Math.max(0, pageCount - 1));
    const summary = summarize(ctx.products, ctx.config, ctx.brandNames);
    if (!ctx.selected.length) {
      return { dataUrl: null, summary, pageCount: 0, pageIndex: 0 };
    }

    const bytes = await renderPageBytes(
      pages[idx], ctx.brands, ctx.config, idx, pageCount,
      ctx.config.format === 'jpeg' ? 'jpeg' : 'png',
      Math.min(85, ctx.config.quality),
      PREVIEW_MAX,
      // Photos from the 640 px thumbnail cache, not full-size originals.
      await previewImageResolver(pages[idx]),
    );
    const mime = ctx.config.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    return { dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, summary, pageCount, pageIndex: idx };
  });

  /* ── the actual export ──────────────────────────────────────────── */

  exposeLocal('socialGrid:export', async ({ config, outputFolder, presetId, runId } = {}) => {
    if (!outputFolder) throw new Error('Pick an output folder');
    const ctx = contextFor(config);
    if (!ctx.selected.length) throw new Error('No products match these filters — nothing to export');
    await fs.promises.mkdir(outputFolder, { recursive: true });

    const pages = paginate(ctx.selected, ctx.config);
    const ext = ctx.config.format === 'jpeg' ? 'jpg' : 'png';
    // One naming implementation, shared with the renderer's own tests: a
    // title if there is one, otherwise the first product's name.
    // v0.1.89: never overwrite an earlier export — a second "Export images"
    // into the same folder used to replace the first set silently. The whole
    // series moves to `name-2-01.png …` if any of its names is taken.
    const slug = freeSeriesSlug(seriesSlug(pages[0], ctx.config), pages.length, ext,
      (name) => fs.existsSync(path.join(outputFolder, name)));
    // The renderer names its run so its progress bar listens to this export
    // only (isOwnSocialProgress); an unnamed or odd id gets a fresh one.
    const opId = typeof runId === 'string' && /^social-[A-Za-z0-9-]{1,64}$/.test(runId) ? runId : `social-${Date.now()}`;
    const made = [];
    const run = startExport(opId);
    let cancelled = false;
    events.broadcast('progress:event', { id: opId, kind: 'socialGrid', done: 0, total: pages.length, phase: 'rendering', label: slug, cancellable: true });
    try {
      for (let i = 0; i < pages.length; i += 1) {
        if (run.cancelled) { cancelled = true; break; }
        const bytes = await renderPageBytes(pages[i], ctx.brands, ctx.config, i, pages.length, ctx.config.format, ctx.config.quality);
        const target = path.join(outputFolder, fileNameFor(slug, i, pages.length, ext));
        // 'wx': refuse rather than overwrite if something appeared meanwhile.
        await fs.promises.writeFile(target, bytes, { flag: 'wx' });
        made.push(target);
        events.broadcast('progress:event', { id: opId, kind: 'socialGrid', done: i + 1, total: pages.length, phase: 'rendering', label: slug, cancellable: true });
      }
      // A cancelled run is not "exported": the preset keeps its old date.
      if (presetId && !cancelled) {
        const row = presets.get(presetId);
        if (row) {
          presets.markExported(presetId);
          // "Last exported" lives with the data, so tell the other Macs it
          // moved rather than leaving them showing the old date until they
          // navigate away and back.
          emitCatalogChange('socialGrid', 'update', presetId);
        }
      }
      return { outputPaths: made, pageCount: pages.length, productCount: ctx.selected.length, written: made.length, cancelled };
    } finally {
      endExport(opId, run);
      events.broadcast('progress:event', { id: opId, complete: true });
    }
  });

  /** 0.1.95: stop a running Social Grid export after the image in progress.
   *  Exposed (not local) because a client Mac's export renders HERE inside
   *  `socialGrid:exportBytes`; the id is the one the renderer chose. */
  expose('socialGrid:cancelExport', ({ runId } = {}) => cancelExport(runId));

  /** Same export, but the bytes come back instead of landing on this Mac's
   *  disk. A client Mac cannot render (no images, no database), but it can
   *  write a file — so the server renders and the client saves. */
  expose('socialGrid:exportBytes', async ({ config, runId } = {}) => {
    const ctx = contextFor(config);
    if (!ctx.selected.length) throw new Error('No products match these filters — nothing to export');
    const pages = paginate(ctx.selected, ctx.config);
    const ext = ctx.config.format === 'jpeg' ? 'jpg' : 'png';
    // One naming implementation, shared with the renderer's own tests: a
    // title if there is one, otherwise the first product's name.
    const slug = seriesSlug(pages[0], ctx.config);
    const files = [];
    // 0.1.95: a named run (the client's renderer chose the id) is cancellable
    // between images and reports per-image progress — the client Mac receives
    // these over the WebSocket, so its bar moves too. The images rendered
    // before a cancel come back, flagged, and the client writes those.
    const named = isSocialRunId(runId);
    const run = startExport(named ? runId : null);
    let cancelled = false;
    if (named) events.broadcast('progress:event', { id: runId, kind: 'socialGrid', done: 0, total: pages.length, phase: 'rendering', label: slug, cancellable: true });
    try {
      for (let i = 0; i < pages.length; i += 1) {
        if (run.cancelled) { cancelled = true; break; }
        const bytes = await renderPageBytes(pages[i], ctx.brands, ctx.config, i, pages.length, ctx.config.format, ctx.config.quality);
        files.push({ bytes, fileName: fileNameFor(slug, i, pages.length, ext) });
        if (named) events.broadcast('progress:event', { id: runId, kind: 'socialGrid', done: i + 1, total: pages.length, phase: 'rendering', label: slug, cancellable: true });
      }
    } finally {
      if (named) {
        endExport(runId, run);
        events.broadcast('progress:event', { id: runId, complete: true });
      }
    }
    return { files, pageCount: pages.length, productCount: ctx.selected.length, cancelled };
  });

  /** Export a single previewed page at full resolution to a chosen folder. */
  exposeLocal('socialGrid:exportPage', async ({ config, pageIndex = 0, outputFolder, presetId } = {}) => {
    if (!outputFolder) throw new Error('Pick an output folder');
    const ctx = contextFor(config);
    if (!ctx.selected.length) throw new Error('No products match these filters — nothing to export');
    await fs.promises.mkdir(outputFolder, { recursive: true });

    const pages = paginate(ctx.selected, ctx.config);
    const idx = Math.min(Math.max(0, Number(pageIndex) || 0), Math.max(0, pages.length - 1));
    const ext = ctx.config.format === 'jpeg' ? 'jpg' : 'png';
    const base = freeSeriesSlug(seriesSlug(pages[0], ctx.config), pages.length, ext,
      (name) => fs.existsSync(path.join(outputFolder, name)));
    const bytes = await renderPageBytes(pages[idx], ctx.brands, ctx.config, idx, pages.length, ctx.config.format, ctx.config.quality);
    const fileName = fileNameFor(base, idx, pages.length, ext);
    const target = path.join(outputFolder, fileName);
    await fs.promises.writeFile(target, bytes, { flag: 'wx' });
    if (presetId) {
      const row = presets.get(presetId);
      if (row) {
        presets.markExported(presetId);
        emitCatalogChange('socialGrid', 'update', presetId);
      }
    }
    return { path: target, fileName, pageIndex: idx, pageCount: pages.length };
  });

  /** Client-mode companion to socialGrid:exportPage: renders full-res bytes for one page. */
  expose('socialGrid:exportPageBytes', async ({ config, pageIndex = 0 } = {}) => {
    const ctx = contextFor(config);
    if (!ctx.selected.length) throw new Error('No products match these filters — nothing to export');
    const pages = paginate(ctx.selected, ctx.config);
    const idx = Math.min(Math.max(0, Number(pageIndex) || 0), Math.max(0, pages.length - 1));
    const ext = ctx.config.format === 'jpeg' ? 'jpg' : 'png';
    const slug = seriesSlug(pages[0], ctx.config);
    const bytes = await renderPageBytes(pages[idx], ctx.brands, ctx.config, idx, pages.length, ctx.config.format, ctx.config.quality);
    return {
      bytes,
      fileName: fileNameFor(slug, idx, pages.length, ext),
      pageIndex: idx,
      pageCount: pages.length,
    };
  });

  /** Render one Social Grid page and send it directly to the configured Telegram channel. */
  expose('socialGrid:sendToTelegram', async ({ config, pageIndex = 0, caption = '' } = {}) => {
    const ctx = contextFor(config);
    if (!ctx.selected.length) throw new Error('No products match these filters — nothing to send');
    const pages = paginate(ctx.selected, ctx.config);
    const idx = Math.min(Math.max(0, Number(pageIndex) || 0), Math.max(0, pages.length - 1));
    const format = ctx.config.format === 'jpeg' ? 'jpeg' : 'png';
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const bytes = await renderPageBytes(pages[idx], ctx.brands, ctx.config, idx, pages.length, format, ctx.config.quality);
    const slug = seriesSlug(pages[0], ctx.config);
    const fileName = fileNameFor(slug, idx, pages.length, ext);
    return ecom.sendTelegramPhoto(ctx.companyId, { buffer: bytes, fileName, mime, caption });
  });

  /** Called by a client once it has written the files, so "last exported"
   *  lives with the data (which is on the server) rather than on the Mac that
   *  happened to do the writing. */
  expose('socialGrid:markExported', ({ id } = {}) => {
    assertEntityInActiveCompany(presets.get(id), 'Post preset');
    presets.markExported(id);
    emitCatalogChange('socialGrid', 'update', id);
    return { ok: true };
  });
}

module.exports = { register, cancelExport, startExport, endExport, isSocialRunId };
