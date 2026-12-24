// The step `returns` (design part 43, 5.6 and 7.6), the first of the tick: a watched winner of the
// platform that touched a limit goes back. No figure, mode or list is read here, so nothing that fails
// with them holds a return up.
import { authDb } from '@erp/db';
import { hasMovedOn, testKind } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import { leftOf } from '../pace.ts';
import type { PlatformTickStep } from '../tick.ts';
import { kindsOf, reportFailure, reportUnknownKinds } from '../walk.ts';
import { bringBack } from '../watch.ts';

/** Units: the tests that ended. */
export const returnsStep: PlatformTickStep = {
  name: 'returns',
  async run(ctx) {
    const kinds = kindsOf(ctx);
    if (kinds?.length === 0) return { units: 0 };
    const wanted = await authDb('admin').query<{
      id: string;
      kind: string;
      code: string;
      applyId: string | null;
    }>(
      `select e.id::text as id, e.kind, e.return_wanted as code, a.id::text as "applyId"
         from platform.experiments e
         left join platform.experiment_applies a on a.test_id = e.id and a.undone_at is null
        where e.state = 'watching' and e.watched_by = 'engine' and e.return_wanted is not null
          and ($1::text[] is null or e.kind = any($1::text[]))
        order by e.updated_at, e.id`,
      [kinds],
    );
    reportUnknownKinds('returns', wanted);
    let units = 0;
    for (const { id, code, applyId } of wanted.filter(({ kind }) => testKind(kind))) {
      if (leftOf(ctx) < FLEET_STOP_MARGIN_MS) return { units, stopped: STOPPED_FOR_BUDGET };
      try {
        await bringBack(id, applyId, code, ctx.now);
        units += 1;
      } catch (error) {
        if (!hasMovedOn(error)) reportFailure(error, 'returns', ` for the test ${id}`);
      }
    }
    return { units };
  },
};
