/**
 * IPC handlers for Purchasing ERP extensions (Purchase-In, Purchase Returns,
 * Supplier Statements & Payments, and PO KPI Summary).
 */
const ops = require('../db/purchasingOps');

function register({ expose, emitCatalogChange }) {
  expose('purchasingOps:summary', (companyId) => ops.getPurchasingSummary(companyId));
  expose('purchasingOps:listReceipts', (companyId) => ops.listReceipts(companyId));
  expose('purchasingOps:getReceipt', (id) => ops.getReceipt(id));
  expose('purchasingOps:createReceipt', (input) => {
    const rec = ops.createReceipt(input);
    emitCatalogChange({ kind: 'purchaseOrder', action: 'update', companyId: rec.companyId });
    emitCatalogChange({ kind: 'product', action: 'update', companyId: rec.companyId });
    return rec;
  });
  expose('purchasingOps:deleteReceipt', (id) => ops.deleteReceipt(id));

  expose('purchasingOps:listReturns', (companyId) => ops.listReturns(companyId));
  expose('purchasingOps:createReturn', (input) => {
    const ret = ops.createReturn(input);
    emitCatalogChange({ kind: 'purchaseOrder', action: 'update', companyId: input.companyId });
    emitCatalogChange({ kind: 'product', action: 'update', companyId: input.companyId });
    return ret;
  });
  expose('purchasingOps:deleteReturn', (id) => ops.deleteReturn(id));

  expose('purchasingOps:supplierStatements', (companyId) => ops.getSupplierStatements(companyId));
  expose('purchasingOps:supplierLedger', (arg, legacySupplierId) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const supplierId = typeof arg === 'string' ? legacySupplierId : arg?.supplierId;
    return ops.getSupplierLedger(companyId, supplierId);
  });
  expose('purchasingOps:recordSupplierPayment', (input) => {
    const res = ops.recordSupplierPayment(input);
    emitCatalogChange({ kind: 'purchaseOrder', action: 'update', companyId: input.companyId });
    return res;
  });
}

module.exports = { register };
