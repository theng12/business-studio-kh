import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/index.js';
// v0.1.22: shared with Settings — see renderer/lib/capabilities.js.
import { hasCap } from '../lib/capabilities.js';
import { WhatsNewModal } from './WhatsNewModal.jsx';
import { hasUnseenWhatsNew, loadLastSeenVersion, saveLastSeenVersion } from '../lib/whatsNewSeen.js';
import { HOME_PAGE, RAIL_NAMED_MIN_WIDTH, SIDEBAR_COLLAPSED_KEY, SIDEBAR_PREFS_EVENT, entryPage, getPage, loadLastPages, loadSidebarCollapsed, loadSidebarPrefs, moduleOfPage, noCompanyReason, railNamed, saveSidebarPrefs, sectionKey, sectionOpen, visibleModules, visibleSections } from '../lib/modules.js';
import { IconHome, NavIcon } from './navIcons.jsx';
// 0.1.128: Settings' tab list and shared tab state — one source for the page's
// tab strip and the sidebar's Settings column.
import { settingsTabsFor, useSettingsTab } from '../modules/Settings/settingsTabs.js';

/**
 * v0.26.30: collapsible sidebar. When the user runs the app on a
 * smaller display (or just wants more room for the page content), the
 * 220px sidebar can be reduced to a ~56px icon-only rail. Saves about
 * 164px of horizontal real estate — directly fixes the header-overflow
 * complaint on narrow windows because the page actions get room to
 * breathe.
 *
 * Preference persists in localStorage so the choice survives reloads.
 * Same load-on-init / save-on-change pattern the Library uses for its
 * view toggle (v0.26.23). Falls back to expanded on any read error.
 */
function saveSidebarCollapsed(v) {
  try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, v ? 'true' : 'false'); } catch {}
  // Settings shows its own tab strip when the collapsed column cannot.
  try { globalThis.dispatchEvent?.(new Event(SIDEBAR_PREFS_EVENT)); } catch {}
}

/* 2026-10-08: the nav list moved to renderer/lib/modules.js (the module
 * registry). The sidebar now shows Home plus the pages of ONE module — the
 * module of the page on screen — and Home shows every module as a tile. */

// v0.49.51: capability helpers. `caps` is the current user's capability
// array (the server attaches it to the connection; the host is all-access).


// Derive a legacy CSS tier (viewer/photographer/editor/admin) from a
// capability set, so the existing body[data-role] CSS that hides write
// affordances (Library bulk toolbar, ProductForm × buttons, …) keeps
// working for CUSTOM roles too — they map to the closest tier.
function capsToTier(caps) {
  if (hasCap(caps, '*') || hasCap(caps, 'system.manage') || hasCap(caps, 'users.manage')) return 'admin';
  if (hasCap(caps, 'products.edit') || hasCap(caps, 'images.manage') || hasCap(caps, 'costing.manage')) return 'editor';
  if (hasCap(caps, 'images.add')) return 'photographer';
  return 'viewer';
}

const ALL_CAPS = ['*'];

/**
 * The current user's capability array, with a stable identity. In client mode
 * the server attaches it to the connection; the host Mac (standalone / server)
 * is the implicit owner → all access, as is a client whose whoami is still
 * loading (so the nav doesn't briefly hide modules a connected admin / editor
 * gets back a moment later). `useShallow` keeps the same array across the
 * connection pushes main sends on every RPC, so consumers keyed on it — the
 * App's shortcut listener, this sidebar — do not re-run per request.
 */
export function useUserCaps() {
  const appMode = useAppStore((s) => s.appMode);
  const caps = useAppStore(useShallow((s) => s.clientConnection?.user?.caps || ALL_CAPS));
  return appMode === 'client' ? caps : ALL_CAPS;
}

export function Sidebar({ onSearch }) {
  const activeModule = useAppStore((s) => s.activeModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const platform = useAppStore((s) => s.platform);
  const version = useAppStore((s) => s.appVersion);
  const isModuleAvailable = useAppStore((s) => s.isModuleAvailable);
  const addToast = useAppStore((s) => s.addToast);
  const [update, setUpdate] = useState({ state: 'not-checked' });
  async function checkUpdates() {
    setUpdate({ state: 'checking' });
    try {
      const result = await window.api.updates.check();
      if (!result || !['not-checked', 'up-to-date', 'available', 'failed'].includes(result.state) || (result.state === 'available' && !result.version)) throw new Error('Invalid update check response');
      setUpdate(result);
    } catch (error) { setUpdate({ state: 'failed', reason: error.message || 'Unknown error' }); }
  }
  useEffect(() => { checkUpdates(); }, []);
  async function openUpdater() {
    try {
      const result = await window.api.updates.openUpdater();
      if (!result?.ok) throw new Error('Could not open the updater');
    } catch (error) { addToast(error.message || 'Could not open the updater', 'error'); }
  }
  const updateLine = update.state === 'checking' ? 'Checking…'
    : update.state === 'up-to-date' ? 'Checked just now · up to date'
    : update.state === 'available' ? `Checked just now · ${update.version} is available`
    : update.state === 'failed' ? 'Update check failed'
    : 'Not checked';
  const modKey = platform === 'darwin' ? '⌘' : 'Ctrl+';
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  // 0.1.95: a dot on What's new after an update, until it is opened.
  const [whatsNewSeen, setWhatsNewSeen] = useState(() => loadLastSeenVersion());
  const whatsNewUnseen = hasUnseenWhatsNew(version, whatsNewSeen);
  function openWhatsNew() {
    setWhatsNewOpen(true);
    if (version) { saveLastSeenVersion(version); setWhatsNewSeen(version); }
  }
  // v0.26.30: collapse/expand toggle. The state lives here (not in
  // the store) because it's a pure UI preference local to the sidebar
  // component; nothing else in the app cares whether the sidebar is
  // collapsed. Persisted via localStorage helpers above.
  const [collapsed, setCollapsedRaw] = useState(loadSidebarCollapsed);
  const setCollapsed = (v) => { setCollapsedRaw(v); saveSidebarCollapsed(v); };

  // v0.45.0: effective role. Local IPC isn't role-gated, so standalone /
  // server-host renderers are admin by definition. In client mode we trust
  // the role the server attached to our connection; defaults to 'admin'
  // while whoami is still loading so the nav doesn't briefly hide modules
  // a connected admin / editor will get back a moment later.
  // v0.49.51: the current user's capability array. In client mode the
  // server attaches it to the connection; the host Mac (standalone /
  // server) is the implicit owner → all access. Default to all-access
  // while whoami is still loading so the nav doesn't briefly hide modules
  // a connected admin / editor will get back a moment later.
  const caps = useUserCaps();
  // Legacy tier for the body[data-role] CSS that hides write affordances.
  const role = capsToTier(caps);

  // Mirror the tier to <body> so module-level CSS (Library bulk toolbar,
  // ProductForm image × buttons, etc.) can hide write affordances without
  // every component having to re-derive it. Set/reset on every change so
  // a role switch (admin demotes a user mid-session) updates the UI cleanly.
  useEffect(() => {
    document.body.dataset.role = role;
    return () => { document.body.dataset.role = ''; };
  }, [role]);

  // At 800 px tall the primary nav scrolls and whole sections sit below the
  // fold. Keep the active page in view after any navigation (⌘K, a Dashboard
  // chip), and fade the bottom edge while there is more to scroll to.
  const navRef = useRef(null);
  const [navHasMore, setNavHasMore] = useState(false);
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeModule]);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    const update = () => setNavHasMore(nav.scrollHeight - nav.scrollTop - nav.clientHeight > 2);
    update();
    nav.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    ro?.observe(nav);
    return () => { nav.removeEventListener('scroll', update); ro?.disconnect(); };
  }, [collapsed, caps, activeModule]);

  // 2026-10-08 (AGENTS.md §1): the sidebar shows ONE module — the module of
  // the page on screen, derived from the page id, never stored. On Home it
  // lists the modules instead (useful in the collapsed rail too).
  const currentModule = moduleOfPage(activeModule);
  const onHome = activeModule === HOME_PAGE || !currentModule;
  const openModule = useAppStore((s) => s.openModule);
  // 0.1.128: Modules rail (Settings → General → Sidebar). Default is the rail;
  // the classic one-module list is the alternative. Display-only: a hidden
  // page still opens from ⌘K, a shortcut or a hand-off.
  const [prefs, setPrefs] = useState(loadSidebarPrefs);
  useEffect(() => {
    const refresh = () => setPrefs(loadSidebarPrefs());
    window.addEventListener(SIDEBAR_PREFS_EVENT, refresh);
    return () => window.removeEventListener(SIDEBAR_PREFS_EVENT, refresh);
  }, []);
  const rail = prefs.layout === 'rail';
  const hidden = prefs.hidden;
  // 0.1.128: icons only, or icons + module names when the window is wide
  // enough to keep the page list usable (RAIL_NAMED_MIN_WIDTH).
  const [viewport, setViewport] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const named = rail && railNamed(prefs, viewport);
  function toggleRailNames() {
    if (!prefs.railNamed && viewport < RAIL_NAMED_MIN_WIDTH) {
      addToast(`Widen the window to at least ${RAIL_NAMED_MIN_WIDTH} px to show module names`, 'info');
      return;
    }
    setPrefs(saveSidebarPrefs({ ...prefs, railNamed: !prefs.railNamed }));
  }
  // Settings is a rail item of its own; its page column lists the tabs.
  const appMode = useAppStore((s) => s.appMode);
  const [settingsTab, selectSettingsTab] = useSettingsTab();
  const settingsTabs = settingsTabsFor({
    isClient: appMode === 'client',
    caps,
    canManagePayroll: appMode !== 'client' || hasCap(caps, 'payroll.manage'),
    canManageUsers: hasCap(caps, 'users.manage'),
    canManageSystem: hasCap(caps, 'system.manage'),
  });

  function openRailModule(mod) {
    // 0.1.128: Settings is the rail's own item. Without this, a remembered
    // Settings page would make the System icon open Settings and the System
    // column (History) could never appear — History must stay reachable.
    const lastPages = mod.id === 'system' ? {} : loadLastPages();
    const page = entryPage(mod, { caps, isAvailable: isModuleAvailable, lastPages, hidden });
    if (page) setActiveModule(page);
  }
  const homeKeys = platform === 'darwin' ? '⌘⇧H' : 'Ctrl+Shift+H';
  // "Create a company first" on a first run, "Choose …" once one exists.
  const companyCount = useAppStore((s) => s.companies.length);
  const lockedReason = noCompanyReason(companyCount);

  function renderPage(item) {
    const active = activeModule === item.id;
    const disabled = !isModuleAvailable(item.id);
    return (
      <button
        key={item.id}
        type="button"
        className={`sidebar__item${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => !disabled && setActiveModule(item.id)}
        title={
          disabled
            ? lockedReason
            : item.shortcut
            ? `${item.name} (${modKey}${item.shortcut})`
            : item.name
        }
        aria-current={active ? 'page' : undefined}
        disabled={disabled}
      >
        <NavIcon name={item.icon} className="sidebar__item-icon" />
        <span>{item.name}</span>
        {item.shortcut ? (
          <span className="sidebar__item-shortcut">{modKey}{item.shortcut}</span>
        ) : null}
      </button>
    );
  }

  function renderModuleNav() {
    // 0.1.128: with Settings open, the page column lists Settings' own tabs —
    // the same list and the same state the page's tab strip uses.
    if (rail && activeModule === 'settings') {
      return (
        <div className="sidebar__section" data-module="system">
          <div className="sidebar__section-label sidebar__module-label">Settings</div>
          {settingsTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`sidebar__item${settingsTab === t.key ? ' is-active' : ''}`}
              onClick={() => selectSettingsTab(t.key)}
              aria-current={settingsTab === t.key ? 'page' : undefined}
            >
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      );
    }
    if (onHome) {
      return (
        <div className="sidebar__section">
          <div className="sidebar__section-label">Modules</div>
          {visibleModules(caps, hidden).map((mod) => {
            const disabled = !entryPage(mod, { caps, isAvailable: isModuleAvailable, hidden });
            return (
              <button
                key={mod.id}
                type="button"
                className={`sidebar__item${disabled ? ' is-disabled' : ''}`}
                data-module={mod.id}
                onClick={() => !disabled && openModule(mod.id, caps)}
                title={disabled ? lockedReason : mod.description}
                disabled={disabled}
              >
                <NavIcon name={mod.icon} className="sidebar__item-icon" />
                <span>{mod.name}</span>
              </button>
            );
          })}
        </div>
      );
    }
    const sections = visibleSections(currentModule, caps, hidden);
    return (
      <div className="sidebar__section" data-module={currentModule.id}>
        <div className="sidebar__section-label sidebar__module-label">{currentModule.name}</div>
        {sections.map((section, i) => {
          // 0.1.128: a labelled group folds away in the rail layout; the group
          // holding the page on screen always shows. Classic keeps the flat
          // static labels it was approved with.
          const key = section.label ? sectionKey(currentModule.id, section.label) : null;
          const labelled = sections.length > 1 && section.label;
          const open = !key || !rail || sectionOpen(prefs.collapsedSections, key, section.pages, activeModule);
          function toggleSection() {
            if (!key) return;
            const next = prefs.collapsedSections.includes(key)
              ? prefs.collapsedSections.filter((k) => k !== key)
              : [...prefs.collapsedSections, key];
            setPrefs(saveSidebarPrefs({ ...prefs, collapsedSections: next }));
          }
          return (
            <div key={key || i} className="sidebar__group">
              {labelled ? (
                rail ? (
                  <button
                    type="button"
                    className={`sidebar__sublabel sidebar__sublabel-btn${open ? ' is-open' : ''}`}
                    onClick={toggleSection}
                    aria-expanded={open}
                    title={`${open ? 'Hide' : 'Show'} ${section.label}`}
                  >
                    <svg className="sidebar__sublabel-chevron" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                      <path d="M3.5 2 7 5 3.5 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span>{section.label}</span>
                  </button>
                ) : (
                  <div className="sidebar__sublabel">{section.label}</div>
                )
              ) : null}
              {!open ? null : rail && labelled ? (
                <div className="sidebar__children">{section.pages.map(renderPage)}</div>
              ) : section.pages.map(renderPage)}
            </div>
          );
        })}
      </div>
    );
  }

  function renderBrand() {
    return (
      <div className="sidebar__brand">
        <div className="sidebar__brand-mark">MS</div>
        <div className="sidebar__brand-name">Business Studio KH</div>
        <div className="sidebar__brand-actions">
        {/* 0.1.128: icons only ↔ icons + module names, in the sidebar chrome
            beside the collapse control. */}
        {rail ? (
          <button
            type="button"
            className="sidebar__names-btn"
            onClick={toggleRailNames}
            aria-pressed={named}
            title={named ? 'Hide module names' : viewport >= RAIL_NAMED_MIN_WIDTH ? 'Show module names' : `Show module names (needs a window at least ${RAIL_NAMED_MIN_WIDTH} px wide)`}
            aria-label={named ? 'Hide module names' : 'Show module names'}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
        {/* v0.26.30: collapse toggle. Chevron flips direction based
            on state — points LEFT when expanded (click to collapse,
            chevron points away from content), points RIGHT when
            collapsed (click to expand, chevron points toward
            content). Always-visible in both states so the user has
            a way back regardless of collapsed-state. */}
        <button
          type="button"
          className="sidebar__collapse-btn"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={collapsed}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.5" y="2" width="13" height="12" rx="2.5" stroke="currentColor" />
            <path d="M5.5 2v12" stroke="currentColor" />
            {collapsed ? <path d="M8 8h4M10.5 5.5 13 8l-2.5 2.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M12 8H8m1.5-2.5L7 8l2.5 2.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />}
          </svg>
        </button>
        </div>
      </div>
    );
  }

  function renderRail() {
    return (
      <nav className={`rail${named ? ' is-named' : ''}`} aria-label="Modules">
        <button
          type="button"
          className={`rail__btn${onHome ? ' is-active' : ''}`}
          onClick={() => setActiveModule(HOME_PAGE)}
          title={`Home — all modules (${homeKeys})`}
          aria-label="Home — all modules"
          aria-current={onHome ? 'page' : undefined}
        >
          <IconHome className="rail__icon" />
          <span className="rail__name">Home</span>
        </button>
        <div className="rail__list">
          {visibleModules(caps, hidden).map((mod) => {
            const disabled = !entryPage(mod, { caps, isAvailable: isModuleAvailable, hidden });
            const active = currentModule?.id === mod.id && activeModule !== 'settings';
            return (
              <button
                key={mod.id}
                type="button"
                data-module={mod.id}
                className={`rail__btn${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
                onClick={() => openRailModule(mod)}
                title={disabled ? lockedReason : mod.name}
                aria-label={mod.name}
                aria-current={active ? 'page' : undefined}
                disabled={disabled}
              >
                <NavIcon name={mod.icon} className="rail__icon" />
                <span className="rail__name">{mod.name}</span>
              </button>
            );
          })}
        </div>
        {/* 0.1.128: Settings is part of the rail, set apart at the bottom. */}
        <div className="rail__footer">
          <button
            type="button"
            className={`rail__btn${activeModule === 'settings' ? ' is-active' : ''}`}
            onClick={() => setActiveModule('settings')}
            title="Settings"
            aria-label="Settings"
            aria-current={activeModule === 'settings' ? 'page' : undefined}
          >
            <NavIcon name="settings" className="rail__icon" />
            <span className="rail__name">Settings</span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <>
      <aside className={`sidebar${collapsed ? ' is-collapsed' : ''}${rail ? ' sidebar--rail' : ''}${named ? ' sidebar--rail-named' : ''}`}>
        {/* 0.1.128: in the rail layout the brand, the app name, the company
            dropdown and the collapse control sit in one header block that
            spans the rail and the page column together. Classic keeps them
            inside its single column, exactly as before. */}
        {rail ? (
          <div className="sidebar__header">
            {renderBrand()}
            <CompanySwitcher />
          </div>
        ) : null}
        {rail ? renderRail() : null}
        <div className="sidebar__panel">
        {rail ? null : renderBrand()}
        {rail ? null : <CompanySwitcher />}
        <button type="button" className="sidebar__item sidebar__search"
          onClick={onSearch} title={`Search (${modKey}K)`} aria-label={`Search (${modKey}K)`}>
          <svg className="sidebar__item-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <circle cx="7.5" cy="7.5" r="5" stroke="currentColor" strokeWidth="1.5" />
            <path d="m11.5 11.5 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span>Search</span><span className="sidebar__item-shortcut">{modKey}K</span>
        </button>

        <button
          type="button"
          className={`sidebar__item sidebar__home${onHome ? ' is-active' : ''}`}
          onClick={() => setActiveModule(HOME_PAGE)}
          title={`Home — all modules (${homeKeys})`}
          aria-current={onHome ? 'page' : undefined}
        >
          <IconHome className="sidebar__item-icon" />
          <span>Home</span><span className="sidebar__item-shortcut">{homeKeys}</span>
        </button>

        <nav ref={navRef} className={`sidebar__nav${navHasMore ? ' sidebar__nav--more' : ''}`} aria-label={onHome ? 'Modules' : `${currentModule.name} pages`}>
          {renderModuleNav()}
        </nav>
        {/* §5: Settings is one click away on every screen. In the rail layout
            it is the rail's own bottom item; the pinned row stays in Classic,
            whose approved layout it belongs to. Inside System it is already in
            the module's own list, so it is not repeated here. */}
        {!rail && currentModule?.id !== 'system' ? (
          <nav className="sidebar__nav sidebar__nav--pinned" aria-label="Settings">
            <div className="sidebar__section">
              {renderPage(getPage('settings'))}
            </div>
          </nav>
        ) : null}

        <div className="sidebar__footer">
          {/* 0.1.128: Support moved into Settings → Support (§4); the footer
              keeps the version + update line. */}
          <div className="sidebar__update-group">
            <div className="sidebar__update-controls">
              <button type="button" className="sidebar__version-pill" onClick={openWhatsNew}
                aria-label={`Business Studio KH ${version || 'version unknown'} — What's new`} title="What's new">
                <IconSparkles className="sidebar__pill-icon" />
                <span className="sidebar__pill-name">Business Studio KH</span><span className="sidebar__pill-version">{version || 'Unknown'}</span>
                {whatsNewUnseen ? <i className="sidebar__new-dot" aria-hidden="true" /> : null}
              </button>
              <button type="button" className="sidebar__update-button" onClick={checkUpdates} disabled={update.state === 'checking'} title="Check for updates" aria-label="Check for updates">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8" /><path d="M13.4 2.4v2.9h-2.9" /></svg>
              </button>
              {update.state === 'available' ? <button type="button" className="sidebar__update-button" onClick={openUpdater} title={`Update to ${update.version}`} aria-label={`Update to ${update.version}`}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.6v6.2M5.2 6.2 8 9l2.8-2.8M2.8 11.4v1.6h10.4v-1.6" /></svg>
              </button> : null}
            </div>
            <div className="sidebar__update-status" role="status" aria-live="polite"
              title={update.state === 'failed' ? (update.reason || 'Unknown error') : undefined}>
              {updateLine}
              {update.state === 'failed' ? <> · <button type="button" className="link-button" onClick={checkUpdates}>Retry</button></> : null}
            </div>
          </div>
        </div>
        </div>{/* /.sidebar__panel */}
      </aside>

      <WhatsNewModal open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
    </>
  );
}

function CompanySwitcher() {
  const companies = useAppStore((s) => s.companies);
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveCompany = useAppStore((s) => s.setActiveCompany);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  const active = companies.find((c) => c.id === activeCompanyId) ?? null;

  useEffect(() => {
    if (!open) return undefined;
    function onClick(e) {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    }
    function onKey(e) { if (e.key === 'Escape') setOpen(false); }
    window.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function handleSelect(id) {
    setOpen(false);
    setActiveCompany(id);
  }

  function handleNew() {
    setOpen(false);
    setActiveModule('company');
  }

  return (
    <div className="company-switcher" ref={wrapRef}>
      <button
        type="button"
        className="company-switcher__button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {active ? (
          <>
            <span
              className="company-switcher__swatch"
              style={{ background: active.color || '#1c1c1f' }}
            />
            <span className="company-switcher__name">{active.name}</span>
          </>
        ) : (
          <span className="company-switcher__name company-switcher__name--empty">
            No company yet
          </span>
        )}
        <svg className="company-switcher__chevron" width="10" height="6" viewBox="0 0 10 6">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? (
        <div className="company-switcher__menu" role="listbox">
          {companies.length === 0 ? (
            <div className="company-switcher__empty">No companies yet.</div>
          ) : (
            companies.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`company-switcher__option${c.id === activeCompanyId ? ' is-active' : ''}`}
                onClick={() => handleSelect(c.id)}
                role="option"
                aria-selected={c.id === activeCompanyId}
              >
                <span className="company-switcher__swatch" style={{ background: c.color || '#1c1c1f' }} />
                <span className="company-switcher__option-name">{c.name}</span>
                {c.id === activeCompanyId ? <IconCheck className="company-switcher__check" /> : null}
              </button>
            ))
          )}
          <div className="company-switcher__sep" />
          <button type="button" className="company-switcher__new" onClick={handleNew}>
            + Manage companies…
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ─── Inline SVG icons ─────────────────────────────────────────── */

/* Fuel F1 + People — inline, stroke-based, 18px like the rest (§1). */


















function IconSparkles({ className }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="M7 1.5l1.2 3.3L11.5 6l-3.3 1.2L7 10.5 5.8 7.2 2.5 6l3.3-1.2L7 1.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M11.5 10l.5 1.5L13.5 12l-1.5.5L11.5 14l-.5-1.5L9.5 12l1.5-.5L11.5 10z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}


function IconCheck({ className }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M2 6.5L4.5 9L10 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* UI pass, 2026-10: one glyph per nav entry. All 18 × 18, stroke-based,
   1.4 stroke (IconSettings draws on a 24 grid, so 1.85 there renders the
   same weight). */
