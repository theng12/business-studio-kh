/**
 * Generate & Print helpers that are plain data, so `npm test` can pin them.
 */

/**
 * The product picker's filter. Every search word must appear somewhere in the
 * SKU, name or barcode (so "bf 1611" finds "BF-M1611-CH"); `brandId` /
 * `categoryId` narrow it further ('' = any, '__none' = not set).
 */
export function filterLabelProducts(products, { search = '', brandId = '', categoryId = '' } = {}) {
  const terms = String(search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = Array.isArray(products) ? products : [];
  return list.filter((p) => {
    if (brandId === '__none' ? p.brandId : brandId && p.brandId !== brandId) return false;
    if (categoryId === '__none' ? p.categoryId : categoryId && p.categoryId !== categoryId) return false;
    if (!terms.length) return true;
    const hay = `${p.sku ?? ''} ${p.name ?? ''} ${p.barcode ?? ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/* Per company, on this Mac: the output folder and the layout last used, so a
 * daily label run does not start from A4 / 8 mm / "no folder" every time.
 * Storage can be missing or locked, so every access is wrapped. */
const KEYS = ['outputFolder', 'format', 'mode', 'pageSize', 'orientation', 'marginMm', 'gapMm', 'columns', 'rows', 'printer'];
const FORMATS = new Set(['pdf', 'png', 'jpeg']);
const MODES = new Set(['sheet', 'single']);
const PAPERS = new Set(['A4', 'Letter']);
const ORIENTATIONS = new Set(['portrait', 'landscape']);
/* Page sizes in millimetres (portrait). */
const PAPER_MM = { A4: [210, 297], Letter: [215.9, 279.4] };

/**
 * How the labels pack onto one sheet: how many fit at all, and the grid the
 * run actually uses. `columns`/`rows` of null, 0 or garbage mean "as many as
 * fit"; anything larger than a page allows is clamped to what fits, so the
 * printed sheet never asks for a label that would hang off the paper.
 *
 * `prints` is whether a single label fits the page at all — the Generate screen
 * says so instead of packing nothing.
 */
export function sheetPacking({
  widthMm, heightMm, pageSize = 'A4', orientation = 'portrait', marginMm = 8, gapMm = 2, columns = null, rows = null,
}) {
  const w = Number(widthMm);
  const h = Number(heightMm);
  if (!(w > 0) || !(h > 0)) return null;
  const paper = PAPER_MM[pageSize] || PAPER_MM.A4;
  const [pw, ph] = orientation === 'landscape' ? [paper[1], paper[0]] : paper;
  const margin = Math.max(0, Number(marginMm) || 0);
  const gap = Math.max(0, Number(gapMm) || 0);
  const availW = pw - margin * 2;
  const availH = ph - margin * 2;
  const fitCols = Math.max(1, Math.floor((availW + gap) / (w + gap)));
  const fitRows = Math.max(1, Math.floor((availH + gap) / (h + gap)));
  const pick = (wanted, fit) => {
    const n = Math.floor(Number(wanted));
    return Number.isFinite(n) && n > 0 ? Math.min(n, fit) : fit;
  };
  const cols = pick(columns, fitCols);
  const rws = pick(rows, fitRows);
  return {
    cols, rows: rws, fitCols, fitRows,
    perPage: cols * rws,
    prints: availW >= w && availH >= h,
  };
}

function settingsKey(companyId) { return `LabelGenerate.settings.${companyId || 'none'}`; }

/** Only known, well-formed values survive; anything else is left out. */
export function cleanGenerateSettings(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.outputFolder === 'string' && raw.outputFolder) out.outputFolder = raw.outputFolder;
  if (typeof raw.printer === 'string') out.printer = raw.printer;
  if (FORMATS.has(raw.format)) out.format = raw.format;
  if (MODES.has(raw.mode)) out.mode = raw.mode;
  if (PAPERS.has(raw.pageSize)) out.pageSize = raw.pageSize;
  if (ORIENTATIONS.has(raw.orientation)) out.orientation = raw.orientation;
  for (const k of ['marginMm', 'gapMm']) {
    const n = Number(raw[k]);
    if (raw[k] != null && raw[k] !== '' && Number.isFinite(n) && n >= 0 && n <= 50) out[k] = n;
  }
  for (const k of ['columns', 'rows']) {
    const n = Math.floor(Number(raw[k]));
    if (raw[k] != null && raw[k] !== '' && Number.isFinite(n) && n >= 1 && n <= 100) out[k] = n;
  }
  return out;
}

/* What a company with no saved settings starts from. Used on every company
 * switch, so a company never inherits the previous company's format, paper
 * or margins just because it has nothing saved of its own (audit 2026-10). */
export const GENERATE_DEFAULTS = Object.freeze({
  outputFolder: '', format: 'pdf', mode: 'sheet', pageSize: 'A4', orientation: 'portrait', marginMm: 8, gapMm: 2, printer: '',
});

/** Saved settings over the defaults: every key always has a value. */
export function generateSettingsFor(saved) {
  return { ...GENERATE_DEFAULTS, ...cleanGenerateSettings(saved) };
}

/**
 * The remembered printer, or '' when this Mac no longer has it (renamed,
 * removed, or the settings came from a Mac with other printers). A silent
 * print to a missing device fails; '' means "show the printer dialog".
 */
export function availablePrinter(current, printers) {
  if (!current) return '';
  const rows = Array.isArray(printers) ? printers : [];
  return rows.some((p) => p?.name === current) ? current : '';
}

export function loadGenerateSettings(companyId) {
  if (!companyId) return {};
  try {
    const raw = globalThis.localStorage?.getItem(settingsKey(companyId));
    return raw ? cleanGenerateSettings(JSON.parse(raw)) : {};
  } catch { return {}; }
}

export function saveGenerateSettings(companyId, settings) {
  if (!companyId) return;
  const picked = {};
  for (const k of KEYS) if (settings?.[k] !== undefined) picked[k] = settings[k];
  try { globalThis.localStorage?.setItem(settingsKey(companyId), JSON.stringify(cleanGenerateSettings(picked))); } catch { /* storage unavailable */ }
}

/**
 * The live preview's document, with the label centred in the frame. The
 * document is the print document (one label at its real size, pinned to the
 * top-left corner, as a printer wants it); on screen that left a label in the
 * top-left of a big empty box. Only the on-screen copy is changed — print and
 * export never pass through here.
 */
export function centerPreviewHtml(html) {
  if (!html || typeof html !== 'string') return html;
  const css = '<style>html,body{min-height:100%;height:100%}body{display:flex!important;align-items:center;justify-content:center;padding:12px!important;background:#eef1f6}.label{flex:none;box-shadow:0 1px 3px rgba(15,23,42,.18)}</style>';
  return html.includes('</head>') ? html.replace('</head>', `${css}</head>`) : `${css}${html}`;
}
