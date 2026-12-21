// T16VS02 (Q16.2, Q16.3): spot checks of quantity.ts and cost.ts, worked by hand.
// `node autobuild/checks/t16v-numbers.mjs`
import { bad, eq, finish, mathError, ok, rangeError, stock } from './t16v-lib.mjs';

const m = await stock();
eq([m.QTY_SCALE, m.QTY_LIMIT, m.RATE_SCALE], [6, 10n ** 15n, 12], 'constants');
const e = new m.StockMathError('too_precise');
ok(e instanceof Error && e.name === 'StockMathError' && e.code === 'too_precise', 'StockMathError: Error subclass with name and code');

const parsed = [
  [1.5, 1500000n], ['1.5', 1500000n], [1e-6, 1n], ['2.5e3', 2500000000n], [1.5e-5, 15n],
  [-0, 0n], ['-0', 0n], ['1.0000000', 1000000n], [999999999.999999, 999999999999999n],
  ['-999999999.999999', -999999999999999n], [42, 42000000n], ['0.000123', 123n],
];
for (const [v, want] of parsed) eq(m.parseQty(v), want, `parseQty(${JSON.stringify(v)})`);
for (const v of [1e-7, '1e-7', 0.1 + 0.2, '0.0000001', 123.4567891]) mathError(m, () => m.parseQty(v), 'too_precise', `parseQty(${v})`);
for (const v of [1e9, -1e9, '1000000000', 1e21, '1e9']) mathError(m, () => m.parseQty(v), 'out_of_range', `parseQty(${v})`);
for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 'abc', ' 1', '+1', '.5', '5.', '', '1e', null, undefined, true, {}]) {
  mathError(m, () => m.parseQty(v), 'not_a_number', `parseQty(${JSON.stringify(v) ?? String(v)})`);
}
// Exponents are judged before any digit is expanded (T16VS02 brief): these must return at once.
const t0 = performance.now();
eq(m.parseQty('0e999999999'), 0n, "parseQty('0e999999999')");
for (const v of ['1e999999999', '1e400', Number.MAX_VALUE]) mathError(m, () => m.parseQty(v), 'out_of_range', `parseQty(${v})`);
for (const v of ['1e-999999999', Number.MIN_VALUE]) mathError(m, () => m.parseQty(v), 'too_precise', `parseQty(${v})`);
for (const v of ['0x10', '1_000', '1\u00a0', '\u00a01', '\u0661\u0662']) mathError(m, () => m.parseQty(v), 'not_a_number', `parseQty(${JSON.stringify(v)})`);
ok(performance.now() - t0 < 200, `the exponent cases took ${Math.round(performance.now() - t0)} ms; they must return at once`);
const formatted = [[1500000n, '1.5'], [-1n, '-0.000001'], [0n, '0'], [1000000n, '1'], [-1000000000000000n, '-1000000000'], [123n, '0.000123'], [-1500000n, '-1.5']];
for (const [q, want] of formatted) eq(m.formatQty(q), want, `formatQty(${q}n)`);
eq(m.qtyToNumber(1500000n), 1.5, 'qtyToNumber(1500000n)');
eq(m.qtyToNumber(m.QTY_LIMIT - 1n), 999999999.999999, 'qtyToNumber(QTY_LIMIT - 1n)');
mathError(m, () => m.qtyToNumber(m.QTY_LIMIT), 'out_of_range', 'qtyToNumber(QTY_LIMIT)');
mathError(m, () => m.qtyToNumber(-m.QTY_LIMIT), 'out_of_range', 'qtyToNumber(-QTY_LIMIT)');
for (const x of [0.1, 0.000001, 123.456789, 999999999.999999, -0.5, 42, -123456.000001]) ok(m.qtyToNumber(m.parseQty(x)) === x, `round trip of ${x}`);

const rates = [['123.000000000000', 123000000000000n], ['0.5', 500000000000n], ['-1', -1000000000000n], ['1.0000000000000', 1000000000000n], ['0', 0n]];
for (const [s, want] of rates) eq(m.parseRate(s), want, `parseRate('${s}')`);
mathError(m, () => m.parseRate('1.0000000000001'), 'too_precise', "parseRate('1.0000000000001')");
for (const s of ['abc', '1e3', '', ' 1', '.5']) mathError(m, () => m.parseRate(s), 'not_a_number', `parseRate('${s}')`);
const rateText = [[123000000000000n, '123.000000000000'], [-500000000000n, '-0.500000000000'], [0n, '0.000000000000'], [1n, '0.000000000001'], [-1n, '-0.000000000001']];
for (const [r, want] of rateText) eq(m.formatRate(r), want, `formatRate(${r}n)`);

const divs = [[5n, 2n, 3n], [-5n, 2n, -3n], [5n, -2n, -3n], [-5n, -2n, 3n], [4n, 3n, 1n], [-4n, 3n, -1n], [7n, 1n, 7n], [1n, 3n, 0n], [2n, 3n, 1n], [-2n, 3n, -1n], [0n, 5n, 0n]];
for (const [n, d, want] of divs) eq(m.roundDiv(n, d), want, `roundDiv(${n}n, ${d}n)`);
rangeError(() => m.roundDiv(1n, 0n), 'roundDiv(1n, 0n)');
eq(m.valueOf(1500000n, 3n), 5n, 'valueOf(1.5, 3) half away');
eq(m.valueOf(-1500000n, 3n), -5n, 'valueOf(-1.5, 3) half away');
eq(m.valueOf(333333n, 3n), 1n, 'valueOf(0.333333, 3)');
eq(m.valueOf(2000000n, 0n), 0n, 'valueOf(2, 0)');
eq(m.valueAtRate(1000000n, 333333333333333n), 333n, 'valueAtRate(1, 333.333333333333)');
eq(m.valueAtRate(1500000n, 1000000000000n), 2n, 'valueAtRate(1.5, 1) half away');
eq(m.rateOf(1000n, 3000000n), 333333333333333n, 'rateOf(1000, 3)');
eq(m.rateOf(-1000n, 3000000n), -333333333333333n, 'rateOf(-1000, 3)');
eq(m.rateOf(667n, 2000000n), 333500000000000n, 'rateOf(667, 2)');
rangeError(() => m.rateOf(1n, 0n), 'rateOf(1n, 0n)');
eq(m.rateFromUnit(50n), 50000000000000n, 'rateFromUnit(50n)');
finish(`quantity and cost spot checks ok (${parsed.length + formatted.length + divs.length} worked values)`);
