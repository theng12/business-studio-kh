import { useEffect, useState } from 'react';
import { Button } from '../../components/ui.jsx';
import {
  SIDEBAR_PREFS_EVENT, loadSidebarPrefs, saveSidebarPrefs, toggleHiddenId, visibleModules, visibleSections,
} from '../../lib/modules.js';

/**
 * 0.1.128: Settings → General → Sidebar. Picks the layout (Modules rail is the
 * default; Classic list is the app's old single list) and which modules and
 * pages the sidebar lists. Display-only — a hidden page still opens from ⌘K,
 * a shortcut or a hand-off. Saved through the same localStorage helpers the
 * Sidebar reads, which lives in this app's userData and survives an update.
 */
export function SidebarSettings({ caps = ['*'] }) {
  const [prefs, setPrefs] = useState(loadSidebarPrefs);
  useEffect(() => {
    const refresh = () => setPrefs(loadSidebarPrefs());
    window.addEventListener(SIDEBAR_PREFS_EVENT, refresh);
    return () => window.removeEventListener(SIDEBAR_PREFS_EVENT, refresh);
  }, []);
  function update(next) { setPrefs(saveSidebarPrefs(next)); }
  const hide = (id) => update({ ...prefs, hidden: toggleHiddenId(id, prefs.hidden) });
  // Caps-visible modules, ignoring the display preference, so an unticked
  // module can be ticked again.
  const modules = visibleModules(caps);

  return (
    <>
      <div className="setting-row">
        <div className="setting-row__label">
          <div className="setting-row__title">Layout</div>
          <div className="setting-row__hint">Modules rail puts a column of module icons on the left and that module's pages beside it. Classic list is the single list the app showed before.</div>
        </div>
        <div className="setting-row__control">
          <div className="segments" role="group" aria-label="Sidebar layout">
            <button
              type="button"
              className={`segment${prefs.layout === 'rail' ? ' is-active' : ''}`}
              onClick={() => update({ ...prefs, layout: 'rail' })}
              aria-pressed={prefs.layout === 'rail'}
            >Modules rail</button>
            <button
              type="button"
              className={`segment${prefs.layout === 'classic' ? ' is-active' : ''}`}
              onClick={() => update({ ...prefs, layout: 'classic' })}
              aria-pressed={prefs.layout === 'classic'}
            >Classic list</button>
          </div>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row__label">
          <div className="setting-row__title">Show in the sidebar</div>
          <div className="setting-row__hint">Untick anything you don't want listed. Hidden pages still open from Search (⌘K), shortcuts and links.</div>
        </div>
        <div className="setting-row__control">
          <div className="sidebar-prefs">
            {modules.map((mod) => {
              const moduleHidden = prefs.hidden.includes(mod.id);
              return (
                <div key={mod.id} className="sidebar-prefs__module">
                  <label className="sidebar-prefs__row">
                    <input type="checkbox" checked={!moduleHidden} onChange={() => hide(mod.id)} />
                    <span>{mod.name}</span>
                  </label>
                  {moduleHidden ? null : (
                    <div className="sidebar-prefs__pages">
                      {visibleSections(mod, caps).flatMap((s) => s.pages).map((page) => (
                        <label key={page.id} className="sidebar-prefs__row sidebar-prefs__row--page">
                          <input type="checkbox" checked={!prefs.hidden.includes(page.id)} onChange={() => hide(page.id)} />
                          <span>{page.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row__label">
          <div className="setting-row__title">Reset</div>
          <div className="setting-row__hint">Puts every module and page back in the sidebar.</div>
        </div>
        <div className="setting-row__control">
          <Button
            variant="ghost"
            onClick={() => update({ ...prefs, hidden: [] })}
            disabled={prefs.hidden.length === 0}
          >Reset to show everything</Button>
        </div>
      </div>
    </>
  );
}
