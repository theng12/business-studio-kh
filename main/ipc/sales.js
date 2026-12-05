/**
 * IPC handlers for the Selling / Sales ERP module.
 */
const sales = require('../db/sales');

function register({ expose, emitCatalogChange }) {
  expose('sales:listDocs', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return sales.listDocs(companyId, opts);
  });
  expose('sales:getDoc', (id) => sales.getDoc(id));
  expose('sales:createDoc', (input) => {
    const doc = sales.createDoc(input);
    emitCatalogChange({ kind: 'sales', action: 'create', id: doc.id, companyId: doc.companyId });
    if (doc.stockApplied) {
      emitCatalogChange({ kind: 'product', action: 'update', companyId: doc.companyId });
    }
    return doc;
  });
  expose('sales:updateDoc', (arg, legacyPatch) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const patch = (typeof arg === 'string' ? legacyPatch : arg?.patch) || {};
    const doc = sales.updateDoc(id, patch);
    emitCatalogChange({ kind: 'sales', action: 'update', id: doc.id, companyId: doc.companyId });
    return doc;
  });
  expose('sales:convertDoc', (arg, legacyTargetDocType) => {
    const sourceId = typeof arg === 'string' ? arg : arg?.sourceId;
    const targetDocType = typeof arg === 'string' ? legacyTargetDocType : arg?.targetDocType;
    const doc = sales.convertDoc(sourceId, targetDocType);
    emitCatalogChange({ kind: 'sales', action: 'create', id: doc.id, companyId: doc.companyId });
    return doc;
  });
  expose('sales:deleteDoc', (id) => {
    const existing = sales.getDoc(id);
    const ok = sales.deleteDoc(id);
    if (ok && existing) {
      emitCatalogChange({ kind: 'sales', action: 'delete', id, companyId: existing.companyId });
    }
    return ok;
  });

  expose('sales:listPromotions', (companyId) => sales.listPromotions(companyId));
  expose('sales:savePromotion', (input) => {
    const p = sales.savePromotion(input);
    emitCatalogChange({ kind: 'sales', action: 'update', companyId: p.companyId });
    return p;
  });
  expose('sales:deletePromotion', (id) => sales.deletePromotion(id));

  expose('sales:listPriceRules', (companyId) => sales.listPriceRules(companyId));
  expose('sales:savePriceRule', (input) => {
    const r = sales.savePriceRule(input);
    emitCatalogChange({ kind: 'sales', action: 'update', companyId: r.companyId });
    return r;
  });
  expose('sales:deletePriceRule', (id) => sales.deletePriceRule(id));

  expose('sales:listPayments', (documentId) => sales.listPayments(documentId));
  expose('sales:recordPayment', (input) => {
    const res = sales.recordPayment(input);
    emitCatalogChange({ kind: 'sales', action: 'update', id: res.doc.id, companyId: res.doc.companyId });
    return res;
  });
}

module.exports = { register };
