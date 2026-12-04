/**
 * IPC handlers for the Multi-Industry Cost Calculator.
 */
const costCalc = require('../db/costCalculations');

function extractId(arg) {
  if (typeof arg === 'string') return arg;
  if (arg && typeof arg === 'object') return arg.id;
  return null;
}

function register({ expose, emitCatalogChange }) {
  expose('costCalc:list', (arg) => {
    if (typeof arg === 'string') {
      return costCalc.list(arg, {});
    }
    const payload = arg && typeof arg === 'object' ? arg : {};
    const opts = payload.opts && typeof payload.opts === 'object'
      ? payload.opts
      : {
          businessMode: payload.businessMode,
          status: payload.status,
          search: payload.search,
        };
    return costCalc.list(payload.companyId, opts);
  });

  expose('costCalc:get', (arg) => costCalc.get(extractId(arg)));

  expose('costCalc:save', (input) => {
    const isUpdate = Boolean(input && input.id);
    const saved = costCalc.save(input);
    emitCatalogChange('cost_calculation', isUpdate ? 'update' : 'create', saved.id, {
      companyId: saved.companyId,
    });
    return saved;
  });

  expose('costCalc:duplicate', (arg) => {
    const dup = costCalc.duplicate(extractId(arg));
    emitCatalogChange('cost_calculation', 'create', dup.id, {
      companyId: dup.companyId,
    });
    return dup;
  });

  expose('costCalc:markApplied', (arg) => {
    const updated = costCalc.markApplied(extractId(arg));
    emitCatalogChange('cost_calculation', 'update', updated.id, {
      companyId: updated.companyId,
    });
    return updated;
  });

  expose('costCalc:delete', (arg) => {
    const id = extractId(arg);
    const res = costCalc.delete(id);
    if (res && res.deleted) {
      emitCatalogChange('cost_calculation', 'delete', id);
    }
    return res;
  });
}

module.exports = { register };
