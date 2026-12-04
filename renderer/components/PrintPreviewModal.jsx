/**
 * Global Print Preview & Isolated Paper-Size Printing Modal.
 *
 * Supports:
 *   - A4 (210 × 297 mm)
 *   - A5 (148 × 210 mm)
 *   - 80mm POS Thermal Receipt
 *   - 58mm Mini POS Thermal Receipt
 *   - Custom (any width × height in mm)
 *
 * Loads the company's saved Document Layout (Invoice & Doc Designer) + Bakong KHQR
 * settings automatically, renders a live WYSIWYG preview, and prints via an isolated
 * iframe with explicit `@page` CSS so the app sidebar/modals never leak onto paper.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/index.js';
import { Button, Input, Modal, Select } from './ui.jsx';
import { computeLoyaltyEarned } from '../lib/loyaltyMath.js';

const PAPER_PRESETS = {
  A4: { label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297, thermal: false, previewPx: 595 },
  A5: { label: 'A5 (148 × 210 mm)', widthMm: 148, heightMm: 210, thermal: false, previewPx: 440 },
  '80mm': { label: '80mm POS Receipt', widthMm: 80, heightMm: 297, thermal: true, previewPx: 302 },
  '58mm': { label: '58mm POS Receipt', widthMm: 58, heightMm: 297, thermal: true, previewPx: 230 },
  custom: { label: 'Custom Size (mm)', widthMm: 210, heightMm: 297, thermal: false, previewPx: 520 },
};

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mapDocTypeToLayoutKey(docType) {
  if (docType === 'pos' || docType === 'receipt') return 'receipt';
  if (docType === 'quotation') return 'quotation';
  if (docType === 'delivery') return 'delivery';
  if (docType === 'purchase_order') return 'purchase_order';
  return 'invoice';
}

function buildDocumentHtml({ doc, layout, khqr, khqrDataUrl, loyaltySettings, loyaltyCustomer, paperSize, customW, customH, reportTitle, reportSubtitle, reportSections }) {
  const preset = PAPER_PRESETS[paperSize] || PAPER_PRESETS.A4;
  const wMm = paperSize === 'custom' ? Math.max(40, Number(customW) || 210) : preset.widthMm;
  const hMm = paperSize === 'custom' ? Math.max(40, Number(customH) || 297) : preset.heightMm;
  const isThermal = preset.thermal || wMm <= 90;
  const accent = layout?.accentColor || '#111827';
  const companyTitle = layout?.companyTitle || 'KT Ceramic';
  const companySubtitle = layout?.companySubtitle || '';
  const companyAddress = layout?.companyAddress || '';
  const companyPhone = layout?.companyPhone || '';
  const taxId = layout?.taxId || '';
  const footerTerms = layout?.footerTerms || '';
  const bankDetails = layout?.bankDetails || '';

  const pageRule = isThermal
    ? `@page { size: ${wMm}mm auto; margin: 3mm; }`
    : `@page { size: ${wMm}mm ${hMm}mm; margin: 10mm; }`;

  const baseCss = `
    ${pageRule}
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${isThermal ? '8px' : '22px'};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Khmer", sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: ${isThermal ? '11px' : '12px'};
      line-height: 1.45;
    }
    .hdr {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border-bottom: 3px solid ${accent};
      padding-bottom: ${isThermal ? '8px' : '12px'};
      margin-bottom: ${isThermal ? '10px' : '14px'};
      ${isThermal ? 'flex-direction: column; text-align: center; align-items: center;' : ''}
    }
    .co-title { font-size: ${isThermal ? '15px' : '19px'}; font-weight: 800; color: ${accent}; }
    .muted { color: #6b7280; font-size: ${isThermal ? '10px' : '11px'}; }
    .doc-type { font-size: ${isThermal ? '12px' : '16px'}; font-weight: 800; text-transform: uppercase; color: ${accent}; }
    .meta-box {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
      ${isThermal ? 'flex-direction: column; gap: 4px;' : ''}
    }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th {
      background: #f9fafb;
      border-bottom: 1px solid #d1d5db;
      text-align: left;
      padding: ${isThermal ? '4px 2px' : '7px 6px'};
      font-size: ${isThermal ? '10px' : '11px'};
      text-transform: uppercase;
      color: #4b5563;
    }
    td {
      border-bottom: 1px solid #f3f4f6;
      padding: ${isThermal ? '4px 2px' : '7px 6px'};
      vertical-align: top;
    }
    .num { text-align: right; white-space: nowrap; }
    .free-pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 99px;
      background: #d1fae5;
      color: #065f46;
      font-size: 9px;
      font-weight: 700;
    }
    .kit-pill {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 4px;
      background: #e0f2fe;
      color: #0369a1;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.03em;
    }
    .bundle-sub-row td {
      background: #f9fafb;
      border-bottom: 1px dashed #e5e7eb;
      padding-top: ${isThermal ? '2px' : '4px'};
      padding-bottom: ${isThermal ? '2px' : '4px'};
      font-size: ${isThermal ? '10px' : '11px'};
      color: #4b5563;
    }
    .totals-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      ${isThermal ? 'flex-direction: column;' : ''}
    }
    .totals { min-width: ${isThermal ? '100%' : '200px'}; text-align: right; }
    .tot-row { display: flex; justify-content: space-between; gap: 16px; padding: 2px 0; }
    .tot-grand {
      font-size: ${isThermal ? '14px' : '16px'};
      font-weight: 800;
      color: ${accent};
      border-top: 2px solid #e5e7eb;
      margin-top: 4px;
      padding-top: 5px;
    }
    .khqr {
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 8px 10px;
      display: inline-block;
      background: #fafafa;
      font-size: 10px;
    }
    .sigs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      margin-top: 32px;
      text-align: center;
      font-size: 10px;
      color: #6b7280;
    }
    .sig-line { border-top: 1px solid #9ca3af; padding-top: 5px; }
    .footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #e5e7eb;
      text-align: center;
      font-size: 10px;
      color: #6b7280;
    }
    .sec-title { font-size: 13px; font-weight: 700; margin: 14px 0 6px; color: ${accent}; }
  `;

  if (reportSections) {
    const sectionsHtml = reportSections.map((sec) => `
      <div class="sec-title">${escHtml(sec.title)}</div>
      <table>
        <thead>
          <tr>
            ${(sec.headers || []).map((h, i) => `<th class="${i > 0 ? 'num' : ''}">${escHtml(h)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${(sec.rows || []).map((r) => `
            <tr>
              ${r.map((cell, i) => `<td class="${i > 0 ? 'num' : ''}">${escHtml(cell)}</td>`).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    `).join('');

    return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(reportTitle || 'Report')}</title><style>${baseCss}</style></head><body>
      <div class="hdr">
        <div>
          <div class="co-title">${escHtml(companyTitle)}</div>
          ${companyAddress ? `<div class="muted">${escHtml(companyAddress)}</div>` : ''}
        </div>
        <div style="text-align:${isThermal ? 'center' : 'right'}">
          <div class="doc-type">${escHtml(reportTitle || 'Report')}</div>
          ${reportSubtitle ? `<div class="muted">${escHtml(reportSubtitle)}</div>` : ''}
          <div class="muted">Printed: ${new Date().toISOString().slice(0, 10)}</div>
        </div>
      </div>
      ${sectionsHtml}
      <div class="footer">${escHtml(companyTitle)} · Business Studio KH</div>
    </body></html>`;
  }

  const lines = doc?.lines || [];
  const docLabel = (doc?.docType || 'invoice').replace('_', ' ');
  const showSku = !isThermal && (layout?.showSku !== false);
  const showTax = Boolean(layout?.showTaxRow && Number(doc?.taxTotal) > 0);
  const showKhqr = Boolean(layout?.showKhqr && (khqr?.khqrEnabled || khqr?.khqrAccountId || khqr?.khqrImagePath));
  const showSigs = !isThermal && (layout?.showSignatureLines !== false);
  const dateStr = doc?.createdAt ? new Date(doc.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  const rowsHtml = lines.map((l) => {
    const isFree = Number(l.lineTotal) === 0 || Number(l.unitPrice) === 0;
    const bundleSelections = Array.isArray(l.bundleSelections) && l.bundleSelections.length > 0 ? l.bundleSelections : null;
    const parentRow = `
      <tr>
        ${showSku ? `<td class="muted">${escHtml(l.sku || '')}</td>` : ''}
        <td>
          <strong>${escHtml(l.name || l.sku || 'Item')}</strong>
          ${bundleSelections ? ' <span class="kit-pill">KIT</span>' : ''}
          ${isFree ? ' <span class="free-pill">FREE</span>' : ''}
        </td>
        <td class="num">${escHtml(l.qty)}${l.unit ? ` ${escHtml(l.unit)}` : ''}</td>
        <td class="num">${fmtUsd(l.unitPrice)}</td>
        <td class="num"><strong>${isFree ? '$ 0.00' : fmtUsd(l.lineTotal)}</strong></td>
      </tr>
    `;
    if (!bundleSelections) return parentRow;
    const subRows = bundleSelections.map((sel) => {
      const compQty = Math.round(((Number(l.qty) || 1) * (Number(sel.qtyPerBundle) || 1)) * 1000) / 1000;
      const compLabel = `${escHtml(compQty)} × ${escHtml(sel.name || sel.sku || 'Component')}${sel.slotName ? ` <span class="muted">(${escHtml(sel.slotName)})</span>` : ''}`;
      if (showSku) {
        return `
          <tr class="bundle-sub-row">
            <td class="muted" style="font-size:10px;">${escHtml(sel.sku || '')}</td>
            <td colspan="4" style="padding-left:24px;"><span class="muted">↳</span> ${compLabel}</td>
          </tr>
        `;
      }
      return `
        <tr class="bundle-sub-row">
          <td colspan="4" style="padding-left:${isThermal ? '12px' : '24px'};"><span class="muted">↳</span> ${compLabel}</td>
        </tr>
      `;
    }).join('');
    return `${parentRow}${subRows}`;
  }).join('');

  // Loyalty points display: honor saved Designer loyalty_points block if present,
  // or fall back to loyaltySettings.showOnInvoice when enabled and customer is linked.
  let loyaltyBlockCfg = null;
  if (layout?.layoutJson && typeof layout.layoutJson === 'string') {
    try {
      const parsed = JSON.parse(layout.layoutJson);
      if (Array.isArray(parsed?.blocks)) {
        loyaltyBlockCfg = parsed.blocks.find((b) => b.type === 'loyalty_points') || null;
      }
    } catch { /* ignore */ }
  }
  const canShowLoyalty = (doc?.docType === 'invoice' || doc?.docType === 'pos')
    && Boolean(loyaltyCustomer?.id)
    && Boolean(loyaltySettings?.enabled)
    && (loyaltyBlockCfg ? loyaltyBlockCfg.visible !== false : loyaltySettings?.showOnInvoice !== false);

  let loyaltyHtml = '';
  if (canShowLoyalty) {
    const calc = computeLoyaltyEarned({
      invoiceTotalUsd: Number(doc?.grandTotal) || 0,
      currentPoints: loyaltyCustomer.loyaltyPoints || 0,
      settings: loyaltySettings,
    });
    const pendingPayment = loyaltySettings.awardTiming === 'on_paid' && doc?.status !== 'paid';
    const heading = loyaltyBlockCfg?.heading || 'Loyalty & Rewards';
    const showTier = loyaltyBlockCfg ? loyaltyBlockCfg.showTier !== false : true;
    const showEarned = loyaltyBlockCfg ? loyaltyBlockCfg.showEarned !== false : true;
    const showMult = loyaltyBlockCfg ? loyaltyBlockCfg.showMultiplier !== false : true;
    const showBal = loyaltyBlockCfg ? loyaltyBlockCfg.showBalance !== false : true;
    const showExp = loyaltyBlockCfg ? loyaltyBlockCfg.showExpiry !== false : true;

    const parts = [];
    if (showEarned) {
      const ptsStr = `${calc.earnedPoints.toLocaleString(undefined, { maximumFractionDigits: 2 })} pts`;
      const multStr = showMult && calc.effectiveMultiplier > 1 ? ` (${calc.effectiveMultiplier}×)` : '';
      parts.push(pendingPayment
        ? `<span>Pending on payment: <strong>+${escHtml(ptsStr + multStr)}</strong></span>`
        : `<span>Earned on invoice: <strong>+${escHtml(ptsStr + multStr)}</strong></span>`);
    }
    if (showBal) {
      parts.push(`<span>Balance: <strong>${escHtml(Number(loyaltyCustomer.loyaltyPoints || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }))} pts</strong></span>`);
    }
    if (showExp && loyaltySettings.expiryEnabled && loyaltyCustomer.loyaltyExpiresAt) {
      const expStr = new Date(loyaltyCustomer.loyaltyExpiresAt).toISOString().slice(0, 10);
      parts.push(`<span class="muted">Expires: ${escHtml(expStr)}</span>`);
    }

    if (parts.length > 0 || showTier) {
      loyaltyHtml = `
        <div style="margin-top:12px;border:1px dashed ${accent};border-radius:6px;padding:${isThermal ? '6px 8px' : '8px 12px'};background:#f8fafc;font-size:${isThermal ? '10px' : '11px'};">
          <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;color:${accent};margin-bottom:3px;">
            <span>★ ${escHtml(heading)}</span>
            ${showTier && calc.tier?.name ? `<span>Tier: ${escHtml(calc.tier.name)}</span>` : ''}
          </div>
          ${parts.length > 0 ? `<div style="display:flex;flex-wrap:wrap;gap:${isThermal ? '6px' : '14px'};align-items:center;">${parts.join('')}</div>` : ''}
        </div>
      `;
    }
  }

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(doc?.docNumber || 'Document')}</title><style>${baseCss}</style></head><body>
    <div class="hdr">
      <div>
        <div class="co-title">${layout?.showLogo !== false ? '■ ' : ''}${escHtml(companyTitle)}</div>
        ${companySubtitle ? `<div class="muted">${escHtml(companySubtitle)}</div>` : ''}
        ${companyAddress ? `<div class="muted">${escHtml(companyAddress)}</div>` : ''}
        ${(companyPhone || taxId) ? `<div class="muted">${escHtml(companyPhone)}${companyPhone && taxId ? ' · ' : ''}${taxId ? `VAT TIN: ${escHtml(taxId)}` : ''}</div>` : ''}
      </div>
      <div style="text-align:${isThermal ? 'center' : 'right'}">
        <div class="doc-type">${escHtml(docLabel)}</div>
        <div><strong>${escHtml(doc?.docNumber || '')}</strong></div>
        <div class="muted">Date: ${escHtml(dateStr)}</div>
        ${doc?.validUntil ? `<div class="muted">Valid until: ${escHtml(doc.validUntil)}</div>` : ''}
      </div>
    </div>

    <div class="meta-box">
      <div>
        <div class="muted">Bill To / Customer</div>
        <div><strong>${escHtml(doc?.customerName || 'Walk-in Customer')}</strong></div>
        ${doc?.customerPhone ? `<div class="muted">${escHtml(doc.customerPhone)}</div>` : ''}
        ${doc?.customerAddress ? `<div class="muted">${escHtml(doc.customerAddress)}</div>` : ''}
      </div>
      ${doc?.paymentMethod ? `<div style="text-align:${isThermal ? 'left' : 'right'}"><div class="muted">Payment</div><div><strong>${escHtml(String(doc.paymentMethod).toUpperCase())}</strong></div></div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          ${showSku ? '<th>SKU</th>' : ''}
          <th>Item</th>
          <th class="num">Qty</th>
          <th class="num">Price</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="totals-wrap">
      <div>
        ${showKhqr ? `
          <div class="khqr">
            <strong style="color:#e1232e">BAKONG KHQR</strong><br/>
            ${khqrDataUrl ? `<img src="${khqrDataUrl}" alt="Bakong KHQR" style="width:96px;height:96px;object-fit:contain;display:block;margin:4px auto;background:#fff;border-radius:4px;padding:2px;" />` : ''}
            ${escHtml(khqr?.khqrMerchantName || companyTitle)}<br/>
            ${khqr?.khqrAccountId ? `ID: <strong>${escHtml(khqr.khqrAccountId)}</strong><br/>` : ''}
            <span class="muted">${escHtml(khqr?.khqrQrNote || 'Scan to pay')}</span>
          </div>
        ` : ''}
        ${bankDetails ? `<div class="muted" style="margin-top:6px">${escHtml(bankDetails)}</div>` : ''}
        ${doc?.notes ? `<div class="muted" style="margin-top:6px"><strong>Notes:</strong> ${escHtml(doc.notes)}</div>` : ''}
      </div>
      <div class="totals">
        <div class="tot-row"><span class="muted">Subtotal</span><span>${fmtUsd(doc?.subtotal ?? doc?.grandTotal)}</span></div>
        ${Number(doc?.discountTotal) > 0 ? `<div class="tot-row"><span class="muted">Discount</span><span>− ${fmtUsd(doc.discountTotal)}</span></div>` : ''}
        ${showTax ? `<div class="tot-row"><span class="muted">VAT (10%)</span><span>${fmtUsd(doc.taxTotal)}</span></div>` : ''}
        <div class="tot-row tot-grand"><span>Total</span><span>${fmtUsd(doc?.grandTotal)}</span></div>
        ${Number(doc?.paidTotal) > 0 ? `<div class="tot-row"><span class="muted">Paid</span><span>${fmtUsd(doc.paidTotal)}</span></div>` : ''}
        ${(doc?.docType === 'invoice' || doc?.docType === 'order') && Number(doc?.grandTotal) - Number(doc?.paidTotal || 0) > 0.01
          ? `<div class="tot-row"><span class="muted">Balance Due</span><strong>${fmtUsd(Math.max(0, Number(doc.grandTotal) - Number(doc.paidTotal || 0)))}</strong></div>`
          : ''}
      </div>
    </div>

    ${loyaltyHtml}

    ${showSigs ? `
      <div class="sigs">
        <div class="sig-line">Customer Signature</div>
        <div class="sig-line">Authorized Seller</div>
      </div>
    ` : ''}

    ${footerTerms ? `<div class="footer">${escHtml(footerTerms)}</div>` : ''}
  </body></html>`;
}

export function PrintPreviewModal({
  open,
  onClose,
  doc = null,
  defaultPaperSize,
  reportTitle,
  reportSubtitle,
  reportSections,
}) {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const [layout, setLayout] = useState(null);
  const [khqr, setKhqr] = useState(null);
  const [khqrDataUrl, setKhqrDataUrl] = useState('');
  const [loyaltySettings, setLoyaltySettings] = useState(null);
  const [loyaltyCustomer, setLoyaltyCustomer] = useState(null);
  const [paperSize, setPaperSize] = useState(defaultPaperSize || 'A4');
  const [customW, setCustomW] = useState('210');
  const [customH, setCustomH] = useState('297');

  useEffect(() => {
    if (!open || !activeCompanyId) return;
    const layoutKey = mapDocTypeToLayoutKey(doc?.docType);
    const wantsLoyalty = doc?.docType === 'invoice' || doc?.docType === 'pos';
    Promise.all([
      window.api.ecommerce?.listLayouts?.(activeCompanyId).catch(() => []),
      window.api.ecommerce?.getSettings?.(activeCompanyId).catch(() => null),
      wantsLoyalty ? window.api.customers?.getLoyaltySettings?.(activeCompanyId).catch(() => null) : Promise.resolve(null),
      wantsLoyalty && doc?.customerId ? window.api.customers?.get?.(doc.customerId).catch(() => null) : Promise.resolve(null),
    ]).then(([layouts, settings, loySettings, loyCust]) => {
      const found = (Array.isArray(layouts) ? layouts : []).find((l) => l.docType === layoutKey) || null;
      setLayout(found);
      setKhqr(settings);
      setKhqrDataUrl('');
      setLoyaltySettings(loySettings || null);
      setLoyaltyCustomer(loyCust || null);
      if (defaultPaperSize) setPaperSize(defaultPaperSize);
      else if (found?.paperSize && PAPER_PRESETS[found.paperSize]) setPaperSize(found.paperSize);
      else setPaperSize(doc?.docType === 'pos' ? '80mm' : 'A4');
      if (settings && (settings.khqrEnabled || settings.khqrAccountId || settings.khqrImagePath)) {
        window.api.ecommerce?.khqrPreview?.({
          imagePath: settings.khqrImagePath || '',
          accountId: settings.khqrAccountId || '',
          merchantName: settings.khqrMerchantName || found?.companyTitle || 'KT Ceramic',
          merchantCity: settings.khqrMerchantCity || 'Phnom Penh',
          amount: Number(doc?.grandTotal) > 0 ? Number(doc.grandTotal) : 0,
          currency: settings.khqrCurrency || 'USD',
        }).then((res) => {
          if (res?.dataUrl) setKhqrDataUrl(res.dataUrl);
        }).catch(() => {});
      }
    });
  }, [open, activeCompanyId, doc?.docType, doc?.customerId, doc?.grandTotal, defaultPaperSize]);

  const html = useMemo(() => {
    if (!open) return '';
    return buildDocumentHtml({
      doc,
      layout,
      khqr,
      khqrDataUrl,
      loyaltySettings,
      loyaltyCustomer,
      paperSize,
      customW,
      customH,
      reportTitle,
      reportSubtitle,
      reportSections,
    });
  }, [open, doc, layout, khqr, khqrDataUrl, loyaltySettings, loyaltyCustomer, paperSize, customW, customH, reportTitle, reportSubtitle, reportSections]);

  function handlePrint() {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const idoc = iframe.contentWindow?.document;
    if (!idoc) { document.body.removeChild(iframe); return; }
    idoc.open();
    idoc.write(html);
    idoc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 150);
  }

  const preset = PAPER_PRESETS[paperSize] || PAPER_PRESETS.A4;
  const previewWidth = paperSize === 'custom'
    ? Math.max(240, Math.min(680, Math.round((Number(customW) || 210) * 2.8)))
    : preset.previewPx;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Print Preview${doc?.docNumber ? ` — ${doc.docNumber}` : reportTitle ? ` — ${reportTitle}` : ''}`}
      size="xl"
      confirmOnDirty={false}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', paddingBottom: 10, borderBottom: '1px solid var(--c-border)' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span className="muted">Paper Size:</span>
            <Select value={paperSize} onChange={(e) => setPaperSize(e.target.value)} style={{ width: 195 }}>
              {Object.entries(PAPER_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </Select>
          </label>
          {paperSize === 'custom' ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <Input type="number" min="40" max="420" value={customW} onChange={(e) => setCustomW(e.target.value)} style={{ width: 72 }} aria-label="Width mm" />
              <span>×</span>
              <Input type="number" min="40" max="600" value={customH} onChange={(e) => setCustomH(e.target.value)} style={{ width: 72 }} aria-label="Height mm" />
              <span className="muted">mm</span>
            </div>
          ) : null}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>Close</Button>
            <Button variant="primary" onClick={handlePrint}>Print Document</Button>
          </div>
        </div>

        <div style={{ background: '#e5e7eb', borderRadius: 8, padding: 18, display: 'flex', justifyContent: 'center', maxHeight: '64vh', overflow: 'auto' }}>
          <iframe
            title="Print preview"
            srcDoc={html}
            style={{
              width: previewWidth,
              minHeight: preset.thermal ? 420 : 560,
              background: '#ffffff',
              border: 'none',
              borderRadius: 4,
              boxShadow: '0 6px 22px rgba(0,0,0,0.14)',
            }}
          />
        </div>
      </div>
    </Modal>
  );
}
