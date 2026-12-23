// The step `recheck` (design part 43, 7.6) over the platform's own tests: the open ones whose kind has
// a newer list of limits are checked against it. How says `recheckTests` of @erp/server/experiments.
import { authDb } from '@erp/db';
import { type RecheckHome, recheckTests } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import { readerOn } from '../policy.ts';
import { movePlatformTest, readPlatformTest } from '../store.ts';
import type { PlatformTickStep } from '../tick.ts';
import { kindsOf, reportFailure } from '../walk.ts';

type Listed = RecheckHome['tests'][number];

/** Units: the tests that were checked. */
export const recheckStep: PlatformTickStep = {
  name: 'recheck',
  async run(ctx) {
    const kinds = kindsOf(ctx);
    if (kinds?.length === 0) return { units: 0 };
    const db = authDb('admin');
    const tests = await db.query<Listed & Record<string, unknown>>(
      `select e.id::text as id, e.kind, e.limits_rev as "limitsRev", e.rev
         from platform.experiments e
         left join platform.experiment_kinds k on k.kind = e.kind
        where e.state in ('running', 'waits', 'watching') and e.watched_by = 'engine'
          and e.limits_rev is distinct from coalesce(k.limits_rev, 0)
          and ($1::text[] is null or e.kind = any($1::text[]))
        order by e.kind, e.id`,
      [kinds],
    );
    const { done, left, failed } = await recheckTests(
      {
        tests,
        read: readerOn(db),
        row: (id) => readPlatformTest(db, id),
        move: (id, decide) => db.transaction((tx) => movePlatformTest(tx, id, decide)),
        more: () => ctx.left() >= FLEET_STOP_MARGIN_MS,
      },
      ctx.now,
    );
    for (const [kind, error] of failed) reportFailure(error, 'recheck', ` for the kind ${kind}`);
    return left ? { units: done, stopped: STOPPED_FOR_BUDGET } : { units: done };
  },
};
