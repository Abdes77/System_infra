// T16VS04 (Q16.7): the fixed case table `PLAN_CASES` covers every rule, kind and issue code.
// `node autobuild/checks/t16v-cases.mjs`
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bad, code, finish, ok, pkg } from './t16v-lib.mjs';

const { PLAN_CASES: cases } = await import(join(pkg, 'test', 'plan-cases.ts'));
ok(Array.isArray(cases), 'test/plan-cases.ts must export the array PLAN_CASES');
const all = Array.isArray(cases) ? cases : [];
ok(all.length >= 80, `PLAN_CASES has ${all.length} cases; at least 80`);
ok(new Set(all.map((c) => c.name)).size === all.length, 'PLAN_CASES names must be unique');
// One predicate per tag: every case carrying the tag must show it, and each tag is on >= 2 cases.
const issues = (c) => c.expected?.issues ?? [];
const has = (c, code) => issues(c).some((i) => i.code === code);
const entries = (c) => c.expected?.entries ?? [];
const reval = (c) => entries(c).some((e) => e.type === 'revaluation');
const lineRows = (c) => Object.values(c.expected?.lines ?? {});
const given = (c) => c.move?.lines ?? [];
const kind = (c, ...k) => k.includes(c.move?.kind);
const before = (c, key) => c.move?.balances?.[key];
const TAGS = {
  full_issue: (c) => kind(c, 'issue') && !reval(c) && Object.entries(c.expected?.balances ?? {}).some(([k, b]) => b.qty === 0n && b.value === 0n && (before(c, k)?.qty ?? 0n) > 0n),
  partial_issue: (c) => kind(c, 'issue') && entries(c).some((e) => e.qtyAfter > 0n),
  negative_allowed: (c) => issues(c).length === 0 && entries(c).some((e) => e.qtyAfter < 0n),
  negative_refused: (c) => has(c, 'insufficient_stock'),
  receipt_to_zero: (c) => kind(c, 'receipt') && reval(c),
  transfer: (c) => {
    if (!kind(c, 'transfer') || issues(c).length) return false;
    const moves = entries(c).filter((e) => e.type === 'move');
    const out = moves.filter((e) => e.warehouse === c.move.warehouse);
    const inn = moves.filter((e) => e.warehouse === c.move.toWarehouse);
    const revals = entries(c).filter((e) => e.type === 'revaluation').reduce((a, e) => a + e.value, 0n);
    return out.length > 0 && out.length === inn.length && out.every((e, i) => e.value === -inn[i].value && e.qty === -inn[i].qty) && c.expected.total === revals;
  },
  count_up: (c) => kind(c, 'count') && lineRows(c).some((l) => l.delta > 0n),
  count_down: (c) => kind(c, 'count') && lineRows(c).some((l) => l.delta < 0n),
  count_equal: (c) => kind(c, 'count') && entries(c).length === 0 && lineRows(c).some((l) => l.delta === 0n),
  cost_line: (c) => kind(c, 'adjustment', 'count') && issues(c).length === 0 && given(c).some((l) => l.unitCost !== undefined && l.unitCost !== null),
  cost_rate: (c) => kind(c, 'adjustment', 'count') && !has(c, 'no_cost') && given(c).some((l) => (l.unitCost ?? null) === null && before(c, `${c.move.warehouse}|${l.product}`)?.rate != null),
  cost_fallback: (c) => kind(c, 'adjustment', 'count', 'issue', 'transfer') && !has(c, 'no_cost') && given(c).some((l) => c.move.fallbackRate?.[l.product] != null && before(c, `${c.move.warehouse}|${l.product}`)?.rate == null),
  cost_none: (c) => has(c, 'no_cost'),
  bounds: (c) => has(c, 'out_of_range'),
  same_key_lines: (c) => new Set(given(c).map((l) => l.product)).size < given(c).length,
  all_issues: (c) => issues(c).length >= 2,
  reversal: (c) => 'reversal' in c,
  reversal_revaluation: (c) => 'reversal' in c && (c.reversal.entries ?? []).some((e) => e.type === 'revaluation'),
};
for (const [t, holds] of Object.entries(TAGS)) {
  const tagged = all.filter((c) => Array.isArray(c.tags) && c.tags.includes(t));
  ok(tagged.length >= 2, `tag ${t} is on ${tagged.length} cases; at least 2`);
  for (const c of tagged) ok(holds(c), `${c.name}: tagged ${t} but its input or expected result does not show it`);
}
for (const c of all) for (const t of c.tags ?? []) ok(t in TAGS || /^[a-z_]+$/.test(t), `${c.name}: odd tag ${t}`);
const CODES = ['insufficient_stock', 'no_cost', 'quantity_required', 'quantity_positive', 'quantity_nonzero', 'counted_required', 'cost_required', 'same_warehouse', 'to_warehouse_required', 'out_of_range'];
for (const k of CODES) {
  const n = all.filter((c) => (c.expected?.issues ?? []).some((i) => i.code === k)).length;
  ok(n >= 2, `issue ${k} is expected in ${n} cases; at least 2`);
}
for (const c of all) {
  for (const i of c.expected?.issues ?? []) {
    if (i.code === 'insufficient_stock') ok(typeof i.available === 'bigint', `${c.name}: insufficient_stock without available`);
  }
  ok(('move' in c) !== ('reversal' in c), `${c.name}: needs exactly one of move and reversal`);
}
for (const kind of ['receipt', 'issue', 'transfer', 'adjustment', 'count']) {
  const n = all.filter((c) => c.move?.kind === kind).length;
  ok(n >= 8, `${n} ${kind} cases; at least 8`);
}
const rev = all.filter((c) => 'reversal' in c).length;
ok(rev >= 12, `${rev} reversal cases; at least 12`);
ok(all.some((c) => (c.expected?.entries ?? []).some((e) => e.type === 'revaluation') && 'move' in c), 'no move case expects a revaluation entry');
ok(all.some((c) => c.move && c.move.lines.length >= 5), 'no move case with 5 or more lines');
const src = code(readFileSync(join(pkg, 'test', 'plan-cases.ts'), 'utf8'));
ok(!/^\s*import\s+(?!type\b)/m.test(src) && !/\bimport\s*\(/.test(src), 'test/plan-cases.ts may only use `import type`');
finish(`PLAN_CASES ok: ${all.length} cases, ${rev} reversals`);
