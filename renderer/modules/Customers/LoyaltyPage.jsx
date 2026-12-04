import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, Input, Select } from '../../components/ui.jsx';
import { CustomerPicker } from '../../components/EntityPickers.jsx';
import { formatDate } from '../../lib/format.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import {
  DEFAULT_LOYALTY_TIERS,
  DEFAULT_SPEND_RULES,
  computeLoyaltyEarned,
  normalizeSpendRules,
  normalizeTiers,
  resolveCustomerTier,
} from '../../lib/loyaltyMath.js';

function fmtNum(n) {
  return (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

const LOYALTY_TABS = [
  ['program', 'Program & Expiry'],
  ['tiers', 'Membership Tiers'],
  ['rules', 'Spend Multipliers'],
  ['ledger', 'Adjust & Ledger'],
];

const STACK_MODES = [
  { id: 'multiply', label: 'Multiply Together', hint: 'e.g. Gold 1.5× and Spend 1.3× → 1.95× total' },
  { id: 'highest', label: 'Use Highest Only', hint: 'e.g. Gold 1.5× vs Spend 1.3× → 1.50× total' },
  { id: 'add_bonus', label: 'Add Bonuses', hint: 'e.g. 1 + 0.5 + 0.3 → 1.80× total' },
];

export function CustomerLoyalty() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [tab, setTab] = useState('program');
  const [settings, setSettings] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [saving, setSaving] = useState(false);

  // Manual adjustment state
  const [pickCustId, setPickCustId] = useState('');
  const [delta, setDelta] = useState('100');
  const [reason, setReason] = useState('Manual points adjustment');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Simulator state
  const [simAmount, setSimAmount] = useState('1200');
  const [simTierId, setSimTierId] = useState('gold');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [s, c, l] = await Promise.all([
      window.api.customers.getLoyaltySettings(activeCompanyId).catch(() => null),
      window.api.customers.list(activeCompanyId, {}).catch(() => []),
      window.api.customers.listLoyaltyLedger(activeCompanyId).catch(() => []),
    ]);
    if (s) {
      setSettings({
        ...s,
        tiers: normalizeTiers(s.tiers),
        spendRules: s.spendRules ? normalizeSpendRules(s.spendRules) : DEFAULT_SPEND_RULES,
      });
    }
    setCustomers(Array.isArray(c) ? c : []);
    setLedger(Array.isArray(l) ? l : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  const tiers = useMemo(
    () => normalizeTiers(settings?.tiers || DEFAULT_LOYALTY_TIERS),
    [settings?.tiers],
  );
  const spendRules = useMemo(
    () => (Array.isArray(settings?.spendRules) ? settings.spendRules : DEFAULT_SPEND_RULES),
    [settings?.spendRules],
  );

  // Live customer count per tier
  const tierCounts = useMemo(() => {
    const counts = new Map();
    for (const t of tiers) counts.set(t.id, 0);
    for (const c of customers) {
      const matched = resolveCustomerTier(c.loyaltyPoints || 0, tiers);
      if (matched) counts.set(matched.id, (counts.get(matched.id) || 0) + 1);
    }
    return counts;
  }, [customers, tiers]);

  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return ledger;
    return ledger.filter((l) => (
      String(l.customerName || '').toLowerCase().includes(q)
      || String(l.reason || '').toLowerCase().includes(q)
      || String(l.refNumber || '').toLowerCase().includes(q)
    ));
  }, [ledger, ledgerSearch]);

  const simResult = useMemo(() => {
    const chosenTier = tiers.find((t) => t.id === simTierId) || tiers[0];
    return computeLoyaltyEarned({
      invoiceTotalUsd: Number(simAmount) || 0,
      currentPoints: chosenTier?.minPoints ?? 0,
      settings: settings || {},
    });
  }, [simAmount, simTierId, tiers, settings]);

  async function saveSettings() {
    if (!settings || saving) return;
    setSaving(true);
    try {
      const normalizedTiers = normalizeTiers(settings.tiers);
      const normalizedRules = normalizeSpendRules(settings.spendRules);
      await window.api.customers.saveLoyaltySettings({
        ...settings,
        tiers: normalizedTiers,
        spendRules: normalizedRules,
        companyId: activeCompanyId,
      });
      addToast('Loyalty program settings saved', 'success');
      await load();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function submitAdjustment() {
    if (!pickCustId) { addToast('Select a customer', 'error'); return; }
    try {
      await window.api.customers.adjustLoyalty({
        companyId: activeCompanyId,
        customerId: pickCustId,
        pointsDelta: Number(delta) || 0,
        reason,
      });
      addToast('Loyalty points updated', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  function updateTier(idx, patch) {
    setSettings((prev) => {
      const list = Array.isArray(prev?.tiers) ? prev.tiers : DEFAULT_LOYALTY_TIERS;
      return {
        ...prev,
        tiers: list.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
      };
    });
  }

  function addTier() {
    setSettings((prev) => {
      const list = Array.isArray(prev?.tiers) ? prev.tiers : DEFAULT_LOYALTY_TIERS;
      const last = list[list.length - 1];
      const nextMin = (Number(last?.minPoints) || 0) + 2500;
      const nextMult = Math.round(((Number(last?.multiplier) || 1) + 0.5) * 10) / 10;
      return {
        ...prev,
        tiers: [
          ...list,
          {
            id: `tier_${Date.now()}`,
            name: `Tier ${list.length + 1}`,
            minPoints: nextMin,
            multiplier: nextMult,
            color: '#0f766e',
            perks: '',
          },
        ],
      };
    });
  }

  function removeTier(idx) {
    setSettings((prev) => {
      const list = Array.isArray(prev?.tiers) ? prev.tiers : [];
      if (list.length <= 1) return prev;
      return { ...prev, tiers: list.filter((_, i) => i !== idx) };
    });
  }

  function updateSpendRule(idx, patch) {
    setSettings((prev) => {
      const list = Array.isArray(prev?.spendRules) ? prev.spendRules : [];
      return {
        ...prev,
        spendRules: list.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      };
    });
  }

  function addSpendRule() {
    setSettings((prev) => {
      const list = Array.isArray(prev?.spendRules) ? prev.spendRules : [];
      const lastAmt = list.length > 0 ? (Number(list[list.length - 1].minAmountUsd) || 500) : 0;
      const nextAmt = lastAmt + 500;
      const lastMult = list.length > 0 ? (Number(list[list.length - 1].multiplier) || 1.2) : 1.1;
      const nextMult = Math.round((lastMult + 0.1) * 100) / 100;
      return {
        ...prev,
        spendRules: [
          ...list,
          {
            id: `spend_${Date.now()}`,
            minAmountUsd: nextAmt,
            multiplier: nextMult,
            label: `Invoice $${nextAmt.toLocaleString()}+`,
          },
        ],
      };
    });
  }

  function removeSpendRule(idx) {
    setSettings((prev) => {
      const list = Array.isArray(prev?.spendRules) ? prev.spendRules : [];
      return { ...prev, spendRules: list.filter((_, i) => i !== idx) };
    });
  }

  if (!activeCompanyId) {
    return (
      <div className="page">
        <PageHeader title="Loyalty & Points" />
        <NoCompanyState purpose="configure loyalty" />
      </div>
    );
  }

  const rawTiers = Array.isArray(settings?.tiers) ? settings.tiers : DEFAULT_LOYALTY_TIERS;

  return (
    <div className="page">
      <PageHeader
        title="Loyalty & Points"
        subtitle="Configure award timing, membership tiers, conditional spend multipliers, and point expiry."
        actions={(
          <Button variant="primary" onClick={saveSettings} disabled={!settings || saving}>
            {saving ? 'Saving…' : 'Save Loyalty Settings'}
          </Button>
        )}
      />

      <div className="product-editor__tabs" role="tablist" aria-label="Loyalty settings tabs" style={{ marginBottom: 16 }}>
        {LOYALTY_TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`product-editor__tab${tab === key ? ' is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
            {key === 'tiers' ? <span className="product-editor__tab-count">{tiers.length}</span> : null}
            {key === 'rules' ? <span className="product-editor__tab-count">{spendRules.length}</span> : null}
          </button>
        ))}
      </div>

      {!settings ? null : (
        <>
          {/* ── Tab 1: Program & Expiry ───────────────────────────────── */}
          {tab === 'program' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <section className="setup-card">
                <h2 className="section-title" style={{ marginTop: 0 }}>Program Rules &amp; Award Timing</h2>

                <div className="setting-row">
                  <div className="setting-row__label">
                    <div className="setting-row__title">Loyalty Program Status</div>
                    <div className="setting-row__hint">Turn automatic loyalty point earning and invoice rewards on or off for this company.</div>
                  </div>
                  <div className="setting-row__control">
                    <div className="segments">
                      <button type="button" className={`segment${settings.enabled ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, enabled: true })}>Enabled</button>
                      <button type="button" className={`segment${!settings.enabled ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, enabled: false })}>Disabled</button>
                    </div>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-row__label">
                    <div className="setting-row__title">When Points Are Awarded</div>
                    <div className="setting-row__hint">Choose whether customers receive points only after full payment, or immediately when the invoice is issued.</div>
                  </div>
                  <div className="setting-row__control">
                    <div className="segments">
                      <button
                        type="button"
                        className={`segment${settings.awardTiming !== 'on_invoice' ? ' is-active' : ''}`}
                        onClick={() => setSettings({ ...settings, awardTiming: 'on_paid' })}
                      >
                        After Full Payment (Paid)
                      </button>
                      <button
                        type="button"
                        className={`segment${settings.awardTiming === 'on_invoice' ? ' is-active' : ''}`}
                        onClick={() => setSettings({ ...settings, awardTiming: 'on_invoice' })}
                      >
                        Immediately on Invoice
                      </button>
                    </div>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-row__label">
                    <div className="setting-row__title">Show Loyalty Box on Invoices</div>
                    <div className="setting-row__hint">Print customer tier, points earned on the invoice, current balance, and expiry on printed/PDF invoices (can also be placed in Invoice &amp; Doc Designer).</div>
                  </div>
                  <div className="setting-row__control">
                    <div className="segments">
                      <button type="button" className={`segment${settings.showOnInvoice !== false ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, showOnInvoice: true })}>Show on Invoice</button>
                      <button type="button" className={`segment${settings.showOnInvoice === false ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, showOnInvoice: false })}>Hide</button>
                    </div>
                  </div>
                </div>

                <div className="form-grid" style={{ marginTop: 14 }}>
                  <label className="field">
                    <span className="field__label">Base earn rate (points per $1 spent)</span>
                    <Input
                      type="number"
                      step="0.1"
                      min="0"
                      value={settings.pointsPerUsd}
                      onChange={(e) => setSettings({ ...settings, pointsPerUsd: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Redeem value ($ discount per point)</span>
                    <Input
                      type="number"
                      step="0.005"
                      min="0"
                      value={settings.usdPerPoint}
                      onChange={(e) => setSettings({ ...settings, usdPerPoint: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Minimum points to redeem</span>
                    <Input
                      type="number"
                      min="0"
                      value={settings.minRedeemPoints}
                      onChange={(e) => setSettings({ ...settings, minRedeemPoints: Number(e.target.value) || 0 })}
                    />
                  </label>
                </div>
              </section>

              <section className="setup-card">
                <h2 className="section-title" style={{ marginTop: 0 }}>Points Expiry Rules</h2>

                <div className="setting-row">
                  <div className="setting-row__label">
                    <div className="setting-row__title">Enable Point Expiry</div>
                    <div className="setting-row__hint">Automatically expire unused customer points after N days of inactivity.</div>
                  </div>
                  <div className="setting-row__control">
                    <div className="segments">
                      <button type="button" className={`segment${settings.expiryEnabled ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, expiryEnabled: true })}>Expire After N Days</button>
                      <button type="button" className={`segment${!settings.expiryEnabled ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, expiryEnabled: false })}>Never Expire</button>
                    </div>
                  </div>
                </div>

                {settings.expiryEnabled ? (
                  <>
                    <div className="setting-row">
                      <div className="setting-row__label">
                        <div className="setting-row__title">Expiry Period (Days)</div>
                        <div className="setting-row__hint">Number of days before points expire (e.g. 180 or 365 days).</div>
                      </div>
                      <div className="setting-row__control" style={{ width: 160 }}>
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          value={settings.expiryDays ?? 365}
                          onChange={(e) => setSettings({ ...settings, expiryDays: Math.max(1, Number(e.target.value) || 1) })}
                        />
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="setting-row__label">
                        <div className="setting-row__title">Renew Expiry When New Points Are Earned</div>
                        <div className="setting-row__hint">When enabled, every new qualifying purchase resets the expiry clock by {settings.expiryDays ?? 365} days for all existing points.</div>
                      </div>
                      <div className="setting-row__control">
                        <div className="segments">
                          <button type="button" className={`segment${settings.renewExpiryOnEarn !== false ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, renewExpiryOnEarn: true })}>Yes — Renew on Earn</button>
                          <button type="button" className={`segment${settings.renewExpiryOnEarn === false ? ' is-active' : ''}`} onClick={() => setSettings({ ...settings, renewExpiryOnEarn: false })}>No — Keep Original Date</button>
                        </div>
                      </div>
                    </div>
                  </>
                ) : null}
              </section>
            </div>
          ) : null}

          {/* ── Tab 2: Membership Tiers ──────────────────────────────── */}
          {tab === 'tiers' ? (
            <section className="setup-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h2 className="section-title" style={{ margin: 0 }}>Membership Tiers &amp; Multipliers</h2>
                  <p className="setting-row__hint" style={{ margin: '4px 0 0' }}>
                    Customers automatically qualify for the highest tier whose minimum points threshold they meet. Each tier can boost their points earning rate.
                  </p>
                </div>
                <Button variant="secondary" onClick={addTier}>+ Add Tier</Button>
              </div>

              <div className="lib-table-wrap">
                <table className="lib-table">
                  <thead>
                    <tr>
                      <th style={{ width: 52 }}>Color</th>
                      <th style={{ width: 150 }}>Tier Name</th>
                      <th style={{ width: 130 }}>Min Points</th>
                      <th style={{ width: 130 }}>Multiplier (×)</th>
                      <th>Perks / Description</th>
                      <th style={{ width: 95 }}>Members</th>
                      <th style={{ width: 48 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rawTiers.map((t, idx) => (
                      <tr key={t.id || idx}>
                        <td>
                          <input
                            type="color"
                            value={t.color || '#475569'}
                            onChange={(e) => updateTier(idx, { color: e.target.value })}
                            aria-label={`Color for ${t.name}`}
                            style={{ width: 32, height: 28, border: '1px solid var(--c-border)', borderRadius: 6, padding: 2, background: 'transparent', cursor: 'pointer' }}
                          />
                        </td>
                        <td>
                          <Input
                            value={t.name}
                            onChange={(e) => updateTier(idx, { name: e.target.value })}
                            placeholder="e.g. Gold"
                          />
                        </td>
                        <td>
                          <Input
                            type="number"
                            min="0"
                            step="50"
                            value={t.minPoints}
                            onChange={(e) => updateTier(idx, { minPoints: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </td>
                        <td>
                          <Input
                            type="number"
                            min="0.1"
                            step="0.1"
                            value={t.multiplier}
                            onChange={(e) => updateTier(idx, { multiplier: Math.max(0.1, Number(e.target.value) || 1) })}
                          />
                        </td>
                        <td>
                          <Input
                            value={t.perks || ''}
                            onChange={(e) => updateTier(idx, { perks: e.target.value })}
                            placeholder="Optional member perks note"
                          />
                        </td>
                        <td>
                          <Badge tone="neutral">{tierCounts.get(t.id) || 0}</Badge>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={rawTiers.length <= 1}
                            onClick={() => removeTier(idx)}
                            title="Remove tier"
                            aria-label={`Remove ${t.name}`}
                          >
                            ×
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* ── Tab 3: Spend Multipliers ─────────────────────────────── */}
          {tab === 'rules' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <section className="setup-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 className="section-title" style={{ margin: 0 }}>Conditional Invoice Spend Multipliers</h2>
                    <p className="setting-row__hint" style={{ margin: '4px 0 0' }}>
                      Reward bigger orders with bonus multipliers — e.g. $500+ → 1.2×, $1,000+ → 1.3×. The highest matching spend rule applies to each invoice.
                    </p>
                  </div>
                  <Button variant="secondary" onClick={addSpendRule}>+ Add Condition</Button>
                </div>

                <div className="setting-row" style={{ marginBottom: 12 }}>
                  <div className="setting-row__label">
                    <div className="setting-row__title">When Both Tier &amp; Spend Rule Match</div>
                    <div className="setting-row__hint">
                      {STACK_MODES.find((m) => m.id === (settings.multiplierStackMode || 'multiply'))?.hint}
                    </div>
                  </div>
                  <div className="setting-row__control">
                    <div className="segments">
                      {STACK_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`segment${(settings.multiplierStackMode || 'multiply') === m.id ? ' is-active' : ''}`}
                          onClick={() => setSettings({ ...settings, multiplierStackMode: m.id })}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {spendRules.length === 0 ? (
                  <p className="muted" style={{ fontSize: 13 }}>No spend multiplier rules configured. Click + Add Condition above to create one.</p>
                ) : (
                  <div className="lib-table-wrap">
                    <table className="lib-table">
                      <thead>
                        <tr>
                          <th style={{ width: 180 }}>Min Invoice Total ($)</th>
                          <th style={{ width: 150 }}>Earn Multiplier (×)</th>
                          <th>Rule Label (shown in ledger &amp; previews)</th>
                          <th style={{ width: 48 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {spendRules.map((rule, idx) => (
                          <tr key={rule.id || idx}>
                            <td>
                              <Input
                                type="number"
                                min="1"
                                step="50"
                                value={rule.minAmountUsd}
                                onChange={(e) => updateSpendRule(idx, { minAmountUsd: Math.max(0, Number(e.target.value) || 0) })}
                              />
                            </td>
                            <td>
                              <Input
                                type="number"
                                min="0.1"
                                step="0.05"
                                value={rule.multiplier}
                                onChange={(e) => updateSpendRule(idx, { multiplier: Math.max(0.1, Number(e.target.value) || 1) })}
                              />
                            </td>
                            <td>
                              <Input
                                value={rule.label || ''}
                                onChange={(e) => updateSpendRule(idx, { label: e.target.value })}
                                placeholder="e.g. Invoice $500+"
                              />
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => removeSpendRule(idx)}
                                title="Remove condition"
                                aria-label="Remove condition"
                              >
                                ×
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="setup-card">
                <h2 className="section-title" style={{ marginTop: 0 }}>Live Points Preview Calculator</h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
                  <label className="field" style={{ width: 200 }}>
                    <span className="field__label">Customer Tier</span>
                    <Select value={simTierId} onChange={(e) => setSimTierId(e.target.value)}>
                      {tiers.map((t) => (
                        <option key={t.id} value={t.id}>{t.name} ({t.multiplier}×)</option>
                      ))}
                    </Select>
                  </label>
                  <label className="field" style={{ width: 180 }}>
                    <span className="field__label">Invoice Total ($)</span>
                    <Input type="number" min="0" step="50" value={simAmount} onChange={(e) => setSimAmount(e.target.value)} />
                  </label>
                  <div style={{ flex: 1, minWidth: 260, padding: '10px 14px', borderRadius: 8, background: 'var(--c-surface-alt, rgba(148,163,184,0.08))', border: '1px solid var(--c-border)' }}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Base: <strong>{fmtNum(simResult.basePoints)} pts</strong> · Tier: <strong>{simResult.tierMultiplier}×</strong> · Spend Rule: <strong>{simResult.spendRule ? `${simResult.spendRule.label} (${simResult.spendMultiplier}×)` : 'None (1×)'}</strong>
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                      Earns +{fmtNum(simResult.earnedPoints)} pts <span className="muted" style={{ fontSize: 13, fontWeight: 500 }}>({simResult.effectiveMultiplier}× total)</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          ) : null}

          {/* ── Tab 4: Adjust & Ledger ───────────────────────────────── */}
          {tab === 'ledger' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <section className="setup-card">
                <h2 className="section-title" style={{ marginTop: 0 }}>Adjust Customer Points</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) 120px minmax(0, 1.4fr) auto', gap: 10, alignItems: 'end' }}>
                  <label className="field">
                    <span className="field__label">Customer</span>
                    <CustomerPicker
                      companyId={activeCompanyId}
                      value={pickCustId}
                      onSelect={(c) => setPickCustId(c?.id || '')}
                      emptyLabel="Select customer…"
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Points (+ / −)</span>
                    <Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field__label">Reason</span>
                    <Input value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <Button variant="primary" onClick={submitAdjustment}>Apply</Button>
                </div>
              </section>

              <section className="setup-card" style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--c-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <h2 className="section-title" style={{ margin: 0 }}>Points Ledger ({filteredLedger.length})</h2>
                  <div style={{ width: 240 }}>
                    <Input
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder="Filter by customer, ref, or reason…"
                      aria-label="Filter points ledger"
                    />
                  </div>
                </div>
                {filteredLedger.length === 0 ? (
                  <p className="muted" style={{ padding: 16, margin: 0 }}>No loyalty transactions yet.</p>
                ) : (
                  <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                        <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                        <th style={{ textAlign: 'left', padding: '10px 14px' }}>Ref #</th>
                        <th style={{ textAlign: 'left', padding: '10px 14px' }}>Reason</th>
                        <th style={{ textAlign: 'left', padding: '10px 14px' }}>Expires</th>
                        <th style={{ textAlign: 'right', padding: '10px 14px' }}>Points</th>
                        <th style={{ textAlign: 'right', padding: '10px 14px' }}>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLedger.map((l) => {
                        const cust = customerById.get(l.customerId);
                        const tier = cust ? resolveCustomerTier(cust.loyaltyPoints, tiers) : null;
                        return (
                          <tr key={l.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                            <td style={{ padding: '10px 14px' }}>{formatDate(l.createdAt)}</td>
                            <td style={{ padding: '10px 14px', fontWeight: 500 }}>
                              <span>{l.customerName}</span>
                              {tier ? (
                                <span
                                  style={{
                                    marginLeft: 6,
                                    fontSize: 10,
                                    fontWeight: 600,
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                    background: 'var(--c-surface-alt, rgba(148,163,184,0.16))',
                                    color: tier.color || 'inherit',
                                  }}
                                >
                                  {tier.name}
                                </span>
                              ) : null}
                            </td>
                            <td style={{ padding: '10px 14px' }} className="muted">{l.refNumber || '—'}</td>
                            <td style={{ padding: '10px 14px' }}>{l.reason || '—'}</td>
                            <td style={{ padding: '10px 14px' }} className="muted">
                              {l.expiresAt ? formatDate(l.expiresAt) : '—'}
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600, color: l.pointsDelta >= 0 ? '#059669' : '#dc2626' }}>
                              {l.pointsDelta >= 0 ? `+${fmtNum(l.pointsDelta)}` : fmtNum(l.pointsDelta)}
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>{fmtNum(l.balanceAfter)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
