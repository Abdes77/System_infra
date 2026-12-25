// The platform home of the tests as the stories see it: every call is one transaction of
// `authDb('admin')` with the functions of src/experiments/store.ts.
import { authDb, type Row, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Draw } from '@erp/experiments';
import { type By, openTest, type TestRow } from '@erp/server/experiments';
import { drawUnit } from '../../../server/src/experiments/units.ts';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import {
  createPlatformTest,
  readPlatformTest,
  replacePlatformDraft,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import type { StoredTest, StoryHome } from './stories/home.ts';

/** The refusals of the two guards (`restrict_violation`) and of a missing right. */
const REFUSALS: readonly unknown[] = ['23001', '42501'];

type Tamper = Parameters<StoryHome['tamper']>[1];

/** `test` and `events` are the two tables of the home. */
const statementOf = (what: Tamper, test: string, events: string): string =>
  ({
    kind: `update ${test} set kind = 'other' where id = $1::uuid returning id`,
    subject: `update ${test} set subject = 'other' where id = $1::uuid returning id`,
    goals: `update ${test} set goals = jsonb_set(goals, '{0,baseline}', '0.9')
             where id = $1::uuid returning id`,
    ref: `update ${test} set versions = jsonb_set(versions, '{0,ref}', '"other"')
           where id = $1::uuid returning id`,
    content: `update ${test}
                 set versions = jsonb_set(versions, '{0,content,headline}', '"other"')
               where id = $1::uuid returning id`,
    event_update: `update ${events} set event = 'other' where test_id = $1::uuid returning id`,
    event_delete: `delete from ${events} where test_id = $1::uuid returning id`,
  })[what];

/** `tamper` of a home whose tables lie in `schema`, on a connection of the app role. */
export async function tamperWith(
  conn: SqlRunner,
  schema: 'platform' | 'tenant',
  id: string,
  what: Tamper,
): Promise<'refused' | 'changed'> {
  const statement = statementOf(what, `${schema}.experiments`, `${schema}.experiment_events`);
  try {
    const rows = await conn.query(statement, [id]);
    if (rows.length === 0) throw new Error(`tamper ${what}: no row of ${id}`);
    return 'changed';
  } catch (error) {
    if (REFUSALS.includes((error as { code?: unknown }).code)) return 'refused';
    throw error;
  }
}

/** What a story reads of a stored test. */
export const storedTestOf = (row: TestRow): StoredTest => ({
  id: row.id,
  kind: row.kind,
  subject: row.subject,
  name: row.name,
  state: row.state,
  rev: row.rev,
  versions: row.versions,
  stages: row.stages,
  goals: row.goals,
  minDays: row.minDays,
  maxDays: row.maxDays,
  outcome: row.outcome,
  outcomeCode: row.outcomeCode,
  startedAt: row.startedAt,
  intakeUntil: row.intakeUntil,
  endedAt: row.endedAt,
});

export type UnitMembers = Required<Pick<StoryHome, 'note' | 'unitRow'>>;

export type PlatformHome = StoryHome &
  UnitMembers & {
    /** Takes the kinds, and the tests that were created here, away again. */
    close(): Promise<void>;
  };

/** Deletes tests with their events and units, as the owner of the tables. */
export async function deleteTests(ids: readonly string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.experiment_units where test_id = any($1::uuid[])', [ids]);
    await c.query('delete from platform.experiment_events where test_id = any($1::uuid[])', [ids]);
    await c.query('delete from platform.experiments where id = any($1::uuid[])', [ids]);
  });
}

export function platformHome(): PlatformHome {
  const db = authDb('admin');
  const by: By = { origin: 'staff', staffId: newId() };
  const undoKinds = useStandInKinds();
  const made = new Set<string>();
  let killing = false;
  const move = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> =>
    db.transaction((tx) => fn(killing ? dying(tx) : tx));

  return {
    name: 'platform',
    scope: 'platform',
    kind: standIns().platform.key,
    kindWithoutGate: standIns().noGatePlatform.key,
    kindWatchedByKind: standIns().watchedByKindPlatform.key,

    async create(input) {
      const { testId } = await move((tx) => createPlatformTest(tx, input, by));
      made.add(testId);
      return testId;
    },
    replace: async (id, rev, input) => {
      await move((tx) => replacePlatformDraft(tx, id, rev, input, by));
    },
    start: (id, rev, now) => move((tx) => startPlatformTest(tx, id, by, { codes: [], rev }, now)),
    setShares: async (id, shares, now) =>
      (await move((tx) => setPlatformShares(tx, id, shares, by, now))).stage,
    stop: (id, why, now) => move((tx) => stopPlatformTest(tx, id, why, by, now)),

    async read(id) {
      const row = await readPlatformTest(db, id);
      return row && storedTestOf(row);
    },
    // Ids count up in one process; `at` is the `now` a move was given.
    events: (id) =>
      db.query<{ event: string; origin: string }>(
        `select event, origin from platform.experiment_events where test_id = $1::uuid order by id`,
        [id],
      ),

    async killedAfterFirstWrite(fn) {
      killing = true;
      await fn();
      killing = false;
    },

    tamper: (id, what) => tamperWith(db, 'platform', id, what),

    async note(id, unit, o = {}) {
      const test = await openTest(id, { fresh: true });
      if (!test) return null;
      // An earlier stage is drawn by a process that read the test before the next one began.
      const { draw, before, userId } = o;
      const last = draw?.stage ?? o.stage ?? Infinity;
      return drawUnit({
        test: { ...test, stages: test.stages.filter((s) => s.no <= last) },
        unit,
        ...(before === undefined ? {} : { before }),
        ...(userId === undefined ? {} : { userId }),
        ...(draw ? { counts: () => draw.version } : {}),
        now: new Date(),
      });
    },
    async unitRow(id, unit) {
      const [row] = await db.query<Row & Draw & { counted: boolean; userId: string | null }>(
        `select version, stage, share, counted, user_id as "userId"
           from platform.experiment_units where test_id = $1::uuid and unit = $2`,
        [id, unit],
      );
      return row ?? null;
    },

    async close() {
      undoKinds();
      await deleteTests([...made]);
    },
  };
}
