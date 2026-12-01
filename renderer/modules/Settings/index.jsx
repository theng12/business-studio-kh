import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { hasCap } from '../../lib/capabilities.js';
import { SIDEBAR_PREFS_EVENT, loadSidebarCollapsed, loadSidebarPrefs } from '../../lib/modules.js';
import { Button, Input, Modal, Select } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { MARKETPLACE_PRESETS } from '../../lib/presets.js';
import { prefetchLocalModel } from '../../lib/bgRemoval.js';
import { loadHoverPreview, saveHoverPreview } from '../ProductLibrary/index.jsx';
import { CategoriesBody } from '../Categories/index.jsx';
import { BgModelCachePanel } from './BgModelCachePanel.jsx';
import { ModeSegment, ServerModePanel, ClientModePanel, RestartBanner, MigrationPanel } from './MultiMacPanel.jsx';
// CrashLogPanel is used INSIDE AboutCard — no need to re-import it here.
import { AboutCard } from './AboutPanel.jsx';
import { BackupsPanel } from './BackupsPanel.jsx';
import { DeletedItemsPanel } from './DeletedItemsPanel.jsx';
import { PriceGroupsPanel } from './PriceGroupsPanel.jsx';
import { RolesPanel } from './RolesPanel.jsx';
import { ExchangeRateControl } from './ExchangeRateControl.jsx';
import { SidebarSettings } from './SidebarSettings.jsx';
import { SupportBody } from '../Support/index.jsx';
import { KioskModePanel } from '../Kiosk/KioskModeSettings.jsx';
import { BackupReminder } from '../../components/BackupReminder.jsx';
import { ConnectionStatus } from '../../components/ConnectionStatus.jsx';
// Fuel F1: Settings → Fuel. Lazy so the fuel screens stay out of the boot bundle.
const FuelSettingsPanel = lazy(() => import('../Fuel/FuelSettingsPanel.jsx').then((m) => ({ default: m.FuelSettingsPanel })));
// Fixed Assets: Settings → Assets (register, categories, rates, closed months) and
// Settings → Branches. Lazy for the same reason.
const AssetSettingsPanel = lazy(() => import('../Assets/AssetSettingsPanel.jsx').then((m) => ({ default: m.AssetSettingsPanel })));
const BranchesPanel = lazy(() => import('../Assets/BranchesPanel.jsx').then((m) => ({ default: m.BranchesPanel })));
// HR1: Settings → People (schedules, holidays, leave types, attendance rules). Lazy, like Fuel.
const PeopleSettingsPanel = lazy(() => import('../People/PeopleSettingsPanel.jsx').then((m) => ({ default: m.PeopleSettingsPanel })));
const PayrollSettingsPanel = lazy(() => import('../People/PayrollSettings.jsx').then((m) => ({ default: m.PayrollSettings })));

// v0.22.13: Settings is now tabbed. SETTINGS_TABS is the source of
// truth for both the left rail (label + key) and the conditional
// render below. To add a new section: append an entry here, then
// render its block inside a `{tab === '<key>' && (...)}` guard in the
// return body.
export const SETTINGS_TABS = [
  { key: 'general',     label: 'General' },
  { key: 'this-mac',    label: 'This Mac' },
  { key: 'library',     label: 'Product Library' },
  // v0.22.14: Categories is a tab here, not a top-level sidebar
  // entry. Reasoning: categories are `{ id, name }` — they don't
  // earn dedicated nav real estate the way Brands (icon + color +
  // products) does. They're a settings-style "list of strings" that
  // belongs alongside the other settings tabs.
  { key: 'categories',  label: 'Categories' },
  { key: 'ai',          label: 'AI Generation' },
  // v0.49.31: local backup / restore. Hidden in client mode — a client has no
  // local data folder to back up. The hiding happens in the render's tab filter
  // (search for `t.key !== 'backups'`), not in a separate list; an earlier
  // comment here referred to a `visibleTabs` that was never written.
  { key: 'backups',     label: 'Backups' },
  // v0.1.86: the recycle bin. Sits next to Backups because it is the same
  // kind of thing — the place you go when something has gone wrong.
  { key: 'deleted',     label: 'Recently deleted' },
  { key: 'multi-mac',   label: 'Multi-Mac' },
  // Fuel F1: thresholds, photo retention, vehicle types, phone set-up.
  // Offered on a client Mac only to a user with fuel.manage (tab filter below).
  { key: 'fuel',        label: 'Fuel' },
  // HR1: offered on a client Mac only to a user with hr.manage (tab filter below).
  { key: 'people',      label: 'People' },
  { key: 'payroll',     label: 'Payroll' },
  // Fixed Assets: offered on a client Mac only to who can use it (tab filter below).
  { key: 'assets',      label: 'Assets' },
  { key: 'branches',    label: 'Branches' },
  // v0.49.51: custom roles + permission matrix.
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
  } catch {}
  return 'general';
}
function saveActiveTab(key) {
  try { localStorage.setItem(SETTINGS_TAB_STORAGE_KEY, key); } catch {}
}

/* One tab state for the page and the sidebar column (0.1.128): whichever
 * changes it — the column, the page's own tab strip, or the restored
 * last-used tab — both read the same key. */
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
function useColumnOwnsTabs() {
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
 * The tabs this Mac and this account may see — the same filter the page's
 * tab rail uses, exposed so the sidebar's Settings column cannot disagree.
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

export function Settings() {
  const exportProfiles = useAppStore((s) => s.exportProfiles);
  const refreshExportProfiles = useAppStore((s) => s.refreshExportProfiles);
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [configState, setConfigState] = useState('loading');
  const [configError, setConfigError] = useState('');
  const [configRetry, setConfigRetry] = useState(0);
  const configRequest = useRef(0);
  const [config, setConfig] = useState(null);
  // v0.26.25: snapshot the restart-sensitive values at the moment
  // Settings first loaded. The client runtime + the server runtime
  // read these once at app boot — changing them in this session
  // means the still-running runtime is using the OLD values. Compare
  // current vs snapshot to decide when to surface the restart banner.
  // Captured on first config load (see useEffect below) and never
  // touched again until the next app launch.
  const [bootSnapshot, setBootSnapshot] = useState(null);
  // v0.49.33: removed `showApiKey` + `testing` — they only existed
  // for the remove.bg API key field, which is gone with the engine.
  const [versionInfo, setVersionInfo] = useState(null);
  const [pendingDataFolder, setPendingDataFolder] = useState(null);
  const [modelDownload, setModelDownload] = useState({ state: 'idle', label: '' });
  // v0.22.13: which tab is showing. Persists in localStorage so a
  // round-trip to Library + back doesn't drop you back on General.
  // 0.1.128: shared with the sidebar's Settings column (useSettingsTab).
  const [tab, selectTab] = useSettingsTab();
  const columnOwnsTabs = useColumnOwnsTabs();
  // v0.49.33: refreshAppConfig is no longer subscribed here — the only
  // call site was the bgRemovalEngine / removeBgApiKey patch handler,
  // both of which are gone with the paid bg-removal engine.

  useEffect(() => {
    const request = ++configRequest.current;
    setConfigState('loading'); setConfigError('');
    window.api.settings.getAll().then((cfg) => {
      if (request !== configRequest.current) return;
      setConfig(cfg); setConfigState('ready');
      // v0.26.25: take the boot snapshot once, on first config load.
      // Subsequent patches mutate `config` but not `bootSnapshot`, so
      // the comparison in RestartBanner stays anchored to the values
      // the running runtimes ACTUALLY have in memory.
      setBootSnapshot((prev) => prev ?? {
        mode: cfg?.mode ?? 'standalone',
        clientServerUrl: cfg?.clientServerUrl ?? '',
        clientToken: cfg?.clientToken ?? '',
      });
    }).catch((error) => {
      if (request !== configRequest.current) return;
      setConfigState('error'); setConfigError(error.message);
    });
    return () => { configRequest.current += 1; };
  }, [configRetry]);

  useEffect(() => {
    let alive = true;
    window.api?.app.getVersionInfo().then((info) => { if (alive) setVersionInfo(info); }).catch(() => { if (alive) setVersionInfo(null); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (activeCompanyId) refreshExportProfiles();
  }, [activeCompanyId, refreshExportProfiles]);

  // v0.1.21: which Mac is this? Several settings belong to the Mac that holds
  // the data, not the one showing the screen — see the AI tab and the data-folder
  // row. `config.mode` is the app mode from the local config, the same value the
  // tab filter below already uses.
  const isClient = config?.mode === 'client';
  // The current user's capabilities — the same source the sidebar reads, so the
  // nav and these tabs cannot disagree about who may do what.
  const clientConnection = useAppStore((s) => s.clientConnection);
  const caps = isClient ? (clientConnection?.user?.caps || ['*']) : ['*'];
  const canManagePayroll = !isClient || hasCap(clientConnection?.user?.caps, 'payroll.manage');
  const canManageUsers = hasCap(caps, 'users.manage');
  // The same capability the SERVER requires for `backups:*` (see the map in
  // main/util/capabilities.js). Without this the Backups tab was offered to an
  // editor and then refused by the server — a dead control, which is the exact
  // thing this round set out to remove.
  const canManageSystem = hasCap(caps, 'system.manage');

  if (configState !== 'ready') {
    return (
      <div className="page">
        <PageHeader title="Settings" />
        {configState === 'error' ? <div className="card" role="alert"><p>{configError}</p><Button onClick={() => setConfigRetry((value) => value + 1)}>Retry</Button></div> : <div className="muted" role="status" style={{ padding: 'var(--s-5)' }}>Loading…</div>}
      </div>
    );
  }

  async function patch(key, value) {
    /* v0.1.28: a rejected settings write used to be invisible.
     * Every control on this page calls patch() directly from an onChange, and
     * nothing awaited or caught it, so a failure meant the toggle silently
     * sprang back. One catch here covers all of them. */
    let next;
    try {
      next = await window.api.settings.setOne(key, value);
    } catch (err) {
      addToast(err.message, 'error');
      return;
    }
    setConfig(next);
    // v0.49.33: the only keys we used to mirror in the Zustand store
    // (`bgRemovalEngine`, `removeBgApiKey`) were removed with the paid
    // bg-removal engine. If we ever start mirroring another key here,
    // re-add the `refreshAppConfig()` call inside its branch.
  }

  async function handlePrefetchBgModel() {
    setModelDownload({ state: 'running', label: 'Connecting…' });
    try {
      await prefetchLocalModel((stage, ratio) => {
        const pct = Math.round((ratio ?? 0) * 100);
        if (stage.startsWith('fetch:')) {
          setModelDownload({ state: 'running', label: `Downloading model… ${pct}%` });
        } else if (stage === 'compile') {
          setModelDownload({ state: 'running', label: `Compiling WASM… ${pct}%` });
        } else {
          setModelDownload({ state: 'running', label: `Warming up… ${pct}%` });
        }
      });
      setModelDownload({ state: 'done', label: 'Model ready' });
      addToast('Background-removal model downloaded and cached', 'success');
    } catch (err) {
      setModelDownload({ state: 'error', label: err.message || 'Download failed' });
      addToast(err.message || 'Model download failed', 'error');
    }
  }

  async function handlePickDefaultExportFolder() {
    const folder = await window.api.files.pickFolder();
    if (folder) await patch('defaultExportFolder', folder);
  }

  async function handleChangeDataFolder() {
    // Pick the new folder first.
    const next = await window.api.files.pickFolder();
    if (!next) return;
    if (next === config.dataDir) {
      addToast('That’s already the current data folder.', 'info');
      return;
    }
    // Open the dedicated modal — explicit "Move existing data" checkbox + single confirm button.
    setPendingDataFolder(next);
  }

  async function confirmChangeDataFolder(move) {
    const next = pendingDataFolder;
    if (!next) return;
    setPendingDataFolder(null);
    try {
      const result = await window.api.settings.changeDataFolder(next, move);
      if (!result?.restartScheduled) {
        throw new Error('Data folder changed, but restart was not scheduled. Quit and reopen Business Studio KH.');
      }
      if (move && result?.sourceRetained) {
        addToast('Original data folder retained until you verify the new location.', 'info');
      }
      addToast(move ? 'Data moved. Restarting…' : 'Pointed at new folder. Restarting…', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  // v0.49.33: handleTestRemoveBg was removed with the paid bg-removal
  // engine — the API-key field, the test button, and the monthly-usage
  // counter that drove it are all gone.

  // v0.22.13: category add/remove handlers used to live here. They
  // moved to renderer/modules/Categories/index.jsx so the Settings
  // page doesn't grow when the user adds a category mid-session.

  const TOKEN_OPTIONS = ['SKU', 'NAME', 'COLOR', 'BRAND', 'INDEX', 'DATE'];

  return (
    <div className="page page--settings">
      <PageHeader title="Settings" />

      {/* v0.26.25: restart banner. Pinned just below the page header
          so it sits above ALL tabs — connection settings live in the
          Multi-Mac tab, but the banner needs to be visible from any
          tab the user might have open (you might switch back to
          General after editing the URL and forget the change is
          pending). Compares current config against the boot snapshot
          and shows itself only when something restart-relevant has
          drifted in this session. */}
      <RestartBanner config={config} snapshot={bootSnapshot} addToast={addToast} />

      <div className={`settings-shell${columnOwnsTabs ? ' settings-shell--one' : ''}`}>
        {/* v0.22.13: vertical tab rail on the left. Each button is
            also accessible via keyboard (focus + Enter); the rail
            stays put as a sibling of the scrollable pane so navigating
            doesn't lose your place.
            0.1.128: in the Modules rail the page column lists these same
            tabs and is the control — the page then shows only the section.
            Classic, or a collapsed rail, keeps this strip. */}
        {columnOwnsTabs ? null : (
        <nav className="settings-tabs" aria-label="Settings sections">
          {settingsTabsFor({ isClient, caps, canManagePayroll, canManageUsers, canManageSystem })
            .map((t) => (
            <button
              key={t.key}
              type="button"
              className={`settings-tab${tab === t.key ? ' is-active' : ''}`}
              onClick={() => selectTab(t.key)}
              aria-pressed={tab === t.key}
            >
              {t.label}
            </button>
          ))}
        </nav>
        )}

        <div className="settings-pane" data-settings-tab={tab}>

        {tab === 'this-mac' && (
          <div className="settings-page">
            <h2 className="section-title">This Mac</h2>
            <ConnectionStatus />
            <p className="muted">Build: {versionInfo?.app ?? 'Unknown'} · {versionInfo ? `${versionInfo.platform} · ${versionInfo.arch}` : 'platform unknown'}</p>
          </div>
        )}

        {tab === 'multi-mac' && (
        <div className="settings-page">
        <h2 className="section-title">Multi-Mac (beta)</h2>

        <SettingRow
          label="Mode"
          hint="Standalone: this Mac only (the default). Server: this Mac keeps the data and shares it with your other Macs and the phone viewer. Client: this Mac works on another Mac's data over the network. Changing mode restarts the app."
        >
          <ModeSegment config={config} addToast={addToast} />
        </SettingRow>

        {config.mode === 'server' || (config.mode === 'client' && canManageUsers) ? (
          <ServerModePanel config={config} addToast={addToast} clientMode={config.mode === 'client'} />
        ) : null}

        {config.mode === 'client' ? (
          <ClientModePanel config={config} patch={patch} />
        ) : (
          /* v0.1.51: the client connection fields MUST be reachable before
           * switching to client mode. They used to render only when the mode
           * was already 'client', while the Mode guard refuses to switch
           * without them — a deadlock with no way to enter the address or
           * token. They are always shown now; this heading appears only
           * outside client mode so the two cases don't look duplicated. */
          <div id="client-connection">
            <h2 className="section-title">Client connection</h2>
            <p className="settings-note" role="note">
              Fill in the server address and user token here <strong>before</strong> switching
              Mode to Client — client mode cannot start without them. These fields are
              ignored while this Mac is in Standalone or Server mode.
            </p>
            <ClientModePanel config={config} patch={patch} />
          </div>
        )}

        {/* HR1: this Mac as the shop's clock-in kiosk (renderer/modules/Kiosk). */}
        <h2 className="section-title">Attendance kiosk</h2>
        <KioskModePanel config={config} addToast={addToast} />

        {/* v0.26.32: migration section — applies in all three modes.
            Standalone Macs may want to move to a new machine; Server
            Macs migrating to a dedicated Mac mini is the canonical
            use case; Client Macs probably won't use it but it's still
            harmless to show — the buttons only touch the local
            machine's filesystem. Hidden behind a small visual divider
            so the user sees Migration as its own concern, separate
            from per-mode setup. */}
        {config.mode !== 'client' ? (
          <>
            <h2 className="section-title">Migration</h2>
            <MigrationPanel config={config} addToast={addToast} />
          </>
        ) : null}
        </div>
        )}

        {tab === 'general' && (
        <div className="settings-page">
        <h2 className="section-title">General</h2>

        <SettingRow
          label="Theme"
          hint="Light, Dark, or follow your operating system."
        >
          <ThemeSegment />
        </SettingRow>

        <SettingRow
          label="Exchange rate"
          hint="Riel per US dollar, saved on this Mac. Used by the Cost Calculator and price sorting on this Mac; prices still show in their own currency."
        >
          <ExchangeRateControl />
        </SettingRow>

        <SettingRow
          label="Default output folder"
          hint="Where Export Center writes the final marketplace-ready image files (JPG / PNG / WEBP). Pre-fills the destination picker so you don't keep navigating to the same folder on every export run."
        >
          <div className="setting-control-row">
            <Input
              value={config.defaultExportFolder ?? ''}
              readOnly
              placeholder="Not set — Export Center will ask each time"
              onChange={() => {}}
            />
            <Button onClick={handlePickDefaultExportFolder}>Pick…</Button>
            {config.defaultExportFolder ? (
              <Button variant="ghost" onClick={() => patch('defaultExportFolder', null)}>Clear</Button>
            ) : null}
          </div>
        </SettingRow>

        <SettingRow
          label="Default export profile"
          hint={activeCompanyId
            ? 'A profile bundles output size + format + quality + background fill + naming pattern (e.g. an Amazon 2000×2000 JPG profile). Pre-selecting one means Export Center opens to it instead of an empty selector. Build profiles in Export Center.'
            : 'Select a company first — profiles are managed per company in Export Center.'}
        >
          <Select
            value={config.defaultExportProfileId ?? ''}
            onChange={(e) => patch('defaultExportProfileId', e.target.value || null)}
          >
            <option value="">— None —</option>
            {exportProfiles.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </SettingRow>

        <SettingRow
          label="Data folder"
          hint="SQLite database and image assets live here. Changing the folder restarts the app. Point at a folder on iCloud Drive (or any cloud-synced folder) to share data across Macs — see notes below."
        >
          {isClient ? (
            <div className="settings-note" role="note">
              <strong>Your data lives on the server Mac.</strong> This Mac has no
              local data folder to show or change — it reads everything from the
              Mac you connected to in Settings → Multi-Mac. To move the data, do it
              on that Mac.
            </div>
          ) : (
          <div className="setting-control-row">
            <Input value={config.dataDir} readOnly onChange={() => {}} title={config.dataDir} aria-label="Data folder path" />
            {config.dataDirIsCloud ? (
              <span className="data-folder-tag data-folder-tag--cloud" title="This folder is inside iCloud Drive">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M3.5 9.5a2.25 2.25 0 0 1-.3-4.48A3 3 0 0 1 9 4.6a2.45 2.45 0 0 1-.25 4.9z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                </svg>
                iCloud
              </span>
            ) : (
              <span className="data-folder-tag data-folder-tag--local" title="This folder is on local disk only">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M1.5 3.5a1 1 0 0 1 1-1h2.3l1 1.2h3.7a1 1 0 0 1 1 1v4.3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                </svg>
                Local
              </span>
            )}
            <Button onClick={() => window.api.app.openDataFolder().catch((e) => addToast(e.message, 'error'))}>Open</Button>
            <Button onClick={handleChangeDataFolder}>Change…</Button>
          </div>
          )}
          {config.dataDirIsCloud ? (
            <div className="cloud-sync-note">
              <strong>iCloud sync mode active.</strong> Business Studio KH switched SQLite into a sync-friendly journal mode automatically. To avoid corruption:
              <ul>
                <li><b>Quit the app completely before switching computers.</b> Cmd+Q, not just closing the window.</li>
                <li>Wait until iCloud finishes syncing on the source Mac before opening on the destination — the folder's cloud icon in Finder should be a solid checkmark, not cycling arrows.</li>
                <li><b>Don't open the app on two Macs at once.</b> SQLite will corrupt if both write simultaneously.</li>
                <li>In System Settings → iCloud → iCloud Drive, make sure <em>Optimize Mac Storage</em> is OFF for this folder — otherwise macOS may evict files you need.</li>
              </ul>
            </div>
          ) : null}
        </SettingRow>

        {/* UI pass, 2026-10: the background-removal rows are their own
            section, so they no longer read as more "General" rows. */}
        <h2 className="section-title">Background removal</h2>

        {/* v0.49.33: the "Background removal engine" picker (local vs
            remove.bg API) was removed along with the paid engine
            itself. Only the bundled local @imgly engine remains, so
            there's no choice to surface anymore — the section now
            jumps straight to the model pre-download + cache management
            rows below. */}

        <SettingRow
          label="Pre-download local model"
          hint={
            config.mode === 'client'
              ? 'Bg removal runs ON THIS MAC. The @imgly WASM model downloads ~80 MB from staticimgly.com on first use. Pre-fetch it now so you\'re not stuck waiting the first time you open the Workspace. Subsequent app launches reuse the cache. The server is NOT a middleman — each Mac downloads + caches its own copy.'
              : 'The @imgly engine downloads a ~80 MB model on first use. Pre-fetch it now so you\'re not stuck waiting the first time you open the Workspace. Subsequent app launches reuse the cache.'
          }
        >
          <div className="setting-control-row">
            <Button
              onClick={handlePrefetchBgModel}
              disabled={modelDownload.state === 'running'}
            >
              {modelDownload.state === 'running' ? 'Downloading…' :
               modelDownload.state === 'done'    ? 'Re-download' :
                                                   'Download model now'}
            </Button>
            {modelDownload.label ? (
              <span
                className={`muted bg-model-status bg-model-status--${modelDownload.state}`}
              >
                {modelDownload.label}
              </span>
            ) : null}
          </div>
        </SettingRow>

        {/* v0.26.39: cache visibility + Clear cache. Reads from
            `app:getCacheInfo` on mount + after Clear. Showing the
            actual MB count + last-used date converts "is it cached?"
            from a leap-of-faith into a visible fact, which is the
            whole point of this row. App updates do NOT touch this
            cache — it lives in ~/Library/Application Support/...
            which is outside the .app bundle. */}
        <SettingRow
          label="Local model cache"
          hint="Where the @imgly model is stored on this Mac. App updates DO NOT touch this cache — only deleting the data folder or clicking Clear below forces a re-download. Total size dominated by the ~80MB ONNX model; a few KB of other HTTPS responses live here too."
        >
          <BgModelCachePanel />
        </SettingRow>

        {/* v0.49.33: the "remove.bg API key" + "remove.bg usage this
            month" rows were removed when the paid engine was dropped.
            The local @imgly model is now the only background-removal
            path; it doesn't need an API key or a monthly counter. */}

        {/* v0.1.55: custom price groups. This is where a "custom price" is
            defined — it becomes an extra amount + currency on every product.
            UI pass, 2026-10: its own section at the end of the tab; it used
            to sit between Default export profile and Data folder, so Data
            folder looked like part of Price groups. */}
        <h2 className="section-title">Price groups</h2>
        <PriceGroupsPanel />

        {/* 0.1.128: the sidebar layout + what it lists. Display-only. */}
        <h2 className="section-title">Sidebar</h2>
        <SidebarSettings caps={caps} />

        </div>
        )}

        {tab === 'library' && (
        <div className="settings-page">
        <h2 className="section-title">Product Library</h2>

        <SettingRow
          label="Hover preview"
          hint="When on, hovering a grid card with multiple images cycles through all of them. When off, the card just shows the main image (the small +N badge in the corner stays either way so you can tell at a glance which products have extras)."
        >
          <HoverPreviewSegment />
        </SettingRow>

        </div>
        )}

        {tab === 'categories' && (
        <div className="settings-page">
          <h2 className="section-title">Categories</h2>
          {/* v0.22.14: dedicated Settings tab. CategoriesBody is the
              same component that used to render as a stand-alone page —
              autofocuses its add input on mount so users immediately
              see where to type (the "+ Add" button was being mistaken
              for permanently-disabled). */}
          <CategoriesBody autoFocus />
        </div>
        )}

        {tab === 'ai' && (
        <div className="settings-page">
        <h2 className="section-title">AI Generation</h2>

        {/* v0.1.21: API keys and concurrency belong to whichever Mac RUNS the
            generations — in client mode that is the server Mac, so editing them
            here would change a number nobody reads. The model defaults below are
            different: this Mac picks the model and sends it, so they stay. */}
        {isClient && (
          <div className="settings-note" role="note">
            <strong>AI keys live on the server Mac.</strong> In this setup the Mac
            holding your data runs the generations, so it uses its own OpenAI key
            and its own concurrency limit. Change them there
            (Settings → AI Generation on that Mac). The defaults below are yours —
            they decide which model this Mac asks for.
          </div>
        )}

        {!isClient && (
        <>
        <SettingRow
          label="OpenAI API key"
          hint="Required for AI Studio image generation. Create a key at platform.openai.com/api-keys."
        >
          <ApiKeyRow
            valueKey="openaiApiKey"
            config={config}
            patch={patch}
            testFn={(k) => window.api.ai.testOpenai(k)}
          />
        </SettingRow>

        <SettingRow
          label="OpenAI concurrency"
          hint="Maximum simultaneous image generations (1–10)."
        >
          <ConcurrencyInput
            value={config.openaiConcurrency ?? 3}
            onCommit={(n) => patch('openaiConcurrency', n)}
          />
        </SettingRow>
        </>
        )}

        <SettingRow
          label="Default filename separator"
          hint="Used when creating new export profiles."
        >
          <Select
            value={config.defaultSeparator ?? '-'}
            onChange={(e) => patch('defaultSeparator', e.target.value)}
          >
            <option value="-">Dash (-)</option>
            <option value="_">Underscore (_)</option>
            <option value="">None</option>
          </Select>
        </SettingRow>

        <SettingRow
          label="Default token order"
          hint="Pre-fills the naming pattern in new export profiles."
        >
          <div className="settings-tokens">
            {TOKEN_OPTIONS.map((tok) => {
              const tokens = config.defaultTokens ?? [];
              const active = tokens.includes(tok);
              return (
                <button
                  key={tok}
                  type="button"
                  className={`token-chip${active ? ' is-active' : ''}`}
                  onClick={() => {
                    const next = active ? tokens.filter((t) => t !== tok) : [...tokens, tok];
                    patch('defaultTokens', next);
                  }}
                >
                  {tok}
                </button>
              );
            })}
          </div>
        </SettingRow>

        <SettingRow
          label="Built-in marketplace presets"
          hint="Bundled with the app. Use these as starting points when creating an Export profile, or define your own below."
        >
          <ul className="settings-list settings-list--readonly">
            {MARKETPLACE_PRESETS.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <span className="muted">{p.width}×{p.height} · {p.format.toUpperCase()} · {p.colorProfile}</span>
              </li>
            ))}
          </ul>
        </SettingRow>

        <SettingRow
          label="Custom marketplace presets"
          hint="Your own size/format profiles that appear in the Export Center alongside the built-ins."
        >
          <CustomPresetEditor config={config} onChange={(presets) => patch('customPresets', presets)} />
        </SettingRow>

        {/* v0.22.13: the old inline category list lived here. Lifted
            to its own sidebar page (Categories) so the Settings
            layout stops shifting as the list grows. */}
        </div>
        )}

        {/* v0.1.25: the `config.mode !== 'client'` guard was wrong — BackupsPanel
            is written to work on a client (it only hides the Open/Change-folder
            buttons, which are server-disk operations). The tab is offered by the
            capability filter above, so blocking the render left an admin on a
            client staring at a highlighted tab and an empty pane. */}
        {tab === 'backups' && (
          <BackupsPanel config={config} />
        )}

        {tab === 'deleted' && (
          <DeletedItemsPanel config={config} addToast={addToast} />
        )}

        {tab === 'fuel' && (!isClient || hasCap(caps, 'fuel.manage')) && (
          <Suspense fallback={<div className="settings-page"><p className="muted">Loading…</p></div>}>
            <FuelSettingsPanel />
          </Suspense>
        )}

        {tab === 'assets' && (!isClient || hasCap(caps, 'assets.manage') || canManageSystem) && (
          <Suspense fallback={<div className="settings-page"><p className="muted">Loading…</p></div>}>
            <AssetSettingsPanel />
          </Suspense>
        )}

        {tab === 'branches' && (!isClient || canManageSystem || hasCap(caps, 'assets.manage') || hasCap(caps, 'assets.view')) && (
          <Suspense fallback={<div className="settings-page"><p className="muted">Loading…</p></div>}>
            <BranchesPanel />
          </Suspense>
        )}

        {tab === 'people' && (!isClient || hasCap(caps, 'hr.manage')) && (
          <Suspense fallback={<div className="settings-page"><p className="muted">Loading…</p></div>}>
            <PeopleSettingsPanel />
          </Suspense>
        )}

        {tab === 'payroll' && canManagePayroll && (
          <Suspense fallback={<div className="settings-page"><p className="muted">Loading…</p></div>}>
            <PayrollSettingsPanel />
          </Suspense>
        )}

        {tab === 'roles' && (
        <div className="settings-page">
          <h2 className="section-title">Roles &amp; permissions</h2>
          <RolesPanel addToast={addToast} />
        </div>
        )}

        {tab === 'support' && (
        <div className="settings-page">
          <h2 className="section-title">Support</h2>
          <SupportBody />
        </div>
        )}

        {tab === 'about' && (
        <div className="settings-page">
        <h2 className="section-title">About</h2>
        <AboutCard versionInfo={versionInfo} />
        </div>
        )}

        </div>{/* /.settings-pane */}
      </div>{/* /.settings-shell */}

      <ChangeDataFolderModal
        open={pendingDataFolder !== null}
        fromPath={config.dataDir}
        toPath={pendingDataFolder}
        onCancel={() => setPendingDataFolder(null)}
        onConfirm={confirmChangeDataFolder}
      />
    </div>
  );
}

function ChangeDataFolderModal({ open, fromPath, toPath, onCancel, onConfirm }) {
  const [moveData, setMoveData] = useState(true);
  const [busy, setBusy] = useState(false);

  // Reset to default each time the modal re-opens.
  useEffect(() => {
    if (open) {
      setMoveData(true);
      setBusy(false);
    }
  }, [open]);

  async function handleConfirm() {
    setBusy(true);
    try {
      await onConfirm(moveData);
    } finally {
      // Window restarts; no need to reset busy.
    }
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Change data folder"
      closeOnBackdrop={false}
      footer={
        <>
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={handleConfirm} disabled={busy}>
            {busy ? 'Working…' : 'Switch & restart'}
          </Button>
        </>
      }
    >
      <div className="confirm-modal__body">
        <p className="confirm-modal__message">
          The app will restart after this.
        </p>
        <div className="data-folder-paths">
          <div className="data-folder-paths__row">
            <span className="data-folder-paths__label">From</span>
            <code>{fromPath}</code>
          </div>
          <div className="data-folder-paths__row">
            <span className="data-folder-paths__label">To</span>
            <code>{toPath}</code>
          </div>
        </div>
        <label className="data-folder-move">
          <input
            type="checkbox"
            checked={moveData}
            onChange={(e) => setMoveData(e.target.checked)}
            disabled={busy}
          />
          <span>
            <strong>Move existing data</strong> — copy the database, raw images,
            processed images, and AI gallery to the new folder.
          </span>
        </label>
        <p className="confirm-modal__detail">
          When unchecked, the app just points at the new folder; the existing data
          stays where it is and will look empty until you put files there.
        </p>
        {/* v0.49.31: a data-folder change moves/relocates everything —
            surface the last backup + a one-click backup before switching. */}
        <BackupReminder />
      </div>
    </Modal>
  );
}

/* A number box that lets the user clear it and retype. The text is a local
 * draft; the clamped value is saved on blur or Enter, never per keystroke
 * (committing on every key turned "backspace, 5" into 1 then 10). */
function ConcurrencyInput({ value, onCommit }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    if (draft.trim() === '' || !Number.isFinite(n)) return; // keep the saved value
    const clamped = Math.max(1, Math.min(10, Math.round(n)));
    if (clamped !== value) onCommit(clamped);
  }
  return (
    <Input
      type="number" min="1" max="10"
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      style={{ width: 100 }}
    />
  );
}

function ApiKeyRow({ valueKey, config, patch, testFn }) {
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  // Typed text lives here until blur, so a keystroke is never dropped while the
  // previous save is still on its way through IPC.
  const [draft, setDraft] = useState(null);
  const addToast = useAppStore((s) => s.addToast);
  const value = draft ?? (config[valueKey] ?? '');

  async function commit() {
    if (draft === null) return;
    const typed = draft;
    if (typed !== (config[valueKey] ?? '')) await patch(valueKey, typed || null);
    setDraft(null);
  }

  async function handleTest() {
    if (!value) { addToast('Enter a key first', 'error'); return; }
    setTesting(true);
    try {
      const res = await testFn(value);
      addToast(`Connected${res?.hint ? ' — ' + res.hint : ''}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="setting-control-row">
      <Input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        autoComplete="off"
        spellCheck={false}
        placeholder="(not set)"
      />
      <Button variant="ghost" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</Button>
      <Button onClick={handleTest} disabled={testing || !value}>
        {testing ? 'Testing…' : 'Test connection'}
      </Button>
    </div>
  );
}

function CustomPresetEditor({ config, onChange }) {
  const [draft, setDraft] = useState({ name: '', width: '', height: '', format: 'jpg', colorProfile: 'sRGB' });
  const presets = config.customPresets ?? [];

  function handleAdd() {
    const name = draft.name.trim();
    const w = Number(draft.width);
    const h = Number(draft.height);
    if (!name || !Number.isFinite(w) || !Number.isFinite(h) || w < 64 || h < 64) return;
    const id = `custom-${Date.now().toString(36)}`;
    const next = [...presets, { id, name, width: w, height: h, format: draft.format, colorProfile: draft.colorProfile }];
    onChange(next);
    setDraft({ name: '', width: '', height: '', format: 'jpg', colorProfile: 'sRGB' });
  }

  function handleRemove(id) {
    onChange(presets.filter((p) => p.id !== id));
  }

  return (
    <div className="settings-list-control">
      {presets.length === 0 ? (
        <p className="setting-row__hint">No custom presets yet.</p>
      ) : (
        <ul className="settings-list">
          {presets.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <span className="muted">{p.width}×{p.height} · {p.format.toUpperCase()} · {p.colorProfile}</span>
              <button type="button" className="row-action" onClick={() => handleRemove(p.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <div className="custom-preset-add">
        <Input
          placeholder="Name (e.g. Catalog 4×6)"
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
        />
        <Input
          type="number"
          placeholder="W"
          value={draft.width}
          onChange={(e) => setDraft((d) => ({ ...d, width: e.target.value }))}
        />
        <Input
          type="number"
          placeholder="H"
          value={draft.height}
          onChange={(e) => setDraft((d) => ({ ...d, height: e.target.value }))}
        />
        <Select
          value={draft.format}
          onChange={(e) => setDraft((d) => ({ ...d, format: e.target.value }))}
        >
          <option value="jpg">JPG</option>
          <option value="png">PNG</option>
          <option value="webp">WEBP</option>
        </Select>
        <Button onClick={handleAdd} disabled={!draft.name.trim() || !draft.width || !draft.height}>
          + Add
        </Button>
      </div>
    </div>
  );
}

/**
 * v0.12.3: Library hover-preview on/off. Persisted in localStorage via
 * helpers exported from ProductLibrary so both the Library page and this
 * Settings page agree on the key + default. Changes take effect the next
 * time the user opens the Library (the module re-mounts on navigation).
 */
function HoverPreviewSegment() {
  const [on, setOn] = useState(loadHoverPreview);
  function toggle(next) {
    setOn(next);
    saveHoverPreview(next);
  }
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      <button
        type="button"
        className={`segment${on ? ' is-active' : ''}`}
        onClick={() => toggle(true)}
      >On</button>
      <button
        type="button"
        className={`segment${!on ? ' is-active' : ''}`}
        onClick={() => toggle(false)}
      >Off</button>
    </div>
  );
}

function ThemeSegment() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const opts = [
    { value: 'system',  label: 'System' },
    { value: 'light',   label: 'Light' },
    { value: 'dark',    label: 'Dark' },
  ];
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      {opts.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`segment${theme === o.value ? ' is-active' : ''}`}
          onClick={() => setTheme(o.value)}
        >{o.label}</button>
      ))}
    </div>
  );
}

function SettingRow({ label, hint, children }) {
  return (
    <div className="setting-row">
      <div className="setting-row__label">
        <div className="setting-row__title">{label}</div>
        {hint ? <div className="setting-row__hint">{hint}</div> : null}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}
