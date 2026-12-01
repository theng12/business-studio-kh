/* libuv's worker pool — sharp pipelines, every async fs call (including the
 * app-image protocol's existence check) and stream reads for hashing — is 4
 * threads unless told otherwise, and a sharp job holds its thread for the
 * whole pipeline. Four busy sharp jobs therefore stall every image the
 * Library asks for behind them. The pool is created on first use, so this
 * must be the first statement in the process: measured in Electron's main
 * process, 8 concurrent pbkdf2 jobs took 2.07x one job's time with the
 * default pool and 1.28x with this set here — the same as setting it in the
 * launch environment. 8 rather than more: it also caps how many sharp
 * pipelines (each holding a decoded photo) can run at once. An explicit
 * UV_THREADPOOL_SIZE in the environment still wins. */
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '8';

const { app, BrowserWindow, clipboard, dialog, Menu, nativeImage, net, protocol, session, shell } = require('electron');
const { installAppMenu } = require('./appMenu');
const { installTray, destroyTray } = require('./tray');
const { secondInstanceMessage, portBusyMessage } = require('./util/startupGuards');
const { createEventLog } = require('./util/eventLog');
const path = require('node:path');
const fs = require('node:fs');

// Lock the app's identity so dev and packaged builds resolve to the SAME
// userData folder. Without this, npm run dev uses the package.json `name`
// (`business-studio-kh`) while the packaged build uses `productName`
// (`Business Studio KH`) — producing two separate folders in
// ~/Library/Application Support that don't share data or config.
// Must run before app.whenReady().
app.setName('Business Studio KH');

/* A hidden test instance — `--data-dir <path>`, which the studio gate's launch check
 * passes — keeps its profile beside that folder as well, so no such run can read or
 * write the live profile or the live data folder. Must run before app.whenReady(). */
const ISOLATED_RUN = (function isolateTestInstance() {
  const i = process.argv.indexOf('--data-dir');
  const inline = process.argv.find((a) => a.startsWith('--data-dir='));
  const dir = (i !== -1 && process.argv[i + 1]) || (inline && inline.slice('--data-dir='.length));
  if (!dir) return false;
  const isolated = path.join(path.resolve(dir), '.appdata');
  fs.mkdirSync(isolated, { recursive: true });
  app.setPath('userData', isolated);
  return true;
})();

/* 0.1.120 — the app was renamed from Media Studio KH. The profile folder is
 * named after the app, so it moves with the name: config.json holds the AI key,
 * the client token and the data-folder path, and starting on an empty profile
 * would look like everything was lost. On the first launch under the new name
 * the old folder is moved into place. The user's own data folder (Pictures/…)
 * is never moved — config.json keeps pointing at whatever it already held.
 * A failed move is logged and the app still starts. */
(function adoptProfileFromOldName() {
  if (ISOLATED_RUN) return; // a test instance never moves the live profile
  try {
    const { adoptProfile } = require('./util/profileMigration');
    const result = adoptProfile({
      base: app.getPath('appData'), fromName: 'Media Studio KH', toName: 'Business Studio KH',
    });
    if (result.status !== 'nothing-to-do') logEvent(`profile:${result.status}`, `${result.from} -> ${result.to}`);
  } catch (err) {
    logEvent('profile:migrate-failed', err.message);
  }
})();

// Owner 2026-11-12: uninstall cleanup runs headlessly from the bundle itself —
// clear this app's login item, then exit without a window. The uninstall script
// calls this before it moves the bundle out of /Applications.
if (process.argv.includes('--clear-login-item')) {
  app.setLoginItemSettings({ openAtLogin: false });
  logEvent('uninstall:login-item-cleared');
  app.exit(0);
}

// Owner 2026-11-12: one copy per Mac. A second launch hands over to the copy
// already running instead of racing it for the data folder and the server port.
if (!app.requestSingleInstanceLock()) {
  logEvent('second-instance:exit', secondInstanceMessage());
  app.exit(0);
}

const {
  isPathWithinRoot,
  registerImageProtocol,
  registerClientImageProtocol,
  registerRendererProtocol,
} = require('./protocol');
const { registerIpc } = require('./ipc');
const { initDb } = require('./db');
const { loadConfig, saveConfig, legacyDataDir } = require('./config');
const aiQueueRunner = require('./ai/queueRunner');
const clientRuntime = require('./client');
// v0.15.1: shared event bus. Initialised early so queueRunner +
// IPC handlers can call broadcast() without depending on window
// readiness.
const events = require('./events');

const isDev = !app.isPackaged;

// Match the briefing's data folder name: ~/Library/Application Support/Business Studio KH/
// Set this BEFORE any path resolution so app.getPath('userData') returns the
// new location consistently. The migration below copies existing data from
// the old lowercase folder on first run.
// (app.setName() is called once, near the top of this file, positioned
// before the protocol/db/config requires so they resolve userData under the
// right name. v0.1.3 removed a second identical call that used to sit here —
// it ran after those paths were already resolved, so it was a no-op that
// only looked load-bearing.)

function migrateLegacyUserData() {
  try {
    const newUserData = app.getPath('userData');
    if (fs.existsSync(newUserData) && fs.readdirSync(newUserData).length > 0) {
      return; // Already migrated or fresh install with the new name.
    }
    const parent = path.dirname(newUserData);
    const oldUserData = path.join(parent, 'business-studio-kh');
    if (!fs.existsSync(oldUserData)) return;
    fs.mkdirSync(newUserData, { recursive: true });
    fs.cpSync(oldUserData, newUserData, { recursive: true, errorOnExist: false, force: false });
    process.stdout.write(`[migrate] copied ${oldUserData} → ${newUserData}\n`);
  } catch (err) {
    process.stderr.write(`[migrate] legacy userData failed: ${err.message}\n`);
  }
}

migrateLegacyUserData();

protocol.registerSchemesAsPrivileged([
  {
    // v0.1.59: `corsEnabled` is load-bearing, not decoration.
    //
    // The renderer's origin is `app://local`; an image lives at
    // `app-image://local/...` — a DIFFERENT origin. An <img> tag doesn't care,
    // but `fetch()` does, and Chromium refuses to even attempt a cross-origin
    // request to a scheme that is not registered as CORS-enabled:
    //
    //   Access to fetch at 'app-image://local/…' from origin 'app://local' has
    //   been blocked by CORS policy: Cross origin requests are only supported
    //   for protocol schemes: app, chrome, chrome-extension, chrome-untrusted,
    //   data, http, https.
    //
    // That killed every Image Workspace "Apply" run with Remove background on
    // (the default) — the local @imgly engine reads the source pixels with
    // fetchImageBlob() in renderer/lib/bgRemoval.js, so the run died with a
    // bare "Failed to fetch". The CSP already allowed `app-image:` in
    // connect-src; CSP and CORS are separate gates and only the first was open.
    //
    // Measured with scripts/probe-app-image-cors.js: this one privilege is the
    // whole fix. Adding an `Access-Control-Allow-Origin` header to the protocol
    // response changes nothing (Electron does not CORS-check the response of a
    // scheme registered this way), so the handler is left alone — no reason to
    // re-wrap every thumbnail's response body.
    scheme: 'app-image',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
  {
    // Production renderer is served via app://local/... so blob URLs created
    // by the page have a proper origin (blob:app://local) — required for
    // ONNX runtime's dynamic-import of WASM backends used by @imgly.
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

function userDataPath(...parts) {
  return path.join(app.getPath('userData'), ...parts);
}

function crashLogPath() {
  return userDataPath('crash.log');
}

// Bounded: rotates at 2 MB and collapses a repeated line (see util/eventLog.js).
// The old append-forever version left a 1.95 GB crash.log on this Mac.
const eventLog = createEventLog({
  filePath: crashLogPath(),
  fs,
  mirror: (line) => process.stdout.write(line),
});

function logEvent(event, detail) {
  eventLog.log(event, detail);
}

logEvent('boot', `pid=${process.pid} electron=${process.versions.electron} node=${process.versions.node}`);

// HR1: kiosk-mode events (quit blocked, kiosk left, …) go to crash.log too.
const kioskWindow = require('./kioskWindow');
kioskWindow.configureKiosk({ log: logEvent });

process.on('uncaughtException', (err) => {
  logEvent('uncaughtException', err && (err.stack || err.message));
});
process.on('unhandledRejection', (reason) => {
  logEvent('unhandledRejection', reason && (reason.stack || String(reason)));
});

/**
 * v0.26.19: turn an `app-image://local/<relpath>` URL back into the
 * absolute disk path so the right-click context menu can hand the
 * file to clipboard / Finder. Mirrors the security checks in
 * `main/protocol.js`'s handler — same allowed roots, same
 * path-traversal block — because this helper bypasses the protocol
 * fetch and reads the file directly.
 *
 * Returns the absolute path on success, throws on:
 *   - non-app-image URL (caller already checks but defensive)
 *   - absolute path injected after the scheme (path traversal)
 *   - path escaping the dataDir asset roots
 *   - file missing on disk
 */
function resolveAppImageUrl(srcUrl) {
  if (!srcUrl || !srcUrl.startsWith('app-image://local/')) {
    throw new Error('not an app-image url');
  }
  const stripped = srcUrl.replace(/^app-image:\/\/local\//, '');
  const noQuery = stripped.split('?')[0];
  const decoded = decodeURIComponent(noQuery);
  if (path.isAbsolute(decoded)) throw new Error('absolute path not allowed');

  // dataDir resolution mirrors `registerImageProtocol`'s contract.
  // We re-read it via the loaded config rather than wiring another
  // module import — keeps this helper self-contained.
  const dataDir = loadConfig().dataDir;
  const assetsRoot    = path.normalize(path.join(dataDir, 'assets'));
  const processedRoot = path.normalize(path.join(dataDir, 'processed'));
  const aiGalleryRoot = path.normalize(path.join(dataDir, 'ai-gallery'));

  let abs;
  if (decoded.startsWith('processed/') || decoded.startsWith('ai-gallery/')) {
    abs = path.join(dataDir, decoded);
  } else {
    abs = path.join(assetsRoot, decoded);
  }
  const normalized = path.normalize(abs);

  if (
    !isPathWithinRoot(assetsRoot, normalized) &&
    !isPathWithinRoot(processedRoot, normalized) &&
    !isPathWithinRoot(aiGalleryRoot, normalized)
  ) {
    throw new Error('path escapes asset roots');
  }
  if (!fs.existsSync(normalized)) {
    throw new Error('file missing on disk');
  }
  return normalized;
}

let mainWindow = null;

function createWindow() {
  /* HR1: on the shop Mac's attendance kiosk (config.json `kioskMode`), the only
   * window is the locked-down full-screen Kiosk screen — main/kioskWindow.js. */
  if (kioskWindow.isKioskMode(loadConfig())) {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    mainWindow = kioskWindow.createKioskWindow({
      preloadPath: path.join(__dirname, '..', 'preload', 'preload.js'),
      rendererUrl: isDev && devUrl ? devUrl : 'app://local/index.html',
    });
    mainWindow.on('closed', () => { mainWindow = null; });
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#f7f7f8',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // sandbox: false — required because the preload script uses CommonJS
      // `require('electron')` to bootstrap the contextBridge surface. With
      // sandbox enabled the preload runs in a stripped-down V8 isolate where
      // node-style `require` is unavailable, which breaks the entire IPC
      // bridge. nodeIntegration + contextIsolation already constrain what
      // the renderer can see, so the trade-off is acceptable.
      sandbox: false,
      webSecurity: true,
    },
  });

  // Owner 2026-11-12 / Developer: hidden runs (tests, acceptance) pass --hidden
  // (or --test-mode, the name the studio gate asks for) so the window is created
  // and driven over CDP but never shown or focused.
  const HIDDEN_RUN = process.argv.includes('--hidden') || process.argv.includes('--test-mode');
  mainWindow.once('ready-to-show', () => {
    if (HIDDEN_RUN) {
      logEvent('window:hidden-run');
      return;
    }
    mainWindow.show();
    logEvent('window:shown');
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    logEvent('render-process-gone', JSON.stringify(details));
  });

  /**
   * v0.26.19: native right-click context menu for images. Electron's
   * default is no menu at all in the renderer (a security choice —
   * web apps need to opt in to native chrome). We opt in just for
   * the image case so users can drag pixels out into Slack, Mail,
   * Photoshop, etc. without going through Export Center.
   *
   * Only fires when:
   *   - `params.mediaType === 'image'` (Electron classifies the right-
   *     clicked element as an <img> or background-image)
   *   - the srcURL is one of OUR app-image://local/ URLs. We don't
   *     offer the menu on arbitrary remote / data URLs because we
   *     can't translate those back to a stable disk path, and Copy
   *     Image on a data: URL is meaningless anyway.
   *
   * "Copy Image" uses `nativeImage.createFromPath` on the resolved
   * disk file. This puts a BITMAP on the clipboard, not the URL — so
   * Cmd+V in any app that accepts images works directly. Confirmed
   * working in Photoshop, Slack, Mail, Preview, Pages.
   *
   * "Copy Image Address" copies the on-disk absolute path (not the
   * `app-image://...` URL — that\'s renderer-only and useless in
   * Finder/Terminal). "Reveal in Finder" opens Finder with the file
   * selected, same as Cmd-clicking a download chip.
   */
  mainWindow.webContents.on('context-menu', (_e, params) => {
    if (params.mediaType !== 'image') return;
    if (!params.srcURL || !params.srcURL.startsWith('app-image://local/')) return;

    // v0.26.20: detect client mode + whether the file is locally on
    // disk. Server / standalone Macs have all three menu items; client
    // Macs (where images live on the REMOTE server and the local disk
    // has no asset tree) get just "Copy Image" because "Copy Address"
    // and "Reveal in Finder" would point to a path that doesn't exist
    // on this machine.
    //
    // Detection: prefer the explicit mode flag; fall back to a disk
    // probe via resolveAppImageUrl so a misconfigured client doesn't
    // accidentally show local-disk items. The probe also doubles as
    // the absPath lookup for the server case — one call, two answers.
    const isClient = loadConfig().mode === 'client';
    let absPath = null;
    if (!isClient) {
      try {
        absPath = resolveAppImageUrl(params.srcURL);
      } catch (err) {
        // On a server-mode machine we expect resolution to succeed.
        // If it doesn't, log + fall through with absPath=null so the
        // user still gets a working "Copy Image" via net.fetch.
        logEvent('context-menu:resolve-failed', err.message);
      }
    }

    const template = [
      {
        label: 'Copy Image',
        click: async () => {
          // v0.26.20: switched from `nativeImage.createFromPath(absPath)`
          // (server-only — fails on clients because the file isn't on
          // local disk) to `net.fetch(srcURL)`. `net.fetch` routes
          // through whichever `app-image` protocol handler is
          // registered:
          //   - server / standalone → registerImageProtocol → reads
          //     bytes from local disk
          //   - client              → registerClientImageProtocol →
          //     HTTPs to the remote server with the auth token and
          //     proxies the bytes back
          // Either way we end up with a buffer in the main process,
          // which we hand to nativeImage.createFromBuffer + clipboard.
          // One code path, both modes.
          try {
            const res = await net.fetch(params.srcURL);
            if (!res.ok) throw new Error(`fetch returned ${res.status}`);
            const buf = Buffer.from(await res.arrayBuffer());
            const img = nativeImage.createFromBuffer(buf);
            if (img.isEmpty()) {
              logEvent('context-menu:copy-image-empty', params.srcURL);
              return;
            }
            clipboard.writeImage(img);
          } catch (err) {
            logEvent('context-menu:copy-image-failed', err.message);
          }
        },
      },
    ];

    // Local-disk items only show on the server / standalone Mac. On a
    // client these would point to a path that doesn't exist on this
    // machine, which is confusing rather than helpful — the user
    // asked us to skip "Reveal in Finder" specifically.
    if (absPath) {
      template.push(
        {
          label: 'Copy Image Address',
          click: () => {
            try { clipboard.writeText(absPath); }
            catch (err) { logEvent('context-menu:copy-address-failed', err.message); }
          },
        },
        { type: 'separator' },
        {
          label: 'Reveal in Finder',
          click: () => {
            try { shell.showItemInFolder(absPath); }
            catch (err) { logEvent('context-menu:reveal-failed', err.message); }
          },
        },
      );
    }
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });

  // Any window.open() from the renderer (e.g. donation widget) lands in the
  // user's default browser. Crypto wallet extensions live there, not here.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    // 0.1.125: nothing is going to ask for a cutout with no window open.
    require('./bgRemovalWindow').teardown();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (isDev && devUrl) {
    mainWindow.loadURL(devUrl);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadURL('app://local/index.html');
  }
}

app.on('child-process-gone', (_e, details) => {
  logEvent('child-process-gone', JSON.stringify(details));
});

/**
 * On the very first launch (or any later launch where the recorded data
 * folder no longer exists), offer the user a chance to pick a custom data
 * folder. Skip → keep the default. We also detect a pre-v0.5 install via
 * its legacy ~/Library/Application Support/<name>/data/ folder and offer to
 * keep using that path so existing test data isn't orphaned.
 */
function handleFirstLaunch(config) {
  // Pick the most-data-bearing legacy folder. There are historically two
  // possible locations (see the long comment near app.setName above):
  //   ~/Library/Application Support/Business Studio KH/data/    (packaged)
  //   ~/Library/Application Support/business-studio-kh/data/    (dev, pre-fix)
  // We prefer the one with a database.sqlite, then the one most recently
  // modified, so we don't lose data the user actually cares about.
  const candidates = [
    legacyDataDir(),
    path.join(path.dirname(legacyDataDir()), '..', 'business-studio-kh', 'data'),
  ];
  const legacyPath = candidates.find((p) =>
    fs.existsSync(path.join(p, 'database.sqlite')) || fs.existsSync(path.join(p, 'assets')),
  ) || legacyDataDir();
  const legacyHasData =
    fs.existsSync(path.join(legacyPath, 'database.sqlite')) ||
    fs.existsSync(path.join(legacyPath, 'assets'));

  // If we've already prompted once AND the configured folder still exists,
  // nothing to do.
  if (config.firstLaunchHandled && fs.existsSync(config.dataDir)) {
    return config;
  }

  // Existing v0.4.x install: silently keep using the legacy path.
  if (legacyHasData && !config.firstLaunchHandled) {
    const next = { ...config, dataDir: legacyPath, firstLaunchHandled: true };
    saveConfig(next);
    logEvent('first-launch:legacy-kept', legacyPath);
    return next;
  }

  // Fresh install — ask where to put data.
  // v0.13.0: clarify that "Choose a folder" can mean either a fresh
  // folder OR an existing one — particularly useful when the user has
  // their library on iCloud Drive and is setting up a second Mac.
  const res = dialog.showMessageBoxSync({
    type: 'question',
    buttons: ['Choose a folder…', 'Use default', 'Quit'],
    defaultId: 1,
    cancelId: 2,
    title: 'Where should Business Studio KH save your images?',
    message: 'Business Studio KH stores your raw product photos, processed images, and AI generations in a single folder.',
    detail:
      `The default is:\n${config.dataDir}\n\n` +
      `You can also point at an existing data folder — for example, one on ` +
      `iCloud Drive from another Mac. The app will pick up your existing ` +
      `companies, products, and assets and continue from there.\n\n` +
      `You can change this anytime in Settings → Data folder.`,
  });
  if (res === 2) {
    app.exit(0);
    return config;
  }
  if (res === 0) {
    const pick = dialog.showOpenDialogSync({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Pick a folder for Business Studio KH data',
    });
    if (pick && pick[0]) {
      const next = { ...config, dataDir: pick[0], firstLaunchHandled: true };
      saveConfig(next);
      logEvent('first-launch:custom-folder', pick[0]);
      return next;
    }
  }
  // Use default
  const next = { ...config, firstLaunchHandled: true };
  saveConfig(next);
  logEvent('first-launch:default-folder', config.dataDir);
  return next;
}

app.whenReady().then(() => {
  logEvent('app:ready');
  // The copy already running gets the second launch: bring it forward.
  app.on('second-instance', () => {
    logEvent('second-instance:focus', secondInstanceMessage());
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  // A visible "Quit <App Name>" with ⌘Q in the application menu (kiosk mode
  // replaces this with its own PIN-guarded menu later).
  // Fleet rule 2026-11-12: a closed window can always be brought back — from
  // the application menu and from the menu-bar item — and a click rebuilds the
  // window when it is gone instead of doing nothing.
  const showMainWindow = () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return;
    }
    createWindow();
  };
  installAppMenu(showMainWindow);
  installTray({ showWindow: showMainWindow, log: logEvent });

  // Sparkle: once, after the window/menu-bar item exists. 0.1.127 starts it
  // from the hold's "listening" log below, so the shim's single 5 s hold POST
  // cannot race the startup DB work; a hold that never binds starts no check.

  // v0.15.1: initialise the event bus before anything that might
  // call broadcast() (queueRunner, IPC writes, server WS handler).
  events.init({ getMainWindow: () => mainWindow });

  // 0.1.125: the hidden window that owns the background-removal engine
  // (main/bgRemovalWindow.js). Created on first use, destroyed when idle;
  // started for every mode so its progress events can reach the main window.
  require('./bgRemovalWindow').init({ getMainWindow: () => mainWindow });

  /* Update hold (owner 2026-11-15; contract _orchestra/youtube-stack/update-hold/):
   * the installer POSTs /api/maintenance/hold on loopback before it replaces this
   * app. Started for every mode — a client or kiosk copy has work to keep too —
   * and never shows anything. A port already in use is logged and the app carries
   * on: the installer then refuses to replace a running copy rather than quit it
   * mid-job (main/updateHold.js). */
  const startSparkle = (opts) => require('./updateCheck').startUpdateCheck({ log: logEvent, ...opts });
  const onHoldLog = require('./updateCheck').createHoldStartGate({ startCheck: startSparkle });
  try {
    require('./updateHold').setLog((message) => {
      logEvent('update-hold', message);
      onHoldLog(message);
    });
    // Hidden/test runs (the shutdown fixture) may take their own port so a
    // gate can run while the owner's app holds 13181; a real launch always
    // uses the contract port, whatever the environment says.
    const hiddenRun = process.argv.includes('--hidden') || process.argv.includes('--test-mode');
    const holdPort = hiddenRun ? Number(process.env.BUSINESS_STUDIO_HOLD_PORT) : 0;
    require('./updateHold').startListener(holdPort > 0 ? { port: holdPort } : undefined);
  } catch (err) {
    logEvent('update-hold:failed', err.message);
  }

  let config = loadConfig();
  logEvent('config:loaded', `dataDir=${config.dataDir} mode=${config.mode}`);

  /* ─── Client-mode boot ─────────────────────────────────────────
   * Client Macs have no local DB and no on-disk assets — the data
   * lives on the server. We skip initDb / registerImageProtocol /
   * registerIpc and install the RPC proxy + asset passthrough
   * instead. The renderer is unchanged: `window.api.products.list(...)`
   * still works, it just hops the network.
   */
  if (config.mode === 'client') {
    registerRendererProtocol(path.join(__dirname, '..', '..', 'dist-renderer'));
    registerClientImageProtocol(() => ({
      baseUrl: clientRuntime.baseUrl,
      authHeader: clientRuntime.authHeader,
    }));
    clientRuntime.registerClientProxies(loadConfig);
    logEvent('client:ready', `server=${config.clientServerUrl || '(unset)'}`);

    // CSP override for client mode: allow connect-src to the configured
    // server URL so the renderer's fetches (if any) work. The IPC proxy
    // does the heavy lifting; renderer fetches are only used for asset
    // protocol metadata. The asset bytes themselves come back through
    // `app-image://` so the renderer's CSP doesn't need to whitelist
    // the server origin for img-src — `app-image:` already does.
    if (!isDev) {
      const serverOrigin = (() => {
        try { return new URL(config.clientServerUrl).origin; } catch { return ''; }
      })();
      session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
        // 0.1.125: the hidden background-removal window keeps its own relaxed
        // policy (main/bgRemovalWindow.js); every visible document gets the
        // tight one. See the standalone-mode header below.
        const policy = require('./bgRemovalWindow').relaxedCspFor(details.webContentsId) || (
              "default-src 'self'; " +
              "img-src 'self' app-image: data: blob:; " +
              "font-src 'self' data:; " +
              "style-src 'self' 'unsafe-inline'; " +
              // 0.1.125: background removal moved to its own hidden window,
              // so this document no longer needs 'unsafe-eval' or blob: in
              // script-src. The engine's policy lives in main/bgRemovalWindow.js.
              "script-src 'self' 'wasm-unsafe-eval'; " +
              "worker-src 'self' blob:; " +
              // v0.49.33: added `https://staticimgly.com` to the
              // client-mode CSP allow-list. Without it, bg-removal on
              // client Macs blew up on first use with "Failed to fetch
              // dynamically imported module" — @imgly tries to pull the
              // ~80 MB ONNX model from staticimgly.com and the CSP
              // dropped the request silently. Standalone mode already
              // had this whitelisted (see the headers block below);
              // client mode was missing it because the policy was
              // hand-rolled separately. Both branches now whitelist
              // the same model host. After v0.49.33 the model
              // downloads + caches the same way it does in standalone
              // mode — first run pulls ~80 MB; subsequent launches are
              // offline.
              `connect-src 'self' ${serverOrigin} https://staticimgly.com app-image: data: blob:;`
        );
        cb({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [policy],
          },
        });
      });
    }

    createWindow();
    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    });
    return;
  }

  /* ─── Standalone / server boot (DB + assets local) ─────────── */

  config = handleFirstLaunch(config);

  try {
    initDb(config.dataDir);
    logEvent('db:ready');
  } catch (err) {
    logEvent('db:error', err.stack || err.message);
  }

  /* v0.1.86: the recycle bin's retention window is enforced here, once per
   * boot — that is what makes "restorable for 30 days" true instead of a
   * promise. `deletedRetentionDays: 0` means keep everything until the user
   * clears it, and purging is skipped entirely. Best-effort: a failure must
   * never stop the app from starting. */
  try {
    const retentionDays = Number(config.deletedRetentionDays ?? 30);
    const swept = require('./deletedItems').purgeExpired({ retentionDays });
    if (swept.removed > 0) logEvent('recycle:swept', `removed=${swept.removed} kept=${swept.kept}`);
  } catch (err) {
    logEvent('recycle:sweep-failed', err.message);
  }

  /* 0.1.89: a 'discount' cost line always lowers cost now, whatever sign it
   * was stored with — but POs saved before that kept cached totals (list
   * totals, per-line landed cost) built from the old, cost-RAISING maths.
   * Recompute those POs once, flagged in app_state so it never runs again.
   * Best-effort: a failure must never stop the app from starting. */
  try {
    const dbMod = require('./db');
    if (dbMod.getAppState('po_discount_recompute_v1') !== 'done') {
      const ids = dbMod.getDb()
        .prepare(`SELECT DISTINCT po_id FROM po_cost_components WHERE lower(kind) = 'discount'`)
        .all()
        .map((r) => r.po_id);
      const pos = require('./db/purchaseOrders');
      let failed = 0;
      for (const id of ids) {
        // One PO that cannot be recomputed must not keep the whole pass (and
        // a crash.log line) coming back at every launch.
        try { pos.recomputeHeader(id); } catch (err) { failed += 1; logEvent('po:discount-recompute-po-failed', `${id}: ${err.message}`); }
      }
      dbMod.setAppState('po_discount_recompute_v1', 'done');
      if (ids.length) logEvent('po:discount-recompute', `pos=${ids.length} failed=${failed}`);
    }
  } catch (err) {
    logEvent('po:discount-recompute-failed', err.message);
  }

  registerImageProtocol(config.dataDir);
  registerRendererProtocol(path.join(__dirname, '..', '..', 'dist-renderer'));
  registerIpc({ getMainWindow: () => mainWindow });

  /* Fixed Assets A2: post the depreciation months due and check the books,
   * 60 s after start and every 12 hours. Standalone / server only. */
  try {
    require('./assetScheduler').startAssetScheduler({ log: logEvent });
  } catch (err) {
    logEvent('assets:scheduler-failed', err.message);
  }

  /* 0.1.94: weekly automatic backups while the app is open, newest 4 kept
   * (owner's decision). Standalone / server only — this is the boot path
   * that owns the data; client mode returned above. Best-effort. */
  try {
    require('./backupManager').startAutoBackupScheduler({ log: logEvent });
  } catch (err) {
    logEvent('backup:auto-scheduler-failed', err.message);
  }

  /* Fuel F1: full anomaly pass + photo-retention sweep, 30 s after start and
   * every 12 hours (missed dips only show up with time). Best-effort. */
  try {
    require('./fuelScheduler').startFuelScheduler({ log: logEvent });
  } catch (err) {
    logEvent('fuel:scheduler-failed', err.message);
  }

  /* HR1: monthly leave accrual / year-end carry-over and the 24-month
   * clock-in photo retention, 45 s after start and every 12 hours. */
  try {
    require('./hrScheduler').startHrScheduler({ log: logEvent });
  } catch (err) {
    logEvent('hr:scheduler-failed', err.message);
  }

  /* Trade Finance Phase C: record the reminders due each day; post month-end
   * interest and due fees only for a company that switched auto-post on. */
  try {
    require('./tradeScheduler').startTradeScheduler({ log: logEvent });
  } catch (err) {
    logEvent('trade:scheduler-failed', err.message);
  }

  // v0.14.2: in server mode, boot the HTTP server after IPC handlers
  // have registered themselves in the registry. Don't block app startup
  // on it — if the port is taken, log and continue (the UI will show
  // "Server not running" and let the user pick a different port).
  if (config.mode === 'server') {
    const { bootServer } = require('./server');
    bootServer({ port: config.serverPort || 13180, dataDir: config.dataDir, bind: config.serverBind })
      .then((info) => {
        logEvent('server:listening', `port=${info.port} bind=${info.bind} on=${info.bound.join(',')} addresses=${info.addresses.map((a) => a.ip).join(',')}`);
      })
      .catch((err) => {
        logEvent('server:failed', err.code === 'EADDRINUSE' ? portBusyMessage(config.serverPort || 13180) : err.message);
      });
  }

  // In packaged builds, override the renderer's CSP with a stricter header
  // that drops the dev-server escape hatches (`http://localhost:*`, `ws:`).
  // The relaxed meta-CSP in index.html still wins in dev (HMR needs the WS),
  // but in production this header takes precedence and blocks any chance of
  // accidental requests to localhost. Headers + meta combine via intersection
  // so prod is strictly tighter than dev.
  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      // 0.1.125: the hidden background-removal window (main/bgRemovalWindow.js)
      // is the one document allowed 'unsafe-eval' — its ONNX engine needs it.
      // Every other response gets the tight policy below.
      const policy = require('./bgRemovalWindow').relaxedCspFor(details.webContentsId) || (
            "default-src 'self'; " +
            "img-src 'self' app-image: data: blob:; " +
            "font-src 'self' data:; " +
            "style-src 'self' 'unsafe-inline'; " +
            // 0.1.125: was `'self' 'wasm-unsafe-eval' 'unsafe-eval' blob:` for
            // the @imgly engine that used to run in this renderer. The engine
            // now runs in its own hidden window, so this policy drops both
            // 'unsafe-eval' (JS code generation) and blob: (its WASM worker).
            "script-src 'self' 'wasm-unsafe-eval'; " +
            "worker-src 'self' blob:; " +
            // v0.49.33: dropped `https://api.remove.bg` — the paid
            // bg-removal engine was removed. The only third-party host
            // in connect-src now is staticimgly.com (for the local
            // @imgly model download).
            "connect-src 'self' https://staticimgly.com app-image: data: blob:;"
      );
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [policy],
        },
      });
    });
  }

  /* v0.1.57: Overlay Studio's font picker lists the fonts actually installed
   * on this Mac, via the Local Font Access API (`window.queryLocalFonts()`).
   * Chromium gates that behind the `local-fonts` permission, and Electron
   * auto-approves permission requests by default — but registering a handler
   * REPLACES that default, so this one keeps approving requests and simply
   * makes `local-fonts` explicit. The renderer only ever loads local content
   * (file:// in a packaged build, app:// / localhost in dev) and there is no
   * untrusted origin, so approve-all is the same posture as before. */
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
  session.defaultSession.setPermissionCheckHandler(() => true);

  // Start AI queue runner. Reads config on each tick so settings changes
  // (API keys, concurrency) take effect without restarting the app.
  aiQueueRunner.start({
    getMainWindow: () => mainWindow,
    getConfig: () => loadConfig(),
  });

  createWindow();

  app.on('activate', () => {
    // mainWindow, not getAllWindows(): the hidden background-removal window
    // (0.1.125) is not a window the user can see or open.
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  });
}).catch((err) => {
  // v0.1.3: this chain used to have no rejection handler. A throw anywhere
  // inside — a bad config.json, a native module that failed to load, a
  // port/permission error during boot — produced an unhandled rejection
  // and a permanently blank window with no window chrome, no error, and
  // nothing in the UI to explain it. The crash log had the event but the
  // user had no idea where to look.
  //
  // Surface it: log (which mirrors to stdout), then show a native dialog
  // naming the log file so the failure is actionable on a client's Mac
  // where the user can't read the terminal.
  logEvent('boot:failed', err && (err.stack || err.message || String(err)));
  const logPath = crashLogPath();
  // A hidden or unattended start must never wait for a click: the dialog
  // would sit invisible on an installer's launch, holding the
  // single-instance lock so the next launch exits silently.
  const unattended = process.argv.includes('--hidden') || process.argv.includes('--test-mode');
  try {
    if (!unattended) {
      dialog.showErrorBox(
        'Business Studio KH could not start',
        `${(err && (err.message || String(err))) || 'Unknown error'}\n\n` +
        `Details were written to:\n${logPath}\n\n` +
        'Send that file to support if this keeps happening.',
      );
    }
  } catch (_) {
    // showErrorBox is unavailable before `ready` in some Electron
    // versions; the crash log above is still the durable record.
  }
  app.exit(1);
});

let serverShutdownInProgress = false;
function quitBlocked(message) {
  logEvent('before-quit:blocked', message);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('progress:event', { id: 'quit-blocked', complete: true, error: message });
  }
}
app.on('before-quit', (event) => {
  if (event.defaultPrevented) return;
  try {
    const hold = require('./updateHold');
    const unsettled = hold.inFlightIds();
    if (unsettled.length || (hold.isPaused() && !hold.isUpdaterQuit())) {
      event.preventDefault();
      require('./kioskWindow').revokeQuit();
      quitBlocked(unsettled.length
        ? `Quit paused while work is running (${unsettled.join(', ')}). Try again when it finishes.`
        : 'Quit paused while the update is settling. Try again once the hold ends.');
      return;
    }
  } catch (err) {
    event.preventDefault();
    try { require('./kioskWindow').revokeQuit(); } catch (_) { /* remain blocked */ }
    quitBlocked(`Could not check running work; the app stayed open: ${err.message}`);
    return;
  }
  logEvent('before-quit');
  eventLog.flush();
  destroyTray();
  try { require('./bgRemovalWindow').teardown(); } catch (_) { /* nothing to free */ }
  // Owner 2026-11-12: quit must release everything — stop the server so its
  // port and sockets are freed before the process goes away.
  try {
    const server = require('./server');
    if (server.getStatus().running) {
      event.preventDefault();
      if (serverShutdownInProgress) {
        quitBlocked('The local server is still stopping. Try quitting again when it has stopped.');
        return;
      }
      serverShutdownInProgress = true;
      let timedOut = false;
      const bail = setTimeout(() => {
        timedOut = true;
        logEvent('before-quit:stop-timeout', 'the server did not stop in 5s; quit remains blocked');
        quitBlocked('The local server did not stop within 5 seconds. Try quitting again when it has stopped.');
      }, 5000);
      bail.unref?.();
      server.stopServer().then(() => {
        clearTimeout(bail);
        serverShutdownInProgress = false;
        if (!timedOut) app.quit();
      }, (err) => {
        clearTimeout(bail);
        serverShutdownInProgress = false;
        quitBlocked(`The local server could not stop: ${err.message}. Try quitting again.`);
      });
    }
  } catch (err) {
    logEvent('before-quit:stop-failed', err.message);
  }
  // Measured 2026-11-23 (lead/0.1.123/quit-wedge-probe.sh, twice 4 of 6): a quit
  // asked for while the first window is still loading is swallowed — before-quit
  // runs clean and nothing further happens, so the process outlives a 10 s kill.
  // The request never reaches the Node SIGTERM handler in the packaged app, so
  // the retry lives here: ask again on a fixed 10 s budget until the process is
  // gone. A quit the guards keep refusing runs out the budget and is named in
  // the log; the timer dies with the process, so a landed quit never retries.
  if (!event.defaultPrevented) armQuitSettleWatchdog();
});

let quitWatchdog = null;
function armQuitSettleWatchdog() {
  if (quitWatchdog) return;
  const deadline = Date.now() + 10000;
  const retry = () => {
    quitWatchdog = null;
    if (Date.now() > deadline) {
      logEvent('quit:unfinished', 'the quit did not finish in 10 s; the guards stay in charge');
      return;
    }
    logEvent('quit:re-request', 'a quit did not finish; asking again');
    app.quit();
  };
  quitWatchdog = setTimeout(retry, 500);
  quitWatchdog.unref?.();
}

// Measured 2026-11-23: in the packaged app a SIGTERM never reaches this Node
// handler (Electron's own handling requests the quit instead), so the retry
// that makes a swallowed quit land lives in the before-quit path above. This
// handler stays for the paths where it does run (the test fixtures prove it).
process.on('SIGTERM', () => {
  logEvent('sigterm', 'stop signal; requesting a normal quit');
  // A quit swallowed mid-boot never completes on its own (measured above), so
  // re-request it on a bounded retry: every request still goes through the
  // quit guards, and a quit that stays refused is named in the log instead of
  // being forced. The timer dies with the process, so an exit ends the retry.
  const deadline = Date.now() + 10000;
  const request = () => {
    if (Date.now() > deadline) { logEvent('sigterm:still-refused', 'quit stayed refused past 10 s; leaving the guards in charge'); return; }
    if (app.isReady()) app.quit();
    else void app.whenReady().then(() => app.quit());
    setTimeout(request, 300);
  };
  request();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
