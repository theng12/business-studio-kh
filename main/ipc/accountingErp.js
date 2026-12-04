/**
 * IPC handlers for Accounting ERP Statements, Manual Journals, Cambodia 10% VAT, and People Overview.
 */
const acct = require('../db/accountingErp');

function register({ expose }) {
  expose('accounting:listAccounts', (companyId) => acct.listChartOfAccounts(companyId));
  expose('accounting:createAccount', (companyId, input) => acct.createAccount(companyId, input));
  expose('accounting:listJournals', (companyId, opts) => acct.listJournals(companyId, opts || {}));
  expose('accounting:postJournal', (companyId, input) => acct.postManualJournal(companyId, input));
  expose('accounting:reverseJournal', (entryId, reason) => acct.reverseJournal(entryId, reason));
  expose('accounting:statements', (companyId, opts) => acct.getFinancialStatements(companyId, opts || {}));
  expose('accounting:vatReturn', (companyId, opts) => acct.getVatReturn(companyId, opts || {}));
  expose('people:overview', (companyId) => acct.getPeopleOverview(companyId));
}

module.exports = { register };
