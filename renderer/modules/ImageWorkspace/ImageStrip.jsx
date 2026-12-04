import { useState } from 'react';
import { Badge, Button } from '../../components/ui.jsx';
import { appImageSrc } from '../../lib/imageUrl.js';

export function ImageStrip({
  images,
  activeIndex,
  onSelect,
  onPreview,
  cacheBust = 0,
  onAddImage,
  onSetMain,
  onReorder,
  onRemove,
  busy = false,
}) {
  const [dragIdx, setDragIdx] = useState(null);
  const [overIdx, setOverIdx] = useState(null);

  const total = images.length;
  const done = images.filter((i) => i.isProcessed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const canReorder = !!onReorder && total > 1 && !busy;

  function handleDrop(targetIdx) {
    if (dragIdx == null || dragIdx === targetIdx || !onReorder) {
      setDragIdx(null);
      setOverIdx(null);
      return;
    }
    const order = images.map((im) => im.filepath);
    const [moved] = order.splice(dragIdx, 1);
    order.splice(targetIdx, 0, moved);
    setDragIdx(null);
    setOverIdx(null);
    onReorder(order);
  }

  return (
    <aside className="ws-strip" aria-label="Product images">
      <div className="ws-strip__header">
        <div className="ws-strip__heading">
          <span className="ws-strip__title">Images</span>
          <span className="ws-strip__count">{total}</span>
        </div>
        {onAddImage ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={onAddImage}
            disabled={busy}
            title="Import a new photo onto this product"
          >
            + Add
          </Button>
        ) : null}
      </div>
      <div className="ws-strip__list">
        {images.map((img, idx) => {
          const active = idx === activeIndex;
          const isDragging = dragIdx === idx;
          const isDragOver = overIdx === idx && dragIdx !== idx;
          const src = img.isProcessed && img.processedFilepath
            ? appImageSrc(img.processedFilepath, cacheBust || img.workspaceRevision || img.id)
            : appImageSrc(img.filepath, img.contentHash || img.id || img.filepath, { w: 96 });
          return (
            <div
              key={img.id ?? img.filepath}
              className={`ws-thumb${active ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}${isDragOver ? ' is-drag-over' : ''}`}
              draggable={canReorder}
              onDragStart={canReorder ? (e) => {
                e.dataTransfer.effectAllowed = 'move';
                setDragIdx(idx);
              } : undefined}
              onDragOver={canReorder ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragIdx !== null && dragIdx !== idx && overIdx !== idx) setOverIdx(idx);
              } : undefined}
              onDragLeave={canReorder ? () => {
                if (overIdx === idx) setOverIdx(null);
              } : undefined}
              onDrop={canReorder ? (e) => {
                e.preventDefault();
                handleDrop(idx);
              } : undefined}
              onDragEnd={() => {
                setDragIdx(null);
                setOverIdx(null);
              }}
            >
              <button
                type="button"
                className="ws-thumb__body"
                onClick={() => onSelect(idx)}
                onDoubleClick={() => onPreview?.(idx)}
                aria-pressed={active}
                title={`Switch to image #${idx + 1} (double-click to preview${canReorder ? ', drag to reorder' : ''})`}
              >
                <div className="ws-thumb__img">
                  <img src={src} alt="" loading="lazy" />
                </div>
                <div className="ws-thumb__meta">
                  <div className="ws-thumb__top">
                    <span className="ws-thumb__name" title={img.filename}>#{idx + 1}</span>
                    {idx === 0 ? <Badge tone="slate">Main</Badge> : null}
                  </div>
                  <div className="ws-thumb__badges">
                    {img.isProcessed
                      ? <Badge tone="emerald">Edited</Badge>
                      : <Badge tone="slate">Original</Badge>}
                  </div>
                </div>
              </button>
              <div className="ws-thumb__actions">
                {idx > 0 && onSetMain ? (
                  <button
                    type="button"
                    className="ws-thumb__action-btn"
                    disabled={busy}
                    onClick={(e) => { e.stopPropagation(); onSetMain(img); }}
                    title="Set as main product photo"
                    aria-label={`Set image #${idx + 1} as main`}
                  >
                    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path
                        d="M7 1.75l1.55 3.14 3.47.5-2.51 2.45.59 3.45L7 9.66l-3.1 1.63.59-3.45L1.98 5.4l3.47-.5L7 1.75z"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                ) : null}
                {onPreview ? (
                  <button
                    type="button"
                    className="ws-thumb__preview"
                    onClick={(e) => { e.stopPropagation(); onPreview(idx); }}
                    title="Preview full size"
                    aria-label={`Preview image #${idx + 1} full size`}
                  >
                    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" />
                      <path d="M9 9l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                  </button>
                ) : null}
                {onRemove ? (
                  <button
                    type="button"
                    className="ws-thumb__action-btn ws-thumb__action-btn--danger"
                    disabled={busy}
                    onClick={(e) => { e.stopPropagation(); onRemove(img, idx); }}
                    title="Remove photo from product"
                    aria-label={`Remove image #${idx + 1}`}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        {total === 0 ? (
          <div className="ws-strip__empty">No images on this product yet.</div>
        ) : null}
      </div>
      <div className="ws-strip__footer">
        <div className="ws-progress">
          <div className="ws-progress__bar" style={{ width: `${pct}%` }} />
        </div>
        <div className="ws-progress__label">{done} of {total} edited</div>
      </div>
    </aside>
  );
}
