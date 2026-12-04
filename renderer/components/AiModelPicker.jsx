import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiProviderIcon } from './AiProviderIcon.jsx';

const RATIO_LABELS = {
  auto: 'Auto',
  '1:1': '1:1 · Square',
  '3:2': '3:2 · Landscape',
  '2:3': '2:3 · Portrait',
  '4:3': '4:3 · Classic',
  '3:4': '3:4 · Vertical',
  '16:9': '16:9 · Wide',
  '9:16': '9:16 · Tall',
  '21:9': '21:9 · Ultrawide',
  '9:21': '9:21 · Ultra-tall',
  '7:4': '7:4 · Wide',
  '4:7': '4:7 · Tall',
};

export function formatRatioLabel(size) {
  return RATIO_LABELS[size] || String(size ?? '');
}

export function formatPerImageCost(usd) {
  if (usd == null || !Number.isFinite(Number(usd))) return null;
  const n = Number(usd);
  if (n === 0) return 'Free';
  if (n < 0.01) return `~$${n.toFixed(4)}/img`;
  return `~$${n.toFixed(3)}/img`;
}

/**
 * Custom AI model picker with provider brand icons, live search, capability
 * pill (Edit vs Text), and per-image cost hint.
 */
export function AiModelPicker({ models = [], value, onChange, placeholder = 'Select a model…', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const popRef = useRef(null);
  const searchRef = useRef(null);
  const [popPos, setPopPos] = useState(null);

  const selected = useMemo(
    () => models.find((m) => m.key === value) || null,
    [models, value],
  );

  useLayoutEffect(() => {
    if (!open) {
      setPopPos(null);
      return undefined;
    }
    const measure = () => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const spaceBelow = window.innerHeight - r.bottom - 12;
      const spaceAbove = r.top - 12;
      const openUp = spaceBelow < 260 && spaceAbove > spaceBelow;
      const avail = Math.max(160, Math.min(360, openUp ? spaceAbove : spaceBelow));
      const width = Math.max(r.width, 260);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const maxListHeight = Math.max(120, avail - (models.length > 6 ? 52 : 8));
      setPopPos({
        left,
        width,
        top: openUp ? undefined : r.bottom + 4,
        bottom: openUp ? (window.innerHeight - r.top + 4) : undefined,
        maxListHeight,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, models.length]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target)) return;
      if (popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    if (models.length > 6) {
      requestAnimationFrame(() => searchRef.current?.focus?.());
    }
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, models.length]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? models.filter((m) =>
        `${m.displayName} ${m.modelId} ${m.providerLabel} ${m.provider}`.toLowerCase().includes(q))
      : models;

    const out = [];
    const seen = new Map();
    for (const m of list) {
      const pKey = m.provider || 'other';
      if (!seen.has(pKey)) {
        const g = { key: pKey, label: m.providerLabel || pKey, items: [] };
        seen.set(pKey, g);
        out.push(g);
      }
      seen.get(pKey).items.push(m);
    }
    return out;
  }, [models, query]);

  const selectedCost = selected ? formatPerImageCost(selected.estimatedPerImageUsd) : null;

  return (
    <div ref={wrapRef} className="ai-model-picker">
      <button
        type="button"
        className={`ai-model-picker__trigger${open ? ' is-open' : ''}`}
        onClick={() => { if (!disabled) { setQuery(''); setOpen((v) => !v); } }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {selected ? (
          <>
            <AiProviderIcon provider={selected.provider} size={16} />
            <span className="ai-model-picker__name" title={`${selected.providerLabel}: ${selected.modelId}`}>
              {selected.displayName || selected.modelId}
            </span>
            {selectedCost ? <span className="ai-model-picker__cost">{selectedCost}</span> : null}
          </>
        ) : (
          <span className="muted" style={{ flex: 1, textAlign: 'left' }}>{placeholder}</span>
        )}
        <svg className="ai-model-picker__chev" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && popPos && typeof document !== 'undefined' ? createPortal(
        <div
          ref={popRef}
          className="ai-model-picker__popover"
          role="listbox"
          aria-label="Choose AI model"
          style={{
            position: 'fixed',
            left: popPos.left,
            width: popPos.width,
            top: popPos.top,
            bottom: popPos.bottom,
            right: 'auto',
            zIndex: 2000,
          }}
        >
          {models.length > 6 ? (
            <div className="ai-model-picker__search">
              <input
                ref={searchRef}
                type="text"
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models or providers…"
              />
            </div>
          ) : null}

          <div className="ai-model-picker__list" style={{ maxHeight: popPos.maxListHeight }}>
            {groups.length === 0 ? (
              <div className="ai-model-picker__empty muted">
                {models.length === 0 ? 'No enabled models — enable one in Settings → AI Studio.' : 'No matching models.'}
              </div>
            ) : (
              groups.map((g) => (
                <div key={g.key} className="ai-model-picker__group">
                  <div className="ai-model-picker__group-head">
                    <AiProviderIcon provider={g.key} size={13} />
                    <span>{g.label}</span>
                  </div>
                  {g.items.map((m) => {
                    const isActive = m.key === value;
                    const costPill = formatPerImageCost(m.estimatedPerImageUsd);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`ai-model-picker__item${isActive ? ' is-active' : ''}`}
                        onClick={() => {
                          onChange?.(m.key);
                          setOpen(false);
                        }}
                        title={m.modelId}
                      >
                        <AiProviderIcon provider={m.provider} size={15} />
                        <span className="ai-model-picker__item-main">
                          <span className="ai-model-picker__item-name">{m.displayName || m.modelId}</span>
                        </span>
                        <span className="ai-model-picker__tag">
                          {m.supportsSource ? 'Edit' : 'Text'}
                        </span>
                        {costPill ? <span className="ai-model-picker__cost">{costPill}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
