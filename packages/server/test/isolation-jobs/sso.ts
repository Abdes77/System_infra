// The isolation entry of `sso.domains.recheck` (packages/server/test/isolation-jobs/README.md):
// a schedule runs the job on its queued topic `job.sso.domains.recheck` with an empty payload.
// It reads and changes the verified domains of the run's tenant only, so nothing of B or C is
// read or changed. `prepare` gives A a verified domain whose record was last found 8 days ago and
// is not found now (the injected lookup finds nothing, no live DNS), so the run has its full
// effect: the domain is unverified and A's admins get one email; what the job produced is the fake
// inbox of A's owner, which holds nothing of B or C.
import { withConn } from '@erp/db/testing';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.sso.domains.recheck';

export const jobs: JobInputs = {
  'sso.domains.recheck': {
    prepare: async ({ a }) => {
      setSsoTxtResolverForTests(async () => []);
      await withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        await c.query(
          `insert into tenant.sso_domains
             (tenant_id, domain, token, verified_at, last_checked_at)
           values ($1::uuid, $2, 'token', now() - interval '30 days', now() - interval '8 days')
           on conflict (tenant_id, domain) do update
             set verified_at = excluded.verified_at, last_checked_at = excluded.last_checked_at`,
          [a.tenantId, `corp.${a.subdomain}.example.com`],
        );
        await c.query('commit');
      });
    },
    events: () => [{ topic: TOPIC, payload: {} }],
    produced: ({ a }) => readFakeInbox(`owner.${a.subdomain}@example.test`),
  },
};
