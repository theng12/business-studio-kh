/**
 * Pure guard helpers for keyboard shortcuts (split out of ShortcutsModal.jsx so
 * pure editors and tests do not pull in UI/Sidebar dependencies).
 */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);

export function modalDialogOpen(doc) {
  try { return !!doc?.querySelector?.('[role="dialog"][aria-modal="true"]'); }
  catch { return false; }
}

export function isTextEntry(el) {
  if (!el || typeof el !== 'object') return false;
  if (el.isContentEditable) return true;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has(String(el.type || 'text').toLowerCase());
  return false;
}

export function shortcutBlocked(target, doc) {
  return modalDialogOpen(doc) || isTextEntry(target);
}
