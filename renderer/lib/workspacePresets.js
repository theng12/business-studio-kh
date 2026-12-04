const STORAGE_PREFIX = 'bskh.workspace.recipes.v1';
const CLIPBOARD_KEY = 'bskh.workspace.clipboard.v1';

let memoryClipboard = null;

export const BUILTIN_WORKSPACE_PRESETS = [
  {
    id: 'builtin-showroom-shadow',
    name: 'Showroom White + Shadow',
    builtin: true,
    patch: {
      removeBackground: true,
      backgroundColor: '#FFFFFF',
      outputFormat: 'png',
      shadow: true,
      autoAdjust: true,
      tone: { exposure: 10, warmth: 0, saturation: 8 },
      detail: { sharpen: 15, denoise: 0 },
    },
  },
  {
    id: 'builtin-transparent-cutout',
    name: 'Transparent Cutout PNG',
    builtin: true,
    patch: {
      removeBackground: true,
      backgroundColor: 'transparent',
      outputFormat: 'png',
      shadow: false,
    },
  },
  {
    id: 'builtin-clean-bright',
    name: 'Clean Catalog · Bright',
    builtin: true,
    patch: {
      removeBackground: true,
      backgroundColor: '#FFFFFF',
      autoAdjust: false,
      brightness: 6,
      contrast: 8,
      tone: { exposure: 18, warmth: 0, saturation: 5 },
      detail: { sharpen: 12, denoise: 0 },
    },
  },
  {
    id: 'builtin-cool-showroom',
    name: 'Cool Showroom Fix',
    builtin: true,
    patch: {
      autoAdjust: true,
      tone: { exposure: 8, warmth: -18, saturation: 6 },
      detail: { sharpen: 10, denoise: 12 },
    },
  },
];

function storageKey(companyId) {
  return `${STORAGE_PREFIX}:${companyId || 'default'}`;
}

export function extractReusablePatch(settings) {
  if (!settings || typeof settings !== 'object') return {};
  return {
    presetId: settings.presetId ?? 'amazon',
    canvasWidth: settings.canvasWidth ?? 2000,
    canvasHeight: settings.canvasHeight ?? 2000,
    productFillPct: settings.productFillPct ?? 85,
    removeBackground: settings.removeBackground ?? true,
    backgroundColor: settings.backgroundColor ?? '#FFFFFF',
    outputFormat: settings.outputFormat ?? 'png',
    outputQuality: settings.outputQuality ?? 92,
    autoAdjust: !!settings.autoAdjust,
    brightness: Number(settings.brightness ?? 0),
    contrast: Number(settings.contrast ?? 0),
    shadow: !!settings.shadow,
    tone: {
      exposure: Number(settings.tone?.exposure ?? 0),
      warmth: Number(settings.tone?.warmth ?? 0),
      saturation: Number(settings.tone?.saturation ?? 0),
    },
    detail: {
      sharpen: Number(settings.detail?.sharpen ?? 0),
      denoise: Number(settings.detail?.denoise ?? 0),
    },
    watermark: {
      enabled: !!settings.watermark?.enabled,
      relativePath: settings.watermark?.relativePath ?? null,
      corner: settings.watermark?.corner ?? 'br',
      opacity: Number(settings.watermark?.opacity ?? 0.7),
    },
  };
}

export function applyPresetPatch(currentSettings, patch) {
  const safeCurrent = currentSettings || {};
  const safePatch = patch || {};
  return {
    ...safeCurrent,
    ...safePatch,
    tone: { ...(safeCurrent.tone || {}), ...(safePatch.tone || {}) },
    detail: { ...(safeCurrent.detail || {}), ...(safePatch.detail || {}) },
    watermark: safePatch.watermark
      ? { ...(safeCurrent.watermark || {}), ...safePatch.watermark }
      : safeCurrent.watermark,
  };
}

export function loadCustomWorkspacePresets(companyId) {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(companyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomWorkspacePresets(companyId, presets) {
  try {
    globalThis.localStorage?.setItem(storageKey(companyId), JSON.stringify(presets || []));
  } catch {
    // localStorage unavailable (tests / restricted WebView)
  }
}

export function createWorkspacePreset(companyId, name, settings) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return loadCustomWorkspacePresets(companyId);
  const existing = loadCustomWorkspacePresets(companyId);
  const next = [
    ...existing,
    {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      builtin: false,
      patch: extractReusablePatch(settings),
    },
  ];
  saveCustomWorkspacePresets(companyId, next);
  return next;
}

export function deleteWorkspacePreset(companyId, id) {
  const next = loadCustomWorkspacePresets(companyId).filter((p) => p.id !== id);
  saveCustomWorkspacePresets(companyId, next);
  return next;
}

export function copyWorkspaceSettings(settings) {
  const patch = extractReusablePatch(settings);
  memoryClipboard = patch;
  try {
    globalThis.sessionStorage?.setItem(CLIPBOARD_KEY, JSON.stringify(patch));
  } catch {
    // ignore
  }
  return patch;
}

export function getCopiedWorkspaceSettings() {
  if (memoryClipboard) return memoryClipboard;
  try {
    const raw = globalThis.sessionStorage?.getItem(CLIPBOARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      memoryClipboard = parsed;
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}
