import { useEffect, useRef, useState } from 'react';
import {
  elementBox,
  normalizeBarcodeHex,
  resolveBarcodeStyle,
  TWO_D_BARCODE_FORMATS,
} from './elementDefaults.js';
import { appImageSrc } from '../../lib/imageUrl.js';
import { renderBarcodeResult, formatBarcodeText } from './barcodePreview.js';
import {
  fitForElement, BACKDROP_FIT, INSET_BLUR_FIT, INSET_FOREGROUND_FIT,
} from './overlayFit.js';
import { previewMaxPx, createLatestGuard } from './overlayCanvas.js';

/** True while a modal dialog is open (the shared Modal / confirm() mark
 *  themselves `role="dialog" aria-modal="true"`). Designer shortcuts stand
 *  down then, so Backspace in a confirm cannot delete what is behind it. */
function dialogOpen() {
  try { return !!globalThis.document?.querySelector?.('[role="dialog"][aria-modal="true"]'); } catch { return false; }
}

/**
 * Text ink width in px, measured with a canvas 2D context — the editor's
 * counterpart of the server's measureTextInk (main/templateRenderer.js), so the
 * selection box and the drawn text are as wide as the exported text.
 */
const inkCache = new Map();
let measureCtx;
function measureTextInk(text, el) {
  const size = Math.max(8, Number(el?.font?.size ?? 48));
  const font = `${el?.font?.italic ? 'italic ' : ''}${el?.font?.weight ?? 'normal'} ${size}px ${el?.font?.family ?? 'Inter, "Helvetica Neue", Arial, sans-serif'}`;
  const key = `${font}\u0000${text}`;
  if (inkCache.has(key)) return inkCache.get(key);
  let width = null;
  try {
    if (measureCtx === undefined) {
      measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    }
    if (measureCtx) {
      measureCtx.font = font;
      const m = measureCtx.measureText(String(text));
      const ink = (m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? 0);
      width = ink > 0 ? ink : m.width;
    }
  } catch (_) {
    width = null;
  }
  if (inkCache.size > 500) inkCache.clear();
  inkCache.set(key, width);
  return width;
}

export function EditorCanvas({
  template,
  selectedId,
  onSelectElement,
  onChangeElement,
  backdropSrc,
  productContext,
  backdropProductId = null,
  snapToGrid = true,
  showBounds = false,
  placeholders = false,
  onToggleSnap,
  onToggleBounds,
  onTogglePlaceholders,
  onDuplicateWithPatch,
}) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [canvasSize, setCanvasSize] = useState({ w: 600, h: 600 });
  const [guides, setGuides] = useState([]);
  const [hudText, setHudText] = useState(null);

  // Canvas zoom & pan state (view-only, does not mutate template).
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState(null);

  const [truthfulPng, setTruthfulPng] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const isInteractingRef = useRef(false);
  isInteractingRef.current = isInteracting;
  const [liveId, setLiveId] = useState(null);
  const previewTimerRef = useRef(null);
  const truthfulPngRef = useRef(null);
  const previewGuardRef = useRef(null);
  if (!previewGuardRef.current) previewGuardRef.current = createLatestGuard();

  const previewKey = `${template?.id ?? ''}|${backdropProductId ?? ''}|${backdropSrc ?? ''}`;
  const lastKeyRef = useRef(previewKey);
  if (lastKeyRef.current !== previewKey) {
    lastKeyRef.current = previewKey;
    previewGuardRef.current.invalidate();
  }
  useEffect(() => {
    const prev = truthfulPngRef.current;
    truthfulPngRef.current = null;
    setTruthfulPng(null);
    setLiveId(null);
    if (prev) URL.revokeObjectURL(prev);
  }, [previewKey]);

  useEffect(() => {
    if (zoom <= 1) {
      setPan((p) => (p.x === 0 && p.y === 0 ? p : { x: 0, y: 0 }));
      setPanDrag(null);
    }
  }, [zoom]);

  useEffect(() => {
    if (!panDrag) return undefined;
    function onMove(e) {
      setPan({
        x: panDrag.origX + (e.clientX - panDrag.startX),
        y: panDrag.origY + (e.clientY - panDrag.startY),
      });
    }
    function onUp() { setPanDrag(null); }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [panDrag]);

  // Safety release so interaction cannot get stuck if window loses focus mid-drag.
  useEffect(() => {
    function onUp() { setIsInteracting(false); }
    function onHidden() { if (document.visibilityState === 'hidden') onUp(); }
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onUp);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('blur', onUp);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, []);

  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const maxPx = previewMaxPx(canvasSize.w, canvasSize.h, dpr);

  useEffect(() => {
    if (!template || !backdropProductId) return undefined;
    if (isInteracting) return undefined;
    if (typeof window?.api?.templates?.renderPreview !== 'function') return undefined;

    setPreviewBusy(true);
    const guard = previewGuardRef.current;
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
    previewTimerRef.current = setTimeout(async () => {
      const stamp = guard.next();
      try {
        const result = await window.api.templates.renderPreview({
          template,
          productId: backdropProductId,
          maxPx,
        });
        if (!guard.isLatest(stamp)) return;
        const bytes = result?.bytes;
        if (!bytes) {
          if (!isInteractingRef.current) setLiveId(null);
          return;
        }
        const blob = new Blob([bytes], { type: result?.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png' });
        const url = URL.createObjectURL(blob);
        const prev = truthfulPngRef.current;
        truthfulPngRef.current = url;
        setTruthfulPng(url);
        if (!isInteractingRef.current) setLiveId(null);
        if (prev) {
          setTimeout(() => URL.revokeObjectURL(prev), 0);
        }
      } catch (_err) {
        if (guard.isLatest(stamp) && !isInteractingRef.current) setLiveId(null);
      } finally {
        if (guard.isLatest(stamp)) setPreviewBusy(false);
      }
    }, 250);
    return () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      guard.invalidate();
    };
  }, [template, backdropProductId, isInteracting, maxPx, previewKey]);

  useEffect(() => () => {
    const url = truthfulPngRef.current;
    if (url) URL.revokeObjectURL(url);
    truthfulPngRef.current = null;
  }, []);

  const showTruthful = !!truthfulPng && !!backdropProductId && !placeholders;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    function recompute() {
      const BAR_RESERVE = 40;
      const availW = wrap.clientWidth - 48;
      const availH = wrap.clientHeight - 48 - BAR_RESERVE;
      if (availW <= 0 || availH <= 0) return;
      const aspect = template.canvasWidth / template.canvasHeight;
      let w;
      let h;
      if (availW / availH > aspect) {
        h = availH;
        w = h * aspect;
      } else {
        w = availW;
        h = w / aspect;
      }
      setCanvasSize({ w, h });
    }
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [template.canvasWidth, template.canvasHeight]);

  // Arrow-key nudging + Esc deselect (when no modal or input owns focus).
  useEffect(() => {
    function onKey(e) {
      const tag = (e.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.target?.isContentEditable) return;
      if (e.defaultPrevented || dialogOpen()) return;
      if (e.key === 'Escape' && selectedId) {
        e.preventDefault();
        onSelectElement(null);
        return;
      }
      if (!selectedId) return;
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const d = arrows[e.key];
      if (!d) return;
      e.preventDefault();
      const el = template.elements.find((x) => x.id === selectedId);
      if (!el) return;
      const stepPx = e.shiftKey ? 10 : 1;
      const dx = d[0] * stepPx / canvasSize.w;
      const dy = d[1] * stepPx / canvasSize.h;
      const nx = Math.max(0, Math.min(1, (el.x ?? 0) + dx));
      const ny = Math.max(0, Math.min(1, (el.y ?? 0) + dy));
      onChangeElement(selectedId, { x: nx, y: ny });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, template.elements, canvasSize, onChangeElement, onSelectElement]);

  function onBgPointerDown(e) {
    if (e.target === canvasRef.current || e.target === wrapRef.current) {
      onSelectElement(null);
      if (zoom > 1 && e.target === wrapRef.current) {
        e.preventDefault();
        setPanDrag({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
      }
    }
  }

  function handleWrapWheel(e) {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((z) => Math.max(0.5, Math.min(3, Math.round((z + step) * 100) / 100)));
  }

  function handleInteractStart(id) {
    setIsInteracting(true);
    setLiveId(id);
  }

  function handleInteractEnd(committed) {
    setIsInteracting(false);
    if (!committed) setLiveId(null);
  }

  const inset = (template.inset && template.inset.enabled) ? template.inset : null;
  const insetBound = inset
    ? Math.round(Math.min(canvasSize.w, canvasSize.h) * Math.max(0.3, Math.min(1, inset.scale ?? 0.85)))
    : 0;

  // Precompute sibling boxes using the real elementBox math so Smart Guides
  // snap accurately against text elements too, not just 0x0 anchor points.
  const allBoxes = (template.elements || [])
    .filter((x) => x.visible !== false)
    .map((sib) => {
      const sibFilled = (sib.type === 'text' || sib.type === 'barcode')
        ? fillTokens(sib.content ?? '', productContext)
        : null;
      return {
        id: sib.id,
        ...elementBox(sib, canvasSize.w, canvasSize.h, sibFilled, template.canvasWidth, template.canvasHeight, measureTextInk),
      };
    });

  return (
    <div
      ref={wrapRef}
      className={`ovl-canvas-wrap${zoom > 1 ? ' is-pannable' : ''}${panDrag ? ' is-panning' : ''}`}
      onPointerDown={onBgPointerDown}
      onWheel={handleWrapWheel}
    >
      <div
        className="ovl-canvas-stage"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          ...(panDrag ? { transition: 'none' } : {}),
        }}
      >
        <div
          ref={canvasRef}
          className={`ovl-canvas${snapToGrid ? ' ovl-canvas--gridded' : ''}${showBounds ? ' ovl-canvas--bounds' : ''}${showTruthful ? ' ovl-canvas--truthful' : ''}${liveId ? ' ovl-canvas--dragging' : ''}${placeholders ? ' ovl-canvas--placeholders' : ''}${backdropSrc && !placeholders ? '' : ' ovl-canvas--empty'}`}
          style={{ width: canvasSize.w, height: canvasSize.h }}
        >
          {backdropSrc && !placeholders ? (
            inset ? (
              <div
                className="ovl-canvas__backdrop ovl-canvas__inset"
                style={inset.fillMode === 'color'
                  ? { background: inset.fillColor || '#FFFFFF' }
                  : undefined}
              >
                {inset.fillMode === 'blur' && (
                  <img
                    className="ovl-canvas__inset-blur"
                    src={backdropSrc}
                    alt=""
                    draggable={false}
                    data-fit={INSET_BLUR_FIT}
                    style={{ objectFit: INSET_BLUR_FIT }}
                  />
                )}
                <img
                  className="ovl-canvas__inset-fg"
                  src={backdropSrc}
                  alt=""
                  draggable={false}
                  data-fit={INSET_FOREGROUND_FIT}
                  style={{ width: insetBound, height: insetBound, objectFit: INSET_FOREGROUND_FIT }}
                />
              </div>
            ) : (
              <img
                className="ovl-canvas__backdrop"
                src={backdropSrc}
                alt=""
                draggable={false}
                data-fit={BACKDROP_FIT}
                style={{ objectFit: BACKDROP_FIT }}
              />
            )
          ) : (
            <div className="ovl-canvas__backdrop ovl-canvas__backdrop--checker" />
          )}

          {showTruthful ? (
            <img
              className="ovl-canvas__truthful"
              src={truthfulPng}
              alt=""
              draggable={false}
            />
          ) : null}

          {template.elements.map((el) => (
            <ElementOverlay
              key={el.id}
              element={el}
              canvasW={canvasSize.w}
              canvasH={canvasSize.h}
              designW={template.canvasWidth}
              designH={template.canvasHeight}
              selected={el.id === selectedId}
              live={el.id === liveId}
              onInteractStart={() => handleInteractStart(el.id)}
              onInteractEnd={handleInteractEnd}
              onSelect={() => onSelectElement(el.id)}
              onChange={(patch) => onChangeElement(el.id, patch)}
              onDuplicateWithPatch={onDuplicateWithPatch ? (patch) => onDuplicateWithPatch(el.id, patch) : null}
              productContext={productContext}
              placeholders={placeholders}
              snapToGrid={snapToGrid}
              siblingBoxes={allBoxes.filter((b) => b.id !== el.id)}
              onGuides={setGuides}
              onHudChange={setHudText}
            />
          ))}

          {guides.map((g, i) => (
            <div
              key={i}
              className="ovl-canvas__guide"
              style={g.axis === 'x'
                ? { left: g.pos, top: 0, width: 1, height: '100%' }
                : { top: g.pos, left: 0, height: 1, width: '100%' }}
            />
          ))}
        </div>
      </div>

      <div className="ovl-canvas__bar">
        <div className="ovl-canvas__zoom">
          <button
            type="button"
            className="ovl-canvas__bar-btn"
            disabled={zoom <= 0.5}
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
            title="Zoom out"
            aria-label="Zoom out"
          >
            −
          </button>
          <span className="ovl-canvas__zoom-val">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="ovl-canvas__bar-btn"
            disabled={zoom >= 3}
            onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
            title="Zoom in"
            aria-label="Zoom in"
          >
            +
          </button>
          {zoom !== 1 ? (
            <button
              type="button"
              className="ovl-canvas__bar-btn"
              onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
              title="Reset canvas zoom"
            >
              Fit
            </button>
          ) : null}
        </div>

        {(onToggleSnap || onToggleBounds || onTogglePlaceholders) ? (
          <div className="ovl-canvas__toggles">
            {onToggleSnap ? (
              <button
                type="button"
                className={`ovl-canvas__bar-btn${snapToGrid ? ' is-active' : ''}`}
                onClick={onToggleSnap}
                aria-pressed={snapToGrid}
                title="Snap to grid & smart alignment guides"
              >
                Snap
              </button>
            ) : null}
            {onToggleBounds ? (
              <button
                type="button"
                className={`ovl-canvas__bar-btn${showBounds ? ' is-active' : ''}`}
                onClick={onToggleBounds}
                aria-pressed={showBounds}
                title="Show bounding boxes for all elements"
              >
                Bounds
              </button>
            ) : null}
            {onTogglePlaceholders ? (
              <button
                type="button"
                className={`ovl-canvas__bar-btn${placeholders ? ' is-active' : ''}`}
                onClick={onTogglePlaceholders}
                aria-pressed={placeholders}
                title="Layout placeholder view"
              >
                Placeholders
              </button>
            ) : null}
          </div>
        ) : null}

        {hudText ? <span className="ovl-canvas__hud">{hudText}</span> : null}

        <div className="ovl-canvas__meta">
          Design canvas: {template.canvasWidth} × {template.canvasHeight}
          {placeholders ? (
            <span className="ovl-canvas__preview-status">
              {' '}· <span className="ovl-canvas__preview-dot ovl-canvas__preview-dot--approx" /> Placeholders — layout only
            </span>
          ) : backdropProductId ? (
            <span className="ovl-canvas__preview-status">
              {previewBusy
                ? <>· <span className="ovl-canvas__preview-dot ovl-canvas__preview-dot--busy" /> Updating preview…</>
                : showTruthful && !liveId
                  ? <>· <span className="ovl-canvas__preview-dot ovl-canvas__preview-dot--live" /> Export preview</>
                  : <>· <span className="ovl-canvas__preview-dot ovl-canvas__preview-dot--approx" /> Live edit preview</>}
            </span>
          ) : (
            <span className="ovl-canvas__preview-status muted">
              {' '}· Pick a preview product above
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ElementOverlay({
  element,
  canvasW,
  canvasH,
  designW,
  designH,
  selected,
  live = false,
  onInteractStart,
  onInteractEnd,
  onSelect,
  onChange,
  onDuplicateWithPatch,
  productContext,
  placeholders,
  snapToGrid,
  siblingBoxes,
  onGuides,
  onHudChange,
}) {
  const [localPatch, setLocalPatch] = useState(null);
  const localPatchRef = useRef(null);
  const waitingCommitRef = useRef(false);
  const dragState = useRef(null);
  const rafRef = useRef(null);
  const pendingMoveRef = useRef(null);
  const [liveHud, setLiveHud] = useState(null);
  const [editingText, setEditingText] = useState(false);
  const [textDraft, setTextDraft] = useState('');

  // Hold the dropped localPatch briefly until parent updates `element`, so
  // releasing a drag/resize/rotate never flashes back for one frame.
  useEffect(() => {
    if (waitingCommitRef.current) {
      waitingCommitRef.current = false;
      localPatchRef.current = null;
      setLocalPatch(null);
    }
  }, [element]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const effectiveElement = localPatch
    ? {
        ...element,
        ...localPatch,
        font: localPatch.font ? { ...(element.font ?? {}), ...localPatch.font } : element.font,
      }
    : element;

  const filledContent = (effectiveElement.type === 'text' || effectiveElement.type === 'barcode')
    ? fillTokens(effectiveElement.content ?? '', productContext)
    : null;
  const box = elementBox(effectiveElement, canvasW, canvasH, filledContent, designW, designH, measureTextInk);
  const rotation = Number(effectiveElement.rotation ?? 0);
  const isHidden = effectiveElement.visible === false;
  const isLocked = effectiveElement.locked === true;

  function bboxToProps(newLeft, newTop, newWidth, newHeight, anchor) {
    const ax = anchor === 'tl' || anchor === 'bl' || anchor === 'lc' ? 0
             : anchor === 'tc' || anchor === 'bc' || anchor === 'c'  ? 0.5
             : 1;
    const ay = anchor === 'tl' || anchor === 'tr' || anchor === 'tc' ? 0
             : anchor === 'lc' || anchor === 'rc' || anchor === 'c'  ? 0.5
             : 1;
    return {
      x: (newLeft + newWidth * ax) / canvasW,
      y: (newTop + newHeight * ay) / canvasH,
      width: newWidth / canvasW,
      height: newHeight / canvasH,
    };
  }

  function applyLocal(patch, hud) {
    localPatchRef.current = patch;
    setLocalPatch(patch);
    setLiveHud(hud || null);
    if (hud) onHudChange?.(hud);
  }

  function startInlineTextEdit() {
    if (isLocked || element.type !== 'text' || placeholders) return;
    setTextDraft(String(element.content ?? ''));
    setEditingText(true);
  }

  function commitInlineTextEdit(save) {
    setEditingText(false);
    if (save && textDraft !== element.content) {
      onChange({ content: textDraft });
    }
  }

  function onBodyPointerDown(e) {
    if (editingText) return;
    e.stopPropagation();
    onSelect();
    if (!canvasW || isLocked) return;
    const wrapper = e.currentTarget;
    wrapper.setPointerCapture?.(e.pointerId);
    const canvasRect = wrapper.parentElement.getBoundingClientRect();
    const mouseFracX = (e.clientX - canvasRect.left) / canvasRect.width;
    const mouseFracY = (e.clientY - canvasRect.top) / canvasRect.height;
    dragState.current = {
      mode: 'move',
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetX: mouseFracX - (element.x ?? 0),
      grabOffsetY: mouseFracY - (element.y ?? 0),
      duplicateOnDrop: !!e.altKey,
    };
  }

  function onResizePointerDown(dir, e) {
    e.stopPropagation();
    e.preventDefault();
    if (!canvasW) return;
    onInteractStart?.();
    const wrapper = e.currentTarget.parentElement;
    wrapper.setPointerCapture?.(e.pointerId);
    const canvasRect = wrapper.parentElement.getBoundingClientRect();
    const scaleX = canvasW / (canvasRect.width || canvasW);
    const scaleY = canvasH / (canvasRect.height || canvasH);
    dragState.current = {
      mode: 'resize',
      moved: false,
      dir,
      anchor: element.anchor || 'tl',
      startMouseX: (e.clientX - canvasRect.left) * scaleX,
      startMouseY: (e.clientY - canvasRect.top) * scaleY,
      startLeft: box.left,
      startTop: box.top,
      startWidth: box.width,
      startHeight: box.height,
      rotation,
      origFontSize: Number(element.font?.size ?? 48),
      isText: element.type === 'text',
      hadExplicitSize: !!(element.width || element.height),
    };
  }

  function onRotatePointerDown(e) {
    e.stopPropagation();
    e.preventDefault();
    if (!canvasW) return;
    onInteractStart?.();
    const wrapper = e.currentTarget.parentElement;
    wrapper.setPointerCapture?.(e.pointerId);
    const canvasRect = wrapper.parentElement.getBoundingClientRect();
    const scaleX = canvasW / (canvasRect.width || canvasW);
    const scaleY = canvasH / (canvasRect.height || canvasH);
    dragState.current = {
      mode: 'rotate',
      moved: false,
      centerX: box.left + box.width / 2,
      centerY: box.top + box.height / 2,
      startAngle: angleFromCenter(
        (e.clientX - canvasRect.left) * scaleX,
        (e.clientY - canvasRect.top) * scaleY,
        box.left + box.width / 2,
        box.top + box.height / 2,
      ),
      initialRotation: rotation,
    };
  }

  function processPointerMove(snap) {
    const st = dragState.current;
    if (!st) return;
    const {
      canvasRect,
      clientX,
      clientY,
      shiftKey,
      metaKey,
      ctrlKey,
    } = snap;
    const scaleX = canvasW / (canvasRect.width || canvasW);
    const scaleY = canvasH / (canvasRect.height || canvasH);
    const mouseX = (clientX - canvasRect.left) * scaleX;
    const mouseY = (clientY - canvasRect.top) * scaleY;

    if (st.mode === 'move') {
      if (!st.moved) {
        if (Math.hypot(clientX - st.startClientX, clientY - st.startClientY) <= 2) return;
        st.moved = true;
        onInteractStart?.();
      }
      const mouseFracX = (clientX - canvasRect.left) / canvasRect.width;
      const mouseFracY = (clientY - canvasRect.top) / canvasRect.height;
      let nx = mouseFracX - st.grabOffsetX;
      let ny = mouseFracY - st.grabOffsetY;

      if (canvasW && canvasH && box.width <= canvasW && box.height <= canvasH) {
        const liveBox = anchorToBbox(nx, ny, box.width, box.height, element.anchor, canvasW, canvasH);
        const clampedLeft = Math.max(0, Math.min(canvasW - box.width, liveBox.left));
        const clampedTop = Math.max(0, Math.min(canvasH - box.height, liveBox.top));
        const back = bboxToAnchor(clampedLeft, clampedTop, box.width, box.height, element.anchor, canvasW, canvasH);
        nx = back.x;
        ny = back.y;
      } else {
        nx = Math.max(0, Math.min(1, nx));
        ny = Math.max(0, Math.min(1, ny));
      }

      const bypassSnap = metaKey || ctrlKey;
      if (canvasW && canvasH && !bypassSnap) {
        const liveBbox = anchorToBbox(nx, ny, box.width, box.height, element.anchor, canvasW, canvasH);
        const { bbox: snappedBbox, guides: newGuides } = applySnap(liveBbox, siblingBoxes || [], canvasW, canvasH, snapToGrid);
        const back = bboxToAnchor(snappedBbox.left, snappedBbox.top, box.width, box.height, element.anchor, canvasW, canvasH);
        nx = back.x;
        ny = back.y;
        onGuides?.(newGuides);
      } else if (bypassSnap) {
        onGuides?.([]);
      }
      applyLocal(
        { x: nx, y: ny },
        `${st.duplicateOnDrop ? 'Duplicate · ' : ''}X ${(nx * 100).toFixed(1)}% · Y ${(ny * 100).toFixed(1)}%`,
      );
      return;
    }

    if (st.mode === 'resize') {
      st.moved = true;
      const ctrl = HANDLE_EDGES[st.dir];
      const rawDx = mouseX - st.startMouseX;
      const rawDy = mouseY - st.startMouseY;
      const rad = (-st.rotation * Math.PI) / 180;
      const dx = st.rotation ? (rawDx * Math.cos(rad) - rawDy * Math.sin(rad)) : rawDx;
      const dy = st.rotation ? (rawDx * Math.sin(rad) + rawDy * Math.cos(rad)) : rawDy;

      const isCorner = st.dir.length === 2;
      if (st.isText && isCorner && !st.hadExplicitSize) {
        const signX = ctrl.left ? -1 : 1;
        const signY = ctrl.top ? -1 : 1;
        const rx = (st.startWidth + signX * dx) / Math.max(20, st.startWidth);
        const ry = (st.startHeight + signY * dy) / Math.max(16, st.startHeight);
        const scale = Math.abs(rx - 1) >= Math.abs(ry - 1) ? rx : ry;
        const nextSize = Math.max(8, Math.min(400, Math.round(st.origFontSize * Math.max(0.15, scale))));
        applyLocal(
          { font: { ...(element.font ?? {}), size: nextSize } },
          `Font ${nextSize}px`,
        );
        return;
      }

      let newLeft = st.startLeft;
      let newTop = st.startTop;
      let newRight = st.startLeft + st.startWidth;
      let newBottom = st.startTop + st.startHeight;
      if (ctrl.top)    newTop    = st.startTop + dy;
      if (ctrl.bottom) newBottom = st.startTop + st.startHeight + dy;
      if (ctrl.left)   newLeft   = st.startLeft + dx;
      if (ctrl.right)  newRight  = st.startLeft + st.startWidth + dx;

      if (shiftKey && isCorner && st.startHeight > 0) {
        const aspect = st.startWidth / st.startHeight;
        const rawW = newRight - newLeft;
        const rawH = newBottom - newTop;
        if (Math.abs(dx) / Math.max(1, st.startWidth) >= Math.abs(dy) / Math.max(1, st.startHeight)) {
          const targetH = rawW / aspect;
          if (ctrl.top) newTop = newBottom - targetH;
          else newBottom = newTop + targetH;
        } else {
          const targetW = rawH * aspect;
          if (ctrl.left) newLeft = newRight - targetW;
          else newRight = newLeft + targetW;
        }
      }

      const MIN = 8;
      if (newRight - newLeft < MIN) {
        if (ctrl.left)  newLeft  = newRight - MIN;
        if (ctrl.right) newRight = newLeft  + MIN;
      }
      if (newBottom - newTop < MIN) {
        if (ctrl.top)    newTop    = newBottom - MIN;
        if (ctrl.bottom) newBottom = newTop    + MIN;
      }
      const w = newRight - newLeft;
      const h = newBottom - newTop;
      const next = bboxToProps(newLeft, newTop, w, h, st.anchor);
      applyLocal(
        next,
        `W ${((w / canvasW) * 100).toFixed(1)}% × H ${((h / canvasH) * 100).toFixed(1)}%`,
      );
      return;
    }

    if (st.mode === 'rotate') {
      st.moved = true;
      const ang = angleFromCenter(mouseX, mouseY, st.centerX, st.centerY);
      const delta = ang - st.startAngle;
      let next = st.initialRotation + delta;
      if (shiftKey) {
        next = Math.round(next / 15) * 15;
      }
      next = ((next + 180) % 360 + 360) % 360 - 180;
      applyLocal({ rotation: Math.round(next * 10) / 10 }, `${Math.round(next)}°`);
    }
  }

  function onPointerMove(e) {
    if (!dragState.current) return;
    const canvasRect = e.currentTarget.parentElement.getBoundingClientRect();
    pendingMoveRef.current = {
      canvasRect,
      clientX: e.clientX,
      clientY: e.clientY,
      shiftKey: !!e.shiftKey,
      metaKey: !!e.metaKey,
      ctrlKey: !!e.ctrlKey,
    };
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const pending = pendingMoveRef.current;
      pendingMoveRef.current = null;
      if (pending) processPointerMove(pending);
    });
  }

  function onPointerUp(e) {
    if (!dragState.current) return;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pendingMoveRef.current) {
      const pending = pendingMoveRef.current;
      pendingMoveRef.current = null;
      processPointerMove(pending);
    }
    const st = dragState.current;
    const patch = localPatchRef.current;
    dragState.current = null;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch (_) {}
    onGuides?.([]);
    onHudChange?.(null);
    setLiveHud(null);

    if (patch && st.moved) {
      waitingCommitRef.current = true;
      if (st.mode === 'move' && st.duplicateOnDrop && onDuplicateWithPatch) {
        waitingCommitRef.current = false;
        localPatchRef.current = null;
        setLocalPatch(null);
        onDuplicateWithPatch(patch);
      } else {
        onChange(patch);
      }
      onInteractEnd?.(true);
    } else {
      waitingCommitRef.current = false;
      localPatchRef.current = null;
      setLocalPatch(null);
      onInteractEnd?.(false);
    }
  }

  const transformStr = `translate3d(${box.left}px, ${box.top}px, 0)${rotation ? ` rotate(${rotation}deg)` : ''}`;

  return (
    <div
      className={`ovl-element${selected ? ' is-selected' : ''}${live ? ' is-live' : ''}${isHidden ? ' is-hidden' : ''}${isLocked ? ' is-locked' : ''}${editingText ? ' is-editing' : ''}`}
      style={{
        left: 0,
        top: 0,
        width: box.width,
        height: box.height,
        transform: transformStr,
      }}
      onPointerDown={onBodyPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      onDoubleClick={(e) => {
        e.stopPropagation();
        startInlineTextEdit();
      }}
    >
      {editingText ? (
        <textarea
          className="ovl-element__inline-input"
          autoFocus
          value={textDraft}
          onChange={(e) => setTextDraft(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={() => commitInlineTextEdit(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              commitInlineTextEdit(false);
            } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              commitInlineTextEdit(true);
            }
          }}
          style={{
            fontFamily: effectiveElement.font?.family ?? 'Inter, sans-serif',
            fontSize: `${Math.max(10, Number(effectiveElement.font?.size ?? 48) * (designW > 0 && canvasW > 0 ? canvasW / designW : 1))}px`,
            fontWeight: effectiveElement.font?.weight ?? 'normal',
            fontStyle: effectiveElement.font?.italic ? 'italic' : 'normal',
            color: effectiveElement.font?.color ?? '#000',
            textAlign: effectiveElement.align ?? 'left',
          }}
        />
      ) : (
        <ElementContent
          element={effectiveElement}
          box={box}
          productContext={productContext}
          canvasW={canvasW}
          canvasH={canvasH}
          designW={designW}
          designH={designH}
          filledContent={filledContent}
          placeholders={placeholders}
        />
      )}
      {liveHud ? (
        <div className="ovl-element__hud" aria-hidden="true">{liveHud}</div>
      ) : null}
      {selected && !isLocked && !editingText ? (
        <>
          <div className="ovl-element__anchor-dot" data-anchor={effectiveElement.anchor} />
          {HANDLE_DIRS.map((dir) => (
            <ResizeHandle
              key={dir}
              dir={dir}
              onPointerDown={(e) => onResizePointerDown(dir, e)}
            />
          ))}
          <div className="ovl-element__rot-stick" />
          <div
            className="ovl-element__rot-knob"
            onPointerDown={onRotatePointerDown}
            title={`Rotate (Shift = snap to 15°). Current: ${Math.round(rotation)}°`}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M13 8a5 5 0 1 1-1.35-3.42M13 2.5v2.6h-2.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </>
      ) : selected && isLocked ? (
        <div className="ovl-element__anchor-dot" data-anchor={effectiveElement.anchor} />
      ) : null}
    </div>
  );
}

const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const HANDLE_EDGES = {
  nw: { top: true, left: true },
  n:  { top: true },
  ne: { top: true, right: true },
  e:  { right: true },
  se: { bottom: true, right: true },
  s:  { bottom: true },
  sw: { bottom: true, left: true },
  w:  { left: true },
};

function ResizeHandle({ dir, onPointerDown }) {
  const isCorner = dir.length === 2;
  const isHorizontalEdge = dir === 'n' || dir === 's';
  const isVerticalEdge = dir === 'e' || dir === 'w';
  const style = {};
  if (dir.includes('n')) style.top = isCorner ? -5 : -3;
  if (dir.includes('s')) style.bottom = isCorner ? -5 : -3;
  if (dir.includes('w')) style.left = isCorner ? -5 : -3;
  if (dir.includes('e')) style.right = isCorner ? -5 : -3;
  if (isHorizontalEdge) { style.left = '50%'; style.transform = 'translateX(-50%)'; }
  if (isVerticalEdge) { style.top = '50%'; style.transform = 'translateY(-50%)'; }
  const cursor = (dir === 'nw' || dir === 'se') ? 'nwse-resize'
              : (dir === 'ne' || dir === 'sw') ? 'nesw-resize'
              : (dir === 'n' || dir === 's') ? 'ns-resize'
              : 'ew-resize';
  const shapeClass = isCorner
    ? 'ovl-element__resize--corner'
    : isHorizontalEdge
      ? 'ovl-element__resize--edge-h'
      : 'ovl-element__resize--edge-v';
  return (
    <div
      className={`ovl-element__resize ${shapeClass}`}
      data-dir={dir}
      style={{ ...style, cursor }}
      onPointerDown={onPointerDown}
    />
  );
}

function angleFromCenter(x, y, cx, cy) {
  return Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90;
}

const SNAP_THRESHOLD_PX = 5;

function anchorToBbox(xFrac, yFrac, widthPx, heightPx, anchor, canvasW, canvasH) {
  const ax = xFrac * canvasW;
  const ay = yFrac * canvasH;
  const offX = anchor === 'tl' || anchor === 'bl' || anchor === 'lc' ? 0
             : anchor === 'tc' || anchor === 'bc' || anchor === 'c'  ? 0.5
             : 1;
  const offY = anchor === 'tl' || anchor === 'tr' || anchor === 'tc' ? 0
             : anchor === 'lc' || anchor === 'rc' || anchor === 'c'  ? 0.5
             : 1;
  return {
    left: ax - widthPx * offX,
    top: ay - heightPx * offY,
    width: widthPx,
    height: heightPx,
  };
}

function bboxToAnchor(left, top, widthPx, heightPx, anchor, canvasW, canvasH) {
  const offX = anchor === 'tl' || anchor === 'bl' || anchor === 'lc' ? 0
             : anchor === 'tc' || anchor === 'bc' || anchor === 'c'  ? 0.5
             : 1;
  const offY = anchor === 'tl' || anchor === 'tr' || anchor === 'tc' ? 0
             : anchor === 'lc' || anchor === 'rc' || anchor === 'c'  ? 0.5
             : 1;
  return {
    x: (left + widthPx * offX) / canvasW,
    y: (top + heightPx * offY) / canvasH,
  };
}

function applySnap(bbox, siblingBoxes, canvasW, canvasH, snapToGrid) {
  const guides = [];
  let { left, top } = bbox;
  const { width, height } = bbox;

  const myL = left;
  const myR = left + width;
  const myCX = left + width / 2;
  const myT = top;
  const myB = top + height;
  const myCY = top + height / 2;

  const snapLines = [
    { axis: 'x', pos: canvasW / 2 },
    { axis: 'x', pos: canvasW * 0.05 },
    { axis: 'x', pos: canvasW * 0.95 },
    { axis: 'y', pos: canvasH / 2 },
    { axis: 'y', pos: canvasH * 0.05 },
    { axis: 'y', pos: canvasH * 0.95 },
  ];
  for (const sBox of siblingBoxes || []) {
    snapLines.push(
      { axis: 'x', pos: sBox.left },
      { axis: 'x', pos: sBox.left + sBox.width },
      { axis: 'x', pos: sBox.left + sBox.width / 2 },
      { axis: 'y', pos: sBox.top },
      { axis: 'y', pos: sBox.top + sBox.height },
      { axis: 'y', pos: sBox.top + sBox.height / 2 },
    );
  }

  let bestX = null;
  let bestY = null;
  for (const sl of snapLines) {
    const myCandidates = sl.axis === 'x' ? [myL, myR, myCX] : [myT, myB, myCY];
    for (let i = 0; i < myCandidates.length; i++) {
      const move = sl.pos - myCandidates[i];
      if (Math.abs(move) <= SNAP_THRESHOLD_PX) {
        if (sl.axis === 'x') {
          if (!bestX || Math.abs(move) < Math.abs(bestX.delta)) {
            bestX = { delta: move, line: { axis: 'x', pos: sl.pos } };
          }
        } else if (!bestY || Math.abs(move) < Math.abs(bestY.delta)) {
          bestY = { delta: move, line: { axis: 'y', pos: sl.pos } };
        }
      }
    }
  }

  if (bestX) { left += bestX.delta; guides.push(bestX.line); }
  if (bestY) { top  += bestY.delta; guides.push(bestY.line); }

  if (snapToGrid) {
    const gridX = canvasW / 100;
    const gridY = canvasH / 100;
    if (!bestX && gridX > 0) left = Math.round(left / gridX) * gridX;
    if (!bestY && gridY > 0) top = Math.round(top / gridY) * gridY;
  }

  left = Math.max(0, Math.min(canvasW - width, left));
  top = Math.max(0, Math.min(canvasH - height, top));

  return { bbox: { left, top, width, height }, guides };
}

export function ElementContent({ element, box, productContext, canvasW, canvasH, designW, designH, filledContent, placeholders = false }) {
  if (placeholders) {
    return (
      <div className="ovl-element__placeholder">
        <span className="ovl-element__placeholder-label">
          {describeElementForPlaceholder(element)}
        </span>
        <span className="ovl-element__placeholder-size">
          {Math.max(1, Math.round(((element.width ?? (box?.width ?? 0) / (canvasW || 1)) * 100)))}
          {' × '}
          {Math.max(1, Math.round(((element.height ?? (box?.height ?? 0) / (canvasH || 1)) * 100)))}
          {' %'}
        </span>
      </div>
    );
  }
  if (element.type === 'text') {
    const filled = filledContent ?? fillTokens(element.content ?? '', productContext);
    const k = designW > 0 && canvasW > 0 ? canvasW / designW : 1;
    const fontPx = Math.max(8, Number(element.font?.size ?? 48)) * k;
    const padding = (element.bg?.padding ?? 0) * k;
    const radius = (element.bg?.radius ?? 0) * k;
    const align = element.align ?? 'left';
    const bgColor = element.bg?.color ?? null;
    const textOpacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
    return (
      <div
        className="ovl-element__text"
        style={{
          padding: `${padding}px`,
          background: bgColor ? hexWithOpacity(bgColor, element.bg?.opacity ?? 1) : 'transparent',
          borderRadius: `${radius}px`,
          fontFamily: element.font?.family ?? 'Inter, sans-serif',
          fontSize: `${fontPx}px`,
          fontWeight: element.font?.weight ?? 'normal',
          fontStyle: element.font?.italic ? 'italic' : 'normal',
          color: element.font?.color ?? '#000',
          textAlign: align,
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          whiteSpace: element.width ? 'pre-wrap' : 'pre',
        }}
      >
        {filled ? (
          <span style={{ opacity: textOpacity }}>{filled}</span>
        ) : (
          <span className="ovl-element__text-empty">{element.content || '(empty)'}</span>
        )}
      </div>
    );
  }

  if (element.type === 'barcode') {
    const content = filledContent ?? fillTokens(element.content ?? '', productContext);
    const format = element.format ?? 'code128';
    const is2D = TWO_D_BARCODE_FORMATS.has(format);
    const style = resolveBarcodeStyle(element);
    const isClassic = !is2D && style === 'classic';
    const showModernText = !is2D && style === 'modern';
    const barHex = normalizeBarcodeHex(element.barColor, '#000000');
    const textHex = normalizeBarcodeHex(element.textColor, barHex);
    const transparentPlate = Boolean(element.transparentPlate);
    const k = designW > 0 && canvasW > 0 ? canvasW / designW : 1;
    const padding = element.bg?.color ? (element.bg?.padding ?? 0) * k : 0;
    const radius = (element.bg?.radius ?? 0) * k;
    const bgColor = element.bg?.color ?? (transparentPlate ? null : '#FFFFFF');
    const bgOpacity = element.bg?.color ? (element.bg?.opacity ?? 1) : 1;
    const boxW = Math.max(1, box.width - padding * 2);
    const boxH = Math.max(1, box.height - padding * 2);
    const rendered = renderBarcodeResult(content, format, {
      style,
      barColor: barHex,
      textColor: textHex,
      transparentPlate,
      quietZone: element.quietZone,
      guardWhitespace: element.guardWhitespace,
      classicTextSize: element.classicTextSize,
      ecLevel: element.ecLevel,
      boxAspect: boxW / boxH,
    });
    const humanText = showModernText ? formatBarcodeText(content, format) : '';
    const barHeightRatio = Math.max(0.55, Math.min(0.90, Number(element.barHeightRatio ?? 0.76) || 0.76));
    const tf = element.textFont || {};
    const gapPx = Math.max(0, Math.round(Number(tf.gap ?? 4) * k));
    const textSlotH = showModernText ? Math.max(0, boxH * (1 - barHeightRatio) - gapPx) : 0;
    const textPx = showModernText
      ? (tf.size ? Math.max(8, Number(tf.size) * k) : Math.max(8, Math.round(textSlotH * 0.78)))
      : 0;
    const barcodeOpacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
    return (
      <div
        className="ovl-element__barcode"
        style={{
          padding: `${padding}px`,
          background: bgColor ? hexWithOpacity(bgColor, bgOpacity) : 'transparent',
          borderRadius: `${radius}px`,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          justifyContent: 'center',
          gap: 0,
        }}
      >
        {rendered.ok ? (
          <>
            <div
              className="ovl-element__barcode-bars"
              style={{
                flex: (isClassic || is2D || !showModernText)
                  ? '1 1 100%'
                  : `1 1 ${Math.round(barHeightRatio * 100)}%`,
                minHeight: 0,
                opacity: barcodeOpacity,
              }}
              dangerouslySetInnerHTML={{ __html: rendered.svg }}
            />
            {showModernText ? (
              <div
                className="ovl-element__barcode-text"
                style={{
                  flex: '0 0 auto',
                  textAlign: 'center',
                  fontFamily: tf.family || 'Inter, "Helvetica Neue", Arial, sans-serif',
                  fontSize: `${textPx}px`,
                  fontWeight: tf.weight || '600',
                  letterSpacing: `${Number(tf.letterSpacing ?? 1) * k}px`,
                  color: textHex,
                  opacity: barcodeOpacity,
                  lineHeight: 1.1,
                  paddingTop: `${gapPx}px`,
                  userSelect: 'none',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                }}
              >
                {humanText}
              </div>
            ) : null}
          </>
        ) : (
          <div className="ovl-element__barcode-error" title={rendered.error || ''}>
            <strong>{format.toUpperCase()}</strong>
            <span>{rendered.error}</span>
          </div>
        )}
      </div>
    );
  }

  if (element.type === 'image') {
    const src = resolveImageSrc(element.source, productContext);
    const why = src ? null : describeUnresolvedImage(element.source, productContext);
    const objectFit = fitForElement(element);
    const imgOpacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
    return (
      <div
        className="ovl-element__image"
        style={{ width: '100%', height: '100%' }}
      >
        {src ? (
          <img
            src={src}
            alt=""
            draggable={false}
            data-fit={objectFit}
            style={{ width: '100%', height: '100%', objectFit, opacity: imgOpacity }}
          />
        ) : (
          <div className="ovl-element__image-placeholder">
            <span className="ovl-element__image-empty">{why}</span>
            {element.source ? (
              <span className="ovl-element__image-src">{element.source}</span>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  return null;
}

function describeElementForPlaceholder(element) {
  if (element.type === 'text') return 'Text';
  if (element.type === 'barcode') return `Barcode (${element.format || 'code128'})`;
  const source = element.source || '';
  if (source === 'brand-icon') return 'Brand icon';
  if (source.startsWith('product-image:')) {
    const n = Number(source.split(':')[1] ?? 0);
    return `Product image ${n + 1}`;
  }
  if (source.startsWith('asset:')) {
    const name = source.slice('asset:'.length).split('/').pop();
    return name ? `Image (${name})` : 'Image';
  }
  return 'Image';
}

function describeUnresolvedImage(source, ctx) {
  if (!ctx) return 'Pick a preview product above to see this image';
  if (!source) return 'No image source chosen — pick one in the Inspector';
  if (source === 'brand-icon') {
    return ctx.brand && ctx.brand !== ''
      ? 'This brand has no icon yet — add one in Brands'
      : 'This product has no brand — assign one to use a brand icon';
  }
  if (source.startsWith('product-image:')) {
    const n = Array.isArray(ctx.productImages) ? ctx.productImages.length : 0;
    if (n === 0) return 'This product has no images yet';
    return `This product has only ${n} image${n === 1 ? '' : 's'} — pick a lower number`;
  }
  if (source.startsWith('asset:')) return 'The imported file is missing — re-import it';
  return 'No image resolved for this element';
}

export function fillTokens(template, ctx) {
  if (template == null || ctx == null) return String(template ?? '');
  return String(template)
    .replace(/\{sku\}/gi, ctx.sku ?? '')
    .replace(/\{name\}/gi, ctx.name ?? '')
    .replace(/\{brand\}/gi, ctx.brand ?? '')
    .replace(/\{barcode\}/gi, ctx.barcode ?? '')
    .replace(/\{color\}/gi, ctx.colorFinish ?? ctx.color ?? '')
    .replace(/\{category\}/gi, ctx.category ?? '')
    .replace(/\{description\}/gi, ctx.description ?? '')
    .replace(/\{price_retail\}/gi, ctx.priceRetail != null ? String(ctx.priceRetail) : '')
    .replace(/\{price_wholesale\}/gi, ctx.priceWholesale != null ? String(ctx.priceWholesale) : '')
    .replace(/\{price_([a-z0-9_-]+)\}/gi, (match, key) => {
      const known = ctx.prices && Object.prototype.hasOwnProperty.call(ctx.prices, String(key).toLowerCase());
      return known ? String(ctx.prices[String(key).toLowerCase()] ?? '') : match;
    })
    .replace(/\{date\}/gi, new Date().toLocaleDateString())
    .replace(/\{date_short\}/gi, new Date().toISOString().slice(0, 10));
}

function hexWithOpacity(hex, opacity) {
  if (opacity >= 1) return hex;
  const m = /^#([0-9a-f]{6})$/i.exec(hex) || /^#([0-9a-f]{3})$/i.exec(hex);
  if (!m) return hex;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function stripAssetsPrefix(rel) {
  return String(rel).replace(/^\/?assets\//, '');
}

function resolveImageSrc(source, ctx) {
  if (!source) return null;
  if (source.startsWith('asset:')) {
    const rel = source.slice('asset:'.length);
    if (rel) return `app-image://local/${encodeURIComponent(stripAssetsPrefix(rel))}`;
  }
  if (!ctx) return null;
  if (source === 'brand-icon' && ctx.brandIcon) {
    return `app-image://local/${encodeURIComponent(stripAssetsPrefix(ctx.brandIcon))}`;
  }
  if (source.startsWith('product-image:')) {
    const idx = Number(source.split(':')[1] ?? 0);
    const img = ctx.productImages?.[idx];
    if (img?.filepath) return appImageSrc(stripAssetsPrefix(img.filepath), img.contentHash);
  }
  return null;
}
