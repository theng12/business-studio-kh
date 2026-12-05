/**
 * IPC handlers for Customers CRM, Loyalty, AR Statements, and Executive Reports Hub.
 */
const cust = require('../db/customers');

function register({ expose }) {
  expose('customers:overview', (companyId) => cust.getCustomerOverview(companyId));
  expose('customers:list', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return cust.listCustomers(companyId, opts);
  });
  expose('customers:get', (id) => cust.getCustomer(id));
  expose('customers:save', (input) => cust.saveCustomer(input));
  expose('customers:delete', (id) => cust.deleteCustomer(id));

  expose('customers:listGroups', (companyId) => cust.listGroups(companyId));
  expose('customers:saveGroup', (input) => cust.saveGroup(input));
  expose('customers:deleteGroup', (id) => cust.deleteGroup(id));

  expose('customers:statements', (companyId) => cust.getCustomerStatements(companyId));
  expose('customers:ledger', (arg, legacyCustomerId) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const customerId = typeof arg === 'string' ? legacyCustomerId : arg?.customerId;
    return cust.getCustomerLedger(companyId, customerId);
  });

  expose('customers:getLoyaltySettings', (companyId) => cust.getLoyaltySettings(companyId));
  expose('customers:saveLoyaltySettings', (input) => cust.saveLoyaltySettings(input));
  expose('customers:adjustLoyalty', (input) => cust.adjustLoyaltyPoints(input));
  expose('customers:listLoyaltyLedger', (arg, legacyCustomerId) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const customerId = typeof arg === 'string' ? legacyCustomerId : arg?.customerId;
    return cust.listLoyaltyLedger(companyId, customerId);
  });

  expose('reports:executive', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return cust.getExecutiveReports(companyId, opts);
  });
}

module.exports = { register };
