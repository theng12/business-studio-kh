/**
 * Browser-side barcode preview using bwip-js. Renders to inline SVG so we
 * can drop it straight into the editor canvas via dangerouslySetInnerHTML.
 *
 * Supports all 13 retail, logistics, and 2D barcode formats plus visual styling
 * (Classic Retail with authentic guard bars + OCR-B text, Clean Modern with
 * customizable typography, or Bars only; custom bar/text colors, quiet zone,
 * transparent plate, and QR error-correction level).
 */
import bwipjs from 'bwip-js';

const cache = new Map();
const MAX_CACHE = 200;

export const BCID_MAP = {
  ean13:      'ean13',
  ean8:       'ean8',
  upca:       'upca',
  upce:       'upce',
  code128:    'code128',
  'gs1-128':  'gs1-128',
  itf14:      'itf14',
  code39:     'code39',
  code93:     'code93',
  codabar:    'rationalizedCodabar',
  qrcode:     'qrcode',
  datamatrix: 'datamatrix',
  pdf417:     'pdf417',
};

const RETAIL_GUARD_FORMATS = new Set(['ean13', 'ean8', 'upca', 'upce']);
const TWO_D_FORMATS = new Set(['qrcode', 'datamatrix', 'pdf417']);

function stripHashHex(color, fallback = '000000') {
  const s = String(color ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  if (/^[0-9a-f]{3}$/i.test(s)) return `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toUpperCase();
  return fallback;
}

function cacheKey(content, format, opts) {
  return JSON.stringify([
    format,
    content,
    opts.style || 'modern',
    opts.barColor || '#000000',
    opts.textColor || '',
    opts.transparentPlate ? 1 : 0,
    opts.quietZone ?? 0,
    opts.guardWhitespace !== false ? 1 : 0,
    opts.classicTextSize ?? 10,
    opts.ecLevel || 'M',
    opts.boxAspect || null,
  ]);
}

const PX_PER_MM_AT_SCALE_2 = 2.834645669 * 2;

function computeClassicBarHeightMm(probeOpts, boxAspect) {
  if (!(boxAspect > 0)) return undefined;
  try {
    const probeSvg = bwipjs.toSVG({ ...probeOpts, scale: 2, height: 20 });
    const match = probeSvg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    if (!match) return undefined;
    const vw = Number(match[1]);
    const vh = Number(match[2]);
    if (!(vw > 0) || !(vh > 0)) return undefined;
    const extraPx = vh - 20 * PX_PER_MM_AT_SCALE_2;
    const desiredVh = vw / boxAspect;
    return Math.max(4, Math.min(80, Math.round(((desiredVh - extraPx) / PX_PER_MM_AT_SCALE_2) * 10) / 10));
  } catch {
    return undefined;
  }
}

/**
 * Validate whether `content` can be encoded in `format`.
 * Returns `{ ok: boolean, reason: string | null }` with plain-English reasons.
 */
export function validateBarcodeContent(content, format = 'code128') {
  const safe = String(content ?? '').trim();
  if (!safe) {
    return { ok: false, reason: 'Empty value on this preview product' };
  }
  if (format === 'ean13' && !/^\d{12,13}$/.test(safe)) {
    return { ok: false, reason: 'EAN-13 requires 12 or 13 digits' };
  }
  if (format === 'ean8' && !/^\d{7,8}$/.test(safe)) {
    return { ok: false, reason: 'EAN-8 requires 7 or 8 digits' };
  }
  if (format === 'upca' && !/^\d{11,12}$/.test(safe)) {
    return { ok: false, reason: 'UPC-A requires 11 or 12 digits' };
  }
  if (format === 'upce' && !/^[01]\d{6,7}$/.test(safe)) {
    return { ok: false, reason: 'UPC-E requires 7 or 8 digits starting with 0 or 1' };
  }
  if (format === 'itf14' && !/^\d{13,14}$/.test(safe)) {
    return { ok: false, reason: 'ITF-14 requires 13 or 14 digits' };
  }
  if (format === 'code39' && !/^[0-9A-Z \-.$/+%]+$/.test(safe)) {
    return { ok: false, reason: 'Code 39 only allows A–Z, 0–9, and - . $ / + % space' };
  }
  if (format === 'codabar' && !/^[A-D][0-9\-$:/.+]+[A-D]$/i.test(safe) && !/^[0-9\-$:/.+]+$/.test(safe)) {
    return { ok: false, reason: 'Codabar allows digits and - $ : / . + (with optional A–D guards)' };
  }
  return { ok: true, reason: null };
}

/**
 * Render a barcode and return `{ ok, svg, error }`.
 */
export function renderBarcodeResult(content, format = 'code128', opts = {}) {
  const raw = String(content ?? '').trim();
  if (!raw) {
    return { ok: false, svg: null, error: 'Empty value on this preview product' };
  }
  const style = opts.style || (opts.showText === false ? 'minimal' : (RETAIL_GUARD_FORMATS.has(format) ? 'classic' : 'modern'));
  const normalizedOpts = {
    style,
    barColor: stripHashHex(opts.barColor, '000000'),
    textColor: stripHashHex(opts.textColor || opts.barColor, '000000'),
    transparentPlate: Boolean(opts.transparentPlate),
    quietZone: Math.max(0, Math.min(24, Number(opts.quietZone ?? (style === 'classic' ? 4 : 0)) || 0)),
    guardWhitespace: opts.guardWhitespace !== false,
    classicTextSize: Math.max(6, Math.min(18, Number(opts.classicTextSize ?? 10) || 10)),
    ecLevel: ['L', 'M', 'Q', 'H'].includes(opts.ecLevel) ? opts.ecLevel : 'M',
    boxAspect: Number(opts.boxAspect) > 0 ? Math.round(Number(opts.boxAspect) * 100) / 100 : null,
  };

  const key = cacheKey(raw, format, normalizedOpts);
  if (cache.has(key)) return cache.get(key);

  const check = validateBarcodeContent(raw, format);
  let result;
  if (!check.ok) {
    result = { ok: false, svg: null, error: check.reason };
  } else {
    try {
      const bcid = BCID_MAP[format] || 'code128';
      const is2D = TWO_D_FORMATS.has(format);
      const isClassic = !is2D && style === 'classic';
      const padX = normalizedOpts.quietZone;
      const padY = Math.round(padX * 0.4);
      const encodeText = format === 'codabar' && /^[0-9\-$:/.+]+$/.test(raw) ? `A${raw}A` : raw;

      const isRetail = RETAIL_GUARD_FORMATS.has(format);
      const classicBaseOpts = {
        bcid,
        text: encodeText,
        scale: 2,
        includetext: isClassic,
        barcolor: normalizedOpts.barColor,
        paddingwidth: padX,
        paddingheight: padY,
        ...(normalizedOpts.transparentPlate ? {} : { backgroundcolor: 'FFFFFF' }),
        ...(isClassic ? {
          textcolor: normalizedOpts.textColor,
          textsize: normalizedOpts.classicTextSize,
          ...(isRetail ? {} : { textxalign: 'center', textyoffset: 2 }),
          ...(isRetail && normalizedOpts.guardWhitespace ? { guardwhitespace: true } : {}),
        } : {}),
        ...(format === 'qrcode' ? { eclevel: normalizedOpts.ecLevel } : {}),
      };
      const classicHeightMm = isClassic ? computeClassicBarHeightMm(classicBaseOpts, normalizedOpts.boxAspect) : undefined;
      const bwipOpts = classicHeightMm != null ? { ...classicBaseOpts, height: classicHeightMm } : classicBaseOpts;

      let svg = bwipjs.toSVG(bwipOpts);
      // 2D codes and Classic Retail barcodes (with guard bars + integrated digits)
      // preserve natural proportions via `xMidYMid meet` so digits & guard bars stay crisp.
      // Bars-only / Modern 1D strips fill horizontally (`none`) to match the selected box.
      const aspect = (is2D || isClassic) ? 'xMidYMid meet' : 'none';
      svg = svg.replace(/<svg /, `<svg preserveAspectRatio="${aspect}" `);
      result = { ok: true, svg, error: null };
    } catch {
      result = { ok: false, svg: null, error: 'Invalid check digit or unsupported characters' };
    }
  }

  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}

/**
 * Render a barcode as an inline SVG string. Returns a placeholder SVG if
 * encoding fails (invalid content for the format, etc.) so the editor
 * never shows a broken-image icon.
 */
export function renderBarcodeSVG(content, format = 'code128', opts = {}) {
  const safe = (content ?? '').trim() || 'preview';
  const res = renderBarcodeResult(safe, format, opts);
  return res.ok ? res.svg : placeholderSvg(format, res.error || 'Cannot encode barcode');
}

/**
 * Format the human-readable text the way each barcode standard expects.
 */
export function formatBarcodeText(content, format) {
  const s = String(content ?? '').trim();
  if (!s) return '';
  if (format === 'ean13' && /^\d{13}$/.test(s)) {
    return `${s[0]} ${s.slice(1, 7)} ${s.slice(7)}`;
  }
  if (format === 'upca' && /^\d{12}$/.test(s)) {
    return `${s[0]} ${s.slice(1, 6)} ${s.slice(6, 11)} ${s[11]}`;
  }
  if (format === 'ean8' && /^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)} ${s.slice(4)}`;
  }
  return s;
}

function placeholderSvg(format, message) {
  const safeMessage = String(message ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
    <rect x="0" y="0" width="200" height="80" fill="#fff8e1" stroke="#d97706" stroke-width="1" />
    <text x="100" y="32" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" fill="#92400e">Bad ${format}</text>
    <text x="100" y="52" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8" fill="#92400e">${safeMessage.slice(0, 50)}</text>
  </svg>`;
}
