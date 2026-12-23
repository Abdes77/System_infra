// The platform home of the figures as the stories see it: tests and units planted as the owner of the tables,
// measured by src/experiments/measure.ts.
import { type AuthDb, authDb, type Row, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { TEST_COLUMNS, type TestRow, testRowOf } from '@erp/server/experiments';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import {
  answerMeasured,
  measuredKinds,
  useMeasuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { measurePlatformSlice } from '../../src/experiments/index.ts';
import type { FiguresHome, PlannedUnit, TotalRow } from './figure-stories/home.ts';
import { deleteTests } from './platform-home.ts';

const HOUR = 3_600_000;
const KEYS = ['a', 'b', 'c', 'd'] as const;

const asOwner = <R extends Row>(text: string, params: unknown[]): Promise<R[]> =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Stores units of a test that all wait for their first goal, also those that do not count. */
export async function plantUnits(testId: string, units: readonly PlannedUnit[]): Promise<void> {
  const [row] = await authDb('admin').query(
    `select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid`,
    [testId],
  );
  const { goals, stages } = testRowOf(row as Row);
  const first = Math.min(...goals.map((goal) => goal.afterHours)) * HOUR;
  await asOwner(
    `insert into platform.experiment_units
       (test_id, unit, version, stage, share, counted, seen_at, due_at)
     select $1::uuid, r.unit, r.version, r.stage, r.share, r.counted, r.seen_at, r.due_at
       from jsonb_to_recordset($2::text::jsonb) as r(
         unit text, version text, stage int, share int, counted boolean,
         seen_at timestamptz, due_at timestamptz)`,
    [
      testId,
      JSON.stringify(
        units.map(({ unit, seenAt, version, stage, counted = true }) => ({
          unit,
          version,
          stage,
          share: stages.find((s) => s.no === stage)?.shares[version] ?? 0,
          counted,
          seen_at: seenAt,
          due_at: new Date(Date.parse(seenAt) + first).toISOString(),
        })),
      ),
    ],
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

export type FiguresPlatformHome = FiguresHome & {
  /** Takes the kinds, and the tests that were opened here, away again. */
  close(): Promise<void>;
};

export function figuresPlatformHome(): FiguresPlatformHome {
  const undoKinds = useMeasuredKinds();
  const made = new Map<string, readonly string[]>();

  return {
    name: 'platform',
    scope: 'platform',

    async open({ stages, units, winner, dropped = [], watchFrom, ...input }) {
      const named = [
        'b' as const,
        ...stages.flatMap(({ shares }) => KEYS.filter((key) => shares[key] !== undefined)),
        ...units.map((unit) => unit.version),
        ...dropped.map((drop) => drop.key),
        ...(winner ? [winner] : []),
      ];
      const last = Math.max(...named.map((key) => KEYS.indexOf(key)));
      const over: Partial<TestRow> = {
        ...input,
        kind: measuredKinds().platform.key,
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
      const { id } = await storedPlatformTest(over);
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

    async unit(testId, unit) {
      const [row] = await authDb('admin').query<{ done: number; due: Date | null }>(
        `select goals_done as done, due_at as due from platform.experiment_units
          where test_id = $1::uuid and unit = $2`,
        [testId, unit],
      );
      return row ? { goalsDone: row.done, dueAt: row.due?.toISOString() ?? null } : null;
    },

    async close() {
      undoKinds();
      await deleteFigures([...made.keys()]);
    },
  };
}
