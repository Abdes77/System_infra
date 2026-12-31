// @vitest-environment node
// The cases before any reader: the runner accepts exactly the expected answer and nothing beside
// it, the committed files are the ones the script makes, and every case keeps its bounds.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_READ_LIMITS,
  type ReadErrorCode,
  type ReadNotice,
  type ReadNoticeCode,
  type ReadResult,
  type SourceTable,
} from '../src/index.ts';
import type { Case, Expected, Reader } from './cases/case.ts';
import { casesOf, type GroupName, groupNames, groupOf, SIDES } from './cases/index.ts';
import { runCase } from './cases/run.ts';
import { committedDir, makeFixtures } from './make-fixtures.ts';

/** The least number of fixed and hostile cases of a group (Q40.30 and the plan of the track). */
const LEAST: Record<string, [fixed: number, hostile: number]> = {
  kind: [14, 4],
  csv: [12, 8],
  xlsx: [16, 12],
  vcard: [12, 4],
  json: [13, 7],
  zip: [12, 12],
  limits: [0, 16],
  heavy: [0, 9],
};
const ERROR_CODES: ReadErrorCode[] = [
  'too_large',
  'unknown_format',
  'encrypted',
  'corrupt',
  'empty',
  'too_many_entries',
  'unpacked_too_large',
  'too_many_tables',
  'too_many_rows',
  'too_many_columns',
  'too_many_cells',
];
const NOTICE_CODES: ReadNoticeCode[] = [
  'encoding_guessed',
  'header_renamed',
  'cell_cut',
  'formula_without_value',
  'entry_skipped',
  'nested_archive_skipped',
  'empty_table_dropped',
  'ragged_rows',
];
const KINDS = ['csv', 'xlsx', 'vcard', 'json', 'zip'] as const;

const sides = groupNames.flatMap((group) => SIDES.map((side) => ({ group, side })));
type Good = Extract<Expected, { bundle: unknown }>;

/** The case with the expected answer alone; its bytes are not needed to judge an answer. */
const judged = (expect: Expected): Case => ({ id: 'x', bytes: () => new Uint8Array(), expect });
const answers =
  (result: unknown): Reader =>
  async () =>
    result as ReadResult;
const resultOf = (e: Expected): ReadResult =>
  'code' in e ? { ok: false, code: e.code } : { ok: true, ...e };
/** `list` with the item at `i` replaced by `items`. */
const swap = <T>(list: T[], i: number, ...items: T[]): T[] => [
  ...list.slice(0, i),
  ...items,
  ...list.slice(i + 1),
];
/** Every position below `length`; of a long list 500 spread evenly, the first and last included. */
const spots = (length: number): number[] =>
  length <= 500
    ? [...Array(length).keys()]
    : Array.from({ length: 500 }, (_, i) => Math.round((i * (length - 1)) / 499));

type Mutation = [label: string, result: ReadResult];

function* tableMutations(t: SourceTable): Generator<[string, SourceTable]> {
  yield ['table name', { ...t, name: `${t.name} ` }];
  const width = t.columns.length;
  for (const c of spots(width))
    yield [`column ${c}`, { ...t, columns: swap(t.columns, c, `${t.columns[c]}x`) }];
  yield ['a column less', { ...t, columns: t.columns.slice(1) }];
  yield ['a column more', { ...t, columns: [...t.columns, 'more'] }];
  for (const at of spots(t.rows.length * width)) {
    const r = Math.floor(at / width);
    const row = t.rows[r] ?? [];
    const cell = row[at % width] ?? null;
    for (const other of cell === null ? ['', 'null'] : [`${cell} `, cell.slice(0, -1), null])
      yield [`cell ${at}`, { ...t, rows: swap(t.rows, r, swap(row, at % width, other)) }];
  }
  for (const r of spots(t.rows.length)) yield [`without row ${r}`, { ...t, rows: swap(t.rows, r) }];
  yield ['a row more', { ...t, rows: [...t.rows, Array(width).fill(null)] }];
  const [first] = t.rows;
  if (first) {
    yield ['a cell more', { ...t, rows: swap(t.rows, 0, [...first, null]) }];
    yield ['a cell less', { ...t, rows: swap(t.rows, 0, first.slice(0, -1)) }];
  }
}

function* noticeMutations(list: ReadNotice[]): Generator<[string, ReadNotice[]]> {
  yield ['an extra notice', [...list, { code: 'cell_cut', table: 'x', count: 1 }]];
  for (const [i, n] of list.entries()) {
    yield [`notice ${i} missing`, swap(list, i)];
    yield [`notice ${i} twice`, swap(list, i, n, n)];
    for (const code of NOTICE_CODES)
      if (code !== n.code) yield [`notice ${i} is ${code}`, swap(list, i, { ...n, code })];
    yield [`notice ${i} count`, swap(list, i, { ...n, count: (n.count ?? 0) + 1 })];
    yield [`notice ${i} table`, swap(list, i, { ...n, table: `${n.table ?? ''}x` })];
    yield [`notice ${i} detail`, swap(list, i, { ...n, detail: `${n.detail ?? ''}x` })];
    for (const member of ['count', 'table', 'detail'] as const)
      if (n[member] !== undefined)
        yield [`notice ${i} without ${member}`, swap(list, i, { ...n, [member]: undefined })];
  }
}

/** Every answer that differs from the expected one in a single place. */
function* mutations(e: Expected): Generator<Mutation> {
  const other: Good = { bundle: { kind: 'csv', tables: [] }, notices: [] };
  for (const code of ERROR_CODES)
    if (!('code' in e) || e.code !== code) yield [`the code ${code}`, { ok: false, code }];
  if ('code' in e) {
    yield ['a bundle', { ok: true, ...other }];
    yield ['a sentence as detail', { ok: false, code: e.code, detail: 'Unexpected token in x' }];
    return;
  }
  const { bundle, notices } = e;
  const { tables } = bundle;
  for (const kind of KINDS)
    if (kind !== bundle.kind) yield [`kind ${kind}`, { ok: true, ...e, bundle: { kind, tables } }];
  const withTables = (list: SourceTable[]): ReadResult => ({
    ok: true,
    notices,
    bundle: { ...bundle, tables: list },
  });
  yield ['a table more', withTables([...tables, { name: 'more', columns: [], rows: [] }])];
  for (const [i, t] of tables.entries()) {
    yield [`without table ${i}`, withTables(swap(tables, i))];
    for (const [label, changed] of tableMutations(t))
      yield [`table ${i}: ${label}`, withTables(swap(tables, i, changed))];
  }
  for (const [label, changed] of noticeMutations(notices))
    yield [label, { ok: true, bundle, notices: changed }];
}

describe('the case runner judges exactly', () => {
  it.each(sides)('accepts the expected answer: $group, $side', async ({ group, side }) => {
    for (const c of casesOf(group, side))
      expect(await runCase(judged(c.expect), answers(resultOf(c.expect))), c.id).toBeNull();
  });

  it.each(sides)('refuses every single mutation: $group, $side', async ({ group, side }) => {
    const accepted: string[] = [];
    let tried = 0;
    for (const c of casesOf(group, side))
      for (const [label, result] of mutations(c.expect)) {
        tried++;
        if ((await runCase(judged(c.expect), answers(result))) === null)
          accepted.push(`${c.id}: ${label}`);
      }
    expect(accepted).toEqual([]);
    expect(tried).toBeGreaterThanOrEqual(casesOf(group, side).length * 10);
  });

  const good: Expected = {
    bundle: { kind: 'csv', tables: [{ name: 't', columns: ['a'], rows: [['1']] }] },
    notices: [
      { code: 'entry_skipped', detail: 'a' },
      { code: 'cell_cut', table: 't', count: 1 },
      { code: 'entry_skipped', detail: 'b' },
    ],
  };
  const [first, middle, last] = good.notices as [ReadNotice, ReadNotice, ReadNotice];

  it('judges the order of notices inside a code only', async () => {
    const order = (...notices: ReadNotice[]) =>
      runCase(judged(good), answers({ ok: true, bundle: good.bundle, notices }));
    expect(await order(middle, first, last)).toBeNull();
    expect(await order(last, middle, first)).toMatch(/entry_skipped/);
  });

  it('turns a thrown exception and an answer of no known form into a reason', async () => {
    const readers: Reader[] = [
      async () => {
        throw new Error('late');
      },
      () => {
        throw 'not an error';
      },
      ...[undefined, null, 'ok', [], {}, { ok: true }, { ok: true, bundle: null }].map(answers),
      answers({ ok: true, bundle: { kind: 'csv', tables: [null] }, notices: [] }),
      answers({ ok: true, bundle: good.bundle }),
      answers({ ok: true, bundle: good.bundle, notices: [null] }),
      answers({ ok: true, ...good, extra: 1 }),
      answers({ ok: true, ...good, bundle: { ...good.bundle, extra: 1 } }),
      // a row with a hole is not a row with an empty cell
      answers({
        ok: true,
        ...good,
        bundle: { kind: 'csv', tables: [{ name: 't', columns: ['a'], rows: [Array(1)] }] },
      }),
    ];
    for (const reader of readers)
      expect(await runCase(judged(good), reader)).toEqual(expect.any(String));
    const broken: Case = {
      ...judged(good),
      bytes: () => {
        throw new Error('no file');
      },
    };
    expect(await runCase(broken, answers(resultOf(good)))).toBe('threw "Error: no file"');
  });

  it('accepts one word as the detail of an error', async () => {
    const answer = answers({ ok: false, code: 'too_many_rows', detail: 'maxRows' });
    expect(await runCase(judged({ code: 'too_many_rows' }), answer)).toBeNull();
  });

  it('gives the reader the bytes, the name and the limits of the case', async () => {
    const seen: unknown[] = [];
    const reader: Reader = async (input) => {
      seen.push(input);
      return { ok: false, code: 'empty' };
    };
    const bytes = Uint8Array.of(1, 2);
    const plain: Case = { id: 'x', bytes: () => bytes, expect: { code: 'empty' } };
    await runCase(plain, reader);
    await runCase({ ...plain, fileName: 'a.csv', limits: { maxRows: 1 } }, reader);
    expect(seen).toEqual([{ bytes }, { bytes, fileName: 'a.csv', limits: { maxRows: 1 } }]);
  });
});

/** The files under `dir`, by their path in it. */
const filesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();

describe('the committed files', () => {
  it('are the ones the script makes, one for each fixed case', () => {
    const tmp = fileURLToPath(new URL('../../../.tmp', import.meta.url));
    mkdirSync(tmp, { recursive: true });
    const out = mkdtempSync(join(tmp, 'intake-fixtures-'));
    try {
      makeFixtures(out);
      const names = groupNames.flatMap((g) => casesOf(g, 'fixed').map((c) => `${g}/${c.id}.bin`));
      expect(filesIn(out)).toEqual(names.sort());
      expect(filesIn(committedDir)).toEqual(names);
      const changed = names.filter(
        (n) => !readFileSync(join(out, n)).equals(readFileSync(join(committedDir, n))),
      );
      expect(changed).toEqual([]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('are small', () => {
    const sizes = filesIn(committedDir).map((n) => readFileSync(join(committedDir, n)).length);
    expect(Math.max(...sizes)).toBeLessThan(20_000);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(300_000);
  });
});

/** Half of a surrogate pair. */
const LONE = /\p{Surrogate}/u;

/** What breaks design 14.1, or the bounds of TIMPR-DETAILS.md A6 and A8, in an expected bundle. */
function faults(group: GroupName, c: { expect: Expected; limits?: Case['limits'] }): string[] {
  if ('code' in c.expect) return [];
  const { bundle, notices } = c.expect;
  const limits = { ...DEFAULT_READ_LIMITS, ...c.limits };
  const out: string[] = [];
  const names = bundle.tables.map((t) => t.name);
  // A group with a reader of its own (the kind of a file) has no tables to give.
  if (!names.length && !groupOf(group).reader) out.push('no table');
  if (new Set(names).size !== names.length) out.push('a table name is repeated');
  for (const t of bundle.tables) {
    if (!t.name || t.columns.some((n) => !n)) out.push(`${t.name}: an empty name`);
    if (new Set(t.columns).size !== t.columns.length) out.push(`${t.name}: a repeated column`);
    if (t.rows.some((r) => r.length !== t.columns.length)) out.push(`${t.name}: a row's length`);
    if (t.rows.some((r) => r.every((x) => x === null))) out.push(`${t.name}: an empty row`);
    if ([t.name, ...t.columns].some((n) => n.length > limits.maxCellChars || LONE.test(n)))
      out.push(`${t.name}: a name is too long or cut inside a character`);
    const cells = t.rows.flat();
    if (cells.some((x) => x === '')) out.push(`${t.name}: an empty text is not null`);
    if (cells.some((x) => x !== null && (x.length > limits.maxCellChars || LONE.test(x))))
      out.push(`${t.name}: a cell is too long or cut inside a character`);
  }
  for (const n of notices) {
    if (!NOTICE_CODES.includes(n.code)) out.push(`${n.code} is no notice`);
    if (n.count !== undefined && !(Number.isInteger(n.count) && n.count > 0)) out.push('a count');
    if (n.detail !== undefined && n.detail.length > 200) out.push('a detail is too long');
    if (n.table !== undefined && names.includes(n.table) === (n.code === 'empty_table_dropped'))
      out.push(`a notice names ${n.table}`);
  }
  for (const code of NOTICE_CODES)
    if (notices.filter((n) => n.code === code).length > 101) out.push(`over 101 of ${code}`);
  return out;
}

describe('the cases', () => {
  it.each(sides)('are enough, named once and well formed: $group, $side', ({ group, side }) => {
    const cases = casesOf(group, side);
    const least = LEAST[group];
    expect(least, `${group} has no least number of cases`).toBeDefined();
    expect(cases.length).toBeGreaterThanOrEqual(least?.[side === 'fixed' ? 0 : 1] ?? 0);
    const ids = SIDES.flatMap((s) => casesOf(group, s).map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of cases) {
      expect(c.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(faults(group, c), c.id).toEqual([]);
      expect(c.maxMs ?? 5_000, c.id).toBeLessThanOrEqual(5_000);
      expect(c.maxPeakMb ?? 512, c.id).toBeLessThanOrEqual(512);
    }
  });

  // `bytes()` may take 200 ms. A full `pnpm verify` runs beside this, so the best of five counts, by
  // the clock or by the CPU time of the process, which other programs do not make longer.
  it.each(sides)(
    'make their input fast, the same each time and under 12 MB: $group, $side',
    ({ group, side }) => {
      for (const c of casesOf(group, side)) {
        if (!('bytes' in c)) continue;
        let best = Number.POSITIVE_INFINITY;
        let before: Uint8Array | undefined;
        for (let i = 0; i < 5 && (i < 2 || best >= 200); i++) {
          const start = performance.now();
          const used = process.cpuUsage();
          const bytes = c.bytes();
          const { user, system } = process.cpuUsage(used);
          best = Math.min(best, performance.now() - start, (user + system) / 1_000);
          if (before) expect(Buffer.compare(bytes, before), `${c.id} differs`).toBe(0);
          before = bytes;
        }
        expect(best, `${c.id}: ms`).toBeLessThan(200);
        expect(before?.length, `${c.id}: bytes`).toBeLessThan(12_000_000);
      }
    },
  );
});
