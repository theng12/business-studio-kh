/**
 * Mocked-fetch unit tests for Gemini, Together AI, fal.ai, and Custom OpenAI-compatible adapters.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const registry = require('../main/ai/providers/registry');
const gemini = require('../main/ai/providers/gemini');
const together = require('../main/ai/providers/together');
const fal = require('../main/ai/providers/fal');
const custom = require('../main/ai/providers/custom');

function mockFetch(handler) {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const out = await handler(String(url), init);
    return {
      ok: out.status >= 200 && out.status < 300,
      status: out.status,
      headers: new Headers(out.headers ?? {}),
      text: async () => (out.body == null ? '' : JSON.stringify(out.body)),
    };
  };
  return { calls, restore: () => { global.fetch = original; } };
}

function makeTmpPng() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-multi-'));
  const file = path.join(tmp, 'src.png');
  fs.writeFileSync(file, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return { tmp, file };
}

test('registry exposes 5 first-class providers cleanly', () => {
  const ids = registry.listProviders().map((p) => p.id);
  assert.deepEqual(ids, ['gemini', 'openai', 'together', 'fal', 'custom']);
  assert.equal(registry.getProvider('GEMINI')?.id, 'gemini');
});

test('gemini listModels filters image-capable models & supports generateContent edit', async () => {
  const { tmp, file } = makeTmpPng();
  const m = mockFetch((url) => {
    if (url.includes('/models?')) {
      return {
        status: 200,
        body: {
          models: [
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/imagen-3.0-generate-002', supportedGenerationMethods: ['predict'] },
          ],
        },
      };
    }
    return {
      status: 200,
      body: {
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: 'image/png', data: 'AQID' } }],
          },
        }],
      },
    };
  });

  try {
    const listed = await gemini.listModels('gem-key');
    assert.deepEqual(listed, ['gemini-2.5-flash-image', 'imagen-3.0-generate-002']);

    const check = await gemini.testConnection('gem-key');
    assert.equal(check.ok, true);

    const res = await gemini.generate('gem-key', {
      model: 'gemini-2.5-flash-image',
      prompt: 'Put product in showroom',
      sourceImageAbs: file,
      options: { size: '4:3', numImages: 1 },
    });
    assert.deepEqual(res.outputUrls, ['data:image/png;base64,AQID']);
    const postCall = m.calls.find((c) => c.init.method === 'POST');
    assert.match(postCall.url, /gemini-2\.5-flash-image:generateContent/);
    const sentBody = JSON.parse(postCall.init.body);
    assert.equal(sentBody.contents[0].parts.length, 2);
    assert.equal(sentBody.generationConfig.imageConfig.aspectRatio, '4:3');
  } finally {
    m.restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('together listModels & generate handle both text-to-image and source image', async () => {
  const { tmp, file } = makeTmpPng();
  const m = mockFetch((url) => {
    if (url.endsWith('/models')) {
      return {
        status: 200,
        body: [
          { id: 'meta-llama/Llama-3-8b', type: 'chat' },
          { id: 'black-forest-labs/FLUX.1-kontext-pro', type: 'image' },
        ],
      };
    }
    return {
      status: 200,
      body: { data: [{ b64_json: 'BAUG' }] },
    };
  });

  try {
    const listed = await together.listModels('tog-key');
    assert.deepEqual(listed, ['black-forest-labs/FLUX.1-kontext-pro']);
    const check = await together.testConnection('tog-key');
    assert.equal(check.ok, true);

    const res = await together.generate('tog-key', {
      model: 'black-forest-labs/FLUX.1-kontext-pro',
      prompt: 'Clean background',
      sourceImageAbs: file,
      options: { size: '16:9' },
    });
    assert.deepEqual(res.outputUrls, ['data:image/png;base64,BAUG']);
    const postCall = m.calls.find((c) => c.init.method === 'POST');
    const sent = JSON.parse(postCall.init.body);
    assert.equal(sent.width, 1344);
    assert.equal(sent.height, 768);
    assert.match(sent.image_url, /^data:image\/png;base64,/);
  } finally {
    m.restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('fal listModels & generate send Key auth and parse image array', async () => {
  const { tmp, file } = makeTmpPng();
  const m = mockFetch((url) => {
    if (url.includes('api.fal.ai/v1/models')) {
      return { status: 200, body: { models: [{ endpoint_id: 'fal-ai/flux-pro/kontext' }] } };
    }
    return { status: 200, body: { images: [{ url: 'https://cdn.fal.test/out.png' }] } };
  });

  try {
    const listed = await fal.listModels('fal-key');
    assert.deepEqual(listed, ['fal-ai/flux-pro/kontext']);
    const res = await fal.generate('fal-key', {
      model: 'fal-ai/flux-pro/kontext',
      prompt: 'Studio lighting',
      sourceImageAbs: file,
      options: { size: '1:1' },
    });
    assert.deepEqual(res.outputUrls, ['https://cdn.fal.test/out.png']);
    const postCall = m.calls.find((c) => c.init.method === 'POST');
    assert.equal(postCall.init.headers.Authorization, 'Key fal-key');
    assert.match(postCall.url, /fal\.run\/fal-ai\/flux-pro\/kontext$/);
  } finally {
    m.restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('custom OpenAI-compatible provider discovers models, edits & generates', async () => {
  const { tmp, file } = makeTmpPng();
  const m = mockFetch((url) => {
    if (url.endsWith('/models')) {
      return { status: 200, body: { data: [{ id: 'flux-custom' }, { id: 'llama-text' }] } };
    }
    return { status: 200, body: { data: [{ url: 'https://proxy.local/out.png' }] } };
  });

  try {
    const listed = await custom.listModels('c-key', { baseUrl: 'https://proxy.local/v1/', manualModelId: 'manual-img' });
    assert.deepEqual(listed, ['flux-custom', 'manual-img']);

    const check = await custom.testConnection('c-key', { baseUrl: 'https://proxy.local/v1' });
    assert.equal(check.ok, true);

    const editRes = await custom.generate('c-key', {
      model: 'flux-custom',
      prompt: 'Show on marble floor',
      sourceImageAbs: file,
    }, { baseUrl: 'https://proxy.local/v1' });
    assert.deepEqual(editRes.outputUrls, ['https://proxy.local/out.png']);

    const genRes = await custom.generate('c-key', {
      model: 'flux-custom',
      prompt: 'White ceramic sink',
    }, { baseUrl: 'https://proxy.local/v1' });
    assert.deepEqual(genRes.outputUrls, ['https://proxy.local/out.png']);

    assert.match(m.calls[2].url, /\/images\/edits$/);
    assert.match(m.calls[3].url, /\/images\/generations$/);
  } finally {
    m.restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
