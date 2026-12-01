import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SaveStatus } from '../../components/SaveStatus.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { createLatestSaveQueue } from '../../lib/latestSaveQueue.js';
import { registerCompanySwitchFlusher } from '../../lib/companySwitch.js';
import { parseConflictError, resolveSaveConflict } from '../../components/ConflictModal.jsx';
import { DesignerCanvas } from './DesignerCanvas.jsx';
import { DesignerLayers } from './DesignerLayers.jsx';
import { useDesignerHistory } from './useDesignerHistory.js';
import { alignPatches, aspectLockedFor, aspectPatch, distributePatches, normalizeElements, rotateBy, rotateSelection } from './designerGeometry.js';
import { appImageSrc } from '../../lib/imageUrl.js';
import { FontFamilyPicker } from '../OverlayStudio/FontFamilyPicker.jsx';
import { isLineType, shapeProps } from './shapeStyle.js';
import { keepTypedName } from './editorRules.js';
import { NumberField } from './NumberField.jsx';
import { ProductCombobox } from '../AIStudio/ProductCombobox.jsx';

const TYPES = [
  ['text', 'Text'], ['sku', 'SKU'], ['price', 'Price'], ['barcode', 'Barcode'], ['qr', 'QR code'],
  ['productImage', 'Product image'], ['logo', 'Brand logo'], ['image', 'Image'], ['cert', 'Cert badge'],
  ['date', 'Date'], ['country', 'Country'], ['shape', 'Shapes'],
];
/* The shapes a label actually needs, in one place: the toolbar menu and the
 * element factory below both read it. Rounded rectangle is the rectangle with
 * a corner radius preset — the radius control then edits it. */
const SHAPES = [
  ['rect', 'Rectangle', {}],
  ['rect', 'Rounded rectangle', { radius: 8 }],
  ['ellipse', 'Ellipse', {}],
  ['line', 'Line', {}],
  ['divider', 'Divider', {}],
  ['colorbar', 'Color bar', {}],
];
const TYPE_LABELS = Object.fromEntries([...TYPES, ...SHAPES].filter(([t]) => t !== 'shape').map(([t, l]) => [t, l]));
/* v0.1.79: the field list now comes from labelFields.js so the company's own
 * price groups can be chosen here — the renderer resolved `price.<key>` all
 * along, so printing a VIP price was possible from the API and impossible from
 * this screen. */
import { CONTENT_TYPES, LOW_DPI_WARN, effectiveDpi, fieldOptions } from './labelFields.js';

/** True while a modal dialog is open (the shared Modal / confirm() mark
 *  themselves `role="dialog" aria-modal="true"`). Designer shortcuts stand
 *  down then, so Backspace in a confirm cannot delete what is behind it. */
function dialogOpen() {
  try { return !!globalThis.document?.querySelector?.('[role="dialog"][aria-modal="true"]'); } catch { return false; }
}

function makeElement(type, n) {
  const base = { id: `${type}-${Date.now()}-${n}`, type, x: 4, y: 4 + n * 2, width: 30, height: 8,
    field: type === 'barcode' ? 'barcode' : type === 'sku' ? 'sku' : type === 'price' ? 'priceRetail' : type === 'date' ? 'expiryDate' : type === 'country' ? 'countryOfOrigin' : 'name',
    fontSize: type === 'price' ? 20 : 11, fontWeight: type === 'price' ? 800 : 500, color: '#111827', align: 'left', visible: true };
  if (['productImage', 'logo', 'image', 'cert'].includes(type)) return { ...base, width: type === 'cert' ? 14 : 24, height: type === 'cert' ? 14 : 24, fit: 'contain' };
  if (type === 'barcode') return { ...base, width: 42, height: 14, showText: true, format: 'code128' };
  if (type === 'qr') return { ...base, field: 'sku', width: 18, height: 18, format: 'qr' };
  if (type === 'rect' || type === 'colorbar') return { ...base, width: type === 'colorbar' ? 52 : 24, height: type === 'colorbar' ? 3 : 14, fill: type === 'colorbar' ? '#4f46e5' : '#eef2ff', borderColor: '#c7d2fe', borderWidth: 1, radius: type === 'colorbar' ? 0 : 6 };
  if (type === 'ellipse') return { ...base, width: 26, height: 18, fill: '#eef2ff', strokeColor: '#c7d2fe', strokeWidth: 1, radius: 0 };
  if (type === 'line') return { ...base, width: 40, height: 4, color: '#111827', thickness: 1 };
  if (type === 'divider') return { ...base, width: 35, height: 1, color: '#111827', thickness: 1 };
  return base;
}

function editableTemplate(template, expectedUpdatedAt) {
  return {
    name: template.name,
    description: template.description,
    widthMm: template.widthMm,
    heightMm: template.heightMm,
    backgroundColor: template.backgroundColor,
    elements: template.elements,
    // Designer workspace settings — omitted when the template has none, so an
    // older one is never sent a null that would wipe it.
    ...(template.canvas && typeof template.canvas === 'object' ? { canvas: template.canvas } : {}),
    ...(expectedUpdatedAt == null ? {} : { expectedUpdatedAt }),
  };
}

/* ⌘C / ⌘V within one designer session: the copied elements, detached from the
 * template (a pasted copy is a new object with its own id, and leaves any
 * group it was in). */
let elementClipboard = [];

/* UI pass, 2026-10: the house card (docs/UI_GUIDE.md) — preview, then name +
 * size, then Open (primary) · Duplicate · Delete (danger, pushed to the end).
 * The preview sits in a fixed-height media box and the miniature scales to fit
 * it whatever the label's shape, so every card in a row is the same height. */
function TemplateCard({ item, onOpen, onDuplicate, onDelete }) {
  const count = (item.elements || []).length;
  const ratio = Number(item.widthMm) > 0 && Number(item.heightMm) > 0 ? item.widthMm / item.heightMm : 1.5;
  return (
    <article className="card label-template-card">
      <button type="button" className="card__media label-template-card__media" onClick={onOpen} aria-label={`Open ${item.name}`}>
        <span className="label-miniature" style={{ '--ratio': ratio, background: item.backgroundColor }}>
          {(item.elements || []).slice(0, 8).map((el) => <span key={el.id} style={{ left: `${el.x / item.widthMm * 100}%`, top: `${el.y / item.heightMm * 100}%`, width: `${el.width / item.widthMm * 100}%`, height: `${el.height / item.heightMm * 100}%` }} />)}
        </span>
      </button>
      <div className="card__body">
        <h3 className="card__title">{item.name}</h3>
        <p className="card__meta">{item.widthMm} × {item.heightMm} mm · {count} element{count === 1 ? '' : 's'}</p>
      </div>
      <div className="card__actions">
        <Button variant="primary" size="sm" onClick={onOpen}>Open</Button>
        <Button size="sm" onClick={onDuplicate}>Duplicate</Button>
        <Button variant="danger" size="sm" onClick={onDelete}>Delete</Button>
      </div>
    </article>
  );
}

function UndoIcon({ redo = false }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" style={redo ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M4.5 3L2 5.5 4.5 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.5 5.5h5.75a3.25 3.25 0 010 6.5H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/* v0.1.64: the old LabelCanvas lived here. It was replaced by
 * DesignerCanvas.jsx, which has the interaction model the original Label Studio
 * KH designer had (fit/zoom, marquee, multi-select, guides, handles, history).
 * The palette items below are draggable, so a type can be dropped exactly where
 * the user wants it instead of always landing at 4mm/4mm. */

const ALIGN_MODES = [
  ['left', 'Left'], ['center', 'Centre'], ['right', 'Right'],
  ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom'],
];

const NON_TEXT_TYPES = ['rect', 'colorbar', 'divider', 'ellipse', 'line', 'productImage', 'logo', 'image', 'cert', 'barcode', 'qr'];
const SHAPE_INSPECTED = ['rect', 'colorbar', 'ellipse', 'line', 'divider', 'strip'];
const IMAGE_TYPES = ['productImage', 'logo', 'image', 'cert'];
/* How an image fills its box — the CSS object-fit value each choice means. */
const FIT_MODES = [['contain', 'Fit'], ['cover', 'Fill'], ['fill', 'Stretch']];

/** The image's real pixel width vs the width it prints at. A soft logo is only
 *  a warning — it still prints — but the inspector says so instead of leaving
 *  the user to find out on paper. */
function ImageResolutionHint({ element, sample }) {
  const [naturalWidth, setNaturalWidth] = useState(0);
  const rel = element.type === 'productImage' ? sample?.mainImagePath : element.src;
  const stamp = element.type === 'productImage' ? (sample?.contentHash || sample?.updatedAt) : null;
  const src = rel ? appImageSrc(rel, stamp) : '';
  useEffect(() => { setNaturalWidth(0); }, [src]);
  if (!src) return null;
  const dpi = effectiveDpi(naturalWidth, element.width);
  const needed = Math.ceil((Number(element.width) / 25.4) * 300);
  return (
    <>
      <img
        src={src}
        alt=""
        aria-hidden="true"
        style={{ display: 'none' }}
        onLoad={(e) => setNaturalWidth(e.currentTarget.naturalWidth || 0)}
      />
      {naturalWidth > 0 && dpi > 0 && dpi < LOW_DPI_WARN ? (
        <p className="ld-inspector-note ld-dpi-warn">
          This image is {naturalWidth} px wide — about {Math.round(dpi)} dpi at {Number(element.width)} mm.
          It will print soft; {needed} px would be sharp.
        </p>
      ) : null}
    </>
  );
}

function Inspector({
  element, selectionCount = 0, selectionElements = [], priceGroups = [], sample,
  onChange, onChangeShared, onFieldFocus, onRemove, onPickImage, onDuplicate, onLayer,
  onGroup, onUngroup, onRotate,
}) {
  if (!element && selectionCount > 1) {
    // With several elements selected the single-element form would be a lie.
    // It shows one property at a time across the whole selection instead, plus
    // the actions that only make sense for more than one element.
    const sel = Array.isArray(selectionElements) ? selectionElements : [];
    const textLike = sel.length > 0 && sel.every((el) => !NON_TEXT_TYPES.includes(el.type));
    // The shared value when every selected element agrees, else blank "Mixed".
    const common = (key) => {
      const values = new Set(sel.map((el) => (key === 'rotation' ? Number(el.rotation) || 0 : el[key])));
      return values.size === 1 ? [...values][0] : undefined;
    };
    return (
      <aside className="studio-inspector">
        <div className="inspector-title">
          <div><span>Selection</span><strong>{selectionCount} elements</strong></div>
          <Button variant="danger" size="sm" onClick={onRemove}>Remove</Button>
        </div>
        <p className="ld-inspector-note">
          Drag any of them to move the whole selection. A change below applies to every selected
          element; a blank box means they differ.
        </p>
        <div className="inspector-actions">
          <Button variant="ghost" onClick={onDuplicate}>Duplicate</Button>
          <Button variant="ghost" onClick={() => onLayer(1)}>Bring front</Button>
          <Button variant="ghost" onClick={() => onLayer(-1)}>Send back</Button>
        </div>
        <div className="inspector-actions">
          <Button variant="ghost" onClick={onGroup}>Group</Button>
          <Button variant="ghost" onClick={onUngroup}>Ungroup</Button>
          <Button variant="ghost" onClick={() => onRotate(90)}>Rotate 90°</Button>
        </div>
        <div className="inspector-grid">
          <label>Rotation<NumberField min={-180} max={180} value={common('rotation') ?? ''} placeholder="Mixed" onCommit={(v) => onChangeShared({ rotation: v }, 'rotation')} /></label>
          {textLike ? <label>Font size<NumberField min={1} max={200} step="0.5" value={common('fontSize') ?? ''} placeholder="Mixed" onCommit={(v) => onChangeShared({ fontSize: v }, 'fontSize')} /></label> : null}
        </div>
        {textLike ? <div className="inspector-grid">
          <label>Colour<Input type="color" value={sel[0]?.color || '#111827'} onChange={(e) => onChangeShared({ color: e.target.value }, 'color')} /></label>
          <label>Align<Select value={common('align') || 'left'} onChange={(e) => onChangeShared({ align: e.target.value }, 'align')}><option>left</option><option>center</option><option>right</option></Select></label>
          <label>Weight<Select value={String(common('fontWeight') || 400)} onChange={(e) => onChangeShared({ fontWeight: Number(e.target.value) }, 'fontWeight')}><option value="400">Regular</option><option value="600">Semibold</option><option value="700">Bold</option><option value="800">Heavy</option></Select></label>
          <label>Vertical align<Select value={common('verticalAlign') || 'center'} onChange={(e) => onChangeShared({ verticalAlign: e.target.value }, 'verticalAlign')}><option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option></Select></label>
        </div> : null}
      </aside>
    );
  }
  if (!element) return <aside className="studio-inspector studio-inspector--empty"><svg className="inspector-empty-icon" width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect x="5" y="5" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" /><path d="M14 10v8M10 14h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg><strong>Select an element</strong><p>Click any object on the label, or a row in the Layers list, to adjust its content and layout.</p></aside>;
  // `key` travels with the patch so the designer can record ONE undo step per
  // field edit (see changeFromInspector), not one per keystroke. So does the
  // element id: a number field commits to the element it was focused on
  // (NumberField `target`), which is not always the one selected by the time
  // it blurs — the canvas selects on pointerdown (audit 2026-10).
  const set = (key, value, id = element.id) => onChange({ [key]: value }, key, id);
  // Any field gaining focus starts a new edit: its first change pushes history.
  return <aside className="studio-inspector" onFocusCapture={onFieldFocus}><div className="inspector-title"><div><span>{element.type}</span><strong>{TYPE_LABELS[element.type] || element.type}</strong></div><Button variant="danger" size="sm" onClick={onRemove}>Remove</Button></div>
    {!['rect', 'colorbar', 'divider', 'productImage', 'logo', 'image', 'cert'].includes(element.type) ? <>
      <label>Product field<Select value={element.field || 'name'} onChange={(e) => set('field', e.target.value)}>{fieldOptions(priceGroups).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
      <label>Manual text<Input value={element.manualValue || ''} placeholder="Uses product field when empty" onChange={(e) => set('manualValue', e.target.value)} /></label>
    </> : null}
    {!NON_TEXT_TYPES.includes(element.type) ? <div className="inspector-grid">
      <label>Prefix<Input value={element.prefix || ''} placeholder="e.g. $" onChange={(e) => set('prefix', e.target.value)} /></label>
      <label>Suffix<Input value={element.suffix || ''} placeholder="e.g. USD" onChange={(e) => set('suffix', e.target.value)} /></label>
      {/^(priceRetail|priceWholesale|price\.)/.test(element.field || '') && !element.manualValue ? <p className="ld-inspector-note">Prices print as a plain number, like 1,234.50. Put the currency in Prefix or Suffix.</p> : null}
    </div> : null}
    {['image', 'cert'].includes(element.type) ? <Button variant="ghost" onClick={onPickImage}>{element.src ? 'Replace image…' : 'Choose image…'}</Button> : null}
    {/* Numbers commit on blur / Enter, so clearing a box to type "12" no longer
        moves the element to 0 first (NumberField). */}
    <div className="inspector-grid"><label>X (mm)<NumberField step="0.1" value={element.x} target={element.id} onCommit={(v, id) => set('x', v, id)} /></label><label>Y (mm)<NumberField step="0.1" value={element.y} target={element.id} onCommit={(v, id) => set('y', v, id)} /></label><label>Width<NumberField step="0.1" min={0.5} value={element.width} target={element.id} onCommit={(v, id) => onChange(aspectPatch(element, { width: v }), 'width', id)} /></label><label>Height<NumberField step="0.1" min={0.5} value={element.height} target={element.id} onCommit={(v, id) => onChange(aspectPatch(element, { height: v }), 'height', id)} /></label></div>
    {['productImage', 'logo', 'image', 'cert', 'qr'].includes(element.type) ? <label className="ld-aspect-lock"><input type="checkbox" checked={aspectLockedFor(element)} onChange={(e) => set('lockAspect', e.target.checked)} /> Lock aspect ratio</label> : null}
    <label>Rotation<NumberField min={-180} max={180} value={element.rotation || 0} target={element.id} onCommit={(v, id) => set('rotation', v, id)} /></label>
    {IMAGE_TYPES.includes(element.type) ? <div className="inspector-actions">
      <Button size="sm" onClick={() => set('rotation', rotateBy(element.rotation, -90))} title="Turn the image a quarter turn anticlockwise">⟲ 90°</Button>
      <Button size="sm" onClick={() => set('rotation', rotateBy(element.rotation, 90))} title="Turn the image a quarter turn clockwise">⟳ 90°</Button>
    </div> : null}
    {IMAGE_TYPES.includes(element.type) ? <label>Image fit<Select value={element.fit || 'contain'} onChange={(e) => set('fit', e.target.value)}>{FIT_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label> : null}
    {IMAGE_TYPES.includes(element.type) ? <ImageResolutionHint element={element} sample={sample} /> : null}
    {!NON_TEXT_TYPES.includes(element.type) ? <label>Font family<FontFamilyPicker value={element.fontFamily || ''} onChange={(v) => set('fontFamily', v)} /></label> : null}
    {!NON_TEXT_TYPES.includes(element.type) ? <div className="inspector-grid"><label>Font size<NumberField live min={1} max={200} step="0.5" value={element.fontSize || 10} target={element.id} onCommit={(v, id) => set('fontSize', v, id)} /></label><label>Weight<Select value={element.fontWeight || 400} onChange={(e) => set('fontWeight', Number(e.target.value))}><option value="400">Regular</option><option value="600">Semibold</option><option value="700">Bold</option><option value="800">Heavy</option></Select></label><label>Color<Input type="color" value={element.color || '#111827'} onChange={(e) => set('color', e.target.value)} /></label><label>Align<Select value={element.align || 'left'} onChange={(e) => set('align', e.target.value)}><option>left</option><option>center</option><option>right</option></Select></label></div> : null}
    {!NON_TEXT_TYPES.includes(element.type) ? <>
      <div className="inspector-grid">
        <label>Letter spacing<NumberField min={0} max={20} step="0.1" value={Number(element.letterSpacing) || 0} target={element.id} onCommit={(v, id) => set('letterSpacing', v, id)} /></label>
        <label>Line height<NumberField min={0.8} max={3} step="0.05" value={Number(element.lineHeight) || ''} placeholder="Auto" target={element.id} onCommit={(v, id) => set('lineHeight', v, id)} /></label>
        <label>Vertical align<Select value={element.verticalAlign || 'center'} onChange={(e) => set('verticalAlign', e.target.value)}><option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option></Select></label>
        <label>Outline width<NumberField min={0} max={10} step="0.1" value={Number(element.outlineWidth) || 0} target={element.id} onCommit={(v, id) => set('outlineWidth', v, id)} /></label>
        <label>Outline colour<Input type="color" value={element.outlineColor || '#000000'} onChange={(e) => set('outlineColor', e.target.value)} /></label>
      </div>
      <div className="ld-check-row">
        <label className="ld-check"><input type="checkbox" checked={!!element.italic} onChange={(e) => set('italic', e.target.checked)} /> Italic</label>
        <label className="ld-check"><input type="checkbox" checked={!!element.underline} onChange={(e) => set('underline', e.target.checked)} /> Underline</label>
        <label className="ld-check"><input type="checkbox" checked={!!element.shrinkToFit} onChange={(e) => set('shrinkToFit', e.target.checked)} /> Shrink to fit</label>
      </div>
    </> : null}
    {/^(priceRetail|priceWholesale|price\.)/.test(element.field || '') ? <div className="inspector-grid">
      <label>Decimals<Select value={element.numberDecimals ?? 'auto'} onChange={(e) => set('numberDecimals', e.target.value === 'auto' ? undefined : Number(e.target.value))}><option value="auto">Auto</option><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></Select></label>
      <label className="ld-check"><input type="checkbox" checked={element.numberThousands !== false} onChange={(e) => set('numberThousands', e.target.checked)} /> Thousands separator</label>
    </div> : null}
    {element.type === 'date' ? <label>Date format<Select value={element.dateFormat || 'iso'} onChange={(e) => set('dateFormat', e.target.value)}><option value="iso">2026-12-01</option><option value="dmy">01/12/2026</option><option value="mdy">12/01/2026</option></Select></label> : null}
    {CONTENT_TYPES.includes(element.type) ? <>
      <div className="ld-check-row">
        <label className="ld-check"><input type="checkbox" checked={!!element.hideWhenEmpty} onChange={(e) => set('hideWhenEmpty', e.target.checked)} /> Hide when empty</label>
      </div>
      <div className="inspector-grid">
        <label>Show only when<Select value={element.showIfField || ''} onChange={(e) => set('showIfField', e.target.value)}><option value="">Always</option>{fieldOptions(priceGroups).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label>Condition<Select value={element.showIfWhen || 'present'} onChange={(e) => set('showIfWhen', e.target.value)} disabled={!element.showIfField}><option value="present">Has a value</option><option value="empty">Is empty</option></Select></label>
      </div>
    </> : null}
    {SHAPE_INSPECTED.includes(element.type) ? <>
      {!isLineType(element.type) ? <div className="inspector-grid">
        <label>Fill<Input type="color" value={shapeProps(element).fill || '#eef2ff'} onChange={(e) => set('fill', e.target.value)} /></label>
        <label>Fill opacity<NumberField live min={0} max={100} step="5" value={Math.round(shapeProps(element).fillOpacity * 100)} target={element.id} onCommit={(v, id) => set('fillOpacity', v / 100, id)} /></label>
      </div> : null}
      <div className="inspector-grid">
        <label>Line colour<Input type="color" value={shapeProps(element).strokeColor} onChange={(e) => set('strokeColor', e.target.value)} /></label>
        <label>Line thickness<NumberField min={0} max={20} step="0.5" value={shapeProps(element).strokeWidth} target={element.id} onCommit={(v, id) => set('strokeWidth', v, id)} /></label>
      </div>
      {element.type === 'rect' || element.type === 'colorbar' ? <label>Corner radius<NumberField min={0} max={40} step="1" value={Number(element.radius) || 0} target={element.id} onCommit={(v, id) => set('radius', v, id)} /></label> : null}
    </> : null}
    {element.type === 'barcode' ? <label>Format<Select value={element.format || 'code128'} onChange={(e) => set('format', e.target.value)}><option value="code128">Code 128</option><option value="ean13">EAN-13</option><option value="upca">UPC-A</option><option value="code39">Code 39</option></Select></label> : null}
    {element.type === 'barcode' ? <>
      <div className="ld-check-row">
        <label className="ld-check"><input type="checkbox" checked={element.showText !== false} onChange={(e) => set('showText', e.target.checked)} /> Show the number</label>
      </div>
      {element.showText !== false ? <div className="inspector-grid">
        <label>Number size<NumberField min={4} max={40} step="1" placeholder="Auto" value={element.barcodeTextSize ?? ''} target={element.id} onCommit={(v, id) => set('barcodeTextSize', v, id)} /></label>
        <label>Number position<Select value={element.barcodeTextAlign || 'center'} onChange={(e) => set('barcodeTextAlign', e.target.value)}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></Select></label>
      </div> : null}
      <label>Quiet zone (px)<NumberField min={0} max={60} step="1" value={Number(element.quietZone) || 0} target={element.id} onCommit={(v, id) => set('quietZone', v, id)} /></label>
    </> : null}
    {element.type === 'qr' ? <>
      <div className="inspector-grid">
        <label>Error correction<Select value={element.qrEclevel || 'M'} onChange={(e) => set('qrEclevel', e.target.value)}><option value="L">L — 7%</option><option value="M">M — 15%</option><option value="Q">Q — 25%</option><option value="H">H — 30%</option></Select></label>
        <label>Module size<NumberField min={1} max={20} step="1" value={Number(element.qrScale) || 4} target={element.id} onCommit={(v, id) => set('qrScale', v, id)} /></label>
      </div>
      <label>Margin (px)<NumberField min={0} max={60} step="1" value={Number(element.quietZone) || 0} target={element.id} onCommit={(v, id) => set('quietZone', v, id)} /></label>
    </> : null}
    <div className="inspector-actions"><Button variant="ghost" onClick={onDuplicate}>Duplicate</Button><Button variant="ghost" onClick={() => onLayer(-1)}>Send back</Button><Button variant="ghost" onClick={() => onLayer(1)}>Bring front</Button></div>
  </aside>;
}

export function LabelTemplates() {
  const companyId = useAppStore((s) => s.activeCompanyId); const addToast = useAppStore((s) => s.addToast);
  // The whole company, not the Library's filtered view (`?? s.products` only
  // for component tests that stub the old field).
  const products = useAppStore((s) => s.allProducts ?? s.products);
  const refreshAllProducts = useAppStore((s) => s.refreshAllProducts);
  const companySwitching = useAppStore((s) => s.companySwitching);
  // Which layer's name is being edited inline in the Layers list.
  const [renamingId, setRenamingId] = useState(null);
  const [items, setItems] = useState([]); const [editing, setEditing] = useState(null); const [draft, setDraft] = useState(null); const [selectedIds, setSelectedIds] = useState([]);
  const [saveState, setSaveState] = useState('saved'); const [savedAt, setSavedAt] = useState(null); const [newOpen, setNewOpen] = useState(false); const [newName, setNewName] = useState('');
  const timer = useRef(null);
  // v0.1.64: designer state — zoom, snapping, and undo/redo history.
  const [zoom, setZoom] = useState('fit');
  // Which product the canvas and its real render preview with. Empty = the
  // first product, as before; a deleted product falls back the same way.
  const [sampleId, setSampleId] = useState('');
  const [snap, setSnap] = useState(true);
  const [shapeMenu, setShapeMenu] = useState(null);   // {x,y} of the Shapes menu
  const history = useDesignerHistory();
  const productList = Array.isArray(products) ? products : [];
  const sample = productList.find((p) => p.id === sampleId) || productList[0];
  const selected = selectedIds.length === 1 ? (draft?.elements?.find((x) => x.id === selectedIds[0]) || null) : null;
  // v0.1.79: this company's price groups, so a label can print one of them.
  const companies = useAppStore((s) => s.companies);
  const priceGroups = useMemo(
    () => (companies ?? []).find((c) => c.id === companyId)?.priceGroups ?? [],
    [companies, companyId],
  );
  useEffect(() => {
    if (companyId && !(Array.isArray(products) && products.length)) refreshAllProducts?.();
    // Once per company — an empty company must not refetch on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);
  const requestSeq = useRef(0); const remoteSeq = useRef(0); const editorGeneration = useRef(0); const latest = useRef(null); const dirty = useRef(false); const saveQueue = useRef(null); const saveRef = useRef(null); const acknowledgedRevision = useRef(null);
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (!companyId) { setItems([]); return; }
    try {
      const rows = await window.api.labels.listTemplates(companyId);
      if (seq === requestSeq.current) setItems(rows);
    } catch (e) { if (seq === requestSeq.current) addToast(e.message, 'error'); }
  }, [companyId, addToast]);
  useEffect(() => {
    if (dirty.current && latest.current) void saveRef.current?.(latest.current);
    editorGeneration.current += 1;
    clearTimeout(timer.current);
    saveQueue.current = null;
    latest.current = null;
    acknowledgedRevision.current = null;
    dirty.current = false;
    setEditing(null); setDraft(null); setSelectedIds([]); setSaveState('saved');
    void load();
  }, [companyId, load]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (dirty.current && latest.current) void saveRef.current?.(latest.current);
    editorGeneration.current += 1;
  }, []);
  useEffect(() => {
    const offs = [];
    const refresh = (event) => {
      if (event?.kind !== 'labels') return;
      void load();
      if (!editing || event.id !== editing || dirty.current) return;
      if (event.op === 'delete') { setEditing(null); setDraft(null); setSelectedIds([]); return; }
      const generation = editorGeneration.current;
      const seq = ++remoteSeq.current;
      window.api.labels.getTemplate(editing).then((row) => {
        if (generation === editorGeneration.current && seq === remoteSeq.current && !dirty.current) { setDraft(row); latest.current = row; acknowledgedRevision.current = row.updatedAt; saveQueue.current?.setRevision(row.updatedAt); setItems((all) => all.map((x) => x.id === row.id ? row : x)); }
      }).catch((e) => { if (generation === editorGeneration.current && seq === remoteSeq.current) addToast(e.message, 'error'); });
    };
    if (window.api?.events?.onCatalogChanged) offs.push(window.api.events.onCatalogChanged(refresh));
    if (window.api?.events?.onServerHello) offs.push(window.api.events.onServerHello(() => refresh({ kind: 'labels', id: editing, op: 'update' })));
    return () => offs.forEach((off) => off?.());
  }, [editing, load, addToast]);
  const ensureSaveQueue = useCallback(() => {
    if (!saveQueue.current) {
      const generation = editorGeneration.current;
      saveQueue.current = createLatestSaveQueue({
        initialRevision: acknowledgedRevision.current,
        persist: (next, expectedUpdatedAt) => window.api.labels.updateTemplate(next.id, editableTemplate(next, expectedUpdatedAt)),
        onStart: () => { if (generation === editorGeneration.current) setSaveState('saving'); },
        onSuccess: (row, value) => {
          if (generation !== editorGeneration.current) return;
          acknowledgedRevision.current = row.updatedAt;
          if (latest.current !== value) return;
          // Keep a typed trailing space in the name box (see keepTypedName).
          const adopted = keepTypedName(value, row);
          setDraft(adopted); latest.current = adopted; dirty.current = false; setEditing(row.id); setSaveState('saved'); setSavedAt(Date.now()); setItems((all) => all.map((x) => x.id === row.id ? row : x));
        },
        onError: (e) => {
          if (generation !== editorGeneration.current) return;
          dirty.current = true; setSaveState('dirty');
          if (!parseConflictError(e)) addToast(e.message, 'error');
        },
      });
    }
    return saveQueue.current;
  }, [addToast]);
  const save = useCallback((value = latest.current) => {
    if (!value) return Promise.resolve();
    clearTimeout(timer.current);
    ensureSaveQueue().enqueue(value);
    return Promise.resolve();
  }, [ensureSaveQueue]);
  saveRef.current = save;
  const flushPending = useCallback(() => {
    if (!dirty.current || !latest.current) return Promise.resolve();
    clearTimeout(timer.current);
    return ensureSaveQueue().flush(() => dirty.current ? latest.current : null);
  }, [ensureSaveQueue]);
  const saveNow = useCallback(async () => {
    const generation = editorGeneration.current;
    const templateId = latest.current?.id;
    try {
      await flushPending();
      return true;
    } catch (error) {
      let overwrittenDraft = null;
      try {
        const result = await resolveSaveConflict(error, {
          refresh: () => window.api.labels.getTemplate(templateId),
          overwrite: () => {
            if (generation !== editorGeneration.current || latest.current?.id !== templateId) return Promise.reject(new Error('Editor changed before conflict resolution'));
            overwrittenDraft = latest.current;
            return window.api.labels.updateTemplate(overwrittenDraft.id, editableTemplate(overwrittenDraft));
          },
        });
        if (result.choice === 'cancel') return false;
        if (generation !== editorGeneration.current || latest.current?.id !== templateId) return false;
        const row = result.row;
        acknowledgedRevision.current = row.updatedAt;
        ensureSaveQueue().setRevision(row.updatedAt);
        if (result.choice === 'refresh' || latest.current === overwrittenDraft) {
          setDraft(row); latest.current = row; dirty.current = false; setEditing(row.id); setSaveState('saved'); setSavedAt(Date.now()); setItems((all) => all.map((x) => x.id === row.id ? row : x));
          return true;
        }
        await flushPending();
        return true;
      } catch (nextError) {
        dirty.current = true; setSaveState('dirty'); addToast(nextError.message, 'error');
        return false;
      }
    }
  }, [addToast, ensureSaveQueue, flushPending]);
  useEffect(() => registerCompanySwitchFlusher(flushPending), [flushPending]);
  const change = useCallback((patch) => { if (companySwitching) return; remoteSeq.current += 1; const next = { ...draft, ...patch }; setDraft(next); latest.current = next; dirty.current = true; setSaveState('dirty'); clearTimeout(timer.current); timer.current = setTimeout(() => save(next), 550); }, [companySwitching, draft, save]);
  const changeElement = useCallback((id, patch) => { change({ elements: draft.elements.map((x) => x.id === id ? { ...x, ...patch } : x) }); }, [draft, change]);
  /* The designer's workspace settings (guides, grid, bleed, safe area) travel
   * with the template. Guides are a view aid, so they do not enter undo. */
  const changeCanvas = useCallback((patch) => {
    if (!draft) return;
    change({ canvas: { ...(draft.canvas && typeof draft.canvas === 'object' ? draft.canvas : {}), ...patch } });
  }, [draft, change]);
  /* Inspector edits are undoable. The first change to a field after it gains
   * focus records the pre-edit elements; the rest of that edit (each keystroke
   * in "Font size", a colour-picker drag) folds into the same step. Focusing
   * any field, changing the selection, or undo/redo starts a new step. */
  const inspectorEditKey = useRef(null);
  const changeFromInspector = useCallback((patch, key = Object.keys(patch).join(','), targetId = null) => {
    // The inspector names the element it edits; selectedIds[0] is only the
    // fallback. A field committing after the selection moved must still land
    // on the element it was typed for, not on the newly selected one.
    const id = targetId || selectedIds[0];
    if (!id || !draft || !draft.elements?.some((x) => x.id === id)) return;
    const editKey = `${id}:${key}`;
    if (inspectorEditKey.current !== editKey) { history.push(draft.elements); inspectorEditKey.current = editKey; }
    changeElement(id, patch);
  }, [selectedIds, draft, history, changeElement]);
  useEffect(() => { inspectorEditKey.current = null; }, [selectedIds]);
  /* v0.1.64: every structural edit goes through these, so each one pushes a
   * single history entry and the selection follows the change. */
  function setElements(updater) {
    const next = typeof updater === 'function' ? updater(draft.elements) : updater;
    change({ elements: next });
  }
  function commit() { history.push(draft.elements); }

  function addElementAt(type, x, y, preset) {
    history.push(draft.elements);
    const el = makeElement(type, draft.elements.length);
    const placed = { ...el, ...(preset || {}), x: Math.max(0, Math.round(x ?? el.x)), y: Math.max(0, Math.round(y ?? el.y)) };
    setElements([...draft.elements, placed]);
    setSelectedIds([placed.id]);
  }
  function duplicateElement(id = selectedIds[0]) {
    const source = draft.elements.find((x) => x.id === id);
    if (!source) return;
    history.push(draft.elements);
    const copy = { ...source, id: `${source.type}-${Date.now()}`, x: source.x + 2, y: source.y + 2 };
    setElements([...draft.elements, copy]);
    setSelectedIds([copy.id]);
  }
  function removeElements(ids = selectedIds) {
    if (!ids.length) return;
    history.push(draft.elements);
    setElements(draft.elements.filter((x) => !ids.includes(x.id)));
    setSelectedIds([]);
  }
  function reorderElement(id, direction) {
    const index = draft.elements.findIndex((x) => x.id === id);
    if (index < 0) return;
    history.push(draft.elements);
    // Swap z-index rather than array position: the array is the user's own
    // order and the renderer sorts by z, so this is the honest operation.
    const el = draft.elements[index];
    const zs = draft.elements.map((x) => Number(x.zIndex) || 1);
    const nextZ = direction > 0 ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
    setElements(draft.elements.map((x) => (x.id === id ? { ...x, zIndex: nextZ } : x)));
    void el;
  }
  function toggleLock(id, locked) {
    history.push(draft.elements);
    setElements(draft.elements.map((x) => (x.id === id ? { ...x, locked } : x)));
  }
  function toggleVisible(id, visible) {
    history.push(draft.elements);
    setElements(draft.elements.map((x) => (x.id === id ? { ...x, visible } : x)));
  }
  /* Double-click (or the canvas's Rename) opens an inline box in the Layers
   * list; the browser prompt() dialog is not implemented in Electron, so it did nothing. */
  function renameElement(id) {
    if (draft.elements.some((x) => x.id === id)) setRenamingId(id);
  }
  function finishRename(id, name) {
    setRenamingId(null);
    if (name == null) return;
    const el = draft.elements.find((x) => x.id === id);
    const next = name.trim() || undefined;
    if (!el || (el.name || undefined) === next) return;
    history.push(draft.elements);
    setElements(draft.elements.map((x) => (x.id === id ? { ...x, name: next } : x)));
  }
  function nudge(dx, dy) {
    if (!selectedIds.length) return;
    history.push(draft.elements);
    setElements(draft.elements.map((el) => (selectedIds.includes(el.id)
      ? { ...el, x: Math.max(0, el.x + dx), y: Math.max(0, el.y + dy) }
      : el)));
  }
  function copySelection() {
    if (!draft || !selectedIds.length) return;
    // A copied group stays a group when pasted, but a fresh id: the copy must
    // not join (and drag with) the original.
    elementClipboard = draft.elements
      .filter((el) => selectedIds.includes(el.id))
      .map((el) => {
        const { groupId, ...rest } = el;
        return groupId ? { ...rest, _wasGrouped: true } : rest;
      });
  }
  function pasteSelection() {
    if (!draft || !elementClipboard.length) return;
    history.push(draft.elements);
    const stamp = Date.now();
    const groupId = `g-${stamp}`;
    const copies = elementClipboard.map((el, i) => {
      const { _wasGrouped, ...rest } = el;
      return {
        ...rest,
        id: `${el.type || 'element'}-${stamp}-${i}`,
        x: Math.max(0, (Number(el.x) || 0) + 2),
        y: Math.max(0, (Number(el.y) || 0) + 2),
        ...(_wasGrouped ? { groupId } : {}),
      };
    });
    setElements([...draft.elements, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  }
  function groupSelection() {
    if (!draft || selectedIds.length < 2) return;
    history.push(draft.elements);
    const groupId = `g-${Date.now()}`;
    setElements(draft.elements.map((el) => (selectedIds.includes(el.id) ? { ...el, groupId } : el)));
  }
  function ungroupSelection() {
    if (!draft) return;
    history.push(draft.elements);
    setElements(draft.elements.map((el) => {
      if (!selectedIds.includes(el.id) || !el.groupId) return el;
      const { groupId, ...rest } = el;
      return rest;
    }));
  }
  /** Turn the whole selection about its centre — a group rotates as one. */
  function rotateSelectionBy(deg) {
    if (!draft || !selectedIds.length) return;
    history.push(draft.elements);
    const patches = rotateSelection(draft.elements.filter((el) => selectedIds.includes(el.id)), deg);
    const byId = new Map(patches.map((p) => [p.id, p.patch]));
    setElements(draft.elements.map((el) => (byId.has(el.id) ? { ...el, ...byId.get(el.id) } : el)));
  }
  /* One property across the whole selection: one undo step per field edit. */
  function changeSelection(patch, key = Object.keys(patch).join(',')) {
    if (!draft || selectedIds.length < 2) return;
    const editKey = `selection:${key}`;
    if (inspectorEditKey.current !== editKey) { history.push(draft.elements); inspectorEditKey.current = editKey; }
    setElements(draft.elements.map((el) => (selectedIds.includes(el.id) ? { ...el, ...patch } : el)));
  }
  function alignSelection(mode, inLabel = false) {
    if (!selectedIds.length) return;
    history.push(draft.elements);
    const patches = alignPatches(draft.elements.filter((el) => selectedIds.includes(el.id)), mode,
      inLabel ? { widthMm: draft.widthMm, heightMm: draft.heightMm } : null);
    const byId = new Map(patches.map((p) => [p.id, p.patch]));
    setElements(draft.elements.map((el) => (byId.has(el.id) ? { ...el, ...byId.get(el.id) } : el)));
  }
  function distributeSelection(axis) {
    if (selectedIds.length < 3) return;
    history.push(draft.elements);
    const patches = distributePatches(draft.elements.filter((el) => selectedIds.includes(el.id)), axis);
    const byId = new Map(patches.map((p) => [p.id, p.patch]));
    setElements(draft.elements.map((el) => (byId.has(el.id) ? { ...el, ...byId.get(el.id) } : el)));
  }
  function undo() {
    inspectorEditKey.current = null;
    const previous = history.undo(draft.elements);
    if (previous) { change({ elements: previous }); setSelectedIds([]); }
  }
  function redo() {
    inspectorEditKey.current = null;
    const next = history.redo(draft.elements);
    if (next) { change({ elements: next }); setSelectedIds([]); }
  }
  /** Everything the canvas asks for that is not a drag. */
  function handleCanvasAction(action) {
    if (!action) return;
    if (action.kind === 'drop') return addElementAt(action.type, action.x, action.y);
    if (action.kind === 'duplicate') return duplicateElement(action.id);
    if (action.kind === 'remove') return removeElements([action.id]);
    if (action.kind === 'reorder') return reorderElement(action.id, action.dir);
    if (action.kind === 'lock') return toggleLock(action.id, action.locked);
    if (action.kind === 'hide') return toggleVisible(action.id, action.visible);
    if (action.kind === 'rename') return renameElement(action.id);
    return undefined;
  }

  async function pickElementImage() { try { const source = await window.api.files.pickImageFile(); if (!source) return; const imported = await window.api.labels.importAsset(source, draft.name); history.push(draft.elements); changeElement(selected.id, { src: imported.relativePath }); } catch (e) { addToast(e.message, 'error'); } }
  async function createTemplate() { try { const row = await window.api.labels.createTemplate({ companyId, name: newName || 'Untitled label', widthMm: 60, heightMm: 40, backgroundColor: '#ffffff', elements: [] }); editorGeneration.current += 1; saveQueue.current = null; latest.current = row; acknowledgedRevision.current = row.updatedAt; dirty.current = false; setItems((x) => [row, ...x]); setDraft(row); setEditing(row.id); setSelectedIds([]); history.reset(); setNewOpen(false); setNewName(''); } catch (e) { addToast(e.message, 'error'); } }
  /* v0.1.27: fetch BEFORE switching which template the editor shows.
   * `setEditing(item.id)` used to run first, so if the fetch failed the editor
   * stayed open on the PREVIOUS template's content while its header said the
   * new one — and the next autosave would then write the old design over the
   * newly selected template. */
  async function open(item) {
    const seq = requestSeq.current;
    const remoteRequest = ++remoteSeq.current;
    try {
      const full = await window.api.labels.getTemplate(item.id);
      if (seq !== requestSeq.current || remoteRequest !== remoteSeq.current) return;
      editorGeneration.current += 1;
      saveQueue.current = null;
      latest.current = full;
      acknowledgedRevision.current = full.updatedAt;
      dirty.current = false;
      setEditing(item.id);
      // Repair any element the web of edits left without an id/type before the
      // designer can select it (see normalizeElements).
      setDraft({ ...full, elements: normalizeElements(full.elements) });
      setSelectedIds([]);
      history.reset();
      setSaveState('saved');
      setSavedAt(item.updatedAt);
    } catch (e) {
      addToast(`Couldn't open "${item.name}": ${e.message}`, 'error');
    }
  }
  /* v0.1.64: the keyboard set the original designer had. Skipped while a form
   * control has focus, so typing "10" in the X box is not an arrow nudge. */
  useEffect(() => {
    if (!editing) return undefined;
    const key = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName) || e.target?.isContentEditable) return;
      // A dialog over the designer (a confirm, the conflict prompt) owns the
      // keyboard: Backspace there must not delete the selected element.
      if (e.defaultPrevented || dialogOpen()) return;
      const meta = e.metaKey || e.ctrlKey;
      const el = draft;
      if (!el) return;
      if (meta && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
      if ((meta && e.key.toLowerCase() === 'y') || (meta && e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); return redo(); }
      if (meta && e.key.toLowerCase() === 'd') { e.preventDefault(); return duplicateElement(); }
      if (meta && e.key.toLowerCase() === 'a') { e.preventDefault(); return setSelectedIds(el.elements.map((x) => x.id)); }
      if (meta && e.key.toLowerCase() === 'c') { e.preventDefault(); return copySelection(); }
      if (meta && e.key.toLowerCase() === 'v') { e.preventDefault(); return pasteSelection(); }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return removeElements(); }
      if (e.key === 'Escape') { setSelectedIds([]); return undefined; }
      // Alt is the coarse step (10 mm), Shift the fine one (0.1 mm).
      const step = e.altKey ? 10 : e.shiftKey ? 0.1 : 1;
      if (e.key === 'ArrowLeft') { e.preventDefault(); return nudge(-step, 0); }
      if (e.key === 'ArrowRight') { e.preventDefault(); return nudge(step, 0); }
      if (e.key === 'ArrowUp') { e.preventDefault(); return nudge(0, -step); }
      if (e.key === 'ArrowDown') { e.preventDefault(); return nudge(0, step); }
      return undefined;
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [editing, draft, selectedIds, history]); // eslint-disable-line react-hooks/exhaustive-deps

  async function leaveEditor() {
    try {
      await flushPending();
      editorGeneration.current += 1;
      saveQueue.current = null;
      dirty.current = false;
      setEditing(null); setDraft(null); setSelectedIds([]); await load();
    } catch (error) {
      if (parseConflictError(error)) addToast('This label changed elsewhere. Use Save to review it before leaving.', 'error');
    }
  }
  if (editing && draft) {
    return (
      <section className="page label-designer-page">
        <PageHeader
          title={draft.name}
          subtitle={`${draft.widthMm} × ${draft.heightMm} mm label`}
          backTo={{ label: 'Label Templates', onClick: leaveEditor }}
          actions={(
            <>
              <SaveStatus state={saveState} savedAt={savedAt} onSave={saveNow} />
              {productList.length ? (
                <div className="ld-sample-picker" title="The product the canvas and preview are drawn with">
                  <span>Preview with</span>
                  {/* Searchable — a native select of ~2,500 products is not. */}
                  <ProductCombobox
                    products={productList}
                    value={sample?.id || ''}
                    onChange={(id) => setSampleId(id || '')}
                    allowClear={false}
                    ariaLabel="Preview with product"
                  />
                </div>
              ) : null}
              <div className="ld-history" role="group" aria-label="History">
                <Button size="sm" onClick={undo} disabled={!history.canUndo} title="Undo (⌘Z)"><UndoIcon />Undo</Button>
                <Button size="sm" onClick={redo} disabled={!history.canRedo} title="Redo (⇧⌘Z)"><UndoIcon redo />Redo</Button>
              </div>
            </>
          )}
        />

        <div className="designer-toolbar">
          <div className="designer-toolbar__brand">
            <Input aria-label="Template name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </div>
          <div className="designer-toolbar__tools">
            {TYPES.map(([type, label]) => (type === 'shape' ? (
              <button
                type="button"
                key="shape"
                className={shapeMenu ? 'is-open' : undefined}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setShapeMenu({ x: r.left, y: r.bottom + 4 });
                }}
                title="Add a shape — rectangle, ellipse, line, divider or colour bar"
              >
                <span>+</span>{label}
              </button>
            ) : (
              <button
                type="button"
                key={type}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-mskh-label-element', type);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addElementAt(type)}
                title={`Click to add, or drag onto the label to place it — ${label}`}
              >
                <span>+</span>{label}
              </button>
            )))}
          </div>
          <div className="designer-toolbar__size">
            <NumberField aria-label="Label width (mm)" min={5} max={500} step="0.5" value={draft.widthMm} onCommit={(v) => change({ widthMm: v })} />
            <span>×</span>
            <NumberField aria-label="Label height (mm)" min={5} max={500} step="0.5" value={draft.heightMm} onCommit={(v) => change({ heightMm: v })} />
            <span>mm</span>
            <Input type="color" aria-label="Label background colour" title="Label background colour" value={draft.backgroundColor} onChange={(e) => change({ backgroundColor: e.target.value })} />
          </div>
        </div>

        {/* Canvas workspace settings — the grid step, bleed and safe area, and
            the one-line reminder of how the rulers work. */}
        <div className="ld-canvas-settings">
          <label className="ld-canvas-setting" title="Grid spacing — dragging and arrow keys snap to the same step">
            Grid
            <Select aria-label="Grid step" value={String(Number(draft.canvas?.gridMm) || 1)} onChange={(e) => changeCanvas({ gridMm: Number(e.target.value) })}>
              <option value="0.5">0.5 mm</option>
              <option value="1">1 mm</option>
              <option value="2">2 mm</option>
              <option value="5">5 mm</option>
              <option value="10">10 mm</option>
            </Select>
          </label>
          <label className="ld-canvas-setting" title="Extra area beyond the cut edge, drawn as a dashed outline. 0 is off.">
            Bleed
            <NumberField aria-label="Bleed (mm)" min={0} max={20} step="0.5" value={Number(draft.canvas?.bleedMm) || ''} placeholder="Off" onCommit={(v) => changeCanvas({ bleedMm: v })} />
          </label>
          <label className="ld-canvas-setting" title="Keep text and codes this far inside the edge, drawn as a dashed outline. 0 is off.">
            Safe area
            <NumberField aria-label="Safe area (mm)" min={0} max={20} step="0.5" value={Number(draft.canvas?.safeAreaMm) || ''} placeholder="Off" onCommit={(v) => changeCanvas({ safeAreaMm: v })} />
          </label>
          <span className="ld-canvas-settings__hint">Drag from a ruler to place a guide; double-click one to remove it. Alt+arrow nudges 10 mm.</span>
        </div>

        {/* v0.1.64: align/distribute — the original designer's AlignmentToolbar.
            Align works inside the selection; shift-click "in label" aligns to
            the label edges instead. */}
        <div className="ld-align">
          <span className="ld-align__label">
            {selectedIds.length ? `${selectedIds.length} selected` : 'Align'}
          </span>
          {ALIGN_MODES.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              disabled={!selectedIds.length}
              onClick={(e) => alignSelection(mode, e.shiftKey)}
              title={`Align ${label.toLowerCase()} — hold Shift to align to the label edges`}
            >
              {label}
            </button>
          ))}
          <span className="ld-align__sep" />
          <button type="button" disabled={selectedIds.length < 3} onClick={() => distributeSelection('x')} title="Space the selected elements evenly across">Spread horizontally</button>
          <button type="button" disabled={selectedIds.length < 3} onClick={() => distributeSelection('y')} title="Space the selected elements evenly down">Spread vertically</button>
          <span className="ld-align__sep" />
          <button type="button" disabled={!selectedIds.length} onClick={() => duplicateElement()}>Duplicate</button>
          <button type="button" className="ld-align__delete" disabled={!selectedIds.length} onClick={() => removeElements()}>Delete</button>
          <span className="ld-align__sep" />
          <button type="button" disabled={selectedIds.length < 2} onClick={groupSelection} title="Move and rotate these as one">Group</button>
          <button type="button" disabled={!selectedIds.some((id) => draft.elements.find((el) => el.id === id)?.groupId)} onClick={ungroupSelection} title="Let these move separately again">Ungroup</button>
          <button type="button" disabled={!selectedIds.length} onClick={() => rotateSelectionBy(90)} title="Turn the selection a quarter turn clockwise about its centre">Rotate 90°</button>
          <span className="ld-align__sep" />
          <button type="button" disabled={!(draft.canvas?.guides || []).length} onClick={() => changeCanvas({ guides: [] })} title="Remove every guide you have pulled from the rulers">Clear guides</button>
        </div>

        <div className="designer-shell designer-shell--v2">
          <div className="ld-main">
            <DesignerCanvas
              template={draft}
              elements={draft.elements}
              selectedIds={selectedIds}
              setElements={setElements}
              commit={commit}
              onSelect={setSelectedIds}
              zoom={zoom}
              onZoomChange={setZoom}
              snap={snap}
              onSnapChange={setSnap}
              sample={sample}
              onAction={handleCanvasAction}
              onCanvasChange={changeCanvas}
            />
            <DesignerLayers
              elements={draft.elements}
              selectedIds={selectedIds}
              onSelect={setSelectedIds}
              onAction={handleCanvasAction}
              renamingId={renamingId}
              onRename={finishRename}
            />
          </div>
          <Inspector
            element={selected}
            selectionCount={selectedIds.length}
            selectionElements={selectedIds.length > 1 ? draft.elements.filter((el) => selectedIds.includes(el.id)) : []}
            priceGroups={priceGroups}
            sample={sample}
            onChange={changeFromInspector}
            onChangeShared={changeSelection}
            onFieldFocus={() => { inspectorEditKey.current = null; }}
            onRemove={() => removeElements()}
            onPickImage={pickElementImage}
            onDuplicate={() => duplicateElement()}
            onLayer={(direction) => reorderElement(selectedIds[0], direction)}
            onGroup={groupSelection}
            onUngroup={ungroupSelection}
            onRotate={rotateSelectionBy}
          />
        </div>

        {shapeMenu ? (
          <>
            <div className="ld-menu" style={{ left: shapeMenu.x, top: shapeMenu.y }}>
              {SHAPES.map(([type, label, preset]) => (
                <button
                  key={label}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => { addElementAt(type, undefined, undefined, preset); setShapeMenu(null); }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ld-menu-scrim" onPointerDown={() => setShapeMenu(null)} />
          </>
        ) : null}
      </section>
    );
  }
  const duplicate = async (item) => { try { const row = await window.api.labels.duplicateTemplate(item.id); setItems((x) => [row, ...x]); } catch (e) { addToast(e.message, 'error'); } };
  const remove = async (item) => { if (!(await confirm({ title: `Delete “${item.name}”?`, message: 'This cannot be undone.', danger: true }))) return; try { await window.api.labels.deleteTemplate(item.id); load(); } catch (e) { addToast(e.message, 'error'); } };
  /* UI pass, 2026-10: the "Print-ready labels" intro banner and its "Autosave
   * on" chip are gone; what they said lives in the subtitle. */
  return <section className="page"><PageHeader title="Label Templates" subtitle="Design once with live product fields, then generate and print from the Product Library. Changes save automatically." actions={<Button variant="primary" onClick={() => setNewOpen(true)}>+ New template</Button>} />
    {items.length ? (
      <div className="card-grid card-grid--compact label-template-grid">
        {items.map((item) => <TemplateCard key={item.id} item={item} onOpen={() => open(item)} onDuplicate={() => duplicate(item)} onDelete={() => remove(item)} />)}
      </div>
    ) : <EmptyState title="No label templates yet" body="Create your first one to start printing labels." action={<Button variant="primary" onClick={() => setNewOpen(true)}>+ New template</Button>} />}
    <Modal open={newOpen} onClose={() => setNewOpen(false)} title="New label template" footer={<><Button onClick={() => setNewOpen(false)}>Cancel</Button><Button variant="primary" onClick={createTemplate}>Create template</Button></>}><label className="field"><span className="field__label">Template name</span><Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); void createTemplate(); } }} placeholder="e.g. Retail price label" /></label></Modal>
  </section>;
}
