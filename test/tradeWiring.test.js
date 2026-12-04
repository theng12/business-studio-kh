/**
 * Trade Finance wiring (docs/TRADE_FINANCE_PLAN.md Phase A).
 *
 * The module is opt-in and spread over the registry, routes, navigation,
 * capabilities, preload, IPC and validators. These pin the joins that fail
 * silently when one side is forgotten — the same class of bug that made a
 * sidebar click do nothing when a page was missing from the allow-list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

function load(rel) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(ROOT, rel)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports;
}

const reg = load('renderer/lib/modules.js');
const PAGE_IDS = ['tradefacilities', 'tradedrawdowns', 'tradeinterest', 'tradereminders', 'tradereports'];

test('Trade Finance is one opt-in section with five built pages', () => {
  const mod = reg.APP_MODULES.find((m) => m.id === 'finance');
  assert.ok(mod, 'the consolidated finance module exists');
  assert.equal(mod.icon, 'bank');
  assert.equal(typeof mod.badge?.load, 'function', 'the tile badge counts due reminders');
  const section = mod.sections?.find((s) => s.label === 'Trade Finance');
  assert.ok(section, 'the Trade Finance section exists');
  assert.deepEqual(section.pages.map((p) => p.id), PAGE_IDS);
  for (const page of section.pages) {
    assert.deepEqual(page.caps, ['trade.view', 'trade.manage'], `${page.id} is gated on the trade caps`);
  }
});

test('every trade page is routed, allowed and crawled', () => {
  const pages = strip(read('renderer/App.jsx')).match(/const PAGES\s*=\s*\{([\s\S]*?)\n\};/)[1];
  const routed = [...pages.matchAll(/^\s*([a-z0-9]+):/gm)].map((m) => m[1]);
  const allow = strip(read('renderer/store/navigation.js')).match(/const MODULES\s*=\s*\[([\s\S]*?)\]/)[1];
  const allowed = [...allow.matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]);
  const crawl = read('scripts/probe-ui-crawl.js');
  for (const id of PAGE_IDS) {
    assert.ok(routed.includes(id), `${id} is in PAGES`);
    assert.ok(allowed.includes(id), `${id} is in the MODULES allow-list`);
    assert.match(crawl, new RegExp(`\\['${id}',`), `${id} is in the UI crawl`);
  }
});

test('the caps are opt-in and resolve reads to view, writes to manage', () => {
  const caps = read('main/util/capabilities.js');
  assert.match(caps, /key: 'trade\.view'/);
  assert.match(caps, /key: 'trade\.manage'/);
  assert.match(caps, /OPT_IN_CAPABILITIES = new Set\(\[[^\]]*'trade\.view', 'trade\.manage'/);
  assert.match(caps, /\[\/\^trade:\(context\|facilities:\(list\|get\)\|drawdowns:\(list\|get\)\|interest:\(list\|preview\)\|reports:summary\|movements:list\|capitalisation:preview\|reconciliation:list\|fees:list\|recurring:list\|reminders:\(due\|rules\|log\)\|settings:get\)\$\/, 'trade\.view'\]/);
  assert.match(caps, /\[\/\^trade:\/, +'trade\.manage'\]/);
});

test('every exposed trade channel has a validator', () => {
  const ipc = read('main/ipc/trade.js');
  const channels = [...ipc.matchAll(/expose\('(trade:[^']+)'/g)].map((m) => m[1]);
  assert.ok(channels.length >= 15, `expected the whole surface, found ${channels.length}`);
  const { getValidator } = require('../main/server/validators');
  for (const channel of channels) {
    assert.equal(typeof getValidator(channel), 'function', `${channel} has a validator`);
  }
});

test('preload exposes the same surface the screens use', () => {
  const preload = read('main/preload.js');
  for (const call of [
    "invoke('trade:context')", "invoke('trade:facilities:list'", "invoke('trade:drawdowns:list'",
    "invoke('trade:repayments:add'", "invoke('trade:interest:preview')", "invoke('trade:reports:summary')",
    "invoke('trade:reminders:due')", "invoke('trade:reminders:rules:save', input)", "invoke('trade:reminders:snooze', { id, until })",
    "'trade:changed'",
  ]) {
    assert.ok(preload.includes(call), `preload has ${call}`);
  }
  for (const file of ['FacilitiesPage.jsx', 'DrawdownsPage.jsx', 'InterestPage.jsx', 'RemindersPage.jsx', 'ReportsPage.jsx']) {
    const src = read(`renderer/modules/Trade/${file}`);
    assert.ok(src.includes('export function Trade'), `${file} exports a screen`);
  }
});

test('the schema is additive and the DB is registered', () => {
  const schema = read('main/db/tradeFinanceSchema.js');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS tf_facilities/);
  assert.doesNotMatch(schema, /\bDROP TABLE\b/i, 'no destructive schema step');
  assert.match(read('main/db/index.js'), /ensureTradeFinanceSchema\(db\)/);
  assert.match(read('main/ipc.js'), /tradeDomain\.register\(helpers\)/);
});

test('Tenor → maturity and the implied days behind a bank bill (0.1.129)', () => {
  const m = load('renderer/modules/Trade/tradeModel.js');
  assert.equal(m.addDaysISO('2026-03-01', 180), '2026-08-28');
  assert.equal(m.addDaysISO('2026-03-01', 178), '2026-08-26');
  assert.equal(m.addDaysISO('2024-02-28', 2), '2024-03-01', 'a leap day counts once');
  assert.equal(m.addDaysISO('not-a-date', 30), '');
  assert.equal(m.tenorDaysBetween('2026-03-01', '2026-08-28'), 180);
  assert.equal(m.tenorDaysBetween('2026-03-01', '2026-08-26'), 178);
  assert.equal(m.tenorDaysBetween('2026-03-01', '2026-02-28'), -1);
  assert.equal(m.tenorDaysBetween('', '2026-03-01'), null);

  // Owner's case: a 236.84 bill on 42,000 at 6% (360-day) is ~33.8 days.
  const days = m.impliedDaysForAmount({ principalMinor: 4_200_000, ratePct: 6, dayCount: 360, amountMinor: 23_684 });
  assert.ok(Math.abs(days - 33.83) < 0.01);
  assert.equal(m.impliedDaysForAmount({ principalMinor: 0, ratePct: 6, dayCount: 360, amountMinor: 1 }), null);

  // The renderer mirror of interestMinor agrees with the main helper.
  const main = require('../main/util/tradeMath');
  for (const args of [
    { principalMinor: 4_200_000, ratePct: 6, days: 181, dayCount: 360 },
    { principalMinor: 10_000_000, ratePct: 7.5, days: 90, dayCount: 365 },
  ]) assert.equal(m.interestMinor(args), main.interestMinor(args));
});

test('Facilities UI shows commitment fee period and clarifies Movements vs Drawdowns (0.1.126)', () => {
  const tradeModel = load('renderer/modules/Trade/tradeModel.js');
  assert.equal(tradeModel.formatCommitmentFee(11250, 'USD', 'quarterly'), '$112.50 / quarter');
  assert.equal(tradeModel.formatCommitmentFee(7188, 'USD', 'monthly'), '$71.88 / month');
  assert.equal(tradeModel.formatCommitmentFee(50000, 'USD', 'yearly'), '$500.00 / year');
  assert.equal(tradeModel.formatCommitmentFee(125000, 'KHR', 'monthly'), '៛125,000 / month');
  assert.equal(tradeModel.formatCommitmentFee(0, 'USD', 'monthly'), 'Waived');
  assert.equal(tradeModel.formatCommitmentFee(null, 'USD', 'quarterly'), 'Waived');
  assert.equal(tradeModel.formatCommitmentFee(5000, 'USD', 'other'), '$50.00');

  const page = read('renderer/modules/Trade/FacilitiesPage.jsx');
  assert.match(page, /formatCommitmentFee\(f\.commitmentPerPeriodMinor, f\.currency, f\.commitmentFreq\)/);
  assert.match(page, /Via Drawdowns/);
  assert.match(page, /Overdraft \(running-balance\) facilities track deposits and withdrawals under Movements/);
});
