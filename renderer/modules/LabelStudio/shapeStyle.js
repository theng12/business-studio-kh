/**
 * The one shape model, shared by the designer canvas and mirrored in
 * main/studioRenderer.js (which prints). A shape's look is read from a couple
 * of legacy prop names and reported in one canonical shape, so a rectangle, a
 * colour bar, an ellipse, a line and a divider all mean the same thing to the
 * inspector and to the printer.
 *
 * Pure (no DOM, no React) so it is unit-testable and can be compared directly
 * against the main-process copy (test/labelShapes.test.js).
 */

/** Element types drawn by the shape renderer. */
export const SHAPE_TYPES = ['rect', 'colorbar', 'ellipse', 'line', 'divider'];

export function isShapeType(type) {
  return SHAPE_TYPES.includes(type);
}

/** A line-like shape (a divider or a line): stroke only, no fill. */
export function isLineType(type) {
  return type === 'line' || type === 'divider';
}

/**
 * Canonical shape properties, reading the prop names old templates carry:
 *   fill            background colour ('' = none)
 *   fillOpacity     0–1, multiplied into the fill
 *   strokeWidth     border width; old names borderWidth / thickness
 *   strokeColor     border colour; old names borderColor / color
 *   radius          corner radius in px (rect only; 0 = sharp)
 */
export function shapeProps(el) {
  const type = el?.type;
  const fill = el?.fill != null && el.fill !== ''
    ? el.fill
    : type === 'colorbar' ? '#4f46e5' : type === 'ellipse' ? '#eef2ff' : '';
  const rawOpacity = el?.fillOpacity;
  const fillOpacity = rawOpacity != null && Number.isFinite(Number(rawOpacity))
    ? Math.max(0, Math.min(1, Number(rawOpacity)))
    : 1;
  const strokeWidth = Math.max(0, Number(el?.strokeWidth ?? el?.borderWidth ?? el?.thickness) || 0);
  const strokeColor = el?.strokeColor || el?.borderColor || el?.color || '#111827';
  const radius = Math.max(0, Number(el?.radius) || 0);
  return { fill, fillOpacity, strokeWidth, strokeColor, radius };
}

/**
 * `#rrggbb` / `#rgb` plus an alpha → `rgba(...)`; anything else is returned
 * unchanged (a named colour or an rgba it cannot parse is already valid CSS).
 */
export function withOpacity(color, opacity) {
  const alpha = Math.max(0, Math.min(1, Number(opacity)));
  const text = String(color || '').trim();
  if (!text || alpha >= 1) return text;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (!hex) return text;
  const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
