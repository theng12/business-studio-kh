import { useCallback, useEffect, useId, useRef, useState } from 'react';

/**
 * Join class names, skipping falsy parts. Exported so screens that build a
 * className from flags don't each grow their own copy.
 */
export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

/*
 * UI pass, 2026-10: the four form primitives MERGE a caller's `className` with their
 * base classes. They used to spread `{...props}` after `className`, so any
 * caller that passed one (e.g. `<Button variant="primary" className="x">`)
 * silently lost `btn btn--primary` and rendered as a bare browser button —
 * the unstyled "Save all" in the Bulk table and the Support CTA.
 *
 * Button sizes: `size="sm"` for dense rows (table rows, card footers);
 * `block` stretches it to the container's width (label stays centred).
 */
export function Button({ variant = 'default', size, block = false, className, children, ...props }) {
  const cls = cx(
    'btn',
    variant === 'primary' && 'btn--primary',
    variant === 'ghost' && 'btn--ghost',
    variant === 'danger' && 'btn--danger',
    size === 'sm' && 'btn--sm',
    block && 'btn--block',
    className,
  );
  return (
    <button className={cls} {...props}>
      {children}
    </button>
  );
}

export function Input({ invalid, className, ...props }) {
  return <input className={cx('input', invalid && 'is-invalid', className)} {...props} />;
}

export function Textarea({ invalid, rows = 3, className, ...props }) {
  return <textarea className={cx('input', 'input--textarea', invalid && 'is-invalid', className)} rows={rows} {...props} />;
}

export function Select({ invalid, className, children, ...props }) {
  return (
    <select className={cx('input', 'input--select', invalid && 'is-invalid', className)} {...props}>
      {children}
    </select>
  );
}

export function Field({ label, hint, error, required, children, span }) {
  const inputId = useId();
  const child =
    typeof children === 'function'
      ? children({ id: inputId })
      : children;
  return (
    <div className={`field${span === 'full' ? ' field--full' : ''}`}>
      {label ? (
        <label className="field__label" htmlFor={inputId}>
          {label}
          {required ? <span className="field__required" aria-hidden> *</span> : null}
        </label>
      ) : null}
      {child}
      {error ? <p className="field__error">{error}</p> : hint ? <p className="field__hint">{hint}</p> : null}
    </div>
  );
}

export function Badge({ tone = 'slate', children }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

/**
 * v0.1.5: label + live readout + range input.
 *
 * Extracted from ImageWorkspace/SettingsPanel.jsx, where it was a private
 * helper. The readout is the point: a bare `<input type="range">` gives no
 * indication of the value you are actually setting, which made the
 * Overlay Studio opacity/rotation sliders feel like they did nothing.
 *
 * v0.1.53: the readout is now an editable NUMBER input, not a static span.
 * A slider alone cannot hit an exact value (try setting 37% by dragging), and
 * people reasonably try to click the number and type. Typing drives the slider
 * live; blur/Enter normalises to the clamped value; the range and the number
 * always agree. `suffix` is shown after the box (e.g. '%' or '°').
 */
export function SliderField({ label, value, min, max, step = 1, suffix = '', hint = '', onChange, disabled = false }) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);

  // Follow the range/preview while the user is NOT typing in the box.
  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);

  const clamp = (n) => Math.max(min, Math.min(max, n));

  function handleTyped(raw) {
    setDraft(raw);
    if (raw === '' || raw === '-' || raw === '.') return; // let them finish
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const next = clamp(n);
    if (next !== value) onChange(next);
  }

  function normalise() {
    setEditing(false);
    const n = Number(draft);
    const next = Number.isFinite(n) ? clamp(n) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  }

  return (
    <div className="slider-field">
      <div className="slider-field__head">
        <label htmlFor={id}>{label}</label>
        <span className="slider-field__entry">
          <input
            type="number"
            className="slider-field__input"
            aria-label={`${label} value`}
            min={min}
            max={max}
            step={step}
            value={draft}
            disabled={disabled}
            onFocus={() => setEditing(true)}
            onChange={(e) => handleTyped(e.target.value)}
            onBlur={normalise}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          {suffix ? <span className="slider-field__suffix">{suffix}</span> : null}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint ? <span className="slider-field__hint">{hint}</span> : null}
    </div>
  );
}

/**
 * Fuel F1 review (L1): modals stack — a dialog opened from a dialog (a reason
 * prompt over an editor, a confirm over a form). Only the TOPMOST one may
 * answer Esc or a backdrop click; before this, one Esc closed every open
 * dialog at once, losing the editor underneath.
 *
 * "Topmost" is the last `.modal-backdrop` in document order. That is also
 * what is drawn on top (same z-index, later wins), it is right for a dialog
 * nested inside another's body (a descendant comes after its ancestor), and
 * for `confirm()`, whose host is appended to <body>. An open-order registry
 * was not: React runs a child's effects before its parent's, so a nested pair
 * opened in one render would register in the wrong order.
 */
export function isTopmostModal(backdrop, doc = typeof document !== 'undefined' ? document : null) {
  if (!backdrop || !doc) return true;
  const all = doc.querySelectorAll('.modal-backdrop');
  return all.length === 0 || all[all.length - 1] === backdrop;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
  size,
  closeOnBackdrop = true,
  /* 0.1.94: a dialog whose job is still running. Esc, the backdrop and the X
   * all stay put while `busy` is true — closing used to hide the dialog while
   * the work carried on with nothing on screen to say so. The Esc is still
   * swallowed (stopPropagation) so it cannot reach the page behind. */
  busy = false,
  /* Protect unsaved form entries against accidental backdrop click, Esc, X, or Cancel. */
  confirmOnDirty = true,
}) {
  const dialogRef = useRef(null);
  const backdropRef = useRef(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const dirtyRef = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    dirtyRef.current = false;
    setConfirmDiscard(false);
  }, [open]);

  const requestClose = useCallback(() => {
    if (busyRef.current) return;
    if (confirmOnDirty && dirtyRef.current) {
      setConfirmDiscard(true);
      return;
    }
    onClose?.();
  }, [confirmOnDirty, onClose]);

  const handleConfirmDiscard = () => {
    dirtyRef.current = false;
    setConfirmDiscard(false);
    onClose?.();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      // A control inside the dialog that already used this Esc (a popover,
      // a picker's list) marks it defaultPrevented; that Esc is not ours.
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (confirmDiscard) {
          e.stopPropagation();
          setConfirmDiscard(false);
          return;
        }
        // A dialog stacked above this one owns the Esc (L1).
        if (!isTopmostModal(backdropRef.current)) return;
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmDiscard, requestClose]);

  /* v0.1.69: focus the dialog ONCE per open, never on a parent re-render.
   *
   * This effect used to live in the one above, with `onClose` in its deps. A
   * modal that re-renders itself while the user types passes a fresh inline
   * `onClose` each time (BulkTableModal's `requestClose`), so the effect
   * re-ran on every keystroke and `dialogRef.focus()` yanked the caret out of
   * the cell — the "one character, then focus lost" regression. The Escape
   * listener above still follows `onClose`; only the focus is pinned to the
   * open transition.
   *
   * v0.1.72: the dialog no longer steals focus from a child that asked for it.
   * React commits a child's `autoFocus` before this passive effect runs, so if
   * focus already sits inside the dialog, leave it where the screen put it
   * (17 screens use `autoFocus`). Otherwise the container takes focus — it has
   * tabIndex={-1} and the Escape listener lives above it, so Esc still works. */
  useEffect(() => {
    if (!open) return undefined;
    queueMicrotask(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (dialog.contains(document.activeElement)) return; // autoFocus won
      (dialog.querySelector('[autofocus], [data-autofocus]') || dialog).focus();
    });
  }, [open]);

  if (!open) return null;

  const markDirty = (e) => {
    if (!confirmOnDirty || dirtyRef.current) return;
    const el = e.target;
    if (!el) return;
    if (el.dataset?.ignoreDirty === 'true') return;
    const tag = el.tagName;
    if (tag === 'INPUT' && el.type === 'search') return;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
      dirtyRef.current = true;
    }
  };

  const handleClickCapture = (e) => {
    if (!confirmOnDirty || !dirtyRef.current || confirmDiscard || busy) return;
    const btn = e.target?.closest?.('button');
    if (!btn || btn.dataset?.noDirtyConfirm === 'true') return;
    const label = (btn.textContent || '').trim().toLowerCase();
    if (label === 'cancel') {
      e.preventDefault();
      e.stopPropagation();
      setConfirmDiscard(true);
    }
  };

  const handleBackdropClick = (e) => {
    if (!closeOnBackdrop || busy) return;
    if (e.target === e.currentTarget && isTopmostModal(e.currentTarget)) requestClose();
  };

  const cls = ['modal'];
  if (wide) cls.push('modal--wide');
  // v0.1.3: `md` and `lg` promoted from the hand-rolled modals in
  // Purchase Orders + Overlay Studio. Those passed `modal--md` /
  // `modal--lg` classes that were never defined in index.css, so they
  // silently rendered at the default width. They're real classes now
  // (currently aliases of the default) so the size prop is honest and
  // a single place tunes them later.
  if (size === 'md') cls.push('modal--md');
  if (size === 'lg') cls.push('modal--lg');
  if (size === 'xl') cls.push('modal--xl');
  // v0.43.0: 'xxl' fills ~92% of the viewport so wide content (e.g. the
  // Prompt Library's two-column rows) doesn't get squeezed into a narrow box.
  if (size === 'xxl') cls.push('modal--xxl');

  return (
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={handleBackdropClick}>
      <div
        ref={dialogRef}
        className={cls.join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onInputCapture={markDirty}
        onChangeCapture={markDirty}
        onClickCapture={handleClickCapture}
      >
        <div className="modal__header">
          <h2 className="modal__title">{title}</h2>
          <button
            type="button"
            className="modal__close"
            aria-label="Close (Esc)"
            title={busy ? 'Wait for this to finish' : 'Close (Esc)'}
            onClick={busy ? undefined : requestClose}
            disabled={busy}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer ? <div className="modal__footer">{footer}</div> : null}
      </div>

      {confirmDiscard ? (
        <div
          className="modal-backdrop"
          style={{ zIndex: 10 }}
          onMouseDown={(e) => { e.stopPropagation(); }}
        >
          <div className="modal" role="alertdialog" aria-modal="true" aria-label="Discard unsaved changes?" style={{ maxWidth: 420 }}>
            <div className="modal__header">
              <h2 className="modal__title">Discard unsaved changes?</h2>
            </div>
            <div className="modal__body">
              <p style={{ margin: 0, lineHeight: 1.5 }}>
                You have unsaved text or changes in this form. If you close now, everything you entered will be lost.
              </p>
            </div>
            <div className="modal__footer">
              <Button variant="primary" data-no-dirty-confirm="true" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </Button>
              <Button variant="danger" data-no-dirty-confirm="true" onClick={handleConfirmDiscard}>
                Discard &amp; close
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Short, kind, one action (§18): "No brands yet." + "+ New brand".
 *
 * Always full-width: `.empty` spans every column when it lands inside a card
 * grid, so it is never squeezed into the first cell. `secondaryAction` is an
 * optional quieter second button (e.g. "Import from Excel") after the main one.
 */
export function EmptyState({ title, body, action, secondaryAction, className }) {
  return (
    <div className={cx('empty', className)}>
      <p className="empty__title">{title}</p>
      {body ? <p className="empty__body">{body}</p> : null}
      {action || secondaryAction ? (
        <div className="empty__actions">
          {action ?? null}
          {secondaryAction ?? null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Shared paginator used by Library, Brands, AI Studio, etc.
 * Per AGENTS.md §10: any list that can grow past ~50 items gets this.
 *
 * Page indices are 0-based for state, 1-based for display.
 * `pageSizeOptions` defaults to [25, 50, 100, 200].
 */
const DEFAULT_PAGE_SIZES = [25, 50, 100, 200];

export function Pagination({
  total,
  pageStart,
  pageEnd,
  currentPage,
  maxPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZES,
}) {
  if (total === 0) return null;
  return (
    <div className="pagination">
      <div className="pagination__range">
        Showing {pageStart + 1}–{pageEnd} of {total}
      </div>
      <div className="pagination__controls">
        <label className="pagination__page-size">
          Page size
          <Select
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            {pageSizeOptions.map((s) => (
              <option key={s} value={String(s)}>{s}</option>
            ))}
          </Select>
        </label>
        {/* 0.1.94: First / Last and a page box — fifty pages of a 2,500-product
            catalogue were fifty clicks of Next. */}
        <button
          type="button"
          className="pagination__btn"
          disabled={currentPage === 0}
          onClick={() => onPageChange(0)}
          aria-label="First page"
          title="First page"
        ><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M8 2.5 4.5 6 8 9.5M5 2.5 1.5 6 5 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
        <button
          type="button"
          className="pagination__btn"
          disabled={currentPage === 0}
          onClick={() => onPageChange(currentPage - 1)}
        >← Prev</button>
        <span className="pagination__indicator">
          Page{' '}
          <PageNumberBox currentPage={currentPage} maxPage={maxPage} onPageChange={onPageChange} />
          {' '}of {maxPage + 1}
        </span>
        <button
          type="button"
          className="pagination__btn"
          disabled={currentPage >= maxPage}
          onClick={() => onPageChange(currentPage + 1)}
        >Next →</button>
        <button
          type="button"
          className="pagination__btn"
          disabled={currentPage >= maxPage}
          onClick={() => onPageChange(maxPage)}
          aria-label="Last page"
          title="Last page"
        ><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4 2.5 7.5 6 4 9.5M7 2.5 10.5 6 7 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
      </div>
    </div>
  );
}

/** Clamp a typed 1-based page number to a 0-based index, or null when it is not a number. */
export function pageIndexFromInput(raw, maxPage) {
  const n = Math.floor(Number(String(raw ?? '').trim()));
  if (!Number.isFinite(n) || String(raw ?? '').trim() === '') return null;
  return Math.min(Math.max(0, n - 1), Math.max(0, maxPage));
}

/** The page box: type a page and press Enter (or leave the box) to go there. */
function PageNumberBox({ currentPage, maxPage, onPageChange }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? String(currentPage + 1);
  function commit() {
    const next = pageIndexFromInput(draft, maxPage);
    setDraft(null);
    if (next != null && next !== currentPage) onPageChange(next);
  }
  return (
    <input
      className="input pagination__page-input"
      type="text"
      inputMode="numeric"
      aria-label={`Page number, 1 to ${maxPage + 1}`}
      value={shown}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape' && draft != null) { e.preventDefault(); setDraft(null); }
      }}
      style={{ width: `${Math.max(2, String(maxPage + 1).length) + 2}ch` }}
    />
  );
}

/**
 * Pure pagination math — given a total count, clamped current page,
 * and page size, returns the indices needed to render `Pagination`.
 * Defensive against out-of-range `page` (e.g. when the underlying list
 * shrinks below current page).
 */
export function paginate(total, page, pageSize) {
  const maxPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const currentPage = Math.min(Math.max(0, page), maxPage);
  const pageStart = currentPage * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, total);
  return { currentPage, maxPage, pageStart, pageEnd };
}
