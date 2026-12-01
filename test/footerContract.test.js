const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const esbuild = require('esbuild');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const sidebar = read('renderer/components/Sidebar.jsx');
const settings = read('renderer/modules/Settings/index.jsx');
const settingsTabs = read('renderer/modules/Settings/settingsTabs.js');
const support = read('renderer/modules/Support/index.jsx');
const css = read('renderer/index.css');

/** Load the Settings module for its pure tab helpers (no React render). */
let settingsModule = null;
function loadSettings() {
  if (settingsModule) return settingsModule;
  const out = esbuild.buildSync({
    entryPoints: [join(__dirname, '..', 'renderer', 'modules', 'Settings', 'index.jsx')],
    bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', logLevel: 'silent',
    loader: { '.css': 'empty' },
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
  settingsModule = mod.exports;
  return settingsModule;
}

test('footer combines version and news with update controls, and no Support button', () => {
  const footer = sidebar.slice(sidebar.indexOf('<div className="sidebar__footer">'), sidebar.indexOf('</aside>'));
  // 0.1.128: Support is a Settings tab now; the footer keeps version + update.
  assert.doesNotMatch(footer, /Support this app/);
  assert.match(footer, /className="sidebar__version-pill"[^]*?onClick=\{openWhatsNew\}/);
  assert.match(footer, /aria-label="Check for updates"/);
  assert.match(footer, /disabled=\{update\.state === 'checking'\}/);
  assert.match(footer, /update\.state === 'available'[^]*?aria-label=\{`Update to \$\{update\.version\}`\}/);
  assert.match(footer, /role="status" aria-live="polite"/);
  assert.doesNotMatch(footer, /className="sidebar__version"/);
  assert.doesNotMatch(footer, /<span>What's new<\/span>/);
});

test('update states use the shared contract and Settings holds connection details', () => {
  for (const text of ['Not checked', 'Checking…', 'Checked just now · up to date', 'is available', 'Update check failed', '>Retry<']) assert.ok(sidebar.includes(text));
  // The reason lives in the tooltip now, not in a sentence that stays on screen.
  assert.match(sidebar, /title=\{update\.state === 'failed' \? \(update\.reason/);
  assert.match(sidebar, /window\.api\.updates\.check\(\)/);
  assert.match(sidebar, /window\.api\.updates\.openUpdater\(\)/);
  assert.match(settings, /import \{ ConnectionStatus \} from/);
  assert.match(settings, /<ConnectionStatus \/>/);
  // 232 is the width the studio shell actually renders (the 248 token was stale);
  // the Modules rail adds its 60 px column on top of it.
  assert.match(css, /--sidebar-width:\s*232px/);
});

test('Settings is a rail item, and its column and the page share one tab state', () => {
  const mod = loadSettings();
  // The owner's list, including the new Support page.
  assert.deepEqual(mod.SETTINGS_TABS.map((t) => t.key), [
    'general', 'this-mac', 'library', 'categories', 'ai', 'backups', 'deleted', 'multi-mac',
    'fuel', 'people', 'payroll', 'assets', 'branches', 'roles', 'support', 'about',
  ]);
  // The page's tab strip and the sidebar column are built from the same filter.
  const host = { isClient: false, caps: ['*'], canManagePayroll: true, canManageUsers: true, canManageSystem: true };
  assert.deepEqual(mod.settingsTabsFor(host).map((t) => t.key), mod.SETTINGS_TABS.map((t) => t.key));
  const client = { isClient: true, caps: [], canManagePayroll: false, canManageUsers: false, canManageSystem: false };
  const clientKeys = mod.settingsTabsFor(client).map((t) => t.key);
  for (const hidden of ['roles', 'backups', 'deleted', 'fuel', 'assets', 'branches', 'people', 'payroll']) {
    assert.ok(!clientKeys.includes(hidden), `${hidden} needs its capability on a client Mac`);
  }
  assert.ok(clientKeys.includes('general') && clientKeys.includes('support'), 'General and Support are ungated');

  // Both views read the key through useSettingsTab and write through
  // selectSettingsTab — one state, restored from Settings.activeTab.
  assert.match(settings, /const \[tab, selectTab\] = useSettingsTab\(\);/);
  assert.match(settings, /settingsTabsFor\(\{ isClient, caps, canManagePayroll, canManageUsers, canManageSystem \}\)/);
  assert.match(sidebar, /const \[settingsTab, selectSettingsTab\] = useSettingsTab\(\);/);
  assert.match(sidebar, /settingsTabsFor\(\{/);
  assert.match(sidebar, /settingsTab === t\.key \? ' is-active'/);
  assert.match(settingsTabs, /function selectSettingsTab\(key\)[\s\S]{0,160}saveActiveTab\(key\);[\s\S]{0,120}for \(const fn of tabListeners\) fn\(key\);/);
  assert.match(settingsTabs, /const saved = localStorage\.getItem\(SETTINGS_TAB_STORAGE_KEY\);/);
  // The rail has its own Settings button at the bottom, separated from modules.
  assert.match(sidebar, /<div className="rail__footer">[\s\S]*?aria-label="Settings"/);
  assert.match(css, /\.rail__footer \{[^}]*margin-top: auto;/);
  // The pinned Settings row stays in Classic only.
  assert.match(sidebar, /\{!rail && currentModule\?\.id !== 'system' \? \(/);
});

test('Support is reachable as a Settings tab and its page route still exists', () => {
  assert.match(settings, /import \{ SupportBody \} from '\.\.\/Support\/index\.jsx';/);
  assert.match(settings, /\{tab === 'support' && \([\s\S]*?<SupportBody \/>/);
  assert.match(support, /export function SupportBody\(\)/);
  assert.match(support, /export function Support\(\)/);
  assert.match(read('renderer/App.jsx'), /support:\s+Support,/);
  // Support is no longer a footer button in either layout.
  assert.doesNotMatch(sidebar, /onClick=\{\(\) => setActiveModule\('support'\)\}/);
});

test('the rail column owns the Settings tabs; the page repeats no strip', () => {
  // In the rail (expanded) the column is the control, so the page hides its
  // own strip; Classic, or a collapsed rail, keeps it.
  assert.match(settings, /const columnOwnsTabs = useColumnOwnsTabs\(\);/);
  assert.match(settingsTabs, /function useColumnOwnsTabs\(\) \{[\s\S]{0,220}loadSidebarPrefs\(\)\.layout === 'rail' && !loadSidebarCollapsed\(\)/);
  assert.match(settings, /\{columnOwnsTabs \? null : \(\s*<nav className="settings-tabs"/);
  assert.match(settings, /className=\{`settings-shell\$\{columnOwnsTabs \? ' settings-shell--one' : ''\}`\}/);
  assert.match(css, /\.settings-shell--one \{ grid-template-columns: 1fr; \}/);
  // The sidebar's collapse change notifies Settings through the same event.
  assert.match(sidebar, /function saveSidebarCollapsed\(v\)[\s\S]{0,220}SIDEBAR_PREFS_EVENT/);
  // History stays reachable: the System rail item still lists its pages.
  const reg = loadSettings();
  assert.ok(reg.SETTINGS_TABS.some((t) => t.key === 'support'));
});
