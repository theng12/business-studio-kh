import { formatAmount } from '../../lib/currencies.js';
import { priceEntry } from '../../lib/prices.js';
/**
 * The label designer's "Product field" list.
 *
 * Split out of LabelTemplates.jsx (v0.1.79) so the rule is testable without a
 * DOM — and because it was wrong for two releases: the server renderer has
 * always resolved a `price.<group>` field, so a company's own price group
 * could be printed on a label from the API and could not be chosen in the UI.
 * The overlay had the same gap with its tokens.
 */

/** Fields every product has. Order is the order the dropdown shows. */
export const BASE_FIELDS = [
  ['name', 'Product name'], ['sku', 'SKU'], ['barcode', 'Barcode'], ['secondaryCode', 'Secondary code'],
  ['description', 'Description'], ['colorFinish', 'Color / Finish'], ['variant', 'Variant'],
  ['unit', 'Unit'], ['priceRetail', 'Retail price'], ['priceWholesale', 'Wholesale price'],
  ['expiryDate', 'Expiry date'], ['countryOfOrigin', 'Country of origin'],
  ['brand.name', 'Brand name'], ['brand.tagline', 'Brand tagline'], ['brand.website', 'Brand website'],
  ['brand.distributor', 'Brand distributor / header'], ['brand.address', 'Brand address'],
  ['brand.email', 'Brand email'], ['brand.phone', 'Brand phone'],
  ['brand.footerNote', 'Brand footer note'], ['brand.contactLine', 'Brand website & email'],
];

/** Read a brand.* field from a brand object + its labelMeta packaging profile. */
export function brandFieldValue(brand, field) {
  if (!brand || typeof brand !== 'object') return '';
  if (field === 'brand.name') return String(brand.name ?? '');
  const meta = brand.labelMeta && typeof brand.labelMeta === 'object' ? brand.labelMeta : {};
  if (field === 'brand.contactLine') {
    const joined = [meta.website, meta.email, meta.phone].filter((x) => typeof x === 'string' && x.trim()).join('   ');
    return joined || String(meta.footerNote ?? '');
  }
  if (typeof field === 'string' && field.startsWith('brand.')) {
    const key = field.slice(6);
    return String(meta[key] ?? '');
  }
  return '';
}

/** Resolve dynamic brand accent strip visibility and color. */
export function resolveBrandAccent(el, brand) {
  if (!el?.brandAccent) return { visible: true, color: null };
  const meta = brand?.labelMeta && typeof brand.labelMeta === 'object' ? brand.labelMeta : {};
  const pos = meta.accentPosition || 'none';
  if (pos === 'none') return { visible: false, color: null };
  const targetPos = el.brandAccentPosition || 'any';
  if ((targetPos === 'top' || targetPos === 'bottom') && pos !== targetPos) {
    return { visible: false, color: null };
  }
  return { visible: true, color: brand?.color || el.fill || '#111827' };
}

/** Return templates usable for a product, ranked: pinned default -> brand override -> shared brand-aware. */
export function templatesForProduct(templates, product) {
  const list = Array.isArray(templates) ? templates : [];
  const productBrandId = product?.brandId || null;
  const defaultId = product?.defaultLabelTemplateId || null;
  const compatible = list.filter((t) => !t?.brandId || (productBrandId && t.brandId === productBrandId));
  return [...compatible].sort((a, b) => {
    const score = (t) => {
      if (defaultId && t.id === defaultId) return 3;
      if (productBrandId && t.brandId === productBrandId) return 2;
      return 1;
    };
    return score(b) - score(a);
  });
}

export function preferredTemplateForProduct(templates, product, targetDims = null) {
  const ranked = templatesForProduct(templates, product);
  if (targetDims && Number(targetDims.widthMm) > 0 && Number(targetDims.heightMm) > 0) {
    const exactSize = ranked.find((t) =>
      Math.abs(Number(t.widthMm) - Number(targetDims.widthMm)) < 0.05
      && Math.abs(Number(t.heightMm) - Number(targetDims.heightMm)) < 0.05
    );
    if (exactSize) return exactSize;
  }
  return ranked[0] || null;
}

/**
 * `[[value, label], …]` for the dropdown: the base fields, then one entry per
 * company price group as `price.<key>` — the exact key `productValue` in
 * main/studioRenderer.js resolves.
 */
export function fieldOptions(priceGroups = []) {
  const seen = new Set(BASE_FIELDS.map(([value]) => value));
  const groups = [];
  for (const group of Array.isArray(priceGroups) ? priceGroups : []) {
    const key = String(group?.key ?? '').trim();
    const label = String(group?.label ?? '').trim();
    const value = `price.${key}`;
    if (!key || !label || seen.has(value)) continue;
    seen.add(value);
    groups.push([value, `${label} price`]);
  }
  return [...BASE_FIELDS, ...groups];
}

/**
 * The price source a label field names — mirror of `priceSourceFor` in
 * main/studioRenderer.js. `priceRetail` → retail, `priceWholesale` →
 * wholesale, `price.<key>` → that group; anything else → null.
 */
export function labelPriceSource(field) {
  if (field === 'priceRetail') return 'retail';
  if (field === 'priceWholesale') return 'wholesale';
  if (typeof field === 'string' && field.startsWith('price.')) return field.slice(6);
  return null;
}

/**
 * A label price as the printer draws it: the BARE amount, two decimals,
 * en-US grouping ("1,234.50"); the currency is the element's own prefix or
 * suffix (owner's decision, 2026-10-02). Mirror of `labelPriceAmount` in
 * main/studioRenderer.js — test/labelCatalog.test.js runs both over the same
 * products. `entry` is what `priceEntry()` returns.
 */
export function labelPriceAmount(entry) {
  if (!entry || entry.amount == null) return '';
  return formatAmount(entry.amount, entry.currency);
}

/**
 * Line height for a label text box when the template does not set one.
 * Khmer stacks subscript consonants and vowel signs below the baseline (and
 * vowels above the line), so at the Latin default of 1.15 the second line of
 * a two-line Khmer name ran into the first. Text with any Khmer gets 1.45.
 * Mirrored in main/studioRenderer.js (`labelLineHeight`) so the designer and
 * the printed label agree; test/studiosAudit.test.js pins the two together.
 */
/* Element types that draw a product field (and so can be hidden when it is
 * empty or shown only on a condition). Shapes and images have no field. */
export const CONTENT_TYPES = ['text', 'sku', 'price', 'date', 'country', 'barcode', 'qr'];

/** A price element's number: explicit decimals/grouping when set, else the
 *  currency's own format (the app-wide rule). Mirrored in studioRenderer. */
export function labelPriceText(element, entry) {
  if (!entry || entry.amount == null) return '';
  const raw = element?.numberDecimals;
  const explicit = raw != null && raw !== '' && Number.isFinite(Number(raw));
  const grouping = element?.numberThousands !== false;
  if (!explicit) {
    const text = labelPriceAmount(entry);
    return grouping ? text : text.replace(/,/g, '');
  }
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: Number(raw), maximumFractionDigits: Number(raw), useGrouping: grouping,
  }).format(Number(entry.amount));
}

/** A stored date as the element asks it to read: ISO, D/M/Y or M/D/Y. */
export function formatDateValue(value, mode) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!m) return String(value ?? '');
  const [, y, mo, d] = m;
  if (mode === 'dmy') return `${d}/${mo}/${y}`;
  if (mode === 'mdy') return `${mo}/${d}/${y}`;
  return `${y}-${mo}-${d}`;
}

/** Does the product (or its brand) have a value for this field?
 *  Used by the "show only when" condition and "Hide when empty". */
export function hasFieldValue(product, field, brand = null) {
  if (!field) return false;
  if (typeof field === 'string' && field.startsWith('brand.')) {
    return brandFieldValue(brand, field).trim() !== '';
  }
  const source = labelPriceSource(field);
  if (source) { const entry = priceEntry(product, source); return !!entry && entry.amount != null; }
  const value = product?.[field];
  return value != null && String(value).trim() !== '';
}

/** The per-element show condition (empty = always shown). */
export function elementShown(element, product, brand = null) {
  if (!element?.showIfField) return true;
  const has = hasFieldValue(product, element.showIfField, brand);
  return element.showIfWhen === 'empty' ? !has : has;
}

/** Hide an element whose own value is empty, when it asks to. */
export function elementHasContent(element, product, brand = null) {
  if (!element?.hideWhenEmpty) return true;
  if (element.manualValue != null && element.manualValue !== '') return true;
  return hasFieldValue(product, element.field || 'name', brand);
}

/** The print resolution an image element actually gets, from its pixel width
 *  and the width it is printed at. Advisory only \u2014 the label still prints \u2014
 *  but a soft logo is worth saying out loud. */
export function effectiveDpi(naturalPx, mm) {
  const px = Number(naturalPx);
  const size = Number(mm);
  if (!(px > 0) || !(size > 0)) return 0;
  return px / (size / 25.4);
}

/** Below this, an image prints visibly soft. 300 is sharp for offset print. */
export const LOW_DPI_WARN = 200;

export const KHMER_RE = /[\u1780-\u17FF\u19E0-\u19FF]/;
export function labelLineHeight(element, text) {
  const explicit = Number(element?.lineHeight);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return KHMER_RE.test(String(text ?? '')) ? 1.45 : 1.15;
}

/**
 * The font-size multiplier for a text box that asks to shrink to fit.
 *
 * Pure and mirrored in main/studioRenderer.js so the canvas and the printer
 * scale by exactly the same amount. It estimates the average glyph advance at
 * 0.55 em (or the element's letter spacing); a real metric read is not
 * available in the static print document.
 *
 * shortcut: average glyph width, upgrade to measured metrics if labels need
 * exact fitting for unusual fonts.
 */
export function fittedFontScale(el, text) {
  if (!el?.shrinkToFit) return 1;
  const raw = String(text ?? '');
  if (!raw) return 1;
  const fontSize = Math.max(1, Number(el.fontSize) || 10);
  const widthPt = (Math.max(0, Number(el.width) || 0) / 25.4) * 72;
  const heightPt = (Math.max(0, Number(el.height) || 0) / 25.4) * 72;
  if (!(widthPt > 0) || !(heightPt > 0)) return 1;
  const spacing = Math.max(0, Number(el.letterSpacing) || 0);
  const lineHeight = labelLineHeight(el, raw);
  const lines = raw.split('\n');
  const longest = Math.max(...lines.map((line) => line.length));
  const advance = 0.55 * fontSize + spacing;
  const charsPerLine = Math.max(1, Math.floor(widthPt / Math.max(advance, 0.1)));
  const estimatedLines = Math.max(lines.length, Math.ceil(longest / charsPerLine));
  const heightNeeded = estimatedLines * fontSize * lineHeight;
  return Math.max(0.3, Math.min(1, heightPt / heightNeeded));
}
