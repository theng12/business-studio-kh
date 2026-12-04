/**
 * IPC handlers for Inventory ERP + Sales/Product Overviews.
 */
const inv = require('../db/inventory');

function register({ expose, emitCatalogChange }) {
  expose('inventory:overview', (companyId, opts) => inv.getInventoryOverview(companyId, opts || {}));
  expose('inventory:productOverview', (companyId, opts) => inv.getProductOverview(companyId, opts || {}));
  expose('inventory:salesOverview', (companyId, opts) => inv.getSalesOverview(companyId, opts || {}));
  expose('inventory:listStock', (companyId, opts) => inv.listStock(companyId, opts || {}));
  expose('inventory:listTransfers', (companyId, opts) => inv.listTransfers(companyId, opts || {}));
  expose('inventory:getTransfer', (id) => inv.getTransfer(id));
  expose('inventory:createTransfer', (input) => {
    const res = inv.createTransfer(input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: input.companyId });
    return res;
  });
  expose('inventory:updateTransfer', (id, input) => {
    const res = inv.updateTransfer(id, input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:transitionTransfer', (id, action, payload) => {
    const res = inv.transitionTransfer(id, action, payload || {});
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:deleteTransfer', (id) => inv.deleteTransfer(id));
  expose('inventory:listAdjustments', (companyId, opts) => inv.listAdjustments(companyId, opts || {}));
  expose('inventory:getAdjustment', (id) => inv.getAdjustment(id));
  expose('inventory:createAdjustment', (input) => {
    const res = inv.createAdjustment(input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: input.companyId });
    return res;
  });
  expose('inventory:updateAdjustment', (id, input) => {
    const res = inv.updateAdjustment(id, input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:transitionAdjustment', (id, action, payload) => {
    const res = inv.transitionAdjustment(id, action, payload || {});
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:deleteAdjustment', (id) => inv.deleteAdjustment(id));
  expose('inventory:listMovements', (companyId, opts) => inv.listMovements(companyId, opts || {}));
  expose('inventory:expiryReport', (companyId) => inv.listExpiringProducts(companyId));
}

module.exports = { register };
