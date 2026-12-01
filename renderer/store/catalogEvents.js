// Catalog-change event plumbing shared by the bootstrap subscriber and
// the `applyPendingRemoteChanges` action. Kept here (not on the store)
// because it owns module-level debounce timers that must persist across
// hot reloads / re-bootstraps.

/**
 * Coalesce bursts of catalog-changed events so we refetch ONCE per
 * affected slice even if 30 product updates land in 200ms. The map
 * keys are slice names ("products", "brands", ...); values are the
 * timer handle for the pending refetch.
 */
const _catalogRefreshTimers = new Map();
function logSoft(what, err) {
  // Not fatal — the in-memory state is still correct — but a silent stale
  // value is how "the app is showing the wrong thing" bugs start.
  console.warn(`[soft-failure] ${what}:`, err?.message || err);
}

export function scheduleSliceRefresh(slice, fn) {
  if (_catalogRefreshTimers.has(slice)) return; // already queued
  const t = setTimeout(() => {
    _catalogRefreshTimers.delete(slice);
    try { fn(); } catch (err) { logSoft('catalog refresh', err); }
  }, 250);
  _catalogRefreshTimers.set(slice, t);
}

/**
 * Products refresh for a catalog event, skipped when the list was already
 * fetched after the event arrived. The usual case is our own edit:
 * `updateProduct` refreshes the list as soon as the save returns, and the
 * edit's own `catalog:changed` echo would then refetch the same rows. The
 * check is against the LATEST event coalesced into this timer, so a second
 * change landing after that fetch still refreshes; an edit from another Mac
 * has no local fetch after it and always refreshes.
 */
let _productsInvalidation = 0;
function scheduleProductsRefresh(get) {
  _productsInvalidation = get().noteProductsInvalidated?.() ?? 0;
  scheduleSliceRefresh('products', () => {
    if (_productsInvalidation && get().productsFreshThrough?.(_productsInvalidation)) return;
    get().refreshProducts();
  });
}

/**
 * v0.22.2: route a single `catalog:changed` event to the right
 * refresh actions. Called from two places:
 *
 *   (a) the live subscriber, when the originating user is the
 *       *receiver* themselves (self-events) — applies immediately
 *       so my own edits land without delay;
 *   (b) `applyPendingRemoteChanges()`, when the user clicks the
 *       "N updates available" banner — replays a synthetic
 *       "everything" refresh to drain the queue in one batch.
 *
 * `scheduleSliceRefresh` debounces so a burst of 30 catalog events
 * (e.g. a bulk update) collapses to a single refetch per affected
 * slice. Keep this dispatcher branch-light — anything fancier
 * (e.g. per-id surgical patching) belongs in the slice's own
 * refresh method, not here.
 */
export function applyCatalogEvent(get, evt) {
  const kind = evt?.kind;
  if (!kind) return;
  switch (kind) {
    case 'product':
      scheduleProductsRefresh(get);
      scheduleSliceRefresh('dashboard', () => get().refreshDashboard());
      break;
    case 'images':
      // v0.49.43: per-product tick during a bulk run (autocrop / enhance /
      // re-encode emit one `{ batch: true }` event per product). Refresh ONLY
      // the open product's strip and skip the grid + dashboard refetch — the
      // server fires a single non-batch event at the end of the run that
      // drives those once. Without this, a dozens-of-products run fanned out
      // into one 3-RPC refetch per product and tripped the server's own
      // /api/rpc rate limiter (120 calls / 10s).
      if (evt.batch) {
        if (evt.id && evt.id === get().activeProductId) {
          scheduleSliceRefresh('workspaceImages', () => {
            get().refreshWorkspaceImages(evt.id).catch(() => {});
          });
        }
        break;
      }
      // Image add/remove/setMain changes the products grid (cover thumb
      // + image count chip) and, if we happen to be viewing the same
      // product in the workspace, the workspace strip too.
      scheduleProductsRefresh(get);
      scheduleSliceRefresh('dashboard', () => get().refreshDashboard());
      if (evt.id && evt.id === get().activeProductId) {
        scheduleSliceRefresh('workspaceImages', () => {
          get().refreshWorkspaceImages(evt.id).catch(() => {});
        });
      }
      break;
    case 'brand':
      scheduleSliceRefresh('brands', () => get().refreshBrands());
      scheduleSliceRefresh('dashboard', () => get().refreshDashboard());
      // Brand rename/delete affects product rows that reference it.
      scheduleProductsRefresh(get);
      break;
    case 'category':
      scheduleSliceRefresh('categories', () => get().refreshCategories());
      scheduleProductsRefresh(get);
      break;
    case 'productOption':
      // 0.1.129: Color / Unit / Country pick-lists changed (here or on another
      // Mac) — refetch so every open editor sees the new option.
      scheduleSliceRefresh('productOptions', () => get().refreshProductOptions?.());
      break;
    case 'purchaseOrder':
    case 'supplier':
      // A received/edited PO changes landed costs; the Library's Cost column
      // keys its refetch on poRevision.
      scheduleSliceRefresh('poRevision', () => get().bumpPoRevision?.());
      break;
    case 'company':
      scheduleSliceRefresh('companies', () => get().refreshCompanies());
      break;
    case 'aiGallery':
      // Refresh the gallery for the specific product the entry belongs
      // to. The extra `productId` field (set by the emitter in ai.js
      // and queueRunner.js) tells us which slice to refetch even when
      // `evt.id` is the gallery-entry id rather than the product id.
      {
        const pid = evt.productId ?? null;
        if (pid) {
          scheduleSliceRefresh(`aiGallery:${pid}`, () => get().refreshAiGalleryFor(pid));
        }
        // Promotion writes a new product image; refresh products too.
        if (evt.op === 'promote') {
          scheduleProductsRefresh(get);
        }
      }
      break;
    default:
      // Unknown kind: ignore. Forward-compat — newer servers may emit
      // event kinds an older client doesn't know about; better to
      // silently skip than crash the listener.
      break;
  }
}
