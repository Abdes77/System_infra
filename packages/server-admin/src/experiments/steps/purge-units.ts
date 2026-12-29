// The step `purge-units` (design part 43, 7.6): who got what is kept for 30 days after a test of the
// platform ended. The test and its events stay.
import { authDb } from '@erp/db';
import { oldUnitsBefore, removeUnits, TESTS_SLICE } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import type { PlatformTickStep } from '../tick.ts';

/** One slice, by primary key and the oldest test first. */
async function slice(now: Date): Promise<{ deleted: number; again: boolean }> {
  const db = authDb('admin');
  const tests = await db.query<{ id: string }>(
    `select e.id::text as id from platform.experiments e
      cross join lateral (
        select 1 from platform.experiment_units u
         where u.test_id = e.id
         order by u.unit limit 1) one_unit
      where e.ended_at < $1::timestamptz
      order by e.ended_at, e.id
      limit $2::int`,
    [oldUnitsBefore(now).toISOString(), TESTS_SLICE],
  );
  return removeUnits(
    tests.map(({ id }) => id),
    async (testId, limit) => {
      const gone = await db.query(
        `delete from platform.experiment_units
          where test_id = $1::uuid
            and unit = any(array(
              select unit from platform.experiment_units
               where test_id = $1::uuid order by unit limit $2::int))
          returning 1`,
        [testId, limit],
      );
      return gone.length;
    },
  );
}

/** Units: the units that were deleted. */
export const purgeUnitsStep: PlatformTickStep = {
  name: 'purge-units',
  async run({ now, left }) {
    let units = 0;
    for (;;) {
      const { deleted, again } = await slice(now);
      units += deleted;
      if (!again) return { units };
      if (left() < FLEET_STOP_MARGIN_MS) return { units, stopped: STOPPED_FOR_BUDGET };
    }
  },
};
