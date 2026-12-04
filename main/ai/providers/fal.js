/**
 * fal.ai image provider adapter — fast serverless FLUX & generative media models.
 */

const { fetchWithTimeout, TIMEOUT_GENERATE, TIMEOUT_HEALTH } = require('../_fetchTimeouts');
const { fileToDataUrl, readJson, assertHttpOk } = require('./_shared');

const id = 'fal';
const label = 'fal.ai';
const description = 'Fast serverless FLUX, Kontext, Recraft & image-to-image endpoints.';
const configKey = 'falApiKey';
const docsUrl = 'https://fal.ai/dashboard/keys';
const DISCOVERY_BASE = 'https://api.fal.ai/v1';
const RUN_BASE = 'https://fal.run';

const FALLBACK_MODELS = [
  'fal-ai/flux-pro/kontext',
  'fal-ai/flux/dev/image-to-image',
  'fal-ai/flux/schnell',
];

const SIZE_MAP = {
  '1:1': 'square_hd',
  '3:2': { width: 1152, height: 768 },
  '2:3': { width: 768, height: 1152 },
  '4:3': 'landscape_4_3',
  '3:4': 'portrait_4_3',
  '16:9': 'landscape_16_9',
  '9:16': 'portrait_16_9',
};
const SIZES = ['auto', ...Object.keys(SIZE_MAP)];

function isImageModelId(modelId) {
  const s = String(modelId ?? '').trim();
  return /^(fal-ai|bfl|black-forest-labs)\//i.test(s) || /(flux|kontext|recraft|seedream|imagen|ideogram|image)/i.test(s);
}

function imageModelsFrom(ids) {
  return [...new Set((ids ?? []).map((x) => String(x ?? '').trim()).filter(isImageModelId))].sort();
}

function capabilitiesFor(modelId) {
  const lower = String(modelId ?? '').toLowerCase();
  return {
    sizes: SIZES,
    qualities: ['auto'],
    supportsSource: /(edit|kontext|image-to-image|img2img|inpaint|i2i)/i.test(lower),
    nMax: 4,
    customSizes: false,
  };
}

function authHeaders(apiKey) {
  return { Authorization: `Key ${String(apiKey ?? '').trim()}` };
}

async function listModels(apiKey) {
  const headers = authHeaders(apiKey);
  const collected = [];
  for (const category of ['image-to-image', 'text-to-image']) {
    const res = await fetchWithTimeout(
      `${DISCOVERY_BASE}/models?category=${encodeURIComponent(category)}&status=active&limit=40`,
      { method: 'GET', headers },
      TIMEOUT_HEALTH,
    );
    const body = await readJson(res);
    if (res.status === 401 || res.status === 403) {
      assertHttpOk(label, res, body, 'model list');
    }
    if (!res.ok) continue;
    const rows = Array.isArray(body?.models) ? body.models : (Array.isArray(body?.data) ? body.data : []);
    for (const r of rows) {
      const ep = r?.endpoint_id || r?.id;
      if (ep) collected.push(ep);
    }
  }
  const clean = imageModelsFrom(collected);
  return clean.length > 0 ? clean : [...FALLBACK_MODELS];
}

async function testConnection(apiKey) {
  const trimmed = String(apiKey ?? '').trim();
  if (!trimmed) throw new Error('API key is empty');
  const models = await listModels(trimmed);
  return {
    ok: true,
    hint: `${models.length} image endpoint${models.length === 1 ? '' : 's'} ready`,
  };
}

function extractOutputUrls(body) {
  if (Array.isArray(body?.images)) {
    return body.images.map((img) => img?.url).filter(Boolean);
  }
  if (body?.image?.url) return [body.image.url];
  return [];
}

async function generate(apiKey, { model, prompt, sourceImageAbs, options = {} } = {}) {
  const endpoint = String(model ?? '').trim().replace(/^\/+/, '');
  if (!endpoint) throw new Error('model required');
  const caps = capabilitiesFor(endpoint);
  const n = Math.max(1, Math.min(caps.nMax, Number(options.n ?? options.numImages ?? options.nVariants ?? 1) || 1));
  const useEdits = caps.supportsSource && !!sourceImageAbs;

  const payload = {
    prompt: String(prompt ?? ''),
    num_images: n,
  };
  if (options.size && options.size !== 'auto' && SIZE_MAP[options.size]) {
    payload.image_size = SIZE_MAP[options.size];
  }
  if (useEdits) {
    const { dataUrl } = await fileToDataUrl(sourceImageAbs);
    payload.image_url = dataUrl;
  }

  const res = await fetchWithTimeout(`${RUN_BASE}/${endpoint}`, {
    method: 'POST',
    headers: { ...authHeaders(apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, TIMEOUT_GENERATE);
  const body = await readJson(res);
  assertHttpOk(label, res, body, useEdits ? 'image edit' : 'image generation');
  const outputUrls = extractOutputUrls(body);
  if (outputUrls.length === 0) throw new Error('fal.ai returned no image data');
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
