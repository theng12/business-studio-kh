/**
 * IPC handlers for Accounting ERP Statements, Manual Journals, Cambodia 10% VAT, and People Overview.
 */
const acct = require('../db/accountingErp');

function register({ expose }) {
  expose('accounting:listAccounts', (companyId) => acct.listChartOfAccounts(companyId));
  expose('accounting:createAccount', (arg, legacyInput) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const input = (typeof arg === 'string' ? legacyInput : arg?.input) || {};
    return acct.createAccount(companyId, input);
  });
  expose('accounting:listJournals', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return acct.listJournals(companyId, opts);
  });
  expose('accounting:postJournal', (arg, legacyInput) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const input = (typeof arg === 'string' ? legacyInput : arg?.input) || {};
    return acct.postManualJournal(companyId, input);
  });
  expose('accounting:reverseJournal', (arg, legacyReason) => {
    const entryId = typeof arg === 'string' ? arg : arg?.entryId;
    const reason = typeof arg === 'string' ? legacyReason : arg?.reason;
    return acct.reverseJournal(entryId, reason);
  });
  expose('accounting:statements', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return acct.getFinancialStatements(companyId, opts);
  });
  expose('accounting:vatReturn', (arg, legacyOpts) => {
    const companyId = typeof arg === 'string' ? arg : arg?.companyId;
    const opts = (typeof arg === 'string' ? legacyOpts : arg?.opts) || {};
    return acct.getVatReturn(companyId, opts);
  });
  expose('people:overview', (companyId) => acct.getPeopleOverview(companyId));
}

module.exports = { register };
