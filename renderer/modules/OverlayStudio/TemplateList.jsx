import { useMemo, useState } from 'react';
import { Badge, Button, Pagination, paginate } from '../../components/ui.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { elementBox } from './elementDefaults.js';

export function TemplateList({ templates, activeCompanyId: _activeCompanyId, onOpen, onDuplicate, onDelete }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  const filtered = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return templates;
    return templates.filter((t) => {
      const hay = `${t.name ?? ''} ${t.description ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase();
      return terms.every((q) => hay.includes(q));
    });
  }, [templates, search]);

  const pager = useMemo(
    () => paginate(filtered.length, page, pageSize),
    [filtered.length, page, pageSize],
  );
  const visible = filtered.slice(pager.pageStart, pager.pageEnd);

  async function handleDelete(t) {
    const ok = await confirm({
      title: `Delete "${t.name}"?`,
      message: 'The template is removed from this app, but already-rendered overlay images on disk are kept.',
      detail: 'This cannot be undone.',
      danger: true,
      confirmLabel: 'Delete template',
    });
    if (ok) onDelete(t.id);
  }

  return (
    <div className="ovl-list">
      <div className="ovl-list__toolbar">
        <div className="search-wrap">
          <svg className="search-wrap__icon" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" />
            <path d="M9 9l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, description, or tag…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            spellCheck={false}
          />
        </div>
        <span className="muted">{filtered.length} template{filtered.length === 1 ? '' : 's'}</span>
      </div>

      {filtered.length === 0 ? (
        <div className="ovl-list__empty">No templates match “{search}”.</div>
      ) : (
        <>
          <div className="card-grid card-grid--compact">
            {visible.map((t) => (
              <TemplateCard
                key={t.id}
                template={t}
                onOpen={() => onOpen(t.id)}
                onDuplicate={() => onDuplicate(t.id)}
                onDelete={() => handleDelete(t)}
              />
            ))}
          </div>
          <Pagination
            total={filtered.length}
            pageStart={pager.pageStart}
            pageEnd={pager.pageEnd}
            currentPage={pager.currentPage}
            maxPage={pager.maxPage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
          />
        </>
      )}
    </div>
  );
}

function TemplateCard({ template, onOpen, onDuplicate, onDelete }) {
  const elements = Array.isArray(template.elements) ? template.elements : [];
  const elementCount = elements.length;
  const typeCounts = elements.reduce((acc, el) => {
    acc[el.type] = (acc[el.type] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <div className="card">
      <button
        type="button"
        className="card__media ovl-card__preview"
        onClick={onOpen}
        title="Edit template"
        style={{ aspectRatio: `${template.canvasWidth} / ${template.canvasHeight}` }}
      >
        <TemplateMiniPreview template={template} />
      </button>
      <div className="card__body">
        <h3 className="card__title">{template.name}</h3>
        <p className="card__meta">
          {template.canvasWidth} × {template.canvasHeight}
          {' · '}
          {elementCount} element{elementCount === 1 ? '' : 's'}
        </p>
        {elementCount > 0 ? (
          <div className="ovl-card__tags">
            {typeCounts.text ? <Badge tone="slate">{typeCounts.text} text</Badge> : null}
            {typeCounts.barcode ? <Badge tone="slate">{typeCounts.barcode} barcode</Badge> : null}
            {typeCounts.image ? <Badge tone="slate">{typeCounts.image} image</Badge> : null}
            {template.inset?.enabled ? <Badge tone="slate">Inset {Math.round((template.inset.scale ?? 0.85) * 100)}%</Badge> : null}
          </div>
        ) : null}
        {Array.isArray(template.tags) && template.tags.length > 0 ? (
          <div className="ovl-card__tags">
            {template.tags.map((tag) => <span key={tag} className="ovl-card__tag">{tag}</span>)}
          </div>
        ) : null}
      </div>
      <div className="card__actions">
        <Button variant="primary" size="sm" onClick={onOpen}>Edit</Button>
        <Button size="sm" onClick={onDuplicate}>Duplicate</Button>
        <Button variant="danger" size="sm" onClick={onDelete}>Delete</Button>
      </div>
    </div>
  );
}

export function TemplateMiniPreview({ template }) {
  const W = Math.max(100, Number(template.canvasWidth) || 1000);
  const H = Math.max(100, Number(template.canvasHeight) || 1000);
  const inset = template.inset?.enabled ? template.inset : null;
  const insetScale = inset ? Math.max(0.3, Math.min(1, Number(inset.scale ?? 0.85))) : 0.78;
  const prodW = Math.min(W, H) * insetScale * 0.75;
  const prodH = prodW;
  const prodX = (W - prodW) / 2;
  const prodY = (H - prodH) / 2;
  const elements = (Array.isArray(template.elements) ? template.elements : []).filter((el) => el.visible !== false);

  const canvasBg = inset?.fillMode === 'color'
    ? (inset.fillColor || '#FFFFFF')
    : inset?.fillMode === 'blur'
      ? '#E5E7EB'
      : '#FFFFFF';

  return (
    <svg
      className="ovl-card__thumb-svg"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <rect x="0" y="0" width={W} height={H} fill={canvasBg} />
      {/* Subtle product silhouette */}
      <rect
        x={prodX}
        y={prodY}
        width={prodW}
        height={prodH}
        rx={Math.round(W * 0.03)}
        fill="#F1F2F6"
        stroke="#E2E4EB"
        strokeWidth={Math.max(2, Math.round(W * 0.004))}
      />
      <circle
        cx={W / 2}
        cy={H / 2 - prodH * 0.06}
        r={Math.round(prodW * 0.16)}
        fill="#E2E5EE"
      />
      <rect
        x={W / 2 - prodW * 0.24}
        y={H / 2 + prodH * 0.15}
        width={prodW * 0.48}
        height={Math.round(prodH * 0.09)}
        rx={Math.round(W * 0.01)}
        fill="#E2E5EE"
      />

      {elements.map((el) => {
        const box = elementBox(el, W, H, el.content ?? '', W, H);
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const rot = Number(el.rotation ?? 0);
        const transform = rot ? `rotate(${rot} ${cx} ${cy})` : undefined;
        const opacity = el.opacity ?? 1;

        if (el.type === 'text') {
          const fontSize = Math.max(12, Number(el.font?.size ?? 48));
          const bgColor = el.bg?.color || null;
          const bgAlpha = el.bg?.opacity ?? 1;
          const radius = Number(el.bg?.radius ?? 0);
          return (
            <g key={el.id} transform={transform} opacity={opacity}>
              {bgColor ? (
                <rect
                  x={box.left}
                  y={box.top}
                  width={box.width}
                  height={box.height}
                  rx={radius}
                  fill={bgColor}
                  fillOpacity={bgAlpha}
                />
              ) : null}
              <text
                x={cx}
                y={cy}
                fill={el.font?.color ?? '#111111'}
                fontSize={fontSize}
                fontWeight={el.font?.weight ?? 'bold'}
                fontFamily="system-ui, sans-serif"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {String(el.content || 'Text').slice(0, 22)}
              </text>
            </g>
          );
        }

        if (el.type === 'barcode') {
          const bars = [4, 2, 6, 2, 3, 5, 2, 4, 2, 6, 3, 2, 5, 2, 4, 3];
          return (
            <g key={el.id} transform={transform} opacity={opacity}>
              <rect
                x={box.left}
                y={box.top}
                width={box.width}
                height={box.height}
                rx={Number(el.bg?.radius ?? 6)}
                fill={el.bg?.color ?? '#FFFFFF'}
                stroke="#D4D4D8"
                strokeWidth={Math.max(2, W * 0.002)}
              />
              {bars.map((wUnit, bi) => {
                const bx = box.left + box.width * (0.08 + (bi / bars.length) * 0.84);
                const bw = Math.max(2, (box.width * 0.72) / (bars.length * 1.9) * (wUnit / 3));
                const bh = box.height * (el.showText !== false ? 0.56 : 0.72);
                return (
                  <rect
                    key={bi}
                    x={bx}
                    y={box.top + box.height * 0.14}
                    width={bw}
                    height={bh}
                    fill="#18181B"
                  />
                );
              })}
            </g>
          );
        }

        if (el.type === 'image') {
          const assetPath = typeof el.source === 'string' && el.source.startsWith('asset:')
            ? el.source.slice('asset:'.length).replace(/^\/?assets\//, '')
            : null;
          return (
            <g key={el.id} transform={transform} opacity={opacity}>
              <rect
                x={box.left}
                y={box.top}
                width={box.width}
                height={box.height}
                rx={Math.max(4, W * 0.01)}
                fill="#E4E4E7"
                stroke="#A1A1AA"
                strokeWidth={Math.max(2, W * 0.003)}
                strokeDasharray={assetPath ? undefined : `${W * 0.012} ${W * 0.008}`}
              />
              {assetPath ? (
                <image
                  href={`app-image://local/${encodeURIComponent(assetPath)}`}
                  x={box.left}
                  y={box.top}
                  width={box.width}
                  height={box.height}
                  preserveAspectRatio="xMidYMid meet"
                />
              ) : (
                <text
                  x={cx}
                  y={cy}
                  fill="#52525B"
                  fontSize={Math.max(14, Math.round(box.height * 0.24))}
                  fontWeight="600"
                  fontFamily="system-ui, sans-serif"
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {el.source === 'brand-icon' ? 'BRAND' : 'IMG'}
                </text>
              )}
            </g>
          );
        }

        return null;
      })}
    </svg>
  );
}
