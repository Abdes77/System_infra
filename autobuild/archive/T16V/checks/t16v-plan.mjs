// T16VS04 (Q16.5, Q16.6): spot checks of planMove and planReversal, worked by hand.
// `node autobuild/checks/t16v-plan.mjs`
import { bad, eq, finish, rangeError, stock } from './t16v-lib.mjs';

const m = await stock();
const R = 333333333333333n; // rateOf(1000, 3)
const S = { qty: 3000000n, value: 1000n, rate: R };
const move = (kind, lines, extra = {}) => ({ kind, warehouse: 'W', lines, balances: {}, allowNegative: {}, fallbackRate: {}, ...extra });
const ent = (line, warehouse, qty, value, qtyAfter, valueAfter, type = 'move') => ({ line, warehouse, product: 'P', qty, value, type, qtyAfter, valueAfter });
const none = { entries: [], balances: {}, lines: {}, total: 0n };

eq(m.planMove(move('receipt', [{ key: 'l1', product: 'P', qty: 3000000n, value: 1000n }])), {
  entries: [ent('l1', 'W', 3000000n, 1000n, 3000000n, 1000n)], balances: { 'W|P': S }, lines: { l1: { delta: 3000000n, value: 1000n } }, total: 1000n, issues: [],
}, 'receipt of 3 worth 1000');
eq(m.planMove(move('issue', [{ key: 'l1', product: 'P', qty: 1000000n }, { key: 'l2', product: 'P', qty: 2000000n }], { balances: { 'W|P': S } })), {
  entries: [ent('l1', 'W', -1000000n, -333n, 2000000n, 667n), ent('l2', 'W', -2000000n, -667n, 0n, 0n)],
  balances: { 'W|P': { qty: 0n, value: 0n, rate: 333500000000000n } }, lines: { l1: { delta: -1000000n, value: -333n }, l2: { delta: -2000000n, value: -667n } }, total: -1000n, issues: [],
}, 'two issues empty the stock; the second sees the first');
eq(m.planMove(move('issue', [{ key: 'l1', product: 'P', qty: 5000000n }], { balances: { 'W|P': S } })), {
  ...none, issues: [{ line: 'l1', code: 'insufficient_stock', available: 3000000n }],
}, 'issue beyond stock, refused');
eq(m.planMove(move('issue', [{ key: 'l1', product: 'P', qty: 5000000n }], { balances: { 'W|P': S }, allowNegative: { W: true } })), {
  entries: [ent('l1', 'W', -5000000n, -1667n, -2000000n, -667n)], balances: { 'W|P': { qty: -2000000n, value: -667n, rate: R } }, lines: { l1: { delta: -5000000n, value: -1667n } }, total: -1667n, issues: [],
}, 'issue beyond stock, allowed');
const neg = { qty: -2000000n, value: -667n, rate: R };
eq(m.planMove(move('receipt', [{ key: 'l1', product: 'P', qty: 2000000n, value: 700n }], { balances: { 'W|P': neg } })), {
  entries: [ent('l1', 'W', 2000000n, 700n, 0n, 33n), ent(null, 'W', 0n, -33n, 0n, 0n, 'revaluation')],
  balances: { 'W|P': { qty: 0n, value: 0n, rate: 350000000000000n } }, lines: { l1: { delta: 2000000n, value: 700n } }, total: 667n, issues: [],
}, 'receipt into negative stock reaching 0, with the revaluation entry');
const transfer = m.planMove(move('transfer', [{ key: 'l1', product: 'P', qty: 1000000n }], { toWarehouse: 'X', balances: { 'W|P': S } }));
eq(transfer, {
  entries: [ent('l1', 'W', -1000000n, -333n, 2000000n, 667n), ent('l1', 'X', 1000000n, 333n, 1000000n, 333n)],
  balances: { 'W|P': { qty: 2000000n, value: 667n, rate: 333500000000000n }, 'X|P': { qty: 1000000n, value: 333n, rate: 333000000000000n } },
  lines: { l1: { delta: -1000000n, value: -333n } }, total: 0n, issues: [],
}, 'transfer carries the source value');
eq(m.planMove(move('count', [{ key: 'l1', product: 'P', counted: 1000000n }], { balances: { 'W|P': S } })), {
  entries: [ent('l1', 'W', -2000000n, -667n, 1000000n, 333n)], balances: { 'W|P': { qty: 1000000n, value: 333n, rate: 333000000000000n } },
  lines: { l1: { delta: -2000000n, value: -667n, expected: 3000000n } }, total: -667n, issues: [],
}, 'count down');
eq(m.planMove(move('count', [{ key: 'l1', product: 'P', counted: 4000000n }], { balances: { 'W|P': S } })), {
  entries: [ent('l1', 'W', 1000000n, 333n, 4000000n, 1333n)], balances: { 'W|P': { qty: 4000000n, value: 1333n, rate: 333250000000000n } },
  lines: { l1: { delta: 1000000n, value: 333n, expected: 3000000n } }, total: 333n, issues: [],
}, 'count up at the rate');
eq(m.planMove(move('count', [{ key: 'l1', product: 'P', counted: 3000000n }], { balances: { 'W|P': S } })), {
  entries: [], balances: { 'W|P': S }, lines: { l1: { delta: 0n, value: 0n, expected: 3000000n } }, total: 0n, issues: [],
}, 'count equal writes no entry');
eq(m.planMove(move('adjustment', [{ key: 'l1', product: 'P', qty: 2000000n, unitCost: 25n }])), {
  entries: [ent('l1', 'W', 2000000n, 50n, 2000000n, 50n)], balances: { 'W|P': { qty: 2000000n, value: 50n, rate: 25000000000000n } }, lines: { l1: { delta: 2000000n, value: 50n } }, total: 50n, issues: [],
}, 'adjustment at the line cost');
eq(m.planMove(move('adjustment', [{ key: 'l1', product: 'P', qty: 2000000n }], { fallbackRate: { P: 50000000000000n } })).entries, [ent('l1', 'W', 2000000n, 100n, 2000000n, 100n)], 'adjustment at the fallback rate');
eq(m.planMove(move('adjustment', [{ key: 'l1', product: 'P', qty: 1000000n }])), { ...none, issues: [{ line: 'l1', code: 'no_cost' }] }, 'adjustment without a cost');
eq(m.planMove(move('receipt', [{ key: 'l1', product: 'P' }, { key: 'l2', product: 'P', qty: 1000000n }, { key: 'l3', product: 'P', qty: 1000000n, value: 10n }])), {
  entries: [ent('l3', 'W', 1000000n, 10n, 1000000n, 10n)], balances: { 'W|P': { qty: 1000000n, value: 10n, rate: 10000000000000n } }, lines: { l3: { delta: 1000000n, value: 10n } }, total: 10n,
  issues: [{ line: 'l1', code: 'quantity_required' }, { line: 'l2', code: 'cost_required' }],
}, 'every issue at once; the good line still planned');
eq(m.planMove(move('transfer', [{ key: 'l1', product: 'P', qty: 1000000n }, { key: 'l2', product: 'P' }], { balances: { 'W|P': S } })), {
  ...none, issues: [{ line: '', code: 'to_warehouse_required' }, { line: 'l2', code: 'quantity_required' }],
}, 'transfer without a destination');
eq(m.planMove(move('transfer', [{ key: 'l1', product: 'P', qty: 1000000n }], { toWarehouse: 'W' })).issues, [{ line: '', code: 'same_warehouse' }], 'transfer to itself');
const codes = (k, line) => m.planMove(move(k, [{ key: 'l1', product: 'P', ...line }])).issues.map((i) => i.code);
eq(codes('issue', { qty: 0n }), ['quantity_positive'], 'issue of 0');
eq(codes('adjustment', { qty: 0n }), ['quantity_nonzero'], 'adjustment of 0');
eq(codes('count', {}), ['counted_required'], 'count without a counted quantity');
eq(codes('receipt', { qty: 10n ** 15n, value: 1n }), ['out_of_range'], 'receipt of QTY_LIMIT');
eq(codes('receipt', { qty: 1n, value: 9007199254740992n }), ['out_of_range'], 'receipt value above the safe integers');
eq(m.planMove(move('receipt', [{ key: 'l1', product: 'P', qty: 1n, value: 0n }], { balances: { 'W|P': { qty: 10n ** 15n - 1n, value: 0n, rate: 0n } } })).issues.map((i) => i.code), ['out_of_range'], 'receipt over the quantity limit');
eq(m.planMove(move('count', [{ key: 'l1', product: 'P', counted: 999999999000000n }], { balances: { 'W|P': { qty: -999999999000000n, value: -1000n, rate: R } }, allowNegative: { W: true } })), {
  ...none, issues: [{ line: 'l1', code: 'out_of_range' }],
}, 'count of 999,999,999 on -999,999,999: the entry quantity 1,999,999,998 is out of range although the state after it is not');
rangeError(() => m.planMove(move('receipt', [{ key: 'l1', product: 'P', qty: 1n, value: 1n }, { key: 'l1', product: 'P', qty: 1n, value: 1n }])), 'two lines with one key');

// Reversals (rule 6).
const strip = (es) => es.map(({ qtyAfter, valueAfter, ...e }) => e);
eq(m.planReversal({ entries: [], balances: {}, allowNegative: {} }), { ...none, issues: [] }, 'reversal of nothing');
eq(m.planReversal({ entries: strip([ent('l1', 'W', 3000000n, 1000n, 0n, 0n)]), balances: { 'W|P': S }, allowNegative: {} }), {
  entries: [ent('l1', 'W', -3000000n, -1000n, 0n, 0n)], balances: { 'W|P': { qty: 0n, value: 0n, rate: R } }, lines: { l1: { delta: -3000000n, value: -1000n } }, total: -1000n, issues: [],
}, 'reversal of a receipt');
const withReval = strip([ent('l1', 'W', 2000000n, 700n, 0n, 33n), ent(null, 'W', 0n, -33n, 0n, 0n, 'revaluation')]);
const after = { 'W|P': { qty: 0n, value: 0n, rate: 350000000000000n } };
eq(m.planReversal({ entries: withReval, balances: after, allowNegative: { W: true } }), {
  entries: [ent(null, 'W', 0n, 33n, 0n, 33n, 'revaluation'), ent('l1', 'W', -2000000n, -700n, -2000000n, -667n)],
  balances: { 'W|P': { qty: -2000000n, value: -667n, rate: 350000000000000n } }, lines: { l1: { delta: -2000000n, value: -700n } }, total: -667n, issues: [],
}, 'reversal with a revaluation entry returns to the state before the move; no new revaluation midway');
eq(m.planReversal({ entries: withReval, balances: after, allowNegative: {} }), { ...none, issues: [{ line: 'l1', code: 'insufficient_stock', available: 0n }] }, 'reversal below zero, refused');
eq(m.planReversal({ entries: strip(transfer.entries), balances: transfer.balances, allowNegative: {} }), {
  entries: [ent('l1', 'X', -1000000n, -333n, 0n, 0n), ent('l1', 'W', 1000000n, 333n, 3000000n, 1000n)],
  balances: { 'X|P': { qty: 0n, value: 0n, rate: 333000000000000n }, 'W|P': S }, lines: { l1: { delta: 1000000n, value: 333n } }, total: 0n, issues: [],
}, 'reversal of a transfer');
finish(bad.length ? '' : 'planMove and planReversal spot checks ok');
