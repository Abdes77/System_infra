// @vitest-environment node
// `toExpr` and `whereToExpr` (docs/FORMULAS.md, "toExpr"; records.md section 4) on hand-written
// plans only: no function is registered here, so `CURRENT_USER`, `TODAY`, `NOW` and the logic
// and text functions are recognised by the translation itself.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { exprSize, toExpr, whereToExpr } from '../src/expr.ts';
import { lookupFunction } from '../src/functions/registry.ts';
import { countNodes } from '../src/tree.ts';
import type { FType, Node, NodeAt, Plan } from '../src/types.ts';
import { FUNCTION_NAMES } from './corpus-format.ts';

// This file shares its worker, where other files loaded the functions: it starts and ends with
// fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const TITLE = 'f-title';
const NOTES = 'f-notes';
const QTY = 'f-qty';
const DUE = 'f-due';
const ACTIVE = 'f-active';
const STAGE = 'f-stage';
const TAGS = 'f-tags';
const PLAIN = 'f-plain';

const TEXT_OPS = ['eq', 'ne', 'in', 'contains', 'startsWith', 'empty'];
const ORDER_OPS = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'empty'];
const OPS: Record<string, readonly string[]> = {
  [TITLE]: TEXT_OPS,
  [NOTES]: ['contains', 'startsWith', 'empty'],
  [QTY]: ORDER_OPS,
  [DUE]: ORDER_OPS,
  [ACTIVE]: ['eq', 'ne', 'empty'],
  [STAGE]: ['eq', 'ne', 'in', 'empty'],
  [TAGS]: ['hasAny', 'hasAll', 'empty'],
  ownerId: ['eq', 'ne', 'in', 'empty'],
  createdAt: ORDER_OPS,
};

// Node builders. `at` positions are made up; they only have to come back unchanged.
const field = (id: string, at?: NodeAt): Node => ({ k: 'field', id, ...(at ? { at } : {}) });
const num = (v: string, at?: NodeAt): Node => ({ k: 'num', v, ...(at ? { at } : {}) });
const text = (v: string, at?: NodeAt): Node => ({ k: 'text', v, ...(at ? { at } : {}) });
const bool = (v: boolean): Node => ({ k: 'bool', v });
const option = (fieldId: string, id: string, at?: NodeAt): Node => ({
  k: 'option',
  fieldId,
  id,
  ...(at ? { at } : {}),
});
const bin = (op: Extract<Node, { k: 'bin' }>['op'], l: Node, r: Node, at?: NodeAt): Node => ({
  k: 'bin',
  op,
  l,
  r,
  ...(at ? { at } : {}),
});
const not = (a: Node, at?: NodeAt): Node => ({ k: 'un', op: 'not', a, ...(at ? { at } : {}) });
const call = (fn: string, args: Node[], type?: FType, at?: NodeAt): Node => ({
  k: 'call',
  fn,
  args,
  ...(type === undefined ? {} : { type }),
  ...(at ? { at } : {}),
});
const currentUser = () => call('CURRENT_USER', [], 'user');
const today = () => call('TODAY', [], 'date');
const now = () => call('NOW', [], 'dateTime');

function plan(ast: Node, type: FType = 'boolean', filterOps = OPS): Plan {
  return {
    v: 1,
    ast,
    type,
    deps: [],
    needs: [],
    volatile: false,
    cross: false,
    nodes: countNodes(ast),
    filterOps,
  };
}

/** The root of the condition `toExpr` gives for a boolean plan of `ast`. */
function rootOf(ast: Node): unknown {
  const r = toExpr(plan(ast));
  if (!r.ok) throw new Error(`refused at ${r.from}-${r.to}`);
  expect(r.expr).toMatchObject({ v: 1 });
  expect(Object.keys(r.expr as object).sort()).toEqual(['root', 'v']);
  return (r.expr as { root: unknown }).root;
}

/** The refusal of a boolean plan of `ast`. */
function refusal(ast: Node, type: FType = 'boolean', filterOps = OPS) {
  return toExpr(plan(ast, type, filterOps));
}

const f = (id: string) => ({ field: id });
const v = (value: string | number | boolean) => ({ value });

describe('the test setup', () => {
  it('registers no function of FUNCTION_NAMES', () => {
    // Nothing here loads the function library, so the translation cannot lean on it.
    expect(FUNCTION_NAMES.filter((name) => lookupFunction(name) !== undefined)).toEqual([]);
  });
});

describe('toExpr: accepted forms', () => {
  it('translates every comparison operator with the field first', () => {
    const cases: [Extract<Node, { k: 'bin' }>['op'], string][] = [
      ['=', 'eq'],
      ['<>', 'ne'],
      ['<', 'lt'],
      ['<=', 'lte'],
      ['>', 'gt'],
      ['>=', 'gte'],
    ];
    for (const [op, want] of cases) {
      expect(rootOf(bin(op, field(QTY), num('5')))).toEqual({
        op: want,
        left: f(QTY),
        right: v(5),
      });
    }
  });

  it('swaps the operator for a literal first', () => {
    const cases: [Extract<Node, { k: 'bin' }>['op'], string][] = [
      ['=', 'eq'],
      ['<>', 'ne'],
      ['<', 'gt'],
      ['<=', 'gte'],
      ['>', 'lt'],
      ['>=', 'lte'],
    ];
    for (const [op, want] of cases) {
      expect(rootOf(bin(op, num('5'), field(QTY)))).toEqual({
        op: want,
        left: f(QTY),
        right: v(5),
      });
    }
  });

  it('translates number, text and boolean literals', () => {
    expect(rootOf(bin('>', field(QTY), num('1.50')))).toEqual({
      op: 'gt',
      left: f(QTY),
      right: v(1.5),
    });
    expect(rootOf(bin('>=', field(QTY), { k: 'un', op: '-', a: num('2.25') }))).toEqual({
      op: 'gte',
      left: f(QTY),
      right: v(-2.25),
    });
    expect(rootOf(bin('=', field(QTY), num('123456789012345')))).toEqual({
      op: 'eq',
      left: f(QTY),
      right: v(123456789012345),
    });
    expect(rootOf(bin('=', field(TITLE), text('Acme')))).toEqual({
      op: 'eq',
      left: f(TITLE),
      right: v('Acme'),
    });
    expect(rootOf(bin('<>', text('Acme'), field(TITLE)))).toEqual({
      op: 'ne',
      left: f(TITLE),
      right: v('Acme'),
    });
    expect(rootOf(bin('=', field(ACTIVE), bool(true)))).toEqual({
      op: 'eq',
      left: f(ACTIVE),
      right: v(true),
    });
    expect(rootOf(bin('=', bool(false), field(ACTIVE)))).toEqual({
      op: 'eq',
      left: f(ACTIVE),
      right: v(false),
    });
  });

  it('translates an option to its id', () => {
    expect(rootOf(bin('=', field(STAGE), option(STAGE, 'won')))).toEqual({
      op: 'eq',
      left: f(STAGE),
      right: v('won'),
    });
    expect(rootOf(bin('<>', option(STAGE, 'lost'), field(STAGE)))).toEqual({
      op: 'ne',
      left: f(STAGE),
      right: v('lost'),
    });
  });

  it('translates the three variables, on either side', () => {
    expect(rootOf(bin('=', field('ownerId'), currentUser()))).toEqual({
      op: 'eq',
      left: f('ownerId'),
      right: { var: 'user.id' },
    });
    expect(rootOf(bin('<', field(DUE), today()))).toEqual({
      op: 'lt',
      left: f(DUE),
      right: { var: 'today' },
    });
    expect(rootOf(bin('<', today(), field(DUE)))).toEqual({
      op: 'gt',
      left: f(DUE),
      right: { var: 'today' },
    });
    expect(rootOf(bin('>=', now(), field('createdAt')))).toEqual({
      op: 'lte',
      left: f('createdAt'),
      right: { var: 'now' },
    });
  });

  it('translates a system field', () => {
    expect(rootOf(bin('<', field('createdAt'), now()))).toEqual({
      op: 'lt',
      left: f('createdAt'),
      right: { var: 'now' },
    });
  });

  it('translates ISBLANK, IN, CONTAINS and STARTSWITH', () => {
    expect(rootOf(call('ISBLANK', [field(DUE)], 'boolean'))).toEqual({
      op: 'empty',
      arg: f(DUE),
    });
    expect(rootOf(call('IN', [field(QTY), num('1'), num('2'), num('3')], 'boolean'))).toEqual({
      op: 'in',
      left: f(QTY),
      right: [v(1), v(2), v(3)],
    });
    expect(
      rootOf(call('IN', [field(STAGE), option(STAGE, 'won'), option(STAGE, 'lost')], 'boolean')),
    ).toEqual({ op: 'in', left: f(STAGE), right: [v('won'), v('lost')] });
    expect(rootOf(call('IN', [field(TITLE), text('a'), text('b')], 'boolean'))).toEqual({
      op: 'in',
      left: f(TITLE),
      right: [v('a'), v('b')],
    });
    expect(rootOf(call('CONTAINS', [field(TITLE), text('call')], 'boolean'))).toEqual({
      op: 'contains',
      left: f(TITLE),
      right: v('call'),
    });
    expect(rootOf(call('STARTSWITH', [field(NOTES), text('urgent')], 'boolean'))).toEqual({
      op: 'startsWith',
      left: f(NOTES),
      right: v('urgent'),
    });
  });

  it('translates a bare boolean field as eq true', () => {
    expect(rootOf(field(ACTIVE))).toEqual({ op: 'eq', left: f(ACTIVE), right: v(true) });
    expect(rootOf(not(field(ACTIVE)))).toEqual({
      op: 'not',
      arg: { op: 'eq', left: f(ACTIVE), right: v(true) },
    });
  });

  it('translates nested AND, OR and NOT, operators and calls, flattened', () => {
    const a = bin('>', field(QTY), num('1'));
    const b = bin('=', field(STAGE), option(STAGE, 'won'));
    const c = field(ACTIVE);
    const d = call('ISBLANK', [field(DUE)], 'boolean');
    const A = { op: 'gt', left: f(QTY), right: v(1) };
    const B = { op: 'eq', left: f(STAGE), right: v('won') };
    const C = { op: 'eq', left: f(ACTIVE), right: v(true) };
    const D = { op: 'empty', arg: f(DUE) };
    // a AND b AND (c OR NOT d)
    expect(rootOf(bin('and', bin('and', a, b), bin('or', c, not(d))))).toEqual({
      op: 'and',
      args: [A, B, { op: 'or', args: [C, { op: 'not', arg: D }] }],
    });
    // AND(a, OR(b, c, d), NOT(AND(a, b)))
    expect(
      rootOf(
        call('AND', [
          a,
          call('OR', [b, c, d], 'boolean'),
          call('NOT', [call('AND', [a, b], 'boolean')], 'boolean'),
        ]),
      ),
    ).toEqual({
      op: 'and',
      args: [A, { op: 'or', args: [B, C, D] }, { op: 'not', arg: { op: 'and', args: [A, B] } }],
    });
    // (a OR b) OR (c OR d): one or; NOT NOT a stays two nots; AND of one operand is it.
    expect(rootOf(bin('or', bin('or', a, b), call('OR', [c, d], 'boolean')))).toEqual({
      op: 'or',
      args: [A, B, C, D],
    });
    expect(rootOf(not(not(a)))).toEqual({ op: 'not', arg: { op: 'not', arg: A } });
    expect(rootOf(call('AND', [a], 'boolean'))).toEqual(A);
  });
});

describe('toExpr: refused forms', () => {
  const span = (from: number, to: number) => ({ ok: false, code: 'not_filterable', from, to });

  it('refuses a via field at the field', () => {
    const via: Node = { k: 'field', id: TITLE, via: ['f-customer'], at: [0, 13] };
    expect(refusal(bin('=', via, text('x', [16, 19]), [0, 19]))).toEqual(span(0, 13));
  });

  it('refuses a variable', () => {
    const variable: Node = { k: 'var', name: 'threshold', at: [6, 15] };
    expect(refusal(bin('>', field(QTY, [0, 3]), variable, [0, 15]))).toEqual(span(6, 15));
    const recordVar: Node = { k: 'var', name: 'old', fieldId: STAGE, at: [8, 17] };
    expect(refusal(bin('=', field(STAGE, [0, 5]), recordVar, [0, 17]))).toEqual(span(8, 17));
  });

  it('refuses a rollup', () => {
    const rollup: Node = { k: 'rollup', fn: 'COUNT', typeId: 't', fieldId: 'r', at: [0, 11] };
    expect(refusal(bin('>', rollup, num('0', [14, 15]), [0, 15]))).toEqual(span(0, 11));
  });

  it('refuses arithmetic', () => {
    const product = bin('*', field(QTY, [0, 3]), num('2', [6, 7]), [0, 7]);
    expect(refusal(bin('>', product, num('8', [10, 11]), [0, 11]))).toEqual(span(0, 7));
    const minus: Node = { k: 'un', op: '-', a: field(QTY, [1, 4]), at: [0, 4] };
    expect(refusal(bin('>', minus, num('8', [7, 8]), [0, 8]))).toEqual(span(0, 4));
  });

  it('refuses another call (LEN) and ENDSWITH', () => {
    const len = call('LEN', [field(TITLE, [4, 9])], 'number', [0, 10]);
    expect(refusal(bin('>', len, num('3', [13, 14]), [0, 14]))).toEqual(span(0, 10));
    const ends = call('ENDSWITH', [field(TITLE, [9, 14]), text('x', [16, 19])], 'boolean', [0, 20]);
    expect(refusal(ends)).toEqual(span(0, 20));
  });

  it('refuses an operator missing from filterOps at the comparison', () => {
    expect(refusal(bin('<', field(TITLE, [0, 5]), text('m', [8, 11]), [0, 11]))).toEqual(
      span(0, 11),
    );
    expect(refusal(bin('=', field(NOTES, [0, 5]), text('m', [8, 11]), [0, 11]))).toEqual(
      span(0, 11),
    );
    expect(refusal(call('CONTAINS', [field(QTY), text('1')], 'boolean', [0, 20]))).toEqual(
      span(0, 20),
    );
    expect(refusal(call('IN', [field(TAGS), option(TAGS, 'a')], 'boolean', [0, 14]))).toEqual(
      span(0, 14),
    );
  });

  it('refuses a field without filterOps at the field', () => {
    expect(refusal(bin('=', field(PLAIN, [0, 5]), num('1', [8, 9]), [0, 9]))).toEqual(span(0, 5));
    expect(refusal(field(ACTIVE, [0, 6]), 'boolean', {})).toEqual(span(0, 6));
  });

  it('refuses a number that does not survive as a JSON number, or overflows', () => {
    expect(
      refusal(bin('=', field(QTY, [0, 3]), num('12345678901234567', [6, 23]), [0, 23])),
    ).toEqual(span(6, 23));
    expect(refusal(bin('=', field(QTY), num('0.1000000000000000000001', [6, 30])))).toEqual(
      span(6, 30),
    );
    const huge = `1${'0'.repeat(30)}`;
    expect(refusal(bin('<', field(QTY), num(huge, [6, 37])))).toEqual(span(6, 37));
  });

  it('refuses a plan that is not boolean at the whole tree', () => {
    expect(refusal(field(QTY, [0, 8]), 'number')).toEqual(span(0, 8));
    expect(refusal(text('x', [0, 3]), 'text')).toEqual(span(0, 3));
  });

  it('refuses a condition over the size limits at the whole tree', () => {
    const cmp = (i: number) => bin('=', field(QTY), num(String(i)));
    // Depth 11: ten NOTs around a comparison.
    let deep: Node = cmp(1);
    for (let i = 0; i < 10; i++) deep = not(deep);
    expect(refusal({ ...deep, at: [0, 50] } as Node)).toEqual(span(0, 50));
    // Depth 10 is fine.
    expect(toExpr(plan((deep as { a: Node }).a)).ok).toBe(true);
    // 203 nodes: two ANDs of 100 comparisons under one OR.
    const group = (base: number) =>
      call(
        'AND',
        Array.from({ length: 100 }, (_, i) => cmp(base + i)),
        'boolean',
      );
    const big = call('OR', [group(0), group(100)], 'boolean', [0, 99]);
    expect(refusal(big)).toEqual(span(0, 99));
    // 101 operands of one AND.
    const wide = call(
      'AND',
      Array.from({ length: 101 }, (_, i) => cmp(i)),
      'boolean',
      [0, 77],
    );
    expect(refusal(wide)).toEqual(span(0, 77));
    // 201 entries of one IN.
    const entries = Array.from({ length: 201 }, (_, i) => num(String(i)));
    expect(refusal(call('IN', [field(QTY), ...entries], 'boolean', [0, 66]))).toEqual(span(0, 66));
  });

  it('refuses other forms outside the subset', () => {
    // Two fields; two literals.
    expect(refusal(bin('>', field(QTY), field(QTY), [0, 11]))).toEqual(span(0, 11));
    expect(refusal(bin('=', num('1'), num('1'), [0, 5]))).toEqual(span(0, 5));
    // BLANK, a boolean literal alone, a literal as an IN entry that is a call.
    expect(refusal(bin('=', field(QTY), { k: 'blank', at: [6, 11] }))).toEqual(span(6, 11));
    expect(refusal({ k: 'bool', v: true, at: [0, 4] })).toEqual(span(0, 4));
    expect(
      refusal(
        call('IN', [field('ownerId'), call('CURRENT_USER', [], 'user', [12, 26])], 'boolean'),
      ),
    ).toEqual(span(12, 26));
    // CONTAINS with a part that is no literal; an option of another field.
    expect(
      refusal(call('CONTAINS', [field(TITLE), call('NOW', [], 'dateTime', [16, 21])], 'boolean')),
    ).toEqual(span(16, 21));
    expect(refusal(bin('=', field(STAGE), option('f-other', 'won', [8, 13])))).toEqual(span(8, 13));
    // A variable function of the wrong type; an unknown function without arguments.
    expect(refusal(bin('<', field(DUE), call('TODAY', [], 'dateTime', [6, 13])))).toEqual(
      span(6, 13),
    );
    expect(refusal(bin('<', field(DUE), call('T_LATER', [], 'date', [6, 15])))).toEqual(
      span(6, 15),
    );
    // A node without `at` answers 0, 0.
    expect(refusal(bin('>', field(QTY), field(QTY)))).toEqual(span(0, 0));
  });

  it('reports the first node outside the subset in text order', () => {
    const first = bin('*', field(QTY, [0, 3]), num('2', [6, 7]), [0, 7]);
    const second = call('LEN', [field(TITLE, [20, 25])], 'number', [16, 26]);
    const ast = bin(
      'or',
      bin('>', first, num('1', [10, 11]), [0, 11]),
      bin('>', second, num('3', [29, 30]), [16, 30]),
      [0, 30],
    );
    expect(refusal(ast)).toEqual(span(0, 7));
  });
});

describe('whereToExpr', () => {
  it('gives a flattened version 1 condition', () => {
    const where = bin(
      'and',
      bin('and', bin('=', field(STAGE), option(STAGE, 'won')), field(ACTIVE)),
      bin('>', field(QTY), num('2')),
    );
    expect(whereToExpr(where, OPS)).toEqual({
      ok: true,
      expr: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: f(STAGE), right: v('won') },
            { op: 'eq', left: f(ACTIVE), right: v(true) },
            { op: 'gt', left: f(QTY), right: v(2) },
          ],
        },
      },
    });
  });

  it('refuses a condition outside the subset covering the whole condition', () => {
    const product = bin('*', field(QTY, [17, 22]), num('2', [25, 26]), [17, 26]);
    expect(whereToExpr(bin('>', product, num('8', [29, 30]), [17, 30]), OPS)).toEqual({
      ok: false,
      code: 'where_not_filterable',
      from: 17,
      to: 30,
    });
  });

  it('keeps room for the loader: depth 9 and 198 nodes', () => {
    const cmp = (i: number) => bin('=', field(QTY), num(String(i)));
    let deep: Node = cmp(1);
    for (let i = 0; i < 8; i++) deep = not(deep);
    const nine = whereToExpr(deep, OPS);
    expect(nine.ok).toBe(true);
    if (nine.ok) expect(exprSize((nine.expr as { root: never }).root).depth).toBe(9);
    const ten = { ...not(deep), at: [3, 40] } as Node;
    expect(toExpr(plan(ten)).ok).toBe(true);
    expect(whereToExpr(ten, OPS)).toEqual({
      ok: false,
      code: 'where_not_filterable',
      from: 3,
      to: 40,
    });
    // 198 nodes pass, 199 do not: OR of two ANDs (1 + 2 + 98 + 97 = 198).
    const group = (n: number) =>
      call(
        'AND',
        Array.from({ length: n }, (_, i) => cmp(i)),
        'boolean',
      );
    const ok = whereToExpr(call('OR', [group(98), group(97)], 'boolean'), OPS);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(exprSize((ok.expr as { root: never }).root).nodes).toBe(198);
    expect(whereToExpr(call('OR', [group(98), group(98)], 'boolean', [1, 2]), OPS)).toEqual({
      ok: false,
      code: 'where_not_filterable',
      from: 1,
      to: 2,
    });
    expect(toExpr(plan(call('OR', [group(98), group(98)], 'boolean'))).ok).toBe(true);
  });
});
