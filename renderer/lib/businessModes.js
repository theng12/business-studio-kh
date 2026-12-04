/**
 * Multi-Industry Business Mode ("Core" vs "Niche" modules) configuration.
 *
 * Pure JS + lightweight React hook (`useBusinessMode`). Persists per-company
 * business mode & enabled niche add-ons in localStorage, and optionally syncs
 * sidebar visibility through `loadSidebarPrefs` / `saveSidebarPrefs` from
 * `renderer/lib/modules.js` without ever hiding Core modules.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadSidebarPrefs, saveSidebarPrefs } from './modules.js';

export const BUSINESS_MODE_EVENT = 'business-mode-changed';
export const DEFAULT_BUSINESS_MODE_ID = 'general_trade';

/** Core modules that stay visible across every business mode preset. */
export const CORE_MODULE_IDS = [
  'selling',
  'purchasing',
  'inventory',
  'products',
  'customers',
  'people',
  'finance',
  'reports',
];

const PROTECTED_SIDEBAR_IDS = new Set([...CORE_MODULE_IDS, 'system']);

const FUEL_PAGE_IDS = [
  'fueloverview',
  'fuelassets',
  'fuelfills',
  'fueltanks',
  'fuelprices',
  'fuelreports',
  'fuelsettings',
];

const ASSET_PAGE_IDS = [
  'assetregister',
  'assetdepreciation',
  'assettax',
  'assetreports',
  'assetsettings',
];

const TRADE_PAGE_IDS = [
  'tradefacilities',
  'tradedrawdowns',
  'tradeinterest',
  'tradereminders',
  'tradereports',
];

const STUDIO_MODULE_IDS = ['media'];

/** All sidebar module/page IDs managed by business mode presets. */
export const MANAGED_NICHE_SIDEBAR_IDS = [
  ...FUEL_PAGE_IDS,
  ...ASSET_PAGE_IDS,
  ...TRADE_PAGE_IDS,
  ...STUDIO_MODULE_IDS,
];

/** Toggleable industry / niche add-on capabilities and modules. */
export const NICHE_FEATURES = [
  {
    id: 'tiles_building',
    name: 'Tiles & Building Materials',
    description: 'Shade/batch lot tracking, breakage allowance %, and m²/box unit conversion.',
    category: 'industry',
    sidebarIds: [],
  },
  {
    id: 'manufacturing',
    name: 'Production Factory & BOM',
    description: 'Bill of Materials (BOM), scrap/yield %, direct labor & overhead raw-to-finished costing.',
    category: 'industry',
    sidebarIds: [],
  },
  {
    id: 'farm_plantation',
    name: 'Farm & Plantation',
    description: 'Harvest yield & spoilage costing, input tracking, and Fleet & Fuel tanks/dips.',
    category: 'industry',
    sidebarIds: [],
  },
  {
    id: 'hospitality_hotel',
    name: 'Hotels & Hospitality',
    description: 'Nightly room/unit pricing, service charge %, 10% VAT, and 2% accommodation tax.',
    category: 'industry',
    sidebarIds: [],
  },
  {
    id: 'rentals',
    name: 'Property & Equipment Rentals',
    description: 'Daily/weekly/monthly rate tiers, utilization modeling, security deposits, and fixed assets.',
    category: 'industry',
    sidebarIds: [],
  },
  {
    id: 'studio_ecommerce',
    name: 'Studio & E-Commerce',
    description: 'AI Studio, Image/Overlay, Labels, Catalogs, Bakong KHQR, and Telegram channel.',
    category: 'module',
    sidebarIds: STUDIO_MODULE_IDS,
  },
  {
    id: 'fleet_fuel',
    name: 'Fleet & Fuel Tracking',
    description: 'Vehicles & machines, fuel fill-ups, tanks & dips, fuel prices, and fleet reports.',
    category: 'module',
    sidebarIds: FUEL_PAGE_IDS,
  },
  {
    id: 'fixed_assets',
    name: 'Fixed Assets & Depreciation',
    description: 'Asset register, monthly depreciation runs, tax year schedules, and asset reports.',
    category: 'module',
    sidebarIds: ASSET_PAGE_IDS,
  },
  {
    id: 'trade_finance',
    name: 'Trade Finance & Bank Facilities',
    description: 'Bank credit facilities, drawdowns, interest tracking, and maturity reminders.',
    category: 'module',
    sidebarIds: TRADE_PAGE_IDS,
  },
];

const NICHE_INDEX = new Map(NICHE_FEATURES.map((f) => [f.id, f]));

/** 6 industry presets + custom business mix. */
export const BUSINESS_MODES = [
  {
    id: 'general_trade',
    name: 'General Retail & Wholesale',
    tagline: 'Clean retail, wholesale, POS, inventory, and accounting workspace without heavy niche clutter.',
    defaultCostMode: 'trading',
    enabledNiches: ['studio_ecommerce', 'fixed_assets'],
    hiddenSidebarIds: [...FUEL_PAGE_IDS, ...TRADE_PAGE_IDS],
  },
  {
    id: 'building_tiles',
    name: 'Tiles, Hardware & Building Materials',
    tagline: 'Built for tile & building material dealers: m²/box conversion, breakage %, trade finance, and catalog studio.',
    defaultCostMode: 'trading',
    enabledNiches: ['tiles_building', 'studio_ecommerce', 'fleet_fuel', 'fixed_assets', 'trade_finance'],
    hiddenSidebarIds: [],
  },
  {
    id: 'manufacturing',
    name: 'Production Factory & Manufacturing',
    tagline: 'Bill of Materials (BOM), labor & factory overhead, scrap/yield costing, machinery assets, and fleet.',
    defaultCostMode: 'manufacturing',
    enabledNiches: ['manufacturing', 'fleet_fuel', 'fixed_assets', 'trade_finance'],
    hiddenSidebarIds: [...STUDIO_MODULE_IDS],
  },
  {
    id: 'farm_plantation',
    name: 'Farm & Plantation',
    tagline: 'Harvest yield & spoilage costing with Fleet & Fuel tanks/dips and agricultural equipment assets.',
    defaultCostMode: 'agriculture',
    enabledNiches: ['farm_plantation', 'fleet_fuel', 'fixed_assets'],
    hiddenSidebarIds: [...TRADE_PAGE_IDS, ...STUDIO_MODULE_IDS],
  },
  {
    id: 'hospitality',
    name: 'Hotels & Hospitality',
    tagline: 'Room & service costing with service charge, 10% VAT, and 2% accommodation tax — hides fuel & trade finance.',
    defaultCostMode: 'hospitality',
    enabledNiches: ['hospitality_hotel', 'fixed_assets', 'studio_ecommerce'],
    hiddenSidebarIds: [...FUEL_PAGE_IDS, ...TRADE_PAGE_IDS],
  },
  {
    id: 'rentals',
    name: 'Property & Equipment Rentals',
    tagline: 'Daily, weekly, and monthly rate tiers, utilization modeling, security deposits, and asset depreciation.',
    defaultCostMode: 'rental',
    enabledNiches: ['rentals', 'fixed_assets', 'fleet_fuel'],
    hiddenSidebarIds: [...TRADE_PAGE_IDS, ...STUDIO_MODULE_IDS],
  },
  {
    id: 'custom',
    name: 'Custom Business Mix',
    tagline: 'Combine any industry capabilities and niche modules for diversified or multi-line businesses.',
    defaultCostMode: 'trading',
    enabledNiches: ['tiles_building', 'studio_ecommerce', 'fleet_fuel', 'fixed_assets', 'trade_finance'],
    hiddenSidebarIds: [],
  },
];

const MODE_INDEX = new Map(BUSINESS_MODES.map((m) => [m.id, m]));

const VALID_COST_MODES = new Set(['trading', 'manufacturing', 'agriculture', 'hospitality', 'rental']);

export function getBusinessModePreset(modeId) {
  return MODE_INDEX.get(modeId) || MODE_INDEX.get(DEFAULT_BUSINESS_MODE_ID);
}

export function businessModeStorageKey(companyId) {
  const id = companyId != null && String(companyId).trim() !== '' ? String(companyId).trim() : 'default';
  return `BusinessMode.company.${id}`;
}

function normalizeConfig(raw) {
  const preset = getBusinessModePreset(raw?.modeId);
  const modeId = MODE_INDEX.has(raw?.modeId) ? raw.modeId : preset.id;
  const defaultCostMode = VALID_COST_MODES.has(raw?.defaultCostMode)
    ? raw.defaultCostMode
    : preset.defaultCostMode;
  const enabledNiches = Array.isArray(raw?.enabledNiches)
    ? [...new Set(raw.enabledNiches.filter((id) => NICHE_INDEX.has(id)))]
    : [...preset.enabledNiches];
  const updatedAt = Number.isFinite(Number(raw?.updatedAt)) ? Number(raw.updatedAt) : null;
  return { modeId, defaultCostMode, enabledNiches, updatedAt };
}

/**
 * Load the saved business mode configuration for a company.
 * Falls back to `general_trade` when no company preference has been saved yet.
 */
export function getBusinessModeConfig(companyId, storage = globalThis.localStorage) {
  const key = businessModeStorageKey(companyId);
  try {
    const raw = storage?.getItem(key);
    if (!raw) return normalizeConfig({ modeId: DEFAULT_BUSINESS_MODE_ID });
    const parsed = JSON.parse(raw);
    return normalizeConfig(parsed);
  } catch {
    return normalizeConfig({ modeId: DEFAULT_BUSINESS_MODE_ID });
  }
}

/**
 * Persist a company's business mode configuration and broadcast `business-mode-changed`.
 */
export function saveBusinessModeConfig(companyId, cfg, storage = globalThis.localStorage) {
  const next = normalizeConfig({ ...cfg, updatedAt: Date.now() });
  const key = businessModeStorageKey(companyId);
  try {
    storage?.setItem(key, JSON.stringify(next));
  } catch { /* memory-only fallback when storage is unavailable */ }
  try {
    if (typeof CustomEvent === 'function') {
      globalThis.dispatchEvent?.(new CustomEvent(BUSINESS_MODE_EVENT, { detail: { companyId, config: next } }));
    } else {
      globalThis.dispatchEvent?.(new Event(BUSINESS_MODE_EVENT));
    }
  } catch { /* non-DOM test environments */ }
  return next;
}

/**
 * Compute which niche sidebar IDs should be hidden based on `hiddenIds`,
 * preserving any user-hidden non-niche page IDs while keeping all Core modules visible.
 */
function mergeSidebarHidden(currentHidden, nextNicheHidden) {
  const managedSet = new Set(MANAGED_NICHE_SIDEBAR_IDS);
  const preserved = (Array.isArray(currentHidden) ? currentHidden : []).filter(
    (id) => !managedSet.has(id) && !PROTECTED_SIDEBAR_IDS.has(id),
  );
  const nicheToHide = (Array.isArray(nextNicheHidden) ? nextNicheHidden : []).filter(
    (id) => !PROTECTED_SIDEBAR_IDS.has(id),
  );
  return [...new Set([...preserved, ...nicheToHide])];
}

/**
 * Derive sidebar IDs to hide from an `enabledNiches` list (for Custom mode toggles).
 */
export function hiddenSidebarIdsForNiches(enabledNiches) {
  const enabled = new Set(Array.isArray(enabledNiches) ? enabledNiches : []);
  const hidden = [];
  for (const feature of NICHE_FEATURES) {
    if (feature.sidebarIds.length > 0 && !enabled.has(feature.id)) {
      hidden.push(...feature.sidebarIds);
    }
  }
  return hidden;
}

/**
 * Apply an industry preset for `companyId`.
 * When `syncSidebar` is true, updates sidebar hidden IDs via `loadSidebarPrefs` /
 * `saveSidebarPrefs`, keeping all Core modules visible and toggling only niche IDs.
 */
export function applyBusinessModePreset(
  companyId,
  modeId,
  { syncSidebar = true, storage = globalThis.localStorage } = {},
) {
  const preset = getBusinessModePreset(modeId);
  const saved = saveBusinessModeConfig(
    companyId,
    {
      modeId: preset.id,
      defaultCostMode: preset.defaultCostMode,
      enabledNiches: [...preset.enabledNiches],
    },
    storage,
  );

  if (syncSidebar) {
    const prefs = loadSidebarPrefs(storage);
    const nextHidden = mergeSidebarHidden(prefs.hidden, preset.hiddenSidebarIds);
    saveSidebarPrefs({ ...prefs, hidden: nextHidden }, storage);
  }

  return saved;
}

/**
 * Toggle a single niche add-on for `companyId`, switching preset to `custom`
 * while preserving the active `defaultCostMode`.
 */
export function toggleNicheFeature(
  companyId,
  nicheId,
  { syncSidebar = true, storage = globalThis.localStorage } = {},
) {
  if (!NICHE_INDEX.has(nicheId)) return getBusinessModeConfig(companyId, storage);
  const current = getBusinessModeConfig(companyId, storage);
  const exists = current.enabledNiches.includes(nicheId);
  const enabledNiches = exists
    ? current.enabledNiches.filter((id) => id !== nicheId)
    : [...current.enabledNiches, nicheId];

  const saved = saveBusinessModeConfig(
    companyId,
    {
      modeId: 'custom',
      defaultCostMode: current.defaultCostMode,
      enabledNiches,
    },
    storage,
  );

  if (syncSidebar) {
    const feature = NICHE_INDEX.get(nicheId);
    if (feature && feature.sidebarIds.length > 0) {
      const prefs = loadSidebarPrefs(storage);
      const nextHidden = mergeSidebarHidden(prefs.hidden, hiddenSidebarIdsForNiches(enabledNiches));
      saveSidebarPrefs({ ...prefs, hidden: nextHidden }, storage);
    }
  }

  return saved;
}

/**
 * Reactive React hook for reading and updating a company's business mode.
 *
 * Returns:
 *   {
 *     config,          // { modeId, defaultCostMode, enabledNiches, updatedAt }
 *     modeId,          // string ('general_trade' | 'building_tiles' | 'manufacturing' | 'farm_plantation' | 'hospitality' | 'rentals' | 'custom')
 *     preset,          // matching BUSINESS_MODES entry
 *     defaultCostMode, // 'trading' | 'manufacturing' | 'agriculture' | 'hospitality' | 'rental'
 *     enabledNiches,   // string[] of enabled NICHE_FEATURES ids
 *     hasNiche,        // (nicheId: string) => boolean
 *     applyPreset,     // (modeId: string, opts?: { syncSidebar?: boolean }) => config
 *     saveConfig,      // (nextCfg: object) => config
 *     toggleNiche,     // (nicheId: string, opts?: { syncSidebar?: boolean }) => config
 *   }
 */
export function useBusinessMode(companyId) {
  const [config, setConfig] = useState(() => getBusinessModeConfig(companyId));

  useEffect(() => {
    setConfig(getBusinessModeConfig(companyId));
    const onChange = () => setConfig(getBusinessModeConfig(companyId));
    window.addEventListener(BUSINESS_MODE_EVENT, onChange);
    return () => window.removeEventListener(BUSINESS_MODE_EVENT, onChange);
  }, [companyId]);

  const preset = useMemo(() => getBusinessModePreset(config.modeId), [config.modeId]);
  const nicheSet = useMemo(() => new Set(config.enabledNiches), [config.enabledNiches]);

  const hasNiche = useCallback((nicheId) => nicheSet.has(nicheId), [nicheSet]);

  const applyPreset = useCallback(
    (modeId, opts) => {
      const next = applyBusinessModePreset(companyId, modeId, opts);
      setConfig(next);
      return next;
    },
    [companyId],
  );

  const saveConfig = useCallback(
    (nextCfg) => {
      const next = saveBusinessModeConfig(companyId, nextCfg);
      setConfig(next);
      return next;
    },
    [companyId],
  );

  const toggleNiche = useCallback(
    (nicheId, opts) => {
      const next = toggleNicheFeature(companyId, nicheId, opts);
      setConfig(next);
      return next;
    },
    [companyId],
  );

  return {
    config,
    modeId: config.modeId,
    preset,
    defaultCostMode: config.defaultCostMode,
    enabledNiches: config.enabledNiches,
    hasNiche,
    applyPreset,
    saveConfig,
    toggleNiche,
  };
}
