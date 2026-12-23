// The platform home of the figures as the stories see it: tests and units planted as the owner of the tables,
// measured by src/experiments/measure.ts; totals are handed in through totals.ts, reports and kept verdicts come from
// report.ts. What no code of the engine does yet, a drop, is written to the row.
import { type AuthDb, authDb, type Row, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { VersionKey } from '@erp/experiments';
import { TEST_COLUMNS, type TestRow, testRowOf } from '@erp/server/experiments';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import {
  answerMeasured,
  measuredKinds,
  useMeasuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import {
  droppedRow,
  plannedRows,
  type StoredEvent,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  keepVerdict,
  measurePlatformSlice,
  putPlatformTotals,
  readPlatformTest,
  reportOf,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import type { FiguresHome, KeptVerdict, PlannedUnit, TotalRow } from './figure-stories/home.ts';
import { deleteTests } from './platform-home.ts';

const KEYS = ['a', 'b', 'c', 'd'] as const;
/** Why the stories end a test. */
export const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;

const asOwner = <R extends Row>(text: string, params: unknown[]): Promise<R[]> =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** What the row of a story's test holds, in either home. */
export function storyTest(
  kind: string,
  { stages, units, winner, dropped = [], watchFrom, ...input }: Parameters<FiguresHome['open']>[0],
): Partial<TestRow> {
  const named = [
    'b' as const,
    ...stages.flatMap(({ shares }) => KEYS.filter((key) => shares[key] !== undefined)),
    ...units.map((unit) => unit.version),
    ...dropped.map((drop) => drop.key),
    ...(winner ? [winner] : []),
  ];
  const last = Math.max(...named.map((key) => KEYS.indexOf(key)));
  return {
    ...input,
    kind,
    stages,
    winner: winner ?? null,
    watchFrom: watchFrom ?? null,
    versions: KEYS.slice(0, last + 1).map((key) => ({
      key,
      ref: `ref ${key}`,
      content: null,
      droppedAt: dropped.find((drop) => drop.key === key)?.at ?? null,
      dropCode: null,
    })),
  };
}

/** Stores units of a test that all wait for their first goal, also those that do not count. */
export async function plantUnits(testId: string, units: readonly PlannedUnit[]): Promise<void> {
  const [row] = await authDb('admin').query(
    `select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid`,
    [testId],
  );
  await asOwner(
    `insert into platform.experiment_units
       (test_id, unit, version, stage, share, counted, seen_at, due_at)
     select $1::uuid, r.unit, r.version, r.stage, r.share, r.counted, r.seen_at, r.due_at
       from jsonb_to_recordset($2::text::jsonb) as r(
         unit text, version text, stage int, share int, counted boolean,
         seen_at timestamptz, due_at timestamptz)`,
    [testId, JSON.stringify(plannedRows(testRowOf(row as Row), units))],
  );
}

/** The totals of a test, in the order of their key. */
export function totalsOf(testId: string): Promise<TotalRow[]> {
  return authDb('admin').query<Row & TotalRow>(
    `select goal, stage, version, source, n::float8 as n, sum::float8 as sum,
            squares::float8 as squares, hits::float8 as hits
       from platform.experiment_totals where test_id = $1::uuid
      order by goal, stage, version, source`,
    [testId],
  );
}

/** The events of a test, the oldest first. */
export const eventsOf = async (testId: string): Promise<StoredEvent[]> =>
  (
    await authDb('admin').query<Omit<StoredEvent, 'at'> & { at: Date }>(
      `select event, detail, origin, at from platform.experiment_events
        where test_id = $1::uuid order by at, id`,
      [testId],
    )
  ).map((row) => ({ ...row, at: row.at.toISOString() }));

/** The details of the events of one name, for the members `kept` and `keptVerdicts` of either home. */
export const detailsOf = <T>(events: readonly StoredEvent[], name: string): T[] =>
  events.filter(({ event }) => event === name).map(({ detail }) => detail as T);

/** Drops a version of a test, past the moves. */
export async function dropVersion(testId: string, key: VersionKey, now: Date): Promise<void> {
  const test = await readPlatformTest(authDb('admin'), testId);
  await changePlatformTest(testId, droppedRow(test as TestRow, key, now));
}

/** Deletes the units of a test. The step `purge-units` would take those of other files' tests too. */
export const deleteUnits = (testId: string) =>
  asOwner('delete from platform.experiment_units where test_id = $1::uuid', [testId]);

/** Deletes tests with everything of them. */
export async function deleteFigures(ids: readonly string[]): Promise<void> {
  await asOwner('delete from platform.experiment_totals where test_id = any($1::uuid[])', [ids]);
  await deleteTests(ids);
}

/** The platform's connections, with `wrap` around every transaction. */
export const dbWith = (
  wrap: <T>(tx: SqlRunner, work: (tx: SqlRunner) => Promise<T>) => Promise<T>,
): AuthDb => {
  const db = authDb('admin');
  return { ...db, transaction: (fn) => db.transaction((tx) => wrap(tx, fn)) };
};

/** A wait that ends for everybody when the last of `count` has come. */
export function meeting(count: number): () => Promise<void> {
  let missing = count;
  let open = (): void => {};
  const met = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () => {
    missing -= 1;
    if (missing <= 0) open();
    return met;
  };
}

export type FiguresPlatformHome = Required<FiguresHome> & {
  /** Takes the kinds, and the tests that were opened here, away again. */
  close(): Promise<void>;
};

export function figuresPlatformHome(): FiguresPlatformHome {
  const undoKinds = useMeasuredKinds();
  const made = new Map<string, readonly string[]>();

  return {
    name: 'platform',
    scope: 'platform',

    async open(input) {
      const { units } = input;
      const { id } = await storedPlatformTest(storyTest(measuredKinds().platform.key, input));
      made.set(
        id,
        units.map(({ unit }) => unit),
      );
      await plantUnits(id, units);
      return id;
    },

    answers: (testId, value) => answerMeasured(made.get(testId) ?? [], value),

    measureOnce: async (testId, now) => (await measurePlatformSlice(testId, now)).settled,

    async measureTwice(testId, now) {
      // The transaction begins after the kind has answered.
      const both = meeting(2);
      const db = authDb('admin');
      const late: AuthDb = {
        ...db,
        transaction: async (fn) => {
          await both();
          return db.transaction(fn);
        },
      };
      await Promise.all([
        measurePlatformSlice(testId, now, { db: late }),
        measurePlatformSlice(testId, now, { db: late }),
      ]);
    },

    async killedMeasure(testId, now) {
      const db = dbWith((tx, work) => work(dying(tx)));
      try {
        await measurePlatformSlice(testId, now, { db });
      } catch (error) {
        if (String(error).includes('the process died')) return;
        throw error;
      }
      throw new Error('killedMeasure: the slice ended before its second write');
    },

    totals: totalsOf,

    put: (testId, input) =>
      authDb('admin').transaction((tx) => putPlatformTotals(tx, { testId, ...input })),

    async unit(testId, unit) {
      const [row] = await authDb('admin').query<{ done: number; due: Date | null }>(
        `select goals_done as done, due_at as due from platform.experiment_units
          where test_id = $1::uuid and unit = $2`,
        [testId, unit],
      );
      return row ? { goalsDone: row.done, dueAt: row.due?.toISOString() ?? null } : null;
    },

    report: (testId, now) => reportOf(testId, { now }),
    async keep(testId, now) {
      await keepVerdict(testId, now);
    },
    kept: async (testId) => detailsOf(await eventsOf(testId), 'split_counts'),
    keptVerdicts: async (testId) => detailsOf<KeptVerdict>(await eventsOf(testId), 'verdict'),
    drop: dropVersion,
    end: (testId, now) =>
      authDb('admin').transaction((tx) =>
        stopPlatformTest(tx, testId, STOPPED, { origin: 'kind' }, now),
      ),
    async forget(testId) {
      await deleteUnits(testId);
    },

    async close() {
      undoKinds();
      await deleteFigures([...made.keys()]);
    },
  };
}
