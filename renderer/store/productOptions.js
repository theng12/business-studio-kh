// Product pick-lists (Color / Finish, Unit, Country of origin) — per-company
// option lists the product editor lets the owner pick from and add to.

const EMPTY = { color_finish: [], unit: [], country: [] };
let refreshSeq = 0;

function group(rows) {
  const out = { color_finish: [], unit: [], country: [] };
  for (const row of rows ?? []) {
    if (out[row.kind]) out[row.kind].push(row);
  }
  return out;
}

export function createProductOptionsSlice(set, get) {
  return {
    productOptions: EMPTY,

    async refreshProductOptions() {
      if (!window.api?.productOptions?.list) return;
      const seq = ++refreshSeq;
      const companyId = get().activeCompanyId;
      if (!companyId) { set({ productOptions: EMPTY }); return; }
      try {
        const rows = await window.api.productOptions.list(companyId);
        if (seq === refreshSeq && get().activeCompanyId === companyId) {
          set({ productOptions: group(rows) });
        }
      } catch (err) {
        if (seq === refreshSeq && get().activeCompanyId === companyId) {
          get().addToast(err.message, 'error');
        }
      }
    },

    async createProductOption({ kind, name }) {
      const companyId = get().activeCompanyId;
      if (!companyId) throw new Error('Select a company first');
      const created = await window.api.productOptions.create({ companyId, kind, name });
      await get().refreshProductOptions();
      return created;
    },

    async removeProductOption(id) {
      if (!id) return null;
      const removed = await window.api.productOptions.remove(id);
      await get().refreshProductOptions();
      return removed;
    },
  };
}
