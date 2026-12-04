/**
 * IPC handlers for Customers CRM, Loyalty, AR Statements, and Executive Reports Hub.
 */
const cust = require('../db/customers');

function register({ expose }) {
  expose('customers:overview', (companyId) => cust.getCustomerOverview(companyId));
  expose('customers:list', (companyId, opts) => cust.listCustomers(companyId, opts || {}));
  expose('customers:get', (id) => cust.getCustomer(id));
  expose('customers:save', (input) => cust.saveCustomer(input));
  expose('customers:delete', (id) => cust.deleteCustomer(id));

  expose('customers:listGroups', (companyId) => cust.listGroups(companyId));
  expose('customers:saveGroup', (input) => cust.saveGroup(input));
  expose('customers:deleteGroup', (id) => cust.deleteGroup(id));

  expose('customers:statements', (companyId) => cust.getCustomerStatements(companyId));
  expose('customers:ledger', (companyId, customerId) => cust.getCustomerLedger(companyId, customerId));

  expose('customers:getLoyaltySettings', (companyId) => cust.getLoyaltySettings(companyId));
  expose('customers:saveLoyaltySettings', (input) => cust.saveLoyaltySettings(input));
  expose('customers:adjustLoyalty', (input) => cust.adjustLoyaltyPoints(input));
  expose('customers:listLoyaltyLedger', (companyId, customerId) => cust.listLoyaltyLedger(companyId, customerId));

  expose('reports:executive', (companyId, opts) => cust.getExecutiveReports(companyId, opts || {}));
}

module.exports = { register };
