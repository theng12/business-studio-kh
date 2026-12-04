import { useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button } from '../../components/ui.jsx';
import { useLocale } from '../../lib/i18n.js';
import { getModule } from '../../lib/modules.js';
import {
  BUSINESS_MODES,
  CORE_MODULE_IDS,
  NICHE_FEATURES,
  useBusinessMode,
} from '../../lib/businessModes.js';

const COST_MODE_LABELS = {
  trading: 'Trading & Landed Cost',
  manufacturing: 'Factory BOM & Yield',
  agriculture: 'Harvest Yield Cost',
  hospitality: 'Room & Service Cost',
  rental: 'Rental Rate Tiers',
};

const COST_MODE_TONES = {
  trading: 'blue',
  manufacturing: 'amber',
  agriculture: 'emerald',
  hospitality: 'rose',
  rental: 'slate',
};

/**
 * Settings → General → Business Mode & Industry Presets.
 * Lets the owner choose an industry preset (Core + Niche modules) and toggle
 * individual Niche Add-On capabilities per company.
 */
export function BusinessModePanel() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const addToast = useAppStore((s) => s.addToast);
  const [, , t] = useLocale();

  const {
    modeId,
    preset,
    enabledNiches,
    hasNiche,
    applyPreset,
    toggleNiche,
  } = useBusinessMode(activeCompanyId);

  const [syncSidebar, setSyncSidebar] = useState(true);

  const activeCompany = Array.isArray(companies)
    ? companies.find((c) => c.id === activeCompanyId)
    : null;

  function handleSelectPreset(targetMode) {
    applyPreset(targetMode.id, { syncSidebar });
    addToast(
      syncSidebar
        ? `${t('Business Mode')}: ${t(targetMode.name)} (${t('Sidebar updated')})`
        : `${t('Business Mode')}: ${t(targetMode.name)}`,
      'success',
    );
  }

  function handleToggleNiche(feature) {
    toggleNiche(feature.id, { syncSidebar });
  }

  function handleResetDefault() {
    applyPreset('general_trade', { syncSidebar });
    addToast(`${t('Business Mode')}: ${t('General Retail & Wholesale')}`, 'info');
  }

  return (
    <div className="setup-cards-stack" style={{ marginBottom: 'var(--s-5)' }}>
      <div className="setup-card">
        <div className="setup-card__head">
          <div>
            <h3 className="setup-card__title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>{t('Business Mode & Industry Preset')}</span>
              <Badge tone="blue">{t(preset.name)}</Badge>
              {activeCompany ? <Badge tone="slate">{activeCompany.name}</Badge> : null}
            </h3>
            <p className="setup-card__sub">
              {t('Keep Core business modules always ready and enable only the Niche add-ons your industry uses.')}
            </p>
          </div>
          {modeId !== 'general_trade' ? (
            <Button type="button" variant="ghost" size="sm" onClick={handleResetDefault}>
              {t('Reset to General Retail')}
            </Button>
          ) : null}
        </div>

        {/* Core Modules strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--c-bg)',
            border: '1px solid var(--c-border)',
            marginBottom: 14,
          }}
        >
          <Badge tone="emerald">{t('Core Modules')}</Badge>
          <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--c-text-muted)' }}>
            {t('Always included:')}
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {CORE_MODULE_IDS.map((id) => {
              const mod = getModule(id);
              return (
                <span
                  key={id}
                  style={{
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 500,
                    color: 'var(--c-text)',
                    background: 'var(--c-surface)',
                    border: '1px solid var(--c-border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '2px 7px',
                  }}
                >
                  {t(mod?.name || id)}
                </span>
              );
            })}
          </div>
        </div>

        {/* Preset cards grid */}
        <div
          role="group"
          aria-label={t('Business Mode & Industry Preset')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))',
            gap: 10,
            marginBottom: 14,
          }}
        >
          {BUSINESS_MODES.map((mode) => {
            const active = modeId === mode.id;
            const costLabel = COST_MODE_LABELS[mode.defaultCostMode] || mode.defaultCostMode;
            const costTone = COST_MODE_TONES[mode.defaultCostMode] || 'slate';
            const nicheCount = mode.enabledNiches.length;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPreset(mode)}
                style={{
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-lg)',
                  border: active ? '1.5px solid var(--c-brand)' : '1px solid var(--c-border)',
                  background: active ? 'var(--c-brand-soft)' : 'var(--c-surface)',
                  cursor: 'pointer',
                  transition: 'border-color 120ms ease, background 120ms ease',
                  color: 'var(--c-text)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 'var(--fs-md)', fontWeight: 600, lineHeight: 1.3 }}>
                    {t(mode.name)}
                  </span>
                  {active ? <Badge tone="emerald">{t('Active')}</Badge> : null}
                </div>
                <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--c-text-muted)', lineHeight: 1.4 }}>
                  {t(mode.tagline)}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 4 }}>
                  <Badge tone={costTone}>{t(costLabel)}</Badge>
                  <Badge tone="slate">
                    {t('Core')} + {nicheCount} {t('Niche')}
                  </Badge>
                </div>
              </button>
            );
          })}
        </div>

        {/* Sidebar sync checkbox */}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 'var(--fs-sm)',
            color: 'var(--c-text)',
            cursor: 'pointer',
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--c-bg)',
            border: '1px solid var(--c-border)',
            marginBottom: 16,
          }}
        >
          <input
            type="checkbox"
            checked={syncSidebar}
            onChange={(e) => setSyncSidebar(e.target.checked)}
          />
          <span style={{ fontWeight: 500 }}>
            {t('Also tailor sidebar modules to match this preset')}
          </span>
          <span style={{ color: 'var(--c-text-muted)', marginLeft: 'auto', fontSize: 'var(--fs-xs)' }}>
            {t('Core modules stay visible')}
          </span>
        </label>

        {/* Niche Add-On Features */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 'var(--fs-md)', fontWeight: 600, color: 'var(--c-text)' }}>
                {t('Niche Add-On Features')}
              </div>
              <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--c-text-muted)' }}>
                {t('Toggle individual industry capabilities or optional modules anytime.')}
              </div>
            </div>
            <Badge tone="slate">
              {enabledNiches.length} / {NICHE_FEATURES.length} {t('Enabled')}
            </Badge>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: 8,
            }}
          >
            {NICHE_FEATURES.map((feature) => {
              const checked = hasNiche(feature.id);
              const isSidebarModule = feature.sidebarIds.length > 0;
              return (
                <label
                  key={feature.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    border: checked ? '1px solid var(--c-border-strong)' : '1px solid var(--c-border)',
                    background: checked ? 'var(--c-bg)' : 'var(--c-surface)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleNiche(feature)}
                    style={{ marginTop: 2 }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--c-text)' }}>
                        {t(feature.name)}
                      </span>
                      <Badge tone={isSidebarModule ? 'blue' : 'amber'}>
                        {isSidebarModule ? t('Module') : t('Niche')}
                      </Badge>
                    </div>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--c-text-muted)', lineHeight: 1.4 }}>
                      {t(feature.description)}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
