// What a view may be asked (autobuild/SPEC.md Q60.21, ../../src/module-views/query.ts): the columns a
// person may name, the limits, the cursor, and that a filter means the same in memory and in SQL.
// The random parts have one seed, printed; another number in `SEED` makes other cases.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { defineView, type ViewColumn } from '@erp/module-registry';
import {
  FIELD_TYPES,
  type FieldSql,
  type FieldTypeKey,
  SYSTEM_FIELDS,
  ValidationError,
} from '@erp/records';
import type { Expr, ExprNode, Literal, Operand, Scope } from '@erp/records/expr';
import { type Atom, afterSql, compileExpr, encodeCursor } from '@erp/records/query';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  makeCursor,
  pseudoType,
  readQuery,
  rowFilter,
  type ViewQuery,
  viewId,
} from '../../src/module-views/index.ts';
import { mapped } from '../../src/store-errors.ts';

const SEED = 6021;
console.log(`module-views/query.test.ts: seed ${SEED}`);

const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ME = uuid(1);
const scope: Scope = { user: { id: ME }, now: '2026-03-04T05:06:07.123Z' };

const col = <const T extends FieldTypeKey, const M extends Partial<ViewColumn>>(
  type: T,
  marks: M,
) => ({ type, labelKey: 'demo:columns.any', ...marks });
const both = { sort: true, filter: true } as const;
const options = ['open', 'done', 'old'].map((value) => ({
  value,
  labelKey: 'demo:states.any',
}));
const columns = {
  name: col('text', both),
  other: col('email', both),
  note: col('longText', { filter: true }),
  amount: col('number', both),
  price: col('money', both),
  day: col('date', both),
  at: col('dateTime', both),
  active: col('boolean', both),
  state: col('choice', { ...both, options }),
  tags: col('multiChoice', { filter: true, options }),
  owner: col('user', { filter: true }),
  // Names a record has too: one of the same type, one of another.
  createdAt: col('dateTime', both),
  version: col('text', both),
  // Marked, and hidden from the person in every case below.
  secret: col('text', both),
  secretTags: col('multiChoice', { filter: true, options }),
  // Neither sorted nor filtered by.
  plain: col('text', {}),
} as const;
type Column = keyof typeof columns;
const base = {
  module: 'demo',
  kind: 'rows',
  labelKey: 'demo:views.any',
  columns,
  title: 'name',
} as const;
const view = defineView({ ...base, name: 'all' });
const byName = defineView({ ...base, name: 'all', defaultSort: { column: 'name', dir: 'desc' } });
const bySecret = defineView({
  ...base,
  name: 'all',
  defaultSort: { column: 'secret', dir: 'asc' },
});

const hidden = new Set(['secret', 'secretTags']);
type Input = Parameters<typeof readQuery>[1];
type Options = Partial<Parameters<typeof readQuery>[2]>;
const read = (input: Input, options: Options = {}, spec = view): ViewQuery =>
  readQuery(spec, input, { hidden, scope, hiddenDefault: 'id', ...options });

/** The whole answer to a refused question, as text: what the API sends, and the error itself. */
async function answerOf(run: () => unknown): Promise<string> {
  const errors = {
    VALIDATION: (options?: object) => new ORPCError('VALIDATION', { defined: true, ...options }),
  };
  let own = '';
  try {
    await mapped(errors, async () => {
      try {
        return run();
      } catch (error) {
        const { name, message } = error as Error;
        own = JSON.stringify({ name, message, ...(error as object) });
        throw error;
      }
    });
  } catch (error) {
    if (!(error instanceof ORPCError)) throw error;
    return `${JSON.stringify(error)} ${own}`;
  }
  return 'accepted';
}
/** The issues of a refused question. */
function issuesOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    if (error instanceof ValidationError) return error.issues;
    throw error;
  }
  return 'accepted';
}
const issue = (path: string, code: string) => [{ path, code }];
const INVALID_CURSOR = issue('cursor', 'invalid_cursor');

const doc = (root: unknown): Expr => ({ v: 1, root }) as Expr;
const eq = (left: Operand, right: Operand): ExprNode => ({ op: 'eq', left, right });
const isX = (field: string) => eq({ field }, { value: 'x' });
const notDeep = (levels: number, leaf: unknown): unknown =>
  levels === 0 ? leaf : { op: 'not', arg: notDeep(levels - 1, leaf) };
const decoded = (cursor: string) =>
  JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<string, unknown>;

/** Hidden, unknown and unmarked; then what a record has, and what every object has. */
const UNNAMEABLE = [
  'secret',
  'ghost',
  'plain',
  'secretTags',
  ...Object.keys(SYSTEM_FIELDS).filter((name) => !Object.hasOwn(columns, name)),
  '__proto__',
  'constructor',
  '',
  'secret\u0000',
];

describe('a column this person may not name', () => {
  const ok = isX('name');
  const forms: [form: string, filter: (field: string) => unknown][] = [
    ['left', (f) => doc(isX(f))],
    ['right', (f) => doc(eq({ field: 'name' }, { field: f }))],
    ['right of a value', (f) => doc(eq({ value: 'x' }, { field: f }))],
    ['empty', (f) => doc({ op: 'empty', arg: { field: f } })],
    ['not', (f) => doc({ op: 'not', arg: isX(f) })],
    ['and', (f) => doc({ op: 'and', args: [ok, isX(f)] })],
    ['or', (f) => doc({ op: 'or', args: [isX(f), ok] })],
    ['and, or', (f) => doc({ op: 'and', args: [ok, { op: 'or', args: [ok, isX(f)] }] })],
    ['in, left', (f) => doc({ op: 'in', left: { field: f }, right: [{ value: 'x' }] })],
    [
      'in, an entry',
      (f) => doc({ op: 'in', left: { field: 'name' }, right: [{ value: 'x' }, { field: f }] }),
    ],
    ['hasAny, left', (f) => doc({ op: 'hasAny', left: { field: f }, right: [{ value: 'open' }] })],
    [
      'hasAny, an entry',
      (f) => doc({ op: 'hasAny', left: { field: 'tags' }, right: [{ field: f }] }),
    ],
    ['hasAll, left', (f) => doc({ op: 'hasAll', left: { field: f }, right: [{ value: 'open' }] })],
    // What is refused for another reason with a column one may name.
    ['a wrong operator', (f) => doc({ op: 'lt', left: { field: f }, right: { value: 'x' } })],
    ['a wrong value', (f) => doc(eq({ field: f }, { value: 1 }))],
    ['too deep', (f) => doc(notDeep(12, isX(f)))],
    ['far too deep', (f) => doc(notDeep(5_000, isX(f)))],
    ['too many', (f) => doc({ op: 'and', args: [...Array(40).fill(ok), isX(f)] })],
    ['beside a refused condition', (f) => doc({ op: 'or', args: [{ op: 'like' }, isX(f)] })],
    ['a member too many', (f) => doc({ ...isX(f), extra: true })],
    ['an operand of two members', (f) => doc(eq({ field: f, value: 'x' } as Operand, ok as never))],
    ['inside a value', (f) => doc(eq({ field: 'name' }, { value: { field: f } } as never))],
    ['another version', (f) => ({ v: 2, root: isX(f) })],
    ['no root', (f) => ({ v: 1, field: f })],
  ];

  it.each(forms)('is unknown_column in a filter, the same bytes for each: %s', async (_, form) => {
    expect(issuesOf(() => read({ filter: form('ghost') as Expr }))).toEqual(
      issue('filter', 'unknown_column'),
    );
    const answers = new Set<string>();
    for (const name of UNNAMEABLE) {
      answers.add(await answerOf(() => read({ filter: form(name) as Expr })));
    }
    expect([...answers]).toHaveLength(1);
    expect([...answers][0]).not.toMatch(/ghost|secret|plain|ownerId/);
  });

  it('is unknown_column in a sort, the same bytes for each', async () => {
    const forms: ((column: string) => unknown)[] = [
      (column) => [{ column, dir: 'asc' }],
      (column) => [
        { column: 'name', dir: 'asc' },
        { column, dir: 'desc' },
      ],
      // Refused for another reason with a column one may name.
      (column) => [
        { column, dir: 'asc' },
        { column, dir: 'asc' },
      ],
      (column) => [{ column, dir: 'up' }],
      (column) => ['name', 'at', 'day', column].map((each) => ({ column: each, dir: 'asc' })),
    ];
    const answers = new Set<string>();
    for (const form of forms) {
      // `tags` is filtered by and not sorted by.
      for (const name of [...UNNAMEABLE, 'tags', 'note']) {
        answers.add(await answerOf(() => read({ sort: form(name) as never })));
      }
    }
    expect([...answers]).toHaveLength(1);
    expect(issuesOf(() => read({ sort: [{ column: 'secret', dir: 'asc' }] }))).toEqual(
      issue('sort', 'unknown_column'),
    );
  });

  it('is told before anything else about the question', () => {
    const sort = [{ column: 'secret', dir: 'asc' as const }];
    const tooDeep = doc(notDeep(5, isX('name')));
    expect(issuesOf(() => read({ filter: tooDeep, sort, cursor: 'x' }))).toEqual(
      issue('sort', 'unknown_column'),
    );
    expect(issuesOf(() => read({ filter: doc(isX('ghost')), sort }))).toEqual(
      issue('filter', 'unknown_column'),
    );
  });

  it('is one a person who sees the column may name', () => {
    const none = { hidden: new Set<string>() };
    const filter = doc(isX('secret'));
    const sort = [{ column: 'secret', dir: 'asc' as const }];
    expect(read({ filter, sort }, none)).toMatchObject({ filter, sort });
  });

  it('is not a system name the view has as a column', () => {
    const since: ExprNode = { op: 'gte', left: { field: 'createdAt' }, right: { var: 'now' } };
    expect(read({ filter: doc(since) }).filter).toEqual(doc(since));
    // A text here, where a record's version is a number.
    expect(read({ filter: doc(isX('version')) }).filter).toEqual(doc(isX('version')));
    expect(issuesOf(() => read({ filter: doc(isX('createdAt')) }))).toEqual(
      issue('filter', 'type_mismatch'),
    );
    const hiddenToo = { hidden: new Set(['createdAt']) };
    expect(issuesOf(() => read({ filter: doc(since) }, hiddenToo))).toEqual(
      issue('filter', 'unknown_column'),
    );
  });
});

describe('the other refusals', () => {
  const many = (n: number, node: unknown = isX('name')) =>
    doc({ op: 'and', args: Array(n).fill(node) });

  it('takes 20 conditions and depth 3, and no more', () => {
    const tooComplex = issue('filter', 'filter_too_complex');
    const issues = (filter: Expr) => issuesOf(() => read({ filter }));
    expect(issues(many(20))).toBe('accepted');
    expect(issues(many(21))).toEqual(tooComplex);
    const half = (n: number) => ({ op: 'or', args: Array(n).fill(isX('name')) });
    expect(issues(doc({ op: 'and', args: [half(10), half(10)] }))).toBe('accepted');
    expect(issues(doc({ op: 'and', args: [half(10), half(11)] }))).toEqual(tooComplex);
    expect(issues(doc(notDeep(2, isX('name'))))).toBe('accepted');
    expect(issues(doc(notDeep(3, isX('name'))))).toEqual(tooComplex);
    expect(issues(doc(notDeep(5_000, isX('name'))))).toEqual(tooComplex);
    // A group of nothing counts as a condition.
    expect(issues(many(20, { op: 'or', args: [] }))).toBe('accepted');
    expect(issues(many(21, { op: 'or', args: [] }))).toEqual(tooComplex);
  });

  it('keeps the codes of a filter of records', () => {
    const cases: [filter: unknown, code: string][] = [
      [null, 'invalid_shape'],
      ['name = 1', 'invalid_shape'],
      [{ v: 1 }, 'invalid_shape'],
      [doc({ op: 'like', left: { field: 'name' }, right: { value: 'x' } }), 'invalid_shape'],
      [doc(eq({ field: 'name' }, { var: 'user.email' as never })), 'invalid_shape'],
      [doc(eq({ field: ['secret'] } as never, { value: 'x' })), 'invalid_shape'],
      [doc(eq({ field: 'name' }, { value: 'a\u0000b' })), 'invalid_shape'],
      [doc(eq({ field: 'name' }, { value: 'a\ud800b' })), 'invalid_shape'],
      [{ v: 2, root: isX('name') }, 'unsupported_version'],
      [doc({ op: 'lt', left: { field: 'name' }, right: { value: 'x' } }), 'operator_not_allowed'],
      [
        doc({ op: 'eq', left: { field: 'tags' }, right: { value: 'open' } }),
        'operator_not_allowed',
      ],
      [doc(eq({ field: 'amount' }, { value: 'x' })), 'type_mismatch'],
      [doc(eq({ field: 'amount' }, { field: 'name' })), 'type_mismatch'],
      [doc(eq({ field: 'name' }, { var: 'user.id' })), 'type_mismatch'],
    ];
    for (const [filter, code] of cases) {
      expect(
        issuesOf(() => read({ filter: filter as Expr })),
        JSON.stringify(filter),
      ).toEqual(issue('filter', code));
    }
  });

  it('takes two sort columns, each once', () => {
    const by = (...names: string[]) =>
      names.map((column) => ({ column, dir: 'asc' as const })) as Input['sort'];
    const invalid = issue('sort', 'invalid_sort');
    expect(read({ sort: by('name', 'at') }).sort).toEqual(by('name', 'at'));
    expect(issuesOf(() => read({ sort: by('name', 'at', 'day') }))).toEqual(invalid);
    expect(issuesOf(() => read({ sort: by('name', 'name') }))).toEqual(invalid);
    for (const bad of [[null], ['name'], [{ column: 1, dir: 'asc' }], [{ column: 'name' }]]) {
      expect(issuesOf(() => read({ sort: bad as never }))).toEqual(invalid);
    }
    expect(issuesOf(() => read({ sort: [{ column: 'name', dir: 'asc; drop' as never }] }))).toEqual(
      invalid,
    );
  });

  it('answers what the makers of views need', () => {
    expect(read({})).toEqual({
      filter: null,
      sort: [],
      limit: 25,
      q: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      after: null,
      type: pseudoType(view, hidden),
    });
    expect(read({ limit: 100 }).limit).toBe(100);
    const { fields } = read({}).type;
    expect(fields.map(({ id }) => id)).toEqual(Object.keys(columns).filter((c) => !hidden.has(c)));
    expect(fields.find(({ id }) => id === 'state')).toEqual({
      id: 'state',
      key: 'state',
      type: 'choice',
      options: [{ id: 'open' }, { id: 'done' }, { id: 'old' }],
    });
  });

  it('gives a variable the values of the scope alone', () => {
    const mine = read({ filter: doc(eq({ field: 'owner' }, { var: 'user.id' })) });
    const keeps = rowFilter(mine.type, mine.filter, scope);
    expect([keeps({ owner: ME }), keeps({ owner: uuid(2) }), keeps({})]).toEqual([
      true,
      false,
      false,
    ]);
    // Nobody gave a page or a variable of a role: no value.
    const page = read({ filter: doc(eq({ field: 'name' }, { var: 'page.name' })) });
    expect(rowFilter(page.type, page.filter, scope)({ name: 'x' })).toBe(false);
  });
});

describe('a cursor', () => {
  const sort = [
    { column: 'name', dir: 'asc' as const },
    { column: 'at', dir: 'desc' as const },
  ];
  const input: Input = { sort, filter: doc(isX('other')), params: { unit: 'a', any: null } };
  const keys = ['Åsa', '2026-03-04T05:06:07.123456Z'];
  const query = read(input);
  const cursor = makeCursor(query, keys, ME);

  it('is where the page before ended, for any limit', () => {
    expect(read({ ...input, cursor, limit: 7 }).after).toEqual({ k: keys, id: ME });
    expect(decoded(cursor)).toEqual({ v: 1, q: query.q, k: keys, id: ME });
  });

  it("is refused when it is another question's", () => {
    const others: [Input, typeof view?][] = [
      [{ ...input, params: { unit: 'b', any: null } }],
      [{ ...input, params: { unit: 'a' } }],
      [{ sort, filter: doc(isX('other')) }],
      [{ ...input, filter: doc(isX('name')) }],
      [{ sort, params: { ...input.params } }],
      [{ ...input, sort: [...sort].reverse() }],
      [{ ...input, sort: sort.map((each) => ({ ...each, dir: 'asc' as const })) }],
      [{ ...input, sort: sort.slice(0, 1) }],
      [input, defineView({ ...base, name: 'more' }) as typeof view],
    ];
    for (const [other, spec] of others) {
      expect(issuesOf(() => read({ ...other, cursor }, {}, spec))).toEqual(INVALID_CURSOR);
    }
  });

  it('is refused when it is cut, or written in another way', () => {
    const issues = (text: unknown) => issuesOf(() => read({ ...input, cursor: text as string }));
    for (let end = 0; end < cursor.length; end++) {
      expect(issues(cursor.slice(0, end))).toEqual(INVALID_CURSOR);
      if (end > 0) expect(issues(cursor.slice(end))).toEqual(INVALID_CURSOR);
    }
    const json = (value: unknown, space?: number) =>
      Buffer.from(JSON.stringify(value, null, space), 'utf8').toString('base64url');
    const { v, q, k, id } = decoded(cursor);
    expect(issues(json({ v, q, k, id }))).toBe('accepted');
    const changed = [
      json({ v, q, k, id }, 1),
      json({ id, k, q, v }),
      json({ v, q, k, id, by: 'secret' }),
      json({ v: 2, q, k, id }),
      json({ v, q: `${String(q)}x`, k, id }),
      json({ v, q, k: keys.slice(1), id }),
      json({ v, q, k: [...keys, null], id }),
      json({ v, q, k, id: 'x' }),
      json([v, q, k, id]),
      `${cursor}=`,
      `${cursor} `,
      '',
      null,
      7,
    ];
    for (const text of changed) expect(issues(text), String(text)).toEqual(INVALID_CURSOR);
  });

  it('is refused, or a place of the same question, whatever character is changed', () => {
    let refused = 0;
    for (let i = 0; i < cursor.length; i++) {
      for (const char of ['A', '_', String.fromCharCode(cursor.charCodeAt(i) ^ 1)]) {
        const text = cursor.slice(0, i) + char + cursor.slice(i + 1);
        if (text === cursor) continue;
        const got = issuesOf(() => read({ ...input, cursor: text }));
        if (got !== 'accepted') {
          expect(got).toEqual(INVALID_CURSOR);
          refused += 1;
        } else expect(decoded(text).q).toBe(query.q);
      }
    }
    expect(refused).toBeGreaterThan(cursor.length);
  });

  it('holds a value of the type of its column, or none', () => {
    const values: Partial<Record<Column, [good: unknown[], bad: unknown[]]>> = {
      name: [
        ['', 'x'],
        [1, true, {}, ['x'], 'a\u0000b'],
      ],
      amount: [
        [0, -1.5, 1e300],
        ['1', true, {}],
      ],
      price: [
        [{ amount: 5, currency: 'SEK' }],
        [5, { amount: 0.5, currency: 'SEK' }, { amount: 5 }, { amount: 5, currency: ['SEK'] }],
      ],
      day: [['2026-02-28'], ['2026-02-30', '2026-02-28T00:00:00.000Z', 20260228]],
      // Only the whole value of the column, not the one a row shows.
      at: [['2026-03-04T05:06:07.123456Z'], ['2026-03-04T05:06:07.123Z', 'now', 0]],
      active: [
        [true, false],
        ['true', 0],
      ],
      state: [
        ['open', 'gone'],
        [1, ['open']],
      ],
    };
    for (const [column, [good, bad]] of Object.entries(values)) {
      const asked: Input = { sort: [{ column, dir: 'asc' }] };
      const one = read(asked);
      for (const k of [null, ...good]) {
        expect(read({ ...asked, cursor: makeCursor(one, [k], ME) }).after?.k).toEqual([k]);
      }
      for (const k of bad) {
        const text = encodeCursor(one.q, { k: [k], id: ME });
        expect(
          issuesOf(() => read({ ...asked, cursor: text })),
          column,
        ).toEqual(INVALID_CURSOR);
        expect(() => makeCursor(one, [k], ME)).toThrow('demo.all');
      }
      expect(() => makeCursor(one, [], ME)).toThrow('demo.all');
    }
  });

  it('takes a UUID as id, or what the view says', () => {
    const one = read({});
    for (const id of ['plan:basic', 'å/ä b', 'x'.repeat(200)]) {
      const text = makeCursor(one, [], id);
      expect(issuesOf(() => read({ cursor: text }))).toEqual(INVALID_CURSOR);
      expect(read({ cursor: text }, { id: viewId }).after).toEqual({ k: [], id });
    }
    for (const id of ['', 'x'.repeat(201), 'a\nb', 'a\u0000', 'a\u202eb', '\ud800', 'a\u2028']) {
      const text = encodeCursor(one.q, { k: [], id });
      expect(issuesOf(() => read({ cursor: text }, { id: viewId }))).toEqual(INVALID_CURSOR);
      expect(() => makeCursor(one, [], id)).toThrow('demo.all');
    }
  });
});

describe("the view's own sort", () => {
  it('counts when the caller names none', () => {
    const own = [{ column: 'name', dir: 'desc' }];
    const mine: Input['sort'] = [{ column: 'at', dir: 'asc' }];
    for (const hiddenDefault of ['id', 'refuse'] as const) {
      expect(read({}, { hiddenDefault }, byName as never).sort).toEqual(own);
      expect(read({ sort: [] }, { hiddenDefault }, byName as never).sort).toEqual(own);
      expect(read({ sort: mine }, { hiddenDefault }, byName as never).sort).toEqual(mine);
      // A hidden one is in nobody's way who names another.
      expect(read({ sort: mine }, { hiddenDefault }, bySecret as never).sort).toEqual(mine);
    }
  });

  it('is not applied when it is hidden: the order and the cursor are of the id alone', () => {
    const query = read({}, {}, bySecret as never);
    expect(query.sort).toEqual([]);
    // The question of a view that has no sort of its own: nothing tells that there is one.
    expect(query).toEqual(read({}));
    const cursor = makeCursor(query, [], ME);
    expect(decoded(cursor)).toEqual({ v: 1, q: read({}).q, k: [], id: ME });
    expect(() => makeCursor(query, ['the secret'], ME)).toThrow('demo.all');
    expect(read({ cursor }, {}, bySecret as never).after).toEqual({ k: [], id: ME });
    // The cursor of somebody who sees the column is one of another question.
    const seeing = { hidden: new Set<string>() };
    const theirs = makeCursor(read({}, seeing, bySecret as never), ['x'], ME);
    expect(issuesOf(() => read({ cursor: theirs }, {}, bySecret as never))).toEqual(INVALID_CURSOR);
  });

  it('is refused when it is hidden and the view says so, as an unknown column is', async () => {
    const refuse = { hiddenDefault: 'refuse' as const };
    const unknown = await answerOf(() => read({ sort: [{ column: 'ghost', dir: 'asc' }] }));
    expect(unknown).toContain('unknown_column');
    expect(await answerOf(() => read({}, refuse, bySecret as never))).toBe(unknown);
    expect(await answerOf(() => read({ sort: [] }, refuse, bySecret as never))).toBe(unknown);
    const late: Input = { filter: doc(notDeep(5, isX('name'))), cursor: 'x' };
    expect(await answerOf(() => read(late, refuse, bySecret as never))).toBe(unknown);
  });
});

// ---------- random filters and pages, on PostgreSQL ----------

/** mulberry32: a small generator with a seed. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Row = Record<string, unknown>;
const TEXTS = ['', ' ', 'a', 'A', 'ab', 'Åsa', 'åsa', '%', '_', "o'x; --", 'straße', 'مرحبا', '1'];
/** The values a column of each class takes; few, so that rows are equal and filters hit. */
const POOL: Partial<Record<FieldTypeKey, readonly unknown[]>> = {
  text: TEXTS,
  email: TEXTS,
  longText: TEXTS,
  number: [0, 1, -1, 2.5, 0.1, 1e12],
  money: [0, 5, -5].flatMap((amount) => ['EUR', 'SEK'].map((currency) => ({ amount, currency }))),
  date: ['2026-01-01', '2026-03-04', '1999-12-31'],
  dateTime: ['2026-03-04T05:06:07.123Z', '2026-03-04T05:06:07.124Z', '2025-12-31T23:59:59.999Z'],
  boolean: [true, false],
  choice: ['open', 'done', 'old'],
  multiChoice: [[], ['open'], ['open', 'done'], ['old', 'done', 'open']],
  user: [ME, uuid(2), uuid(3)],
};
const NAMES = Object.keys(columns).filter((name) => !hidden.has(name) && name !== 'plain');
const typeOf = (name: string): FieldTypeKey => columns[name as Column].type;
const kindOf = (name: string) => {
  const { kind } = FIELD_TYPES[typeOf(name)];
  return kind === 'money' ? 'bigint' : kind;
};

/** `(values …) as r(…)` of the rows, each value a parameter; `r.id` is a text. */
function valuesSql(rows: readonly Row[], params: unknown[]): string {
  const bind = (value: unknown, cast: string) => {
    params.push(value ?? null);
    return `$${params.length}::${cast}`;
  };
  const cells = (row: Row) => [
    bind(row.id, 'text'),
    ...NAMES.flatMap((name) => {
      const value = row[name];
      if (typeOf(name) === 'money') {
        const money = value as { amount: number; currency: string } | null;
        return [bind(money?.amount, 'bigint'), bind(money?.currency, 'text')];
      }
      const json = typeOf(name) === 'multiChoice' && value !== null;
      return [bind(json ? JSON.stringify(value) : value, kindOf(name))];
    }),
  ];
  const heads = NAMES.flatMap((name) =>
    typeOf(name) === 'money' ? [`"${name}"`, `"${name}_currency"`] : [`"${name}"`],
  );
  const lines = rows.map((row) => `(${cells(row).join(', ')})`);
  return `(values ${lines.join(', ')}) as r(id, ${heads.join(', ')})`;
}

const columnSql = (name: string): FieldSql => ({
  type: typeOf(name),
  sql: `r."${name}"`,
  ...(typeOf(name) === 'money' && { currencySql: `r."${name}_currency"` }),
});

describe(`on PostgreSQL, seed ${SEED}`, () => {
  let tenant: TestTenant;
  let db: TenantDb;
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('500 random filters keep the rows in memory that they keep in SQL', async () => {
    const rnd = prng(SEED);
    const int = (n: number) => Math.floor(rnd() * n);
    const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
    const anyOf = (name: string) => pick(POOL[typeOf(name)] as unknown[]);
    const used = new Set<string>();

    const operand = (name: string): Operand => {
      const { class: cls } = FIELD_TYPES[typeOf(name)];
      const roll = rnd();
      if (roll < 0.15) {
        return { field: pick(NAMES.filter((n) => FIELD_TYPES[typeOf(n)].class === cls)) };
      }
      if (roll < 0.25) {
        const own = { id: 'user.id', date: 'today', dateTime: 'now' } as const;
        return { var: cls in own ? own[cls as keyof typeof own] : 'page.none' };
      }
      return { value: anyOf(name) as Literal };
    };
    const condition = (): ExprNode => {
      const name = pick(NAMES);
      const left = { field: name };
      if (rnd() < 0.12) {
        used.add('empty');
        return { op: 'empty', arg: left };
      }
      const op = pick(FIELD_TYPES[typeOf(name)].ops);
      used.add(`${op} ${typeOf(name)}`);
      if (op === 'hasAny' || op === 'hasAll') {
        const entries = Array.from({ length: 1 + int(3) }, () => ({ value: pick(options).value }));
        return { op, left, right: entries };
      }
      if (op === 'in') {
        return { op, left, right: Array.from({ length: 1 + int(4) }, () => operand(name)) };
      }
      const right = operand(name);
      // The field on the right side, now and then; of two fields the left one says what is allowed.
      return rnd() < 0.2 && !('field' in right)
        ? { op, left: right, right: left }
        : { op, left, right };
    };
    const node = (depth: number): ExprNode => {
      const roll = rnd();
      if (depth === 3 || roll < 0.3) return condition();
      if (roll < 0.45) return { op: 'not', arg: node(depth + 1) };
      const args = Array.from({ length: int(depth === 1 ? 5 : 4) }, () => node(depth + 1));
      return { op: roll < 0.72 ? 'and' : 'or', args };
    };

    let telling = 0;
    for (let round = 0; round < 500; round++) {
      const rows = Array.from(
        { length: 1 + int(12) },
        (_, i): Row => ({
          id: String(i),
          ...Object.fromEntries(NAMES.map((n) => [n, rnd() < 0.25 ? null : anyOf(n)])),
        }),
      );
      const filter = doc(node(1));
      const what = `seed ${SEED}, round ${round}: ${JSON.stringify(filter)}`;
      let query: ViewQuery;
      try {
        query = read({ filter });
      } catch (error) {
        throw new Error(what, { cause: error });
      }
      const keeps = rowFilter(query.type, query.filter, scope);
      const kept = rows.filter(keeps).map(({ id }) => id);

      const params: unknown[] = [];
      const from = valuesSql(rows, params);
      const where = compileExpr(query.filter as Expr, columnSql, scope, {
        firstParam: params.length + 1,
      });
      const text = `select r.id from ${from} where ${where.sql} order by r.id::int`;
      const got = await db.read((tx) => tx.query(text, [...params, ...where.params]));
      expect(
        got.map(({ id }) => id),
        what,
      ).toEqual(kept);
      if (kept.length > 0 && kept.length < rows.length) telling += 1;
    }
    // The filters are not all of one kind, and enough of them keep some rows and not all.
    expect(telling).toBeGreaterThan(150);
    expect(used.size).toBeGreaterThan(40);
  }, 60_000);

  it('200 random lists give every row once, page by page, in one order', async () => {
    const rnd = prng(SEED + 1);
    const int = (n: number) => Math.floor(rnd() * n);
    const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
    const sortable = NAMES.filter((name) => 'sort' in columns[name as Column]);
    const seen = { forms: 0, pages: 0, nulls: 0, desc: 0, two: 0 };
    const timeText = (sql: string) =>
      `to_char(${sql} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    const place = `array_position(array['open', 'done', 'old'], r."state")`;
    const atomsOf = (name: string): Omit<Atom, 'dir'>[] => {
      const sql = `r."${name}"`;
      const type = typeOf(name);
      if (type === 'choice') return [{ sql: place, cast: 'int' }];
      if (type === 'money') {
        return [
          { sql: `r."${name}_currency" collate "C"`, cast: 'text' },
          { sql, cast: 'bigint' },
        ];
      }
      if (kindOf(name) === 'text') return [{ sql: `${sql} collate "und-x-icu"`, cast: 'text' }];
      return [{ sql, cast: kindOf(name) }];
    };
    /** What a key of the cursor is to the atoms of its column. */
    const atomValues = (name: string, k: unknown): unknown[] => {
      if (typeOf(name) === 'money') {
        const money = k as { amount: number; currency: string } | null;
        return [money?.currency ?? null, money?.amount ?? null];
      }
      if (typeOf(name) !== 'choice') return [k];
      const at = options.findIndex(({ value }) => value === k);
      return [at < 0 ? null : at + 1];
    };

    for (let round = 0; round < 200; round++) {
      const names = [...new Set([pick(sortable), pick(sortable)])].slice(0, int(3));
      const sort = names.map((column) => ({ column, dir: pick(['asc', 'desc'] as const) }));
      const withNulls = rnd() < 0.5;
      const idDir = rnd() < 0.7 ? (sort.at(-1)?.dir ?? 'asc') : pick(['asc', 'desc'] as const);
      const order = { idSql: 'r.id', idCast: 'text', idDir } as const;
      const rows = Array.from({ length: 1 + int(14) }, (_, i): Row => {
        const values = NAMES.map((name) => {
          if (withNulls && rnd() < 0.3) return [name, null];
          const value = pick((POOL[typeOf(name)] as unknown[]).slice(0, 3));
          // A time as a table has it, to the microsecond.
          return [
            name,
            typeOf(name) === 'dateTime' ? String(value).replace('Z', `00${int(3)}Z`) : value,
          ];
        });
        return { id: pick(['å/', 'b ', 'B-']) + i, ...Object.fromEntries(values) };
      });
      const what = `seed ${SEED}, round ${round}: ${JSON.stringify({ sort, idDir, rows })}`;

      const run = async (query: ViewQuery, notNull: boolean, limit: number | null) => {
        const params: unknown[] = [];
        const from = valuesSql(rows, params);
        const atoms = sort.flatMap(({ column, dir }) =>
          atomsOf(column).map((atom): Atom => ({ ...atom, dir, ...(notNull && { notNull }) })),
        );
        let where = 'true';
        if (query.after) {
          const { k, id } = query.after;
          const values = sort.flatMap(({ column }, i) => atomValues(column, k[i]));
          where = afterSql(atoms, values, id, params, order);
        }
        const nulls = notNull ? '' : ' nulls last';
        const by = [...atoms.map(({ sql, dir }) => `${sql} ${dir}${nulls}`), `r.id ${idDir}`];
        const keys = sort.map(({ column }, i) => {
          const sql = `r."${column}"`;
          const type = typeOf(column);
          if (type === 'dateTime') return `to_jsonb(${timeText(sql)}) as k${i}`;
          if (type !== 'money') return `to_jsonb(${sql}) as k${i}`;
          return `case when ${sql} is not null then jsonb_build_object('amount', ${sql}, 'currency', r."${column}_currency") end as k${i}`;
        });
        const text =
          `select ${['r.id', ...keys].join(', ')} from ${from} where ${where} ` +
          `order by ${by.join(', ')}${limit === null ? '' : ` limit ${limit}`}`;
        const got = await db.read((tx) => tx.query(text, params));
        const rowComparison = / [<>] \(\$/.test(where);
        return { got, rowComparison };
      };

      const input: Input = { sort };
      const all = (await run(read(input), false, null)).got.map(({ id }) => id);
      const ids: unknown[] = [];
      let cursor: string | undefined;
      do {
        const query = read(
          { ...input, limit: 1 + int(5), ...(cursor && { cursor }) },
          { id: viewId },
        );
        const { got } = await run(query, false, query.limit + 1);
        if (!withNulls) {
          // The position an index can start at keeps the same rows as the long one.
          const seek = await run(query, true, query.limit + 1);
          expect(seek.got, what).toEqual(got);
          if (seek.rowComparison) seen.forms += 1;
        }
        const page = got.slice(0, query.limit);
        ids.push(...page.map(({ id }) => id));
        const last = page.at(-1);
        const keys = sort.map((_, i) => last?.[`k${i}`] ?? null);
        if (keys.includes(null)) seen.nulls += 1;
        cursor =
          last && got.length > query.limit ? makeCursor(query, keys, String(last.id)) : undefined;
        seen.pages += 1;
      } while (cursor !== undefined && ids.length <= rows.length);
      expect(ids, what).toEqual(all);
      expect([...ids].sort(), what).toEqual(rows.map(({ id }) => id).sort());
      if (sort.some(({ dir }) => dir === 'desc')) seen.desc += 1;
      if (sort.length === 2) seen.two += 1;
    }
    expect(seen.pages).toBeGreaterThan(300);
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(20);
  }, 60_000);
});
