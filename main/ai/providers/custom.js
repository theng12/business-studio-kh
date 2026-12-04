/**
 * Custom OpenAI-compatible image provider adapter.
 *
 * Lets teams plug in any self-hosted or third-party proxy speaking the OpenAI
 * `/v1/models`, `/v1/images/generations`, and `/v1/images/edits` contract.
 */

const fs = require('node:fs');
const path = require('node:path');
const { fetchWithTimeout, TIMEOUT_GENERATE, TIMEOUT_HEALTH } = require('../_fetchTimeouts');
const { mimeFor, readJson, assertHttpOk } = require('./_shared');

const id = 'custom';
const label = 'Custom (OpenAI-Compatible)';
const description = 'Any OpenAI-compatible image API gateway or local server (Base URL + API key).';
const configKey = 'customAiApiKey';
const baseUrlConfigKey = 'customAiBaseUrl';
const modelConfigKey = 'customAiModelId';
const docsUrl = null;
const FALLBACK_MODELS = [];

const SIZES = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'];
const SIZE_MAP = {
  auto: 'auto',
  '1:1': '1024x1024',
  '3:2': '1536x1024',
  '2:3': '1024x1536',
  '4:3': '1280x960',
  '3:4': '960x1280',
  '16:9': '1536x864',
  '9:16': '864x1536',
};

function normalizeBaseUrl(raw) {
  const s = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) throw new Error('Base URL must start with http:// or https://');
  return s;
}

function isImageModelId(modelId) {
  return Boolean(String(modelId ?? '').trim());
}

function imageModelsFrom(ids) {
  const clean = [...new Set((ids ?? []).map((x) => String(x ?? '').trim()).filter(Boolean))];
  const likely = clean.filter((m) => /(image|flux|dall-e|sdxl|diffusion|imagen|edit|kontext|recraft)/i.test(m));
  return (likely.length > 0 ? likely : clean).sort();
}

function capabilitiesFor() {
  return {
    sizes: SIZES,
    qualities: ['auto', 'low', 'medium', 'high'],
    supportsSource: true,
    nMax: 8,
    customSizes: false,
  };
}

function authHeaders(apiKey) {
  const key = String(apiKey ?? '').trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

async function listModels(apiKey, opts = {}) {
  const base = normalizeBaseUrl(opts.baseUrl);
  const manual = String(opts.manualModelId ?? '').trim();
  if (!base) return manual ? [manual] : [];

  let discovered = [];
  try {
    const res = await fetchWithTimeout(`${base}/models`, {
      method: 'GET',
      headers: authHeaders(apiKey),
    }, TIMEOUT_HEALTH);
    const body = await readJson(res);
    if (res.status === 401 || res.status === 403) assertHttpOk(label, res, body, 'model list');
    if (res.ok) {
      const rows = Array.isArray(body?.data) ? body.data : (Array.isArray(body) ? body : []);
      discovered = imageModelsFrom(rows.map((m) => m?.id).filter(Boolean));
    }
  } catch (err) {
    if (err.message.includes('rejected')) throw err;
    // Some gateways do not implement GET /models — if a manual model ID was configured, still allow it.
    if (!manual) throw err;
  }

  const out = new Set(discovered);
  if (manual) out.add(manual);
  return [...out].sort();
}

async function testConnection(apiKey, opts = {}) {
  const base = normalizeBaseUrl(opts.baseUrl);
  if (!base) throw new Error('Base URL is required');
  const models = await listModels(apiKey, opts);
  return {
    ok: true,
    hint: models.length
      ? `${models.length} model${models.length === 1 ? '' : 's'} available`
      : 'reachable (add a manual model ID if /models is empty)',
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

async function generate(apiKey, { model, prompt, sourceImageAbs, options = {} } = {}, opts = {}) {
  const base = normalizeBaseUrl(opts.baseUrl);
  if (!base) throw new Error('Custom AI Base URL not configured — add it in Settings → Studio & Export.');
  if (!model) throw new Error('model required');

  const size = SIZE_MAP[options.size] && options.size !== 'auto' ? SIZE_MAP[options.size] : undefined;
  const quality = options.quality && options.quality !== 'auto' ? options.quality : undefined;
  const n = Math.max(1, Math.min(8, Number(options.n ?? options.numImages ?? options.nVariants ?? 1) || 1));
  const useEdits = !!sourceImageAbs;

  let res;
  if (useEdits) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', String(prompt ?? ''));
    form.append('n', String(n));
    if (size) form.append('size', size);
    if (quality) form.append('quality', quality);
    const bytes = await fs.promises.readFile(sourceImageAbs);
    form.append('image', new Blob([bytes], { type: mimeFor(sourceImageAbs) }), path.basename(sourceImageAbs));
    res = await fetchWithTimeout(`${base}/images/edits`, {
      method: 'POST',
      headers: authHeaders(apiKey),
      body: form,
    }, TIMEOUT_GENERATE);
  } else {
    res = await fetchWithTimeout(`${base}/images/generations`, {
      method: 'POST',
      headers: { ...authHeaders(apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt: String(prompt ?? ''),
        n,
        ...(size ? { size } : {}),
        ...(quality ? { quality } : {}),
      }),
    }, TIMEOUT_GENERATE);
  }

  const body = await readJson(res);
  assertHttpOk(label, res, body, useEdits ? 'image edit' : 'image generation');
  const outputUrls = extractOutputUrls(body);
  if (outputUrls.length === 0) throw new Error('Custom provider returned no image data');
  return { outputUrls, usage: body?.usage ?? null };
}

module.exports = {
  id,
  label,
  description,
  configKey,
  baseUrlConfigKey,
  modelConfigKey,
  docsUrl,
  FALLBACK_MODELS,
  fallbackModels: FALLBACK_MODELS,
  isImageModelId,
  imageModelsFrom,
  capabilitiesFor,
  listModels,
  testConnection,
  generate,
  normalizeBaseUrl,
};
