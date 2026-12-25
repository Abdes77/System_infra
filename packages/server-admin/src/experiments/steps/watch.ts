// The step `watch` (design part 43, 5.6 and 7.6): the next move of each open test of the platform that
// the engine watches, and then the confirmation that somebody watches it. Without one the guard gives
// every unit the old version, so a watch that stops working brings it back within 60 minutes. A tick that
// is full looks at some of the tests only, and the next one goes on behind them.
import { authDb, type Row, type SqlRunner } from '@erp/db';
import {
  type Policy,
  TEST_COLUMNS,
  testKind,
  testRowOf,
  watchedUntil,
} from '@erp/server/experiments';
import { STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import { readCursorObject } from '../../fleet/cursors.ts';
import { goingOnAfter, paced } from '../pace.ts';
import type { PlatformTickStep } from '../tick.ts';
import {
  kindsOf,
  NO_ANSWER,
  notePosition,
  reportFailure,
  reportUnknownKinds,
  UNFLUSHED,
} from '../walk.ts';
import { lookAt, policyNow, readWatched } from '../watch.ts';

/** What the looks have in each tick, however full it is. */
const WATCH_LEAST_MS = 200;
/**
 * Every open test is looked at within so many ticks of 30 seconds, also when each of them is full: design 5.6 gives
 * a move 5 minutes, which are 10, and one of them may be lost. A look takes 10 to 12 ms at 50,000 units, so at 200
 * open tests the part of a tick takes longer than its least share.
 */
const ROUND_TICKS = 9;

/**
 * Confirms the tests that were looked at, in one statement, which asks each row whether the steps before
 * worked for it too: no return is wanted any more, and it was checked against the list of its kind as
 * that is now. A row that somebody holds is passed by, and is looked at first by the next tick. The `rev`
 * stays: staff who look at a test would else hear `changed_since` every 30 seconds. A confirmation that is lost
 * with the server of the database leaves the one before it, so its commit waits for no disk.
 */
async function confirm(conn: SqlRunner, testIds: readonly string[], now: Date): Promise<void> {
  if (testIds.length === 0) return;
  await conn.query(
    `with looked_at as (
       select e.id
         from platform.experiments e
         left join platform.experiment_kinds k on k.kind = e.kind
        where e.id = any($1::uuid[])
          and e.state in ('running', 'waits', 'watching') and e.watched_by = 'engine'
          and e.return_wanted is null
          and e.limits_rev is not distinct from coalesce(k.limits_rev, 0)
        order by e.id
          for update of e skip locked),
     ${UNFLUSHED}
     update platform.experiments e
        set watched_until = $2::timestamptz
       from looked_at, unflushed
      where e.id = looked_at.id`,
    [testIds, watchedUntil('platform', now)],
  );
}

/** Units: the tests that were looked at without an error. */
export const watchStep: PlatformTickStep = {
  name: 'watch',
  async run(ctx) {
    const kinds = kindsOf(ctx);
    if (kinds?.length === 0) return { units: 0 };
    const db = authDb('admin');
    const cursor = `${ctx.cursorPrefix}.experiments.watch`;
    const rows = await db.query<Row & { cursor: string | null }>(
      `select ${TEST_COLUMNS},
              (select c.cursor from platform.job_cursors c where c.name = $2) as cursor
         from platform.experiments
        where state in ('running', 'waits', 'watching') and watched_by = 'engine'
          and ($1::text[] is null or kind = any($1::text[]))
        order by id`,
      [kinds, cursor],
    );
    // Not the one first that was confirmed longest ago: tests that fail are never confirmed, and would take
    // the time of the others in every tick.
    const open = goingOnAfter(rows.map(testRowOf), readCursorObject(rows[0]?.cursor)?.after);
    reportUnknownKinds('watch', open);
    const tests = open.filter(({ kind }) => testKind(kind));
    if (tests.length === 0) return { units: 0 };
    const watchedOf = await readWatched(db, tests);

    let begun = 0;
    const part = Math.ceil(tests.length / ROUND_TICKS);
    const share = () => paced(ctx, WATCH_LEAST_MS, { isDue: () => begun < part });
    let goesOn = share();
    const report = (error: unknown, where: string): string => {
      const code = reportFailure(error, 'watch', where);
      // It waited for seconds. The other tests get their share all the same: a kind that never answers would else
      // leave them unconfirmed.
      if (code === NO_ANSWER) goesOn = share();
      return code;
    };
    /** By kind; null: its mode and limits cannot be read, or its figures do not come. */
    const policies = new Map<string, Policy | null>();
    const policyFor = async (kind: string): Promise<Policy | null> => {
      if (!policies.has(kind)) {
        const policy = await policyNow(kind).catch((error: unknown) => {
          report(error, ` for the kind ${kind}`);
          return null;
        });
        policies.set(kind, policy);
      }
      return policies.get(kind) ?? null;
    };
    /** By kind: the test whose figures did not come. */
    const silent = new Map<string, string>();
    /** The silent test for which others of its kind were passed by. */
    let waitedFor: string | null = null;
    const lookedAt: string[] = [];
    let units = 0;
    let isShort = false;
    let after: string | null = null;
    for (const test of tests) {
      if (!goesOn()) {
        isShort = true;
        break;
      }
      after = test.id;
      begun += 1;
      const kind = testKind(test.kind);
      const policy = await policyFor(test.kind);
      if (!kind || !policy) {
        waitedFor ??= silent.get(test.kind) ?? null;
        continue;
      }
      try {
        const { isLost } = await lookAt(kind, test, watchedOf(test), policy, ctx.now);
        units += 1;
        // Another process moved it: the next tick looks at what it is now, and confirms that.
        if (!isLost) lookedAt.push(test.id);
      } catch (error) {
        const code = report(error, ` for the test ${test.id}`);
        // Waiting for each test of this kind would use up the time of the others.
        if (code === NO_ANSWER) {
          policies.set(test.kind, null);
          silent.set(test.kind, test.id);
        }
      }
    }
    await confirm(db, lookedAt, ctx.now);
    // Behind the test that did not answer, so that it comes last in the next tick: before the others of its kind it
    // would keep them from their look in every tick, and a winner that turned worse would never go back.
    const position = waitedFor ?? (isShort ? after : null);
    if (position !== null) await notePosition(cursor, { after: position });
    return isShort ? { units, stopped: STOPPED_FOR_BUDGET } : { units };
  },
};
