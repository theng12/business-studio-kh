/**
 * v0.49.53 — "Watermark external photos".
 *
 * Apply an overlay template to arbitrary image files on disk — no
 * products involved. Pick a template, add photos (files, folder, or
 * drag-and-drop), pick an output folder, and each photo is composed with
 * the overlay and written out (re-encoded to its source format so JPGs
 * stay JPGs). Token-based template elements (SKU / barcode / brand)
 * render empty for external files — this is for logo / text watermark
 * templates.
 *
 * Local-only: the file paths are on this machine's disk, so the caller
 * only shows the entry point in standalone / host mode.
 */

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Button, Select, Modal } from '../../components/ui.jsx';
import { TemplateMiniPreview } from './TemplateList.jsx';

const PRODUCT_TOKEN_RE = /\{(sku|name|brand|barcode|color|category|description|price[^}]*)\}/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif)$/i;
const MAX_VISIBLE_THUMBS = 120;

function basenameOf(p) {
  const parts = String(p || '').split(/[\\/]/);
  return parts[parts.length - 1] || String(p || '');
}

/**
 * Memoized thumbnail tile that lazy-loads a small preview via IPC.
 */
const ExternalThumb = memo(function ExternalThumb({ abs }) {
  const [src, setSrc] = useState(null);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setErrored(false);
    window.api.files.readImageThumb(abs)
      .then((dataUrl) => {
        if (!cancelled) setSrc(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setErrored(true);
      });
    return () => { cancelled = true; };
  }, [abs]);

  if (errored) {
    return (
      <div className="ext-wm__tile-fallback" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4 17l5-5 4 4 3-3 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }
  if (!src) return <div className="ext-wm__tile-skel" aria-hidden="true" />;
  return <img src={src} alt="" loading="lazy" />;
});

export function ExternalWatermarkModal({ open, onClose }) {
  const addToast = useAppStore((s) => s.addToast);
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [paths, setPaths] = useState([]);
  const [outputFolder, setOutputFolder] = useState('');
  const [running, setRunning] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [isOver, setIsOver] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setPaths([]);
    setOutputFolder('');
    setProgress(null);
    setResult(null);
    setIsOver(false);
    setScanning(false);
    window.api.templates.list()
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : [];
        setTemplates(list);
        if (list.length > 0) {
          setTemplateId((curr) => (curr && list.some((t) => t.id === curr) ? curr : list[0].id));
        }
      })
      .catch((err) => addToast(err.message, 'error'));
  }, [open, addToast]);

  useEffect(() => {
    if (!running || !window.api?.events?.onProgress) return undefined;
    const off = window.api.events.onProgress((ev) => {
      if (!ev || ev.kind !== 'overlay-external') return;
      if (ev.complete) {
        setProgress(null);
        return;
      }
      setProgress({
        done: Number(ev.done) || 0,
        total: Number(ev.total) || 0,
        label: ev.label || '',
      });
    });
    return () => {
      off?.();
    };
  }, [running]);

  const dedupPaths = useMemo(() => Array.from(new Set(paths)), [paths]);
  const dedupCount = dedupPaths.length;

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) || null,
    [templates, templateId],
  );

  const templateStats = useMemo(() => {
    if (!selectedTemplate) return null;
    const elements = Array.isArray(selectedTemplate.elements) ? selectedTemplate.elements : [];
    const active = elements.filter((el) => el.visible !== false);
    const counts = { text: 0, image: 0, barcode: 0 };
    let hasProductTokens = false;
    for (const el of active) {
      if (el.type === 'text') {
        counts.text += 1;
        if (PRODUCT_TOKEN_RE.test(String(el.content || ''))) hasProductTokens = true;
      } else if (el.type === 'image') {
        counts.image += 1;
        if (el.source === 'brandIcon' || el.source === 'productPhoto') hasProductTokens = true;
      } else if (el.type === 'barcode') {
        counts.barcode += 1;
        hasProductTokens = true;
      }
    }
    return {
      width: selectedTemplate.canvasWidth || 1000,
      height: selectedTemplate.canvasHeight || 1000,
      count: active.length,
      counts,
      hasProductTokens,
    };
  }, [selectedTemplate]);

  const mergePaths = useCallback((incoming) => {
    if (!incoming?.length) return;
    setResult(null);
    setPaths((prev) => Array.from(new Set([...prev, ...incoming])));
  }, []);

  async function addPhotos() {
    if (running) return;
    try {
      const picked = await window.api.files.pickImageFile({ multiple: true });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      mergePaths(list);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function addFolder() {
    if (running || scanning) return;
    try {
      const folder = await window.api.files.pickFolder();
      if (!folder) return;
      setScanning(true);
      const found = await window.api.files.scanImageFiles(folder);
      if (!found || found.length === 0) {
        addToast('No images found in that folder', 'info');
        return;
      }
      mergePaths(found);
      addToast(`Added ${found.length} image${found.length === 1 ? '' : 's'} from folder`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setScanning(false);
    }
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!running) setIsOver(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
      setIsOver(false);
    }
  }

  async function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsOver(false);
    if (running) return;
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;

    setScanning(true);
    const collected = [];
    try {
      for (const f of dropped) {
        const filePath = window.api?.files?.getPathForFile?.(f) || f.path || '';
        if (!filePath) continue;
        const looksLikeFolder = !/\.\w{2,5}$/.test(f.name) && (!f.type || f.type === '');
        if (looksLikeFolder) {
          try {
            const found = await window.api.files.scanImageFiles(filePath);
            if (Array.isArray(found)) collected.push(...found);
          } catch {
            // ignore inaccessible folder
          }
        } else if (IMAGE_EXT_RE.test(f.name || filePath)) {
          collected.push(filePath);
        }
      }
      if (collected.length === 0) {
        addToast('No supported image files found in the dropped items', 'info');
        return;
      }
      mergePaths(collected);
      addToast(`Added ${collected.length} image${collected.length === 1 ? '' : 's'}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setScanning(false);
    }
  }

  function removePath(abs) {
    if (running) return;
    setResult(null);
    setPaths((prev) => prev.filter((p) => p !== abs));
  }

  function clearPhotos() {
    if (running) return;
    setResult(null);
    setPaths([]);
  }

  async function pickOutput() {
    if (running) return;
    try {
      const f = await window.api.files.pickFolder();
      if (f) {
        setOutputFolder(f);
        setResult(null);
      }
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function openFolderInFinder(folderPath) {
    if (!folderPath || !window.api?.files?.revealPath) return;
    try {
      await window.api.files.revealPath(folderPath);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function run() {
    if (!templateId) { addToast('Pick a template', 'error'); return; }
    if (dedupCount === 0) { addToast('Add at least one photo', 'error'); return; }
    if (!outputFolder) { addToast('Pick an output folder', 'error'); return; }
    setRunning(true);
    setResult(null);
    setProgress({ done: 0, total: dedupCount, label: selectedTemplate?.name || 'Watermark' });
    try {
      const res = await window.api.templates.applyToExternal({
        templateId,
        inputPaths: dedupPaths,
        outputFolder,
      });
      setResult(res);
      const failedCount = res?.failed?.length ?? 0;
      addToast(
        failedCount === 0
          ? `Watermarked ${res.done} photo${res.done === 1 ? '' : 's'} → ${outputFolder}`
          : `Done ${res.done}, ${failedCount} failed`,
        failedCount === 0 ? 'success' : 'info',
      );
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  const visiblePaths = useMemo(
    () => dedupPaths.slice(0, MAX_VISIBLE_THUMBS),
    [dedupPaths],
  );
  const hiddenCount = Math.max(0, dedupCount - visiblePaths.length);

  const progressPct = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.done / progress.total) * 100))
    : 0;

  const readinessText = !templateId
    ? 'Select a template to continue'
    : dedupCount === 0 && !outputFolder
      ? 'Add photos and pick an output folder'
      : dedupCount === 0
        ? 'Add at least one photo'
        : !outputFolder
          ? 'Pick an output folder'
          : `Ready to watermark ${dedupCount} photo${dedupCount === 1 ? '' : 's'}`;

  const failedList = Array.isArray(result?.failed) ? result.failed : [];

  return (
    <Modal
      open={open}
      onClose={() => { if (!running) onClose(); }}
      title="Watermark external photos"
      size="lg"
      closeOnBackdrop={!running}
      footer={
        <div className="ext-wm__footer">
          <span className="ext-wm__readiness muted">{readinessText}</span>
          <div className="ext-wm__footer-actions">
            <Button onClick={() => !running && onClose()} disabled={running}>Close</Button>
            <Button
              variant="primary"
              onClick={run}
              disabled={running || !templateId || dedupCount === 0 || !outputFolder}
            >
              {running ? 'Applying…' : `Apply to ${dedupCount} photo${dedupCount === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      }
    >
      <div className="ext-wm">
        <p className="ext-wm__intro muted">
          Stamp a logo or text overlay onto loose photos from your disk. Originals stay untouched, and
          each exported copy keeps its own dimensions and format (JPG, PNG, or WebP).
        </p>

        {/* Step 1: Template */}
        <section className="ext-wm__card">
          <div className="ext-wm__card-head">
            <div className="ext-wm__step-title">
              <span className="ext-wm__step-num">1</span>
              <span>Template</span>
            </div>
            {templateStats ? (
              <span className="ext-wm__meta muted">
                {templateStats.width} × {templateStats.height} · {templateStats.count} element{templateStats.count === 1 ? '' : 's'}
              </span>
            ) : null}
          </div>

          <div className="ext-wm__tmpl-row">
            <div className="ext-wm__tmpl-controls">
              <Select
                aria-label="Watermark template"
                value={templateId}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setResult(null);
                }}
                disabled={running}
              >
                {templates.length === 0 ? <option value="">No templates — create one first</option> : null}
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
              {templateStats?.hasProductTokens ? (
                <div className="ext-wm__token-note">
                  Contains product fields (SKU / barcode / brand) — those stay blank on external photos.
                </div>
              ) : (
                <div className="ext-wm__hint muted">
                  Overlay positions scale smoothly onto each photo’s proportions.
                </div>
              )}
            </div>

            {selectedTemplate ? (
              <div
                className="ext-wm__tmpl-preview"
                title={`${selectedTemplate.name} (${selectedTemplate.canvasWidth} × ${selectedTemplate.canvasHeight})`}
              >
                <TemplateMiniPreview template={selectedTemplate} />
              </div>
            ) : null}
          </div>
        </section>

        {/* Step 2: Photos */}
        <section
          className={`ext-wm__card${isOver ? ' is-over' : ''}`}
          onDragOver={handleDragOver}
          onDragEnter={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="ext-wm__card-head">
            <div className="ext-wm__step-title">
              <span className="ext-wm__step-num">2</span>
              <span>Photos</span>
              <span className={`ext-wm__count${dedupCount > 0 ? ' is-active' : ''}`}>
                {dedupCount}
              </span>
            </div>
            <div className="ext-wm__actions">
              <Button size="sm" onClick={addPhotos} disabled={running}>Add photos…</Button>
              <Button size="sm" onClick={addFolder} disabled={running || scanning}>
                {scanning ? 'Scanning…' : 'Add folder…'}
              </Button>
              {dedupCount > 0 ? (
                <Button size="sm" variant="ghost" onClick={clearPhotos} disabled={running}>Clear</Button>
              ) : null}
            </div>
          </div>

          {dedupCount === 0 ? (
            <button
              type="button"
              className={`ext-wm__dropzone${isOver ? ' is-over' : ''}`}
              onClick={addPhotos}
              disabled={running}
            >
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M4 17l5-5 4 4 3-3 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="8.5" cy="9" r="1.4" fill="currentColor" />
              </svg>
              <span className="ext-wm__dropzone-title">
                {scanning ? 'Scanning folder for photos…' : 'Drop photos or a folder here'}
              </span>
              <span className="ext-wm__dropzone-sub">
                Or click to browse — JPG, PNG, WebP, HEIC
              </span>
            </button>
          ) : (
            <div className="ext-wm__grid-wrap">
              <div className="ext-wm__grid">
                {visiblePaths.map((abs) => {
                  const name = basenameOf(abs);
                  return (
                    <div key={abs} className="ext-wm__tile" title={abs}>
                      <ExternalThumb abs={abs} />
                      <button
                        type="button"
                        className="ext-wm__tile-remove"
                        aria-label={`Remove ${name}`}
                        title={`Remove ${name}`}
                        onClick={() => removePath(abs)}
                        disabled={running}
                      >
                        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                          <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                        </svg>
                      </button>
                      <div className="ext-wm__tile-name">{name}</div>
                    </div>
                  );
                })}
                {hiddenCount > 0 ? (
                  <div className="ext-wm__tile ext-wm__tile--more" title={`${hiddenCount} additional photos queued`}>
                    <span className="ext-wm__more-num">+{hiddenCount}</span>
                    <span className="ext-wm__more-label">more queued</span>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </section>

        {/* Step 3: Output folder */}
        <section className="ext-wm__card">
          <div className="ext-wm__card-head">
            <div className="ext-wm__step-title">
              <span className="ext-wm__step-num">3</span>
              <span>Output folder</span>
            </div>
            <span className="ext-wm__meta muted">Originals are never modified</span>
          </div>

          <div className="ext-wm__dest">
            <div
              className={`ext-wm__dest-path${outputFolder ? '' : ' is-empty'}`}
              title={outputFolder || undefined}
            >
              {outputFolder || 'No output folder selected'}
            </div>
            <div className="ext-wm__actions">
              <Button size="sm" onClick={pickOutput} disabled={running}>
                {outputFolder ? 'Change…' : 'Choose folder…'}
              </Button>
              {outputFolder ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openFolderInFinder(outputFolder)}
                  disabled={running}
                >
                  Open
                </Button>
              ) : null}
            </div>
          </div>
        </section>

        {running && progress ? (
          <div className="ext-wm__progress" role="status" aria-live="polite">
            <div className="ext-wm__progress-head">
              <span className="ext-wm__progress-label">{progress.label || 'Watermarking photos…'}</span>
              <span className="ext-wm__progress-count">
                {progress.done} / {progress.total} ({progressPct}%)
              </span>
            </div>
            <div className="ext-wm__progress-track">
              <div className="ext-wm__progress-bar" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        ) : null}

        {result && !running ? (
          <div className={`ext-wm__result${failedList.length > 0 ? ' is-warn' : ''}`}>
            <div className="ext-wm__result-head">
              <div className="ext-wm__result-summary">
                <strong>
                  {failedList.length === 0
                    ? `Watermarked ${result.done} photo${result.done === 1 ? '' : 's'}`
                    : `Done ${result.done} · ${failedList.length} failed`}
                </strong>
                {result.outputFolder ? (
                  <span className="ext-wm__result-dest" title={result.outputFolder}>
                    Saved to {result.outputFolder}
                  </span>
                ) : null}
              </div>
              {result.outputFolder ? (
                <Button size="sm" onClick={() => openFolderInFinder(result.outputFolder)}>
                  Open folder
                </Button>
              ) : null}
            </div>
            {failedList.length > 0 ? (
              <ul className="ext-wm__failed-list">
                {failedList.map((f, idx) => (
                  <li key={`${f.src || 'err'}-${idx}`}>
                    <code>{basenameOf(f.src)}</code>: {f.error}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
