/**
 * IPC handlers for Inventory ERP + Sales/Product Overviews.
 */
const inv = require('../db/inventory');

function unpackCompanyOpts(arg, legacyOpts) {
  if (typeof arg === 'string') return [arg, legacyOpts || {}];
  return [arg?.companyId, arg?.opts || {}];
}

function register({ expose, emitCatalogChange }) {
  expose('inventory:overview', (arg, opts) => inv.getInventoryOverview(...unpackCompanyOpts(arg, opts)));
  expose('inventory:productOverview', (arg, opts) => inv.getProductOverview(...unpackCompanyOpts(arg, opts)));
  expose('inventory:salesOverview', (arg, opts) => inv.getSalesOverview(...unpackCompanyOpts(arg, opts)));
  expose('inventory:listStock', (arg, opts) => inv.listStock(...unpackCompanyOpts(arg, opts)));
  expose('inventory:listTransfers', (arg, opts) => inv.listTransfers(...unpackCompanyOpts(arg, opts)));
  expose('inventory:getTransfer', (id) => inv.getTransfer(id));
  expose('inventory:createTransfer', (input) => {
    const res = inv.createTransfer(input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: input.companyId });
    return res;
  });
  expose('inventory:updateTransfer', (arg, legacyInput) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const input = (typeof arg === 'string' ? legacyInput : arg?.input) || {};
    const res = inv.updateTransfer(id, input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:transitionTransfer', (arg, legacyAction, legacyPayload) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const action = typeof arg === 'string' ? legacyAction : arg?.action;
    const payload = (typeof arg === 'string' ? legacyPayload : arg?.payload) || {};
    const res = inv.transitionTransfer(id, action, payload);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:deleteTransfer', (id) => inv.deleteTransfer(id));
  expose('inventory:listAdjustments', (arg, opts) => inv.listAdjustments(...unpackCompanyOpts(arg, opts)));
  expose('inventory:getAdjustment', (id) => inv.getAdjustment(id));
  expose('inventory:createAdjustment', (input) => {
    const res = inv.createAdjustment(input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: input.companyId });
    return res;
  });
  expose('inventory:updateAdjustment', (arg, legacyInput) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const input = (typeof arg === 'string' ? legacyInput : arg?.input) || {};
    const res = inv.updateAdjustment(id, input);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:transitionAdjustment', (arg, legacyAction, legacyPayload) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const action = typeof arg === 'string' ? legacyAction : arg?.action;
    const payload = (typeof arg === 'string' ? legacyPayload : arg?.payload) || {};
    const res = inv.transitionAdjustment(id, action, payload);
    emitCatalogChange({ kind: 'product', action: 'update', companyId: res?.companyId });
    return res;
  });
  expose('inventory:deleteAdjustment', (id) => inv.deleteAdjustment(id));
  expose('inventory:listMovements', (arg, opts) => inv.listMovements(...unpackCompanyOpts(arg, opts)));
  expose('inventory:expiryReport', (companyId) => inv.listExpiringProducts(companyId));
}

module.exports = { register };
