/**
 * 0.1.129 (owner): a stray wheel scroll over a number field silently changed a
 * price, and the spinner arrows invite misclicks. One shared rule for the
 * product page instead of a per-field patch:
 *
 *   - the field is a plain text input with a numeric keyboard hint, so there
 *     are no spinner arrows and a wheel scroll can never change it;
 *   - digits are typed as usual (the value is parsed on save);
 *   - Arrow Up/Down still step it by `step` while focused (useful for
 *     quantities); Shift steps ten at a time.
 *
 * Spread it onto an <Input>: `<Input {...numberField({ step: 0.01, min: 0 })} />`.
 */
export function numberField({ step = 1, min, allowDecimal = true } = {}) {
  return {
    type: 'text',
    inputMode: allowDecimal ? 'decimal' : 'numeric',
    autoComplete: 'off',
    onKeyDown(e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const raw = String(e.currentTarget.value ?? '').trim();
      const current = raw === '' ? (min ?? 0) : Number(raw);
      if (!Number.isFinite(current)) return;
      e.preventDefault();
      const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      let next = current + delta;
      if (min != null && next < min) next = min;
      if (!allowDecimal) next = Math.round(next);
      next = Math.round(next * 1e6) / 1e6; // no float dust (0.1 + 0.2)
      e.currentTarget.value = String(next);
      // Let React's controlled onChange see the new value.
      e.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
}
