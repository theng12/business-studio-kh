import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Select } from '../../components/ui.jsx';
import { centerPreviewHtml } from '../LabelStudio/labelGenerateState.js';
import { templatesForProduct } from '../LabelStudio/labelFields.js';
import { NumberField } from '../LabelStudio/NumberField.jsx';

const FORMAT_TONES = {
  pdf: 'blue',
  print: 'green',
  telegram: 'indigo',
  png: 'slate',
  jpeg: 'slate',
};

function fmtDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return String(ts);
  }
}

export function ProductLabelsTab({
  productId,
  companyId,
  productSnapshot,
  brand = null,
  defaultTemplateId = null,
  onPinDefaultTemplate,
  onHistoryCountChange,
}) {
  const addToast = useAppStore((s) => s.addToast);
  const rawBrands = useAppStore((s) => s.brands);
  const brands = useMemo(() => (Array.isArray(rawBrands) ? rawBrands : []), [rawBrands]);
  const openLabelTemplate = useAppStore((s) => s.openLabelTemplate);
  const sendProductsToLabels = useAppStore((s) => s.sendProductsToLabels);

  const [templates, setTemplates] = useState([]);
  const [history, setHistory] = useState([]);
  const [printers, setPrinters] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [previewMode, setPreviewMode] = useState('single');
  const [copies, setCopies] = useState(1);
  const [printer, setPrinter] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const previewSeq = useRef(0);

  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);

  const applicableTemplates = useMemo(
    () => templatesForProduct(templates, {
      brandId: brand?.id ?? productSnapshot?.brandId ?? null,
      defaultLabelTemplateId: defaultTemplateId || null,
    }),
    [templates, brand?.id, productSnapshot?.brandId, defaultTemplateId],
  );

  const selectedTemplate = useMemo(
    () => applicableTemplates.find((t) => t.id === selectedTemplateId) || applicableTemplates[0] || null,
    [applicableTemplates, selectedTemplateId],
  );

  const loadData = useCallback(async () => {
    if (!companyId || !productId || !window.api?.labels) return;
    try {
      const [tplRows, runRows] = await Promise.all([
        window.api.labels.listTemplates(companyId),
        window.api.labels.listForProduct(productId, 50),
      ]);
      const nextTpls = Array.isArray(tplRows) ? tplRows : [];
      const nextRuns = Array.isArray(runRows) ? runRows : [];
      setTemplates(nextTpls);
      setHistory(nextRuns);
      onHistoryCountChange?.(nextRuns.length);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }, [companyId, productId, addToast, onHistoryCountChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!window.api?.labels?.listPrinters) return;
    window.api.labels.listPrinters()
      .then((rows) => setPrinters(Array.isArray(rows) ? rows : []))
      .catch(() => setPrinters([]));
  }, []);

  useEffect(() => {
    const offs = [];
    if (window.api?.events?.onCatalogChanged) {
      offs.push(window.api.events.onCatalogChanged((ev) => {
        if (ev?.kind === 'labels') void loadData();
      }));
    }
    return () => offs.forEach((off) => off?.());
  }, [loadData]);

  useEffect(() => {
    if (!applicableTemplates.length) {
      setSelectedTemplateId('');
      return;
    }
    setSelectedTemplateId((cur) => {
      if (cur && applicableTemplates.some((t) => t.id === cur)) return cur;
      return applicableTemplates[0].id;
    });
  }, [applicableTemplates]);

  const refreshPreview = useCallback(async () => {
    const seq = ++previewSeq.current;
    if (!selectedTemplate?.id || !productId || !window.api?.labels?.preview) {
      setPreviewHtml('');
      return;
    }
    try {
      const res = await window.api.labels.preview({
        templateId: selectedTemplate.id,
        productId,
        layout: { mode: previewMode, copies: previewMode === 'sheet' ? Math.max(1, copies) : 1 },
      });
      if (seq === previewSeq.current) setPreviewHtml(res?.html || '');
    } catch (err) {
      if (seq === previewSeq.current) setPreviewHtml('');
      addToast(err.message, 'error');
    }
  }, [selectedTemplate?.id, productId, previewMode, copies, addToast]);

  useEffect(() => {
    const id = setTimeout(() => { void refreshPreview(); }, 120);
    return () => clearTimeout(id);
  }, [refreshPreview]);

  async function handleAddStarterSizes() {
    setBusyAction('starters');
    try {
      const created = await window.api.labels.createFromStarter(companyId, 'all');
      await loadData();
      addToast(
        Array.isArray(created) && created.length
          ? `Added ${created.length} built-in packaging template${created.length === 1 ? '' : 's'}.`
          : 'All 5 built-in packaging sizes are already available.',
        'success',
      );
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  async function handlePrint(templateOverrideId = null) {
    const tplId = templateOverrideId || selectedTemplate?.id;
    if (!tplId || !productId) return;
    setBusyAction('print');
    try {
      await window.api.labels.print({
        companyId,
        templateId: tplId,
        productIds: [productId],
        layout: { mode: 'single', copies: Math.max(1, Number(copies) || 1) },
        printOptions: { silent: !!printer, deviceName: printer, copies: 1 },
      });
      addToast('Sent label to printer', 'success');
      void loadData();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  async function handleSavePdf() {
    if (!selectedTemplate?.id || !productId) return;
    setBusyAction('pdf');
    try {
      const res = await window.api.labels.savePdf({
        companyId,
        templateId: selectedTemplate.id,
        productIds: [productId],
        layout: {
          mode: previewMode,
          pageSize: 'A4',
          orientation: 'portrait',
          marginMm: 8,
          gapMm: 2,
          copies: Math.max(1, Number(copies) || 1),
        },
      });
      if (!res?.canceled && res?.outputPath) {
        addToast(`Saved PDF to ${res.outputPath}`, 'success');
        void loadData();
      }
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  async function handleSendTelegram() {
    if (!selectedTemplate?.id || !productId) return;
    setBusyAction('telegram');
    try {
      const res = await window.api.labels.sendToTelegram({
        companyId,
        templateId: selectedTemplate.id,
        productIds: [productId],
        layout: {
          mode: previewMode,
          pageSize: 'A4',
          orientation: 'portrait',
          marginMm: 8,
          gapMm: 2,
          copies: Math.max(1, Number(copies) || 1),
        },
      });
      addToast(`Sent ${res?.fileName || 'label PDF'} to Telegram`, 'success');
      void loadData();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  async function handleOpenOutput(outputPath) {
    if (!outputPath) return;
    try {
      await window.api.labels.openOutput(outputPath);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  const isPinned = !!(selectedTemplate && defaultTemplateId && selectedTemplate.id === defaultTemplateId);

  return (
    <div className="product-labels-tab">
      <div className="product-labels-top">
        <div className="product-labels-controls">
          <div className="product-labels-row">
            <label className="field" style={{ flex: 1, minWidth: 200 }}>
              <span className="field__label">Label format / template</span>
              <Select
                aria-label="Product label template"
                value={selectedTemplate?.id || ''}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                disabled={!applicableTemplates.length}
              >
                {applicableTemplates.map((t) => {
                  const bn = t.brandId ? brandsById.get(t.brandId)?.name : '';
                  const pinTag = defaultTemplateId === t.id ? ' ★ Default' : '';
                  return (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.widthMm}×{t.heightMm} mm{bn ? ` (${bn})` : ' (All brands)'}{pinTag}
                    </option>
                  );
                })}
              </Select>
            </label>
            {selectedTemplate && onPinDefaultTemplate ? (
              <Button
                size="sm"
                variant={isPinned ? 'primary' : 'default'}
                onClick={() => onPinDefaultTemplate(isPinned ? null : selectedTemplate.id)}
                title={isPinned ? 'Unpin default label for this product' : 'Remember this template as default for this product'}
              >
                {isPinned ? '★ Default' : 'Set as default'}
              </Button>
            ) : null}
          </div>

          <div className="product-labels-row">
            <label className="field" style={{ width: 96 }}>
              <span className="field__label">Copies</span>
              <NumberField value={copies} min={1} max={100} integer onCommit={setCopies} />
            </label>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>
              <span className="field__label">Printer</span>
              <Select aria-label="Printer" value={printer} onChange={(e) => setPrinter(e.target.value)}>
                <option value="">Show printer dialog…</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>{p.displayName || p.name}</option>
                ))}
              </Select>
            </label>
            <div className="field">
              <span className="field__label">Preview layout</span>
              <div className="segments" role="group" aria-label="Preview layout">
                <button
                  type="button"
                  className={`segment${previewMode === 'single' ? ' is-active' : ''}`}
                  onClick={() => setPreviewMode('single')}
                >
                  Single
                </button>
                <button
                  type="button"
                  className={`segment${previewMode === 'sheet' ? ' is-active' : ''}`}
                  onClick={() => setPreviewMode('sheet')}
                >
                  A4 Sheet
                </button>
              </div>
            </div>
          </div>

          <div className="product-labels-actions">
            <Button variant="primary" disabled={!selectedTemplate || !!busyAction} onClick={() => handlePrint()}>
              {busyAction === 'print' ? 'Printing…' : 'Print now'}
            </Button>
            <Button disabled={!selectedTemplate || !!busyAction} onClick={handleSavePdf}>
              {busyAction === 'pdf' ? 'Saving PDF…' : 'Save PDF…'}
            </Button>
            <Button disabled={!selectedTemplate || !!busyAction} onClick={handleSendTelegram}>
              {busyAction === 'telegram' ? 'Sending…' : 'Send PDF to Telegram'}
            </Button>
            <Button
              variant="ghost"
              disabled={!selectedTemplate}
              onClick={() => openLabelTemplate?.(selectedTemplate.id, companyId)}
            >
              Edit template
            </Button>
            <Button
              variant="ghost"
              onClick={() => sendProductsToLabels?.([productId], companyId, selectedTemplate?.id || null)}
            >
              Open in Generate &amp; Print →
            </Button>
            <Button variant="ghost" size="sm" disabled={!!busyAction} onClick={handleAddStarterSizes}>
              {busyAction === 'starters' ? 'Adding…' : '+ Add 5 built-in sizes'}
            </Button>
          </div>
        </div>

        <div className="product-labels-preview">
          <div className="product-labels-preview__head">
            <span>
              {selectedTemplate ? `${selectedTemplate.widthMm} × ${selectedTemplate.heightMm} mm` : 'No template'}
              {brand ? ` · ${brand.name}` : ''}
            </span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={refreshPreview}>Refresh</button>
          </div>
          {previewHtml ? (
            <iframe title={`Label preview for ${productSnapshot?.sku || 'product'}`} srcDoc={centerPreviewHtml(previewHtml)} />
          ) : (
            <div className="preview-placeholder">No label template selected</div>
          )}
        </div>
      </div>

      <div className="product-labels-history">
        <div className="product-labels-history__head">
          <h3 className="section-title">Label activity &amp; history</h3>
          <span className="muted">{history.length} recorded {history.length === 1 ? 'run' : 'runs'}</span>
        </div>
        {history.length === 0 ? (
          <p className="muted">No labels have been printed or exported for this product yet.</p>
        ) : (
          <div className="product-labels-history__list">
            {history.map((item) => {
              const canReprint = !!(item.templateId && templates.some((t) => t.id === item.templateId));
              return (
                <div key={item.id} className="product-labels-history__row">
                  <div className="product-labels-history__info">
                    <strong>{item.templateName}</strong>
                    <span className="muted">
                      {fmtDate(item.createdAt)} · {item.copies} {item.copies === 1 ? 'copy' : 'copies'} · {item.layoutMode}
                      {item.originHost ? ` · ${item.originHost}` : ''}
                    </span>
                  </div>
                  <div className="product-labels-history__right">
                    <Badge tone={FORMAT_TONES[item.format] || 'slate'}>{String(item.format || 'pdf').toUpperCase()}</Badge>
                    {item.outputPath ? (
                      <Button size="sm" variant="ghost" onClick={() => handleOpenOutput(item.outputPath)}>Open PDF</Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={!!busyAction || (!canReprint && !selectedTemplate)}
                      onClick={() => handlePrint(canReprint ? item.templateId : null)}
                    >
                      Reprint
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
