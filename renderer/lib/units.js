/**
 * Shared unit-of-measure catalog + per-company custom units helper.
 *
 * Built-in standard units cover retail, tiles/hardware, factory/manufacturing,
 * farm/plantation, hospitality, and rentals. Custom units added by the user
 * are persisted per company in localStorage (`Units.custom.<companyId>`) and
 * broadcast via the `units-changed` window event so ProductForm and Products →
 * Units stay in sync immediately.
 */
import { useCallback, useEffect, useState } from 'react';

export const DEFAULT_UNITS = [
  'pcs',
  'box',
  'carton',
  'm²',
  'set',
  'pair',
  'bag',
  'kg',
  'g',
  'liter',
  'meter',
  'roll',
  'sheet',
  'pack',
  'unit',
  'day',
  'night',
  'hour',
];

export const UNITS_CHANGED_EVENT = 'units-changed';

function storageKey(companyId) {
  return `Units.custom.${companyId || 'default'}`;
}

function normalizeUnit(unit) {
  return String(unit ?? '').trim();
}

function dedupeUnits(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const clean = normalizeUnit(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function loadCustomUnits(companyId, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(storageKey(companyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const defaultSet = new Set(DEFAULT_UNITS.map((u) => u.toLowerCase()));
    return dedupeUnits(parsed).filter((u) => !defaultSet.has(u.toLowerCase()));
  } catch {
    return [];
  }
}

export function loadUnits(companyId, storage = globalThis.localStorage) {
  const custom = loadCustomUnits(companyId, storage);
  return dedupeUnits([...DEFAULT_UNITS, ...custom]);
}

export function saveCustomUnits(companyId, list, storage = globalThis.localStorage) {
  const defaultSet = new Set(DEFAULT_UNITS.map((u) => u.toLowerCase()));
  const cleaned = dedupeUnits(list).filter((u) => !defaultSet.has(u.toLowerCase()));
  try {
    storage?.setItem(storageKey(companyId), JSON.stringify(cleaned));
  } catch { /* memory-only fallback when storage is blocked */ }
  try {
    globalThis.dispatchEvent?.(new CustomEvent(UNITS_CHANGED_EVENT, { detail: { companyId: companyId || 'default' } }));
  } catch { /* no DOM in node tests */ }
  return cleaned;
}

export function addCustomUnit(companyId, unit, storage = globalThis.localStorage) {
  const clean = normalizeUnit(unit);
  if (!clean) return loadCustomUnits(companyId, storage);
  const existing = loadCustomUnits(companyId, storage);
  return saveCustomUnits(companyId, [...existing, clean], storage);
}

export function removeCustomUnit(companyId, unit, storage = globalThis.localStorage) {
  const target = normalizeUnit(unit).toLowerCase();
  if (!target) return loadCustomUnits(companyId, storage);
  const existing = loadCustomUnits(companyId, storage);
  return saveCustomUnits(
    companyId,
    existing.filter((u) => u.toLowerCase() !== target),
    storage,
  );
}

export function useUnits(companyId) {
  const [customUnits, setCustomUnits] = useState(() => loadCustomUnits(companyId));

  useEffect(() => {
    setCustomUnits(loadCustomUnits(companyId));
    const onChange = () => setCustomUnits(loadCustomUnits(companyId));
    globalThis.addEventListener?.(UNITS_CHANGED_EVENT, onChange);
    return () => globalThis.removeEventListener?.(UNITS_CHANGED_EVENT, onChange);
  }, [companyId]);

  const add = useCallback((unit) => addCustomUnit(companyId, unit), [companyId]);
  const remove = useCallback((unit) => removeCustomUnit(companyId, unit), [companyId]);
  const units = dedupeUnits([...DEFAULT_UNITS, ...customUnits]);

  return {
    units,
    defaultUnits: DEFAULT_UNITS,
    customUnits,
    addUnit: add,
    removeUnit: remove,
  };
}
