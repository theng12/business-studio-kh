import { useEffect, useState } from 'react';
import { Button } from '../../components/ui.jsx';
import {
  SIDEBAR_PREFS_EVENT, loadSidebarPrefs, saveSidebarPrefs, toggleHiddenId, visibleModules, visibleSections,
} from '../../lib/modules.js';

/**
 * Settings → General → Sidebar.
 * Full-width stacked layout for the module visibility grid so there is no
 * wasted left column, plus a clean Layout toggle and inline Reset button.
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
  const modules = visibleModules(caps);

  return (
    <>
      <div className="setting-row">
        <div className="setting-row__label">
          <div className="setting-row__title">Navigation layout</div>
          <div className="setting-row__hint">Modules rail shows a slim module bar on the left with that module&apos;s pages beside it. Classic list shows a single column.</div>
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

      <div className="setting-row setting-row--stacked">
        <div className="setting-row__head-flex">
          <div className="setting-row__label">
            <div className="setting-row__title">Visible modules &amp; pages</div>
            <div className="setting-row__hint">Untick anything you don&apos;t use to declutter the sidebar. Hidden pages remain accessible via Search, shortcuts, and links.</div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => update({ ...prefs, hidden: [] })}
            disabled={prefs.hidden.length === 0}
          >Reset to show all</Button>
        </div>
        <div className="sidebar-prefs sidebar-prefs--grid">
          {modules.map((mod) => {
            const moduleHidden = prefs.hidden.includes(mod.id);
            return (
              <div key={mod.id} className="sidebar-prefs__module">
                <label className="sidebar-prefs__row sidebar-prefs__row--head">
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
    </>
  );
}
