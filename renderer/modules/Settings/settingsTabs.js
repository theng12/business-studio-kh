/**
 * Settings' tab list and its one shared state (0.1.128, refactored for ERP).
 *
 * Consolidated from 18 flat tabs into 10 grouped tabs across 3 sections:
 *   WORKSPACE:      General, Company & Branches, Products & Pricing, Studio & Export
 *   OPERATIONS:     People & Payroll, Operations & Assets
 *   SYSTEM & DATA:  Data & Backups, Network & Sync, Roles & permissions, About & Support
 *
 * Legacy tab keys (from saved localStorage or old deep links) normalize cleanly
 * to their new home so nothing breaks.
 */
import { useEffect, useState } from 'react';
import { hasCap } from '../../lib/capabilities.js';
import { SIDEBAR_PREFS_EVENT, loadSidebarCollapsed, loadSidebarPrefs } from '../../lib/modules.js';

export const SETTINGS_TABS = [
  { key: 'general',    label: 'General',             group: 'Workspace' },
  { key: 'company',    label: 'Company & Branches',  group: 'Workspace' },
  { key: 'studio',     label: 'Studio & Export',     group: 'Workspace' },

  { key: 'data',       label: 'Data & Backups',      group: 'System & Data' },
  { key: 'network',    label: 'Network & Sync',      group: 'System & Data' },
  { key: 'roles',      label: 'Roles & permissions', group: 'System & Data' },
  { key: 'about',      label: 'About & Support',     group: 'System & Data' },
];

const LEGACY_TAB_MAP = {
  companies:  'company',
  branches:   'company',
  ai:         'studio',
  backups:    'data',
  deleted:    'data',
  history:    'data',
  'multi-mac': 'network',
  'this-mac':  'network',
  support:    'about',
};

const LEGACY_SUBTAB_MAP = {
  companies: 'companies',
  branches:  'branches',
  backups:   'backups',
  deleted:   'deleted',
  history:   'history',
  support:   'support',
};

const SETTINGS_TAB_STORAGE_KEY = 'Settings.activeTab';

export function normalizeSettingsTab(key) {
  if (!key) return 'general';
  if (SETTINGS_TABS.some((t) => t.key === key)) return key;
  return LEGACY_TAB_MAP[key] || 'general';
}

export function loadActiveTab() {
  try {
    const saved = localStorage.getItem(SETTINGS_TAB_STORAGE_KEY);
    if (saved) return normalizeSettingsTab(saved);
  } catch { /* blocked storage reads as the default */ }
  return 'general';
}

function saveActiveTab(key) {
  try { localStorage.setItem(SETTINGS_TAB_STORAGE_KEY, key); } catch {}
}

let pendingSubtab = null;
const subtabListeners = new Set();
export function consumePendingSubtab() {
  const v = pendingSubtab;
  pendingSubtab = null;
  return v;
}
export function subscribeSettingsSubtab(fn) {
  subtabListeners.add(fn);
  return () => { subtabListeners.delete(fn); };
}

/* One tab state for the page and the sidebar column: whichever changes it — the
 * column, the page's own tab strip, or the restored last-used tab — both read
 * the same key. */
const tabListeners = new Set();
export function subscribeSettingsTab(fn) {
  tabListeners.add(fn);
  return () => { tabListeners.delete(fn); };
}

export function selectSettingsTab(key, explicitSubtab = null) {
  const normalized = normalizeSettingsTab(key);
  if (!SETTINGS_TABS.some((t) => t.key === normalized)) return;
  const sub = explicitSubtab || LEGACY_SUBTAB_MAP[key] || null;
  if (sub) {
    pendingSubtab = sub;
    for (const fn of subtabListeners) fn(normalized, sub);
  }
  saveActiveTab(normalized);
  for (const fn of tabListeners) fn(normalized);
}

export function useSettingsTab() {
  const [tab, setTab] = useState(loadActiveTab);
  useEffect(() => subscribeSettingsTab(setTab), []);
  return [tab, selectSettingsTab];
}

/**
 * True when the rail's page column is showing Settings' tabs: the page then
 * renders only the section (one control, not two). Classic — or a collapsed
 * rail, where the column cannot be read — keeps the page's own strip.
 */
export function useColumnOwnsTabs() {
  const read = () => loadSidebarPrefs().layout === 'rail' && !loadSidebarCollapsed();
  const [owns, setOwns] = useState(read);
  useEffect(() => {
    const refresh = () => setOwns(read());
    window.addEventListener(SIDEBAR_PREFS_EVENT, refresh);
    return () => window.removeEventListener(SIDEBAR_PREFS_EVENT, refresh);
  }, []);
  return owns;
}

/**
 * The tabs this computer and this account may see — the same filter the page's
 * tab rail uses, exposed so the sidebar's Settings column cannot disagree.
 */
export function settingsTabsFor({ isClient, caps, canManageUsers, canManageSystem }) {
  return SETTINGS_TABS.filter((t) => {
    if (!isClient) return true;
    if (t.key === 'roles') return canManageUsers;
    if (t.key === 'data') return canManageSystem || hasCap(caps, 'history.view');
    return true;
  });
}

export function groupSettingsTabs(tabs) {
  const groups = [];
  for (const item of tabs) {
    const name = item.group || 'General';
    let grp = groups.find((g) => g.label === name);
    if (!grp) {
      grp = { label: name, tabs: [] };
      groups.push(grp);
    }
    grp.tabs.push(item);
  }
  return groups;
}
