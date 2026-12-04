/**
 * Shared helpers for AI image provider adapters.
 */

const fs = require('node:fs');
const path = require('node:path');

function mimeFor(absPath) {
  const ext = path.extname(String(absPath ?? '')).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

async function fileToDataUrl(absPath) {
  const mime = mimeFor(absPath);
  const bytes = await fs.promises.readFile(absPath);
  return { mime, bytes, dataUrl: `data:${mime};base64,${bytes.toString('base64')}` };
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { _raw: text }; }
}

function retryAfterMsFrom(headers) {
  const h = (name) => (typeof headers?.get === 'function' ? headers.get(name) : headers?.[name]);
  const parseSpan = (text) => {
    const m = String(text ?? '').trim().match(/^(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s$/);
    return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3])) * 1000 : null;
  };
  const retryAfter = String(h('retry-after') ?? '').trim();
  let ms = retryAfter ? (/^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()) : null;
  if (!Number.isFinite(ms) || ms <= 0) ms = parseSpan(h('x-ratelimit-reset-requests'));
  if (!Number.isFinite(ms) || ms <= 0) ms = 30_000;
  return Math.min(180_000, Math.max(5_000, ms));
}

function assertHttpOk(providerLabel, res, body, opLabel) {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403) {
    throw new Error(`${providerLabel} rejected the API key (${res.status})`);
  }
  if (res.status === 429) {
    const err = new Error(`${providerLabel} rate limit (429) — try again in a moment`);
    err.rateLimited = true;
    err.retryAfterMs = retryAfterMsFrom(res.headers);
    throw err;
  }
  const message = body?.error?.message || body?.detail || body?.message || body?._raw || `HTTP ${res.status}`;
  throw new Error(`${providerLabel} ${opLabel} failed: ${message}`);
}

/** Standard pixel dimensions (multiples of 64) for ratio labels. */
const RATIO_PIXELS = {
  '1:1':  { width: 1024, height: 1024 },
  '3:2':  { width: 1152, height: 768 },
  '2:3':  { width: 768,  height: 1152 },
  '4:3':  { width: 1152, height: 896 },
  '3:4':  { width: 896,  height: 1152 },
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768,  height: 1344 },
};

function prettyModelName(modelId) {
  const leaf = String(modelId ?? '').includes('/') ? String(modelId).split('/').slice(-2).join(' ') : String(modelId ?? '');
  return leaf
    .split(/[-_/\s]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^gpt$/i.test(part)) return 'GPT';
      if (/^dall$/i.test(part)) return 'DALL';
      if (/^e$/i.test(part)) return 'E';
      if (/^flux$/i.test(part)) return 'FLUX';
      if (/^sdxl$/i.test(part)) return 'SDXL';
      if (/^ai$/i.test(part)) return 'AI';
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

module.exports = {
  mimeFor,
  fileToDataUrl,
  readJson,
  retryAfterMsFrom,
  assertHttpOk,
  RATIO_PIXELS,
  prettyModelName,
};
