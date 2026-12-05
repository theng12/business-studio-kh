/**
 * IPC handlers for Phase 4: E-Commerce Storefront, Bakong KHQR, Telegram Channel, and Document Layout Designer.
 */
const ecom = require('../db/ecommerce');
const companies = require('../db/companies');
const { renderKhqrPngDataUrl } = require('../util/khqr');
const { assetDataUri } = require('../studioRenderer');

function decodeBase64DataUrl(dataUrl) {
  const s = String(dataUrl || '');
  const idx = s.indexOf(',');
  const b64 = idx >= 0 ? s.slice(idx + 1) : s;
  return Buffer.from(b64, 'base64');
}

function extractId(arg) {
  if (typeof arg === 'string') return arg;
  if (arg && typeof arg === 'object') return arg.id;
  return null;
}

function register({ expose, emitCatalogChange }) {
  expose('ecommerce:getSettings', (companyId) => ecom.getSettings(companyId));
  expose('ecommerce:saveSettings', (arg, legacyPatch) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const patch = (typeof arg === 'string' ? legacyPatch : arg?.patch) || {};
    return ecom.saveSettings(companyId, patch);
  });
  expose('ecommerce:listOrders', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return ecom.listOrders(companyId, opts);
  });
  expose('ecommerce:createOrder', (arg, legacyInput) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const input = (typeof arg === 'string' ? legacyInput : arg?.input) || {};
    return ecom.createOrder(companyId, input);
  });
  expose('ecommerce:updateOrderStatus', (arg, legacyPatch) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const patch = (typeof arg === 'string' ? legacyPatch : arg?.patch) || {};
    return ecom.updateOrderStatus(id, patch);
  });
  expose('ecommerce:convertOrderToInvoice', (orderId) => ecom.convertOrderToInvoice(orderId));
  expose('ecommerce:listLayouts', (arg) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    return ecom.listLayouts(companyId);
  });
  expose('ecommerce:saveLayout', (arg1, arg2, arg3) => {
    let saved;
    if (arg1 && typeof arg1 === 'object') {
      saved = ecom.saveLayout(arg1.companyId, arg1.docType, arg1.input || arg1);
    } else {
      saved = ecom.saveLayout(arg1, arg2, arg3 || {});
    }
    if (emitCatalogChange && saved) {
      emitCatalogChange('document_layout', 'update', saved.id || saved.docType, {
        companyId: saved.companyId,
        docType: saved.docType,
      });
    }
    return saved;
  });
  expose('ecommerce:listLayoutPresets', (arg1, arg2) => {
    if (arg1 && typeof arg1 === 'object') {
      return ecom.listLayoutPresets(arg1.companyId, arg1.docType || null);
    }
    return ecom.listLayoutPresets(arg1, arg2 || null);
  });
  expose('ecommerce:saveLayoutPreset', (input) => {
    const isUpdate = Boolean(input && input.id);
    const saved = ecom.saveLayoutPreset(input || {});
    if (emitCatalogChange && saved) {
      emitCatalogChange('document_layout_preset', isUpdate ? 'update' : 'create', saved.id, {
        companyId: saved.companyId,
        docType: saved.docType,
      });
    }
    return saved;
  });
  expose('ecommerce:setDefaultLayoutPreset', (arg) => {
    const updated = ecom.setDefaultLayoutPreset(extractId(arg));
    if (emitCatalogChange && updated) {
      emitCatalogChange('document_layout_preset', 'update', updated.id, {
        companyId: updated.companyId,
        docType: updated.docType,
      });
    }
    return updated;
  });
  expose('ecommerce:deleteLayoutPreset', (arg) => {
    const id = extractId(arg);
    const res = ecom.deleteLayoutPreset(id);
    if (emitCatalogChange && res && res.deleted) {
      emitCatalogChange('document_layout_preset', 'delete', id);
    }
    return res;
  });
  expose('ecommerce:sendTelegramTest', (arg, legacyMessage) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const message = typeof arg === 'string' ? legacyMessage : arg?.message;
    return ecom.sendTelegramTest(companyId, message);
  });
  expose('ecommerce:khqrPreview', async (opts = {}) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (o.imagePath && typeof o.imagePath === 'string' && o.imagePath.trim()) {
      const dataUrl = assetDataUri(o.imagePath.trim());
      if (dataUrl) return { payload: '', dataUrl };
    }
    return renderKhqrPngDataUrl(o);
  });
  expose('ecommerce:sendTelegramPhoto', async (arg = {}) => {
    const cid = arg.companyId || companies.getActiveId();
    const buffer = decodeBase64DataUrl(arg.dataUrl);
    return ecom.sendTelegramPhoto(cid, {
      buffer,
      fileName: arg.fileName || 'image.png',
      mime: arg.mime || 'image/png',
      caption: arg.caption || '',
    });
  });
  expose('ecommerce:sendTelegramDocument', async (arg = {}) => {
    const cid = arg.companyId || companies.getActiveId();
    const buffer = decodeBase64DataUrl(arg.dataUrl);
    return ecom.sendTelegramDocument(cid, {
      buffer,
      fileName: arg.fileName || 'document.pdf',
      mime: arg.mime || 'application/pdf',
      caption: arg.caption || '',
    });
  });
}

module.exports = { register };
