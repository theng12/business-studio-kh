/**
 * Google Gemini & Imagen image provider adapter.
 *
 * Supports:
 *  - Gemini native image generation & editing (`gemini-*-image*`) via `:generateContent`
 *    (supports both text-to-image and image-to-image edits using inlineData).
 *  - Imagen models (`imagen-*`) via `:predict` (text-to-image).
 *  - Live model discovery via `GET /v1beta/models`.
 */

const { fetchWithTimeout, TIMEOUT_GENERATE, TIMEOUT_HEALTH } = require('../_fetchTimeouts');
const { fileToDataUrl, readJson, assertHttpOk } = require('./_shared');

const id = 'gemini';
const label = 'Google Gemini';
const description = 'Gemini image generation & editing (Nano Banana / Imagen) via Google AI Studio.';
const configKey = 'geminiApiKey';
const docsUrl = 'https://aistudio.google.com/apikey';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const FALLBACK_MODELS = ['gemini-2.5-flash-image'];

const GEMINI_SIZES = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'];
const IMAGEN_SIZES = ['1:1', '3:4', '4:3', '9:16', '16:9'];

function stripModelPrefix(raw) {
  return String(raw ?? '').trim().replace(/^models\//i, '');
}

function isImageModelId(modelId) {
  const idClean = stripModelPrefix(modelId);
  return /(^gemini-.*image|^imagen-)/i.test(idClean);
}

function imageModelsFrom(ids) {
  return [...new Set((ids ?? []).map(stripModelPrefix).filter(isImageModelId))].sort();
}

function capabilitiesFor(modelId) {
  const clean = stripModelPrefix(modelId).toLowerCase();
  if (clean.startsWith('imagen-')) {
    return {
      sizes: IMAGEN_SIZES,
      qualities: ['auto'],
      supportsSource: false,
      nMax: 4,
      customSizes: false,
    };
  }
  return {
    sizes: GEMINI_SIZES,
    qualities: ['auto'],
    supportsSource: true,
    nMax: 4,
    customSizes: false,
  };
}

function assertGeminiOk(res, body, opLabel) {
  if (res.ok) return;
  // Google AI Studio commonly returns 400 API_KEY_INVALID as well as 401/403
  const msg = String(body?.error?.message ?? '');
  if (res.status === 400 && /api[_\s]?key/i.test(msg)) {
    throw new Error('Google Gemini rejected the API key (400)');
  }
  assertHttpOk(label, res, body, opLabel);
}

/** Fetch active image-capable model IDs from the Gemini API. */
async function listModels(apiKey) {
  const key = String(apiKey ?? '').trim();
  const res = await fetchWithTimeout(
    `${API_BASE}/models?key=${encodeURIComponent(key)}&pageSize=200`,
    { method: 'GET' },
    TIMEOUT_HEALTH,
  );
  const body = await readJson(res);
  assertGeminiOk(res, body, 'model list');
  const rows = Array.isArray(body?.models) ? body.models : [];
  const rawIds = rows
    .filter((m) => {
      const methods = m?.supportedGenerationMethods;
      if (!Array.isArray(methods) || methods.length === 0) return true;
      return methods.includes('generateContent') || methods.includes('predict');
    })
    .map((m) => m?.name);
  return imageModelsFrom(rawIds);
}

async function testConnection(apiKey) {
  const trimmed = String(apiKey ?? '').trim();
  if (!trimmed) throw new Error('API key is empty');
  const models = await listModels(trimmed);
  return {
    ok: true,
    hint: models.length
      ? `${models.length} image model${models.length === 1 ? '' : 's'} available`
      : 'reachable (no image models listed)',
  };
}

function extractGeminiImages(body) {
  const urls = [];
  const candidates = Array.isArray(body?.candidates) ? body.candidates : [];
  for (const cand of candidates) {
    const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data) {
        const mime = inline.mimeType || inline.mime_type || 'image/png';
        urls.push(`data:${mime};base64,${inline.data}`);
      }
    }
  }
  return urls;
}

function extractImagenImages(body) {
  const preds = Array.isArray(body?.predictions) ? body.predictions : [];
  return preds
    .map((p) => {
      if (!p?.bytesBase64Encoded) return null;
      const mime = p.mimeType || 'image/png';
      return `data:${mime};base64,${p.bytesBase64Encoded}`;
    })
    .filter(Boolean);
}

async function generate(apiKey, { model, prompt, sourceImageAbs, options = {} } = {}) {
  const key = String(apiKey ?? '').trim();
  const cleanModel = stripModelPrefix(model);
  if (!cleanModel) throw new Error('model required');
  const caps = capabilitiesFor(cleanModel);
  const ratio = options.size && options.size !== 'auto' && caps.sizes.includes(options.size) ? options.size : undefined;
  const n = Math.max(1, Math.min(caps.nMax, Number(options.n ?? options.numImages ?? options.nVariants ?? 1) || 1));

  if (cleanModel.toLowerCase().startsWith('imagen-')) {
    const res = await fetchWithTimeout(
      `${API_BASE}/models/${encodeURIComponent(cleanModel)}:predict?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instances: [{ prompt: String(prompt ?? '') }],
          parameters: {
            sampleCount: n,
            ...(ratio ? { aspectRatio: ratio } : {}),
          },
        }),
      },
      TIMEOUT_GENERATE,
    );
    const body = await readJson(res);
    assertGeminiOk(res, body, 'image generation');
    const outputUrls = extractImagenImages(body);
    if (outputUrls.length === 0) throw new Error('Google Imagen returned no image data');
    return { outputUrls, usage: null };
  }

  // Gemini native image generation/editing (`generateContent`)
  const parts = [];
  if (caps.supportsSource && sourceImageAbs) {
    const { mime, bytes } = await fileToDataUrl(sourceImageAbs);
    parts.push({ inlineData: { mimeType: mime, data: bytes.toString('base64') } });
  }
  parts.push({ text: String(prompt ?? '') });

  const generationConfig = {
    responseModalities: ['IMAGE', 'TEXT'],
    ...(ratio ? { imageConfig: { aspectRatio: ratio } } : {}),
  };

  const outputUrls = [];
  for (let i = 0; i < n; i += 1) {
    const res = await fetchWithTimeout(
      `${API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig,
        }),
      },
      TIMEOUT_GENERATE,
    );
    const body = await readJson(res);
    assertGeminiOk(res, body, sourceImageAbs ? 'image edit' : 'image generation');
    outputUrls.push(...extractGeminiImages(body));
  }

  if (outputUrls.length === 0) throw new Error('Google Gemini returned no image data');
  return { outputUrls, usage: null };
}

module.exports = {
  id,
  label,
  description,
  configKey,
  docsUrl,
  FALLBACK_MODELS,
  fallbackModels: FALLBACK_MODELS,
  isImageModelId,
  imageModelsFrom,
  capabilitiesFor,
  listModels,
  testConnection,
  generate,
  extractGeminiImages,
  extractImagenImages,
};
