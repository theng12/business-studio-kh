import { useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { useUserCaps } from '../../components/Sidebar.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState } from '../../components/ui.jsx';
import { NavIcon } from '../../components/navIcons.jsx';
import { appImageSrc } from '../../lib/imageUrl.js';
import { timeAgo } from '../../lib/format.js';
import { DEFAULT_FILTERS } from '../../store/productsDefaults.js';
import { clearBadgeCache, entryPage, loadBadge, visibleModules } from '../../lib/modules.js';
import { hasAnyCap } from '../../lib/capabilities.js';
import { noCompanyState } from './noCompany.js';

/**
 * Which badges a change event makes stale: fuel records, purchase orders, HR
 * (People's waiting count), fixed assets, trade finance reminders.
 */
export const BADGE_EVENTS = { fuel: 'fuel', purchaseOrder: 'purchasing', hr: 'people', assets: 'assets', trade: 'trade' };
const BADGE_DEBOUNCE_MS = 400;

const fmtCount = (n) => (Number(n) || 0).toLocaleString();

/**
 * Home — Business Overview.
 *
 * Replaces the old redundant module-picker grid (all modules live in the left
 * rail) with a live daily overview for the active company:
 *   1. Needs attention today — cross-module alerts (Trade Finance due, open
 *      POs, asset depreciation, HR pending, fuel flags) + catalogue gaps.
 *   2. Business snapshot KPIs — products, brands, images, processed.
 *   3. Quick actions — jump straight to daily tasks.
 *   4. Recent brands & recently updated products.
 */
export function Home() {
  const caps = useUserCaps();
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const isModuleAvailable = useAppStore((s) => s.isModuleAvailable);
  const openModule = useAppStore((s) => s.openModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const stats = useAppStore((s) => s.dashboardStats);
  const recentBrands = useAppStore((s) => s.dashboardRecentBrands) ?? [];
  const recentProducts = useAppStore((s) => s.dashboardRecentProducts) ?? [];
  const completeness = useAppStore((s) => s.dashboardCompleteness);
  const refreshDashboard = useAppStore((s) => s.refreshDashboard);
  const setCompanyAttentionFilter = useAppStore((s) => s.setCompanyAttentionFilter);
  const setCompanyNoImagesFilter = useAppStore((s) => s.setCompanyNoImagesFilter);
  const openProductInWorkspace = useAppStore((s) => s.openProductInWorkspace);

  const company = companies.find((c) => c.id === activeCompanyId) || null;
  const modules = visibleModules(caps).filter((m) => m.id !== 'system');

  // Refresh dashboard KPIs, catalogue completeness, and recent lists on mount/company change.
  useEffect(() => {
    if (activeCompanyId) refreshDashboard();
  }, [activeCompanyId, refreshDashboard]);

  /* Cross-module live badges (open POs, assets due, HR waiting, fuel flags, trade due). */
  const [badges, setBadges] = useState({});
  const [badgeTick, setBadgeTick] = useState(() => { clearBadgeCache(); return 0; });
  const badgeKey = `${activeCompanyId}|${caps.join(',')}`;
  useEffect(() => {
    let live = true;
    const mods = visibleModules(caps).filter((m) => m.badge);
    Promise.all(mods.map((mod) => loadBadge(mod, { api: window.api, caps, companyId: activeCompanyId }).catch(() => null)))
      .then((values) => {
        if (!live) return;
        const next = {};
        mods.forEach((mod, i) => { if (values[i]) next[mod.id] = values[i]; });
        setBadges(next);
      });
    return () => { live = false; };
    // badgeKey covers caps + company; badgeTick is a change event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [badgeKey, badgeTick]);

  useEffect(() => {
    let timer = null;
    const stale = (moduleId) => {
      clearBadgeCache(moduleId);
      clearTimeout(timer);
      timer = setTimeout(() => setBadgeTick((t) => t + 1), BADGE_DEBOUNCE_MS);
    };
    const offFuel = window.api?.fuel?.onChanged?.(() => stale(BADGE_EVENTS.fuel));
    const offHr = window.api?.hr?.onChanged?.(() => stale(BADGE_EVENTS.hr));
    const offAssets = window.api?.assets?.onChanged?.(() => stale(BADGE_EVENTS.assets));
    const offTrade = window.api?.trade?.onChanged?.((evt) => {
      if (evt?.kind !== 'scheduler') stale(BADGE_EVENTS.trade);
    });
    const offCatalog = window.api?.events?.onCatalogChanged?.((evt) => {
      const moduleId = BADGE_EVENTS[evt?.kind];
      if (moduleId && moduleId !== 'fuel' && moduleId !== 'people' && moduleId !== 'assets' && moduleId !== 'trade') stale(moduleId);
    });
    return () => { clearTimeout(timer); offFuel?.(); offHr?.(); offAssets?.(); offTrade?.(); offCatalog?.(); };
  }, []);

  /* Trade finance reminders due today banner. */
  const [tradeDue, setTradeDue] = useState(0);
  const [noticeShown, setNoticeShown] = useState(() => {
    try { return sessionStorage.getItem('trade-notice-dismissed') !== '1'; } catch { return false; }
  });
  const tradeCaps = hasAnyCap(caps, ['trade.view', 'trade.manage']);
  useEffect(() => {
    if (!activeCompanyId || !tradeCaps || !window.api?.trade?.reminders?.due) { setTradeDue(0); return undefined; }
    let live = true;
    window.api.trade.reminders.due()
      .then((res) => { if (live) setTradeDue((res?.reminders || []).filter((r) => !r.snoozed).length); })
      .catch(() => {});
    return () => { live = false; };
  }, [activeCompanyId, tradeCaps, badgeTick]);
  function dismissNotice() {
    setNoticeShown(false);
    try { sessionStorage.setItem('trade-notice-dismissed', '1'); } catch { /* private mode */ }
  }

  const intro = activeCompanyId ? null : noCompanyState(companies.length);
  const s = stats ?? { products: 0, brands: 0, images: 0, processed: 0, categories: 0 };

  // Modules with an active attention badge (open orders, due items, pending reviews).
  const activeAlerts = modules
    .filter((mod) => badges[mod.id] && entryPage(mod, { caps, isAvailable: isModuleAvailable }))
    .map((mod) => ({ mod, badge: badges[mod.id] }));

  const quickLinks = [
    { id: 'library', label: 'Product Library', show: isModuleAvailable('library') },
    { id: 'costcalc', label: 'Cost & Quote', show: isModuleAvailable('costcalc') },
    { id: 'labelgenerate', label: 'Print Labels', show: isModuleAvailable('labelgenerate') },
    { id: 'aistudio', label: 'AI Studio', show: isModuleAvailable('aistudio') },
    { id: 'purchaseorders', label: 'Purchase Orders', show: isModuleAvailable('purchaseorders') },
  ].filter((q) => q.show);

  return (
    <div className="page page--dashboard page--home">
      <PageHeader
        title="Business Overview"
        contextChip={company ? company.name : 'No company selected'}
        subtitle={company ? 'Daily operations, catalogue health, and pending actions.' : 'Select or create a company to get started.'}
        actions={activeCompanyId ? (
          <Button size="sm" onClick={() => { refreshDashboard(); setBadgeTick((t) => t + 1); }}>
            Refresh
          </Button>
        ) : null}
      />

      {intro ? (
        <div className="home-intro">
          <EmptyState
            title={intro.title}
            body={intro.body}
            action={<Button variant="primary" onClick={() => setActiveModule('company')}>{intro.action}</Button>}
          />
        </div>
      ) : (
        <>
          {tradeDue > 0 && noticeShown ? (
            <div className="trade-notice" role="status">
              <span><strong>{tradeDue}</strong> trade-finance reminder{tradeDue === 1 ? '' : 's'} due today.</span>
              <Button size="sm" variant="primary" onClick={() => setActiveModule('tradereminders')}>Open Reminders</Button>
              <Button size="sm" onClick={dismissNotice}>Not now</Button>
            </div>
          ) : null}

          {/* 1. Business Snapshot KPIs */}
          <div className="stat-grid">
            <StatCard label="Products" value={fmtCount(s.products)} onClick={() => setActiveModule('library')} />
            <StatCard label="Brands" value={fmtCount(s.brands)} onClick={() => setActiveModule('brands')} />
            <StatCard label="Images" value={fmtCount(s.images)} hint={`${fmtCount(s.processed)} processed`} onClick={() => setActiveModule('workspace')} />
            <StatCard
              label="Action Items"
              value={fmtCount(activeAlerts.length)}
              hint={activeAlerts.length === 0 ? 'All clear' : 'Across modules'}
              tone={activeAlerts.length === 0 ? 'emerald' : null}
            />
          </div>

          {/* 2. Operations Alerts (live cross-module action queue) */}
          {activeAlerts.length > 0 ? (
            <section className="dash-panel dash-attention">
              <h2 className="section-title">Needs attention across operations</h2>
              <div className="dash-attention__row">
                {activeAlerts.map(({ mod, badge }) => (
                  <button
                    key={mod.id}
                    type="button"
                    className="dash-attention__chip"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                    onClick={() => openModule(mod.id, caps)}
                    title={`Open ${mod.name}`}
                  >
                    <NavIcon name={mod.icon} style={{ width: 15, height: 15, flexShrink: 0 }} />
                    <span>{mod.name}</span>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* 3. Catalogue Readiness */}
          {completeness && completeness.total > 0 ? (
            (completeness.missingImages + completeness.missingBarcode + completeness.missingPrice + completeness.notExported) > 0 ? (
              <section className="dash-panel dash-attention">
                <h2 className="section-title">Catalogue readiness</h2>
                <div className="dash-attention__row">
                  <button
                    type="button"
                    className="dash-attention__chip"
                    disabled={completeness.missingImages === 0}
                    onClick={() => { setCompanyNoImagesFilter(); setActiveModule('library'); }}
                    title={completeness.missingImages > 0 ? 'Show products with no images' : 'Every product has at least one image'}
                  >
                    <strong>{fmtCount(completeness.missingImages)}</strong> no image{completeness.missingImages === 1 ? '' : 's'}
                  </button>
                  <button
                    type="button"
                    className="dash-attention__chip"
                    disabled={completeness.missingBarcode === 0}
                    onClick={() => { setCompanyAttentionFilter('missingBarcode'); setActiveModule('library'); }}
                    title="Show products with no barcode"
                  >
                    <strong>{fmtCount(completeness.missingBarcode)}</strong> no barcode
                  </button>
                  <button
                    type="button"
                    className="dash-attention__chip"
                    disabled={completeness.missingPrice === 0}
                    onClick={() => { setCompanyAttentionFilter('missingPrice'); setActiveModule('library'); }}
                    title="Show products with no price"
                  >
                    <strong>{fmtCount(completeness.missingPrice)}</strong> no price
                  </button>
                  <button
                    type="button"
                    className="dash-attention__chip"
                    disabled={completeness.notExported === 0}
                    onClick={() => { setCompanyAttentionFilter('notExported'); setActiveModule('library'); }}
                    title="Show products that have not been exported"
                  >
                    <strong>{fmtCount(completeness.notExported)}</strong> not exported
                  </button>
                </div>
              </section>
            ) : (
              <section className="dash-panel dash-attention dash-attention--ok">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M5 8.2l2 2 4-4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>All {fmtCount(completeness.total)} products have an image, barcode, and price, and have been exported.</span>
              </section>
            )
          ) : null}

          {/* 4. Quick Actions */}
          {quickLinks.length > 0 ? (
            <section className="dash-panel" style={{ flex: 'none' }}>
              <h2 className="section-title">Quick actions</h2>
              <div className="dash-attention__row">
                {quickLinks.map((q) => (
                  <Button key={q.id} size="sm" onClick={() => setActiveModule(q.id)}>
                    {q.label}
                  </Button>
                ))}
              </div>
            </section>
          ) : null}

          {/* 5. Recent Brands & Recent Products */}
          <div className="dash-grid">
            <section className="dash-panel">
              <header className="dash-panel__head">
                <h2 className="section-title">Recent brands</h2>
                <button type="button" className="dash-panel__link" onClick={() => setActiveModule('brands')}>
                  View all →
                </button>
              </header>
              {recentBrands.length === 0 ? (
                <div className="dash-panel__empty">
                  No brands yet.{' '}
                  <button type="button" className="dash-panel__inline-link" onClick={() => setActiveModule('brands')}>
                    Create one →
                  </button>
                </div>
              ) : (
                <ul className="dash-list">
                  {recentBrands.map((b) => {
                    const iconSrc = appImageSrc(b.icon, b.updatedAt);
                    const initials = b.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
                    const openBrand = () => {
                      useAppStore.setState({ productFilters: { ...DEFAULT_FILTERS, brandIds: [b.id] }, page: 0 });
                      useAppStore.getState().refreshProducts?.();
                      setActiveModule('library');
                    };
                    return (
                      <li
                        key={b.id}
                        className="dash-list__row dash-list__row--clickable"
                        role="button"
                        tabIndex={0}
                        title={`Show ${b.name}'s products in the Library`}
                        onClick={openBrand}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBrand(); } }}
                      >
                        <div
                          className={`brand-icon-preview brand-icon-preview--row${iconSrc ? ' has-icon' : ''}`}
                          style={iconSrc ? undefined : { background: b.color || '#1c1c1f' }}
                        >
                          {iconSrc ? <img src={iconSrc} alt="" /> : <span>{initials}</span>}
                        </div>
                        <span className="dash-list__name">{b.name}</span>
                        <span className="dash-list__meta">
                          {fmtCount(b.productCount)} product{b.productCount === 1 ? '' : 's'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="dash-panel">
              <header className="dash-panel__head">
                <h2 className="section-title">Recent products</h2>
                <button type="button" className="dash-panel__link" onClick={() => setActiveModule('library')}>
                  View all →
                </button>
              </header>
              {recentProducts.length === 0 ? (
                <div className="dash-panel__empty">
                  No products yet.{' '}
                  <button type="button" className="dash-panel__inline-link" onClick={() => setActiveModule('library')}>
                    Open Product Library →
                  </button>
                </div>
              ) : (
                <ul className="dash-list">
                  {recentProducts.map((p) => {
                    const thumbSrc = appImageSrc(p.mainImagePath, p.updatedAt, { w: 96 });
                    return (
                      <li key={p.id} className="dash-list__row dash-list__row--clickable" onClick={() => openProductInWorkspace(p.id)}>
                        {thumbSrc ? (
                          <img className="dash-list__thumb" src={thumbSrc} alt="" decoding="async" />
                        ) : (
                          <div className="dash-list__thumb dash-list__thumb--empty" />
                        )}
                        <div className="dash-list__col">
                          <span className="dash-list__sku">{p.sku}</span>
                          {p.name ? <span className="dash-list__name dash-list__name--sub">{p.name}</span> : null}
                        </div>
                        <span className="dash-list__meta">{p.imageCount}/50</span>
                        <span className="dash-list__time">{timeAgo(p.updatedAt)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({ label, value, hint, tone, onClick }) {
  return (
    <div
      className={`stat-card${tone ? ` stat-card--${tone}` : ''}${onClick ? ' dash-list__row--clickable' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="stat-card__label">{label}</div>
      <div className="stat-card__value">{value}</div>
      {hint ? <div className="stat-card__hint">{hint}</div> : null}
    </div>
  );
}
