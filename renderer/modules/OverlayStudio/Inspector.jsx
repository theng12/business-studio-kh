import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ANCHORS,
  BARCODE_FORMATS,
  BARCODE_STYLES,
  IMAGE_SOURCES,
  normalizeBarcodeHex,
  priceGroupTokens,
  resolveBarcodeStyle,
  RETAIL_GUARD_FORMATS,
  TOKENS,
  TWO_D_BARCODE_FORMATS,
} from './elementDefaults.js';
import { Button, Field, Input, Select, Textarea, SliderField } from '../../components/ui.jsx';
import { FontFamilyPicker } from './FontFamilyPicker.jsx';
import { EyeIcon, EyeOffIcon, LockIcon, UnlockIcon } from './icons.jsx';
import { fillTokens } from './EditorCanvas.jsx';
import { validateBarcodeContent } from './barcodePreview.js';

const QUICK_SWATCHES = ['#FFFFFF', '#111111', '#E11D48', '#D97706', '#047857', '#2563EB'];

const InspectorTarget = createContext(null);

function NumberInput({
  value,
  onCommit,
  clamp,
  format,
  ...inputProps
}) {
  const fmt = format ?? ((n) => (n == null ? '' : String(n)));
  const [draft, setDraft] = useState(() => fmt(value));
  const dirty = useRef(false);
  const target = useContext(InspectorTarget);
  const prev = useRef({ target, commitTo: null });
  useLayoutEffect(() => {
    if (Object.is(prev.current.target, target)) return;
    if (dirty.current && prev.current.commitTo) prev.current.commitTo(draft);
    dirty.current = false;
    setDraft(fmt(value));
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { prev.current = { target, commitTo: (text) => commitText(text) }; });

  useEffect(() => {
    if (dirty.current) return;
    setDraft(fmt(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  function commit() {
    dirty.current = false;
    commitText(draft);
  }

  function commitText(text) {
    const raw = String(text ?? '').trim();
    if (raw === '' || raw === '-' || raw === '.') {
      setDraft(fmt(value));
      return;
    }
    let parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setDraft(fmt(value));
      return;
    }
    if (clamp) parsed = clamp(parsed);
    setDraft(fmt(parsed));
    if (parsed !== value) onCommit(parsed);
  }

  function handleKey(e) {
    if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
    if (e.key === 'Escape') {
      e.preventDefault();
      dirty.current = false;
      setDraft(fmt(value));
      e.currentTarget.blur();
    }
  }

  return (
    <Input
      {...inputProps}
      type="number"
      value={draft}
      onChange={(e) => { dirty.current = true; setDraft(e.target.value); }}
      onBlur={commit}
      onKeyDown={handleKey}
    />
  );
}

export function Inspector(props) {
  return (
    <InspectorTarget.Provider value={props.element?.id ?? null}>
      <InspectorBody {...props} />
    </InspectorTarget.Provider>
  );
}

function InspectorBody({
  element,
  onChange,
  onDelete,
  onAlign,
  canvasSettingsNode = null,
  priceGroups = [],
  productContext = null,
}) {
  const priceTokens = priceGroupTokens(priceGroups);
  if (!element) {
    if (canvasSettingsNode) {
      return <div className="ovl-inspector">{canvasSettingsNode}</div>;
    }
    return (
      <div className="ovl-inspector ovl-inspector--empty">
        <p className="muted">Select an element to edit its properties, or click ＋ above to add a new one.</p>
      </div>
    );
  }

  function patchEl(part) { onChange({ ...element, ...part }); }
  function patchFont(part) { onChange({ ...element, font: { ...(element.font ?? {}), ...part } }); }
  function patchBg(part)   { onChange({ ...element, bg:   { ...(element.bg   ?? {}), ...part } }); }

  const isQr = element.type === 'barcode' && (element.format ?? 'code128') === 'qrcode';
  const isSquareable = element.type === 'image' || isQr;
  const isSquare = Math.abs((element.width ?? 0) - (element.height ?? 0)) < 0.002;
  const rotDeg = Math.round(element.rotation ?? 0);

  return (
    <div className="ovl-inspector">
      <div className="ovl-inspector__head">
        <div className="ovl-inspector__type">{labelForType(element)}</div>
        <div className="ovl-inspector__head-actions">
          <button
            type="button"
            className={`ws-icon-btn${element.visible === false ? ' is-active' : ''}`}
            onClick={() => patchEl({ visible: element.visible === false })}
            title={element.visible === false ? 'Show element (currently hidden)' : 'Hide element'}
            aria-label={element.visible === false ? 'Show element' : 'Hide element'}
            aria-pressed={element.visible === false}
          >
            {element.visible === false ? <EyeOffIcon /> : <EyeIcon />}
          </button>
          <button
            type="button"
            className={`ws-icon-btn${element.locked === true ? ' is-active' : ''}`}
            onClick={() => patchEl({ locked: !(element.locked === true) })}
            title={element.locked === true ? 'Unlock element' : 'Lock element (prevents drag / resize / rotate)'}
            aria-label={element.locked === true ? 'Unlock element' : 'Lock element'}
            aria-pressed={element.locked === true}
          >
            {element.locked === true ? <LockIcon /> : <UnlockIcon />}
          </button>
          <button
            type="button"
            className="ws-icon-btn ws-icon-btn--danger"
            onClick={onDelete}
            title="Delete element"
            aria-label="Delete element"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </svg>
          </button>
        </div>
      </div>

      <Section title="Position">
        {onAlign ? (
          <div className="ovl-align-row" role="group" aria-label="Align to canvas">
            <AlignBtn mode="left" title="Align left to canvas margin" onClick={() => onAlign('left')} />
            <AlignBtn mode="centerH" title="Center horizontally" onClick={() => onAlign('centerH')} />
            <AlignBtn mode="right" title="Align right to canvas margin" onClick={() => onAlign('right')} />
            <span className="ovl-align-row__sep" aria-hidden="true" />
            <AlignBtn mode="top" title="Align top to canvas margin" onClick={() => onAlign('top')} />
            <AlignBtn mode="centerV" title="Center vertically" onClick={() => onAlign('centerV')} />
            <AlignBtn mode="bottom" title="Align bottom to canvas margin" onClick={() => onAlign('bottom')} />
          </div>
        ) : null}

        <div className="ovl-pos-row">
          <div className="ovl-pos-xy">
            <FracField label="X" value={element.x} onChange={(v) => patchEl({ x: v })} />
            <FracField label="Y" value={element.y} onChange={(v) => patchEl({ y: v })} />
          </div>
          <div className="ovl-pos-anchor">
            <span className="field__label">Anchor</span>
            <AnchorPicker value={element.anchor} onChange={(v) => patchEl({ anchor: v })} />
          </div>
        </div>

        <div className="ovl-rot-row">
          <SliderField
            label="Rotation"
            value={rotDeg}
            min={-180}
            max={180}
            suffix="°"
            onChange={(v) => patchEl({ rotation: v })}
          />
          <button
            type="button"
            className="ws-icon-btn"
            onClick={() => patchEl({ rotation: 0 })}
            title="Reset rotation to 0°"
            aria-label="Reset rotation to 0°"
            disabled={rotDeg === 0}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 7a5 5 0 1 1 1.4 3.5" />
              <path d="M3 3.5V7h3.5" />
            </svg>
          </button>
        </div>
      </Section>

      {element.type !== 'text' ? (
        <Section title="Size">
          <div className="grid-2">
            <FracField label="Width" value={element.width} onChange={(v) => patchEl({ width: v })} />
            <FracField label="Height" value={element.height} onChange={(v) => patchEl({ height: v })} />
          </div>
          {isSquareable && !isSquare ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => patchEl({ height: element.width })}
              title="Match height to width (1:1 square)"
            >
              Make 1:1 square
            </Button>
          ) : null}
        </Section>
      ) : null}

      {element.type === 'text' ? (
        <TextProps element={element} patchEl={patchEl} patchFont={patchFont} patchBg={patchBg} priceTokens={priceTokens} productContext={productContext} />
      ) : null}
      {element.type === 'barcode' ? (
        <BarcodeProps element={element} patchEl={patchEl} patchBg={patchBg} priceTokens={priceTokens} productContext={productContext} />
      ) : null}
      {element.type === 'image' ? (
        <ImageProps element={element} patchEl={patchEl} productContext={productContext} />
      ) : null}
    </div>
  );
}

function AlignBtn({ mode, title, onClick }) {
  const glyph = {
    left:    <path d="M2.5 2v10M4.5 4.5h6v2h-6zM4.5 8h4v2h-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    centerH: <path d="M7 2v10M3.5 4.5h7v2h-7zM4.5 8h5v2h-5z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    right:   <path d="M11.5 2v10M3.5 4.5h6v2h-6zM5.5 8h4v2h-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    top:     <path d="M2 2.5h10M4.5 4.5v6h2v-6zM8 4.5v4h2v-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    centerV: <path d="M2 7h10M4.5 3.5v7h2v-7zM8 4.5v5h2v-5z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
    bottom:  <path d="M2 11.5h10M4.5 3.5v6h2v-6zM8 5.5v4h2v-4z" stroke="currentColor" strokeWidth="1.2" fill="none" />,
  }[mode];
  return (
    <button type="button" className="ovl-align-btn" title={title} aria-label={title} onClick={onClick}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">{glyph}</svg>
    </button>
  );
}

function QuickColorSwatches({ value, onChange }) {
  const active = String(value || '').toUpperCase();
  return (
    <div className="ovl-color-swatches">
      {QUICK_SWATCHES.map((hex) => (
        <button
          key={hex}
          type="button"
          className={`ovl-color-swatch${active === hex ? ' is-active' : ''}`}
          style={{ background: hex }}
          title={hex}
          aria-label={`Color ${hex}`}
          onClick={() => onChange(hex)}
        />
      ))}
    </div>
  );
}

function normalizeHexColor(value, fallback = '#111111') {
  const raw = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
}

function ColorPickerField({ label = 'Color', value, fallback = '#111111', onChange }) {
  const hex = normalizeHexColor(value, fallback);
  return (
    <>
      <Field label={label}>
        {({ id }) => (
          <div className="ovl-color-row">
            <Input id={id} type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
            <span className="ovl-color-hex">{hex.toUpperCase()}</span>
          </div>
        )}
      </Field>
      <QuickColorSwatches value={hex} onChange={onChange} />
    </>
  );
}

function labelForType(el) {
  if (el?.type === 'text') return 'Text';
  if (el?.type === 'barcode') return el.format === 'qrcode' ? 'QR code' : 'Barcode';
  if (el?.type === 'image') return 'Image';
  return el?.type ?? '';
}

function Section({ title, action = null, children }) {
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

function FracField({ label, value, onChange, suffix = '%' }) {
  const pct = Math.round((Number(value) || 0) * 1000) / 10;
  return (
    <Field label={label}>
      {({ id }) => (
        <div className="ovl-suffix-input">
          <NumberInput
            id={id}
            step="0.1"
            min="0"
            max="100"
            value={pct}
            clamp={(v) => Math.max(0, Math.min(100, v))}
            onCommit={(v) => onChange(v / 100)}
          />
          <span className="ovl-suffix-input__suffix">{suffix}</span>
        </div>
      )}
    </Field>
  );
}

function AnchorPicker({ value, onChange }) {
  return (
    <div className="ovl-anchor-grid" role="radiogroup" aria-label="Anchor">
      {ANCHORS.map(([k, label]) => (
        <button
          key={k}
          type="button"
          className={`ovl-anchor-cell${value === k ? ' is-active' : ''}`}
          onClick={() => onChange(k)}
          title={label}
          aria-pressed={value === k}
        >
          <span aria-hidden>●</span>
        </button>
      ))}
    </div>
  );
}

function TokenContentField({ value, onChange, multiline = false, priceTokens = [] }) {
  function appendToken(tok) {
    onChange((value ?? '') + tok);
  }
  return (
    <Field label="Content" hint="Mix literal text and tokens. Tokens fill from each product at apply time.">
      {({ id }) => (
        <>
          {multiline ? (
            <Textarea
              id={id}
              rows={3}
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
            />
          ) : (
            <Input
              id={id}
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
            />
          )}
          <div className="ovl-token-chips">
            {TOKENS.map((tok) => (
              <button
                key={tok}
                type="button"
                className="ovl-token-chip"
                onClick={() => appendToken(tok)}
              >{tok}</button>
            ))}
            {priceTokens.map(({ token, label }) => (
              <button
                key={token}
                type="button"
                className="ovl-token-chip"
                onClick={() => appendToken(token)}
                title={`${label} price`}
              >{token}</button>
            ))}
          </div>
        </>
      )}
    </Field>
  );
}

function TextProps({ element, patchEl, patchFont, patchBg, priceTokens, productContext }) {
  const rawWeight = element.font?.weight ?? 'normal';
  const weightVal = rawWeight === '700' ? 'bold' : rawWeight;
  const filledText = productContext ? fillTokens(element.content ?? '', productContext).trim() : null;
  return (
    <>
      <Section title="Text">
        <TokenContentField value={element.content} onChange={(v) => patchEl({ content: v })} multiline priceTokens={priceTokens} />
        {productContext && !filledText ? (
          <div className="ovl-field-warn">
            Empty on this preview product — pick another product or add fallback text.
          </div>
        ) : null}
        <div className="grid-2">
          <Field label="Align">
            {({ id }) => (
              <Select id={id} value={element.align ?? 'left'} onChange={(e) => patchEl({ align: e.target.value })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </Select>
            )}
          </Field>
          <Field label="Style">
            {({ id }) => (
              <Select id={id} value={element.font?.italic ? 'italic' : 'normal'} onChange={(e) => patchFont({ italic: e.target.value === 'italic' })}>
                <option value="normal">Regular</option>
                <option value="italic">Italic</option>
              </Select>
            )}
          </Field>
        </div>
        {element.width || element.height ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => patchEl({ width: undefined, height: undefined })}
            title="Clear custom box dimensions so the box fits the rendered text automatically"
          >
            Reset box to auto-fit text
          </Button>
        ) : null}
        <SliderField
          label="Opacity"
          value={Math.round((element.opacity ?? 1) * 100)}
          min={0}
          max={100}
          suffix="%"
          onChange={(v) => patchEl({ opacity: Math.max(0, Math.min(1, v / 100)) })}
        />
      </Section>

      <Section title="Font">
        <Field label="Font family" hint="Picked from the fonts installed on this Mac.">
          {({ id }) => (
            <FontFamilyPicker
              id={id}
              value={element.font?.family ?? ''}
              onChange={(family) => patchFont({ family })}
            />
          )}
        </Field>
        <div className="grid-2">
          <Field label="Size">
            {({ id }) => (
              <NumberInput
                id={id}
                min="8"
                max="400"
                value={element.font?.size ?? 48}
                clamp={(v) => Math.max(8, Math.min(400, Math.round(v)))}
                onCommit={(v) => patchFont({ size: v })}
              />
            )}
          </Field>
          <Field label="Weight">
            {({ id }) => (
              <Select id={id} value={weightVal} onChange={(e) => patchFont({ weight: e.target.value })}>
                <option value="normal">Regular</option>
                <option value="bold">Bold</option>
                <option value="100">Thin</option>
                <option value="300">Light</option>
                <option value="500">Medium</option>
                <option value="900">Black</option>
              </Select>
            )}
          </Field>
        </div>
        <ColorPickerField
          value={element.font?.color}
          fallback="#111111"
          onChange={(color) => patchFont({ color })}
        />
      </Section>

      <BgSection element={element} patchBg={patchBg} />
    </>
  );
}

function BarcodeProps({ element, patchEl, patchBg, priceTokens, productContext }) {
  const format = element.format ?? 'code128';
  const is2D = TWO_D_BARCODE_FORMATS.has(format);
  const isQr = format === 'qrcode';
  const isRetailGuard = RETAIL_GUARD_FORMATS.has(format);
  const style = resolveBarcodeStyle(element);
  const formatMeta = BARCODE_FORMATS.find((f) => f.value === format);
  const formatHint = formatMeta?.hint || 'Encode SKUs, product barcodes, or custom tokens.';
  const groups = ['Retail 1D', 'Logistics / SKU 1D', '2D Codes'];

  const resolved = productContext ? fillTokens(element.content ?? '', productContext) : (element.content ?? '');
  const check = productContext ? validateBarcodeContent(resolved, format) : { ok: true, reason: null };

  const barHex = normalizeBarcodeHex(element.barColor, '#000000');
  const textHex = normalizeBarcodeHex(element.textColor, barHex);
  const tf = element.textFont || {};
  const patchTextFont = (next) => patchEl({ textFont: { ...tf, ...next } });

  function selectStyle(nextStyle) {
    if (nextStyle === 'minimal') {
      patchEl({ barcodeStyle: 'minimal', showText: false });
      return;
    }
    patchEl({
      barcodeStyle: nextStyle,
      showText: true,
      ...(nextStyle === 'classic' && element.quietZone == null ? { quietZone: 4 } : {}),
    });
  }

  return (
    <>
      <Section title={is2D ? (isQr ? 'QR code' : (formatMeta?.label || '2D code')) : 'Barcode'}>
        <TokenContentField value={element.content} onChange={(v) => patchEl({ content: v })} priceTokens={priceTokens} />
        <Field label="Format" hint={formatHint}>
          {({ id }) => (
            <Select id={id} value={format} onChange={(e) => patchEl({ format: e.target.value })}>
              {groups.map((grp) => (
                <optgroup key={grp} label={grp}>
                  {BARCODE_FORMATS.filter((f) => f.group === grp).map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        {productContext && !check.ok ? (
          <div className="ovl-field-warn">
            <span>{`Cannot preview on this product: ${check.reason}${resolved ? ` (value: "${resolved}")` : ''}.`}</span>
            <div className="ovl-field-warn__actions">
              {(isRetailGuard || format === 'itf14') && element.content !== '{barcode}' ? (
                <Button size="sm" variant="ghost" onClick={() => patchEl({ content: '{barcode}' })}>
                  Use {'{barcode}'}
                </Button>
              ) : null}
              {format !== 'code128' && !is2D ? (
                <Button size="sm" variant="ghost" onClick={() => patchEl({ format: 'code128' })}>
                  Switch to Code 128
                </Button>
              ) : null}
            </div>
          </div>
        ) : productContext && check.ok && resolved ? (
          <span className="field__hint">{`Preview value: ${resolved}`}</span>
        ) : null}

        {!is2D ? (
          <div className="field">
            <span className="field__label">Visual style</span>
            <div className="segments ovl-segments" role="group" aria-label="Barcode visual style">
              {BARCODE_STYLES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`segment${style === s.value ? ' is-active' : ''}`}
                  onClick={() => selectStyle(s.value)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {isQr ? (
          <Field label="Error correction">
            {({ id }) => (
              <Select id={id} value={element.ecLevel || 'M'} onChange={(e) => patchEl({ ecLevel: e.target.value })}>
                <option value="L">L — 7% (compact)</option>
                <option value="M">M — 15% (standard)</option>
                <option value="Q">Q — 25% (resilient)</option>
                <option value="H">H — 30% (maximum)</option>
              </Select>
            )}
          </Field>
        ) : null}

        <ColorPickerField
          label="Bar color"
          value={barHex}
          fallback="#000000"
          onChange={(color) => patchEl({ barColor: color, ...(element.textColor ? {} : { textColor: color }) })}
        />

        <label className="toggle">
          <input
            type="checkbox"
            checked={Boolean(element.transparentPlate)}
            onChange={(e) => patchEl({ transparentPlate: e.target.checked })}
          />
          <span>Transparent background plate</span>
        </label>

        <SliderField
          label="Quiet zone"
          value={Math.round(element.quietZone ?? (style === 'classic' ? 4 : 0))}
          min={0}
          max={24}
          suffix="px"
          onChange={(v) => patchEl({ quietZone: v })}
        />

        <SliderField
          label="Opacity"
          value={Math.round((element.opacity ?? 1) * 100)}
          min={0}
          max={100}
          suffix="%"
          onChange={(v) => patchEl({ opacity: Math.max(0, Math.min(1, v / 100)) })}
        />
      </Section>

      {!is2D && style === 'classic' ? (
        <Section title="Retail digits & guards">
          <SliderField
            label="Digit size"
            value={Math.round(element.classicTextSize ?? 10)}
            min={6}
            max={18}
            suffix="pt"
            onChange={(v) => patchEl({ classicTextSize: v })}
          />
          {isRetailGuard ? (
            <label className="toggle">
              <input
                type="checkbox"
                checked={element.guardWhitespace !== false}
                onChange={(e) => patchEl({ guardWhitespace: e.target.checked })}
              />
              <span>Show quiet-zone guard marks (&lt; &gt;)</span>
            </label>
          ) : null}
        </Section>
      ) : null}

      {!is2D && style === 'modern' ? (
        <Section title="Text & proportions">
          <ColorPickerField
            label="Text color"
            value={textHex}
            fallback={barHex}
            onChange={(textColor) => patchEl({ textColor })}
          />
          <Field label="Font">
            {({ id }) => (
              <FontFamilyPicker
                id={id}
                value={tf.family ?? 'Inter, "Helvetica Neue", Arial, sans-serif'}
                onChange={(family) => patchTextFont({ family })}
              />
            )}
          </Field>
          <div className="ovl-grid-2">
            <Field label="Text size">
              {({ id }) => (
                <NumberInput
                  id={id}
                  min="8"
                  max="120"
                  placeholder="Auto"
                  value={tf.size ?? ''}
                  clamp={(v) => Math.max(8, Math.min(120, Math.round(v)))}
                  onCommit={(size) => patchTextFont({ size })}
                />
              )}
            </Field>
            <Field label="Weight">
              {({ id }) => (
                <Select id={id} value={tf.weight || '600'} onChange={(e) => patchTextFont({ weight: e.target.value })}>
                  <option value="400">Regular</option>
                  <option value="600">Semibold</option>
                  <option value="700">Bold</option>
                </Select>
              )}
            </Field>
          </div>
          {tf.size != null ? (
            <Button size="sm" variant="ghost" onClick={() => patchTextFont({ size: null })}>
              Reset text size to auto
            </Button>
          ) : null}
          <SliderField
            label="Letter spacing"
            value={Number(tf.letterSpacing ?? 1)}
            min={0}
            max={8}
            step={0.5}
            suffix="px"
            onChange={(letterSpacing) => patchTextFont({ letterSpacing })}
          />
          <SliderField
            label="Text gap"
            value={Math.round(Number(tf.gap ?? 4))}
            min={0}
            max={16}
            suffix="px"
            onChange={(gap) => patchTextFont({ gap })}
          />
          <SliderField
            label="Bar height"
            value={Math.round((element.barHeightRatio ?? 0.76) * 100)}
            min={55}
            max={90}
            suffix="%"
            onChange={(v) => patchEl({ barHeightRatio: Math.max(0.55, Math.min(0.90, v / 100)) })}
          />
        </Section>
      ) : null}

      <BgSection element={element} patchBg={patchBg} />
    </>
  );
}

function ImageProps({ element, patchEl, productContext }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const isAsset = typeof element.source === 'string' && element.source.startsWith('asset:');
  const assetRel = isAsset ? element.source.slice('asset:'.length) : null;
  const assetName = assetRel ? (assetRel.split('/').pop() || assetRel) : null;
  const opacityPct = Math.round((element.opacity ?? 1) * 100);
  const missingBrandIcon = productContext && element.source === 'brand-icon' && !productContext.brandIcon;
  const prodIdx = typeof element.source === 'string' && element.source.startsWith('product-image:')
    ? Number(element.source.split(':')[1] ?? 0)
    : -1;
  const missingProductImg = productContext && prodIdx >= 0 && !productContext.productImages?.[prodIdx]?.filepath;

  async function importImage() {
    setErr(null);
    try {
      const picked = await window.api.files.pickImageFile({ multiple: false });
      const sourcePath = Array.isArray(picked) ? picked[0] : picked;
      if (!sourcePath) return;
      setBusy(true);
      const { relativePath } = await window.api.watermarks.upload(sourcePath);

      let patch = { source: `asset:${relativePath}` };
      const dims = await new Promise((resolve) => {
        const img = new Image();
        const done = (v) => resolve(v);
        img.onload = () => done({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => done(null);
        img.src = `app-image://local/${encodeURIComponent(relativePath)}`;
      });
      if (dims && dims.w > 0 && dims.h > 0) {
        const box = 0.3;
        const ratio = dims.w / dims.h;
        if (ratio >= 1) patch = { ...patch, width: box, height: box / ratio };
        else patch = { ...patch, width: box * ratio, height: box };
      }
      patchEl(patch);
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Image source">
      <Field label="Source" hint="Picks the actual file at apply time, based on each product's data.">
        {({ id }) => (
          <Select id={id} value={element.source ?? 'brand-icon'} onChange={(e) => patchEl({ source: e.target.value })}>
            {IMAGE_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            {isAsset ? (
              <option value={element.source}>{`Imported — ${assetName}`}</option>
            ) : null}
          </Select>
        )}
      </Field>
      {missingBrandIcon ? (
        <div className="ovl-field-warn">
          {productContext.brand
            ? `Brand "${productContext.brand}" has no icon yet — upload a custom logo below or add one in Brands.`
            : 'This preview product has no brand — upload a custom logo below or pick a branded product.'}
        </div>
      ) : null}
      {missingProductImg ? (
        <div className="ovl-field-warn">
          {`Product image #${prodIdx + 1} is empty on this product — pick a lower index or another preview product.`}
        </div>
      ) : null}

      <div className="field">
        <span className="field__label">Custom logo / watermark</span>
        {isAsset ? (
          <div className="ovl-asset-preview">
            <img
              className="ovl-asset-preview__thumb"
              src={`app-image://local/${encodeURIComponent(assetRel)}`}
              alt={assetName || 'Imported asset'}
            />
            <div className="ovl-asset-preview__meta">
              <strong title={assetName || ''}>{assetName}</strong>
              <div className="ovl-asset-preview__actions">
                <Button size="sm" variant="ghost" onClick={importImage} disabled={busy}>
                  {busy ? 'Importing…' : 'Replace…'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => patchEl({ source: 'brand-icon' })}
                  title="Remove the imported image from this element"
                >
                  Remove
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <Button size="sm" variant="ghost" onClick={importImage} disabled={busy}>
              {busy ? 'Importing…' : 'Import logo / image…'}
            </Button>
          </div>
        )}
        <span className="field__hint">
          {isAsset
            ? 'Saved inside the app folder, so the template keeps working even if the original file moves.'
            : 'PNG, JPG or WEBP. Imported into the app so it stays portable.'}
        </span>
        {err ? <p className="field__error">{err}</p> : null}
      </div>

      <SliderField
        label="Opacity"
        value={opacityPct}
        min={0}
        max={100}
        suffix="%"
        onChange={(v) => patchEl({ opacity: Math.max(0, Math.min(1, v / 100)) })}
      />
      <div className="ovl-opacity-presets" role="group" aria-label="Quick opacity presets">
        {[25, 50, 75, 100].map((pct) => (
          <button
            key={pct}
            type="button"
            className={`ovl-opacity-chip${opacityPct === pct ? ' is-active' : ''}`}
            onClick={() => patchEl({ opacity: pct / 100 })}
          >
            {pct}%
          </button>
        ))}
      </div>
    </Section>
  );
}

function BgSection({ element, patchBg }) {
  const bg = element.bg ?? {};
  const hasBg = !!bg.color;
  return (
    <Section
      title="Background band"
      action={hasBg ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => patchBg({ color: null, padding: 0, radius: 0 })}
          title="Remove background band"
        >
          Remove
        </Button>
      ) : null}
    >
      {!hasBg ? (
        <>
          <p className="ws-hint" style={{ marginTop: 0 }}>
            Add a band behind this {element.type === 'barcode' ? 'barcode' : 'text'} so it stays readable over busy photos.
          </p>
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => patchBg({ color: '#000000', opacity: 0.55, padding: 24, radius: 8 })}
            >
              + Add background band
            </Button>
          </div>
        </>
      ) : (
        <>
          <ColorPickerField
            value={bg.color}
            fallback="#ffffff"
            onChange={(color) => patchBg({ color })}
          />
          <SliderField
            label="Opacity"
            value={Math.round((bg.opacity ?? 1) * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => patchBg({ opacity: Math.max(0, Math.min(1, v / 100)) })}
          />
          <div className="grid-2">
            <Field label="Padding">
              {({ id }) => (
                <NumberInput
                  id={id}
                  min="0"
                  max="200"
                  value={bg.padding ?? 0}
                  clamp={(v) => Math.max(0, Math.min(200, Math.round(v)))}
                  onCommit={(v) => patchBg({ padding: v })}
                />
              )}
            </Field>
            <Field label="Corner radius">
              {({ id }) => (
                <NumberInput
                  id={id}
                  min="0"
                  max="200"
                  value={bg.radius ?? 0}
                  clamp={(v) => Math.max(0, Math.min(200, Math.round(v)))}
                  onCommit={(v) => patchBg({ radius: v })}
                />
              )}
            </Field>
          </div>
        </>
      )}
    </Section>
  );
}
