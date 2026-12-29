// How far a perfect answer gets (SPEC Q40.66): every fixture table through the real call with the
// right answer to everything asked. It is the most any model can reach through our request, schema
// and merge. A ceiling, not a quality reading: no model is asked. No share is asserted, only what
// makes one: a right answer to what was asked is in the plan, and nothing becomes wrong.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXTURES, type FixtureTable, HELD_OUT } from '../../../intake/test/fixtures/index.ts';
import { mapWithPlan } from '../../../intake/test/map-with-plan.ts';
import { scoreTables } from '../../../intake/test/score-tables.ts';
import { setMockFixtures } from '../../src/adapters/model.ts';
import {
  answerLine,
  type CeilingRun,
  callsLine,
  codesOf,
  filesOf,
  missesOf,
  neverAsked,
  rightScore,
  runAll,
  scoreLine,
} from './intake-map-figures.ts';
import { clearModelSettings } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const TIMEOUT_MS = 120_000;

/** Right answers that do not reach the plan, `<table id> <header>: <code>`, each with its reason. */
const OPEN_EXCEPTIONS: readonly string[] = [];

/** The same of the held-out tables, which nobody may read: how many by code. */
const HELD_OUT_EXCEPTIONS: Readonly<Record<string, number>> = {
  // A date for which neither the profile nor the stand-in names a pattern. A model can name one, and
  // the merge takes it when it reads a cell ("take: a pattern of the answer for dates the profile has
  // none for").
  missing_part: 1,
};

const heldOut = new Set<FixtureTable>(HELD_OUT);
const isHeldOut = ({ tables }: CeilingRun) => tables.some((table) => heldOut.has(table));
const placesOf = (runs: readonly CeilingRun[]) =>
  runs.flatMap(missesOf).map(({ place, code }) => `${place}: ${code}`);

let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  world = await seedEvalWorld();
}, TIMEOUT_MS);

afterAll(() => setMockFixtures([]));

/** The tables as files of one and of three, with their figures printed. */
async function measure(name: string, tables: readonly FixtureTable[]) {
  const single = await runAll(world, filesOf(tables, 1));
  const three = await runAll(world, filesOf(tables, 3));
  const lines = [
    scoreLine(`rules only, ${name}`, scoreTables([...tables], mapWithPlan), true),
    scoreLine(`ceiling, ${name}`, rightScore(single), true),
    scoreLine(`ceiling, ${name}, three tables a file`, rightScore(three), true),
    callsLine(`calls, ${name}, one table a file`, single),
    callsLine(`calls, ${name}, three tables a file`, three),
    answerLine(`answers, ${name}, one table a file`, single),
    answerLine(`answers, ${name}, three tables a file`, three),
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
  return { single, three };
}

describe('the right answers in the plan: a ceiling, not a quality reading', () => {
  it(
    'ceiling: all tables',
    async () => {
      const { single, three } = await measure('all tables', FIXTURES);
      expect(single).toHaveLength(FIXTURES.length);
      const open = single.filter((run) => !isHeldOut(run));
      expect(placesOf(open)).toEqual(OPEN_EXCEPTIONS);
      expect(open.flatMap(neverAsked)).toEqual([]);
      // In files of three a held-out table may stand beside an open one, so by code only.
      expect(codesOf(three.flatMap(missesOf))).toEqual(HELD_OUT_EXCEPTIONS);
      expect(codesOf(three.flatMap(neverAsked))).toEqual({});
    },
    TIMEOUT_MS,
  );

  it(
    'ceiling: held-out tables',
    async () => {
      const { single, three } = await measure('held-out tables', HELD_OUT);
      expect(single).toHaveLength(HELD_OUT.length);
      for (const runs of [single, three]) {
        expect(codesOf(runs.flatMap(missesOf))).toEqual(HELD_OUT_EXCEPTIONS);
        expect(codesOf(runs.flatMap(neverAsked))).toEqual({});
      }
    },
    TIMEOUT_MS,
  );
});

describe('the figures', () => {
  const table = (id: string, name: string): FixtureTable => ({
    id,
    group: 'mixed',
    name,
    type: 'person',
    columns: ['Mejl', 'Slask'],
    expect: [
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null },
    ],
    rows: 'orla@example.com¦a\nbo@example.com¦b',
  });
  const plan = (fields: Record<string, string>, typeKey = 'person') => ({
    version: 1 as const,
    objects: [
      {
        source: 'folk',
        target: { typeKey },
        match: { by: 'link' as const },
        fields: Object.entries(fields).map(([column, fieldKey]) => ({
          to: { fieldKey },
          from: { column },
          transform: { kind: 'text' as const },
          onError: 'skip_value' as const,
        })),
      },
    ],
  });
  const runOf = (rules: ReturnType<typeof plan>, result: ReturnType<typeof plan>): CeilingRun =>
    ({
      tables: [table('own', 'folk')],
      run: {
        rules: { plan: rules, open: [] },
        result: { plan: result },
        dropped: [{ table: 'folk', column: 'Mejl', code: 'bad_format' }],
      },
      asked: new Map([['folk', new Set(['Mejl'])]]),
      typeAsked: new Set(['folk']),
    }) as unknown as CeilingRun;

  it('puts no two tables of one name in a file and leaves none out', () => {
    const names = ['a', 'a', 'b', 'c', 'a', 'd'];
    const tables = names.map((name, n) => table(`${n}`, name));
    const files = filesOf(tables, 3);
    expect(files.map((file) => file.map(({ id }) => id).join())).toEqual(['0,2,3', '1,5', '4']);
  });

  it('finds a lost answer, a wrong type and a field that became wrong', () => {
    const right = plan({ Mejl: 'email' });
    expect(missesOf(runOf(right, right))).toEqual([]);
    expect(missesOf(runOf(plan({}), plan({})))).toEqual([
      { place: 'own Mejl', code: 'bad_format' },
    ]);
    expect(missesOf(runOf(right, plan({ Mejl: 'email', Slask: 'city' })))).toEqual([
      { place: 'own Slask', code: 'newly_wrong' },
    ]);
    // What the rules had wrong already is theirs.
    const theirs = plan({ Mejl: 'email', Slask: 'city' });
    expect(missesOf(runOf(theirs, theirs))).toEqual([]);
    // Unless the column was asked: then the right answer to it was lost.
    const kept = plan({ Mejl: 'city' });
    expect(missesOf(runOf(kept, kept))).toEqual([{ place: 'own Mejl', code: 'bad_format' }]);
    expect(missesOf(runOf(plan({}), plan({ Mejl: 'email' }, 'organisation')))).toEqual([
      { place: 'own (type)', code: 'no_code' },
      { place: 'own Mejl', code: 'newly_wrong' },
    ]);
  });

  it('finds a column with a field that no call asked about', () => {
    const run = { ...runOf(plan({}), plan({})), asked: new Map() };
    expect(neverAsked(run)).toEqual([{ place: 'own Mejl', code: 'never_asked' }]);
    expect(neverAsked(runOf(plan({}), plan({})))).toEqual([]);
  });
});
