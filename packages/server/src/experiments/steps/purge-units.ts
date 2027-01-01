// The step `purge-units` of the hourly job (../tenant-tick.ts): who got what is kept for 30 days
// after a test ended (design part 43, 7.6). The test and its events stay.
import type { Actor, Change, TenantDb } from '@erp/db';
import { mustBeOf } from '../tenant-store.ts';
import type { TenantTickStep } from '../tenant-tick.ts';
import { oldUnitsBefore, removeUnits, TESTS_SLICE } from '../work.ts';

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'experiments.purge-units' };

/**
 * Deletes one slice of old units, by primary key and the oldest test first, in one change handed to
 * `commit` (`ctx.commit` of a job, or `commitChange`), one of the tenant of `db`. `again`: there may be
 * more. Without old units nothing is written, no audit row either.
 */
export async function purgeTenantUnits(
  db: TenantDb,
  commit: <T>(change: Change<T>) => Promise<T>,
  now: Date,
): Promise<{ deleted: number; again: boolean }> {
  const tests = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select e.id::text as id from tenant.experiments e
        cross join lateral (
          select 1 from tenant.experiment_units u
           where u.tenant_id = $1::uuid and u.test_id = e.id
           order by u.unit limit 1) one_unit
        where e.tenant_id = $1::uuid and e.ended_at < $2::timestamptz
        order by e.ended_at, e.id
        limit $3::int`,
      [db.tenantId, oldUnitsBefore(now).toISOString(), TESTS_SLICE],
    ),
  );
  if (tests.length === 0) return { deleted: 0, again: false };
  return commit({
    actor: SYSTEM,
    action: 'experiments.purge_units',
    object: { kind: 'experiment', id: db.tenantId },
    authorize: async () => {},
    validate: async (tx) => mustBeOf(db, tx),
    apply: (tx) =>
      removeUnits(
        tests.map(({ id }) => id),
        async (testId, limit) => {
          const gone = await tx.query(
            `delete from tenant.experiment_units
              where tenant_id = $1::uuid and test_id = $2::uuid
                and unit = any(array(
                  select unit from tenant.experiment_units
                   where tenant_id = $1::uuid and test_id = $2::uuid
                   order by unit limit $3::int))
              returning 1`,
            [tx.tenantId, testId, limit],
          );
          return gone.length;
        },
      ),
    audit: ({ deleted }) => ({ deleted }),
    events: ({ deleted }) => [{ topic: 'experiments.purge_units', payload: { deleted } }],
  });
}

export const purgeUnitsStep: TenantTickStep = {
  name: 'purge-units',
  async run(ctx, now) {
    const { again } = await purgeTenantUnits(ctx.db, (change) => ctx.commit(change), now);
    return { again };
  },
};
