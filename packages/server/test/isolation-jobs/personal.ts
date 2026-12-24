// The isolation entry of `personal.sweep` (TUP5S07; see README.md). The product starts it by its
// schedule only (packages/server/src/jobs/personal-sweep.ts); this harness starts every job by its
// topic, which is right here because the one run is not disturbed. Tenants A, B and C hold the same
// two users: one gone for 40 days, whom a run for that tenant forgets, and one never swept, whom it
// marks. A's run changes neither of B or C (the case compares every row of them); `produced`
// proves of A that the run did both.
import { newId } from '@erp/db/id';
import { asTableOwner } from '../isolation/world.ts';
import type { JobInputs } from './types.ts';

/** The two users: the same ids in each tenant, so that a statement without the tenant would hit. */
const GONE = newId();
const NEVER_SWEPT = newId();

const seed = (tenantId: string) =>
  asTableOwner(
    tenantId,
    `insert into tenant.personal_users (tenant_id, user_id, has_layout, gone_since)
     values ($1::uuid, $2::uuid, true, now() - interval '40 days'), ($1::uuid, $3::uuid, true, null)`,
    [tenantId, GONE, NEVER_SWEPT],
  );

export const jobs: JobInputs = {
  'personal.sweep': {
    setup: async ({ b, c }) => {
      await seed(b.tenantId);
      await seed(c.tenantId);
    },
    prepare: async ({ a }) => {
      await seed(a.tenantId);
    },
    events: () => [{ topic: 'job.personal.sweep', payload: {} }],
    produced: async ({ a }) => {
      const left = await asTableOwner(
        a.tenantId,
        `select user_id::text as id, gone_since is not null and swept_at is not null as noted
           from tenant.personal_users where user_id = any($1::uuid[])`,
        [[GONE, NEVER_SWEPT]],
      );
      if (left.length !== 1 || left[0]?.id !== NEVER_SWEPT || left[0]?.noted !== true) {
        throw new Error(`personal.sweep did not sweep A's users: ${JSON.stringify(left)}`);
      }
      return left;
    },
  },
};
