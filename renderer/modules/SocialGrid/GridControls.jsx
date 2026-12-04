/**
 * v0.1.25 — Social Grid settings.
 *
 * Organized into 4 focused inspector tabs (Products, Layout, Style, Watermark)
 * so users never have to scroll past a 9-card wall to tweak a logo or price.
 * Every control patches into `config`; normalization and clamps live in
 * main/util/socialGridModel.js.
 */
import { useState } from 'react';
import { Button, Input, Pagination, Select, SliderField, paginate } from '../../components/ui.jsx';
import { OverlayControls } from './OverlayControls.jsx';

/** Sizes that Facebook and Instagram actually accept. Square is first and is
 *  the default: the customer asked for square posts. */
export const CANVAS_PRESETS = [
  { id: 'square',    name: 'Square',          width: 1080, height: 1080, hint: 'Facebook + Instagram feed — the default' },
  { id: 'portrait',  name: 'Portrait',        width: 1080, height: 1350, hint: 'Instagram portrait — room for more rows' },
  { id: 'landscape', name: 'Landscape',       width: 1200, height: 630,  hint: 'Facebook link preview' },
  { id: 'story',     name: 'Story / Reel',    width: 1080, height: 1920, hint: 'Instagram or Facebook story' },
];

/** Common grid shapes, so the user picks "9 products per image" instead of
 *  doing multiplication in their head. */
export const GRID_PRESETS = [
  { id: '2x2', label: '2 × 2', columns: 2, rows: 2 },
  { id: '3x2', label: '3 × 2', columns: 3, rows: 2 },
  { id: '3x3', label: '3 × 3', columns: 3, rows: 3 },
  { id: '4x3', label: '4 × 3', columns: 4, rows: 3 },
  { id: '4x4', label: '4 × 4', columns: 4, rows: 4 },
  { id: '5x5', label: '5 × 5', columns: 5, rows: 5 },
];

export const SORT_OPTIONS = [
  { value: 'name',      label: 'Product name (A–Z)' },
  { value: 'sku',       label: 'SKU' },
  { value: 'brand',     label: 'Brand name, then product name' },
  { value: 'stockHigh', label: 'Stock — most first' },
  { value: 'stockLow',  label: 'Stock — fewest first' },
  { value: 'priceHigh', label: 'Price — highest first' },
  { value: 'priceLow',  label: 'Price — lowest first' },
  { value: 'newest',    label: 'Newest products first' },
  // v0.1.62: "whatever order the products arrived in" — the order they were
  // ticked in when a template is applied to a hand-picked Library selection.
  { value: 'asSelected', label: 'As picked (keep the order I chose)' },
];

/** The stock filters. `any` is the default so the grid still works for a
 *  catalogue whose stock numbers have not been filled in yet. */
export const STOCK_OPTIONS = [
  { value: 'any',       label: 'Any stock level' },
  { value: 'in',        label: 'In stock (above the low-stock level)' },
  { value: 'low',       label: 'Running low' },
  { value: 'out',       label: 'Out of stock' },
  { value: 'counted',   label: 'Only products I have counted' },
  { value: 'uncounted', label: 'Only products with no count' },
  { value: 'range',     label: 'Between two numbers' },
];

const BG_SWATCHES = ['#ffffff', '#f8fafc', '#f3f4f6', '#111827', '#0f172a'];

const CONTROL_TABS = [
  { key: 'products', label: 'Products' },
  { key: 'layout', label: 'Layout' },
  { key: 'style', label: 'Style' },
  { key: 'watermark', label: 'Watermark' },
];

function Section({ title, hint, children }) {
  return (
    <section className="social-controls__section">
      <h3 className="section-title">{title}</h3>
      {hint ? <p className="social-controls__hint">{hint}</p> : null}
      {children}
    </section>
  );
}

/** Hand-picked mode: a searchable tick list. Deliberately NOT a drag-to-order
 *  list — the order still comes from the "Arrange by" setting, so the user has
 *  one place that decides ordering instead of two that can disagree. */
function ProductPicker({ products, selectedIds, onChange }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [pickedOnly, setPickedOnly] = useState(false);
  const selected = new Set(selectedIds);
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const matches = products.filter((p) => {
    if (pickedOnly && !selected.has(p.id)) return false;
    if (!terms.length) return true;
    const hay = `${p.sku} ${p.name || ''} ${p.barcode || ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
  const pager = paginate(matches.length, page, pageSize);
  const shown = matches.slice(pager.pageStart, pager.pageEnd);

  function toggle(id) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange(selectedIds.filter((x) => next.has(x)).concat([...next].filter((x) => !selectedIds.includes(x))));
  }

  return (
    <div className="social-picker">
      <div className="social-picker__bar">
        <Input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Search SKU, name or barcode" />
        <Button variant="ghost" size="sm" onClick={() => onChange([])} disabled={!selectedIds.length}>Clear</Button>
      </div>
      <p className="social-picker__count">
        {selectedIds.length} picked
        {matches.length < products.length ? ` · ${matches.length} of ${products.length} match` : ''}
        {' '}
        <label className="social-picker__picked-only">
          <input type="checkbox" checked={pickedOnly} onChange={(e) => { setPickedOnly(e.target.checked); setPage(0); }} />
          {' '}Show picked only
        </label>
      </p>
      <div className="social-picker__list">
        {shown.length ? shown.map((p) => (
          <label key={p.id} className="social-picker__row">
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
            <span className="social-picker__sku">{p.sku}</span>
            <span className="social-picker__name">{p.name || 'Unnamed product'}</span>
            <span className={`social-picker__img${p.mainImagePath ? '' : ' is-missing'}`}>
              {p.mainImagePath ? 'photo' : 'no photo'}
            </span>
          </label>
        )) : (
          <p className="social-picker__empty">
            {pickedOnly && !selectedIds.length ? 'Nothing picked yet.'
              : q ? `No products match “${query.trim()}”.` : 'No products in this catalogue yet.'}
          </p>
        )}
      </div>
      <Pagination
        total={matches.length}
        pageStart={pager.pageStart}
        pageEnd={pager.pageEnd}
        currentPage={pager.currentPage}
        maxPage={pager.maxPage}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
      />
    </div>
  );
}

export function GridControls({ config, onChange, brands, categories, products, priceGroups = [] }) {
  const [tab, setTab] = useState('products');
  const c = config;
  const set = (patch) => onChange(patch);
  const canvasId = CANVAS_PRESETS.find((p) => p.width === c.width && p.height === c.height)?.id ?? 'custom';
  const gridId = GRID_PRESETS.find((p) => p.columns === c.columns && p.rows === c.rows)?.id ?? 'custom';
  const bgHex = /^#[0-9a-f]{6}$/i.test(String(c.background || '').trim()) ? String(c.background).trim() : '#ffffff';

  return (
    <aside className="social-controls">
      <div className="social-tabs" role="tablist" aria-label="Post settings sections">
        {CONTROL_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`social-tab${tab === t.key ? ' is-active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.key === 'watermark' && (c.overlays || []).length > 0 ? (
              <span className="social-tab__badge">{c.overlays.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'products' ? (
        <>
          <Section title="Product source" hint="Saved posts stay dynamic — new stock and new items appear automatically.">
            <label className="field">
              <span className="field__label">Choose by</span>
              <Select value={c.source} onChange={(e) => set({ source: e.target.value })}>
                <option value="all">Everything in the catalogue</option>
                <option value="brand">One brand</option>
                <option value="category">One category</option>
                <option value="subcategory">One subcategory</option>
                <option value="picked">Hand-picked products</option>
              </Select>
            </label>

            {c.source === 'brand' ? (
              <label className="field">
                <span className="field__label">Brand</span>
                <Select value={c.brandId || ''} onChange={(e) => set({ brandId: e.target.value || null })}>
                  <option value="">— Pick a brand —</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </label>
            ) : null}

            {c.source === 'category' ? (
              <label className="field">
                <span className="field__label">Category</span>
                <Select value={c.categoryId || ''} onChange={(e) => set({ categoryId: e.target.value || null })}>
                  <option value="">— Pick a category —</option>
                  {categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </label>
            ) : null}

            {c.source === 'subcategory' ? (
              <label className="field">
                <span className="field__label">Subcategory</span>
                <Input value={c.subcategory || ''} onChange={(e) => set({ subcategory: e.target.value })} placeholder="e.g. Vanity basins" />
                <span className="field__hint">Matches the subcategory text on each product (case-insensitive).</span>
              </label>
            ) : null}

            {c.source === 'picked' ? (
              <ProductPicker
                products={products}
                selectedIds={c.productIds || []}
                onChange={(ids) => set({ productIds: ids })}
              />
            ) : null}
          </Section>

          <Section title="Filters & ordering">
            <label className="field">
              <span className="field__label">Stock level</span>
              <Select value={c.stockScope} onChange={(e) => set({ stockScope: e.target.value })}>
                {STOCK_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </label>

            {(c.stockScope === 'in' || c.stockScope === 'low') ? (
              <label className="field">
                <span className="field__label">Low-stock threshold</span>
                <Input type="number" min="0" value={c.lowStockAt} onChange={(e) => set({ lowStockAt: e.target.value })} />
              </label>
            ) : null}

            {c.stockScope === 'range' ? (
              <div className="control-grid">
                <label className="field"><span className="field__label">From</span><Input type="number" value={c.stockMin ?? ''} onChange={(e) => set({ stockMin: e.target.value })} /></label>
                <label className="field"><span className="field__label">To</span><Input type="number" value={c.stockMax ?? ''} onChange={(e) => set({ stockMax: e.target.value })} /></label>
              </div>
            ) : null}

            <div className="social-toggles">
              <label className="switch-row">
                <input type="checkbox" checked={!!c.requirePhoto} onChange={(e) => set({ requirePhoto: e.target.checked })} />
                <span>Only products with a photo</span>
              </label>
              <label className="switch-row">
                <input type="checkbox" checked={!c.excludeInactive} onChange={(e) => set({ excludeInactive: !e.target.checked })} />
                <span>Include inactive products</span>
              </label>
            </div>

            <div className="control-grid">
              <label className="field">
                <span className="field__label">Arrange by</span>
                <Select value={c.sortBy} onChange={(e) => set({ sortBy: e.target.value })}>
                  {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </label>
              <label className="field">
                <span className="field__label">Max products</span>
                <Input type="number" min="0" value={c.limit} onChange={(e) => set({ limit: e.target.value })} title="0 means no cap" />
              </label>
            </div>
          </Section>
        </>
      ) : null}

      {tab === 'layout' ? (
        <>
          <Section title="Canvas size">
            <label className="field">
              <span className="field__label">Preset size</span>
              <Select
                value={canvasId}
                onChange={(e) => {
                  const found = CANVAS_PRESETS.find((p) => p.id === e.target.value);
                  if (found) set({ width: found.width, height: found.height });
                }}
              >
                {CANVAS_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.width} × {p.height})</option>
                ))}
                {canvasId === 'custom' ? <option value="custom">Custom ({c.width} × {c.height})</option> : null}
              </Select>
            </label>
            <div className="control-grid">
              <label className="field"><span className="field__label">Width (px)</span><Input type="number" min="200" max="8000" value={c.width} onChange={(e) => set({ width: e.target.value })} /></label>
              <label className="field"><span className="field__label">Height (px)</span><Input type="number" min="200" max="8000" value={c.height} onChange={(e) => set({ height: e.target.value })} /></label>
            </div>
            <div className="field">
              <span className="field__label">Background</span>
              <div className="ovl-color-row">
                <Input type="color" value={bgHex} onChange={(e) => set({ background: e.target.value })} aria-label="Background color" />
                <span className="ovl-color-hex">{bgHex.toUpperCase()}</span>
              </div>
              <div className="social-color-swatches">
                {BG_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    className={`social-color-swatch${bgHex.toLowerCase() === swatch ? ' is-active' : ''}`}
                    style={{ backgroundColor: swatch }}
                    title={swatch.toUpperCase()}
                    aria-label={`Background ${swatch}`}
                    onClick={() => set({ background: swatch })}
                  />
                ))}
              </div>
            </div>
          </Section>

          <Section title="Grid & framing">
            <div className="social-choices social-choices--compact">
              {GRID_PRESETS.map((g) => (
                <button type="button" key={g.id} className={gridId === g.id ? 'is-active' : ''} onClick={() => set({ columns: g.columns, rows: g.rows })}>
                  <strong>{g.label}</strong>
                  <span>{g.columns * g.rows} tiles</span>
                </button>
              ))}
            </div>
            <div className="control-grid">
              <label className="field"><span className="field__label">Columns</span><Input type="number" min="1" max="8" value={c.columns} onChange={(e) => set({ columns: e.target.value })} /></label>
              <label className="field"><span className="field__label">Rows</span><Input type="number" min="1" max="8" value={c.rows} onChange={(e) => set({ rows: e.target.value })} /></label>
              <label className="field"><span className="field__label">Gap (px)</span><Input type="number" min="0" value={c.gap} onChange={(e) => set({ gap: e.target.value })} /></label>
              <label className="field"><span className="field__label">Padding (px)</span><Input type="number" min="0" value={c.padding} onChange={(e) => set({ padding: e.target.value })} /></label>
            </div>
            <label className="field">
              <span className="field__label">Photo fit</span>
              <Select value={c.photoFit} onChange={(e) => set({ photoFit: e.target.value })}>
                <option value="contain">Show whole photo (no cropping)</option>
                <option value="cover">Fill cell (crops edges)</option>
              </Select>
            </label>
          </Section>

          <Section title="Output file">
            <label className="field">
              <span className="field__label">Format</span>
              <Select value={c.format} onChange={(e) => set({ format: e.target.value })}>
                <option value="png">PNG — sharpest text</option>
                <option value="jpeg">JPG — smaller file</option>
              </Select>
            </label>
            {c.format === 'jpeg' ? (
              <SliderField
                label="JPEG quality"
                min={50}
                max={100}
                step={1}
                suffix="%"
                value={Number(c.quality) || 92}
                onChange={(v) => set({ quality: v })}
              />
            ) : null}
          </Section>
        </>
      ) : null}

      {tab === 'style' ? (
        <>
          <Section title="Tile content">
            <div className="social-toggles social-toggles--2col">
              {[
                ['showPhoto', 'Product photo'],
                ['showName', 'Product name'],
                ['showPrice', 'Price'],
                ['showBrand', 'Brand name'],
                ['showStock', 'Stock note'],
                ['showSku', 'SKU'],
              ].map(([key, label]) => (
                <label key={key} className="switch-row">
                  <input type="checkbox" checked={!!c[key]} onChange={(e) => set({ [key]: e.target.checked })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            {c.showPrice ? (
              <>
                <label className="field">
                  <span className="field__label">Price level</span>
                  <Select value={c.priceSource} onChange={(e) => set({ priceSource: e.target.value })}>
                    <option value="retail">Retail</option>
                    <option value="wholesale">Wholesale</option>
                    {priceGroups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
                  </Select>
                  <span className="field__hint">Custom groups come from Products → Price Groups.</span>
                </label>
                <label className="field">
                  <span className="field__label">Currency fallback</span>
                  <Input value={c.currencySymbol} onChange={(e) => set({ currencySymbol: e.target.value })} placeholder="$" />
                </label>
              </>
            ) : null}
            <div className="control-grid">
              <label className="field"><span className="field__label">Name size</span><Input type="number" value={c.nameSize} onChange={(e) => set({ nameSize: e.target.value })} /></label>
              <label className="field"><span className="field__label">Price size</span><Input type="number" value={c.priceSize} onChange={(e) => set({ priceSize: e.target.value })} /></label>
              <label className="field"><span className="field__label">Meta size</span><Input type="number" value={c.metaSize} onChange={(e) => set({ metaSize: e.target.value })} /></label>
              <label className="field"><span className="field__label">Tile radius</span><Input type="number" min="0" value={c.radius} onChange={(e) => set({ radius: e.target.value })} /></label>
            </div>
          </Section>

          <Section title="Heading & footer" hint="Optional text above and below the grid.">
            <label className="field"><span className="field__label">Title</span><Input value={c.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. New arrivals" /></label>
            <label className="field"><span className="field__label">Subtitle</span><Input value={c.subtitle} onChange={(e) => set({ subtitle: e.target.value })} placeholder="e.g. Royal Sanitaryware" /></label>
            <label className="field"><span className="field__label">Footer</span><Input value={c.footer} onChange={(e) => set({ footer: e.target.value })} placeholder="e.g. Telegram @ktceramic" /></label>
            <div className="control-grid">
              <label className="field"><span className="field__label">Title size</span><Input type="number" value={c.titleSize} onChange={(e) => set({ titleSize: e.target.value })} /></label>
              <label className="field"><span className="field__label">Footer size</span><Input type="number" value={c.footerSize} onChange={(e) => set({ footerSize: e.target.value })} /></label>
            </div>
          </Section>
        </>
      ) : null}

      {tab === 'watermark' ? (
        <Section
          title="Watermark & overlays"
          hint="Faint text or a logo drawn over the post to protect your photos when shared online."
        >
          <OverlayControls overlays={c.overlays || []} onChange={(overlays) => set({ overlays })} />
        </Section>
      ) : null}
    </aside>
  );
}
