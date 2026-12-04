import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Button, EmptyState, Input, Modal, Select, SliderField } from '../../components/ui.jsx';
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
import { EyeIcon, EyeOffIcon, LockIcon, UnlockIcon } from '../OverlayStudio/icons.jsx';
import { isLineType, shapeProps } from './shapeStyle.js';
import { keepTypedName } from './editorRules.js';
import { NumberField } from './NumberField.jsx';
import { ProductCombobox } from '../AIStudio/ProductCombobox.jsx';

const TYPES = [
  ['text', 'Text'], ['price', 'Price'], ['sku', 'SKU'],
  ['barcode', 'Barcode'], ['qr', 'QR code'], ['logo', 'Brand logo'],
  ['image', 'Image'], ['productImage', 'Product'], ['cert', 'Cert badge'],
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
const LABEL_SIZE_PRESETS = [
  { id: '70x50', label: '70 × 50 mm (Packaging)', widthMm: 70, heightMm: 50 },
  { id: '40x30', label: '40 × 30 mm (Compact tag)', widthMm: 40, heightMm: 30 },
  { id: '80x20', label: '80 × 20 mm (Slim shelf)', widthMm: 80, heightMm: 20 },
  { id: '100x70', label: '100 × 70 mm (Box / Carton)', widthMm: 100, heightMm: 70 },
  { id: '100x100', label: '100 × 100 mm (Large carton)', widthMm: 100, heightMm: 100 },
  { id: '50x25', label: '50 × 25 mm (Barcode)', widthMm: 50, heightMm: 25 },
  { id: '60x40', label: '60 × 40 mm (Retail)', widthMm: 60, heightMm: 40 },
  { id: '100x150', label: '100 × 150 mm (Shipping)', widthMm: 100, heightMm: 150 },
];
const QUICK_SWATCHES = ['#FFFFFF', '#111111', '#E11D48', '#D97706', '#047857', '#2563EB'];
/* v0.1.79: the field list now comes from labelFields.js so the company's own
 * price groups can be chosen here — the renderer resolved `price.<key>` all
 * along, so printing a VIP price was possible from the API and impossible from
 * this screen. */
import { CONTENT_TYPES, LOW_DPI_WARN, effectiveDpi, fieldOptions } from './labelFields.js';

function roundMm(v) {
  if (v == null || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return Math.round(n * 100) / 100;
}

function normalizeHexColor(value, fallback = '#111111') {
  const raw = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
}

function LabelSection({ title, action = null, children }) {
  return (
    <div className="ovl-inspector__section">
      <div className="ovl-inspector__section-head">
        <h3 className="section-title">{title}</h3>
        {action}
      </div>
      <div className="ovl-inspector__section-body">{children}</div>
    </div>
  );
}

function LabelColorField({ label, value, fallback = '#111111', onChange, showSwatches = false }) {
  const hex = normalizeHexColor(value, fallback);
  const active = hex.toUpperCase();
  return (
    <div className="ld-color-block">
      <label>
        {label}
        <div className="ovl-color-row">
          <Input type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
          <span className="ovl-color-hex">{active}</span>
        </div>
      </label>
      {showSwatches ? (
        <div className="ovl-color-swatches">
          {QUICK_SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className={`ovl-color-swatch${active === swatch ? ' is-active' : ''}`}
              style={{ background: swatch }}
              title={swatch}
              aria-label={`${label} ${swatch}`}
              onClick={() => onChange(swatch)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function AlignIconBtn({ mode, title, disabled = false, onClick }) {
  const glyph = {
    left:   <path d="M2.5 2v10M4.5 4.5h6v2h-6zM4.5 8h4v2h-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    center: <path d="M7 2v10M3.5 4.5h7v2h-7zM4.5 8h5v2h-5z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    right:  <path d="M11.5 2v10M3.5 4.5h6v2h-6zM5.5 8h4v2h-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    top:    <path d="M2 2.5h10M4.5 4.5v6h2v-6zM8 4.5v4h2v-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    middle: <path d="M2 7h10M4.5 3.5v7h2v-7zM8 4.5v5h2v-5z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    bottom: <path d="M2 11.5h10M4.5 3.5v6h2v-6zM8 5.5v4h2v-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
  }[mode];
  return (
    <button type="button" className="ovl-align-btn" title={title} aria-label={title} disabled={disabled} onClick={onClick}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">{glyph}</svg>
    </button>
  );
}

function ToolTileIcon({ type }) {
  const props = { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (type === 'text' || type === 'sku') return <svg {...props}><path d="M3 3.5h10M8 3.5v9M5.5 12.5h5" /></svg>;
  if (type === 'price') return <svg {...props}><path d="M8 2v12M10.8 4.8C10.8 3.8 9.6 3.2 8 3.2s-2.8.7-2.8 1.8c0 2.4 5.6 1.2 5.6 3.8 0 1.2-1.2 2-2.8 2s-2.8-.6-2.8-1.8" /></svg>;
  if (type === 'barcode') return <svg {...props}><path d="M2.5 3.5v9M5 3.5v9M7.5 3.5v9M9.5 3.5v9M11.5 3.5v9M13.5 3.5v9" /></svg>;
  if (type === 'qr') return <svg {...props}><rect x="2.5" y="2.5" width="4.5" height="4.5" /><rect x="9" y="2.5" width="4.5" height="4.5" /><rect x="2.5" y="9" width="4.5" height="4.5" /><path d="M9.5 9.5h2v2h-2zM12 12h1.5v1.5H12zM9 12.5h1.5" /></svg>;
  if (type === 'logo' || type === 'cert') return <svg {...props}><circle cx="8" cy="8" r="5.5" /><path d="M5.5 8.2L7.2 9.8 10.7 6.3" /></svg>;
  if (type === 'image' || type === 'productImage') return <svg {...props}><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><circle cx="6" cy="6.2" r="1" /><path d="M3.2 11.5l3-3 2 1.8 2.2-2.2 2.4 3.4" /></svg>;
  if (type === 'date') return <svg {...props}><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M5.5 2v2.5M10.5 2v2.5M2.5 6.5h11" /></svg>;
  if (type === 'country') return <svg {...props}><circle cx="8" cy="8" r="5.5" /><path d="M2.5 8h11M8 2.5c1.8 1.8 1.8 9.2 0 11M8 2.5c-1.8 1.8-1.8 9.2 0 11" /></svg>;
  return <svg {...props}><rect x="2.5" y="3.5" width="7" height="7" rx="1" /><circle cx="10.5" cy="9.5" r="3" /></svg>;
}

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
    brandId: template.brandId ?? null,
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
function TemplateCard({ item, brand = null, onOpen, onDuplicate, onDelete }) {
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
        <div className="label-template-card__head">
          <h3 className="card__title">{item.name}</h3>
          <span
            className={`label-brand-pill${brand ? ' is-brand' : ''}`}
            style={brand?.color ? { '--brand-color': brand.color } : undefined}
          >
            {brand ? brand.name : 'All brands'}
          </span>
        </div>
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
function ImageResolutionHint({ element, sample, sampleBrand = null }) {
  const [naturalWidth, setNaturalWidth] = useState(0);
  const rel = element.type === 'productImage'
    ? sample?.mainImagePath
    : element.type === 'logo'
      ? (element.src || sampleBrand?.icon)
      : element.type === 'cert'
        ? (element.src || sampleBrand?.labelMeta?.certBadge)
        : element.src;
  const stamp = element.type === 'productImage'
    ? (sample?.contentHash || sample?.updatedAt)
    : ((element.type === 'logo' || element.type === 'cert') && !element.src)
      ? sampleBrand?.updatedAt
      : null;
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
          This image is {naturalWidth} px wide — about {Math.round(dpi)} dpi at {roundMm(element.width)} mm.
          It will print soft; {needed} px would be sharp.
        </p>
      ) : null}
    </>
  );
}

function CanvasOverviewPanel({ draft, brands = [], change, changeCanvas, onAddElement }) {
  const [shapesOpen, setShapesOpen] = useState(false);
  const matchedPreset = LABEL_SIZE_PRESETS.find((p) => p.widthMm === Number(draft.widthMm) && p.heightMm === Number(draft.heightMm))?.id || '';

  return (
    <div className="ovl-inspector">
      <LabelSection title="Add element">
        <div className="ovl-add-grid">
          {TYPES.map(([type, label]) => (type === 'shape' ? (
            <button
              key="shape"
              type="button"
              className={`ovl-add-tile${shapesOpen ? ' is-active' : ''}`}
              onClick={() => setShapesOpen((v) => !v)}
              title="Add rectangle, rounded box, ellipse, line, or divider"
            >
              <ToolTileIcon type="shape" />
              <span>Shapes</span>
            </button>
          ) : (
            <button
              key={type}
              type="button"
              className="ovl-add-tile"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-mskh-label-element', type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAddElement(type)}
              title={`Click to add, or drag onto the label — ${label}`}
            >
              <ToolTileIcon type={type} />
              <span>{label}</span>
            </button>
          )))}
        </div>
        {shapesOpen ? (
          <div className="ld-shape-chips">
            {SHAPES.map(([type, label, preset]) => (
              <button
                key={label}
                type="button"
                className="ld-shape-chip"
                onClick={() => { onAddElement(type, undefined, undefined, preset); setShapesOpen(false); }}
              >
                + {label}
              </button>
            ))}
          </div>
        ) : null}
      </LabelSection>

      <LabelSection title="Label setup">
        {brands.length ? (
          <label>
            Brand scope
            <Select aria-label="Template brand scope" value={draft.brandId || ''} onChange={(e) => change({ brandId: e.target.value || null })}>
              <option value="">All brands (brand-aware)</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
            </Select>
          </label>
        ) : null}
        <label>
          Size preset
          <Select
            value={matchedPreset}
            onChange={(e) => {
              const found = LABEL_SIZE_PRESETS.find((p) => p.id === e.target.value);
              if (found) change({ widthMm: found.widthMm, heightMm: found.heightMm });
            }}
          >
            <option value="">{`${roundMm(draft.widthMm)} × ${roundMm(draft.heightMm)} mm (Custom)`}</option>
            {LABEL_SIZE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </label>
        <div className="inspector-grid">
          <label>
            Bleed (mm)
            <NumberField aria-label="Bleed (mm)" min={0} max={20} step="0.5" value={Number(draft.canvas?.bleedMm) || ''} placeholder="Off" onCommit={(v) => changeCanvas({ bleedMm: v })} />
          </label>
          <label>
            Safe area (mm)
            <NumberField aria-label="Safe area (mm)" min={0} max={20} step="0.5" value={Number(draft.canvas?.safeAreaMm) || ''} placeholder="Off" onCommit={(v) => changeCanvas({ safeAreaMm: v })} />
          </label>
        </div>
        <LabelColorField
          label="Background"
          value={draft.backgroundColor}
          fallback="#ffffff"
          onChange={(backgroundColor) => change({ backgroundColor })}
          showSwatches
        />
      </LabelSection>

      <LabelSection title="Quick tips">
        <p className="ld-inspector-note">
          Drag tiles onto the label or click to place. Drag from a ruler to add guides (double-click to remove). Hold Shift while resizing to unlock aspect ratio, or Alt + Arrow to nudge 10 mm.
        </p>
      </LabelSection>
    </div>
  );
}

function Inspector({
  element, selectionCount = 0, selectionElements = [], priceGroups = [], sample, sampleBrand = null,
  onChange, onChangeShared, onFieldFocus, onRemove, onPickImage, onDuplicate, onLayer,
  onGroup, onUngroup, onRotate, onAlign, onDistribute,
}) {
  if (!element && selectionCount > 1) {
    const sel = Array.isArray(selectionElements) ? selectionElements : [];
    const textLike = sel.length > 0 && sel.every((el) => !NON_TEXT_TYPES.includes(el.type));
    const common = (key) => {
      const values = new Set(sel.map((el) => (key === 'rotation' ? Number(el.rotation) || 0 : el[key])));
      return values.size === 1 ? [...values][0] : undefined;
    };
    return (
      <div className="ovl-inspector">
        <div className="ovl-inspector__head">
          <div className="ovl-inspector__type">{selectionCount} elements</div>
          <div className="ovl-inspector__head-actions">
            <button type="button" className="ws-icon-btn" onClick={onDuplicate} title="Duplicate selection (⌘D)" aria-label="Duplicate selection">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" /><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
              </svg>
            </button>
            <button type="button" className="ws-icon-btn ws-icon-btn--danger" onClick={onRemove} title="Delete selection" aria-label="Delete selection">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
              </svg>
            </button>
          </div>
        </div>

        <LabelSection title="Align & distribute">
          <div className="ovl-align-row" role="group" aria-label="Align selection">
            {ALIGN_MODES.map(([mode, label]) => (
              <AlignIconBtn
                key={mode}
                mode={mode}
                title={`Align ${label.toLowerCase()} (Shift-click aligns to label)`}
                onClick={(e) => onAlign(mode, e.shiftKey)}
              />
            ))}
          </div>
          <div className="inspector-actions">
            <Button size="sm" variant="ghost" disabled={selectionCount < 3} onClick={() => onDistribute('x')}>Spread horizontally</Button>
            <Button size="sm" variant="ghost" disabled={selectionCount < 3} onClick={() => onDistribute('y')}>Spread vertically</Button>
          </div>
          <div className="inspector-actions">
            <Button size="sm" variant="ghost" onClick={onGroup}>Group</Button>
            <Button size="sm" variant="ghost" onClick={onUngroup}>Ungroup</Button>
            <Button size="sm" variant="ghost" onClick={() => onRotate(90)}>Rotate 90°</Button>
            <Button size="sm" variant="ghost" onClick={() => onLayer(1)}>Front</Button>
            <Button size="sm" variant="ghost" onClick={() => onLayer(-1)}>Back</Button>
          </div>
        </LabelSection>

        <LabelSection title="Shared properties">
          <p className="ld-inspector-note">Edits apply to all selected elements; blank boxes hold mixed values.</p>
          <div className="inspector-grid">
            <label>Rotation<NumberField min={-180} max={180} value={common('rotation') ?? ''} placeholder="Mixed" onCommit={(v) => onChangeShared({ rotation: v }, 'rotation')} /></label>
            {textLike ? <label>Font size<NumberField min={1} max={200} step="0.5" value={common('fontSize') ?? ''} placeholder="Mixed" onCommit={(v) => onChangeShared({ fontSize: v }, 'fontSize')} /></label> : null}
          </div>
          {textLike ? (
            <>
              <LabelColorField label="Color" value={sel[0]?.color || '#111827'} onChange={(c) => onChangeShared({ color: c }, 'color')} showSwatches />
              <div className="inspector-grid">
                <label>Align<Select value={common('align') || 'left'} onChange={(e) => onChangeShared({ align: e.target.value }, 'align')}><option>left</option><option>center</option><option>right</option></Select></label>
                <label>Weight<Select value={String(common('fontWeight') || 400)} onChange={(e) => onChangeShared({ fontWeight: Number(e.target.value) }, 'fontWeight')}><option value="400">Regular</option><option value="600">Semibold</option><option value="700">Bold</option><option value="800">Heavy</option></Select></label>
              </div>
              <label>Vertical align<Select value={common('verticalAlign') || 'center'} onChange={(e) => onChangeShared({ verticalAlign: e.target.value }, 'verticalAlign')}><option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option></Select></label>
            </>
          ) : null}
        </LabelSection>
      </div>
    );
  }
  if (!element) return null;

  const set = (key, value, id = element.id) => onChange({ [key]: value }, key, id);
  const rotDeg = Math.round(Number(element.rotation) || 0);
  const opacityPct = Math.round((element.opacity ?? 1) * 100);
  const isImage = IMAGE_TYPES.includes(element.type);
  const isText = !NON_TEXT_TYPES.includes(element.type);
  const isPriceField = /^(priceRetail|priceWholesale|price\.)/.test(element.field || '');
  const isSquareable = isImage || element.type === 'qr';
  const isSquare = Math.abs((Number(element.width) || 0) - (Number(element.height) || 0)) < 0.05;
  const resolvedImageRel = element.type === 'productImage'
    ? sample?.mainImagePath
    : element.type === 'logo'
      ? (element.src || sampleBrand?.icon)
      : element.type === 'cert'
        ? (element.src || sampleBrand?.labelMeta?.certBadge)
        : element.src;
  const resolvedImageStamp = element.type === 'productImage'
    ? (sample?.contentHash || sample?.updatedAt)
    : ((element.type === 'logo' || element.type === 'cert') && !element.src)
      ? sampleBrand?.updatedAt
      : null;
  const resolvedImageSrc = resolvedImageRel ? appImageSrc(resolvedImageRel, resolvedImageStamp) : '';
  const imageFileName = element.src
    ? String(element.src).split('/').pop()
    : element.type === 'logo'
      ? (sampleBrand?.name ? `${sampleBrand.name} (auto brand logo)` : 'Auto from product brand')
      : element.type === 'cert'
        ? (sampleBrand?.labelMeta?.certBadge ? `${sampleBrand?.name || 'Brand'} (auto cert badge)` : 'Auto or uploaded cert badge')
        : element.type === 'productImage'
          ? (sample?.name ? `${sample.name} (product photo)` : 'Auto product photo')
          : 'No image chosen';

  return (
    <div className="ovl-inspector" onFocusCapture={onFieldFocus}>
      <div className="ovl-inspector__head">
        <div className="ovl-inspector__type">{TYPE_LABELS[element.type] || element.type}</div>
        <div className="ovl-inspector__head-actions">
          <button
            type="button"
            className={`ws-icon-btn${element.visible === false ? ' is-active' : ''}`}
            onClick={() => set('visible', element.visible === false)}
            title={element.visible === false ? 'Show element (currently hidden)' : 'Hide element'}
            aria-label={element.visible === false ? 'Show element' : 'Hide element'}
            aria-pressed={element.visible === false}
          >
            {element.visible === false ? <EyeOffIcon /> : <EyeIcon />}
          </button>
          <button
            type="button"
            className={`ws-icon-btn${element.locked === true ? ' is-active' : ''}`}
            onClick={() => set('locked', !element.locked)}
            title={element.locked === true ? 'Unlock element' : 'Lock element'}
            aria-label={element.locked === true ? 'Unlock element' : 'Lock element'}
            aria-pressed={element.locked === true}
          >
            {element.locked === true ? <LockIcon /> : <UnlockIcon />}
          </button>
          <button type="button" className="ws-icon-btn" onClick={onDuplicate} title="Duplicate (⌘D)" aria-label="Duplicate element">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" /><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
            </svg>
          </button>
          <button type="button" className="ws-icon-btn ws-icon-btn--danger" onClick={onRemove} title="Remove element" aria-label="Remove element">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </svg>
          </button>
        </div>
      </div>

      <LabelSection title="Position & size">
        <div className="ovl-align-row" role="group" aria-label="Align to label edges">
          {ALIGN_MODES.map(([mode, label]) => (
            <AlignIconBtn
              key={mode}
              mode={mode}
              title={`Align ${label.toLowerCase()} inside label`}
              onClick={() => onAlign(mode, true)}
            />
          ))}
        </div>
        <div className="inspector-grid">
          <label>X (mm)<NumberField step="0.1" value={roundMm(element.x)} target={element.id} onCommit={(v, id) => set('x', v, id)} /></label>
          <label>Y (mm)<NumberField step="0.1" value={roundMm(element.y)} target={element.id} onCommit={(v, id) => set('y', v, id)} /></label>
          <label>Width (mm)<NumberField step="0.1" min={0.5} value={roundMm(element.width)} target={element.id} onCommit={(v, id) => onChange(aspectPatch(element, { width: v }), 'width', id)} /></label>
          <label>Height (mm)<NumberField step="0.1" min={0.5} value={roundMm(element.height)} target={element.id} onCommit={(v, id) => onChange(aspectPatch(element, { height: v }), 'height', id)} /></label>
        </div>
        {['productImage', 'logo', 'image', 'cert', 'qr'].includes(element.type) ? (
          <div className="ld-inline-actions">
            <label className="ld-aspect-lock"><input type="checkbox" checked={aspectLockedFor(element)} onChange={(e) => set('lockAspect', e.target.checked)} /> Lock aspect ratio</label>
            {isSquareable && !isSquare ? (
              <Button size="sm" variant="ghost" onClick={() => set('height', roundMm(element.width))} title="Match height to width">1:1 square</Button>
            ) : null}
          </div>
        ) : null}
        <div className="ld-rot-control">
          <div className="ld-rot-head">
            <span>Rotation (°)</span>
            <div className="ld-rot-actions">
              <NumberField min={-180} max={180} value={rotDeg} target={element.id} onCommit={(v, id) => set('rotation', v, id)} />
              <button type="button" className="ws-icon-btn" onClick={() => set('rotation', rotateBy(element.rotation, -90))} title="Rotate -90°" aria-label="Rotate -90°">⟲</button>
              <button type="button" className="ws-icon-btn" onClick={() => set('rotation', rotateBy(element.rotation, 90))} title="Rotate +90°" aria-label="Rotate +90°">⟳</button>
              <button type="button" className="ws-icon-btn" disabled={rotDeg === 0} onClick={() => set('rotation', 0)} title="Reset rotation to 0°" aria-label="Reset rotation">↺</button>
            </div>
          </div>
          <input
            type="range"
            className="ld-rot-range"
            aria-label="Rotation slider"
            min={-180}
            max={180}
            value={rotDeg}
            onChange={(ev) => set('rotation', Number(ev.target.value))}
          />
        </div>
        <SliderField
          label="Opacity"
          value={opacityPct}
          min={5}
          max={100}
          suffix="%"
          onChange={(v) => set('opacity', Math.max(0.05, Math.min(1, v / 100)))}
        />
        {isImage ? (
          <div className="ovl-opacity-presets" role="group" aria-label="Quick opacity presets">
            {[25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                className={`ovl-opacity-chip${opacityPct === pct ? ' is-active' : ''}`}
                onClick={() => set('opacity', pct / 100)}
              >
                {pct}%
              </button>
            ))}
          </div>
        ) : null}
      </LabelSection>

      {isImage ? (
        <LabelSection title={element.type === 'logo' ? 'Brand & custom logo' : 'Image source'}>
          {element.type === 'logo' ? (
            <label>
              Logo source
              <Select
                value={element.src ? 'custom' : 'auto'}
                onChange={(e) => {
                  if (e.target.value === 'auto') set('src', '');
                  else if (!element.src) void onPickImage();
                }}
              >
                <option value="auto">Product brand logo (automatic)</option>
                <option value="custom">Custom uploaded logo / watermark</option>
              </Select>
            </label>
          ) : null}
          <div className="ovl-asset-preview">
            {resolvedImageSrc ? (
              <img className="ovl-asset-preview__thumb" src={resolvedImageSrc} alt={imageFileName} />
            ) : (
              <div className="ovl-asset-preview__placeholder">No image</div>
            )}
            <div className="ovl-asset-preview__meta">
              <strong title={imageFileName}>{imageFileName}</strong>
              <div className="ovl-asset-preview__actions">
                {element.type !== 'productImage' ? (
                  <Button size="sm" variant="ghost" onClick={onPickImage}>{element.src ? 'Replace…' : 'Upload…'}</Button>
                ) : null}
                {element.src ? (
                  <Button size="sm" variant="ghost" onClick={() => set('src', '')} title="Clear uploaded image">Clear</Button>
                ) : null}
              </div>
            </div>
          </div>
          <label>
            Image fit
            <Select value={element.fit || 'contain'} onChange={(e) => set('fit', e.target.value)}>
              {FIT_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </label>
          <ImageResolutionHint element={element} sample={sample} sampleBrand={sampleBrand} />
        </LabelSection>
      ) : null}

      {!['rect', 'colorbar', 'divider', 'ellipse', 'line', 'productImage', 'logo', 'image', 'cert'].includes(element.type) ? (
        <LabelSection title="Content & data">
          <label>Product field<Select value={element.field || 'name'} onChange={(e) => set('field', e.target.value)}>{fieldOptions(priceGroups).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
          <label>Manual text<Input value={element.manualValue || ''} placeholder="Uses product field when empty" onChange={(e) => set('manualValue', e.target.value)} /></label>
          {isText ? (
            <div className="inspector-grid">
              <label>Prefix<Input value={element.prefix || ''} placeholder="e.g. $" onChange={(e) => set('prefix', e.target.value)} /></label>
              <label>Suffix<Input value={element.suffix || ''} placeholder="e.g. USD" onChange={(e) => set('suffix', e.target.value)} /></label>
            </div>
          ) : null}
          {isText && isPriceField && !element.manualValue ? (
            <p className="ld-inspector-note">Prices print as a plain number, like 1,234.50. Put currency in Prefix or Suffix.</p>
          ) : null}
          {isPriceField ? (
            <div className="inspector-grid">
              <label>Decimals<Select value={element.numberDecimals ?? 'auto'} onChange={(e) => set('numberDecimals', e.target.value === 'auto' ? undefined : Number(e.target.value))}><option value="auto">Auto</option><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></Select></label>
              <label className="ld-check"><input type="checkbox" checked={element.numberThousands !== false} onChange={(e) => set('numberThousands', e.target.checked)} /> Thousands separator</label>
            </div>
          ) : null}
          {element.type === 'date' ? (
            <label>Date format<Select value={element.dateFormat || 'iso'} onChange={(e) => set('dateFormat', e.target.value)}><option value="iso">2026-12-01</option><option value="dmy">01/12/2026</option><option value="mdy">12/01/2026</option></Select></label>
          ) : null}
        </LabelSection>
      ) : null}

      {isText ? (
        <LabelSection title="Typography">
          <label>Font family<FontFamilyPicker value={element.fontFamily || ''} onChange={(v) => set('fontFamily', v)} /></label>
          <div className="inspector-grid">
            <label>Font size (pt)<NumberField live min={1} max={200} step="0.5" value={element.fontSize || 10} target={element.id} onCommit={(v, id) => set('fontSize', v, id)} /></label>
            <label>Weight<Select value={element.fontWeight || 400} onChange={(e) => set('fontWeight', Number(e.target.value))}><option value="400">Regular</option><option value="600">Semibold</option><option value="700">Bold</option><option value="800">Heavy</option></Select></label>
            <label>Align<Select value={element.align || 'left'} onChange={(e) => set('align', e.target.value)}><option>left</option><option>center</option><option>right</option></Select></label>
            <label>Vertical align<Select value={element.verticalAlign || 'center'} onChange={(e) => set('verticalAlign', e.target.value)}><option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option></Select></label>
          </div>
          <LabelColorField label="Color" value={element.color} fallback="#111827" onChange={(v) => set('color', v)} showSwatches />
          <div className="ld-check-row">
            <label className="ld-check"><input type="checkbox" checked={!!element.italic} onChange={(e) => set('italic', e.target.checked)} /> Italic</label>
            <label className="ld-check"><input type="checkbox" checked={!!element.underline} onChange={(e) => set('underline', e.target.checked)} /> Underline</label>
            <label className="ld-check"><input type="checkbox" checked={!!element.shrinkToFit} onChange={(e) => set('shrinkToFit', e.target.checked)} /> Shrink to fit</label>
          </div>
          <details className="ld-adv-section">
            <summary>Spacing &amp; text outline</summary>
            <div className="ld-adv-section__body">
              <div className="inspector-grid">
                <label>Letter spacing<NumberField min={0} max={20} step="0.1" value={Number(element.letterSpacing) || 0} target={element.id} onCommit={(v, id) => set('letterSpacing', v, id)} /></label>
                <label>Line height<NumberField min={0.8} max={3} step="0.05" value={Number(element.lineHeight) || ''} placeholder="Auto" target={element.id} onCommit={(v, id) => set('lineHeight', v, id)} /></label>
                <label>Outline width<NumberField min={0} max={10} step="0.1" value={Number(element.outlineWidth) || 0} target={element.id} onCommit={(v, id) => set('outlineWidth', v, id)} /></label>
                <LabelColorField label="Outline color" value={element.outlineColor} fallback="#000000" onChange={(v) => set('outlineColor', v)} />
              </div>
            </div>
          </details>
        </LabelSection>
      ) : null}

      {SHAPE_INSPECTED.includes(element.type) ? (
        <LabelSection title="Shape style">
          {!isLineType(element.type) ? (
            <>
              <div className="ld-check-row">
                <label className="ld-check"><input type="checkbox" checked={!!element.brandAccent} onChange={(e) => set('brandAccent', e.target.checked)} /> Use brand accent color &amp; strip rule</label>
              </div>
              {element.brandAccent ? (
                <label>
                  Show for brand setting
                  <Select value={element.brandAccentPosition || 'any'} onChange={(e) => set('brandAccentPosition', e.target.value)}>
                    <option value="any">When top or bottom strip is enabled</option>
                    <option value="top">Top strip brands only</option>
                    <option value="bottom">Bottom strip brands only</option>
                  </Select>
                </label>
              ) : null}
              <LabelColorField label="Fill color" value={shapeProps(element).fill} fallback="#eef2ff" onChange={(v) => set('fill', v)} showSwatches />
              <SliderField
                label="Fill opacity"
                value={Math.round(shapeProps(element).fillOpacity * 100)}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => set('fillOpacity', Math.max(0, Math.min(1, v / 100)))}
              />
            </>
          ) : null}
          <div className="inspector-grid">
            <LabelColorField label="Line color" value={shapeProps(element).strokeColor} fallback="#111827" onChange={(v) => set('strokeColor', v)} />
            <label>Line thickness<NumberField min={0} max={20} step="0.5" value={shapeProps(element).strokeWidth} target={element.id} onCommit={(v, id) => set('strokeWidth', v, id)} /></label>
          </div>
          {element.type === 'rect' || element.type === 'colorbar' ? (
            <label>Corner radius<NumberField min={0} max={40} step="1" value={Number(element.radius) || 0} target={element.id} onCommit={(v, id) => set('radius', v, id)} /></label>
          ) : null}
        </LabelSection>
      ) : null}

      {element.type === 'barcode' ? (
        <LabelSection title="Barcode options">
          <label>Format<Select value={element.format || 'code128'} onChange={(e) => set('format', e.target.value)}><option value="code128">Code 128</option><option value="ean13">EAN-13</option><option value="upca">UPC-A</option><option value="code39">Code 39</option></Select></label>
          <div className="ld-check-row">
            <label className="ld-check"><input type="checkbox" checked={element.showText !== false} onChange={(e) => set('showText', e.target.checked)} /> Show number below barcode</label>
          </div>
          {element.showText !== false ? (
            <div className="inspector-grid">
              <label>Number size<NumberField min={4} max={40} step="1" placeholder="Auto" value={element.barcodeTextSize ?? ''} target={element.id} onCommit={(v, id) => set('barcodeTextSize', v, id)} /></label>
              <label>Number position<Select value={element.barcodeTextAlign || 'center'} onChange={(e) => set('barcodeTextAlign', e.target.value)}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></Select></label>
            </div>
          ) : null}
          <label>Quiet zone (px)<NumberField min={0} max={60} step="1" value={Number(element.quietZone) || 0} target={element.id} onCommit={(v, id) => set('quietZone', v, id)} /></label>
        </LabelSection>
      ) : null}

      {element.type === 'qr' ? (
        <LabelSection title="QR code options">
          <div className="inspector-grid">
            <label>Error correction<Select value={element.qrEclevel || 'M'} onChange={(e) => set('qrEclevel', e.target.value)}><option value="L">L — 7%</option><option value="M">M — 15%</option><option value="Q">Q — 25%</option><option value="H">H — 30%</option></Select></label>
            <label>Module size<NumberField min={1} max={20} step="1" value={Number(element.qrScale) || 4} target={element.id} onCommit={(v, id) => set('qrScale', v, id)} /></label>
          </div>
          <label>Margin (px)<NumberField min={0} max={60} step="1" value={Number(element.quietZone) || 0} target={element.id} onCommit={(v, id) => set('quietZone', v, id)} /></label>
        </LabelSection>
      ) : null}

      {CONTENT_TYPES.includes(element.type) ? (
        <details className="ld-adv-section">
          <summary>Conditional visibility</summary>
          <div className="ld-adv-section__body">
            <div className="ld-check-row">
              <label className="ld-check"><input type="checkbox" checked={!!element.hideWhenEmpty} onChange={(e) => set('hideWhenEmpty', e.target.checked)} /> Hide when empty</label>
            </div>
            <div className="inspector-grid">
              <label>Show only when<Select value={element.showIfField || ''} onChange={(e) => set('showIfField', e.target.value)}><option value="">Always</option>{fieldOptions(priceGroups).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
              <label>Condition<Select value={element.showIfWhen || 'present'} onChange={(e) => set('showIfWhen', e.target.value)} disabled={!element.showIfField}><option value="present">Has a value</option><option value="empty">Is empty</option></Select></label>
            </div>
          </div>
        </details>
      ) : null}
    </div>
  );
}

export function LabelTemplates() {
  const companyId = useAppStore((s) => s.activeCompanyId); const addToast = useAppStore((s) => s.addToast);
  const products = useAppStore((s) => s.allProducts ?? s.products);
  const refreshAllProducts = useAppStore((s) => s.refreshAllProducts);
  const rawBrands = useAppStore((s) => s.brands);
  const brands = useMemo(() => (Array.isArray(rawBrands) ? rawBrands : []), [rawBrands]);
  const refreshBrands = useAppStore((s) => s.refreshBrands);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const companySwitching = useAppStore((s) => s.companySwitching);
  const [renamingId, setRenamingId] = useState(null);
  const [items, setItems] = useState([]); const [editing, setEditing] = useState(null); const [draft, setDraft] = useState(null); const [selectedIds, setSelectedIds] = useState([]);
  const [saveState, setSaveState] = useState('saved'); const [savedAt, setSavedAt] = useState(null);
  const [newOpen, setNewOpen] = useState(false); const [newName, setNewName] = useState(''); const [newPresetId, setNewPresetId] = useState('70x50'); const [newBrandId, setNewBrandId] = useState('');
  const [starterOpen, setStarterOpen] = useState(false); const [starters, setStarters] = useState([]); const [starterBrandId, setStarterBrandId] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const pendingLabelTemplateId = useAppStore((s) => s.pendingLabelTemplateId);
  const clearPendingLabelTemplate = useAppStore((s) => s.clearPendingLabelTemplate);
  const timer = useRef(null);
  const [zoom, setZoom] = useState('fit');
  const [sampleId, setSampleId] = useState('');
  const [snap, setSnap] = useState(true);
  const history = useDesignerHistory();
  const productList = Array.isArray(products) ? products : [];
  const sample = productList.find((p) => p.id === sampleId) || productList[0];
  const sampleBrand = (Array.isArray(brands) ? brands : []).find((b) => b.id === sample?.brandId) || null;
  const selected = selectedIds.length === 1 ? (draft?.elements?.find((x) => x.id === selectedIds[0]) || null) : null;
  const companies = useAppStore((s) => s.companies);
  const priceGroups = useMemo(
    () => (companies ?? []).find((c) => c.id === companyId)?.priceGroups ?? [],
    [companies, companyId],
  );
  useEffect(() => {
    if (companyId && !(Array.isArray(products) && products.length)) refreshAllProducts?.();
    if (companyId && !(Array.isArray(brands) && brands.length)) refreshBrands?.();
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
  async function createTemplate() {
    try {
      const preset = LABEL_SIZE_PRESETS.find((p) => p.id === newPresetId) || { widthMm: 70, heightMm: 50 };
      const row = await window.api.labels.createTemplate({
        companyId,
        brandId: newBrandId || null,
        name: newName || 'Untitled label',
        widthMm: preset.widthMm,
        heightMm: preset.heightMm,
        backgroundColor: '#ffffff',
        elements: [],
      });
      editorGeneration.current += 1; saveQueue.current = null; latest.current = row; acknowledgedRevision.current = row.updatedAt; dirty.current = false;
      setItems((x) => [row, ...x]); setDraft(row); setEditing(row.id); setSelectedIds([]); history.reset();
      setNewOpen(false); setNewName(''); setNewBrandId('');
    } catch (e) { addToast(e.message, 'error'); }
  }
  async function openStarterGallery() {
    setStarterOpen(true);
    try {
      const list = await window.api.labels.listStarters();
      setStarters(Array.isArray(list) ? list : []);
    } catch (e) { addToast(e.message, 'error'); }
  }
  async function addFromStarter(starterId) {
    try {
      const created = await window.api.labels.createFromStarter(companyId, starterId, starterBrandId || null);
      await load();
      setStarterOpen(false);
      if (Array.isArray(created)) {
        addToast(created.length ? `Added ${created.length} built-in starter template${created.length === 1 ? '' : 's'}.` : 'All 5 starter sizes already exist in this company.', 'success');
      } else if (created?.id) {
        addToast(`Added "${created.name}"`, 'success');
        void open(created);
      }
    } catch (e) { addToast(e.message, 'error'); }
  }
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
  const openRef = useRef(null);
  openRef.current = open;
  useEffect(() => {
    if (!pendingLabelTemplateId || !items.length) return;
    const target = items.find((row) => row.id === pendingLabelTemplateId);
    if (!target) return;
    clearPendingLabelTemplate?.();
    void openRef.current?.(target);
  }, [pendingLabelTemplateId, items, clearPendingLabelTemplate]);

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
  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const visibleTemplates = useMemo(() => {
    if (!brandFilter) return items;
    if (brandFilter === '__shared') return items.filter((t) => !t.brandId);
    return items.filter((t) => t.brandId === brandFilter || !t.brandId);
  }, [items, brandFilter]);
  if (editing && draft) {
    const matchedPreset = LABEL_SIZE_PRESETS.find((p) => p.widthMm === Number(draft.widthMm) && p.heightMm === Number(draft.heightMm))?.id || '';
    const hasSelection = selectedIds.length > 0;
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
                  <ProductCombobox
                    products={productList}
                    value={sample?.id || ''}
                    onChange={(id) => setSampleId(id || '')}
                    allowClear={false}
                    ariaLabel="Preview with product"
                  />
                </div>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  if (await saveNow()) setActiveModule('labelgenerate');
                }}
              >
                Print labels →
              </Button>
            </>
          )}
        />

        <div className="ld-subbar">
          <div className="ld-subbar__name">
            <Input aria-label="Template name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </div>
          <div className="ld-subbar__dims">
            <Select
              aria-label="Label size preset"
              value={matchedPreset}
              onChange={(e) => {
                const found = LABEL_SIZE_PRESETS.find((p) => p.id === e.target.value);
                if (found) change({ widthMm: found.widthMm, heightMm: found.heightMm });
              }}
            >
              <option value="">Custom</option>
              {LABEL_SIZE_PRESETS.map((p) => <option key={p.id} value={p.id}>{`${p.widthMm}×${p.heightMm} mm`}</option>)}
            </Select>
            <NumberField aria-label="Label width (mm)" min={5} max={500} step="0.5" value={draft.widthMm} onCommit={(v) => change({ widthMm: v })} />
            <span>×</span>
            <NumberField aria-label="Label height (mm)" min={5} max={500} step="0.5" value={draft.heightMm} onCommit={(v) => change({ heightMm: v })} />
            <span>mm</span>
            {brands.length ? (
              <Select aria-label="Template brand scope" value={draft.brandId || ''} onChange={(e) => change({ brandId: e.target.value || null })} title="Restrict this layout to one brand, or leave on All brands so it adapts automatically">
                <option value="">All brands</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            ) : null}
            <Input type="color" aria-label="Label background colour" title="Label background colour" value={normalizeHexColor(draft.backgroundColor, '#ffffff')} onChange={(e) => change({ backgroundColor: e.target.value })} />
          </div>
          <div className="ld-subbar__right">
            <label className="ld-subbar__grid" title="Grid spacing — dragging and arrow keys snap to this step">
              <span>Grid</span>
              <Select aria-label="Grid step" value={String(Number(draft.canvas?.gridMm) || 1)} onChange={(e) => changeCanvas({ gridMm: Number(e.target.value) })}>
                <option value="0.5">0.5 mm</option>
                <option value="1">1 mm</option>
                <option value="2">2 mm</option>
                <option value="5">5 mm</option>
                <option value="10">10 mm</option>
              </Select>
            </label>
            {(draft.canvas?.guides || []).length ? (
              <Button size="sm" variant="ghost" onClick={() => changeCanvas({ guides: [] })} title="Remove all ruler guides">Clear guides</Button>
            ) : null}
          </div>
        </div>

        <div className="ld-studio-body">
          <aside className="ld-left-panel">
            <div className="ovl-panel__header">
              {hasSelection ? (
                <button type="button" className="ovl-panel__back-btn" onClick={() => setSelectedIds([])}>
                  ‹ Canvas &amp; Add
                </button>
              ) : (
                <span className="ovl-panel__title">Canvas &amp; Add</span>
              )}
              <div className="ld-panel-tools" role="group" aria-label="History and actions">
                <button type="button" className="ws-icon-btn" onClick={undo} disabled={!history.canUndo} title="Undo (⌘Z)" aria-label="Undo">
                  <UndoIcon />
                </button>
                <button type="button" className="ws-icon-btn" onClick={redo} disabled={!history.canRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
                  <UndoIcon redo />
                </button>
                <button type="button" className="ws-icon-btn" onClick={() => duplicateElement()} disabled={!hasSelection} title="Duplicate selected (⌘D)" aria-label="Duplicate selected">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                    <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" /><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
                  </svg>
                </button>
              </div>
            </div>

            {hasSelection ? (
              <div className="ovl-panel__quick-add">
                <Select
                  aria-label="Add element"
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    if (val.startsWith('shape:')) {
                      const idx = Number(val.slice(6));
                      const [t, , preset] = SHAPES[idx] || [];
                      if (t) addElementAt(t, undefined, undefined, preset);
                    } else {
                      addElementAt(val);
                    }
                  }}
                >
                  <option value="">+ Add element…</option>
                  <optgroup label="Fields &amp; Text">
                    <option value="text">+ Text</option>
                    <option value="sku">+ SKU</option>
                    <option value="price">+ Price</option>
                    <option value="date">+ Date</option>
                    <option value="country">+ Country</option>
                  </optgroup>
                  <optgroup label="Media &amp; Codes">
                    <option value="logo">+ Brand logo</option>
                    <option value="image">+ Custom image</option>
                    <option value="productImage">+ Product photo</option>
                    <option value="cert">+ Cert badge</option>
                    <option value="barcode">+ Barcode</option>
                    <option value="qr">+ QR code</option>
                  </optgroup>
                  <optgroup label="Shapes">
                    {SHAPES.map(([, label], idx) => (
                      <option key={label} value={`shape:${idx}`}>{`+ ${label}`}</option>
                    ))}
                  </optgroup>
                </Select>
              </div>
            ) : null}

            {!hasSelection ? (
              <CanvasOverviewPanel
                draft={draft}
                brands={brands}
                change={change}
                changeCanvas={changeCanvas}
                onAddElement={addElementAt}
              />
            ) : (
              <Inspector
                element={selected}
                selectionCount={selectedIds.length}
                selectionElements={selectedIds.length > 1 ? draft.elements.filter((el) => selectedIds.includes(el.id)) : []}
                priceGroups={priceGroups}
                sample={sample}
                sampleBrand={sampleBrand}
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
                onAlign={alignSelection}
                onDistribute={distributeSelection}
              />
            )}
          </aside>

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
            sampleBrand={sampleBrand}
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
      </section>
    );
  }
  const duplicate = async (item) => { try { const row = await window.api.labels.duplicateTemplate(item.id); setItems((x) => [row, ...x]); } catch (e) { addToast(e.message, 'error'); } };
  const remove = async (item) => { if (!(await confirm({ title: `Delete “${item.name}”?`, message: 'This cannot be undone.', danger: true }))) return; try { await window.api.labels.deleteTemplate(item.id); load(); } catch (e) { addToast(e.message, 'error'); } };
  /* UI pass, 2026-10: the "Print-ready labels" intro banner and its "Autosave
   * on" chip are gone; what they said lives in the subtitle. */
  return <section className="page">
    <PageHeader
      title="Label Templates"
      subtitle="Design once with live product and brand fields, then generate or print from Product Library. Changes save automatically."
      actions={(
        <>
          {brands.length ? (
            <Select aria-label="Filter templates by brand" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <option value="">All templates</option>
              <option value="__shared">Shared (all brands)</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name} + shared</option>)}
            </Select>
          ) : null}
          <Button onClick={openStarterGallery}>+ Built-in sizes</Button>
          <Button variant="primary" onClick={() => setNewOpen(true)}>+ New template</Button>
        </>
      )}
    />
    {visibleTemplates.length ? (
      <div className="card-grid card-grid--compact label-template-grid">
        {visibleTemplates.map((item) => (
          <TemplateCard
            key={item.id}
            item={item}
            brand={item.brandId ? brandsById.get(item.brandId) : null}
            onOpen={() => open(item)}
            onDuplicate={() => duplicate(item)}
            onDelete={() => remove(item)}
          />
        ))}
      </div>
    ) : <EmptyState title="No label templates yet" body="Add a built-in packaging size or create a blank template to start printing labels." action={<><Button onClick={openStarterGallery}>+ Built-in sizes</Button><Button variant="primary" onClick={() => setNewOpen(true)}>+ New template</Button></>} />}

    <Modal open={newOpen} onClose={() => setNewOpen(false)} title="New label template" footer={<><Button onClick={() => setNewOpen(false)}>Cancel</Button><Button variant="primary" onClick={createTemplate}>Create template</Button></>}>
      <div className="form-grid">
        <label className="field field--full"><span className="field__label">Template name</span><Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); void createTemplate(); } }} placeholder="e.g. Packaging sticker (70×50 mm)" /></label>
        <label className="field">
          <span className="field__label">Label size</span>
          <Select value={newPresetId} onChange={(e) => setNewPresetId(e.target.value)}>
            {LABEL_SIZE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </label>
        {brands.length ? (
          <label className="field">
            <span className="field__label">Brand scope</span>
            <Select value={newBrandId} onChange={(e) => setNewBrandId(e.target.value)}>
              <option value="">All brands (brand-aware)</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
            </Select>
          </label>
        ) : null}
      </div>
    </Modal>

    <Modal
      open={starterOpen}
      onClose={() => setStarterOpen(false)}
      size="lg"
      title="Built-in packaging label templates"
      footer={(
        <>
          <Button onClick={() => addFromStarter('all')}>Add any missing sizes</Button>
          <div style={{ flex: 1 }} />
          <Button onClick={() => setStarterOpen(false)}>Close</Button>
        </>
      )}
    >
      <div className="starter-modal">
        <div className="starter-modal__bar">
          <p className="muted">All 5 sizes adapt automatically to each product&apos;s brand logo, tagline, website QR, distributor footer, and accent strip — or assign a copy to one brand below.</p>
          {brands.length ? (
            <label className="starter-modal__brand">
              <span>Assign to brand</span>
              <Select value={starterBrandId} onChange={(e) => setStarterBrandId(e.target.value)}>
                <option value="">All brands (brand-aware)</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
              </Select>
            </label>
          ) : null}
        </div>
        <div className="starter-grid">
          {starters.map((s) => (
            <div key={s.starterId} className="starter-card">
              <div className="starter-card__top">
                <div className="starter-card__preview">
                  <span className="label-miniature" style={{ '--ratio': s.widthMm / s.heightMm, background: s.backgroundColor || '#fff' }}>
                    {(s.elements || []).slice(0, 8).map((el) => (
                      <span key={el.id} style={{ left: `${el.x / s.widthMm * 100}%`, top: `${el.y / s.heightMm * 100}%`, width: `${el.width / s.widthMm * 100}%`, height: `${el.height / s.heightMm * 100}%` }} />
                    ))}
                  </span>
                </div>
                <div className="starter-card__info">
                  <strong>{s.name}</strong>
                  <span className="muted">{s.widthMm} × {s.heightMm} mm · {(s.elements || []).length} elements</span>
                  <p>{s.description}</p>
                </div>
              </div>
              <div className="starter-card__actions">
                <Button variant="primary" size="sm" onClick={() => addFromStarter(s.starterId)}>Add template</Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  </section>;
}
