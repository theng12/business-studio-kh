import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { hasCap } from '../../lib/capabilities.js';
import { Badge, Button, Input, Modal, Select } from '../../components/ui.jsx';
import { AiProviderIcon } from '../../components/AiProviderIcon.jsx';
import { formatPerImageCost } from '../../components/AiModelPicker.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { MARKETPLACE_PRESETS } from '../../lib/presets.js';
import { prefetchLocalModel } from '../../lib/bgRemoval.js';
import { BgModelCachePanel } from './BgModelCachePanel.jsx';
import { ModeSegment, ServerModePanel, ClientModePanel, RestartBanner, MigrationPanel } from './MultiMacPanel.jsx';
import { AboutCard } from './AboutPanel.jsx';
import { BackupsPanel } from './BackupsPanel.jsx';
import { DeletedItemsPanel } from './DeletedItemsPanel.jsx';
import { RolesPanel } from './RolesPanel.jsx';
import { ExchangeRateControl } from './ExchangeRateControl.jsx';
import { BusinessModePanel } from './BusinessModePanel.jsx';
import { SidebarSettings } from './SidebarSettings.jsx';
import { SupportBody } from '../Support/index.jsx';
import { KioskModePanel } from '../Kiosk/KioskModeSettings.jsx';
import { BackupReminder } from '../../components/BackupReminder.jsx';
import { ConnectionStatus } from '../../components/ConnectionStatus.jsx';
import { LOCALES, useLocale } from '../../lib/i18n.js';

const BranchesPanel = lazy(() => import('../Assets/BranchesPanel.jsx').then((m) => ({ default: m.BranchesPanel })));
const HistoryPanel = lazy(() => import('../History/index.jsx').then((m) => ({ default: m.History })));
const CompaniesPanel = lazy(() => import('../Companies/index.jsx').then((m) => ({ default: m.Companies })));
const BakongKhqrSetup = lazy(() => import('../Ecommerce/index.jsx').then((m) => ({ default: m.BakongKhqrSetup })));
const TelegramChannel = lazy(() => import('../Ecommerce/index.jsx').then((m) => ({ default: m.TelegramChannel })));

export { SETTINGS_TABS, loadActiveTab, selectSettingsTab, settingsTabsFor, useSettingsTab } from './settingsTabs.js';
import {
  consumePendingSubtab,
  groupSettingsTabs,
  settingsTabsFor,
  subscribeSettingsSubtab,
  useColumnOwnsTabs,
  useSettingsTab,
} from './settingsTabs.js';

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
  const [bootSnapshot, setBootSnapshot] = useState(null);
  const [versionInfo, setVersionInfo] = useState(null);
  const [pendingDataFolder, setPendingDataFolder] = useState(null);
  const [modelDownload, setModelDownload] = useState({ state: 'idle', label: '' });

  const [tab, selectTab] = useSettingsTab();
  const columnOwnsTabs = useColumnOwnsTabs();

  // Internal sub-tabs for consolidated sections
  const [companySub, setCompanySub] = useState('companies');
  const [studioSub, setStudioSub] = useState('ai');
  const [dataSub, setDataSub] = useState('backups');
  const [aboutSub, setAboutSub] = useState('about');

  // Honour deep-link sub-tab requests both on mount and while Settings is already open
  useEffect(() => {
    function applySub(targetTab, sub) {
      if (!sub) return;
      if (targetTab === 'company' && (sub === 'companies' || sub === 'branches')) setCompanySub(sub);
      if (targetTab === 'studio' && (sub === 'ai' || sub === 'bg' || sub === 'export' || sub === 'khqr' || sub === 'telegram')) setStudioSub(sub);
      if (targetTab === 'data' && (sub === 'backups' || sub === 'deleted' || sub === 'history')) setDataSub(sub);
      if (targetTab === 'about' && (sub === 'about' || sub === 'support')) setAboutSub(sub);
    }
    const pending = consumePendingSubtab();
    if (pending) applySub(tab, pending);
    return subscribeSettingsSubtab((targetTab, sub) => {
      consumePendingSubtab();
      applySub(targetTab, sub);
    });
  }, [tab]);

  useEffect(() => {
    const request = ++configRequest.current;
    setConfigState('loading'); setConfigError('');
    window.api.settings.getAll().then((cfg) => {
      if (request !== configRequest.current) return;
      setConfig(cfg); setConfigState('ready');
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

  const isClient = config?.mode === 'client';
  const clientConnection = useAppStore((s) => s.clientConnection);
  const caps = isClient ? (clientConnection?.user?.caps || ['*']) : ['*'];
  const canManagePayroll = !isClient || hasCap(clientConnection?.user?.caps, 'payroll.manage');
  const canManageUsers = hasCap(caps, 'users.manage');
  const canManageSystem = hasCap(caps, 'system.manage');
  const canViewHistory = !isClient || hasCap(caps, 'history.view');
  const canManageBranches = !isClient || canManageSystem || hasCap(caps, 'assets.manage') || hasCap(caps, 'assets.view');

  if (configState !== 'ready') {
    return (
      <div className="page">
        <PageHeader title="Settings" />
        {configState === 'error' ? <div className="card" role="alert"><p>{configError}</p><Button onClick={() => setConfigRetry((value) => value + 1)}>Retry</Button></div> : <div className="muted" role="status" style={{ padding: 'var(--s-5)' }}>Loading…</div>}
      </div>
    );
  }

  async function patch(key, value) {
    let next;
    try {
      next = await window.api.settings.setOne(key, value);
    } catch (err) {
      addToast(err.message, 'error');
      return;
    }
    setConfig(next);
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
    const next = await window.api.files.pickFolder();
    if (!next) return;
    if (next === config.dataDir) {
      addToast('That is already the current data folder.', 'info');
      return;
    }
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

  const TOKEN_OPTIONS = ['SKU', 'NAME', 'COLOR', 'BRAND', 'INDEX', 'DATE'];
  const visibleTabs = settingsTabsFor({ isClient, caps, canManagePayroll, canManageUsers, canManageSystem });
  const groupedTabs = groupSettingsTabs(visibleTabs);

  return (
    <div className="page page--settings">
      <PageHeader title="Settings" />

      <RestartBanner config={config} snapshot={bootSnapshot} addToast={addToast} />

      <div className={`settings-shell${columnOwnsTabs ? ' settings-shell--one' : ''}`}>
        {columnOwnsTabs ? null : (
          <nav className="settings-tabs" aria-label="Settings sections">
            {groupedTabs.map((grp) => (
              <div key={grp.label} className="settings-tabs__group">
                <div className="settings-tabs__group-label">{grp.label}</div>
                {grp.tabs.map((t) => (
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
              </div>
            ))}
          </nav>
        )}

        <div className="settings-pane" data-settings-tab={tab}>

          {/* ── 1. GENERAL ─────────────────────────────────────────────── */}
          {tab === 'general' && (
            <div className="settings-page">
              <h2 className="section-title">General</h2>

              <SettingRow
                label="Appearance"
                hint="Switch between Light, Dark, or follow your operating system."
              >
                <ThemeSegment />
              </SettingRow>

              <SettingRow
                label="Language"
                hint="Interface language (English, Khmer, Chinese). Also available directly above Settings in the left rail."
              >
                <LocaleSegment />
              </SettingRow>

              <SettingRow
                label="Exchange rate"
                hint="Riel per US dollar saved on this computer. Used by the Cost Calculator, POS, and multi-currency sorting."
              >
                <ExchangeRateControl />
              </SettingRow>

              <h2 className="section-title">Business Mode</h2>
              <BusinessModePanel />

              <h2 className="section-title">Sidebar &amp; Navigation</h2>
              <SidebarSettings caps={caps} />
            </div>
          )}

          {/* ── 2. COMPANY & BRANCHES ──────────────────────────────────── */}
          {tab === 'company' && (
            <div className="settings-page settings-page--wide">
              <SubTabs
                value={companySub}
                onChange={setCompanySub}
                items={[
                  { key: 'companies', label: 'Companies' },
                  ...(canManageBranches ? [{ key: 'branches', label: 'Branches & Warehouses' }] : []),
                ]}
              />
              {companySub === 'companies' && (
                <Suspense fallback={<p className="muted">Loading…</p>}>
                  <CompaniesPanel embedded />
                </Suspense>
              )}
              {companySub === 'branches' && canManageBranches && (
                <Suspense fallback={<p className="muted">Loading…</p>}>
                  <BranchesPanel />
                </Suspense>
              )}
            </div>
          )}

          {/* ── 3. STUDIO & EXPORT ─────────────────────────────────────── */}
          {tab === 'studio' && (
            <div className={`settings-page${studioSub === 'khqr' || studioSub === 'telegram' ? ' settings-page--wide' : ''}`}>
              <SubTabs
                value={studioSub}
                onChange={setStudioSub}
                items={[
                  { key: 'ai', label: 'AI Studio' },
                  { key: 'bg', label: 'Background Removal' },
                  { key: 'export', label: 'Export Center' },
                  { key: 'khqr', label: 'Bakong KHQR' },
                  { key: 'telegram', label: 'Telegram' },
                ]}
              />

              {studioSub === 'ai' && (
                <>
                  <h2 className="section-title">AI Studio Providers</h2>
                  {isClient ? (
                    <div className="settings-note" role="note">
                      <strong>AI keys live on the server computer.</strong> In client mode the host running your data executes generations with its configured provider keys and concurrency limit. Change them in Settings → Studio &amp; Export on the server.
                    </div>
                  ) : (
                    <AiProvidersManager config={config} patch={patch} />
                  )}
                </>
              )}

              {studioSub === 'bg' && (
                <>
                  <h2 className="section-title">Background Removal</h2>
                  <SettingRow
                    label="Pre-download local model"
                    hint="The bundled @imgly WASM model downloads ~80 MB on first use and runs locally on this computer. Pre-fetch it now to avoid waiting on first edit."
                  >
                    <div className="setting-control-row">
                      <Button onClick={handlePrefetchBgModel} disabled={modelDownload.state === 'running'}>
                        {modelDownload.state === 'running' ? 'Downloading…'
                          : modelDownload.state === 'done' ? 'Re-download'
                          : 'Download model now'}
                      </Button>
                      {modelDownload.label ? (
                        <span className={`muted bg-model-status bg-model-status--${modelDownload.state}`}>
                          {modelDownload.label}
                        </span>
                      ) : null}
                    </div>
                  </SettingRow>
                  <SettingRow
                    label="Local model cache"
                    hint="Stored locally outside the app bundle so updates do not erase it."
                  >
                    <BgModelCachePanel />
                  </SettingRow>
                </>
              )}

              {studioSub === 'export' && (
                <>
                  <h2 className="section-title">Export Center</h2>
                  <SettingRow
                    label="Default output folder"
                    hint="Pre-fills the destination folder when exporting marketplace-ready images (JPG / PNG / WEBP)."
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
                      ? 'Pre-selects a saved size/format/naming profile when opening Export Center.'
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
                    hint="Pre-fills the filename token pattern in new export profiles."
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
                    hint="Bundled size and format presets available in Export Center."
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
                    hint="Define your own size/format presets to appear alongside the built-ins."
                  >
                    <CustomPresetEditor config={config} onChange={(presets) => patch('customPresets', presets)} />
                  </SettingRow>
                </>
              )}

              {studioSub === 'khqr' && (
                <Suspense fallback={<p className="muted">Loading…</p>}>
                  <BakongKhqrSetup embedded />
                </Suspense>
              )}

              {studioSub === 'telegram' && (
                <Suspense fallback={<p className="muted">Loading…</p>}>
                  <TelegramChannel embedded />
                </Suspense>
              )}
            </div>
          )}

          {/* ── 5. DATA & BACKUPS ──────────────────────────────────────── */}
          {tab === 'data' && (canManageSystem || canViewHistory) && (
            <div className="settings-page settings-page--wide">
              <SubTabs
                value={dataSub}
                onChange={setDataSub}
                items={[
                  ...(canManageSystem ? [{ key: 'backups', label: 'Storage & Backups' }] : []),
                  ...(canManageSystem ? [{ key: 'deleted', label: 'Recently Deleted' }] : []),
                  ...(canViewHistory ? [{ key: 'history', label: 'Activity History' }] : []),
                ]}
              />

              {dataSub === 'backups' && canManageSystem && (
                <>
                  <h2 className="section-title">Data Folder</h2>
                  <SettingRow
                    label="Storage location"
                    hint="Your SQLite database and image assets live here. Changing the folder restarts the app."
                  >
                    {isClient ? (
                      <div className="settings-note" role="note">
                        <strong>Your data lives on the server computer.</strong> This computer has no local data folder — it reads from the host configured in Settings → Network &amp; Sync.
                      </div>
                    ) : (
                      <div className="setting-control-row">
                        <Input value={config.dataDir} readOnly onChange={() => {}} title={config.dataDir} aria-label="Data folder path" />
                        {config.dataDirIsCloud ? (
                          <span className="data-folder-tag data-folder-tag--cloud" title="This folder is inside a cloud-synced drive">
                            Cloud
                          </span>
                        ) : (
                          <span className="data-folder-tag data-folder-tag--local" title="This folder is on local disk">
                            Local
                          </span>
                        )}
                        <Button onClick={() => window.api.app.openDataFolder().catch((e) => addToast(e.message, 'error'))}>Open</Button>
                        <Button onClick={handleChangeDataFolder}>Change…</Button>
                      </div>
                    )}
                    {config.dataDirIsCloud ? (
                      <div className="cloud-sync-note">
                        <strong>Cloud sync mode active.</strong> Quit the app completely before switching computers, wait for cloud sync to finish, and never open the same folder on two computers at once.
                      </div>
                    ) : null}
                  </SettingRow>

                  <BackupsPanel config={config} />
                </>
              )}

              {dataSub === 'deleted' && canManageSystem && (
                <DeletedItemsPanel config={config} addToast={addToast} />
              )}

              {dataSub === 'history' && canViewHistory && (
                <Suspense fallback={<p className="muted">Loading…</p>}>
                  <HistoryPanel embedded />
                </Suspense>
              )}
            </div>
          )}

          {/* ── 8. NETWORK & SYNC ──────────────────────────────────────── */}
          {tab === 'network' && (
            <div className="settings-page">
              <h2 className="section-title">This Computer</h2>
              <ConnectionStatus />
              <p className="muted" style={{ marginBottom: 16 }}>
                Build: {versionInfo?.app ?? 'Unknown'} · {versionInfo ? `${versionInfo.platform} · ${versionInfo.arch}` : 'platform unknown'}
              </p>

              <h2 className="section-title">Multi-Device Sync (macOS &amp; Windows)</h2>
              <SettingRow
                label="Operating mode"
                hint="Standalone: this computer only (default). Server: hosts the database and shares it over LAN with other computers and phones. Client: connects to a Server computer on the network. Changing mode restarts the app."
              >
                <ModeSegment config={config} addToast={addToast} />
              </SettingRow>

              {config.mode === 'server' || (config.mode === 'client' && canManageUsers) ? (
                <ServerModePanel config={config} addToast={addToast} clientMode={config.mode === 'client'} />
              ) : null}

              {config.mode === 'client' ? (
                <ClientModePanel config={config} patch={patch} />
              ) : (
                <div id="client-connection">
                  <h2 className="section-title">Client connection</h2>
                  <p className="settings-note" role="note">
                    Fill in the server address and user token here <strong>before</strong> switching Mode to Client. These fields are ignored while in Standalone or Server mode.
                  </p>
                  <ClientModePanel config={config} patch={patch} />
                </div>
              )}

              <h2 className="section-title">Attendance Kiosk</h2>
              <KioskModePanel config={config} addToast={addToast} />

              {config.mode !== 'client' ? (
                <>
                  <h2 className="section-title">Migration</h2>
                  <MigrationPanel config={config} addToast={addToast} />
                </>
              ) : null}
            </div>
          )}

          {/* ── 9. ROLES & PERMISSIONS ─────────────────────────────────── */}
          {tab === 'roles' && (
            <div className="settings-page settings-page--wide">
              <h2 className="section-title">Roles &amp; Permissions</h2>
              <RolesPanel addToast={addToast} />
            </div>
          )}

          {/* ── 10. ABOUT & SUPPORT ────────────────────────────────────── */}
          {tab === 'about' && (
            <div className="settings-page">
              <SubTabs
                value={aboutSub}
                onChange={setAboutSub}
                items={[
                  { key: 'about', label: 'About & Diagnostics' },
                  { key: 'support', label: 'Support' },
                ]}
              />
              {aboutSub === 'about' && (
                <>
                  <h2 className="section-title">About</h2>
                  <AboutCard versionInfo={versionInfo} />
                </>
              )}
              {aboutSub === 'support' && (
                <>
                  <h2 className="section-title">Support</h2>
                  <SupportBody />
                </>
              )}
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

function SubTabs({ items, value, onChange }) {
  if (!items || items.length <= 1) return null;
  const active = items.some((i) => i.key === value) ? value : items[0].key;
  return (
    <div className="settings-subtabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={active === item.key}
          className={`settings-subtab${active === item.key ? ' is-active' : ''}`}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function ChangeDataFolderModal({ open, fromPath, toPath, onCancel, onConfirm }) {
  const [moveData, setMoveData] = useState(true);
  const [busy, setBusy] = useState(false);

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
        <p className="confirm-modal__message">The app will restart after this.</p>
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
            <strong>Move existing data</strong> — copy the database, raw images, processed images, and AI gallery to the new folder.
          </span>
        </label>
        <p className="confirm-modal__detail">
          When unchecked, the app points at the new folder; existing data stays where it is.
        </p>
        <BackupReminder />
      </div>
    </Modal>
  );
}

function ConcurrencyInput({ value, onCommit }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    if (draft.trim() === '' || !Number.isFinite(n)) return;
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

function ApiKeyRow({ valueKey, config, patch, testFn, onSaved }) {
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  const [draft, setDraft] = useState(null);
  const addToast = useAppStore((s) => s.addToast);
  const value = draft ?? (config[valueKey] ?? '');

  async function commit() {
    if (draft === null) return;
    const typed = draft;
    if (typed !== (config[valueKey] ?? '')) {
      await patch(valueKey, typed || null);
      onSaved?.();
    }
    setDraft(null);
  }

  async function handleTest() {
    if (!value) { addToast('Enter a key first', 'error'); return; }
    setTesting(true);
    try {
      await commit();
      const res = await testFn(value);
      addToast(`Connected${res?.hint ? ' — ' + res.hint : ''}`, 'success');
      onSaved?.();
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

function CustomAiProviderRow({ config, patch, onSaved }) {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [draftUrl, setDraftUrl] = useState(null);
  const [draftKey, setDraftKey] = useState(null);
  const [draftModel, setDraftModel] = useState(null);
  const addToast = useAppStore((s) => s.addToast);

  const baseUrl = draftUrl ?? (config.customAiBaseUrl ?? '');
  const apiKey = draftKey ?? (config.customAiApiKey ?? '');
  const manualModelId = draftModel ?? (config.customAiModelId ?? '');

  async function commitField(draftVal, configKey, clearDraft) {
    if (draftVal === null) return;
    if (draftVal !== (config[configKey] ?? '')) {
      await patch(configKey, draftVal.trim() || null);
      onSaved?.();
    }
    clearDraft(null);
  }

  async function handleTest() {
    if (!baseUrl.trim()) { addToast('Enter a Base URL first', 'error'); return; }
    setTesting(true);
    try {
      await commitField(draftUrl, 'customAiBaseUrl', setDraftUrl);
      await commitField(draftKey, 'customAiApiKey', setDraftKey);
      await commitField(draftModel, 'customAiModelId', setDraftModel);
      const res = await window.api.ai.testProvider({
        provider: 'custom',
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        manualModelId: manualModelId.trim(),
      });
      addToast(`Connected${res?.hint ? ' — ' + res.hint : ''}`, 'success');
      onSaved?.();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
      <Input
        type="url"
        value={baseUrl}
        onChange={(e) => setDraftUrl(e.target.value)}
        onBlur={() => commitField(draftUrl, 'customAiBaseUrl', setDraftUrl)}
        placeholder="Base URL (e.g. https://openrouter.ai/api/v1 or http://localhost:4000/v1)"
        spellCheck={false}
      />
      <div className="setting-control-row">
        <Input
          type={showKey ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => setDraftKey(e.target.value)}
          onBlur={() => commitField(draftKey, 'customAiApiKey', setDraftKey)}
          autoComplete="off"
          spellCheck={false}
          placeholder="API key (optional for local servers)"
        />
        <Button variant="ghost" onClick={() => setShowKey((v) => !v)}>{showKey ? 'Hide' : 'Show'}</Button>
        <Button onClick={handleTest} disabled={testing || !baseUrl.trim()}>
          {testing ? 'Testing…' : 'Test connection'}
        </Button>
      </div>
      <Input
        type="text"
        value={manualModelId}
        onChange={(e) => setDraftModel(e.target.value)}
        onBlur={() => commitField(draftModel, 'customAiModelId', setDraftModel)}
        placeholder="Optional manual model ID (if endpoint does not expose GET /models)"
        spellCheck={false}
      />
    </div>
  );
}

function ProviderModelsBox({ providerId, models, disabledKeys, onToggleKey, onBulkToggle, onPruneKey, onRefresh, refreshing }) {
  if (!models || models.length === 0) return null;
  const activeModels = models.filter((m) => !m.deprecated && m.live !== false);
  const enabledCount = activeModels.filter((m) => !disabledKeys.has(m.key)).length;

  return (
    <div className="ai-provider-models">
      <div className="ai-provider-models__head">
        <span className="ai-provider-models__meta">
          Connected Models · {enabledCount}/{activeModels.length} enabled
        </span>
        <div className="ai-provider-models__actions">
          {activeModels.length > 0 ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => onBulkToggle(activeModels.map((m) => m.key), true)}>
                Enable all
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onBulkToggle(activeModels.map((m) => m.key), false)}>
                Disable all
              </Button>
            </>
          ) : null}
          <Button size="sm" variant="ghost" disabled={refreshing} onClick={onRefresh}>
            {refreshing ? 'Refreshing…' : '↻ Refresh'}
          </Button>
        </div>
      </div>

      <div className="ai-provider-models__list">
        {models.map((m) => {
          const isStale = m.deprecated || m.live === false;
          const isChecked = !isStale && !disabledKeys.has(m.key);
          const costHint = formatPerImageCost(m.estimatedPerImageUsd);
          return (
            <div key={m.key} className={`ai-provider-models__item${isStale ? ' is-deprecated' : ''}`}>
              <label className="ai-provider-models__check" title={`${m.modelId}${m.description ? ' — ' + m.description : ''}`}>
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={isStale}
                  onChange={(e) => onToggleKey(m.key, e.target.checked)}
                />
                <AiProviderIcon provider={providerId} size={14} />
                <span className="ai-provider-models__title">{m.displayName || m.modelId}</span>
              </label>
              <span className="ai-model-picker__tag">{m.supportsSource ? 'Edit' : 'Text'}</span>
              {costHint ? <span className="ai-model-picker__cost">{costHint}</span> : null}
              {isStale ? (
                <>
                  <Badge tone="amber">{m.deprecated ? 'Deprecated' : 'Unavailable'}</Badge>
                  {onPruneKey ? (
                    <Button size="sm" variant="ghost" title="Remove stale model entry" onClick={() => onPruneKey(m.key)}>
                      Prune
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AiProvidersManager({ config, patch }) {
  const [allModels, setAllModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const addToast = useAppStore((s) => s.addToast);

  async function loadAllModels(forceRefresh = false) {
    if (!window.api?.ai?.listAllModels) return;
    setLoadingModels(true);
    try {
      const list = await window.api.ai.listAllModels({ forceRefresh });
      setAllModels(Array.isArray(list) ? list : []);
    } catch (err) {
      if (forceRefresh) addToast(err.message, 'error');
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    void loadAllModels(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSavedOrTested() {
    await useAppStore.getState().refreshAiModels({ forceRefresh: true });
    await loadAllModels(true);
  }

  const disabledSet = new Set(Array.isArray(config.aiDisabledModels) ? config.aiDisabledModels : []);

  async function toggleModel(key, enable) {
    const next = new Set(disabledSet);
    if (enable) next.delete(key);
    else next.add(key);
    await patch('aiDisabledModels', [...next]);
    await useAppStore.getState().refreshAiModels({ forceRefresh: false });
  }

  async function bulkToggleModels(keys, enable) {
    const next = new Set(disabledSet);
    for (const k of keys) {
      if (enable) next.delete(k);
      else next.add(k);
    }
    await patch('aiDisabledModels', [...next]);
    await useAppStore.getState().refreshAiModels({ forceRefresh: false });
  }

  async function pruneModelKey(key) {
    const nextDisabled = (Array.isArray(config.aiDisabledModels) ? config.aiDisabledModels : []).filter((k) => k !== key);
    await patch('aiDisabledModels', nextDisabled);
    if (config.aiDefaultModel === key) {
      await patch('aiDefaultModel', null);
    }
    await loadAllModels(false);
    await useAppStore.getState().refreshAiModels({ forceRefresh: false });
    addToast('Removed deprecated model reference', 'success');
  }

  const modelsForProvider = (providerId, isConfigured) => (
    isConfigured ? allModels.filter((m) => m.provider === providerId) : []
  );

  const geminiConfigured = Boolean(config.geminiApiKey);
  const openaiConfigured = Boolean(config.openaiApiKey);
  const togetherConfigured = Boolean(config.togetherApiKey);
  const falConfigured = Boolean(config.falApiKey);
  const customConfigured = Boolean(config.customAiBaseUrl && (config.customAiApiKey || config.customAiModelId));

  const titleWithIcon = (providerId, text) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <AiProviderIcon provider={providerId} size={16} />
      <span>{text}</span>
    </span>
  );

  return (
    <>
      <SettingRow
        label={titleWithIcon('gemini', 'Google Gemini API key')}
        hint="For Gemini image generation &amp; editing (Nano Banana) and Imagen models. Create a key at aistudio.google.com/apikey."
      >
        <ApiKeyRow
          valueKey="geminiApiKey"
          config={config}
          patch={patch}
          testFn={(k) => window.api.ai.testProvider({ provider: 'gemini', apiKey: k })}
          onSaved={handleSavedOrTested}
        />
        <ProviderModelsBox
          providerId="gemini"
          models={modelsForProvider('gemini', geminiConfigured)}
          disabledKeys={disabledSet}
          onToggleKey={toggleModel}
          onBulkToggle={bulkToggleModels}
          onPruneKey={pruneModelKey}
          onRefresh={() => loadAllModels(true)}
          refreshing={loadingModels}
        />
      </SettingRow>

      <SettingRow
        label={titleWithIcon('openai', 'OpenAI API key')}
        hint="For GPT Image models (gpt-image-2, gpt-image-1.5, etc.). Create a key at platform.openai.com/api-keys."
      >
        <ApiKeyRow
          valueKey="openaiApiKey"
          config={config}
          patch={patch}
          testFn={(k) => window.api.ai.testProvider({ provider: 'openai', apiKey: k })}
          onSaved={handleSavedOrTested}
        />
        <ProviderModelsBox
          providerId="openai"
          models={modelsForProvider('openai', openaiConfigured)}
          disabledKeys={disabledSet}
          onToggleKey={toggleModel}
          onBulkToggle={bulkToggleModels}
          onPruneKey={pruneModelKey}
          onRefresh={() => loadAllModels(true)}
          refreshing={loadingModels}
        />
      </SettingRow>

      <SettingRow
        label={titleWithIcon('together', 'Together AI API key')}
        hint="For FLUX.1 Kontext, FLUX, and open-source image models. Create a key at api.together.xyz."
      >
        <ApiKeyRow
          valueKey="togetherApiKey"
          config={config}
          patch={patch}
          testFn={(k) => window.api.ai.testProvider({ provider: 'together', apiKey: k })}
          onSaved={handleSavedOrTested}
        />
        <ProviderModelsBox
          providerId="together"
          models={modelsForProvider('together', togetherConfigured)}
          disabledKeys={disabledSet}
          onToggleKey={toggleModel}
          onBulkToggle={bulkToggleModels}
          onPruneKey={pruneModelKey}
          onRefresh={() => loadAllModels(true)}
          refreshing={loadingModels}
        />
      </SettingRow>

      <SettingRow
        label={titleWithIcon('fal', 'fal.ai API key')}
        hint="For fast serverless FLUX, Kontext, and Recraft endpoints. Create a key at fal.ai/dashboard/keys."
      >
        <ApiKeyRow
          valueKey="falApiKey"
          config={config}
          patch={patch}
          testFn={(k) => window.api.ai.testProvider({ provider: 'fal', apiKey: k })}
          onSaved={handleSavedOrTested}
        />
        <ProviderModelsBox
          providerId="fal"
          models={modelsForProvider('fal', falConfigured)}
          disabledKeys={disabledSet}
          onToggleKey={toggleModel}
          onBulkToggle={bulkToggleModels}
          onPruneKey={pruneModelKey}
          onRefresh={() => loadAllModels(true)}
          refreshing={loadingModels}
        />
      </SettingRow>

      <SettingRow
        label={titleWithIcon('custom', 'Custom (OpenAI-Compatible)')}
        hint="Connect any OpenAI-compatible gateway (LiteLLM, OpenRouter proxy, or local server) via Base URL."
      >
        <CustomAiProviderRow
          config={config}
          patch={patch}
          onSaved={handleSavedOrTested}
        />
        <ProviderModelsBox
          providerId="custom"
          models={modelsForProvider('custom', customConfigured)}
          disabledKeys={disabledSet}
          onToggleKey={toggleModel}
          onBulkToggle={bulkToggleModels}
          onPruneKey={pruneModelKey}
          onRefresh={() => loadAllModels(true)}
          refreshing={loadingModels}
        />
      </SettingRow>

      <SettingRow
        label="Generation concurrency"
        hint="Maximum simultaneous AI image generations across providers (1–10)."
      >
        <ConcurrencyInput
          value={config.openaiConcurrency ?? 3}
          onCommit={(n) => patch('openaiConcurrency', n)}
        />
      </SettingRow>
    </>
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

function LocaleSegment() {
  const [locale, setLocale] = useLocale();
  return (
    <div className="segments" style={{ alignSelf: 'flex-start' }}>
      {LOCALES.map((loc) => (
        <button
          key={loc.code}
          type="button"
          className={`segment${locale === loc.code ? ' is-active' : ''}`}
          onClick={() => setLocale(loc.code)}
        >{loc.label}</button>
      ))}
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
