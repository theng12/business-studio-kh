import { useEffect, useRef, useState } from 'react';
import { appImageSrc } from '../../lib/imageUrl.js';
import { SliderField } from '../../components/ui.jsx';
import { shortcutBlocked } from '../../components/ShortcutsModal.jsx';
import { parseAspectRatio, rectAspectFromOutput, buildDragRect, resize, moveRect, containedImageBounds, keyboardCropRect } from './cropGeometry.js';

const ASPECT_PRESETS = [
  { id: 'free', label: 'Free' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
];

function RotateGlyph({ direction = 'right' }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      style={{ transform: direction === 'left' ? 'scaleX(-1)' : 'none' }}
    >
      <path d="M3 7a4 4 0 1 1 1.2 2.85" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M3 4.5V7h2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Mirror glyph: a dashed axis with a solid and an outlined half. */
function FlipIcon({ axis }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      style={axis === 'v' ? { transform: 'rotate(90deg)' } : undefined}
    >
      <path d="M7 1.5v11" stroke="currentColor" strokeWidth="1.2" strokeDasharray="1.6 1.6" strokeLinecap="round" />
      <path d="M5 3.5L1.5 10.5H5z" fill="currentColor" />
      <path d="M9 3.5l3.5 7H9z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

export function CanvasView({
  image,
  settings,
  fillPreview,
  viewMode,
  divider,
  onDividerChange,
  processing,
  processingLabel,
  cacheBust = 0,
  zoom = 1,
  onZoomChange,
  guides = false,
  onToggleGuides,
  cropMode = false,
  onToggleCropMode,
  onCropChange,
  onCropAspectChange,
  onApplyCrop,
  onCancelCrop,
  cropPreview = null,
  onCropReady,
  cropCommitBusy = false,
  cropApplying = false,
  onRotationChange,
  onFlip,
  onReframe,
  flipBusy = false,
  watermarkSrc = null,
  dirtySinceProcess = false,
}) {
  const containerRef = useRef(null);
  const cropRef = useRef(null);
  const [boardSize, setBoardSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const board = containerRef.current;
    if (!board || !cropMode) return undefined;
    const measure = () => setBoardSize({ width: board.clientWidth, height: board.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, [cropMode, image?.id]);
  const cropBounds = containedImageBounds(cropPreview?.outW, cropPreview?.outH, boardSize.width, boardSize.height);
  const [loadedCropUrl, setLoadedCropUrl] = useState(null);
  const hasCropSource = !!cropPreview && !!cropBounds;
  const cropReady = hasCropSource && loadedCropUrl === cropPreview.url;
  useEffect(() => { onCropReady?.(cropReady ? cropPreview.url : null); }, [cropReady, cropPreview?.url, onCropReady]);
  useEffect(() => { setCropDrag(null); }, [cropMode, image?.id, image?.contentHash, cropPreview?.url]);
  const [dragging, setDragging] = useState(false);
  const [cropDrag, setCropDrag] = useState(null);
  const [customW, setCustomW] = useState('');
  const [customH, setCustomH] = useState('');
  const [cropDestination, setCropDestination] = useState('newImage');

  // Pan state when zoomed in (> 100%) + hold Space to peek Original.
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState(null);
  const [peekingOriginal, setPeekingOriginal] = useState(false);

  const rawSrc = appImageSrc(image?.filepath, image?.contentHash || image?.id || cacheBust);
  const processedSrc = appImageSrc(image?.processedFilepath, cacheBust);

  useEffect(() => {
    if (zoom <= 1 || cropMode) {
      setPan((p) => (p.x === 0 && p.y === 0 ? p : { x: 0, y: 0 }));
      setPanDrag(null);
    }
  }, [zoom, cropMode, image?.id]);

  useEffect(() => {
    if (!panDrag) return undefined;
    function onMove(e) {
      setPan({
        x: panDrag.origX + (e.clientX - panDrag.startX),
        y: panDrag.origY + (e.clientY - panDrag.startY),
      });
    }
    function onUp() { setPanDrag(null); }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [panDrag]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key !== ' ' || cropMode || !image) return;
      if (!processedSrc && !dirtySinceProcess) return;
      if (shortcutBlocked(e.target, document)) return;
      if (e.target?.closest?.('input, textarea, select, button, [role="slider"], [role="radio"]')) return;
      e.preventDefault();
      setPeekingOriginal((v) => (v ? v : true));
    }
    function onKeyUp(e) {
      if (e.key === ' ') setPeekingOriginal(false);
    }
    function onBlur() {
      setPeekingOriginal(false);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [cropMode, image, processedSrc, dirtySinceProcess]);

  useEffect(() => {
    if (!dragging) return undefined;
    function onMove(e) {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const pct = (x / rect.width) * 100;
      onDividerChange(pct);
    }
    function onUp() { setDragging(false); }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, onDividerChange]);

  const outputAspect = parseAspectRatio(settings.cropAspectRatio);
  const rectAspectLock = rectAspectFromOutput(
    outputAspect,
    cropPreview?.outW,
    cropPreview?.outH,
  );

  useEffect(() => {
    if (!cropDrag) return undefined;
    function pointFromEvent(e) {
      const el = cropRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
      };
    }
    function onMove(e) {
      const p = pointFromEvent(e);
      if (!p) return;
      if (cropDrag.mode === 'create') {
        onCropChange(buildDragRect(cropDrag.anchor, p, rectAspectLock));
      } else if (cropDrag.mode === 'move') {
        const dx = p.x - cropDrag.anchor.x;
        const dy = p.y - cropDrag.anchor.y;
        onCropChange(moveRect(cropDrag.origin, dx, dy));
      } else if (cropDrag.mode === 'resize') {
        onCropChange(resize(cropDrag.origin, cropDrag.handle, p, rectAspectLock));
      }
    }
    function onUp() { setCropDrag(null); }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [cropDrag, onCropChange, rectAspectLock]);

  function handleCropMouseDown(e) {
    if (!cropMode || !cropRef.current || cropApplying || !cropReady) return;
    e.preventDefault();
    cropRef.current.focus?.();
    const r = cropRef.current.getBoundingClientRect();
    const p = {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
    const handle = e.target?.getAttribute?.('data-crop-handle');
    if (handle && settings.sourceCropRect) {
      setCropDrag({ mode: 'resize', anchor: p, origin: settings.sourceCropRect, handle });
      return;
    }
    const isMove = e.target?.classList?.contains('ws-crop__move-zone');
    if (isMove && settings.sourceCropRect) {
      setCropDrag({ mode: 'move', anchor: p, origin: settings.sourceCropRect });
      return;
    }
    const initial = buildDragRect(p, p, rectAspectLock);
    onCropChange(initial);
    setCropDrag({ mode: 'create', anchor: p });
  }

  function createKeyboardCrop() {
    if (cropApplying || cropCommitBusy || processing || !cropReady) return;
    if (!settings.sourceCropRect) onCropChange(keyboardCropRect(null, { key: 'Enter' }, cropPreview.outW, cropPreview.outH, outputAspect));
    cropRef.current?.focus?.();
  }

  function handleCropKeyDown(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || shortcutBlocked(e.target, document)
      || cropApplying || cropCommitBusy || processing || !cropReady) return;
    if (!['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = keyboardCropRect(settings.sourceCropRect, e, cropPreview.outW, cropPreview.outH, outputAspect);
    if (rect !== settings.sourceCropRect) onCropChange(rect);
  }

  function handleFrameMouseDown(e) {
    if (zoom <= 1 || cropMode || dragging || !image) return;
    if (e.target?.closest?.('.ws-canvas__divider')) return;
    e.preventDefault();
    setPanDrag({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
  }

  function handleFrameWheel(e) {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.25 : -0.25;
    onZoomChange(Math.max(0.25, Math.min(4, zoom + step)));
  }

  const transparentBg = String(settings.backgroundColor || '').toLowerCase() === 'transparent' && !!settings.removeBackground;
  const canvasStyle = fillPreview && !transparentBg
    ? { background: settings.backgroundColor }
    : undefined;

  const aspect = `${settings.canvasWidth} / ${settings.canvasHeight}`;
  const isBeforeAfter = viewMode === 'beforeAfter' && processedSrc && !peekingOriginal;

  const zoomPct = Math.round(zoom * 100);
  const canZoomOut = zoom > 0.25;
  const canZoomIn = zoom < 4;

  const expo = Number(settings?.tone?.exposure || 0);
  const bri = Number(settings?.brightness || 0);
  const con = Number(settings?.contrast || 0);
  const sat = Number(settings?.tone?.saturation || 0);
  const warm = Number(settings?.tone?.warmth || 0);
  const filterParts = [];
  if (expo !== 0 || bri !== 0) {
    const bVal = Math.max(0.1, (1 + bri / 100) * Math.pow(2, expo / 100));
    filterParts.push(`brightness(${bVal.toFixed(3)})`);
  }
  if (con !== 0) {
    filterParts.push(`contrast(${Math.max(0.1, 1 + con / 100).toFixed(3)})`);
  }
  if (sat !== 0) {
    filterParts.push(`saturate(${Math.max(0, 1 + sat / 100).toFixed(3)})`);
  }
  if (warm > 0) {
    filterParts.push(`sepia(${(warm / 280).toFixed(3)})`);
  } else if (warm < 0) {
    filterParts.push(`hue-rotate(${(warm * 0.12).toFixed(1)}deg)`);
  }
  const cssFilter = filterParts.length ? filterParts.join(' ') : undefined;

  const isPannable = zoom > 1 && !cropMode;

  return (
    <div className="ws-canvas">
      <div className="ws-canvas__top">
        <div className="ws-canvas__size">
          <span>{settings.canvasWidth} × {settings.canvasHeight}px · {settings.colorProfile}</span>
          {image?.filename ? (
            <span className="ws-canvas__filename" title={image.filename}>{image.filename}</span>
          ) : null}
        </div>
        <div className="ws-canvas__top-info">
          {cropMode ? (
            <span className="ws-canvas__badge">Crop source</span>
          ) : peekingOriginal ? (
            <span className="ws-canvas__badge ws-canvas__badge--preview">Peeking Original (hold Space)</span>
          ) : dirtySinceProcess ? (
            <span className="ws-canvas__badge ws-canvas__badge--preview">Live preview · click Apply to render</span>
          ) : image?.isProcessed ? (
            <span className="ws-canvas__badge ws-canvas__badge--done">Edited</span>
          ) : (
            <span className="ws-canvas__badge">Original</span>
          )}
        </div>
      </div>

      <div
        className={`ws-canvas__frame${isPannable ? ' is-pannable' : ''}${panDrag ? ' is-panning' : ''}`}
        onMouseDown={handleFrameMouseDown}
        onWheel={handleFrameWheel}
      >
        <div
          className="ws-canvas__zoom-wrap"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            ...(panDrag ? { transition: 'none' } : {}),
          }}
        >
          <div
            ref={containerRef}
            className={`ws-canvas__board${fillPreview && !transparentBg ? '' : ' is-checker'}`}
            style={{ aspectRatio: aspect, ...canvasStyle }}
          >
            {(() => {
              const rotateDeg = ((Math.round(Number(settings?.rotation ?? 0) / 90) * 90) % 360 + 360) % 360;
              const straighten = cropMode ? Number(settings.cropStraighten || 0) : 0;
              const totalRotate = rotateDeg + straighten;
              const rawImgStyle = totalRotate !== 0
                ? { transform: `rotate(${totalRotate}deg)`, transformOrigin: 'center center' }
                : undefined;
              const fillPadPct = Math.max(0, (100 - Number(settings?.productFillPct ?? 85)) / 2);
              const liveImgStyle = {
                ...(rawImgStyle || {}),
                ...(cssFilter ? { filter: cssFilter } : {}),
                ...(fillPreview && !cropMode && !isBeforeAfter ? { padding: `${fillPadPct}%`, boxSizing: 'border-box' } : {}),
              };
              const showLiveWatermark = !cropMode
                && !isBeforeAfter
                && !peekingOriginal
                && (!processedSrc || dirtySinceProcess)
                && settings?.watermark?.enabled
                && watermarkSrc;

              if (!image) {
                return <div className="ws-canvas__placeholder">No image selected.</div>;
              }
              if (cropMode) {
                return hasCropSource
                  ? <img className="ws-canvas__img" src={cropPreview.url} alt="Raw crop source" onLoad={() => setLoadedCropUrl(cropPreview.url)} style={{ position: 'absolute', ...cropBounds }} />
                  : <div className="ws-canvas__placeholder">Preparing crop preview…</div>;
              }
              if (peekingOriginal) {
                return <img className="ws-canvas__img ws-canvas__img--raw" src={rawSrc} alt="original preview" />;
              }
              if (isBeforeAfter) {
                return (
                  <>
                    <img className="ws-canvas__img" src={rawSrc} alt="raw" style={rawImgStyle} />
                    <div
                      className="ws-canvas__clip"
                      style={{ clipPath: `inset(0 0 0 ${divider}%)` }}
                    >
                      <img className="ws-canvas__img" src={processedSrc} alt="processed" />
                    </div>
                    <div
                      className="ws-canvas__divider"
                      aria-hidden="true"
                      style={{ left: `${divider}%` }}
                      onMouseDown={(e) => { e.preventDefault(); setDragging(true); }}
                    >
                      <span className="ws-canvas__divider-handle">⇆</span>
                    </div>
                    <div className="ws-canvas__compare-labels">
                      <span>Original</span>
                      <span>Edited</span>
                    </div>
                  </>
                );
              }
              if (processedSrc && !dirtySinceProcess) {
                return <img className="ws-canvas__img" src={processedSrc} alt="processed" />;
              }
              return (
                <>
                  <img
                    className="ws-canvas__img ws-canvas__img--raw"
                    src={rawSrc}
                    alt="raw"
                    style={Object.keys(liveImgStyle).length ? liveImgStyle : undefined}
                  />
                  {showLiveWatermark ? (
                    <img
                      className={`ws-canvas__wm ws-canvas__wm--${settings.watermark.corner || 'br'}`}
                      src={watermarkSrc}
                      alt=""
                      style={{ opacity: settings.watermark.opacity ?? 0.7 }}
                    />
                  ) : null}
                </>
              );
            })()}

            {guides && image ? (
              <div className="ws-canvas__guides" aria-hidden="true">
                <div className="ws-canvas__guide ws-canvas__guide--v" />
                <div className="ws-canvas__guide ws-canvas__guide--h" />
              </div>
            ) : null}

            {cropMode && Number(settings.cropStraighten || 0) !== 0 ? (
              <div className="ws-crop__level" aria-hidden="true" />
            ) : null}
            {cropMode && image && cropReady ? (
              <div
                ref={cropRef}
                className="ws-crop"
                role="group"
                tabIndex={cropCommitBusy || processing ? -1 : 0}
                aria-label="Crop area"
                aria-describedby="workspace-crop-keys"
                onKeyDown={handleCropKeyDown}
                style={{ inset: 'auto', ...cropBounds }}
                onMouseDown={handleCropMouseDown}
              >
                {settings.sourceCropRect ? (
                  <div
                    className="ws-crop__rect"
                    style={{
                      left: `${settings.sourceCropRect.x * 100}%`,
                      top: `${settings.sourceCropRect.y * 100}%`,
                      width: `${settings.sourceCropRect.width * 100}%`,
                      height: `${settings.sourceCropRect.height * 100}%`,
                    }}
                  >
                    <div className="ws-crop__move-zone" />
                    <span className="ws-crop__handle ws-crop__handle--nw" data-crop-handle="nw" />
                    <span className="ws-crop__handle ws-crop__handle--ne" data-crop-handle="ne" />
                    <span className="ws-crop__handle ws-crop__handle--sw" data-crop-handle="sw" />
                    <span className="ws-crop__handle ws-crop__handle--se" data-crop-handle="se" />
                    <span className="ws-crop__handle ws-crop__handle--n" data-crop-handle="n" />
                    <span className="ws-crop__handle ws-crop__handle--s" data-crop-handle="s" />
                    <span className="ws-crop__handle ws-crop__handle--e" data-crop-handle="e" />
                    <span className="ws-crop__handle ws-crop__handle--w" data-crop-handle="w" />
                    <span className="ws-crop__hint">
                      {Math.round(settings.sourceCropRect.width * cropPreview.outW)}
                      ×
                      {Math.round(settings.sourceCropRect.height * cropPreview.outH)}
                    </span>
                  </div>
                ) : (
                  <div className="ws-crop__instr">
                    {settings.cropAspectRatio && settings.cropAspectRatio !== 'free'
                      ? `Drag on the image to set a ${settings.cropAspectRatio} crop`
                      : 'Drag on the image or press Enter here to create a crop'}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {processing ? (
          <div className="ws-canvas__overlay">
            <div className="ws-canvas__spinner" />
            <div className="ws-canvas__overlay-text">{processingLabel ?? 'Processing…'}</div>
          </div>
        ) : null}
      </div>

      <div className="ws-canvas__tools">
        <button
          type="button"
          className="ws-tool"
          disabled={!canZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => onZoomChange(Math.max(0.25, zoom - 0.25))}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="4" stroke="currentColor" strokeWidth="1.4" />
            <path d="M5 7h4M10 10l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        <span className="ws-tool__label" title="Zoom level">{zoomPct}%</span>
        <button
          type="button"
          className="ws-tool"
          disabled={!canZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => onZoomChange(Math.min(4, zoom + 0.25))}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="4" stroke="currentColor" strokeWidth="1.4" />
            <path d="M5 7h4M7 5v4M10 10l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        <div className="ws-tool__sep" />
        <button
          type="button"
          className="ws-tool ws-tool--text"
          title="Reset view (fit canvas to frame)"
          onClick={() => { setPan({ x: 0, y: 0 }); onZoomChange(1); }}
        >Reset view</button>
        {isBeforeAfter ? (
          <label className="ws-compare-control">
            <span>Before / after</span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={divider}
              aria-label="Before / after divider"
              aria-valuetext={`${Math.round(divider)}% raw, ${100 - Math.round(divider)}% processed`}
              onChange={(e) => onDividerChange(Number(e.target.value))}
            />
            <input
              type="number"
              className="input ws-compare-value"
              min="0"
              max="100"
              step="1"
              value={Math.round(divider)}
              aria-label="Before / after divider value"
              onChange={(e) => {
                const value = Number(e.target.value);
                if (Number.isFinite(value)) onDividerChange(Math.max(0, Math.min(100, value)));
              }}
            />
          </label>
        ) : null}
        <div className="ws-tool__sep" />
        <button
          type="button"
          className={`ws-tool ws-tool--text${guides ? ' is-active' : ''}`}
          title="Toggle alignment guides"
          onClick={onToggleGuides}
        >Guides</button>
        <div className="ws-tool__sep" />
        <button
          type="button"
          className="ws-tool"
          title="Rotate 90° left"
          aria-label="Rotate 90° left"
          disabled={cropCommitBusy || processing}
          onClick={() => onRotationChange?.(((Number(settings?.rotation ?? 0) - 90) + 360) % 360)}
        >
          <RotateGlyph direction="left" />
        </button>
        <button
          type="button"
          className="ws-tool"
          title="Rotate 90° right"
          aria-label="Rotate 90° right"
          disabled={cropCommitBusy || processing}
          onClick={() => onRotationChange?.((Number(settings?.rotation ?? 0) + 90) % 360)}
        >
          <RotateGlyph direction="right" />
        </button>
        {Number(settings?.rotation ?? 0) !== 0 ? (
          <button
            type="button"
            className="ws-tool ws-tool--text"
            title="Reset rotation to 0°"
            disabled={cropCommitBusy || processing}
            onClick={() => onRotationChange?.(0)}
          >Reset {(((Number(settings?.rotation ?? 0)) % 360) + 360) % 360}°</button>
        ) : null}
        <div className="ws-tool__sep" />
        <button
          type="button"
          className="ws-tool ws-tool--text ws-tool--icon"
          aria-label="Flip horizontally"
          title="Flip horizontally (mirror left ↔ right). Updates source photo on disk."
          disabled={!image || processing || cropCommitBusy || flipBusy}
          onClick={() => onFlip?.('h')}
        >
          <FlipIcon axis="h" />
          <span>Flip H</span>
        </button>
        <button
          type="button"
          className="ws-tool ws-tool--text ws-tool--icon"
          aria-label="Flip vertically"
          title="Flip vertically (mirror top ↕ bottom). Updates source photo on disk."
          disabled={!image || processing || cropCommitBusy || flipBusy}
          onClick={() => onFlip?.('v')}
        >
          <FlipIcon axis="v" />
          <span>Flip V</span>
        </button>
        <button
          type="button"
          className="ws-tool ws-tool--text"
          aria-label="Auto-center and reframe"
          title="Auto-trim uneven margins and center the product on canvas"
          disabled={!image || processing || cropCommitBusy || flipBusy}
          onClick={() => onReframe?.()}
        >Reframe</button>
        <div className="ws-tool__sep" />
        <button
          type="button"
          className={`ws-tool ws-tool--text${cropMode ? ' is-active' : ''}`}
          title="Crop tool — draw or use the keyboard, then Apply crop"
          disabled={cropCommitBusy || processing}
          onClick={onToggleCropMode}
        >Crop</button>
        {(settings.sourceCropRect || settings.cropRect) && !cropMode ? (
          <button
            type="button"
            className="ws-tool ws-tool--text"
            title="Reset crop"
            onClick={() => onCropChange(null)}
          >Reset crop</button>
        ) : null}
      </div>

      {cropMode ? (
        <div className="ws-crop-bar">
          <button
            type="button"
            className="ws-tool ws-tool--text"
            disabled={cropCommitBusy || processing || !cropReady}
            onClick={createKeyboardCrop}
            title="Focus the crop area for keyboard movement and resizing"
          >
            {settings.sourceCropRect ? 'Adjust crop' : 'Create crop'}
          </button>
          <div className="ws-crop-bar__chips" role="radiogroup" aria-label="Crop aspect ratio">
            {ASPECT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={(settings.cropAspectRatio || 'free') === p.id}
                className={`segment${(settings.cropAspectRatio || 'free') === p.id ? ' is-active' : ''}`}
                disabled={cropApplying}
                onClick={() => onCropAspectChange?.(p.id)}
                title={p.id === 'free' ? 'Free — no aspect lock' : `Lock to ${p.id}`}
              >{p.label}</button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={settings.cropAspectRatio === 'custom'}
              className={`segment${settings.cropAspectRatio === 'custom' ? ' is-active' : ''}`}
              disabled={cropApplying}
              onClick={() => onCropAspectChange?.('custom')}
              title="Custom — set a numeric W:H ratio below"
            >Custom</button>
          </div>
          <div className="ws-crop-bar__straighten">
            <SliderField
              label="Straighten"
              value={Number(settings.cropStraighten || 0)}
              min={-45}
              max={45}
              step={0.1}
              suffix="°"
              onChange={(v) => onCropAspectChange?.(`__straighten:${v}`)}
            />
            {Number(settings.cropStraighten || 0) !== 0 ? (
              <button
                type="button"
                className="ws-tool ws-tool--text"
                disabled={cropApplying}
                onClick={() => onCropAspectChange?.('__straighten:0')}
                title="Reset to 0°"
              >Reset</button>
            ) : null}
          </div>

          {settings.cropAspectRatio === 'custom' || /^custom-/.test(settings.cropAspectRatio || '') ? (
            <div className="ws-crop-bar__custom">
              <input
                type="number"
                min="0.1"
                step="0.1"
                placeholder="W"
                value={customW}
                onChange={(e) => setCustomW(e.target.value)}
                aria-label="Custom ratio width"
              />
              <span>:</span>
              <input
                type="number"
                min="0.1"
                step="0.1"
                placeholder="H"
                value={customH}
                onChange={(e) => setCustomH(e.target.value)}
                aria-label="Custom ratio height"
              />
              <button
                type="button"
                className="ws-tool ws-tool--text"
                onClick={() => {
                  const w = Number(customW), h = Number(customH);
                  if (w > 0 && h > 0) onCropAspectChange?.(`custom-${w}:${h}`);
                }}
              >Apply ratio</button>
            </div>
          ) : null}

          <div className="ws-crop-bar__actions">
            <div className="ws-crop-bar__dest" role="radiogroup" aria-label="Crop output destination">
              <button
                type="button"
                role="radio"
                aria-checked={cropDestination === 'newImage'}
                className={`segment${cropDestination === 'newImage' ? ' is-active' : ''}`}
                onClick={() => setCropDestination('newImage')}
                title="Adds a cropped copy as a new product image — original raw is preserved."
              >Save as new</button>
              <button
                type="button"
                role="radio"
                aria-checked={cropDestination === 'overwrite'}
                className={`segment${cropDestination === 'overwrite' ? ' is-active' : ''}`}
                onClick={() => setCropDestination('overwrite')}
                title="Overwrites the source file on disk — no undo."
              >Overwrite source</button>
            </div>
            <button
              type="button"
              className="ws-tool ws-tool--text"
              onClick={onCancelCrop}
              disabled={cropApplying}
            >Cancel</button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => onApplyCrop?.(cropDestination)}
              disabled={!settings.sourceCropRect || cropCommitBusy || !cropReady}
            >{cropApplying ? 'Cropping…' : 'Apply crop'}</button>
          </div>
          <p id="workspace-crop-keys" className="ws-crop-bar__keyboard ws-hint">
            Focus the crop area: Enter/Space creates a crop · Arrows move 1px (Shift 10px) · Alt+Arrows resize.
          </p>
        </div>
      ) : null}
    </div>
  );
}
