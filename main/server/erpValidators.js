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

const optionalCompanyId = (a) => (a == null || isString(a)) ? true : 'companyId must be a string';
const companyOrOpts = (a) => (a == null || isString(a) || isObject(a)) ? true : 'expected companyId string or options object';
const stringOrObject = (label = 'argument') => (a) => (isString(a) || isObject(a)) ? true : `${label} must be a string or object`;
const requireId = (label = 'id') => (a) => isString(a) ? true : `${label} must be a string`;
const requireScalarOrObjId = (label = 'id') => (a) => (isString(a) || (isObject(a) && isString(a.id))) ? true : `${label} is required`;
const requireObject = (label = 'payload') => (a) => isObject(a) ? true : `${label} must be an object`;

const ERP_VALIDATORS = {
  /* Accounting & People Overview */
  'accounting:listAccounts':   optionalCompanyId,
  'accounting:createAccount':  stringOrObject('account payload'),
  'accounting:listJournals':   companyOrOpts,
  'accounting:postJournal':    stringOrObject('journal payload'),
  'accounting:reverseJournal': stringOrObject('entryId'),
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
  'customers:get':                 stringOrObject('customer id'),
  'customers:save':                requireObject('customer payload'),
  'customers:delete':              requireId('customer id'),
  'customers:listGroups':          optionalCompanyId,
  'customers:saveGroup':           requireObject('customer group payload'),
  'customers:deleteGroup':         requireId('group id'),
  'customers:statements':          optionalCompanyId,
  'customers:ledger':              stringOrObject('companyId'),
  'customers:getLoyaltySettings':  optionalCompanyId,
  'customers:saveLoyaltySettings': requireObject('loyalty settings'),
  'customers:adjustLoyalty':       requireObject('loyalty adjustment'),
  'customers:listLoyaltyLedger':   stringOrObject('companyId'),
  'reports:executive':             companyOrOpts,

  /* E-Commerce Storefront & Channels */
  'ecommerce:getSettings':           optionalCompanyId,
  'ecommerce:saveSettings':          stringOrObject('settings patch'),
  'ecommerce:listOrders':            companyOrOpts,
  'ecommerce:createOrder':           stringOrObject('order payload'),
  'ecommerce:updateOrderStatus':     stringOrObject('order status update'),
  'ecommerce:convertOrderToInvoice': requireId('order id'),
  'ecommerce:sendTelegramTest':      companyOrOpts,

  /* Inventory ERP & Overviews */
  'inventory:overview':             companyOrOpts,
  'inventory:productOverview':      companyOrOpts,
  'inventory:salesOverview':        companyOrOpts,
  'inventory:listStock':            companyOrOpts,
  'inventory:listTransfers':        companyOrOpts,
  'inventory:getTransfer':          requireId('transfer id'),
  'inventory:createTransfer':       requireObject('transfer payload'),
  'inventory:updateTransfer':       stringOrObject('transfer update'),
  'inventory:transitionTransfer':   stringOrObject('transfer transition'),
  'inventory:deleteTransfer':       requireId('transfer id'),
  'inventory:listAdjustments':      companyOrOpts,
  'inventory:getAdjustment':        requireId('adjustment id'),
  'inventory:createAdjustment':     requireObject('adjustment payload'),
  'inventory:updateAdjustment':     stringOrObject('adjustment update'),
  'inventory:transitionAdjustment': stringOrObject('adjustment transition'),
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
  'purchasingOps:supplierLedger':        stringOrObject('companyId'),
  'purchasingOps:recordSupplierPayment': requireObject('payment payload'),

  /* Sales & Promotions */
  'sales:listDocs':        companyOrOpts,
  'sales:getDoc':          requireId('sales document id'),
  'sales:createDoc':       requireObject('sales document payload'),
  'sales:updateDoc':       stringOrObject('sales document update'),
  'sales:convertDoc':      stringOrObject('sales document convert'),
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
