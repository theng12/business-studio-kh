/**
 * Curated AI prompt library + preset preference & prompt-matching helpers.
 *
 * Each built-in item carries:
 *   - `effect`: concise human summary of what changes ("Background → Pure white")
 *   - `swatch`: CSS background gradient/color preview for quick visual scanning
 *
 * Custom presets live in SQLite (`ai_prompt_templates`). Per-company
 * enable/disable preferences (`disabledCustomIds`, `enabledBuiltinIds`) live
 * in localStorage so users choose which presets appear as 1-click pills in
 * the AI Studio Composer.
 */

export const PROMPT_CATEGORIES = [
  'Studio conversion',
  'Lighting',
  'Backgrounds',
  'Cleanup & retouch',
  'Color',
  'Product spec',
  'Angles',
  'Marketing',
];

export const PROMPT_LIBRARY = [
  // ── Studio conversion ─────────────────────────────────────────
  {
    id: 'lib.handheld-to-studio',
    category: 'Studio conversion',
    label: 'Hand-taken → studio',
    effect: 'Phone photo → White studio',
    swatch: 'linear-gradient(135deg, #cbd5e1 0%, #ffffff 60%, #f1f5f9 100%)',
    body: 'Turn this casual phone photo of the product into a clean professional studio product shot on a seamless pure-white background. Even soft lighting, true-to-life colours, crisp focus, product centered and upright. Keep the product exactly as-is — do not change its shape, pattern, or proportions.',
  },
  {
    id: 'lib.catalog-white',
    category: 'Studio conversion',
    label: 'Catalog white background',
    effect: 'Background → Pure white + shadow',
    swatch: 'linear-gradient(135deg, #ffffff 70%, #e2e8f0 100%)',
    body: 'Place the product on a pure white (#FFFFFF) seamless studio background. Remove all background clutter, soft even lighting, a subtle natural contact shadow beneath the product. Preserve the product\'s true colours and surface texture.',
  },
  {
    id: 'lib.ecommerce-hero',
    category: 'Studio conversion',
    label: 'E-commerce hero shot',
    effect: 'White studio + soft floor reflection',
    swatch: 'linear-gradient(180deg, #ffffff 55%, #dbeafe 100%)',
    body: 'Professional e-commerce hero shot of the product: centered on a clean white background, crisp edges, gentle soft reflection beneath, bright and inviting. Magazine-quality, no props, no text.',
  },

  // ── Lighting ─────────────────────────────────────────────────
  {
    id: 'lib.soft-studio-light',
    category: 'Lighting',
    label: 'Soft studio lighting',
    effect: 'Relight → Diffused softbox',
    swatch: 'linear-gradient(135deg, #fef9c3 0%, #f8fafc 70%)',
    body: 'Relight the product with soft, diffused studio lighting coming from the upper-left, gentle falloff and no harsh shadows. Preserve the material texture and true colours; keep the background unchanged.',
  },
  {
    id: 'lib.warm-showroom',
    category: 'Lighting',
    label: 'Warm showroom glow',
    effect: 'Relight → Warm golden key light',
    swatch: 'linear-gradient(135deg, #fde68a 0%, #fef3c7 100%)',
    body: 'Relight with a warm, inviting showroom glow: soft golden key light with subtle ambient fill, premium boutique feel. Keep the product\'s real colours accurate and avoid an orange colour cast.',
  },
  {
    id: 'lib.bright-even',
    category: 'Lighting',
    label: 'Bright & even (shadowless)',
    effect: 'Relight → High-key even brightness',
    swatch: 'linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)',
    body: 'Relight with bright, shadowless, perfectly even lighting as used for top-down flat-lay photography. Neutral white balance, clean highlights, no blown-out areas.',
  },

  // ── Backgrounds ──────────────────────────────────────────────
  {
    id: 'lib.marble',
    category: 'Backgrounds',
    label: 'White marble surface',
    effect: 'Scene → Polished white marble',
    swatch: 'linear-gradient(135deg, #f1f5f9 0%, #e2e8f0 50%, #f8fafc 100%)',
    body: 'Place the product on a polished white marble surface with a soft neutral out-of-focus background. Natural soft lighting, premium feel, realistic contact shadow.',
  },
  {
    id: 'lib.wood-table',
    category: 'Backgrounds',
    label: 'Light wooden table',
    effect: 'Scene → Natural oak surface',
    swatch: 'linear-gradient(135deg, #e7c697 0%, #d4a373 100%)',
    body: 'Stage the product on a light natural wooden table with a blurred neutral interior in the background. Soft daylight from a window, warm but accurate colours, shallow depth of field.',
  },
  {
    id: 'lib.gradient-backdrop',
    category: 'Backgrounds',
    label: 'Gradient studio backdrop',
    effect: 'Background → Grey-to-white sweep',
    swatch: 'linear-gradient(180deg, #cbd5e1 0%, #ffffff 100%)',
    body: 'Place the product on a smooth studio backdrop that fades from light grey at the top to white at the bottom. Product centered, soft shadow grounding it, clean and modern.',
  },
  {
    id: 'lib.lifestyle-scene',
    category: 'Backgrounds',
    label: 'Lifestyle interior scene',
    effect: 'Scene → Modern room interior',
    swatch: 'linear-gradient(135deg, #d6d3d1 0%, #a8a29e 50%, #fef3c7 100%)',
    body: 'Stage this {category} naturally in a tasteful modern interior setting that suits it, with soft natural light and a shallow depth of field. Keep the product the clear focus and unchanged.',
  },

  // ── Cleanup & retouch ────────────────────────────────────────
  {
    id: 'lib.cutout-white',
    category: 'Cleanup & retouch',
    label: 'Remove background → white',
    effect: 'Cutout → Crisp white backdrop',
    swatch: 'linear-gradient(135deg, #e2e8f0 0%, #ffffff 55%)',
    body: 'Cleanly cut the product out from its current background and place it on a pure white background. Keep the edges crisp and natural, no haloing, preserve fine detail and true colour.',
  },
  {
    id: 'lib.remove-glare',
    category: 'Cleanup & retouch',
    label: 'Remove glare & reflections',
    effect: 'Retouch → Reduce harsh hotspots',
    swatch: 'linear-gradient(135deg, #bae6fd 0%, #f1f5f9 100%)',
    body: 'Reduce harsh glare, hotspots, and unwanted reflections on the product surface while keeping its real colours, glaze, and texture intact. Do not flatten or repaint the material.',
  },
  {
    id: 'lib.shiny-metal-studio',
    category: 'Cleanup & retouch',
    label: 'Shiny metal & chrome studio cleanup',
    effect: 'Retouch → Smooth chrome/ceramic reflections',
    swatch: 'linear-gradient(135deg, #94a3b8 0%, #f8fafc 50%, #64748b 100%)',
    body: 'Retouch this phone photo of a reflective metal, chrome, or glossy ceramic product into a clean studio catalog shot on a pure white (#FFFFFF) background. Remove reflections of the room, camera, hands, and clutter from the shiny surfaces and replace them with smooth, realistic studio softbox gradients. Keep crisp metallic edges, true finish colour, and exact product shape.',
  },
  {
    id: 'lib.missing-photo-placeholder',
    category: 'Product spec',
    label: 'Catalog placeholder from specs (no photo yet)',
    effect: 'Text → Generate product shot from specs',
    swatch: 'linear-gradient(135deg, #ddd6fe 0%, #f5f3ff 100%)',
    body: 'Generate a clean, realistic studio product photograph on a seamless pure-white (#FFFFFF) background for {name} ({category}, finish/colour: {color}). Details: {description}. Centered, upright, soft even studio lighting, subtle contact shadow, no text, no watermark, no props.',
  },
  {
    id: 'lib.remove-dust',
    category: 'Cleanup & retouch',
    label: 'Remove dust, scratches & smudges',
    effect: 'Retouch → Clean surface blemishes',
    swatch: 'linear-gradient(135deg, #d1fae5 0%, #f8fafc 100%)',
    body: 'Retouch out dust, fingerprints, smudges, and minor scratches from the product and background. Keep the product authentic and unmodified in shape and pattern.',
  },
  {
    id: 'lib.remove-tags',
    category: 'Cleanup & retouch',
    label: 'Remove price tags / stickers',
    effect: 'Retouch → Erase stickers & labels',
    swatch: 'linear-gradient(135deg, #fecdd3 0%, #fff1f2 100%)',
    body: 'Remove any price tags, stickers, barcodes, or stray labels from the product and reconstruct the underlying surface naturally and seamlessly.',
  },

  // ── Color ────────────────────────────────────────────────────
  {
    id: 'lib.color-correct',
    category: 'Color',
    label: 'True-to-life colour correct',
    effect: 'Color → Neutral white balance',
    swatch: 'linear-gradient(135deg, #93c5fd 0%, #fde047 50%, #fca5a5 100%)',
    body: 'Correct the white balance and exposure to neutral and render the product\'s real-life colours accurately. The {color} finish should look true to life. No oversaturation, no colour cast.',
  },
  {
    id: 'lib.vivid',
    category: 'Color',
    label: 'Vivid & punchy',
    effect: 'Color → Boost contrast & richness',
    swatch: 'linear-gradient(135deg, #f43f5e 0%, #f59e0b 50%, #3b82f6 100%)',
    body: 'Increase contrast and saturation slightly for a vivid, eye-catching catalog look while keeping skin/material tones natural and believable. Do not clip highlights or shadows.',
  },

  // ── Product spec ─────────────────────────────────────────────
  {
    id: 'lib.spec-sheet',
    category: 'Product spec',
    label: 'Product spec view',
    effect: 'Spec → Straight-on neutral shot',
    swatch: 'linear-gradient(135deg, #e2e8f0 0%, #cbd5e1 100%)',
    body: 'Produce a clean straight-on documentation view of the product suitable for a spec sheet: neutral seamless background, no props, accurate proportions and colour, evenly lit, sharp detail across the whole product.',
  },
  {
    id: 'lib.outline',
    category: 'Product spec',
    label: 'Outline on white',
    effect: 'Spec → Crisp silhouette on white',
    swatch: 'linear-gradient(135deg, #0f172a 0%, #ffffff 55%)',
    body: 'Render the product as a clean, sharply-defined silhouette-style shot perfectly centered on pure white, with crisp true-to-shape edges and accurate proportions. Useful as a reference / outline image.',
  },

  // ── Angles ───────────────────────────────────────────────────
  {
    id: 'lib.three-quarter',
    category: 'Angles',
    label: 'Three-quarter angle',
    effect: 'Angle → Front + side 3/4 view',
    swatch: 'linear-gradient(135deg, #c7d2fe 0%, #e0e7ff 100%)',
    body: 'Re-render the product at a flattering three-quarter angle showing the front and one side, on a clean white studio background with soft lighting and a subtle shadow. Keep the product identical in design.',
  },
  {
    id: 'lib.flat-lay',
    category: 'Angles',
    label: 'Top-down flat lay',
    effect: 'Angle → Overhead 90° flat lay',
    swatch: 'linear-gradient(135deg, #e0f2fe 0%, #f8fafc 100%)',
    body: 'Top-down flat-lay of the {name}, perfectly centered on a clean white surface, bright even lighting, a slight soft shadow for grounding. No props, no text.',
  },

  // ── Marketing ────────────────────────────────────────────────
  {
    id: 'lib.seasonal',
    category: 'Marketing',
    label: 'Seasonal / festive styling',
    effect: 'Marketing → Styled promo scene',
    swatch: 'linear-gradient(135deg, #fbcfe8 0%, #fde68a 100%)',
    body: 'Stage the product with subtle, tasteful seasonal props and soft festive lighting that complement it without crowding. Keep the product the clear hero and unchanged. Leave clean negative space for marketing text.',
  },
];

function prefsKey(companyId) {
  return `AIStudio.presetPrefs.${companyId || 'default'}`;
}

export function loadPresetPrefs(companyId) {
  try {
    const raw = localStorage.getItem(prefsKey(companyId));
    if (!raw) return { disabledCustomIds: [], enabledBuiltinIds: [] };
    const parsed = JSON.parse(raw);
    return {
      disabledCustomIds: Array.isArray(parsed?.disabledCustomIds) ? parsed.disabledCustomIds : [],
      enabledBuiltinIds: Array.isArray(parsed?.enabledBuiltinIds) ? parsed.enabledBuiltinIds : [],
    };
  } catch {
    return { disabledCustomIds: [], enabledBuiltinIds: [] };
  }
}

export function savePresetPrefs(companyId, prefs) {
  try {
    const normalized = {
      disabledCustomIds: Array.isArray(prefs?.disabledCustomIds) ? [...new Set(prefs.disabledCustomIds)] : [],
      enabledBuiltinIds: Array.isArray(prefs?.enabledBuiltinIds) ? [...new Set(prefs.enabledBuiltinIds)] : [],
    };
    localStorage.setItem(prefsKey(companyId), JSON.stringify(normalized));
  } catch {}
}

function fillTokens(body, ctx) {
  if (!body) return '';
  return String(body)
    .replace(/\{sku\}/gi, ctx?.sku ?? '')
    .replace(/\{name\}/gi, ctx?.name ?? '')
    .replace(/\{brand\}/gi, ctx?.brand ?? '')
    .replace(/\{color\}/gi, ctx?.colorFinish ?? '')
    .replace(/\{category\}/gi, ctx?.category ?? '')
    .replace(/\{description\}/gi, ctx?.description ?? '')
    .trim();
}

function normalizePromptCompare(text) {
  return String(text ?? '')
    .replace(/\{(sku|name|brand|color|category|description)\}/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Identify whether a generated image's saved prompt matches one of the user's
 * custom presets or built-in presets, returning `{ source, name, effect, swatch }`.
 */
export function matchPresetForPrompt(promptText, customPrompts = [], productCtx = null) {
  const target = String(promptText ?? '').trim();
  if (!target) return null;
  const normTarget = normalizePromptCompare(target);

  for (const p of customPrompts || []) {
    const raw = String(p?.body ?? '').trim();
    if (!raw) continue;
    const filled = productCtx ? fillTokens(raw, productCtx) : raw;
    if (
      target === raw
      || target === filled
      || normTarget === normalizePromptCompare(raw)
      || normTarget === normalizePromptCompare(filled)
    ) {
      return {
        id: p.id,
        source: 'custom',
        name: p.name,
        effect: null,
        swatch: null,
      };
    }
  }

  for (const b of PROMPT_LIBRARY) {
    const raw = String(b.body ?? '').trim();
    const filled = productCtx ? fillTokens(raw, productCtx) : raw;
    if (
      target === raw
      || target === filled
      || normTarget === normalizePromptCompare(raw)
      || normTarget === normalizePromptCompare(filled)
    ) {
      return {
        id: b.id,
        source: 'builtin',
        name: b.label,
        effect: b.effect || b.category,
        swatch: b.swatch || null,
      };
    }
  }

  return null;
}
