/**
 * 0.1.129: the shared product-page number field — no spinner arrows, never
 * changes on a wheel scroll (it is a text input), and Arrow Up/Down step it.
 * Plain ESM helper, so it runs under plain `npm test`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../renderer/lib/numberField.js');

function target(value) {
  return { value, events: [], dispatchEvent(ev) { this.events.push(ev); } };
}
const key = (k, value, extra = {}) => {
  const currentTarget = target(value);
  const e = { key: k, shiftKey: false, currentTarget, preventDefault() {}, ...extra };
  return { e, currentTarget };
};

test('the field is a text input with a numeric hint, not a number spinner', async () => {
  const { numberField } = await load();
  assert.equal(numberField().type, 'text');
  assert.equal(numberField({ allowDecimal: false }).inputMode, 'numeric');
  assert.equal(numberField().inputMode, 'decimal');
  assert.equal(typeof numberField().onKeyDown, 'function');
});

test('Arrow Up/Down step by `step`, Shift steps ten, and change fires', async () => {
  const { numberField } = await load();
  const props = numberField({ step: 1, min: 0 });
  const up = key('ArrowUp', '3');
  props.onKeyDown(up.e);
  assert.equal(up.currentTarget.value, '4');
  assert.equal(up.currentTarget.events.length, 1, 'dispatch input so React onChange sees it');

  const down = key('ArrowDown', '3');
  props.onKeyDown(down.e);
  assert.equal(down.currentTarget.value, '2');

  const shifted = key('ArrowUp', '3', { shiftKey: true });
  props.onKeyDown(shifted.e);
  assert.equal(shifted.currentTarget.value, '13');

  // Non-arrow keys are left entirely to normal typing.
  const typed = key('a', '3');
  props.onKeyDown(typed.e);
  assert.equal(typed.currentTarget.value, '3');
  assert.equal(typed.currentTarget.events.length, 0);
});

test('min clamps and float dust is trimmed', async () => {
  const { numberField } = await load();
  const props = numberField({ step: 0.1, min: 0 });
  const down = key('ArrowDown', '0');
  props.onKeyDown(down.e);
  assert.equal(down.currentTarget.value, '0');

  const up = key('ArrowUp', '0.1');
  props.onKeyDown(up.e);
  assert.equal(up.currentTarget.value, '0.2', '0.1 + 0.1 must not read as 0.30000000000000004');
});
