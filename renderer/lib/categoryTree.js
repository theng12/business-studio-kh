/**
 * Pure hierarchical category tree utilities shared by Categories Manager,
 * Product Library, and Product Form.
 *
 * Every function is pure, handles missing/orphan `parentId` safely by
 * promoting orphans to root level, and guards against cycles.
 */

function compareCategories(a, b) {
  return String(a?.name ?? '').localeCompare(String(b?.name ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function toCount(value) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Build a cycle-safe hierarchical tree from a flat array of category rows.
 *
 * @param {Array<object>} categories
 * @returns {{
 *   roots: Array<object>,
 *   byId: Map<string, object>,
 *   childrenByParent: Map<string | null, Array<object>>,
 * }}
 */
export function buildCategoryTree(categories) {
  const list = Array.isArray(categories)
    ? categories.filter((c) => c && c.id != null && c.id !== '')
    : [];

  const rawById = new Map();
  for (const cat of list) {
    rawById.set(cat.id, cat);
  }

  // Group raw categories by effective parent (orphans & self-parents become roots).
  const rawChildren = new Map();
  const pushRaw = (parentKey, cat) => {
    let bucket = rawChildren.get(parentKey);
    if (!bucket) {
      bucket = [];
      rawChildren.set(parentKey, bucket);
    }
    bucket.push(cat);
  };

  for (const cat of rawById.values()) {
    const pid = cat.parentId ?? null;
    const effectiveParent = pid && pid !== cat.id && rawById.has(pid) ? pid : null;
    pushRaw(effectiveParent, cat);
  }

  for (const bucket of rawChildren.values()) {
    bucket.sort(compareCategories);
  }

  const byId = new Map();
  const childrenByParent = new Map();
  const placed = new Set();

  function buildNode(cat, depth, parentPath) {
    placed.add(cat.id);
    const name = String(cat.name ?? '');
    const pathLabel = parentPath ? `${parentPath} › ${name}` : name;
    const indentedLabel = depth === 0 ? name : `${'— '.repeat(depth)}${name}`;
    const treeLabel = depth === 0 ? name : `${'\u00A0\u00A0'.repeat(depth)}└ ${name}`;

    const rawKids = rawChildren.get(cat.id) ?? [];
    const childNodes = [];
    for (const kid of rawKids) {
      if (placed.has(kid.id)) continue; // cycle guard
      childNodes.push(buildNode(kid, depth + 1, pathLabel));
    }

    const ownCount = toCount(cat.productCount);
    const totalProductCount = childNodes.reduce(
      (sum, child) => sum + child.totalProductCount,
      ownCount,
    );

    const node = {
      ...cat,
      parentId: cat.parentId ?? null,
      depth,
      pathLabel,
      indentedLabel,
      treeLabel,
      children: childNodes,
      hasChildren: childNodes.length > 0,
      totalProductCount,
    };

    byId.set(node.id, node);
    childrenByParent.set(node.id, childNodes);
    return node;
  }

  const roots = [];
  for (const rootCat of rawChildren.get(null) ?? []) {
    if (placed.has(rootCat.id)) continue;
    roots.push(buildNode(rootCat, 0, ''));
  }

  // Promote any remaining nodes trapped in pure cycles (e.g. A -> B -> A) to roots.
  if (placed.size < rawById.size) {
    const remaining = Array.from(rawById.values())
      .filter((c) => !placed.has(c.id))
      .sort(compareCategories);
    for (const cat of remaining) {
      if (placed.has(cat.id)) continue;
      roots.push(buildNode(cat, 0, ''));
    }
  }

  childrenByParent.set(null, roots);
  return { roots, byId, childrenByParent };
}

/**
 * Return a depth-first ordered flat array of category tree nodes.
 * Each node carries `depth`, `pathLabel`, `indentedLabel`, `treeLabel`,
 * `totalProductCount`, and `hasChildren`.
 *
 * @param {Array<object>} categories
 * @returns {Array<object>}
 */
export function flattenCategoryTree(categories) {
  const { roots } = buildCategoryTree(categories);
  const flat = [];
  function visit(nodes) {
    for (const node of nodes) {
      flat.push(node);
      if (node.children.length > 0) visit(node.children);
    }
  }
  visit(roots);
  return flat;
}

/**
 * Return a Set containing `categoryId` and all of its descendant category IDs.
 *
 * @param {Array<object>} categories
 * @param {string | null | undefined} categoryId
 * @returns {Set<string>}
 */
export function getDescendantIds(categories, categoryId) {
  const result = new Set();
  if (categoryId == null || categoryId === '') return result;
  result.add(categoryId);

  const { byId } = buildCategoryTree(categories);
  const start = byId.get(categoryId);
  if (!start) return result;

  const stack = [...start.children];
  while (stack.length > 0) {
    const node = stack.pop();
    if (result.has(node.id)) continue;
    result.add(node.id);
    for (const child of node.children) {
      stack.push(child);
    }
  }
  return result;
}

/**
 * Return a Set of category IDs that cannot be chosen as a parent for `movingIds`
 * (every moving ID itself plus all of its descendants).
 *
 * @param {Array<object>} categories
 * @param {Iterable<string> | string | null | undefined} movingIds
 * @returns {Set<string>}
 */
export function getInvalidParentIds(categories, movingIds) {
  const invalid = new Set();
  if (!movingIds) return invalid;

  const ids = typeof movingIds === 'string'
    ? [movingIds]
    : Array.from(movingIds);

  if (ids.length === 0) return invalid;

  const { byId } = buildCategoryTree(categories);
  const stack = [];

  for (const id of ids) {
    if (id == null || id === '' || invalid.has(id)) continue;
    invalid.add(id);
    const node = byId.get(id);
    if (node) {
      for (const child of node.children) stack.push(child);
    }
  }

  while (stack.length > 0) {
    const node = stack.pop();
    if (invalid.has(node.id)) continue;
    invalid.add(node.id);
    for (const child of node.children) stack.push(child);
  }

  return invalid;
}
