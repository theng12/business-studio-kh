/**
 * Together AI image provider adapter (FLUX Kontext, FLUX, Stable Diffusion, etc.).
 *
 * Uses Together's OpenAI-style `/v1/models` and `/v1/images/generations` endpoints.
 */

const { fetchWithTimeout, TIMEOUT_GENERATE, TIMEOUT_HEALTH } = require('../_fetchTimeouts');
const { RATIO_PIXELS, fileToDataUrl, readJson, assertHttpOk } = require('./_shared');

const id = 'together';
const label = 'Together AI';
const description = 'Open-source & FLUX image models (Kontext editing, FLUX.1, Stable Diffusion).';
const configKey = 'togetherApiKey';
const docsUrl = 'https://api.together.xyz/settings/api-keys';
const API_BASE = 'https://api.together.xyz/v1';

const FALLBACK_MODELS = [
  'black-forest-labs/FLUX.1-kontext-pro',
  'black-forest-labs/FLUX.1-schnell-Free',
];

const SIZES = Object.keys(RATIO_PIXELS);

function isImageModelId(modelId) {
  return /(flux|stable-diffusion|sdxl|ideogram|recraft|imagen|seedream|qwen-image|hidream)/i.test(String(modelId ?? '').trim());
}

function imageModelsFrom(ids) {
  return [...new Set((ids ?? []).map((x) => String(x ?? '').trim()).filter(Boolean).filter(isImageModelId))].sort();
}

function capabilitiesFor(modelId) {
  const lower = String(modelId ?? '').toLowerCase();
  return {
    sizes: SIZES,
    qualities: ['auto'],
    supportsSource: /(kontext|edit|img2img|inpaint)/i.test(lower),
    nMax: 4,
    customSizes: false,
  };
}

function authHeaders(apiKey) {
  return { Authorization: `Bearer ${String(apiKey ?? '').trim()}` };
}

async function listModels(apiKey) {
  const res = await fetchWithTimeout(`${API_BASE}/models`, {
    method: 'GET',
    headers: authHeaders(apiKey),
  }, TIMEOUT_HEALTH);
  const body = await readJson(res);
  assertHttpOk(label, res, body, 'model list');
  const rows = Array.isArray(body) ? body : (Array.isArray(body?.data) ? body.data : []);
  const imageIds = rows
    .filter((m) => m?.type === 'image' || isImageModelId(m?.id))
    .map((m) => m?.id)
    .filter(Boolean);
  return [...new Set(imageIds.map((x) => String(x).trim()))].sort();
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

function extractOutputUrls(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  return rows
    .map((r) => {
      if (r?.b64_json) return `data:image/png;base64,${r.b64_json}`;
      if (r?.url) return r.url;
      return null;
    })
    .filter(Boolean);
}

async function generate(apiKey, { model, prompt, sourceImageAbs, options = {} } = {}) {
  if (!model) throw new Error('model required');
  const caps = capabilitiesFor(model);
  const dims = RATIO_PIXELS[options.size] ?? RATIO_PIXELS['1:1'];
  const n = Math.max(1, Math.min(caps.nMax, Number(options.n ?? options.numImages ?? options.nVariants ?? 1) || 1));
  const useEdits = caps.supportsSource && !!sourceImageAbs;

  const payload = {
    model,
    prompt: String(prompt ?? ''),
    width: dims.width,
    height: dims.height,
    n,
    response_format: 'b64_json',
  };
  if (useEdits) {
    const { dataUrl } = await fileToDataUrl(sourceImageAbs);
    payload.image_url = dataUrl;
  }

  const res = await fetchWithTimeout(`${API_BASE}/images/generations`, {
    method: 'POST',
    headers: { ...authHeaders(apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, TIMEOUT_GENERATE);
  const body = await readJson(res);
  assertHttpOk(label, res, body, useEdits ? 'image edit' : 'image generation');
  const outputUrls = extractOutputUrls(body);
  if (outputUrls.length === 0) throw new Error('Together AI returned no image data');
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
  extractOutputUrls,
};
