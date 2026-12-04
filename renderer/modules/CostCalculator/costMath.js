/**
 * Pure helpers for the Multi-Industry Cost & Pricing Studio.
 *
 * Existing exports (`ratePerUsd`, `priceToUsd`, `marginAgainst`, `retailInCurrency`)
 * are preserved unchanged so `test/opsAuditPure.test.js` stays green under plain `npm test`.
 */

/** Positive rate for `currency` from the `{ KHR: '4100' }` map, else null. */
export function ratePerUsd(currency, ratesPerUsd) {
  const n = Number(ratesPerUsd?.[currency]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A price entry's amount in USD, or null when there is no rate for it. */
export function priceToUsd(entry, ratesPerUsd) {
  if (!entry || entry.amount == null) return null;
  const cur = entry.currency || 'USD'; // pre-v0.1.55 rows carry no currency: USD
  if (cur === 'USD') return Number(entry.amount);
  const rate = ratePerUsd(cur, ratesPerUsd);
  return rate ? Number(entry.amount) / rate : null;
}

/** `{ text, tone }` margin of a stored price over a USD landed cost. */
export function marginAgainst(entry, cost, ratesPerUsd = {}) {
  if (!entry || entry.amount == null || entry.amount <= 0) return { text: '—', tone: null };
  const usd = priceToUsd(entry, ratesPerUsd);
  if (usd == null) return { text: `— (price in ${entry.currency}: add a rate)`, tone: null };
  if (!(cost > 0)) return { text: '—', tone: null };
  const pct = ((usd - cost) / usd) * 100;
  return { text: `${pct.toFixed(1)}%`, tone: pct >= 0 ? 'emerald' : 'rose' };
}

const WHOLE = new Set(['KHR', 'VND', 'IDR', 'JPY', 'KRW']);

/**
 * The retail price to save: in the product's own retail currency when the
 * viewer has a rate for it (whole units for riel and the like), else USD.
 */
export function retailInCurrency(usd, currency, ratesPerUsd) {
  const cur = currency || 'USD';
  const rate = cur === 'USD' ? null : ratePerUsd(cur, ratesPerUsd);
  if (!rate) return { amount: Math.round(usd * 100) / 100, currency: 'USD' };
  const raw = usd * rate;
  return { amount: WHOLE.has(cur) ? Math.round(raw) : Math.round(raw * 100) / 100, currency: cur };
}

/* ─── Multi-Industry Costing Engine ───────────────────────────────────────── */

export const COST_MODES = [
  {
    id: 'trading',
    label: 'Trading & Import',
    shortLabel: 'Trading',
    subtitle: 'Landed cost with FX, freight, customs duty, handling, breakage & m²/unit conversion',
    tone: 'blue',
    defaultUnit: 'box',
    unitLabel: 'unit',
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing / BOM',
    shortLabel: 'Factory BOM',
    subtitle: 'Multi-row Bill of Materials, direct labor, factory overhead, packaging & scrap/yield',
    tone: 'amber',
    defaultUnit: 'pcs',
    unitLabel: 'finished unit',
  },
  {
    id: 'agriculture',
    label: 'Farm & Plantation',
    shortLabel: 'Farm',
    subtitle: 'Seeds, fertilizer, farm labor, fuel/transport & post-harvest spoilage loss',
    tone: 'emerald',
    defaultUnit: 'kg',
    unitLabel: 'harvest unit',
  },
  {
    id: 'hospitality',
    label: 'Hotels & Hospitality',
    shortLabel: 'Hospitality',
    subtitle: 'Room/night cost with service charge, 10% Cambodia VAT & 2% accommodation tax',
    tone: 'slate',
    defaultUnit: 'night',
    unitLabel: 'room / night',
  },
  {
    id: 'rental',
    label: 'Property & Rentals',
    shortLabel: 'Rentals',
    subtitle: 'Asset lease, maintenance, utilization % & suggested daily / weekly / monthly rates',
    tone: 'rose',
    defaultUnit: 'day',
    unitLabel: 'rental day',
  },
];

export const COST_MODE_MAP = Object.fromEntries(COST_MODES.map((m) => [m.id, m]));

export const IMPORT_CURRENCIES = [
  { code: 'USD', label: 'USD ($)', defaultRate: 1 },
  { code: 'CNY', label: 'CNY (¥)', defaultRate: 7.25 },
  { code: 'THB', label: 'THB (฿)', defaultRate: 34.5 },
  { code: 'VND', label: 'VND (₫)', defaultRate: 25400 },
  { code: 'KHR', label: 'KHR (៛)', defaultRate: 4100 },
];

export const WHAT_IF_MARGINS = [20, 25, 30, 35, 40, 50, 60];

export function defaultInputsForMode(mode, houseKhrPerUsd = 4100) {
  const khr = Number(houseKhrPerUsd) > 0 ? Number(houseKhrPerUsd) : 4100;
  switch (mode) {
    case 'manufacturing':
      return {
        bomLines: [
          { id: 'bom-1', productId: '', name: '', qty: '1', unit: 'kg', unitCostUsd: '' },
        ],
        laborUsd: '0',
        overheadUsd: '0',
        packagingUsd: '0',
        batchQty: '100',
        unit: 'pcs',
        scrapPct: '2',
      };
    case 'agriculture':
      return {
        seedsUsd: '0',
        fertilizerUsd: '0',
        laborUsd: '0',
        fuelTransportUsd: '0',
        otherUsd: '0',
        batchQty: '1000',
        unit: 'kg',
        spoilagePct: '5',
      };
    case 'hospitality':
      return {
        housekeepingUsd: '8',
        utilitiesUsd: '6',
        maintenanceUsd: '4',
        batchQty: '1',
        unit: 'night',
        servicePct: '5',
        applyServiceCharge: true,
        applyVat: true,
        applyAccomTax: true,
      };
    case 'rental':
      return {
        monthlyCostUsd: '450',
        maintenanceUsd: '60',
        utilizationPct: '70',
        depositUsd: '200',
        batchQty: '1',
        unit: 'day',
        weeklyDiscountPct: '10',
        monthlyDiscountPct: '20',
      };
    case 'trading':
    default:
      return {
        currency: 'USD',
        fxRate: '1',
        khrFallback: String(khr),
        supplierUnitCost: '',
        batchQty: '100',
        unit: 'box',
        freightUsd: '0',
        customsMode: 'pct', // 'pct' | 'usd'
        customsPct: '0',
        customsUsd: '0',
        handlingUsd: '0',
        breakagePct: '0',
        otherUsd: '0',
        areaPerUnit: '',
        areaUnit: 'm²',
      };
  }
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function pos(v, fallback = 0) {
  const n = num(v, fallback);
  return n > 0 ? n : fallback;
}

function clampPct(v, max = 99) {
  const n = num(v, 0);
  return Math.max(0, Math.min(max, n));
}

function buildSegments(rawSegments) {
  const clean = rawSegments.filter((s) => s.amountUsd > 0);
  const total = clean.reduce((sum, s) => sum + s.amountUsd, 0);
  if (total <= 0) return [];
  return clean.map((s) => ({
    ...s,
    pct: (s.amountUsd / total) * 100,
  }));
}

/**
 * Pure multi-industry cost engine.
 * Returns `{ unitCostUsd, totalBatchCostUsd, effectiveQty, segments, extras }`.
 */
export function computeCostBreakdown(mode, rawInputs = {}) {
  const inp = rawInputs || {};

  if (mode === 'manufacturing') {
    const bomLines = Array.isArray(inp.bomLines) ? inp.bomLines : [];
    const bomTotalUsd = bomLines.reduce((sum, line) => {
      return sum + pos(line?.qty, 0) * pos(line?.unitCostUsd, 0);
    }, 0);
    const laborUsd = pos(inp.laborUsd, 0);
    const overheadUsd = pos(inp.overheadUsd, 0);
    const packagingUsd = pos(inp.packagingUsd, 0);
    const batchQty = pos(inp.batchQty, 1);
    const scrapPct = clampPct(inp.scrapPct, 95);
    const yieldPct = 100 - scrapPct;
    const effectiveQty = Math.max(0.0001, batchQty * (yieldPct / 100));

    const totalBatchCostUsd = bomTotalUsd + laborUsd + overheadUsd + packagingUsd;
    const rawUnitCost = totalBatchCostUsd / batchQty;
    const unitCostUsd = totalBatchCostUsd / effectiveQty;
    const scrapCostImpactBatch = Math.max(0, (unitCostUsd - rawUnitCost) * effectiveQty);

    const segments = buildSegments([
      { key: 'bom', label: 'Raw Materials (BOM)', amountUsd: bomTotalUsd, color: '#2563eb' },
      { key: 'labor', label: 'Labor & Packaging', amountUsd: laborUsd + packagingUsd, color: '#047857' },
      { key: 'overhead', label: 'Factory Overhead', amountUsd: overheadUsd, color: '#d97706' },
      { key: 'scrap', label: `Scrap / Yield Loss (${scrapPct}%)`, amountUsd: scrapCostImpactBatch, color: '#dc2626' },
    ]);

    return {
      unitCostUsd,
      totalBatchCostUsd,
      effectiveQty,
      segments,
      extras: {
        bomTotalUsd,
        laborUsd,
        overheadUsd,
        packagingUsd,
        scrapPct,
        yieldPct,
        batchQty,
      },
    };
  }

  if (mode === 'agriculture') {
    const seedsUsd = pos(inp.seedsUsd, 0);
    const fertilizerUsd = pos(inp.fertilizerUsd, 0);
    const laborUsd = pos(inp.laborUsd, 0);
    const fuelTransportUsd = pos(inp.fuelTransportUsd, 0);
    const otherUsd = pos(inp.otherUsd, 0);
    const batchQty = pos(inp.batchQty, 1);
    const spoilagePct = clampPct(inp.spoilagePct, 95);
    const netHarvestQty = Math.max(0.0001, batchQty * (1 - spoilagePct / 100));
    const lossQty = Math.max(0, batchQty - netHarvestQty);

    const totalBatchCostUsd = seedsUsd + fertilizerUsd + laborUsd + fuelTransportUsd + otherUsd;
    const rawUnitCost = totalBatchCostUsd / batchQty;
    const unitCostUsd = totalBatchCostUsd / netHarvestQty;
    const spoilageImpact = Math.max(0, (unitCostUsd - rawUnitCost) * netHarvestQty);

    const segments = buildSegments([
      { key: 'inputs', label: 'Seeds & Fertilizer', amountUsd: seedsUsd + fertilizerUsd, color: '#047857' },
      { key: 'labor', label: 'Farm Labor', amountUsd: laborUsd, color: '#2563eb' },
      { key: 'transport', label: 'Fuel, Transport & Other', amountUsd: fuelTransportUsd + otherUsd, color: '#d97706' },
      { key: 'spoilage', label: `Spoilage (${spoilagePct}%)`, amountUsd: spoilageImpact, color: '#dc2626' },
    ]);

    return {
      unitCostUsd,
      totalBatchCostUsd,
      effectiveQty: netHarvestQty,
      segments,
      extras: {
        seedsUsd,
        fertilizerUsd,
        laborUsd,
        fuelTransportUsd,
        otherUsd,
        batchQty,
        spoilagePct,
        netHarvestQty,
        lossQty,
      },
    };
  }

  if (mode === 'hospitality') {
    const housekeepingUsd = pos(inp.housekeepingUsd, 0);
    const utilitiesUsd = pos(inp.utilitiesUsd, 0);
    const maintenanceUsd = pos(inp.maintenanceUsd, 0);
    const batchQty = pos(inp.batchQty, 1);
    const servicePct = inp.applyServiceCharge ? clampPct(inp.servicePct, 50) : 0;
    const vatPct = inp.applyVat ? 10 : 0;
    const accomTaxPct = inp.applyAccomTax ? 2 : 0;

    const unitCostUsd = housekeepingUsd + utilitiesUsd + maintenanceUsd;
    const totalBatchCostUsd = unitCostUsd * batchQty;

    // Cambodia hospitality tax stack: Service charge applied to base rate, then VAT (10%) + Accom Tax (2%)
    const serviceMultiplier = 1 + servicePct / 100;
    const taxMultiplier = 1 + (vatPct + accomTaxPct) / 100;
    const guestTotalMultiplier = serviceMultiplier * taxMultiplier;

    const segments = buildSegments([
      { key: 'housekeeping', label: 'Housekeeping & Amenities', amountUsd: housekeepingUsd, color: '#2563eb' },
      { key: 'utilities', label: 'Utilities & Overhead', amountUsd: utilitiesUsd, color: '#d97706' },
      { key: 'maintenance', label: 'Maintenance & Other', amountUsd: maintenanceUsd, color: '#047857' },
    ]);

    return {
      unitCostUsd,
      totalBatchCostUsd,
      effectiveQty: batchQty,
      segments,
      extras: {
        housekeepingUsd,
        utilitiesUsd,
        maintenanceUsd,
        servicePct,
        vatPct,
        accomTaxPct,
        serviceMultiplier,
        taxMultiplier,
        guestTotalMultiplier,
        batchQty,
      },
    };
  }

  if (mode === 'rental') {
    const monthlyCostUsd = pos(inp.monthlyCostUsd, 0);
    const maintenanceUsd = pos(inp.maintenanceUsd, 0);
    const utilizationPct = Math.max(5, clampPct(inp.utilizationPct || 70, 100));
    const depositUsd = pos(inp.depositUsd, 0);
    const batchQty = pos(inp.batchQty, 1); // number of assets/units
    const weeklyDiscountPct = clampPct(inp.weeklyDiscountPct ?? 10, 60);
    const monthlyDiscountPct = clampPct(inp.monthlyDiscountPct ?? 20, 70);

    const monthlyTotalCost = monthlyCostUsd + maintenanceUsd;
    const effectiveDaysPerMonth = 30 * (utilizationPct / 100);
    const breakevenDaily = effectiveDaysPerMonth > 0 ? monthlyTotalCost / effectiveDaysPerMonth : 0;
    const breakevenMonthly = monthlyTotalCost;
    const totalBatchCostUsd = monthlyTotalCost * batchQty;

    const segments = buildSegments([
      { key: 'lease', label: 'Asset / Lease Cost', amountUsd: monthlyCostUsd, color: '#2563eb' },
      { key: 'maint', label: 'Maintenance & Insurance', amountUsd: maintenanceUsd, color: '#d97706' },
      {
        key: 'idle',
        label: `Idle Capacity (${(100 - utilizationPct).toFixed(0)}%)`,
        amountUsd: monthlyTotalCost * ((100 - utilizationPct) / 100),
        color: '#dc2626',
      },
    ]);

    return {
      unitCostUsd: breakevenDaily,
      totalBatchCostUsd,
      effectiveQty: effectiveDaysPerMonth * batchQty,
      segments,
      extras: {
        monthlyCostUsd,
        maintenanceUsd,
        monthlyTotalCost,
        utilizationPct,
        effectiveDaysPerMonth,
        breakevenDaily,
        breakevenMonthly,
        depositUsd,
        weeklyDiscountPct,
        monthlyDiscountPct,
        batchQty,
      },
    };
  }

  // Default: 'trading' (Trading & Import Landed Cost)
  const currency = inp.currency || 'USD';
  const fxRate = currency === 'USD' ? 1 : pos(inp.fxRate, 1);
  const supplierUnitForeign = pos(inp.supplierUnitCost, 0);
  const supplierUnitUsd = currency === 'USD' ? supplierUnitForeign : supplierUnitForeign / fxRate;
  const batchQty = pos(inp.batchQty, 1);
  const baseBatchUsd = supplierUnitUsd * batchQty;

  const freightUsd = pos(inp.freightUsd, 0);
  const customsMode = inp.customsMode === 'usd' ? 'usd' : 'pct';
  const customsPct = clampPct(inp.customsPct, 200);
  const customsUsdComputed = customsMode === 'usd'
    ? pos(inp.customsUsd, 0)
    : (baseBatchUsd + freightUsd) * (customsPct / 100);
  const handlingUsd = pos(inp.handlingUsd, 0);
  const otherUsd = pos(inp.otherUsd, 0);
  const breakagePct = clampPct(inp.breakagePct, 95);
  const effectiveQty = Math.max(0.0001, batchQty * (1 - breakagePct / 100));

  const totalBatchCostUsd = baseBatchUsd + freightUsd + customsUsdComputed + handlingUsd + otherUsd;
  const rawUnitCost = totalBatchCostUsd / batchQty;
  const unitCostUsd = totalBatchCostUsd / effectiveQty;
  const breakageImpact = Math.max(0, (unitCostUsd - rawUnitCost) * effectiveQty);
  const areaPerUnit = pos(inp.areaPerUnit, 0);
  const costPerArea = areaPerUnit > 0 ? unitCostUsd / areaPerUnit : null;

  const segments = buildSegments([
    { key: 'base', label: 'Supplier Base Cost', amountUsd: baseBatchUsd, color: '#2563eb' },
    { key: 'freight', label: 'Freight & Handling', amountUsd: freightUsd + handlingUsd + otherUsd, color: '#d97706' },
    { key: 'customs', label: 'Customs / Duty', amountUsd: customsUsdComputed, color: '#7c3aed' },
    { key: 'breakage', label: `Breakage (${breakagePct}%)`, amountUsd: breakageImpact, color: '#dc2626' },
  ]);

  return {
    unitCostUsd,
    totalBatchCostUsd,
    effectiveQty,
    segments,
    extras: {
      currency,
      fxRate,
      supplierUnitForeign,
      supplierUnitUsd,
      baseBatchUsd,
      freightUsd,
      customsMode,
      customsPct,
      customsUsdComputed,
      handlingUsd,
      otherUsd,
      breakagePct,
      batchQty,
      areaPerUnit,
      areaUnit: inp.areaUnit || 'm²',
      costPerArea,
    },
  };
}

/**
 * Compute price from cost & margin %, or margin % from cost & price.
 */
export function priceFromMargin(costUsd, marginPct) {
  const c = pos(costUsd, 0);
  if (c <= 0) return 0;
  const m = num(marginPct, 0);
  if (m >= 99.9) return c / 0.001;
  if (m <= 0) return c;
  return c / (1 - m / 100);
}

export function marginFromPrice(costUsd, priceUsd) {
  const c = pos(costUsd, 0);
  const p = pos(priceUsd, 0);
  if (p <= 0) return 0;
  return ((p - c) / p) * 100;
}

export function markupFromPrice(costUsd, priceUsd) {
  const c = pos(costUsd, 0);
  const p = pos(priceUsd, 0);
  if (c <= 0 || p <= 0) return 0;
  return ((p - c) / c) * 100;
}

export function fmtUsd(n, digits = 2) {
  if (n == null || n === '') return '—';
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtKhr(usd, khrRate) {
  const v = Number(usd);
  const r = Number(khrRate);
  if (!Number.isFinite(v) || !Number.isFinite(r) || r <= 0) return '—';
  const rounded = Math.round((v * r) / 100) * 100;
  return `${rounded.toLocaleString()} ៛`;
}

/**
 * Build structured sections for PrintPreviewModal (`reportSections`).
 */
export function buildCostSheetPrintSections({
  mode,
  inputs,
  breakdown,
  retailUsd,
  wholesaleUsd,
  retailMarginPct,
  wholesaleMarginPct,
  includeVat,
  khrRate,
  product,
  supplier,
  notes,
}) {
  const modeMeta = COST_MODE_MAP[mode] || COST_MODES[0];
  const unit = inputs?.unit || modeMeta.defaultUnit;
  const cost = breakdown.unitCostUsd || 0;
  const retail = pos(retailUsd, 0);
  const wholesale = pos(wholesaleUsd, 0);
  const vatMult = includeVat ? 1.1 : 1;
  const sections = [];

  const metaRows = [
    ['Industry Mode', modeMeta.label],
    ['Product', product ? `${product.sku || ''} — ${product.name || ''}` : 'Manual / Custom Item'],
    ['Supplier', supplier ? supplier.name : '—'],
    ['Batch Quantity', `${breakdown.extras?.batchQty ?? inputs?.batchQty ?? 1} ${unit}`],
    ['Net Sellable Qty', `${Number(breakdown.effectiveQty || 0).toFixed(2)} ${unit}`],
  ];
  sections.push({
    title: 'Costing Overview',
    headers: ['Field', 'Value'],
    rows: metaRows,
  });

  if (mode === 'manufacturing' && Array.isArray(inputs?.bomLines) && inputs.bomLines.length > 0) {
    sections.push({
      title: 'Bill of Materials (BOM)',
      headers: ['Material', 'Qty', 'Unit Cost', 'Line Total'],
      rows: inputs.bomLines
        .filter((l) => l.name || pos(l.unitCostUsd, 0) > 0)
        .map((l) => [
          l.name || 'Unnamed material',
          `${l.qty || 0} ${l.unit || ''}`,
          fmtUsd(pos(l.unitCostUsd, 0)),
          fmtUsd(pos(l.qty, 0) * pos(l.unitCostUsd, 0)),
        ]),
    });
  }

  const breakdownRows = breakdown.segments.map((s) => [
    s.label,
    fmtUsd(s.amountUsd),
    `${s.pct.toFixed(1)}%`,
  ]);
  breakdownRows.push(['Total Batch Cost', fmtUsd(breakdown.totalBatchCostUsd), '100.0%']);
  breakdownRows.push([`True Cost per ${unit}`, fmtUsd(cost, 4), fmtKhr(cost, khrRate)]);
  if (mode === 'trading' && breakdown.extras?.costPerArea != null) {
    breakdownRows.push([
      `True Cost per ${breakdown.extras.areaUnit}`,
      fmtUsd(breakdown.extras.costPerArea, 4),
      fmtKhr(breakdown.extras.costPerArea, khrRate),
    ]);
  }
  sections.push({
    title: 'Cost Breakdown',
    headers: ['Component', 'Amount (USD)', 'Share / KHR'],
    rows: breakdownRows,
  });

  const pricingRows = [
    [
      'Retail Price (Ex-VAT)',
      fmtUsd(retail),
      fmtKhr(retail, khrRate),
      `${Number(retailMarginPct || 0).toFixed(1)}%`,
    ],
  ];
  if (includeVat) {
    pricingRows.push([
      'Retail Price (Inc. 10% VAT)',
      fmtUsd(retail * vatMult),
      fmtKhr(retail * vatMult, khrRate),
      '+10% VAT',
    ]);
  }
  if (wholesale > 0) {
    pricingRows.push([
      'Wholesale / Tier 2 (Ex-VAT)',
      fmtUsd(wholesale),
      fmtKhr(wholesale, khrRate),
      `${Number(wholesaleMarginPct || 0).toFixed(1)}%`,
    ]);
    if (includeVat) {
      pricingRows.push([
        'Wholesale (Inc. 10% VAT)',
        fmtUsd(wholesale * vatMult),
        fmtKhr(wholesale * vatMult, khrRate),
        '+10% VAT',
      ]);
    }
  }
  if (mode === 'trading' && breakdown.extras?.areaPerUnit > 0 && retail > 0) {
    const areaU = breakdown.extras.areaUnit;
    pricingRows.push([
      `Retail per ${areaU}`,
      fmtUsd(retail / breakdown.extras.areaPerUnit),
      fmtKhr(retail / breakdown.extras.areaPerUnit, khrRate),
      `${breakdown.extras.areaPerUnit} ${areaU}/${unit}`,
    ]);
  }
  if (mode === 'hospitality' && retail > 0) {
    const gMult = breakdown.extras?.guestTotalMultiplier || 1;
    pricingRows.push([
      'Guest Rate (Inc. Service & Taxes)',
      fmtUsd(retail * gMult),
      fmtKhr(retail * gMult, khrRate),
      `Svc ${breakdown.extras.servicePct}% · VAT ${breakdown.extras.vatPct}% · Accom ${breakdown.extras.accomTaxPct}%`,
    ]);
  }
  if (mode === 'rental' && retail > 0) {
    const weekly = retail * 7 * (1 - (breakdown.extras?.weeklyDiscountPct || 0) / 100);
    const monthly = retail * 30 * (1 - (breakdown.extras?.monthlyDiscountPct || 0) / 100);
    pricingRows.push(['Suggested Weekly Rate', fmtUsd(weekly), fmtKhr(weekly, khrRate), `-${breakdown.extras?.weeklyDiscountPct || 0}%`]);
    pricingRows.push(['Suggested Monthly Rate', fmtUsd(monthly), fmtKhr(monthly, khrRate), `-${breakdown.extras?.monthlyDiscountPct || 0}%`]);
    if (breakdown.extras?.depositUsd > 0) {
      pricingRows.push(['Security Deposit', fmtUsd(breakdown.extras.depositUsd), fmtKhr(breakdown.extras.depositUsd, khrRate), 'Refundable']);
    }
  }

  const batchProfit = (retail - cost) * (breakdown.effectiveQty || 0);
  pricingRows.push([
    'Unit Profit (Retail)',
    fmtUsd(retail - cost),
    `Markup ${markupFromPrice(cost, retail).toFixed(1)}%`,
    `Batch Profit: ${fmtUsd(batchProfit)}`,
  ]);

  sections.push({
    title: 'Pricing & Margin Summary',
    headers: ['Tier / Metric', 'USD', 'KHR / Note', 'Margin / Info'],
    rows: pricingRows,
  });

  if (notes && notes.trim()) {
    sections.push({
      title: 'Notes',
      headers: ['Details'],
      rows: [[notes.trim()]],
    });
  }

  return sections;
}

/**
 * Build a clean customer-ready quote for Telegram / WhatsApp.
 */
export function buildCustomerQuote({
  sheetName,
  mode,
  inputs,
  breakdown,
  retailUsd,
  wholesaleUsd,
  includeVat,
  khrRate,
  product,
}) {
  const modeMeta = COST_MODE_MAP[mode] || COST_MODES[0];
  const unit = inputs?.unit || modeMeta.defaultUnit;
  const retail = pos(retailUsd, 0);
  const wholesale = pos(wholesaleUsd, 0);
  const title = product
    ? `${product.name || product.sku}${product.sku && product.name ? ` (${product.sku})` : ''}`
    : (sheetName || `${modeMeta.label} Quote`);

  const lines = [title];
  if (product?.colorFinish) lines.push(`Finish: ${product.colorFinish}`);
  if (product?.variant) lines.push(`Variant: ${product.variant}`);

  if (mode === 'hospitality' && retail > 0) {
    const gMult = breakdown.extras?.guestTotalMultiplier || 1;
    const guestRate = retail * gMult;
    lines.push(`Room Rate (Ex-Tax): ${fmtUsd(retail)} / night`);
    lines.push(`Guest Total (Inc. Service & Tax): ${fmtUsd(guestRate)} / night (${fmtKhr(guestRate, khrRate)})`);
  } else if (mode === 'rental' && retail > 0) {
    const weekly = retail * 7 * (1 - (breakdown.extras?.weeklyDiscountPct || 0) / 100);
    const monthly = retail * 30 * (1 - (breakdown.extras?.monthlyDiscountPct || 0) / 100);
    lines.push(`Daily Rate: ${fmtUsd(retail)} / day (${fmtKhr(retail, khrRate)})`);
    lines.push(`Weekly Rate: ${fmtUsd(weekly)} / week`);
    lines.push(`Monthly Rate: ${fmtUsd(monthly)} / month`);
    if (breakdown.extras?.depositUsd > 0) {
      lines.push(`Security Deposit: ${fmtUsd(breakdown.extras.depositUsd)}`);
    }
  } else {
    const displayRetail = includeVat ? retail * 1.1 : retail;
    const vatTag = includeVat ? ' (inc. 10% VAT)' : '';
    if (retail > 0) {
      lines.push(`Retail Price: ${fmtUsd(displayRetail)} / ${unit}${vatTag} (${fmtKhr(displayRetail, khrRate)})`);
      if (mode === 'trading' && breakdown.extras?.areaPerUnit > 0) {
        const perArea = displayRetail / breakdown.extras.areaPerUnit;
        lines.push(`Price per ${breakdown.extras.areaUnit}: ${fmtUsd(perArea)} / ${breakdown.extras.areaUnit} (${breakdown.extras.areaPerUnit} ${breakdown.extras.areaUnit}/${unit})`);
      }
    }
    if (wholesale > 0) {
      const displayWs = includeVat ? wholesale * 1.1 : wholesale;
      lines.push(`Wholesale / Contractor: ${fmtUsd(displayWs)} / ${unit}${vatTag}`);
    }
  }

  if (product?.stockQty != null) {
    lines.push(
      Number(product.stockQty) > 0
        ? `Availability: In stock (${product.stockQty} ${product.unit || unit})`
        : 'Availability: Made to order / Out of stock',
    );
  }
  return lines.join('\n');
}
