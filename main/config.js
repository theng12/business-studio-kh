const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CONFIG_FILE = 'config.json';

function configPath() {
  return path.join(app.getPath('userData'), CONFIG_FILE);
}

function recoveryConfigPath() {
  return `${configPath()}.bak`;
}

/**
 * Default data folder. Until v0.5.0 we used ~/Library/Application Support/...
 * — fine for the SQLite database but wrong place for user-facing image
 * files. New installs now default to ~/Pictures so the assets are easy to
 * find in Finder. Existing installs keep whatever path they wrote into
 * config.json (no auto-migration — Settings has a Change folder flow).
 *
 * The legacy path is still exposed (legacyDataDir) so we can detect existing
 * installs and avoid clobbering their data.
 */
function defaultDataDir() {
  return path.join(os.homedir(), 'Pictures', 'Business Studio KH');
}

function legacyDataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function defaultConfig() {
  return {
    dataDir: defaultDataDir(),
    // v0.49.31: where local backups (.iskhbackup) are written. null →
    // <dataDir>/backups. The user can repoint this at an external drive
    // from Settings → Backups. Machine-specific (NOT bundled / restored).
    backupsDir: null,
    // 0.1.94: a weekly automatic backup into backupsDir while the app is open,
    // keeping the newest 4 automatic ones (owner's decision). Runs on the Mac
    // that holds the data — never on a client. main/backupManager.js
    // startAutoBackupScheduler; Settings → Backups has the switch.
    // Machine-specific (NOT bundled / restored).
    autoBackupEnabled: true,
    firstLaunchHandled: false,
    defaultExportFolder: null,
    defaultExportProfileId: null,
    // v0.49.33: removed `bgRemovalEngine`, `removeBgApiKey`, and
    // `removeBgUsage` — the paid remove.bg cloud engine was dropped,
    // leaving only the local @imgly WASM engine. Old configs that
    // still have these keys are harmless; we just ignore them.
    defaultSeparator: '-',     // '-' | '_' | ''
    defaultTokens: ['SKU', 'INDEX'],
    theme: 'system',           // 'system' | 'light' | 'dark' | 'default'
    themeExplicit: false,
    themeMigrated: true,
    customPresets: [],         // [{ id, name, width, height, format, colorProfile }]

    // AI Studio — Multi-provider image generation (Gemini, OpenAI, Together AI, fal.ai, Custom)
    geminiApiKey: null,
    openaiApiKey: null,
    togetherApiKey: null,
    falApiKey: null,
    customAiBaseUrl: null,
    customAiApiKey: null,
    customAiModelId: null,
    aiDisabledModels: [],
    openaiConcurrency: 3,      // 1–10
    // v0.1.46: the catalog is dynamic (fetched from GET /v1/models), so
    // there is no fixed default key. `null` means "use the first model the
    // catalog returns"; the renderer snaps to a valid model on mount.
    // A saved key from the retired kie.ai / fal.ai era will not match any
    // model and is likewise snapped away.
    aiDefaultModel: null,
    aiUsage: {                 // monthly counters, reset on month rollover
      month: monthKey(),
      openaiCalls: 0,
    },

    /* ─── v0.14.0: multi-Mac server mode foundation ─────────────────
     * `mode` determines how the app runs:
     *   - standalone (default): single-user, this Mac only. DB + assets
     *     are local. No network exposure. The behavior every install
     *     has had until now.
     *   - server: this Mac hosts the data. Boots an HTTP server (wired
     *     in v0.14.1) on `serverPort` so other Macs can connect. The
     *     local app still works normally — server mode is additive.
     *   - client: this Mac doesn't open a local DB. Instead it talks
     *     to a remote server (wired in v0.14.2) using `clientServerUrl`
     *     + `clientToken` for auth.
     *
     * Mode changes are restart-required (the boot path differs sharply
     * between standalone/server and client). */
    mode: 'standalone',                 // 'standalone' | 'server' | 'client'
    serverPort: 13180,                  // server mode: HTTP port to bind
    /* 0.1.116: which interfaces the server listens on.
     *   'auto' (default) — loopback and this Mac's Tailscale addresses. Every
     *      request carries a bearer token, so the server never listens on a
     *      plain Wi-Fi/LAN address where anything on the network could read it.
     *   'lan'  — the old 0.0.0.0 listener, for a phone or Mac with no Tailscale.
     *      Anyone on that network can read the token; the setting says so
     *      before it is turned on.
     * Restart-required, like `mode`. */
    serverBind: 'auto',                 // 'auto' | 'lan'
    // v0.34.0: when in server mode, also serve the lightweight mobile/iPad
    // web viewer at GET /m (view + search + add-photo). Default on; the
    // server checks this per-request so toggling takes effect immediately.
    webViewerEnabled: true,
    // 0.1.94: server mode holds a 'prevent-app-suspension' power blocker while
    // it is listening, so the Mac does not idle to sleep and take every client
    // and phone offline. Settings → Multi-Mac → "Keep this Mac awake while
    // serving"; the server re-reads it every few seconds (main/server/index.js).
    serverKeepAwake: true,

    /* v0.1.86: how long a deleted product or image stays restorable in
     * Settings → Recently deleted. Days; 0 = keep until the user clears it.
     * Enforced by a sweep at boot (main/index.js) plus the "Empty now"
     * button — the sweep is what makes "gone in 30 days" true rather than
     * aspirational. */
    deletedRetentionDays: 30,
    /* 0.1.95: the house exchange rate, riel per US dollar ("1 USD = 4,100
     * KHR"). Settings → General. The Cost Calculator compares KHR prices with
     * the USD landed cost through it, and the Library's price-column sort
     * compares USD and KHR prices in one currency with it (display unchanged).
     * Validated positive by assertKnownConfigKeys, which both modes call. */
    exchangeRateKhrPerUsd: 4100,
    /* HR1: this Mac is the shop's attendance kiosk (docs/PEOPLE_AND_FUEL_PLAN.md
     * §5.2). Machine-local: NOT in PORTABLE_CONFIG_KEYS, so a backup or bundle
     * restore never turns another Mac into a kiosk. Only the kioskMode:* channels
     * (main/kioskWindow.js) write these — the generic settings setters refuse
     * them, because leaving kiosk mode needs a manager PIN (or, with the office
     * Mac unreachable, the recovery code: only its scrypt hash + salt are kept,
     * plus the wrong-try counters — main/util/kioskRecovery.js). */
    kioskMode: false,
    kioskOpenAtLogin: true,
    kioskLoginItemRegisteredVersion: null,
    kioskRecoveryHash: null,
    kioskRecoverySalt: null,
    kioskRecoveryFailures: 0,
    kioskRecoveryLockedUntil: 0,
    kioskRecoveryLockCount: 0,
    clientServerUrl: '',                // client mode: e.g. 'http://192.0.2.10:13180'
    clientToken: '',                    // client mode: user token from server admin
    clientUserName: '',                 // client mode: cached display name
  };
}

function monthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function migrateThemePreference(config) {
  // 2026-11-12: the owner settled Appearance on System | Light | Dark. A value
  // saved as 'default' by 0.1.106 maps to 'system' on read, whenever it was written.
  let theme = config.theme === 'default' ? 'system' : config.theme;
  if (!config.themeMigrated && theme === 'light' && config.themeExplicit !== true) theme = 'system';
  if (theme === config.theme && config.themeMigrated) return config;
  const next = { ...config, themeMigrated: true };
  if (theme !== config.theme) next.theme = theme;
  return next;
}

/** A hidden test instance runs against its own folder: `--data-dir <path>` (the studio
 *  gate's launch check passes this). Never written back to config.json. */
function dataDirOverride() {
  const i = process.argv.indexOf('--data-dir');
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1];
  const inline = process.argv.find((a) => a.startsWith('--data-dir='));
  return inline ? inline.slice('--data-dir='.length) : null;
}

function applyDataDirOverride(cfg) {
  const dir = dataDirOverride();
  if (dir) cfg.dataDir = dir;
  return cfg;
}

function loadConfig() {
  const p = configPath();
  if (!fs.existsSync(p)) {
    const defaults = defaultConfig();
    saveConfig(defaults);
    const cfg = applyDataDirOverride({ ...defaults });
    ensureDir(cfg.dataDir);
    return cfg;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (err) {
    const recoveryPath = recoveryConfigPath();
    try {
      const recovered = JSON.parse(fs.readFileSync(recoveryPath, 'utf8'));
      const cfg = { ...defaultConfig(), ...migrateThemePreference(recovered) };
      writeConfigAtomically(cfg);
      applyDataDirOverride(cfg);
      ensureDir(cfg.dataDir);
      process.stderr.write(`[config] primary config was unreadable; recovered the last valid configuration from ${recoveryPath}\n`);
      return cfg;
    } catch (recoveryErr) {
      throw new Error(
        `[config] cannot read ${p} and no valid recovery copy is available at ${recoveryPath}. ` +
        'Restore or remove the damaged config file before starting the app.',
        { cause: recoveryErr },
      );
    }
  }
  const migrated = migrateThemePreference(parsed);
  const cfg = { ...defaultConfig(), ...migrated };
  if (migrated !== parsed) writeConfigAtomically(cfg);
  applyDataDirOverride(cfg);
  ensureDir(cfg.dataDir);
  return cfg;
}

function saveConfig(cfg) {
  const p = configPath();
  ensureDir(path.dirname(p));
  writeConfigAtomically(cfg);
  return cfg;
}

/**
 * Persist config without exposing a partially-written JSON file to the next
 * launch. The previous valid primary remains as a recovery copy until the
 * next successful save. A failed write or rename leaves the primary intact.
 */
function writeConfigAtomically(cfg) {
  const p = configPath();
  const recoveryPath = recoveryConfigPath();
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  const serialized = JSON.stringify(cfg, null, 2);

  if (fs.existsSync(p)) {
    try {
      JSON.parse(fs.readFileSync(p, 'utf8'));
      fs.copyFileSync(p, recoveryPath);
    } catch (_) {
      // Do not replace a known-good recovery copy with a corrupt primary.
    }
  }

  try {
    fs.writeFileSync(tmp, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, p);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    throw err;
  }
}

function updateConfig(patch) {
  const merged = { ...loadConfig(), ...patch };
  /* v0.1.31: store the server address as an ORIGIN.
   *
   * Settings shows the desktop-app address and the mobile-viewer address
   * (`…:13180` vs `…:13180/m`) side by side, and pasting the wrong one used to
   * be accepted and then break every request. Normalising here — rather than in
   * an IPC handler — means both modes get it, because client mode writes
   * config through this same function (AGENTS.md §15: a rule both modes must
   * agree on cannot live inside one mode's handler). Anything already stored
   * with a path is corrected the next time it is written, and `baseUrl()` also
   * normalises on read so an existing bad value works immediately. */
  if (typeof merged.clientServerUrl === 'string') {
    merged.clientServerUrl = require('./util/fetchErrors').normalizeServerUrl(merged.clientServerUrl);
  }
  return saveConfig(merged);
}

/**
 * v0.1.18: throw if `patch` names a config key that does not exist.
 *
 * `updateConfig` merges its patch straight into config.json with no key filter,
 * so `setOne('theem', 'dark')` — a typo, or a key left behind by a removed
 * feature — wrote a junk entry that then persisted forever and reappeared on
 * every Settings render. This is the guard for the two paths a USER can reach;
 * the backup / server-bundle restore paths deliberately do NOT use it, because
 * they legitimately carry whatever keys the backup held.
 *
 * The known-key set is the LOADED config — `defaultConfig()` merged with the
 * keys the user already has. So it can never block a key that is already in
 * use, only a never-before-seen one.
 *
 * Lives here rather than in the IPC handler so client mode gets it too: client
 * mode has its own settings handlers (main/client/index.js) and they call
 * `updateConfig` from this module.
 */
function assertKnownConfigKeys(patch) {
  const known = new Set(Object.keys(loadConfig()));
  const unknown = Object.keys(patch ?? {}).filter((k) => !known.has(k));
  if (unknown.length) {
    throw new Error(`Unknown setting${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}`);
  }
  assertValidConfigValues(patch);
}

/**
 * 0.1.95: value rules for the settings a USER can write, checked on the same
 * two paths as the key guard above (both modes call assertKnownConfigKeys).
 * Restore paths do not come through here, and loadConfig keeps whatever a
 * backup held; readers fall back to the default for a bad stored value.
 */
function assertValidConfigValues(patch) {
  /* HR1: kiosk mode is switched only through kioskMode:enable / kioskMode:leave
   * (the second needs a manager PIN checked by the server). A generic setter
   * that could write `kioskMode: false` would be a way out of the kiosk without
   * one. Both modes call this, so the client and standalone setters agree. */
  for (const key of KIOSK_CONFIG_KEYS) {
    if (patch && Object.prototype.hasOwnProperty.call(patch, key)) {
      throw new Error('Kiosk mode is turned on in Settings → Multi-Mac → Attendance kiosk, and turned off from the kiosk screen with a manager PIN.');
    }
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'serverBind')) {
    if (patch.serverBind !== 'auto' && patch.serverBind !== 'lan') throw new Error('Wi-Fi connections are either on or off.');
  }
  if (patch &&Object.prototype.hasOwnProperty.call(patch, 'exchangeRateKhrPerUsd')) {
    if (validExchangeRate(patch.exchangeRateKhrPerUsd) == null) {
      throw new Error('Exchange rate must be a number above 0 (riel per US dollar, e.g. 4100)');
    }
  }
}

/** HR1: config keys only the kioskMode:* channels may write. */
const KIOSK_CONFIG_KEYS = [
  'kioskMode', 'kioskOpenAtLogin', 'kioskLoginItemRegisteredVersion',
  'kioskRecoveryHash', 'kioskRecoverySalt', 'kioskRecoveryFailures', 'kioskRecoveryLockedUntil', 'kioskRecoveryLockCount',
];

/** A usable rate (finite, above 0, at most 1e9) as a number, else null. */
function validExchangeRate(value) {
  if (value === null || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 1e9 ? n : null;
}

module.exports = {
  defaultConfig,
  migrateThemePreference,
  loadConfig,
  saveConfig,
  updateConfig,
  assertKnownConfigKeys,
  assertValidConfigValues,
  validExchangeRate,
  KIOSK_CONFIG_KEYS,
  configPath,
  recoveryConfigPath,
  defaultDataDir,
  legacyDataDir,
};
