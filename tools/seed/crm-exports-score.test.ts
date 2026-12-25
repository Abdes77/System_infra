// The scorer of KIMP1a, on a small made-up export and runs of it, good and bad.
import { describe, expect, it } from 'vitest';
import type { AppliedRow, IntakeValue } from '../../packages/intake/src/index.ts';
import type {
  ExpectedRow,
  ExportTable,
  VendorExport,
} from '../../templates/crm/intake/fixtures/types.ts';
import { type ExportRun, type SystemScore, score, type TableRun } from './crm-exports-score.ts';

// ---------- a small export ----------

const row = (
  sourceId: string,
  values: Record<string, IntakeValue>,
  more: Partial<ExpectedRow> = {},
): ExpectedRow => ({ sourceId, values, issues: [], missingRequired: [], ...more });

const people = (): ExportTable => ({
  file: 'people.csv',
  name: 'people',
  profileTable: 'persons',
  type: 'contact',
  columns: [
    { header: 'Id', to: 'sourceId' },
    { header: 'Surname', to: ['last_name'] },
    { header: 'Mail', to: ['email'] },
    { header: 'Keeper', to: ['owner', 'ownerId'] },
    { header: 'Shoe size', to: null },
  ],
  rows: [
    ['1', 'Vale', 'vale@example.com', 'x@example.com', '41'],
    ['2', 'Tell', 'tell(at)', null, '38'],
    ['3', null, 'ohrn@example.com', null, null],
  ],
  expected: [
    row('1', {
      last_name: 'Vale',
      email: 'vale@example.com',
      owner: { user: { by: 'email', key: 'x@example.com' } },
      ownerId: { user: { by: 'email', key: 'x@example.com' } },
    }),
    row('2', { last_name: 'Tell' }, { issues: [{ to: 'email', code: 'invalid_email' }] }),
    row('3', { email: 'ohrn@example.com' }, { missingRequired: ['last_name'] }),
  ],
});

const sales = (): ExportTable => ({
  file: 'sales.csv',
  name: 'sales',
  profileTable: 'sales',
  type: 'deal',
  columns: [
    { header: 'Id', to: 'sourceId' },
    { header: 'Title', to: ['name'] },
    { header: 'Sum', to: ['amount'] },
    { header: 'Unit', to: 'currency' },
  ],
  rows: [
    ['7', 'Door', '12.50', 'EUR'],
    ['8', null, null, null],
  ],
  expected: [
    row('7', { name: 'Door', amount: { amount: 1250, currency: 'EUR' } }),
    row('8', {}, { missingRequired: ['name', 'stage'] }),
  ],
});

const sheet = (): ExportTable => ({
  file: 'vans.csv',
  name: 'vans',
  profileTable: null,
  type: null,
  columns: [{ header: 'Van', to: null }],
  rows: [['White']],
  expected: [],
});

/** A table the profile knows and leaves out. */
const cases = (): ExportTable => ({
  ...sheet(),
  file: 'cases.csv',
  name: 'cases',
  profileTable: 'cases',
});

const made = (...tables: ExportTable[]): VendorExport => ({
  id: 'small-en',
  profile: 'small',
  language: 'en',
  files: [],
  tables,
});

/** The run that does everything right. */
function rightRun({ id, profile, tables }: VendorExport): ExportRun {
  return {
    id,
    tables: tables.map((table): TableRun => {
      const mapped = table.columns.flatMap(({ header, to }): [string, string[]][] =>
        to === null ? [] : [[header, typeof to === 'string' ? [to] : [...to]]],
      );
      return {
        table: table.name,
        got: table.profileTable === null ? null : { profile, profileTable: table.profileTable },
        mapped: Object.fromEntries(mapped),
        rows: table.expected.map(
          ({ sourceId, values, issues }): AppliedRow => ({
            sourceId,
            values: structuredClone(values),
            issues: issues.map((issue) => ({ ...issue, column: 'Mail', value: 'tell(at)' })),
            skip: false,
          }),
        ),
      };
    }),
  };
}

function tableAt(run: ExportRun, name: string): TableRun {
  const table = run.tables.find((one) => one.table === name);
  if (!table) throw new Error(`no table ${name}`);
  return table;
}
function appliedAt(run: ExportRun, name: string, r: number): AppliedRow {
  const found = tableAt(run, name).rows[r];
  if (!found || 'exception' in found) throw new Error(`no row ${r}`);
  return found;
}

/** The score of `small` after a change to the right run; that of `all` must say the same. */
function scoreOf(
  change: (run: ExportRun) => void = () => {},
  tables: ExportTable[] = [people(), sheet()],
): SystemScore {
  const one = made(...tables);
  const run = rightRun(one);
  change(run);
  const [system, all, ...none] = score([one], [run]);
  if (!system || !all) throw new Error('no score');
  expect(none).toEqual([]);
  expect(all).toEqual({ ...system, system: 'all' });
  return system;
}

const RIGHT = { recognised: 1, wrong: 0, rows: 1, columns: 1, pass: true };

// ---------- the scores ----------

describe('the scorer', () => {
  it('score: all right', () => {
    const got = scoreOf();
    expect(got).toMatchObject({ system: 'small', ...RIGHT, misses: [] });
    expect(got.counts).toEqual({
      recognised: { right: 1, of: 1 },
      rows: { right: 3, of: 3 },
      columns: { right: 4, of: 4 },
    });
  });

  it('score: a table to the wrong profile', () => {
    const other = scoreOf((run) => {
      tableAt(run, 'people').got = { profile: 'other', profileTable: 'persons' };
    });
    expect(other).toMatchObject({ recognised: 0, wrong: 1, columns: 1, pass: false });
    const sibling = scoreOf((run) => {
      tableAt(run, 'people').got = { profile: 'small', profileTable: 'firms' };
    });
    expect(sibling).toMatchObject({ recognised: 0, wrong: 1, pass: false });
    // Not recognised at all is no wrong answer, but it is none either.
    const none = scoreOf((run) => {
      tableAt(run, 'people').got = null;
    });
    expect(none).toMatchObject({ recognised: 0, wrong: 0, pass: false });
  });

  it('score: a table no profile may take', () => {
    const got = scoreOf((run) => {
      tableAt(run, 'vans').got = { profile: 'small', profileTable: 'persons' };
    });
    expect(got).toMatchObject({ ...RIGHT, wrong: 1, pass: false });
    expect(got.counts.recognised).toEqual({ right: 1, of: 1 });
  });

  it('score: one wrong value in one row', () => {
    const got = scoreOf((run) => {
      appliedAt(run, 'people', 2).values.email = 'Ohrn@example.com';
    });
    expect(got).toMatchObject({ ...RIGHT, columns: 3 / 4, pass: false });
    expect(got.misses).toEqual([
      {
        export: 'small-en',
        table: 'people',
        column: 'Mail',
        key: 'email',
        row: 3,
        expected: '"ohrn@example.com"',
        got: '"Ohrn@example.com"',
      },
    ]);
    // Each key of a column counts, and the id of a row does too.
    const owner = scoreOf((run) => {
      delete appliedAt(run, 'people', 0).values.ownerId;
    });
    expect(owner.misses).toMatchObject([{ column: 'Keeper', key: 'ownerId', got: 'nothing' }]);
    const id = scoreOf((run) => {
      appliedAt(run, 'people', 1).sourceId = null;
    });
    expect(id.misses).toMatchObject([{ column: 'Id', key: 'sourceId', row: 2 }]);
  });

  it('score: an issue in place of a value', () => {
    const issue = scoreOf((run) => {
      const first = appliedAt(run, 'people', 0);
      delete first.values.email;
      first.issues.push({ to: 'email', code: 'invalid_email' });
    });
    expect(issue).toMatchObject({ rows: 1, columns: 3 / 4 });
    expect(issue.misses).toMatchObject([{ row: 1, got: 'invalid_email' }]);
    // The other way round, and an issue with another code.
    const value = scoreOf((run) => {
      const second = appliedAt(run, 'people', 1);
      second.issues = [];
      second.values.email = 'tell(at)';
    });
    expect(value.misses).toMatchObject([{ row: 2, expected: 'invalid_email', got: '"tell(at)"' }]);
    const code = scoreOf((run) => {
      appliedAt(run, 'people', 1).issues = [{ to: 'email', code: 'too_long' }];
    });
    expect(code.misses).toMatchObject([{ row: 2, got: 'too_long' }]);
  });

  it('score: a key filled that the fixture does not expect', () => {
    // A column that should fill nothing goes into a field of the template.
    const template = scoreOf((run) => {
      tableAt(run, 'people').mapped['Shoe size'] = ['phone'];
      appliedAt(run, 'people', 0).values.phone = '41';
    });
    expect(template).toMatchObject({ columns: 4 / 5, rows: 1, pass: false });
    expect(template.misses).toMatchObject([
      { column: 'Shoe size', key: 'phone', expected: 'nothing' },
    ]);
    // Or into a new field of the profiles; or a column fills one key too many.
    const added = scoreOf((run) => {
      tableAt(run, 'people').mapped['Shoe size'] = ['labels'];
      appliedAt(run, 'people', 1).values.labels = '38';
    });
    expect(added.misses).toMatchObject([{ column: 'Shoe size', key: 'labels', row: 2 }]);
    const twice = scoreOf((run) => {
      tableAt(run, 'people').mapped.Surname = ['last_name', 'first_name'];
      appliedAt(run, 'people', 0).values.first_name = 'Vale';
    });
    expect(twice).toMatchObject({ columns: 3 / 4 });
    expect(twice.misses).toMatchObject([{ column: 'Surname', key: 'first_name' }]);
  });

  it('score: a new field of the rules not judged', () => {
    const got = scoreOf((run) => {
      tableAt(run, 'people').mapped['Shoe size'] = ['shoe_size'];
      appliedAt(run, 'people', 0).values.shoe_size = 41;
    });
    expect(got).toMatchObject({ ...RIGHT, misses: [] });
    expect(got.counts.columns).toEqual({ right: 4, of: 4 });
  });

  it('score: a row marked limit wrong and not counted', () => {
    const limited = people();
    const [first] = limited.expected;
    if (first) first.limit = 'ids-joined';
    const got = scoreOf(
      (run) => {
        appliedAt(run, 'people', 0).values = { last_name: 'Somebody else' };
      },
      [limited],
    );
    expect(got).toMatchObject({ ...RIGHT, limits: { 'ids-joined': 1 }, misses: [] });
    // It must still end as a row.
    const lost = scoreOf(
      (run) => {
        tableAt(run, 'people').rows[0] = { exception: 'boom' };
      },
      [limited],
    );
    expect(lost).toMatchObject({ rows: 2 / 3, columns: 1, pass: false });
  });

  it('score: an exception', () => {
    const got = scoreOf((run) => {
      tableAt(run, 'people').rows[1] = { exception: 'boom' };
    });
    expect(got).toMatchObject({ recognised: 1, rows: 2 / 3, columns: 0, pass: false });
    expect(got.misses[0]).toMatchObject({ column: 'Id', row: 2, got: 'an exception: boom' });
  });

  it('score: a table with no rows', () => {
    const empty = scoreOf((run) => {
      tableAt(run, 'people').rows = [];
    });
    expect(empty).toMatchObject({ recognised: 1, rows: 0, columns: 0, pass: false });
    expect(empty.counts.rows).toEqual({ right: 0, of: 3 });
    // The same when the table or the whole export is missing in the runs.
    const missing = scoreOf((run) => {
      run.tables = [];
    });
    expect(missing).toMatchObject({ recognised: 0, wrong: 0, rows: 0, columns: 0 });
    expect(score([made(people())], [])[0]).toMatchObject({ rows: 0, columns: 0, pass: false });
    // A row too many is no row of the file.
    const more = scoreOf((run) => {
      const { rows } = tableAt(run, 'people');
      rows.push(appliedAt(run, 'people', 0));
    });
    expect(more).toMatchObject({ rows: 3 / 4, pass: false });
  });

  it('score: a row with nothing', () => {
    const got = scoreOf((run) => {
      appliedAt(run, 'people', 2).values = {};
    });
    expect(got).toMatchObject({ rows: 2 / 3, columns: 3 / 4, pass: false });
    // An issue alone is an answer.
    const issue = scoreOf((run) => {
      const last = appliedAt(run, 'people', 2);
      last.values = {};
      last.issues = [{ to: 'email', code: 'invalid_email' }];
    });
    expect(issue).toMatchObject({ rows: 1, columns: 3 / 4 });
  });

  it('score: missingRequired counted per field', () => {
    // The second sale has neither a value nor an issue: nothing in that row is lost but the row.
    const got = scoreOf(undefined, [people(), sales()]);
    expect(got.missingRequired).toEqual({ rows: 2, fields: { last_name: 1, name: 1, stage: 1 } });
    expect(got).toMatchObject({ recognised: 1, rows: 4 / 5, columns: 1 });
  });

  it('score: a currency column that is not used', () => {
    const got = scoreOf(
      (run) => {
        delete tableAt(run, 'sales').mapped.Unit;
      },
      [sales()],
    );
    expect(got.misses).toMatchObject([{ column: 'Unit', key: 'currency', got: 'not used' }]);
  });

  it('score: records of a table that is left out', () => {
    const tables = [people(), sheet(), cases()];
    const record = { sourceId: null, values: { last_name: 'White' }, issues: [], skip: false };
    expect(scoreOf(undefined, tables)).toMatchObject({ ...RIGHT, misses: [] });
    const imported = scoreOf((run) => {
      tableAt(run, 'cases').rows = [record];
    }, tables);
    expect(imported).toMatchObject({ ...RIGHT, rows: 3 / 4, pass: false });
    // What the rules make of a sheet of no profile is no fault.
    const own = scoreOf((run) => {
      tableAt(run, 'vans').rows = [record];
    }, tables);
    expect(own).toMatchObject(RIGHT);
  });

  it('score: every system for itself, and all together', () => {
    const good = made(people());
    const bad: VendorExport = { ...made(sales()), id: 'second', profile: 'second' };
    const second: VendorExport = { ...made(people()), id: 'small-sv' };
    const runs = [good, second].map(rightRun);
    const scores = score([good, bad, second], runs);
    expect(scores.map(({ system, pass }) => [system, pass])).toEqual([
      ['small', true],
      ['second', false],
      ['all', false],
    ]);
    expect(scores[2]?.counts.columns).toEqual({ right: 8, of: 12 });
    expect(scores[2]?.missingRequired).toEqual({
      rows: 3,
      fields: { last_name: 2, name: 1, stage: 1 },
    });
    // Nothing measured is no success, and a run of what is no fixture is a fault of the runner.
    expect(score([], [])).toMatchObject([{ system: 'all', recognised: 0, pass: false }]);
    expect(() => score([good], [{ id: 'nobody', tables: [] }])).toThrow('nobody');
    expect(() => score([good], [...runs.slice(0, 1), ...runs.slice(0, 1)])).toThrow('two runs');
    const stray = rightRun(good);
    tableAt(stray, 'people').table = 'persons';
    expect(() => score([good], [stray])).toThrow('persons');
    // A column named by anything but its header would not be judged, and nobody would see it.
    const unknown = rightRun(good);
    tableAt(unknown, 'people').mapped['shoe size'] = ['phone'];
    expect(() => score([good], [unknown])).toThrow('shoe size');
  });
});
