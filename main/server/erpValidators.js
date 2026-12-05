/**
 * ERP module argument validators (`accounting:*`, `costCalc:*`, `customers:*`,
 * `ecommerce:*`, `inventory:*`, `people:overview`, `purchasingOps:*`,
 * `reports:executive`, `sales:*`).
 *
 * Consulted by `getValidator()` in `main/server/validators.js` and tracked by
 * `test/validatorCoverage.test.js`.
 */

const isString = (v) => typeof v === 'string';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNullableString = (v) => v == null || isString(v);
const isNullableObject = (v) => v == null || isObject(v);

const optionalCompanyId = (a) => (a == null || isString(a)) ? true : 'companyId must be a string';
const companyOrOpts = (a) => {
  if (a == null || isString(a)) return true;
  if (!isObject(a)) return 'expected companyId string or { companyId, opts }';
  if (!isNullableString(a.companyId)) return 'companyId must be a string';
  if (!isNullableObject(a.opts)) return 'opts must be an object';
  return true;
};
const companyAndSubObject = (field) => (a) => {
  if (isString(a)) return true;
  if (!isObject(a)) return `expected { companyId, ${field} }`;
  if (!isNullableString(a.companyId)) return 'companyId must be a string';
  if (!isNullableObject(a[field])) return `${field} must be an object`;
  return true;
};
const idAndSubObject = (field) => (a) => {
  if (isString(a)) return true;
  if (!isObject(a)) return `expected { id, ${field} }`;
  if (!isString(a.id) || !a.id) return 'id is required';
  if (!isNullableObject(a[field])) return `${field} must be an object`;
  return true;
};
const idTransition = (a) => {
  if (isString(a)) return true;
  if (!isObject(a)) return 'expected { id, action, payload }';
  if (!isString(a.id) || !a.id) return 'id is required';
  if (!isString(a.action) || !a.action) return 'action is required';
  if (!isNullableObject(a.payload)) return 'payload must be an object';
  return true;
};
const companyAndEntityId = (field) => (a) => {
  if (isString(a)) return true;
  if (!isObject(a)) return `expected { companyId, ${field} }`;
  if (!isNullableString(a.companyId)) return 'companyId must be a string';
  if (!isNullableString(a[field])) return `${field} must be a string`;
  return true;
};
const requireId = (label = 'id') => (a) => isString(a) ? true : `${label} must be a string`;
const requireScalarOrObjId = (label = 'id') => (a) => (isString(a) || (isObject(a) && isString(a.id))) ? true : `${label} is required`;
const requireObject = (label = 'payload') => (a) => isObject(a) ? true : `${label} must be an object`;

const ERP_VALIDATORS = {
  /* Accounting & People Overview */
  'accounting:listAccounts':   optionalCompanyId,
  'accounting:createAccount':  companyAndSubObject('input'),
  'accounting:listJournals':   companyOrOpts,
  'accounting:postJournal':    companyAndSubObject('input'),
  'accounting:reverseJournal': (a) => {
    if (isString(a)) return true;
    if (!isObject(a) || !isString(a.entryId) || !a.entryId) return 'entryId is required';
    if (!isNullableString(a.reason)) return 'reason must be a string';
    return true;
  },
  'accounting:statements':     companyOrOpts,
  'accounting:vatReturn':      companyOrOpts,
  'people:overview':           optionalCompanyId,

  /* Cost Calculator */
  'costCalc:list':        companyOrOpts,
  'costCalc:get':         requireScalarOrObjId('cost calculation id'),
  'costCalc:save':        requireObject('cost calculation payload'),
  'costCalc:duplicate':   requireScalarOrObjId('cost calculation id'),
  'costCalc:markApplied': requireScalarOrObjId('cost calculation id'),
  'costCalc:delete':      requireScalarOrObjId('cost calculation id'),

  /* Customers CRM, Loyalty & Executive Reports */
  'customers:overview':            optionalCompanyId,
  'customers:list':                companyOrOpts,
  'customers:get':                 requireId('customer id'),
  'customers:save':                requireObject('customer payload'),
  'customers:delete':              requireId('customer id'),
  'customers:listGroups':          optionalCompanyId,
  'customers:saveGroup':           requireObject('customer group payload'),
  'customers:deleteGroup':         requireId('group id'),
  'customers:statements':          optionalCompanyId,
  'customers:ledger':              companyAndEntityId('customerId'),
  'customers:getLoyaltySettings':  optionalCompanyId,
  'customers:saveLoyaltySettings': requireObject('loyalty settings'),
  'customers:adjustLoyalty':       requireObject('loyalty adjustment'),
  'customers:listLoyaltyLedger':   companyAndEntityId('customerId'),
  'reports:executive':             companyOrOpts,

  /* E-Commerce Storefront & Channels */
  'ecommerce:getSettings':           optionalCompanyId,
  'ecommerce:saveSettings':          companyAndSubObject('patch'),
  'ecommerce:listOrders':            companyOrOpts,
  'ecommerce:createOrder':           companyAndSubObject('input'),
  'ecommerce:updateOrderStatus':     idAndSubObject('patch'),
  'ecommerce:convertOrderToInvoice': requireId('order id'),
  'ecommerce:sendTelegramTest': (a) => {
    if (a == null || isString(a)) return true;
    if (!isObject(a)) return 'expected { companyId, message }';
    if (!isNullableString(a.companyId)) return 'companyId must be a string';
    if (!isNullableString(a.message)) return 'message must be a string';
    return true;
  },

  /* Inventory ERP & Overviews */
  'inventory:overview':             companyOrOpts,
  'inventory:productOverview':      companyOrOpts,
  'inventory:salesOverview':        companyOrOpts,
  'inventory:listStock':            companyOrOpts,
  'inventory:listTransfers':        companyOrOpts,
  'inventory:getTransfer':          requireId('transfer id'),
  'inventory:createTransfer':       requireObject('transfer payload'),
  'inventory:updateTransfer':       idAndSubObject('input'),
  'inventory:transitionTransfer':   idTransition,
  'inventory:deleteTransfer':       requireId('transfer id'),
  'inventory:listAdjustments':      companyOrOpts,
  'inventory:getAdjustment':        requireId('adjustment id'),
  'inventory:createAdjustment':     requireObject('adjustment payload'),
  'inventory:updateAdjustment':     idAndSubObject('input'),
  'inventory:transitionAdjustment': idTransition,
  'inventory:deleteAdjustment':     requireId('adjustment id'),
  'inventory:listMovements':        companyOrOpts,
  'inventory:expiryReport':         optionalCompanyId,

  /* Purchasing ERP extensions */
  'purchasingOps:summary':               optionalCompanyId,
  'purchasingOps:listReceipts':          optionalCompanyId,
  'purchasingOps:getReceipt':            requireId('receipt id'),
  'purchasingOps:createReceipt':         requireObject('receipt payload'),
  'purchasingOps:deleteReceipt':         requireId('receipt id'),
  'purchasingOps:listReturns':           optionalCompanyId,
  'purchasingOps:createReturn':          requireObject('return payload'),
  'purchasingOps:deleteReturn':          requireId('return id'),
  'purchasingOps:supplierStatements':    optionalCompanyId,
  'purchasingOps:supplierLedger':        companyAndEntityId('supplierId'),
  'purchasingOps:recordSupplierPayment': requireObject('payment payload'),

  /* Sales & Promotions */
  'sales:listDocs':        companyOrOpts,
  'sales:getDoc':          requireId('sales document id'),
  'sales:createDoc':       requireObject('sales document payload'),
  'sales:updateDoc':       idAndSubObject('patch'),
  'sales:convertDoc': (a) => {
    if (isString(a)) return true;
    if (!isObject(a)) return 'expected { sourceId, targetDocType }';
    if (!isString(a.sourceId) || !a.sourceId) return 'sourceId is required';
    if (!isString(a.targetDocType) || !a.targetDocType) return 'targetDocType is required';
    return true;
  },
  'sales:deleteDoc':       requireId('sales document id'),
  'sales:listPromotions':  optionalCompanyId,
  'sales:savePromotion':   requireObject('promotion payload'),
  'sales:deletePromotion': requireId('promotion id'),
  'sales:listPriceRules':  optionalCompanyId,
  'sales:savePriceRule':   requireObject('price rule payload'),
  'sales:deletePriceRule': requireId('price rule id'),
  'sales:listPayments':    requireId('sales document id'),
  'sales:recordPayment':   requireObject('payment payload'),
};

module.exports = { ERP_VALIDATORS };
