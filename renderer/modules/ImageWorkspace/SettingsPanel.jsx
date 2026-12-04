import { useEffect, useState } from 'react';
import { Button, Input, Select, SliderField } from '../../components/ui.jsx';
import { useAppStore } from '../../store/index.js';
import { FILL_SWATCHES, MARKETPLACE_PRESETS, WATERMARK_CORNERS, getPreset } from '../../lib/presets.js';
import { defaultSettings } from '../../lib/workspaceSettings.js';
import {
  BUILTIN_WORKSPACE_PRESETS,
  applyPresetPatch,
  copyWorkspaceSettings,
  createWorkspacePreset,
  deleteWorkspacePreset,
  getCopiedWorkspaceSettings,
  loadCustomWorkspacePresets,
} from '../../lib/workspacePresets.js';

function clampDim(raw, fallback) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || raw === '' || raw == null) return fallback;
  return Math.max(64, Math.min(8192, n));
}

export function SettingsPanel({
  settings,
  onChange,
  onApplyThis,
  onApplyAll,
  totalImages,
  processing,
  cropLocked = false,
  hasImage,
  watermarkSrc,
  onUploadWatermark,
  fillPreview,
  onToggleFillPreview,
  onWatermarkSavedAsTemplate,
  companyId = null,
  isProcessed = false,
  onRevert,
  canUndo = false,
  onUndo,
}) {
  const wm = settings.watermark || { enabled: false, relativePath: null, corner: 'br', opacity: 0.7 };
  const addToast = useAppStore((s) => s.addToast);
  const [templateName, setTemplateName] = useState(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [customRecipes, setCustomRecipes] = useState(() => loadCustomWorkspacePresets(companyId));
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [recipeDraft, setRecipeDraft] = useState(null);
  const [hasCopied, setHasCopied] = useState(() => !!getCopiedWorkspaceSettings());

  const [widthDraft, setWidthDraft] = useState(String(settings.canvasWidth ?? 2000));
  const [heightDraft, setHeightDraft] = useState(String(settings.canvasHeight ?? 2000));

  useEffect(() => {
    setCustomRecipes(loadCustomWorkspacePresets(companyId));
    setSelectedRecipeId('');
    setRecipeDraft(null);
  }, [companyId]);

  useEffect(() => {
    setWidthDraft(String(settings.canvasWidth ?? 2000));
  }, [settings.canvasWidth]);

  useEffect(() => {
    setHeightDraft(String(settings.canvasHeight ?? 2000));
  }, [settings.canvasHeight]);

  function patch(part) {
    onChange({ ...settings, ...part });
  }

  function patchWatermark(part) {
    onChange({ ...settings, watermark: { ...wm, ...part } });
  }

  function applyPreset(presetId) {
    const p = getPreset(presetId);
    onChange({
      ...settings,
      presetId: p.id,
      canvasWidth: p.width,
      canvasHeight: p.height,
      colorProfile: p.colorProfile,
    });
  }

  function commitDimension(field, draft, setDraft) {
    const current = field === 'canvasWidth' ? settings.canvasWidth : settings.canvasHeight;
    const trimmed = String(draft ?? '').trim();
    if (!trimmed) {
      setDraft(String(current));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(current));
      return;
    }
    const clamped = clampDim(parsed, current);
    setDraft(String(clamped));
    if (clamped !== current) {
      patch({ [field]: clamped, presetId: 'custom' });
    }
  }

  function handleResetDefaults() {
    const base = defaultSettings();
    onChange({
      ...base,
      watermark: {
        ...base.watermark,
        relativePath: wm?.relativePath ?? null,
        enabled: false,
      },
    });
    addToast?.('Settings reset to defaults', 'info');
  }

  function handleCopySettings() {
    copyWorkspaceSettings(settings);
    setHasCopied(true);
    addToast?.('Settings copied — select any image or product and click Paste', 'success');
  }

  function handlePasteSettings() {
    const copied = getCopiedWorkspaceSettings();
    if (!copied) return;
    onChange(applyPresetPatch(settings, copied));
    addToast?.('Pasted copied settings', 'success');
  }

  function handleApplyRecipe(recipe) {
    if (!recipe) return;
    onChange(applyPresetPatch(settings, recipe.patch));
    setSelectedRecipeId(recipe.id);
    addToast?.(`Applied "${recipe.name}"`, 'success');
  }

  function handleSaveRecipe(e) {
    e.preventDefault();
    const name = String(recipeDraft ?? '').trim();
    if (!name) return;
    const next = createWorkspacePreset(companyId, name, settings);
    setCustomRecipes(next);
    const created = next[next.length - 1];
    if (created?.id) setSelectedRecipeId(created.id);
    setRecipeDraft(null);
    addToast?.(`Saved recipe "${name}"`, 'success');
  }

  function handleDeleteRecipe(id, name) {
    setCustomRecipes(deleteWorkspacePreset(companyId, id));
    if (selectedRecipeId === id) setSelectedRecipeId('');
    addToast?.(`Removed recipe "${name}"`, 'info');
  }

  async function saveWatermarkAsTemplate() {
    const name = (templateName ?? '').trim();
    if (!name || !wm?.relativePath) return;
    const MARGIN = 0.03;
    const cornerMap = {
      tl: { x: MARGIN, y: MARGIN, anchor: 'tl' },
      tr: { x: 1 - MARGIN, y: MARGIN, anchor: 'tr' },
      bl: { x: MARGIN, y: 1 - MARGIN, anchor: 'bl' },
      br: { x: 1 - MARGIN, y: 1 - MARGIN, anchor: 'br' },
    };
    const pos = cornerMap[wm.corner] || cornerMap.br;
    const tpl = {
      name,
      canvasWidth: settings.canvasWidth || 2000,
      canvasHeight: settings.canvasHeight || 2000,
      elements: [{
        id: 'wm-1',
        type: 'image',
        source: `asset:${wm.relativePath}`,
        width: 0.18,
        opacity: wm.opacity ?? 0.7,
        ...pos,
      }],
      tags: 'watermark',
    };
    setSavingTemplate(true);
    try {
      await window.api.templates.create(tpl);
      setTemplateName(null);
      if (typeof onWatermarkSavedAsTemplate === 'function') onWatermarkSavedAsTemplate(tpl.name);
    } catch (err) {
      addToast?.(`Couldn't save the template: ${err.message}`, 'error');
    } finally {
      setSavingTemplate(false);
    }
  }

  const bgRaw = String(settings.backgroundColor || '#FFFFFF');
  const bgHex = bgRaw.toLowerCase() === 'transparent' ? 'TRANSPARENT' : bgRaw.toUpperCase();
  const transparentBg = bgHex === 'TRANSPARENT' && !!settings.removeBackground;
  const outputFormat = String(settings.outputFormat || 'png').toLowerCase();
  const activeFmt = outputFormat === 'jpg' || outputFormat === 'jpeg' ? 'jpg' : (outputFormat === 'webp' ? 'webp' : 'png');
  const allRecipes = [...BUILTIN_WORKSPACE_PRESETS, ...customRecipes];
  const selectedCustom = customRecipes.find((r) => r.id === selectedRecipeId) || null;
  const activeCanvasPresetId = MARKETPLACE_PRESETS.some((p) => p.id === settings.presetId)
    ? settings.presetId
    : 'custom';

  return (
    <aside className="ws-panel" aria-label="Processing settings">
      <div className="ws-panel__header">
        <span className="ws-panel__title">Adjustments</span>
        <div className="ws-panel__header-actions">
          {onUndo ? (
            <button
              type="button"
              className="ws-icon-btn"
              onClick={onUndo}
              disabled={!canUndo || cropLocked || processing || !hasImage}
              title="Undo last adjustment (Cmd/Ctrl+Z)"
              aria-label="Undo"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4.5 6.5H10a3.5 3.5 0 1 1 0 7H8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M6.5 4L4 6.5L6.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className="ws-icon-btn"
            onClick={handleCopySettings}
            disabled={cropLocked || processing || !hasImage}
            title="Copy current settings to apply onto another photo or product"
            aria-label="Copy settings"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
              <path d="M10.5 3.5H4.5A1.5 1.5 0 0 0 3 5v6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={handlePasteSettings}
            disabled={!hasCopied || cropLocked || processing || !hasImage}
            title={hasCopied ? 'Paste copied settings' : 'Copy settings from an image first'}
            aria-label="Paste settings"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="4" y="3.5" width="8" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
              <path d="M6.2 3.5a1.8 1.8 0 0 1 3.6 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              <path d="M6.5 8h3M6.5 10.5h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={handleResetDefaults}
            disabled={cropLocked || processing || !hasImage}
            title="Reset adjustments to defaults"
            aria-label="Reset adjustments"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3.5 6A5 5 0 1 1 4 11.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M3.5 3.2V6.3H6.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="ws-panel__scroll">
        <fieldset disabled={cropLocked} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          {/* 0. Quick Recipes */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Quick Recipes</div>
            <div className="ws-inspector-section__body">
              <div className="ws-recipe-bar">
                <Select
                  aria-label="Quick recipes"
                  value={selectedRecipeId}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) {
                      setSelectedRecipeId('');
                      return;
                    }
                    const recipe = allRecipes.find((r) => r.id === id);
                    if (recipe) handleApplyRecipe(recipe);
                  }}
                >
                  <option value="">Quick recipes…</option>
                  <optgroup label="Built-in">
                    {BUILTIN_WORKSPACE_PRESETS.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </optgroup>
                  {customRecipes.length > 0 ? (
                    <optgroup label="Saved recipes">
                      {customRecipes.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <button
                  type="button"
                  className="ws-icon-btn"
                  onClick={() => setRecipeDraft((d) => (d == null ? '' : null))}
                  disabled={!hasImage}
                  title="Save current settings as a reusable recipe"
                  aria-label="Save recipe"
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
                {selectedCustom ? (
                  <button
                    type="button"
                    className="ws-icon-btn ws-icon-btn--danger"
                    onClick={() => handleDeleteRecipe(selectedCustom.id, selectedCustom.name)}
                    title={`Delete "${selectedCustom.name}"`}
                    aria-label={`Delete recipe ${selectedCustom.name}`}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                ) : null}
              </div>
              {recipeDraft != null ? (
                <form className="ws-recipe-save-form" onSubmit={handleSaveRecipe}>
                  <Input
                    autoFocus
                    placeholder="Recipe name…"
                    aria-label="Recipe name"
                    value={recipeDraft}
                    onChange={(e) => setRecipeDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRecipeDraft(null); }
                    }}
                  />
                  <Button size="sm" type="submit" variant="primary" disabled={!recipeDraft.trim()}>Save</Button>
                  <Button size="sm" type="button" onClick={() => setRecipeDraft(null)}>Cancel</Button>
                </form>
              ) : null}
            </div>
          </div>

          {/* 1. Background */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Background</div>
            <div className="ws-inspector-section__body">
              <label
                className="toggle"
                title="Cuts out the subject locally on this device (works offline after first download)."
              >
                <input
                  type="checkbox"
                  checked={!!settings.removeBackground}
                  onChange={(e) => {
                    const nextRemove = e.target.checked;
                    const patchObj = { removeBackground: nextRemove };
                    if (!nextRemove && bgHex === 'TRANSPARENT') {
                      patchObj.backgroundColor = '#FFFFFF';
                    }
                    patch(patchObj);
                  }}
                />
                <span>Remove background</span>
              </label>

              <div className="swatch-row">
                <button
                  type="button"
                  className={`swatch swatch--transparent${transparentBg ? ' is-active' : ''}`}
                  disabled={!settings.removeBackground}
                  onClick={() => patch({
                    backgroundColor: 'transparent',
                    ...(activeFmt === 'jpg' ? { outputFormat: 'png' } : {}),
                  })}
                  title={settings.removeBackground ? 'Transparent PNG/WebP background' : 'Enable Remove background to use transparent output'}
                  aria-label="Transparent background"
                />
                {FILL_SWATCHES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className={`swatch${bgHex === s.value.toUpperCase() ? ' is-active' : ''}`}
                    style={{ background: s.value }}
                    onClick={() => patch({ backgroundColor: s.value })}
                    title={s.label}
                    aria-label={s.label}
                  />
                ))}
                <label className="swatch swatch--custom" title="Custom color">
                  <input
                    type="color"
                    value={bgHex === 'TRANSPARENT' ? '#FFFFFF' : bgRaw}
                    onChange={(e) => patch({ backgroundColor: e.target.value })}
                    aria-label="Custom background color"
                  />
                </label>
                <span className="ws-swatch-hex">{bgHex}</span>
              </div>

              <label className="toggle toggle--inline">
                <input
                  type="checkbox"
                  checked={!!fillPreview}
                  onChange={(e) => onToggleFillPreview(e.target.checked)}
                />
                <span>Show fill on canvas</span>
              </label>
            </div>
          </div>

          {/* 2. Canvas & Size */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Canvas &amp; Size</div>
            <div className="ws-inspector-section__body">
              <div className="micro-field">
                <span>Size preset</span>
                <Select
                  aria-label="Canvas size preset"
                  value={activeCanvasPresetId}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id === 'custom') patch({ presetId: 'custom' });
                    else applyPreset(id);
                  }}
                >
                  {MARKETPLACE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.width} × {p.height}
                    </option>
                  ))}
                  <option value="custom">Custom size</option>
                </Select>
              </div>

              <div className="grid-2">
                <label className="micro-field">
                  <span>Width (px)</span>
                  <Input
                    type="number"
                    value={widthDraft}
                    onChange={(e) => setWidthDraft(e.target.value)}
                    onBlur={() => commitDimension('canvasWidth', widthDraft, setWidthDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDimension('canvasWidth', widthDraft, setWidthDraft);
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        setWidthDraft(String(settings.canvasWidth ?? 2000));
                        e.currentTarget.blur();
                      }
                    }}
                    min="64"
                    max="8192"
                  />
                </label>
                <label className="micro-field">
                  <span>Height (px)</span>
                  <Input
                    type="number"
                    value={heightDraft}
                    onChange={(e) => setHeightDraft(e.target.value)}
                    onBlur={() => commitDimension('canvasHeight', heightDraft, setHeightDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDimension('canvasHeight', heightDraft, setHeightDraft);
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        setHeightDraft(String(settings.canvasHeight ?? 2000));
                        e.currentTarget.blur();
                      }
                    }}
                    min="64"
                    max="8192"
                  />
                </label>
              </div>

              <SliderField
                label="Product fill"
                value={settings.productFillPct ?? 85}
                min={50}
                max={100}
                suffix="%"
                onChange={(v) => patch({ productFillPct: v })}
              />

              <div className="micro-field">
                <span>Output format</span>
                <Select
                  aria-label="Output format"
                  value={activeFmt}
                  onChange={(e) => patch({ outputFormat: e.target.value })}
                >
                  <option value="png">PNG — Lossless (transparent)</option>
                  <option value="jpg" disabled={transparentBg}>
                    {transparentBg ? 'JPEG — Requires solid background' : 'JPEG — Smaller file'}
                  </option>
                  <option value="webp">WebP — Compact (transparent)</option>
                </Select>
              </div>

              {activeFmt === 'jpg' || activeFmt === 'webp' ? (
                <SliderField
                  label="Quality"
                  value={settings.outputQuality ?? 92}
                  min={60}
                  max={100}
                  suffix="%"
                  onChange={(v) => patch({ outputQuality: v })}
                />
              ) : null}
            </div>
          </div>

          {/* 3. Light & Color */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Light &amp; Color</div>
            <div className="ws-inspector-section__body">
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={!!settings.autoAdjust}
                  onChange={(e) => patch({ autoAdjust: e.target.checked })}
                />
                <span>Auto-adjust</span>
              </label>

              <SliderField
                label="Exposure"
                value={settings.tone?.exposure ?? 0}
                min={-100}
                max={100}
                onChange={(v) => patch({ tone: { ...(settings.tone || {}), exposure: v } })}
              />
              <SliderField
                label="Warmth"
                value={settings.tone?.warmth ?? 0}
                min={-100}
                max={100}
                onChange={(v) => patch({ tone: { ...(settings.tone || {}), warmth: v } })}
              />
              <SliderField
                label="Saturation"
                value={settings.tone?.saturation ?? 0}
                min={-100}
                max={100}
                onChange={(v) => patch({ tone: { ...(settings.tone || {}), saturation: v } })}
              />
              <SliderField
                label="Brightness"
                value={settings.brightness ?? 0}
                min={-100}
                max={100}
                onChange={(v) => patch({ brightness: v })}
              />
              <SliderField
                label="Contrast"
                value={settings.contrast ?? 0}
                min={-100}
                max={100}
                onChange={(v) => patch({ contrast: v })}
              />

              <label
                className="toggle"
                style={!settings.removeBackground ? { opacity: 0.65 } : undefined}
                title="Requires Remove background to be enabled."
              >
                <input
                  type="checkbox"
                  checked={!!settings.shadow}
                  onChange={(e) => patch({ shadow: e.target.checked })}
                />
                <span>Add soft shadow</span>
              </label>
            </div>
          </div>

          {/* 4. Detail & Clarity */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Detail &amp; Clarity</div>
            <div className="ws-inspector-section__body">
              <SliderField
                label="Sharpen"
                value={settings.detail?.sharpen ?? 0}
                min={0}
                max={100}
                onChange={(v) => patch({ detail: { ...(settings.detail || {}), sharpen: v } })}
              />
              <div title="Values above 70 smooth out grain but may soften fine texture.">
                <SliderField
                  label="Noise reduction"
                  value={settings.detail?.denoise ?? 0}
                  min={0}
                  max={100}
                  onChange={(v) => patch({ detail: { ...(settings.detail || {}), denoise: v } })}
                />
              </div>
            </div>
          </div>

          {/* 5. Watermark */}
          <div className="ws-inspector-section">
            <div className="ws-inspector-section__title">Watermark</div>
            <div className="ws-inspector-section__body">
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={!!wm.enabled}
                  onChange={(e) => patchWatermark({ enabled: e.target.checked })}
                />
                <span>Show watermark</span>
              </label>

              {wm.enabled ? (
                <>
                  <div className="watermark-upload">
                    {watermarkSrc ? (
                      <div className="watermark-preview">
                        <img src={watermarkSrc} alt="Watermark preview" />
                      </div>
                    ) : (
                      <div className="watermark-preview is-empty">No logo yet</div>
                    )}
                    <Button onClick={onUploadWatermark}>
                      {wm.relativePath ? 'Replace logo…' : 'Choose logo…'}
                    </Button>
                  </div>

                  <div className="micro-field">
                    <span>Corner</span>
                    <Select
                      aria-label="Watermark corner"
                      value={wm.corner || 'br'}
                      onChange={(e) => patchWatermark({ corner: e.target.value })}
                    >
                      {WATERMARK_CORNERS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </Select>
                  </div>

                  <SliderField
                    label="Opacity"
                    value={Math.round((wm.opacity ?? 0.7) * 100)}
                    min={10}
                    max={100}
                    suffix="%"
                    onChange={(v) => patchWatermark({ opacity: v / 100 })}
                  />

                  {wm.relativePath ? (
                    <div className="ws-watermark-bridge">
                      {templateName == null ? (
                        <Button onClick={() => setTemplateName(`Watermark · ${new Date().toISOString().slice(0, 10)}`)}>
                          Save to Overlay Studio…
                        </Button>
                      ) : (
                        <form
                          className="ws-watermark-bridge__form"
                          onSubmit={(e) => { e.preventDefault(); saveWatermarkAsTemplate(); }}
                        >
                          <Input
                            autoFocus
                            aria-label="Overlay template name"
                            value={templateName}
                            disabled={savingTemplate}
                            onChange={(e) => setTemplateName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTemplateName(null); }
                            }}
                          />
                          <Button type="submit" disabled={savingTemplate || !templateName.trim()}>
                            {savingTemplate ? 'Saving…' : 'Save template'}
                          </Button>
                          <Button type="button" onClick={() => setTemplateName(null)} disabled={savingTemplate}>Cancel</Button>
                        </form>
                      )}
                      <p className="ws-hint">
                        Reuse this logo across products in Overlay Studio.
                      </p>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </fieldset>
      </div>

      <div className="ws-panel__actions">
        <div className="ws-panel__btn-row">
          <Button
            onClick={onApplyThis}
            disabled={!hasImage || processing}
            variant="primary"
            title="Apply adjustments to this image"
          >
            {processing ? 'Applying…' : 'Apply'}
          </Button>
          <Button
            onClick={onApplyAll}
            disabled={!hasImage || processing || totalImages < 1}
            title={`Apply adjustments to all ${totalImages} ${totalImages === 1 ? 'image' : 'images'}`}
          >
            Apply all ({totalImages})
          </Button>
        </div>
        {isProcessed && onRevert ? (
          <Button
            block
            size="sm"
            variant="ghost"
            onClick={onRevert}
            disabled={!hasImage || processing}
            title="Discard the edited render and restore the original photo"
          >
            Revert to original
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
