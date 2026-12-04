/**
 * Multi-provider dynamic AI image model catalog.
 *
 * Each configured provider discovers its live image models from its own API
 * (`main/ai/providers/<id>.js`), normalized into `<provider>:<modelId>` keys.
 * When no provider keys are configured yet (or live discovery fails), small
 * built-in fallback lists keep AI Studio usable so the picker is never empty.
 *
 * Legacy note: retired `kie:*` and un-prefixed `fal-ai/...` keys intentionally
 * resolve to `null` in `byKey` so dead historical tasks fail cleanly.
 */

const registry = require('./providers/registry');
const { prettyModelName } = require('./providers/_shared');
const pricing = require('./pricing');

const FALLBACK_MODEL_IDS = registry.getProvider('openai')?.FALLBACK_MODELS ?? ['gpt-image-2'];
const DATED_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/;

/** Build a catalog entry (the shape the renderer consumes) for one model id on a provider. */
function entryFor(modelId, providerId = 'openai') {
  const provider = registry.getProvider(providerId);
  if (!provider) return null;
  const cleanId = String(modelId ?? '').trim();
  const key = `${provider.id}:${cleanId}`;
  const caps = provider.capabilitiesFor(cleanId);
  const deprecated = provider.id === 'openai' && /^dall-e-/i.test(cleanId);
  const estimatedPerImageUsd = pricing.estimateCost({ modelId: key, count: 1 })?.usd ?? null;
  return {
    key,
    provider: provider.id,
    providerLabel: provider.label,
    modelId: cleanId,
    displayName: prettyModelName(cleanId),
    family: caps.supportsSource ? 'Image edit' : 'Text-to-image',
    description: caps.supportsSource
      ? `${provider.label} image model — accepts a reference image for edits.`
      : `${provider.label} image model — prompt-only generation.`,
    supportsSource: Boolean(caps.supportsSource),
    sizes: caps.sizes,
    qualities: caps.qualities,
    nMax: caps.nMax,
    customSizes: Boolean(caps.customSizes),
    deprecated,
    estimatedPerImageUsd,
  };
}

/**
 * Catalog from a live model list for a single provider (defaults to `'openai'`).
 * Falls back to that provider's built-in list when empty.
 */
function catalogFor(modelIds, providerId = 'openai') {
  const provider = registry.getProvider(providerId);
  if (!provider) return [];
  const ids = provider.imageModelsFrom(modelIds ?? []);
  const fallback = provider.fallbackModels ?? [];
  const list = ids.length ? ids : provider.imageModelsFrom(fallback);
  if (provider.id === 'openai') {
    const names = new Set(list);
    const visible = list.filter((id) => !(DATED_SNAPSHOT.test(id) && names.has(id.replace(DATED_SNAPSHOT, ''))));
    return visible.map((id) => entryFor(id, provider.id)).filter(Boolean);
  }
  return list.map((id) => entryFor(id, provider.id)).filter(Boolean);
}

/**
 * Build a unified catalog from per-provider live results:
 * `providerResults` is an array of `{ providerId, modelIds }` objects.
 */
function catalogForProviders(providerResults = []) {
  const out = [];
  const seenKeys = new Set();
  for (const item of providerResults) {
    const provider = registry.getProvider(item?.providerId);
    if (!provider) continue;
    const entries = catalogFor(item?.modelIds ?? [], provider.id);
    for (const entry of entries) {
      if (!entry || seenKeys.has(entry.key)) continue;
      seenKeys.add(entry.key);
      out.push(entry);
    }
  }
  return out;
}

/** Default fallback catalog when no provider keys are saved yet. */
function fallbackCatalog() {
  return catalogForProviders([
    { providerId: 'gemini', modelIds: registry.getProvider('gemini')?.fallbackModels ?? [] },
    { providerId: 'openai', modelIds: FALLBACK_MODEL_IDS },
  ]);
}

/** Built-in OpenAI catalog kept exported for backwards compatibility. */
const MODELS = catalogFor(FALLBACK_MODEL_IDS, 'openai');

/**
 * Look up a catalog entry by key (`<provider>:<modelId>`) or bare OpenAI id.
 * Returns null for retired (`kie:*`, bare `fal-ai/*`) or unknown providers.
 */
function byKey(key) {
  if (!key) return null;
  const raw = String(key).trim();
  if (!raw) return null;

  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0) {
    const providerId = raw.slice(0, colonIdx).toLowerCase();
    const modelId = raw.slice(colonIdx + 1).trim();
    const provider = registry.getProvider(providerId);
    if (!provider || !modelId) return null;
    if (provider.isImageModelId(modelId)) {
      return entryFor(modelId, provider.id);
    }
    return null;
  }

  // Bare id without prefix: accept OpenAI image models only (keeps legacy OpenAI rows valid
  // while rejecting bare `fal-ai/nano-banana/edit` historical rows).
  const openai = registry.getProvider('openai');
  if (openai && openai.isImageModelId(raw)) {
    return entryFor(raw, 'openai');
  }
  return null;
}

function listByProvider(providerId) {
  const provider = registry.getProvider(providerId);
  if (!provider) return [];
  return catalogFor(provider.fallbackModels ?? [], provider.id);
}

module.exports = {
  MODELS,
  FALLBACK_MODEL_IDS,
  catalogFor,
  catalogForProviders,
  fallbackCatalog,
  entryFor,
  byKey,
  listByProvider,
};
