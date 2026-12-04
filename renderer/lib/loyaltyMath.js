/**
 * Pure Loyalty & Points calculation helpers (zero dependencies).
 * Shared by LoyaltyPage, SalesDocsPage, and PrintPreviewModal.
 */

export const DEFAULT_LOYALTY_TIERS = [
  { id: 'bronze', name: 'Bronze', minPoints: 0, multiplier: 1, color: '#92400e', perks: 'Base member rate' },
  { id: 'silver', name: 'Silver', minPoints: 500, multiplier: 1.2, color: '#475569', perks: '1.2× points on every order' },
  { id: 'gold', name: 'Gold', minPoints: 2000, multiplier: 1.5, color: '#b45309', perks: '1.5× points + priority service' },
  { id: 'vip', name: 'VIP', minPoints: 5000, multiplier: 2, color: '#6d28d9', perks: '2.0× points + VIP pricing' },
];

export const DEFAULT_SPEND_RULES = [
  { id: 'spend_500', minAmountUsd: 500, multiplier: 1.2, label: 'Invoice $500+' },
  { id: 'spend_1000', minAmountUsd: 1000, multiplier: 1.3, label: 'Invoice $1,000+' },
];

export function normalizeTiers(tiers) {
  const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : DEFAULT_LOYALTY_TIERS;
  return list
    .map((t, idx) => ({
      id: String(t?.id || `tier_${idx + 1}`).trim(),
      name: String(t?.name || `Tier ${idx + 1}`).trim() || `Tier ${idx + 1}`,
      minPoints: Math.max(0, Number(t?.minPoints) || 0),
      multiplier: Math.max(0.1, Number(t?.multiplier) || 1),
      color: String(t?.color || '#475569').trim() || '#475569',
      perks: String(t?.perks || '').trim(),
    }))
    .sort((a, b) => a.minPoints - b.minPoints);
}

export function normalizeSpendRules(rules) {
  const list = Array.isArray(rules) ? rules : DEFAULT_SPEND_RULES;
  return list
    .map((r, idx) => {
      const minAmountUsd = Math.max(0, Number(r?.minAmountUsd) || 0);
      return {
        id: String(r?.id || `spend_${idx + 1}`).trim(),
        minAmountUsd,
        multiplier: Math.max(0.1, Number(r?.multiplier) || 1),
        label: String(r?.label || `Invoice $${minAmountUsd.toLocaleString()}+`).trim(),
      };
    })
    .filter((r) => r.minAmountUsd > 0)
    .sort((a, b) => a.minAmountUsd - b.minAmountUsd);
}

export function resolveCustomerTier(points, tiers) {
  const sorted = normalizeTiers(tiers);
  const pts = Math.max(0, Number(points) || 0);
  let matched = sorted[0];
  for (const t of sorted) {
    if (pts >= t.minPoints) matched = t;
  }
  return matched;
}

export function resolveSpendRule(invoiceTotalUsd, spendRules) {
  const sorted = normalizeSpendRules(spendRules);
  const total = Math.max(0, Number(invoiceTotalUsd) || 0);
  let matched = null;
  for (const r of sorted) {
    if (total >= r.minAmountUsd) matched = r;
  }
  return matched;
}

export function computeLoyaltyEarned({ invoiceTotalUsd, currentPoints = 0, settings = {} }) {
  const total = Math.max(0, Number(invoiceTotalUsd) || 0);
  const pointsPerUsd = Math.max(0, Number(settings?.pointsPerUsd ?? 1) || 0);
  const basePoints = total * pointsPerUsd;

  const tiers = normalizeTiers(settings?.tiers);
  const tier = resolveCustomerTier(currentPoints, tiers);
  const tierMultiplier = Math.max(0.1, Number(tier?.multiplier) || 1);

  const spendRules = normalizeSpendRules(settings?.spendRules);
  const spendRule = resolveSpendRule(total, spendRules);
  const spendMultiplier = spendRule ? Math.max(0.1, Number(spendRule.multiplier) || 1) : 1;

  const stackMode = settings?.multiplierStackMode || 'multiply';
  let rawMult;
  if (stackMode === 'highest') {
    rawMult = Math.max(tierMultiplier, spendMultiplier);
  } else if (stackMode === 'add_bonus') {
    rawMult = 1 + (tierMultiplier - 1) + (spendMultiplier - 1);
  } else {
    rawMult = tierMultiplier * spendMultiplier;
  }

  const effectiveMultiplier = Math.round(rawMult * 1000) / 1000;
  const earnedPoints = Math.round(basePoints * effectiveMultiplier * 100) / 100;

  return {
    basePoints: Math.round(basePoints * 100) / 100,
    tier,
    tierMultiplier,
    spendRule,
    spendMultiplier,
    effectiveMultiplier,
    earnedPoints,
  };
}
