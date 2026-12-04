/**
 * Element factory + token constants. Lives in its own file so both the
 * editor and the eventual Phase 3 batch-config dialog can import from the
 * same source of truth.
 */
import { nanoidish } from './nanoidish.js';

export const TOKENS = [
  '{sku}', '{name}', '{brand}', '{barcode}', '{color}',
  '{category}', '{description}', '{price_retail}', '{price_wholesale}',
  '{date}', '{date_short}',
];

/**
 * `{price_<key>}` chips for the company's own price groups. The renderer has
 * always filled these (fillTokens in main/templateRenderer.js) but the editor
 * offered no button for them, so a VIP or riel price was only reachable by
 * typing the exact key. Built-in retail / wholesale are already in TOKENS;
 * a key the token pattern cannot match (`[a-z0-9_-]`) is left out.
 */
export function priceGroupTokens(priceGroups = []) {
  const seen = new Set(['retail', 'wholesale']);
  const out = [];
  for (const group of Array.isArray(priceGroups) ? priceGroups : []) {
    const key = String(group?.key ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_-]+$/.test(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ token: `{price_${key}}`, label: String(group?.label ?? '').trim() || key });
  }
  return out;
}

export const ANCHORS = [
  ['tl', 'Top left'],   ['tc', 'Top center'],   ['tr', 'Top right'],
  ['lc', 'Center left'],['c',  'Center'],       ['rc', 'Center right'],
  ['bl', 'Bottom left'],['bc', 'Bottom center'],['br', 'Bottom right'],
];

export const BARCODE_FORMATS = [
  // Retail 1D
  { value: 'ean13',      label: 'EAN-13 (13 digits)',          group: 'Retail 1D',          hint: '12 or 13 digits (standard retail product barcode)' },
  { value: 'ean8',       label: 'EAN-8 (8 digits)',            group: 'Retail 1D',          hint: '7 or 8 digits (compact retail packages)' },
  { value: 'upca',       label: 'UPC-A (12 digits)',           group: 'Retail 1D',          hint: '11 or 12 digits (North American retail)' },
  { value: 'upce',       label: 'UPC-E (8 digits)',            group: 'Retail 1D',          hint: '7 or 8 digits starting with 0 or 1' },
  // Logistics / SKU 1D
  { value: 'code128',    label: 'Code 128 (alphanumeric)',     group: 'Logistics / SKU 1D', hint: 'Any letters, digits, or symbols' },
  { value: 'gs1-128',    label: 'GS1-128 (logistics)',         group: 'Logistics / SKU 1D', hint: 'Application identifiers like (01)12345678901231' },
  { value: 'itf14',      label: 'ITF-14 (carton / 14 digits)', group: 'Logistics / SKU 1D', hint: '13 or 14 digits (shipping cartons & cases)' },
  { value: 'code39',     label: 'Code 39',                     group: 'Logistics / SKU 1D', hint: 'A–Z, 0–9, and - . $ / + % space' },
  { value: 'code93',     label: 'Code 93',                     group: 'Logistics / SKU 1D', hint: 'Compact ASCII alphanumeric' },
  { value: 'codabar',    label: 'Codabar',                     group: 'Logistics / SKU 1D', hint: 'Digits + - $ : / . + wrapped in A–D' },
  // 2D Codes
  { value: 'qrcode',     label: 'QR code',                     group: '2D Codes',           hint: 'URLs, text, SKUs, or any token mix' },
  { value: 'datamatrix', label: 'Data Matrix',                 group: '2D Codes',           hint: 'Compact square 2D sticker code' },
  { value: 'pdf417',     label: 'PDF417',                      group: '2D Codes',           hint: 'Stacked 2D barcode for specs & labels' },
];

export const RETAIL_GUARD_FORMATS = new Set(['ean13', 'ean8', 'upca', 'upce']);
export const TWO_D_BARCODE_FORMATS = new Set(['qrcode', 'datamatrix', 'pdf417']);

export const BARCODE_STYLES = [
  { value: 'classic', label: 'Classic Retail' },
  { value: 'modern',  label: 'Clean Modern' },
  { value: 'minimal', label: 'Bars only' },
];

export function resolveBarcodeStyle(el) {
  if (!el || TWO_D_BARCODE_FORMATS.has(el.format)) return 'minimal';
  if (el.showText === false) return 'minimal';
  if (el.barcodeStyle === 'classic' || el.barcodeStyle === 'modern' || el.barcodeStyle === 'minimal') {
    return el.barcodeStyle;
  }
  return RETAIL_GUARD_FORMATS.has(el.format) ? 'classic' : 'modern';
}

export function normalizeBarcodeHex(color, fallback = '#000000') {
  const s = String(color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  return fallback;
}

export const IMAGE_SOURCES = [
  { value: 'brand-icon',        label: "Brand icon (product's brand)" },
  { value: 'product-image:0',   label: 'Product image #1 (main)' },
  { value: 'product-image:1',   label: 'Product image #2' },
  { value: 'product-image:2',   label: 'Product image #3' },
  // 'asset:<path>' handled separately in the inspector — upload flow comes
  // in Phase 4 when we hook the existing asset import path through.
];

export const OVERLAY_ELEMENT_PRESETS = [
  { key: 'text',      label: 'Text',       type: 'text',    patch: { content: '{name}', x: 0.5, y: 0.08, anchor: 'tc' } },
  { key: 'sku',       label: 'SKU',        type: 'text',    patch: { content: '{sku}', x: 0.04, y: 0.96, anchor: 'bl', font: { size: 42, weight: 'bold', color: '#FFFFFF' }, bg: { color: '#111111', opacity: 0.92, padding: 14, radius: 8 } } },
  { key: 'price',     label: 'Price',      type: 'text',    patch: { content: '$' + '{price_retail}', x: 0.96, y: 0.96, anchor: 'br', font: { size: 52, weight: 'bold', color: '#FFFFFF' }, bg: { color: '#E11D48', opacity: 0.96, padding: 16, radius: 10 } } },
  { key: 'logo',      label: 'Brand logo', type: 'image',   patch: { source: 'brand-icon', x: 0.04, y: 0.04, anchor: 'tl', width: 0.16, height: 0.16, opacity: 1 } },
  { key: 'watermark', label: 'Watermark',  type: 'image',   patch: { source: 'brand-icon', x: 0.5, y: 0.5, anchor: 'c', width: 0.36, height: 0.36, opacity: 0.25, rotation: -20 } },
  { key: 'image',     label: 'Image',      type: 'image',   patch: { source: 'brand-icon', x: 0.96, y: 0.04, anchor: 'tr', width: 0.16, height: 0.16, opacity: 1 } },
  { key: 'barcode',   label: 'Barcode',    type: 'barcode', patch: { format: 'ean13', content: '{barcode}', barcodeStyle: 'classic', quietZone: 4, guardWhitespace: true, classicTextSize: 10, x: 0.96, y: 0.96, anchor: 'br', width: 0.28, height: 0.13 } },
  { key: 'qrcode',    label: 'QR code',    type: 'barcode', patch: { format: 'qrcode', content: '{sku}', x: 0.96, y: 0.96, anchor: 'br', width: 0.16, height: 0.16, showText: false } },
  { key: 'date',      label: 'Date',       type: 'text',    patch: { content: '{date_short}', x: 0.96, y: 0.04, anchor: 'tr', font: { size: 32, weight: 'normal', color: '#111111' }, bg: { color: '#FFFFFF', opacity: 0.85, padding: 10, radius: 6 } } },
];

export function createElementFromPreset(presetKey) {
  const preset = OVERLAY_ELEMENT_PRESETS.find((p) => p.key === presetKey);
  if (!preset) return defaultElement(presetKey);
  const base = defaultElement(preset.type);
  const patch = preset.patch || {};
  return {
    ...base,
    ...patch,
    ...(base.font || patch.font ? { font: { ...(base.font || {}), ...(patch.font || {}) } } : {}),
    ...(base.bg || patch.bg ? { bg: { ...(base.bg || {}), ...(patch.bg || {}) } } : {}),
  };
}

export function defaultElement(type) {
  const base = {
    id: `el-${nanoidish()}`,
    type,
    x: 0.5, y: 0.5, anchor: 'c',
    // v0.23.0: rotation in degrees, normalised to (-180, 180]. 0 = upright.
    // Stored on the element so it survives save/load + server-side render.
    // Rotation pivot is the element's visual center (CSS transform-origin
    // 50% 50%) — same in the editor and in the templateRenderer.
    rotation: 0,
    // v0.26.0 (Phase 4): layer flags.
    //   visible: when false, element is greyed out in the editor and
    //     skipped entirely by the server-side renderer (no composite).
    //     Useful for "temporarily hide this to see what's underneath".
    //   locked:  when true, element can't be moved/resized/rotated in
    //     the editor (the body's pointer events still fire so you can
    //     SELECT it, but drag handlers no-op). Inspector fields still
    //     work — locked is a "don't accidentally bump it" guard, not a
    //     "make this read-only" guard.
    visible: true,
    locked: false,
  };
  if (type === 'text') {
    return {
      ...base,
      content: '{sku}',
      font: { family: 'Inter, "Helvetica Neue", Arial, sans-serif', size: 48, weight: 'bold', color: '#111111' },
      align: 'left',
      bg: { color: '#FFFFFF', opacity: 0.9, padding: 12, radius: 6 },
    };
  }
  if (type === 'barcode') {
    return {
      ...base,
      x: 0.95, y: 0.95, anchor: 'br',
      width: 0.28, height: 0.13,
      content: '{barcode}',
      format: 'ean13',
      showText: true,
      barcodeStyle: 'classic',
      barColor: '#000000',
      textColor: '#000000',
      transparentPlate: false,
      quietZone: 4,
      guardWhitespace: true,
      classicTextSize: 10,
      barHeightRatio: 0.76,
      textFont: {
        family: 'Inter, "Helvetica Neue", Arial, sans-serif',
        size: null,
        weight: '600',
        letterSpacing: 1,
        gap: 4,
      },
      bg: { color: '#FFFFFF', opacity: 1, padding: 12, radius: 6 },
    };
  }
  if (type === 'image') {
    return {
      ...base,
      x: 0.05, y: 0.05, anchor: 'tl',
      width: 0.15, height: 0.15,
      source: 'brand-icon',
      opacity: 1,
    };
  }
  throw new Error(`Unknown element type: ${type}`);
}

/**
 * Compute the on-canvas pixel box for an element given the canvas size
 * in CSS pixels (NOT the design canvas — the editor scales the design
 * canvas to fit the viewport). Mirrors the main-process renderer's
 * `resolveBox` so the editor preview matches the actual render.
 *
 * `previewText` is optional and only used for text-element width
 * estimation when the element doesn't declare an explicit width. Caller
 * passes the token-filled content so the bg pill auto-sizes to fit
 * "BF-R5232-GD" instead of the un-filled "{sku}" string.
 *
 * `designW × designH` is the template's design size: font size and padding
 * are design pixels, shown on screen at `canvasW / designW` — the same factor
 * the export uses for its own output size (templateRenderer designPixelScale).
 *
 * `measureInk(text, el)` is optional: it returns the text's real inked width in
 * those same pixels (the editor measures with a canvas 2D context). The server
 * sizes a text box from the measured ink since the clipped-glyph fix, so the
 * editor's box should too; without a measurer (tests, no DOM) the old ~0.55 em
 * per character estimate is used.
 */
/** One text line's height in em — 1.45 when the text has Khmer, 1.15
 *  otherwise. Mirrors `overlayLineEm` in main/templateRenderer.js (the export
 *  grew the box for Khmer so stacked subscripts are not clipped); keep the two
 *  identical or bottom-anchored text lands in a different place. */
const KHMER_RE = /[\u1780-\u17FF\u19E0-\u19FF]/;
export function overlayLineEm(text) {
  return KHMER_RE.test(String(text ?? '')) ? 1.45 : 1.15;
}

export function elementBox(el, canvasW, canvasH, previewText = null, designW = 2000, designH = 2000, measureInk = null) {
  const explicitW = (el.width  ?? 0) * canvasW;
  const explicitH = (el.height ?? 0) * canvasH;
  // Text fallback: estimate from the actual content + font + padding so a
  // 12-char SKU doesn't get clipped at the bg pill's right edge. The
  // ~0.55em-per-char heuristic matches the main-process renderer's
  // approxTextWidth(); padding * 2 matches the SVG pill's L+R padding so
  // the editor preview = the baked output.
  //
  // v0.1.8: the design→screen scale is `canvasW / designW`, using the
  // template's ACTUAL canvas width. This used to be a hardcoded
  // `canvasW / 2000`, which silently assumed every template was 2000px
  // wide: on a 3000px template the selection outline was computed 50% too
  // large relative to the text, so clicking an element showed a box that
  // did not match what was drawn inside it.
  let fallbackW = explicitW;
  let fallbackH = explicitH;
  if (el.type === 'text') {
    // The renderer never draws below 8 px (renderTextElement).
    const fontSize = Math.max(8, Number(el.font?.size ?? 48));
    const padding = (el.bg?.padding ?? 0);
    const scaleX = designW ? canvasW / designW : 1;
    const scaleY = designH ? canvasH / designH : 1;
    const sample = previewText && previewText.length > 0 ? previewText : (el.content || '');
    // Width = text width (measured ink, else character count × 0.55em) +
    // horizontal padding × 2, in DESIGN px, then scaled to the editor's CSS
    // pixel size. Clamp to a sane
    // minimum so a brand-new empty text element is still grabbable.
    const measured = typeof measureInk === 'function' && sample ? measureInk(sample, el) : null;
    const textWpx = Number.isFinite(measured) && measured > 0 ? measured : sample.length * fontSize * 0.55;
    const designWpx = Math.max(80, textWpx + padding * 2);
    // Height = one line (1.15 em) + padding top and bottom — the renderer's
    // `lineHeight + padding * 2`. This was `max(1.15 em, 1 em + 2 × padding)`,
    // which came out shorter than the render whenever there was padding
    // (120 vs 134 px for a 96 px font with 12 px padding), so a
    // bottom-anchored text sat lower in the export than in the editor.
    const designHpx = fontSize * overlayLineEm(sample) + padding * 2;
    fallbackW = designWpx * scaleX;
    fallbackH = designHpx * scaleY;
  }
  const w = Math.max(20, explicitW || fallbackW);
  const h = Math.max(16, explicitH || fallbackH);
  const ax = (el.x ?? 0) * canvasW;
  const ay = (el.y ?? 0) * canvasH;
  let left, top;
  switch (el.anchor) {
    case 'tr': left = ax - w;     top = ay;         break;
    case 'bl': left = ax;         top = ay - h;     break;
    case 'br': left = ax - w;     top = ay - h;     break;
    case 'tc': left = ax - w / 2; top = ay;         break;
    case 'bc': left = ax - w / 2; top = ay - h;     break;
    case 'lc': left = ax;         top = ay - h / 2; break;
    case 'rc': left = ax - w;     top = ay - h / 2; break;
    case 'c':  left = ax - w / 2; top = ay - h / 2; break;
    case 'tl':
    default:   left = ax;         top = ay;         break;
  }
  // v0.1.54: clamp to the canvas on both ends, exactly like the renderer's
  // resolveBox. Without it the editor drew a corner-anchored element off the
  // left/top edge (negative left) while the exported render pinned it to 0 —
  // the preview and the file disagreed, which read as "the position is wrong".
  const maxLeft = Math.max(0, canvasW - w);
  const maxTop  = Math.max(0, canvasH - h);
  return {
    left: Math.min(Math.max(0, left), maxLeft),
    top:  Math.min(Math.max(0, top),  maxTop),
    width: w,
    height: h,
  };
}
