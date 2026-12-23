// The platform home of the tests as the stories see it: every call is one transaction of
// `authDb('admin')` with the functions of src/experiments/store.ts.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { By } from '@erp/server/experiments';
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

const WRITE = /^\s*(insert|update|delete)\b/i;

/** The refusals of the two guards (`restrict_violation`) and of a missing right. */
const REFUSALS: readonly unknown[] = ['23001', '42501'];

const STATEMENTS: Record<Parameters<StoryHome['tamper']>[1], string> = {
  kind: `update platform.experiments set kind = 'other' where id = $1::uuid returning id`,
  subject: `update platform.experiments set subject = 'other' where id = $1::uuid returning id`,
  goals: `update platform.experiments set goals = jsonb_set(goals, '{0,baseline}', '0.9')
           where id = $1::uuid returning id`,
  ref: `update platform.experiments set versions = jsonb_set(versions, '{0,ref}', '"other"')
         where id = $1::uuid returning id`,
  content: `update platform.experiments
               set versions = jsonb_set(versions, '{0,content,headline}', '"other"')
             where id = $1::uuid returning id`,
  event_update: `update platform.experiment_events set event = 'other'
                  where test_id = $1::uuid returning id`,
  event_delete: 'delete from platform.experiment_events where test_id = $1::uuid returning id',
};

/** The process dies before its second write statement. */
function dying(tx: SqlRunner): SqlRunner {
  let writes = 0;
  return {
    query(text, params) {
      if (WRITE.test(text)) writes += 1;
      if (writes > 1) throw new Error('the process died after its first write');
      return tx.query(text, params);
    },
  };
}

export interface PlatformHome extends StoryHome {
  /** Takes the kinds, and the tests that were created here, away again. */
  close(): Promise<void>;
}

/** Deletes tests and their events, as the owner of the tables. */
export async function deleteTests(ids: readonly string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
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
      if (!row) return null;
      const test: StoredTest = {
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
      };
      return test;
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

    async tamper(id, what) {
      try {
        const rows = await db.query(STATEMENTS[what], [id]);
        if (rows.length === 0) throw new Error(`tamper ${what}: no row of ${id}`);
        return 'changed';
      } catch (error) {
        if (REFUSALS.includes((error as { code?: unknown }).code)) return 'refused';
        throw error;
      }
    },

    async close() {
      undoKinds();
      await deleteTests([...made]);
    },
  };
}
