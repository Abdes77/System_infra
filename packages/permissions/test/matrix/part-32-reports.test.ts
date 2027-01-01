// The permission matrix of reports on stored totals (docs/design/part-32.md 5.4 "K2", track TS9C;
// KPI K2 beside the frozen `../contract/matrix.test.ts`). The persons, roles, records, blocks and
// expected answers of part 10B (`part-10b-oracle.ts`, run by `part-10b-run.ts`) on `json` storage,
// a second time in a tenant with `totals.rollups`: each of them sees with stored totals exactly
// what the reference model gives, on screen and in the spreadsheet.
//
// The rollups are those the product makes: `totals.plan` over the published report pages, a type
// being large from five records on here, then `totals.sync`. They are built and synced once, before
// the cases, which only read. No answer here has to be computed live: the persons' rules are none or
// one `eq` on a field that is a dimension, the groupings are plain fields and the ranges whole days
// of a date field (design 2.4). So every totals answer must say `computedAt`, and "Figures as of"
// is in exactly the spreadsheets that read a total.
import type { TenantDb } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rollupsOf } from '../../../records/src/store/rollup/directory.ts';
import { storedRollups } from '../../../records/src/store/rollup/index.ts';
import { horizonPast } from '../../../records/test/rollup/support.ts';
import { TOTALS_ROLLUPS_FEATURE } from '../../../server/src/context.ts';
import { RECORD_COUNTS_JOB } from '../../../server/src/jobs/records-counts.ts';
import { TOTALS_PLAN_JOB } from '../../../server/src/jobs/totals-plan.ts';
import { TOTALS_SYNC_JOB } from '../../../server/src/jobs/totals-sync.ts';
import { dropTenants } from '../../../server/test/background/records-index-fill-support.ts';
import { runByEvent, seams, totalsJobs } from '../../../server/test/background/totals-support.ts';
import type { ReadCell, ReadSheet } from '../../../server/test/reports/support.ts';
import { fieldOf, fixtureOf, type Part10bCase, part10bCases, typeIn } from './part-10b-oracle.ts';
import { expectScreen, expectSheet, SCHEMA, seedPart10b, sheetOf } from './part-10b-run.ts';

const TYPE = typeIn(SCHEMA, 'json');
/** The list reads no total. */
const CASES = part10bCases(TYPE, 'json').filter((c) => c.block !== 'report.list');
const SCREEN = CASES.filter((c) => c.path === 'screen');
const FILES = CASES.filter((c) => c.path === 'spreadsheet');
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

const totalsIn = (c: Part10bCase) => c.screen.filter((s) => s.answer.kind === 'totals').length;

/** The screen case of the same person and block. */
function onScreen(c: Part10bCase): Part10bCase {
  const found = SCREEN.find((s) => s.person === c.person && s.block === c.block);
  if (!found) throw new Error(`${c.title}: no screen case`);
  return found;
}
/**
 * A hidden measure is refused on screen. The file is the page the person sees: the table goes on with
 * its own count, and a pivot, a chart or a comparison without its measure is not there to ask.
 */
const asksForGroupsOnly = (c: Part10bCase) =>
  c.read !== 'denied' && c.field === 'measure' && c.mode === 'hidden' && c.block === 'report.table';
/**
 * What the file reads. Without its block it reads nothing: a pivot whose rows are hidden is left out
 * whole, though on screen its totals by the other field are answered.
 */
const readsTotals = (c: Part10bCase) =>
  c.file?.sheet === true && (totalsIn(onScreen(c)) > 0 || asksForGroupsOnly(c));

const FIGURES = 'Figures as of ';
/** The sheet without its rows "Figures as of", which are no data, and those rows. */
function withoutTimes(sheet: ReadSheet): { sheet: ReadSheet; times: string[][] } {
  const isTime = (cells: Map<string, ReadCell>) =>
    [...cells.values()].some((cell) => cell.v.startsWith(FIGURES));
  const rows = [...sheet.rows];
  return {
    sheet: { ...sheet, rows: new Map(rows.filter(([, cells]) => !isTime(cells))) },
    times: rows
      .filter(([, cells]) => isTime(cells))
      .map(([, cells]) => [...cells.values()].map((cell) => cell.v).filter((v) => v !== '')),
  };
}

// Before the hooks of `totalsJobs`, so after them at the end: the harness is closed by then.
let db: TenantDb | undefined;
afterAll(async () => {
  vi.unstubAllEnvs();
  if (db) await dropTenants([db.tenantId]);
}, 60_000);
totalsJobs();
beforeAll(async () => {
  // The jobs work on what the tenant published, not on the sample type.
  delete seams.schemaOf;
  seams.from = fixtureOf('json').filter((r) => !r.deleted).length;
  db = await seedPart10b(['json'], [TOTALS_ROLLUPS_FEATURE]);
  for (const job of [RECORD_COUNTS_JOB, TOTALS_PLAN_JOB]) {
    expect((await runByEvent(db, job)).outcomes, job).toEqual(['done']);
  }
  // A pass that begins once every older transaction has ended leaves nothing pending.
  await horizonPast(db);
  expect((await runByEvent(db, TOTALS_SYNC_JOB)).outcomes).toContain('done');
}, 120_000);

it('part-32-reports matrix: 160 cases, of which 45 answers on screen and 33 of 80 files come from stored totals', () => {
  expect(new Set(CASES.map((c) => c.title)).size).toBe(160);
  expect([SCREEN.length, FILES.length]).toEqual([80, 80]);
  expect(SCREEN.reduce((n, c) => n + totalsIn(c), 0)).toBe(45);
  expect(FILES.filter((c) => totalsIn(onScreen(c)) > 0)).toHaveLength(33);
  expect(FILES.filter(asksForGroupsOnly)).toHaveLength(3);
  expect(FILES.filter((c) => totalsIn(onScreen(c)) > 0 && !c.file?.sheet)).toHaveLength(3);
  expect(FILES.filter(readsTotals)).toHaveLength(33);
});

it('part-32-reports matrix: the plan made two rollups from the report pages, for the reported type alone, and they are live with nothing pending', async () => {
  const own = db as TenantDb;
  const f = (key: string) => fieldOf(TYPE, key);
  const stored = await own.read((tx) => storedRollups(tx));
  const planned = { typeId: TYPE.id, source: 'plan', state: 'live', measures: [f('amount')] };
  expect(stored).toHaveLength(2);
  // Each with the field of the persons' rules: the groupings of three blocks, and the comparison.
  expect(stored).toContainEqual(
    expect.objectContaining({
      ...planned,
      dateField: null,
      dims: [f('email'), f('stage'), f('region')].sort(),
    }),
  );
  expect(stored).toContainEqual(
    expect.objectContaining({ ...planned, dateField: f('closed'), dims: [f('email')] }),
  );
  const { rollups } = await own.read((tx) => rollupsOf(tx, TYPE.id));
  expect(rollups.map((r) => [r.pending, r.trusted])).toEqual([
    [false, true],
    [false, true],
  ]);
});

describe('part-32-reports matrix', () => {
  it.each(SCREEN)('part-32-reports matrix: $title', async (c) => {
    const answers = (await expectScreen(c)) as { computedAt?: string }[];
    for (const [i, { spec, answer }] of c.screen.entries()) {
      const at = answers[i]?.computedAt;
      if (answer.kind === 'totals') expect(at, `${spec.name} is a stored total`).toMatch(ISO);
      else expect(at, spec.name).toBeUndefined();
    }
  });

  it.each(FILES)('part-32-reports matrix: $title', async (c) => {
    const made = await sheetOf(c);
    const { sheet, times } = withoutTimes(made.sheet);
    expectSheet(c, { ...made, sheet });
    // One row with one cell filled, and only where a total was read.
    expect(times).toEqual(readsTotals(c) ? [[expect.stringMatching(/^Figures as of \S.*\d/)]] : []);
  });
});
