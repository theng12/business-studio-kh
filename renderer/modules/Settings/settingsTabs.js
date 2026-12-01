/**
 * Settings' tab list and its one shared state (0.1.128).
 *
 * It lives beside the Settings page, which still owns the rendering: both the
 * page's own tab strip and the Modules rail's Settings column read this list
 * through `settingsTabsFor` and the same `useSettingsTab` key, so the two
 * controls can never disagree. Kept out of index.jsx so the Sidebar can import
 * it without pulling the whole Settings page (and every panel it lazy-loads)
 * into the boot bundle and into tests that stub the shared UI module.
 */
import { useEffect, useState } from 'react';
import { hasCap } from '../../lib/capabilities.js';
import { SIDEBAR_PREFS_EVENT, loadSidebarCollapsed, loadSidebarPrefs } from '../../lib/modules.js';

// v0.22.13: Settings is a tabbed page. This list is the source of truth for
// both the page's tab strip and the rail's Settings column.
export const SETTINGS_TABS = [
  { key: 'general',     label: 'General' },
  { key: 'this-mac',    label: 'This Mac' },
  { key: 'library',     label: 'Product Library' },
  { key: 'categories',  label: 'Categories' },
  { key: 'ai',          label: 'AI Generation' },
  { key: 'backups',     label: 'Backups' },
  { key: 'deleted',     label: 'Recently deleted' },
  { key: 'multi-mac',   label: 'Multi-Mac' },
  { key: 'fuel',        label: 'Fuel' },
  { key: 'people',      label: 'People' },
  { key: 'payroll',     label: 'Payroll' },
  { key: 'assets',      label: 'Assets' },
  { key: 'branches',    label: 'Branches' },
  { key: 'roles',       label: 'Roles & permissions' },
  // 0.1.128: Support used to be a footer button; it is a Settings page now.
  { key: 'support',     label: 'Support' },
  { key: 'about',       label: 'About' },
];
const SETTINGS_TAB_STORAGE_KEY = 'Settings.activeTab';

export function loadActiveTab() {
  try {
    const saved = localStorage.getItem(SETTINGS_TAB_STORAGE_KEY);
    if (saved && SETTINGS_TABS.some((t) => t.key === saved)) return saved;
  } catch { /* blocked storage reads as the default */ }
  return 'general';
}
function saveActiveTab(key) {
  try { localStorage.setItem(SETTINGS_TAB_STORAGE_KEY, key); } catch {}
}

/* One tab state for the page and the sidebar column: whichever changes it — the
 * column, the page's own tab strip, or the restored last-used tab — both read
 * the same key. */
const tabListeners = new Set();
export function subscribeSettingsTab(fn) {
  tabListeners.add(fn);
  return () => { tabListeners.delete(fn); };
}
export function selectSettingsTab(key) {
  if (!SETTINGS_TABS.some((t) => t.key === key)) return;
  saveActiveTab(key);
  for (const fn of tabListeners) fn(key);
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
 * The tabs this Mac and this account may see — the same filter the page's tab
 * rail uses, exposed so the sidebar's Settings column cannot disagree.
 */
export function settingsTabsFor({ isClient, caps, canManagePayroll, canManageUsers, canManageSystem }) {
  return SETTINGS_TABS.filter((t) => {
    if (t.key === 'payroll') return canManagePayroll;
    if (!isClient) return true;                       // the host Mac owns everything
    if (t.key === 'roles') return canManageUsers;
    if (t.key === 'fuel') return hasCap(caps, 'fuel.manage');
    if (t.key === 'assets') return hasCap(caps, 'assets.manage') || canManageSystem;
    if (t.key === 'branches') return canManageSystem || hasCap(caps, 'assets.manage') || hasCap(caps, 'assets.view');
    if (t.key === 'people') return hasCap(caps, 'hr.manage');
    // v0.1.86: the recycle bin is a data-folder operation like backups.
    if (t.key === 'backups' || t.key === 'deleted') return canManageSystem;
    return true;
  });
}
