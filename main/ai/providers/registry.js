/**
 * Extensible AI image provider registry.
 *
 * Adding a new first-class provider in the future requires creating one adapter
 * under `main/ai/providers/<id>.js` matching this contract and adding it to
 * `PROVIDERS` below:
 *   - metadata: { id, label, description, configKey, baseUrlConfigKey?, modelConfigKey?, docsUrl?, fallbackModels }
 *   - methods:  isImageModelId, imageModelsFrom, capabilitiesFor, listModels, testConnection, generate
 */

const gemini = require('./gemini');
const openai = require('./openai');
const together = require('./together');
const fal = require('./fal');
const custom = require('./custom');

const PROVIDERS = [gemini, openai, together, fal, custom];

const BY_ID = new Map(PROVIDERS.map((p) => [p.id, p]));

function getProvider(providerId) {
  return BY_ID.get(String(providerId ?? '').trim().toLowerCase()) ?? null;
}

function listProviders() {
  return PROVIDERS;
}

/** Extract { apiKey, baseUrl, manualModelId, configured } for a provider from config. */
function providerConfigFrom(cfg = {}, providerId) {
  const provider = getProvider(providerId);
  if (!provider) return { apiKey: '', baseUrl: '', manualModelId: '', configured: false };
  const apiKey = String(cfg[provider.configKey] ?? '').trim();
  const baseUrl = provider.baseUrlConfigKey ? String(cfg[provider.baseUrlConfigKey] ?? '').trim() : '';
  const manualModelId = provider.modelConfigKey ? String(cfg[provider.modelConfigKey] ?? '').trim() : '';
  const configured = provider.id === 'custom'
    ? Boolean(baseUrl && (apiKey || manualModelId))
    : Boolean(apiKey);
  return { apiKey, baseUrl, manualModelId, configured };
}

module.exports = {
  PROVIDERS,
  listProviders,
  getProvider,
  providerConfigFrom,
};
