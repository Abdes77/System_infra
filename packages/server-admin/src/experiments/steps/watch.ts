// The step `watch` (design part 43, 5.6 and 7.6): the next move of each open test of the platform that
// the engine watches, and then the confirmation that somebody watches it. Without one the guard gives
// every unit the old version, so a watch that stops working brings it back within 60 minutes.
import { authDb, type SqlRunner } from '@erp/db';
import { type Policy, TEST_COLUMNS, testKind, testRowOf } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import type { PlatformTickStep } from '../tick.ts';
import { kindsOf, NO_ANSWER, reportFailure, reportUnknownKinds } from '../walk.ts';
import { lookAt, policyNow, readWatched } from '../watch.ts';

const CONFIRMED_MS = 60 * 60_000;

/**
 * Confirms the tests that were looked at, in one statement, which asks each row whether the steps before
 * worked for it too: no return is wanted any more, and it was checked against the list of its kind as
 * that is now. A row that somebody holds is passed by, and is looked at first by the next tick. The `rev`
 * stays: staff who look at a test would else hear `changed_since` every 30 seconds.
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
          for update of e skip locked)
     update platform.experiments e
        set watched_until = $2::timestamptz
       from looked_at
      where e.id = looked_at.id`,
    [testIds, new Date(now.getTime() + CONFIRMED_MS).toISOString()],
  );
}

/** Units: the tests that were looked at without an error. */
export const watchStep: PlatformTickStep = {
  name: 'watch',
  async run(ctx) {
    const kinds = kindsOf(ctx);
    if (kinds?.length === 0) return { units: 0 };
    const db = authDb('admin');
    const rows = await db.query(
      `select ${TEST_COLUMNS} from platform.experiments
        where state in ('running', 'waits', 'watching') and watched_by = 'engine'
          and ($1::text[] is null or kind = any($1::text[]))
        order by watched_until nulls first, id`,
      [kinds],
    );
    const open = rows.map(testRowOf);
    reportUnknownKinds('watch', open);
    const tests = open.filter(({ kind }) => testKind(kind));
    if (tests.length === 0) return { units: 0 };
    const watchedOf = await readWatched(db, tests);

    /** By kind; null: its mode and limits cannot be read, or its figures do not come. */
    const policies = new Map<string, Policy | null>();
    const policyFor = async (kind: string): Promise<Policy | null> => {
      if (!policies.has(kind)) {
        const policy = await policyNow(kind).catch((error: unknown) => {
          reportFailure(error, 'watch', ` for the kind ${kind}`);
          return null;
        });
        policies.set(kind, policy);
      }
      return policies.get(kind) ?? null;
    };
    const lookedAt: string[] = [];
    let units = 0;
    let isShort = false;
    for (const test of tests) {
      if (ctx.left() < FLEET_STOP_MARGIN_MS) {
        isShort = true;
        break;
      }
      const kind = testKind(test.kind);
      const policy = await policyFor(test.kind);
      if (!kind || !policy) continue;
      try {
        const { isLost } = await lookAt(kind, test, watchedOf(test), policy, ctx.now);
        units += 1;
        // Another process moved it: the next tick looks at what it is now, and confirms that.
        if (!isLost) lookedAt.push(test.id);
      } catch (error) {
        reportFailure(error, 'watch', ` for the test ${test.id}`);
        // Waiting for each test of this kind would use up the time of the others.
        if (fleetErrorCode(error) === NO_ANSWER) policies.set(test.kind, null);
      }
    }
    await confirm(db, lookedAt, ctx.now);
    return isShort ? { units, stopped: STOPPED_FOR_BUDGET } : { units };
  },
};
