// T16VS03 (Q16.4): spot checks of src/state.ts, worked by hand (design 4.1, rules 1 to 3 and 5).
// `node autobuild/checks/t16v-state.mjs`
import { join } from 'node:path';
import { bad, eq, finish, ok, pkg, rangeError } from './t16v-lib.mjs';

const s = await import(join(pkg, 'src', 'state.ts'));
const R = 333333333333333n; // rateOf(1000, 3): 333.333333333333 minor units per unit
const S = { qty: 3000000n, value: 1000n, rate: R }; // 3 units worth 1000
const empty = { qty: 0n, value: 0n, rate: null };
const neg = { qty: -2000000n, value: -667n, rate: R }; // 2 units short, worth -667
const before = JSON.stringify(S, (_k, x) => (typeof x === 'bigint' ? String(x) : x));

eq(s.MAX_VALUE, 9007199254740991n, 'MAX_VALUE');
eq(s.emptyState(), empty, 'emptyState()');
ok(s.emptyState() !== s.emptyState(), 'emptyState() returns a fresh object');
eq(s.stockKey('W', 'P'), 'W|P', 'stockKey');

// Rule 1: out.
eq(s.outValue(S, 1000000n, false, null), { ok: true, value: 333n }, 'out 1 of 3: 1000/3 = 333.33 -> 333');
eq(s.outValue(S, 2000000n, false, null), { ok: true, value: 667n }, 'out 2 of 3: 666.67 -> 667');
eq(s.outValue(S, 3000000n, false, null), { ok: true, value: 1000n }, 'out all: the whole value');
eq(s.outValue(S, 5000000n, false, null), { ok: false, code: 'insufficient_stock', available: 3000000n }, 'out 5 of 3, refused');
eq(s.outValue(S, 5000000n, true, null), { ok: true, value: 1667n }, 'out 5 of 3, allowed: 1000 + 2 x 333.33 = 1666.67 -> 1667');
eq(s.outValue(neg, 1000000n, false, null), { ok: false, code: 'insufficient_stock', available: -2000000n }, 'out of negative stock, refused');
eq(s.outValue(neg, 1000000n, true, null), { ok: true, value: 333n }, 'out of negative stock, allowed: all at the rate');
eq(s.outValue(empty, 1000000n, true, 50000000000000n), { ok: true, value: 50n }, 'out of nothing at the fallback rate 50');
eq(s.outValue(empty, 1000000n, true, null), { ok: false, code: 'no_cost' }, 'out of nothing, no rate, no fallback');
rangeError(() => s.outValue(S, 0n, false, null), 'outValue with q = 0');

// Rule 2: in without a receipt value.
eq(s.inValue(S, 1000000n, 7n, null), { ok: true, value: 7n }, 'in at the line unit cost 7');
eq(s.inValue(S, 1000000n, null, 50000000000000n), { ok: true, value: 333n }, 'in at the rate before the fallback');
eq(s.inValue(empty, 2000000n, undefined, 50000000000000n), { ok: true, value: 100n }, 'in at the fallback 50');
eq(s.inValue(empty, 1000000n, null, null), { ok: false, code: 'no_cost' }, 'in with no cost at all');

// Rule 3: applying an entry, the rate rule.
eq(s.applyEntry(empty, 3000000n, 1000n), S, 'receipt of 3 worth 1000 into nothing');
eq(s.applyEntry(S, -1000000n, -333n), { qty: 2000000n, value: 667n, rate: 333500000000000n }, 'issue 1: rate 667/2');
eq(s.applyEntry(S, -3000000n, -1000n), { qty: 0n, value: 0n, rate: R }, 'issue all: rate unchanged');
eq(s.applyEntry(neg, 2000000n, 700n), { qty: 0n, value: 33n, rate: 350000000000000n }, 'receipt into negative to 0: rate of the entry 700/2');
eq(s.applyEntry(neg, 1000000n, 350n), { qty: -1000000n, value: -317n, rate: 350000000000000n }, 'receipt into negative, still negative: rate of the entry');
eq(s.applyEntry(S, 0n, 500n), { qty: 3000000n, value: 1500n, rate: 500000000000000n }, 'quantity-0 entry with stock: rate recomputed');
eq(s.applyEntry({ qty: 0n, value: 33n, rate: R }, 0n, -33n), { qty: 0n, value: 0n, rate: R }, 'quantity-0 entry at 0: rate unchanged');
ok(JSON.stringify(S, (_k, x) => (typeof x === 'bigint' ? String(x) : x)) === before, 'applyEntry mutated its input');

// The zero rule and the bounds.
eq(s.zeroRule({ qty: 0n, value: 33n, rate: R }), { state: { qty: 0n, value: 0n, rate: R }, revaluation: -33n }, 'zero rule writes -33');
eq(s.zeroRule(S), { state: S, revaluation: null }, 'zero rule leaves stock alone');
eq(s.zeroRule(empty), { state: empty, revaluation: null }, 'zero rule on nothing');
const L = 10n ** 15n;
eq([s.withinBounds({ qty: L - 1n, value: s.MAX_VALUE, rate: null }), s.withinBounds({ qty: -(L - 1n), value: -s.MAX_VALUE, rate: null })], [true, true], 'bounds inside');
eq([s.withinBounds({ qty: L, value: 0n, rate: null }), s.withinBounds({ qty: -L, value: 0n, rate: null }), s.withinBounds({ qty: 0n, value: s.MAX_VALUE + 1n, rate: null })], [false, false, false], 'bounds outside');
finish(bad.length ? '' : 'state spot checks ok');
