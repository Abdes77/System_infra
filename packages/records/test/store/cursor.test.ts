// The cursor and the condition after it (docs/contracts/records.md §6.4), and what module views add
// (autobuild/SPEC.md Q60.21): the calls of a record list give the bytes they gave before the
// arguments of the views were there. The expected texts were taken from the code before the change.
import { describe, expect, it } from 'vitest';
import type { Expr, Sort } from '../../src/contract.ts';
import { ValidationError } from '../../src/index.ts';
import {
  type Atom,
  afterSql,
  decodeCursor,
  encodeCursor,
  type IdOrder,
  queryFingerprint,
} from '../../src/query.ts';

const TYPE = '0190a5e0-0000-7000-8000-000000000001';
const ID = '0190a5e0-0000-7000-8000-0000000000ff';
const FILTER: Expr = {
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: 'a' }, right: { value: 'x' } },
      {
        op: 'not',
        arg: { op: 'in', left: { field: 'b' }, right: [{ value: 1 }, { var: 'page.n' }] },
      },
    ],
  },
};
const SORT: Sort[] = [
  { field: 'b', dir: 'desc' },
  { field: 'a', dir: 'asc' },
];

/** The refusal of a call: its issues, or the error itself when it is another. */
function issuesOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error instanceof ValidationError ? error.issues : error;
  }
  return 'accepted';
}
const INVALID = [{ path: 'cursor', code: 'invalid_cursor' }];

describe('the calls of a record list', () => {
  const plain = queryFingerprint(TYPE, null, []);
  const sorted = queryFingerprint(TYPE, FILTER, SORT);
  const exported = queryFingerprint(TYPE, FILTER, SORT, 'export');

  it('have the fingerprints they had', () => {
    expect([plain, sorted, exported]).toEqual([
      'a9CIuS42wihxoKww92OcFJ',
      'wbSUYMsj50uT0nxoUlN-O7',
      'aNW1pj5ovpHKV9OE26_woF',
    ]);
  });

  const cursors: [q: string, k: unknown[], cursor: string][] = [
    [
      plain,
      [],
      'eyJ2IjoxLCJxIjoiYTlDSXVTNDJ3aWh4b0t3dzkyT2NGSiIsImsiOltdLCJpZCI6IjAxOTBhNWUwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDBmZiJ9',
    ],
    [
      sorted,
      [{ amount: 1050, currency: 'EUR' }, null],
      'eyJ2IjoxLCJxIjoid2JTVVlNc2o1MHVUMG54b1VsTi1PNyIsImsiOlt7ImFtb3VudCI6MTA1MCwiY3VycmVuY3kiOiJFVVIifSxudWxsXSwiaWQiOiIwMTkwYTVlMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDAwZmYifQ',
    ],
    [
      exported,
      ['2026-03-04T05:06:07.123456Z', 'Åsa "x"'],
      'eyJ2IjoxLCJxIjoiYU5XMXBqNW92cEhLVjlPRTI2X3dvRiIsImsiOlsiMjAyNi0wMy0wNFQwNTowNjowNy4xMjM0NTZaIiwiw4VzYSBcInhcIiJdLCJpZCI6IjAxOTBhNWUwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDBmZiJ9',
    ],
  ];
  it.each(cursors)('have the cursor they had, and read it (%s)', (q, k, cursor) => {
    expect(encodeCursor(q, { k, id: ID })).toBe(cursor);
    expect(decodeCursor(cursor, q, k.length)).toEqual({ k, id: ID });
  });

  const n: Atom = { sql: 'r.n', cast: 'numeric', dir: 'desc' };
  const t: Atom = { sql: '(r.t) collate "und-x-icu"', cast: 'text', dir: 'asc' };
  const T = '(r.t) collate "und-x-icu"';
  const statements: [atoms: Atom[], values: unknown[], sql: string, params: unknown[]][] = [
    [[], [], 'r.id > $2::uuid', []],
    [
      [t],
      ['x'],
      `(${T} is null or ${T} > $3::text or (${T} = $3::text and r.id > $2::uuid))`,
      ['x'],
    ],
    [
      [n],
      [5],
      '(r.n is null or r.n < $3::numeric or (r.n = $3::numeric and r.id > $2::uuid))',
      [5],
    ],
    [[n], [null], '(r.n is null and r.id > $2::uuid)', []],
    [
      [n, t],
      [5, 'x'],
      `(r.n is null or r.n < $4::numeric or (r.n = $4::numeric and (${T} is null or ${T} > $3::text or (${T} = $3::text and r.id > $2::uuid))))`,
      ['x', 5],
    ],
    [
      [n, t],
      [null, 'x'],
      `(r.n is null and (${T} is null or ${T} > $3::text or (${T} = $3::text and r.id > $2::uuid)))`,
      ['x'],
    ],
    [
      [n, t],
      [5, null],
      `(r.n is null or r.n < $3::numeric or (r.n = $3::numeric and (${T} is null and r.id > $2::uuid)))`,
      [5],
    ],
    [
      [t, t],
      ['a', 'b'],
      `(${T} is null or ${T} > $4::text or (${T} = $4::text and (${T} is null or ${T} > $3::text or (${T} = $3::text and r.id > $2::uuid))))`,
      ['b', 'a'],
    ],
  ];
  it.each(statements)('have the condition they had (%#)', (atoms, values, sql, added) => {
    const params: unknown[] = ['p0'];
    expect(afterSql(atoms, values, ID, params)).toBe(sql);
    expect(params).toEqual(['p0', ID, ...added]);
  });

  it('take a UUID as id and nothing else', () => {
    for (const id of ['', 'owner', ID.toUpperCase(), `${ID} `]) {
      const cursor = encodeCursor(plain, { k: [], id });
      expect(issuesOf(() => decodeCursor(cursor, plain, 0))).toEqual(INVALID);
      expect(issuesOf(() => decodeCursor(cursor, plain, 0, {}))).toEqual(INVALID);
    }
  });
});

describe('what module views add', () => {
  it('has the params in the fingerprint, whatever their order', () => {
    const of = (params?: Record<string, unknown>) =>
      queryFingerprint('audit.entries', null, [], undefined, params);
    const all = [of(), of({}), of({ a: 1 }), of({ a: 2 }), of({ a: null }), of({ a: 1, b: 1 })];
    expect(new Set(all).size).toBe(all.length);
    expect(of({ b: { y: 1, x: [2] }, a: 1 })).toBe(of({ a: 1, b: { x: [2], y: 1 } }));
    // The member is another one than the action.
    expect(of({ a: 1 })).not.toBe(queryFingerprint('audit.entries', null, [], '{"a":1}'));
  });

  it('checks an id as the view says', () => {
    const id = (text: string) => text.startsWith('plan:');
    const at = (text: string) => encodeCursor('q', { k: [], id: text });
    expect(decodeCursor(at('plan:basic'), 'q', 0, { id })).toEqual({ k: [], id: 'plan:basic' });
    expect(issuesOf(() => decodeCursor(at(ID), 'q', 0, { id }))).toEqual(INVALID);
  });

  const at: Atom = { sql: 'e.at', cast: 'timestamptz', dir: 'desc', notNull: true };
  const name: Atom = { sql: 'lower(e.name)', cast: 'text', dir: 'desc', notNull: true };
  const E: IdOrder = { idSql: 'e.id', idCast: 'text', idDir: 'desc' };
  const up = (atom: Atom): Atom => ({ ...atom, dir: 'asc' });
  const written = (atoms: Atom[], values: unknown[], order?: IdOrder) => {
    const params: unknown[] = ['p0'];
    return [afterSql(atoms, values, 'i', params, order), params];
  };

  it('gives one row comparison where no column is null and all directions are one', () => {
    expect(written([at], ['T'], E)).toEqual([
      '(e.at, e.id) < ($2::timestamptz, $3::text)',
      ['p0', 'T', 'i'],
    ]);
    expect(written([at, name], ['T', 'n'], E)).toEqual([
      '(e.at, lower(e.name), e.id) < ($2::timestamptz, $3::text, $4::text)',
      ['p0', 'T', 'n', 'i'],
    ]);
    expect(written([up(name)], ['n'])).toEqual([
      '(lower(e.name), r.id) > ($2::text, $3::uuid)',
      ['p0', 'n', 'i'],
    ]);
  });

  it('gives the long form everywhere else, without a branch for a null that cannot be', () => {
    const long = '(e.at < $3::timestamptz or (e.at = $3::timestamptz and e.id > $2::text))';
    expect(written([at], ['T'], { ...E, idDir: 'asc' })).toEqual([long, ['p0', 'i', 'T']]);
    expect(written([at, up(name)], ['T', 'n'], E)).toEqual([
      '(e.at < $4::timestamptz or (e.at = $4::timestamptz and ' +
        '(lower(e.name) > $3::text or (lower(e.name) = $3::text and e.id < $2::text))))',
      ['p0', 'i', 'n', 'T'],
    ]);
    expect(written([at, { ...name, notNull: false }], ['T', 'n'], E)[0]).toContain(
      'lower(e.name) is null or',
    );
    expect(written([], [], E)).toEqual(['e.id < $2::text', ['p0', 'i']]);
  });

  it('refuses a position at no value of a column that always has one', () => {
    expect(issuesOf(() => written([at], [null], E))).toEqual(INVALID);
    expect(issuesOf(() => written([at, up(name)], ['T', null], E))).toEqual(INVALID);
  });
});
