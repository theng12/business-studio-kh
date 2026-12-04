/**
 * Settings → Fuel (gated by fuel.manage): the thresholds the checks use, with
 * plain labels and their defaults; how long fuel photos are kept; the
 * vehicle / machine types (built-in and custom); and phone set-up.
 *
 * Saves are automatic (§6): each change is checked, then written after
 * 500 ms; the Save button writes the same pending changes at once.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Input, Select } from '../../components/ui.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SaveStatus } from '../../components/SaveStatus.jsx';
import { confirm } from '../../components/ConfirmModal.jsx';
import { registerCompanySwitchFlusher } from '../../lib/companySwitch.js';
import { useFuelTick } from './fuelHooks.js';
import { AssetTypeModal } from './FuelAssets.jsx';
import { FuelPhoneSetupSlot } from './PhoneSetupSlot.jsx';
import { FUEL_SETTING_GROUPS, METER_UNITS, displayToSetting, errText, fuelTypeLabel, settingToDisplay } from './fuelModel.js';

export function FuelSettingsPanel() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const tick = useFuelTick(['settings', 'assetType']);
  const [settings, setSettings] = useState(null);
  const [drafts, setDrafts] = useState({}); // key → typed text
  const [fieldErrors, setFieldErrors] = useState({});
  const [save, setSave] = useState({ state: 'idle', savedAt: null, error: null });
  const [types, setTypes] = useState([]);
  const [typeEditing, setTypeEditing] = useState(null); // null | 'new' | type
  const [sweeping, setSweeping] = useState(false);
  const [subTab, setSubTab] = useState('thresholds');
  const pending = useRef({});
  const timer = useRef(null);

  // L4: another company's thresholds must not show (or be edited) here.
  const companyRef = useRef(activeCompanyId);
  useEffect(() => {
    if (companyRef.current === activeCompanyId) return;
    companyRef.current = activeCompanyId;
    clearTimeout(timer.current);
    pending.current = {};
    setSettings(null); setTypes([]); setDrafts({}); setFieldErrors({});
    setSave({ state: 'idle', savedAt: null, error: null });
  }, [activeCompanyId]);
  useEffect(() => {
    if (!activeCompanyId) return undefined;
    let alive = true;
    Promise.all([window.api.fuel.getSettings(), window.api.fuel.listAssetTypes({ includeArchived: true })])
      .then(([s, t]) => {
        if (!alive) return;
        // Never overwrite a value still being typed or waiting to save.
        if (!Object.keys(pending.current).length) { setSettings(s); setDrafts({}); }
        setTypes(t || []);
      })
      .catch((err) => { if (alive) addToast(errText(err), 'error'); });
    return () => { alive = false; };
  }, [activeCompanyId, tick, addToast]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    setSave((s) => ({ ...s, state: 'saving' }));
    try {
      const next = await window.api.fuel.updateSettings(patch);
      setSettings(next);
      setDrafts((d) => {
        const out = { ...d };
        for (const k of Object.keys(patch)) delete out[k];
        return out;
      });
      setSave({ state: 'saved', savedAt: Date.now(), error: null });
    } catch (err) {
      pending.current = { ...patch, ...pending.current };
      setSave((s) => ({ ...s, state: 'error', error: errText(err) }));
      addToast(`Couldn't save fuel settings: ${errText(err)}`, 'error');
    }
  }, [addToast]);
  useEffect(() => () => { clearTimeout(timer.current); }, []);
  // A company switch writes waiting changes first, while they still belong to
  // the company they were typed for (the server acts on the active company).
  useEffect(() => registerCompanySwitchFlusher(flush), [flush]);
  // Leaving the tab with a change still waiting: write it now.
  useEffect(() => () => { if (Object.keys(pending.current).length) flush(); }, [flush]);

  function queue(key, value) {
    pending.current = { ...pending.current, [key]: value };
    setSave((s) => ({ ...s, state: 'dirty' }));
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }
  function change(field, text) {
    setDrafts((d) => ({ ...d, [field.key]: text }));
    const r = displayToSetting(field, text);
    setFieldErrors((e) => ({ ...e, [field.key]: r.error || null }));
    if (r.error) return;
    queue(field.key, r.value);
  }
  async function resetDefaults() {
    // L5: one click would overwrite every threshold the owner has tuned.
    const ok = await confirm({
      title: 'Reset all fuel thresholds?',
      message: 'Every threshold on this page goes back to its default for this company. Flags are checked again with the defaults.',
      confirmLabel: 'Reset to defaults',
      danger: true,
    });
    if (!ok) return;
    for (const g of FUEL_SETTING_GROUPS) for (const f of g.fields) queue(f.key, f.def);
    setDrafts({});
    setFieldErrors({});
    flush();
  }

  async function sweep() {
    setSweeping(true);
    try {
      const res = await window.api.fuel.sweepPhotoRetention();
      addToast(res?.retired ? `${res.retired} old photo${res.retired === 1 ? '' : 's'} moved to Recently deleted.` : 'No photos are old enough to move yet.', 'success');
    } catch (err) { addToast(errText(err), 'error'); }
    finally { setSweeping(false); }
  }
  async function toggleArchived(t) {
    try {
      await window.api.fuel.updateAssetType(t.id, { archived: !t.archived });
      addToast(t.archived ? `${t.name} is offered again.` : `${t.name} is hidden from new vehicles.`, 'success');
    } catch (err) { addToast(errText(err), 'error'); }
  }

  if (!activeCompanyId) {
    return (
      <div className="page">
        <PageHeader title="Fuel Setup" subtitle="Alert thresholds, vehicle types, and phone entry for this company." />
        <p className="muted">Choose a company first — each company has its own fuel settings.</p>
      </div>
    );
  }

  return (
    <div className="page fuel-settings">
      <PageHeader
        title="Fuel Setup"
        subtitle="Alert thresholds, vehicle types, and mobile fuel entry for the active company."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SaveStatus state={save.state} savedAt={save.savedAt} error={save.error} onSave={flush} />
            {subTab === 'thresholds' && settings ? (
              <Button variant="ghost" size="sm" onClick={resetDefaults}>Reset defaults</Button>
            ) : null}
            {subTab === 'types' ? (
              <Button variant="primary" size="sm" onClick={() => setTypeEditing('new')}>+ New type</Button>
            ) : null}
          </div>
        }
      />

      <div className="settings-subtabs" role="tablist">
        {[
          { key: 'thresholds', label: 'Alert Thresholds' },
          { key: 'types', label: 'Vehicle & Machine Types' },
          { key: 'phones', label: 'Phone Entry' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={subTab === t.key}
            className={`settings-subtab${subTab === t.key ? ' is-active' : ''}`}
            onClick={() => setSubTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'thresholds' && (
        !settings ? <p className="muted">Loading…</p> : (
          <div className="setup-cards-stack">
            {FUEL_SETTING_GROUPS.map((g) => (
              <div key={g.title} className="setup-card">
                <div className="setup-card__head">
                  <h3 className="setup-card__title">{g.title}</h3>
                </div>
                <div className="setup-grid-2">
                  {g.fields.map((f) => {
                    const value = drafts[f.key] ?? settingToDisplay(f, settings[f.key]);
                    const isDefault = settings[f.key] === f.def;
                    return (
                      <div key={f.key} className="setup-field">
                        <div className="setup-field__label">{f.label}</div>
                        <div className="setup-field__input-row">
                          <Input
                            aria-label={f.label}
                            className="fuel-setting-input"
                            inputMode="decimal"
                            value={value}
                            invalid={!!fieldErrors[f.key]}
                            onChange={(e) => change(f, e.target.value)}
                            onBlur={() => { if (!fieldErrors[f.key]) flush(); }}
                          />
                          <span className="muted">{f.unit}</span>
                        </div>
                        <div className="setup-field__hint">
                          {fieldErrors[f.key] ? <span className="field__error">{fieldErrors[f.key]}</span> : `Default ${settingToDisplay(f, f.def)} ${f.unit}${isDefault ? ' (in use)' : ''}`}
                        </div>
                      </div>
                    );
                  })}
                  {g.title === 'Photos and entry' ? (
                    <>
                      <div className="setup-field">
                        <div className="setup-field__label">Currency for cash fills</div>
                        <Select aria-label="Currency for cash fills" value={settings.defaultCurrency || 'KHR'} onChange={(e) => { queue('defaultCurrency', e.target.value); setSettings((s) => ({ ...s, defaultCurrency: e.target.value })); }}>
                          <option value="KHR">Riel (KHR)</option>
                          <option value="USD">US dollar (USD)</option>
                        </Select>
                        <div className="setup-field__hint">What the phone page asks for first.</div>
                      </div>
                      <div className="setup-field">
                        <div className="setup-field__label">Retire old photos</div>
                        <div>
                          <Button size="sm" onClick={sweep} disabled={sweeping}>{sweeping ? 'Checking…' : 'Move old photos now'}</Button>
                        </div>
                        <div className="setup-field__hint">Photos older than {settings.photoRetentionMonths} months move to Recently deleted.</div>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {subTab === 'types' && (
        <div className="setup-card">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Type</th><th>Meter</th><th>Usual fuel</th><th className="is-num">Most per day</th><th /><th className="is-actions" /></tr></thead>
              <tbody>
                {types.map((t) => (
                  <tr key={t.id} className={t.archived ? 'is-muted' : ''}>
                    <td><strong>{t.name}</strong>{t.nameKm ? <span className="muted"> · {t.nameKm}</span> : null}</td>
                    <td>{METER_UNITS.find((m) => m.value === t.meterUnit)?.label || t.meterUnit}</td>
                    <td>{fuelTypeLabel(t.defaultFuel)}</td>
                    <td className="is-num">{t.maxPerDay ?? '—'}</td>
                    <td>{t.isBuiltin ? <Badge tone="slate">Built-in</Badge> : <Badge tone="blue">Custom</Badge>}{t.archived ? <> <Badge tone="slate">Hidden</Badge></> : null}</td>
                    <td className="is-actions">
                      {!t.isBuiltin ? <Button size="sm" variant="ghost" onClick={() => setTypeEditing(t)}>Edit…</Button> : null}
                      <Button size="sm" variant="ghost" onClick={() => toggleArchived(t)}>{t.archived ? 'Show again' : 'Hide'}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'phones' && (
        <div className="setup-card">
          <FuelPhoneSetupSlot />
        </div>
      )}

      <AssetTypeModal open={typeEditing !== null} type={typeEditing === 'new' ? null : typeEditing} onClose={() => setTypeEditing(null)} />
    </div>
  );
}
