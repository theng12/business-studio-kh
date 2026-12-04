import { useState } from 'react';
import { Button, Input, Select } from '../../components/ui.jsx';
import { ProductPicker } from '../../components/EntityPickers.jsx';
import { IMPORT_CURRENCIES, fmtUsd } from './costMath.js';

const TRADING_UNITS = ['box', 'pcs', 'm²', 'ctn', 'set', 'kg', 'roll', 'bag', 'pallet'];
const MFG_UNITS = ['pcs', 'box', 'set', 'kg', 'liter', 'unit', 'pack'];
const FARM_UNITS = ['kg', 'ton', 'crate', 'sack', 'bunch', 'box'];

export function ModeInputs({
  mode,
  inputs,
  onChange,
  breakdown,
  products = [],
  houseKhrPerUsd,
}) {
  const [bomPickerId, setBomPickerId] = useState('');

  function patch(partial) {
    onChange({ ...inputs, ...partial });
  }

  /* ── 1. TRADING & IMPORT ──────────────────────────────────────────────── */
  if (mode === 'trading') {
    const currency = inputs.currency || 'USD';
    const isForeign = currency !== 'USD';
    const customsMode = inputs.customsMode === 'usd' ? 'usd' : 'pct';
    const extras = breakdown.extras || {};

    function handleCurrencyChange(nextCur) {
      if (nextCur === 'USD') {
        patch({ currency: 'USD', fxRate: '1' });
        return;
      }
      if (nextCur === 'KHR') {
        const khr = Number(houseKhrPerUsd) > 0 ? String(houseKhrPerUsd) : '4100';
        patch({ currency: 'KHR', fxRate: khr });
        return;
      }
      const found = IMPORT_CURRENCIES.find((c) => c.code === nextCur);
      patch({ currency: nextCur, fxRate: String(found?.defaultRate || 1) });
    }

    return (
      <div className="setup-card">
        <div className="setup-card__head">
          <div>
            <h3 className="setup-card__title">2. Import &amp; Landed Cost Breakdown</h3>
            <p className="setup-card__sub">Supplier price, FX conversion, freight, customs duty, handling, breakage, and optional area conversion.</p>
          </div>
        </div>

        <div className="cc-row-4">
          <label className="field">
            <span className="field__label">Supplier Unit Cost *</span>
            <Input
              type="number"
              min="0"
              step="0.0001"
              value={inputs.supplierUnitCost ?? ''}
              onChange={(e) => patch({ supplierUnitCost: e.target.value })}
              placeholder="0.00"
            />
          </label>
          <label className="field">
            <span className="field__label">Currency</span>
            <Select value={currency} onChange={(e) => handleCurrencyChange(e.target.value)}>
              {IMPORT_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span className="field__label">FX Rate (1 USD = ? {currency})</span>
            <Input
              type="number"
              min="0"
              step="any"
              disabled={!isForeign}
              value={isForeign ? (inputs.fxRate ?? '') : '1'}
              onChange={(e) => patch({ fxRate: e.target.value })}
            />
            {isForeign && extras.supplierUnitUsd > 0 ? (
              <span className="field__hint">= {fmtUsd(extras.supplierUnitUsd, 4)} / {inputs.unit || 'unit'}</span>
            ) : null}
          </label>
          <div className="cc-row-2" style={{ gap: 8 }}>
            <label className="field">
              <span className="field__label">Batch Qty</span>
              <Input
                type="number"
                min="1"
                step="1"
                value={inputs.batchQty ?? '100'}
                onChange={(e) => patch({ batchQty: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field__label">Unit</span>
              <Select value={inputs.unit || 'box'} onChange={(e) => patch({ unit: e.target.value })}>
                {TRADING_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </label>
          </div>
        </div>

        <hr className="cc-divider" />

        <div className="cc-row-4">
          <label className="field">
            <span className="field__label">Freight / Shipping ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.freightUsd ?? '0'}
              onChange={(e) => patch({ freightUsd: e.target.value })}
            />
            <span className="field__hint">Total for this batch</span>
          </label>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field__label">Customs / Duty</span>
              <div className="cc-seg">
                <button
                  type="button"
                  className={customsMode === 'pct' ? 'is-active' : ''}
                  onClick={() => patch({ customsMode: 'pct' })}
                >%</button>
                <button
                  type="button"
                  className={customsMode === 'usd' ? 'is-active' : ''}
                  onClick={() => patch({ customsMode: 'usd' })}
                >$</button>
              </div>
            </div>
            {customsMode === 'pct' ? (
              <Input
                type="number"
                min="0"
                max="200"
                step="0.1"
                value={inputs.customsPct ?? '0'}
                onChange={(e) => patch({ customsPct: e.target.value })}
              />
            ) : (
              <Input
                type="number"
                min="0"
                step="0.01"
                value={inputs.customsUsd ?? '0'}
                onChange={(e) => patch({ customsUsd: e.target.value })}
              />
            )}
            <span className="field__hint">
              {customsMode === 'pct'
                ? `= ${fmtUsd(extras.customsUsdComputed || 0)} on CIF`
                : 'Flat batch duty'}
            </span>
          </div>

          <label className="field">
            <span className="field__label">Unloading / Handling ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.handlingUsd ?? '0'}
              onChange={(e) => patch({ handlingUsd: e.target.value })}
            />
          </label>

          <label className="field">
            <span className="field__label">Other Fees ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.otherUsd ?? '0'}
              onChange={(e) => patch({ otherUsd: e.target.value })}
            />
          </label>
        </div>

        <div className="cc-row-3" style={{ marginTop: 12 }}>
          <label className="field">
            <span className="field__label">Breakage / Wastage (%)</span>
            <Input
              type="number"
              min="0"
              max="95"
              step="0.5"
              value={inputs.breakagePct ?? '0'}
              onChange={(e) => patch({ breakagePct: e.target.value })}
            />
            <span className="field__hint">
              Net sellable: {Number(breakdown.effectiveQty || 0).toFixed(1)} {inputs.unit || 'box'}
            </span>
          </label>

          <label className="field">
            <span className="field__label">Unit / Area Conversion (optional)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.areaPerUnit ?? ''}
              onChange={(e) => patch({ areaPerUnit: e.target.value })}
              placeholder="e.g. 1.44"
            />
            <span className="field__hint">e.g. 1.44 m² per box (tiles, flooring, fabric)</span>
          </label>

          <label className="field">
            <span className="field__label">Converted Unit Label</span>
            <Select value={inputs.areaUnit || 'm²'} onChange={(e) => patch({ areaUnit: e.target.value })}>
              <option value="m²">m² (square meter)</option>
              <option value="sqft">sq ft</option>
              <option value="pcs">pcs (pieces inside)</option>
              <option value="m">m (linear meter)</option>
              <option value="kg">kg</option>
            </Select>
          </label>
        </div>

        {extras.costPerArea != null ? (
          <div className="cc-callout" style={{ marginTop: 12 }}>
            <span>
              Area / Sub-unit Conversion: <strong>{extras.areaPerUnit} {extras.areaUnit}</strong> per {inputs.unit || 'box'}
            </span>
            <span>
              Landed Cost: <strong>{fmtUsd(extras.costPerArea, 4)} / {extras.areaUnit}</strong>
            </span>
          </div>
        ) : null}
      </div>
    );
  }

  /* ── 2. MANUFACTURING / FACTORY (BOM & YIELD) ─────────────────────────── */
  if (mode === 'manufacturing') {
    const bomLines = Array.isArray(inputs.bomLines) ? inputs.bomLines : [];
    const extras = breakdown.extras || {};

    function updateBomLine(idx, partial) {
      const next = bomLines.map((l, i) => (i === idx ? { ...l, ...partial } : l));
      patch({ bomLines: next });
    }

    function addManualBomLine() {
      const id = `bom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      patch({
        bomLines: [...bomLines, { id, productId: '', name: '', qty: '1', unit: 'kg', unitCostUsd: '' }],
      });
    }

    function addProductToBom(prodId) {
      if (!prodId) return;
      const p = products.find((x) => x.id === prodId);
      if (!p) return;
      const estCost = Number(p.costPrice ?? p.priceWholesale ?? p.priceRetail ?? 0);
      const id = `bom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cleaned = bomLines.filter((l) => l.name || Number(l.unitCostUsd) > 0);
      patch({
        bomLines: [
          ...cleaned,
          {
            id,
            productId: p.id,
            name: p.name ? `${p.sku ? `${p.sku} — ` : ''}${p.name}` : p.sku,
            qty: '1',
            unit: p.unit || 'pcs',
            unitCostUsd: estCost > 0 ? estCost.toFixed(2) : '',
          },
        ],
      });
      setBomPickerId('');
    }

    function removeBomLine(idx) {
      const next = bomLines.filter((_, i) => i !== idx);
      patch({
        bomLines: next.length ? next : [{ id: `bom-${Date.now()}`, productId: '', name: '', qty: '1', unit: 'kg', unitCostUsd: '' }],
      });
    }

    return (
      <div className="setup-card">
        <div className="setup-card__head">
          <div>
            <h3 className="setup-card__title">2. Bill of Materials (BOM) &amp; Production Yield</h3>
            <p className="setup-card__sub">Add raw materials from your catalog or manually, plus labor, overhead, packaging, and scrap %.</p>
          </div>
          <Button size="sm" onClick={addManualBomLine}>+ Add Manual Material</Button>
        </div>

        <div style={{ marginBottom: 10 }}>
          <span className="field__label" style={{ display: 'block', marginBottom: 4 }}>Quick-add Raw Material from Catalog</span>
          <ProductPicker
            products={products}
            value={bomPickerId}
            onChange={(id) => addProductToBom(id)}
            placeholder="Search raw material by SKU or name to add to BOM…"
          />
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="cc-bom-table">
            <thead>
              <tr>
                <th style={{ minWidth: 180 }}>Material / Component</th>
                <th style={{ width: 90 }}>Qty</th>
                <th style={{ width: 80 }}>Unit</th>
                <th style={{ width: 110 }}>Unit Cost ($)</th>
                <th className="num" style={{ width: 100 }}>Line Total</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {bomLines.map((line, idx) => {
                const lineTotal = (Number(line.qty) || 0) * (Number(line.unitCostUsd) || 0);
                return (
                  <tr key={line.id || idx}>
                    <td>
                      <Input
                        value={line.name ?? ''}
                        onChange={(e) => updateBomLine(idx, { name: e.target.value })}
                        placeholder="e.g. Clay powder, Glaze, Packaging film"
                      />
                    </td>
                    <td>
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        value={line.qty ?? ''}
                        onChange={(e) => updateBomLine(idx, { qty: e.target.value })}
                      />
                    </td>
                    <td>
                      <Input
                        value={line.unit ?? 'kg'}
                        onChange={(e) => updateBomLine(idx, { unit: e.target.value })}
                      />
                    </td>
                    <td>
                      <Input
                        type="number"
                        min="0"
                        step="0.0001"
                        value={line.unitCostUsd ?? ''}
                        onChange={(e) => updateBomLine(idx, { unitCostUsd: e.target.value })}
                        placeholder="0.00"
                      />
                    </td>
                    <td className="num"><strong>{fmtUsd(lineTotal)}</strong></td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => removeBomLine(idx)}
                        title="Remove material"
                      >×</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="cc-callout" style={{ marginTop: 10 }}>
          <span>Total Raw Materials (BOM):</span>
          <strong>{fmtUsd(extras.bomTotalUsd || 0)}</strong>
        </div>

        <hr className="cc-divider" />

        <div className="cc-row-3">
          <label className="field">
            <span className="field__label">Direct Labor ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.laborUsd ?? '0'}
              onChange={(e) => patch({ laborUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Factory Overhead / Energy ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.overheadUsd ?? '0'}
              onChange={(e) => patch({ overheadUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Packaging ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.packagingUsd ?? '0'}
              onChange={(e) => patch({ packagingUsd: e.target.value })}
            />
          </label>
        </div>

        <div className="cc-row-3" style={{ marginTop: 12 }}>
          <label className="field">
            <span className="field__label">Batch Output Qty *</span>
            <Input
              type="number"
              min="1"
              step="1"
              value={inputs.batchQty ?? '100'}
              onChange={(e) => patch({ batchQty: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Output Unit</span>
            <Select value={inputs.unit || 'pcs'} onChange={(e) => patch({ unit: e.target.value })}>
              {MFG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </label>
          <label className="field">
            <span className="field__label">Scrap / Reject Rate (%)</span>
            <Input
              type="number"
              min="0"
              max="95"
              step="0.5"
              value={inputs.scrapPct ?? '2'}
              onChange={(e) => patch({ scrapPct: e.target.value })}
            />
            <span className="field__hint">
              Effective yield: {(extras.yieldPct ?? 100).toFixed(1)}% ({Number(breakdown.effectiveQty || 0).toFixed(1)} good {inputs.unit || 'pcs'})
            </span>
          </label>
        </div>
      </div>
    );
  }

  /* ── 3. FARM & PLANTATION (HARVEST COST) ──────────────────────────────── */
  if (mode === 'agriculture') {
    const extras = breakdown.extras || {};
    return (
      <div className="setup-card">
        <div className="setup-card__head">
          <div>
            <h3 className="setup-card__title">2. Harvest &amp; Plantation Cost Breakdown</h3>
            <p className="setup-card__sub">Track crop inputs, labor, fuel/transport, expected yield, and post-harvest spoilage loss.</p>
          </div>
        </div>

        <div className="cc-row-3">
          <label className="field">
            <span className="field__label">Seeds / Seedlings / Inputs ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.seedsUsd ?? '0'}
              onChange={(e) => patch({ seedsUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Fertilizer / Crop Care ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.fertilizerUsd ?? '0'}
              onChange={(e) => patch({ fertilizerUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Farm &amp; Harvest Labor ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.laborUsd ?? '0'}
              onChange={(e) => patch({ laborUsd: e.target.value })}
            />
          </label>
        </div>

        <div className="cc-row-2" style={{ marginTop: 12 }}>
          <label className="field">
            <span className="field__label">Fuel / Tractor / Transport ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.fuelTransportUsd ?? '0'}
              onChange={(e) => patch({ fuelTransportUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Packaging / Crates / Other ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.otherUsd ?? '0'}
              onChange={(e) => patch({ otherUsd: e.target.value })}
            />
          </label>
        </div>

        <hr className="cc-divider" />

        <div className="cc-row-3">
          <label className="field">
            <span className="field__label">Expected Harvest Qty *</span>
            <Input
              type="number"
              min="1"
              step="1"
              value={inputs.batchQty ?? '1000'}
              onChange={(e) => patch({ batchQty: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Harvest Unit</span>
            <Select value={inputs.unit || 'kg'} onChange={(e) => patch({ unit: e.target.value })}>
              {FARM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </label>
          <label className="field">
            <span className="field__label">Post-Harvest Spoilage (%)</span>
            <Input
              type="number"
              min="0"
              max="95"
              step="0.5"
              value={inputs.spoilagePct ?? '5'}
              onChange={(e) => patch({ spoilagePct: e.target.value })}
            />
            <span className="field__hint">
              Net sellable: {Number(extras.netHarvestQty || 0).toFixed(1)} {inputs.unit || 'kg'} ({Number(extras.lossQty || 0).toFixed(1)} lost)
            </span>
          </label>
        </div>
      </div>
    );
  }

  /* ── 4. HOTELS & HOSPITALITY (ROOM / SERVICE COST) ────────────────────── */
  if (mode === 'hospitality') {
    const extras = breakdown.extras || {};
    return (
      <div className="setup-card">
        <div className="setup-card__head">
          <div>
            <h3 className="setup-card__title">2. Room / Service Cost &amp; Cambodia Hospitality Taxes</h3>
            <p className="setup-card__sub">Per-night operating cost plus Service Charge, 10% VAT, and 2% Accommodation Tax.</p>
          </div>
        </div>

        <div className="cc-row-4">
          <label className="field">
            <span className="field__label">Housekeeping &amp; Amenities ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.housekeepingUsd ?? '8'}
              onChange={(e) => patch({ housekeepingUsd: e.target.value })}
            />
            <span className="field__hint">Per room / night</span>
          </label>
          <label className="field">
            <span className="field__label">Utilities &amp; Overhead ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.utilitiesUsd ?? '6'}
              onChange={(e) => patch({ utilitiesUsd: e.target.value })}
            />
            <span className="field__hint">Power, water, Wi-Fi, staff</span>
          </label>
          <label className="field">
            <span className="field__label">Maintenance / Other ($)</span>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={inputs.maintenanceUsd ?? '4'}
              onChange={(e) => patch({ maintenanceUsd: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">Room-Nights (Batch)</span>
            <Input
              type="number"
              min="1"
              step="1"
              value={inputs.batchQty ?? '1'}
              onChange={(e) => patch({ batchQty: e.target.value })}
            />
          </label>
        </div>

        <hr className="cc-divider" />

        <div className="cc-row-2" style={{ alignItems: 'center' }}>
          <div className="cc-toggle-row">
            <label className="cc-check">
              <input
                type="checkbox"
                checked={Boolean(inputs.applyServiceCharge)}
                onChange={(e) => patch({ applyServiceCharge: e.target.checked })}
              />
              <span>Service Charge</span>
            </label>
            {inputs.applyServiceCharge ? (
              <Input
                type="number"
                min="0"
                max="50"
                step="0.5"
                style={{ width: 76 }}
                value={inputs.servicePct ?? '5'}
                onChange={(e) => patch({ servicePct: e.target.value })}
                aria-label="Service charge percent"
              />
            ) : null}
            {inputs.applyServiceCharge ? <span className="muted">%</span> : null}
          </div>

          <div className="cc-toggle-row">
            <label className="cc-check">
              <input
                type="checkbox"
                checked={Boolean(inputs.applyVat)}
                onChange={(e) => patch({ applyVat: e.target.checked })}
              />
              <span>Cambodia 10% VAT</span>
            </label>
            <label className="cc-check">
              <input
                type="checkbox"
                checked={Boolean(inputs.applyAccomTax)}
                onChange={(e) => patch({ applyAccomTax: e.target.checked })}
              />
              <span>2% Accommodation Tax</span>
            </label>
          </div>
        </div>

        <div className="cc-callout" style={{ marginTop: 12 }}>
          <span>
            Guest Tax Stack: Service <strong>{extras.servicePct || 0}%</strong> · VAT <strong>{extras.vatPct || 0}%</strong> · Accom Tax <strong>{extras.accomTaxPct || 0}%</strong>
          </span>
          <span>
            Total Guest Multiplier: <strong>×{(extras.guestTotalMultiplier || 1).toFixed(4)}</strong>
          </span>
        </div>
      </div>
    );
  }

  /* ── 5. PROPERTY & EQUIPMENT RENTALS ──────────────────────────────────── */
  const extras = breakdown.extras || {};
  return (
    <div className="setup-card">
      <div className="setup-card__head">
        <div>
          <h3 className="setup-card__title">2. Asset Lease, Utilization &amp; Rental Tiers</h3>
          <p className="setup-card__sub">Compute break-even daily/monthly cost and suggested daily, weekly, and monthly rental rates.</p>
        </div>
      </div>

      <div className="cc-row-4">
        <label className="field">
          <span className="field__label">Asset / Lease Monthly ($)</span>
          <Input
            type="number"
            min="0"
            step="0.01"
            value={inputs.monthlyCostUsd ?? '450'}
            onChange={(e) => patch({ monthlyCostUsd: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field__label">Maintenance / Insurance ($)</span>
          <Input
            type="number"
            min="0"
            step="0.01"
            value={inputs.maintenanceUsd ?? '60'}
            onChange={(e) => patch({ maintenanceUsd: e.target.value })}
          />
          <span className="field__hint">Per month</span>
        </label>
        <label className="field">
          <span className="field__label">Expected Utilization (%)</span>
          <Input
            type="number"
            min="5"
            max="100"
            step="1"
            value={inputs.utilizationPct ?? '70'}
            onChange={(e) => patch({ utilizationPct: e.target.value })}
          />
          <span className="field__hint">≈ {Number(extras.effectiveDaysPerMonth || 0).toFixed(1)} billable days/mo</span>
        </label>
        <label className="field">
          <span className="field__label">Security Deposit ($)</span>
          <Input
            type="number"
            min="0"
            step="1"
            value={inputs.depositUsd ?? '200'}
            onChange={(e) => patch({ depositUsd: e.target.value })}
          />
          <span className="field__hint">Refundable</span>
        </label>
      </div>

      <div className="cc-row-3" style={{ marginTop: 12 }}>
        <label className="field">
          <span className="field__label">Number of Units / Assets</span>
          <Input
            type="number"
            min="1"
            step="1"
            value={inputs.batchQty ?? '1'}
            onChange={(e) => patch({ batchQty: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field__label">Weekly Bundle Discount (%)</span>
          <Input
            type="number"
            min="0"
            max="60"
            step="1"
            value={inputs.weeklyDiscountPct ?? '10'}
            onChange={(e) => patch({ weeklyDiscountPct: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field__label">Monthly Bundle Discount (%)</span>
          <Input
            type="number"
            min="0"
            max="70"
            step="1"
            value={inputs.monthlyDiscountPct ?? '20'}
            onChange={(e) => patch({ monthlyDiscountPct: e.target.value })}
          />
        </label>
      </div>

      <div className="cc-callout" style={{ marginTop: 12 }}>
        <span>Break-even Daily Cost: <strong>{fmtUsd(extras.breakevenDaily || 0)} / day</strong></span>
        <span>Break-even Monthly Cost: <strong>{fmtUsd(extras.breakevenMonthly || 0)} / month</strong></span>
      </div>
    </div>
  );
}
