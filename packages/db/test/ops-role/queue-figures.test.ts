// The figures of the queue on the staff side by the reach of the database (track T12H, merge of main
// 4321c84b0; `queueReader` of queue-figures.ts, tenant migration 4584): in both states and as both
// roles the same numbers, the pointers among them, which a policy shows by the login of the session.
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { flipToOps } from '../../src/ops-reach.ts';
import { queueReader } from '../../src/queue-figures.ts';
import { forgetReach, TenantReachOffError, tenantReach } from '../../src/reach.ts';
import { closeConnections } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import { adminOnly, dispatchUrl, type Env, on, statesOfFile, tenantUrl } from './support.ts';

const inState = statesOfFile();
afterAll(() => closeConnections());

/** One pointer that is due since a minute and one open failure; the id of the failure. */
const plant = (env: Env): Promise<string> =>
  on(dispatchUrl(env), async (sql) => {
    const [tenant, failure] = [randomUUID(), randomUUID()];
    await sql`insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at)
      values (${tenant}, ${randomUUID()}, 'job.test.reach', now() - interval '60 seconds',
              now() - interval '1 hour')`;
    await sql`insert into jobs.failures (id, queue, job, tenant_id, attempts, code, message)
      values (${failure}, 'bulk', 'test.reach', ${tenant}, 5, 'timeout', 'it failed')`;
    return failure;
  });

/** What the reader says with `env`, and as which role it is reached. */
async function figures(env: Env) {
  const reader = queueReader('main', { env });
  const { due, openFailures } = await reader.stats();
  const { total } = await reader.failures.openCounts();
  return {
    role: (await tenantReach('main', env)).role,
    due: due.count,
    openFailures,
    total,
  };
}

describe('queueReader by the reach of the database', () => {
  it(
    'in state A it sees every pointer as erp_ops, and as erp_admin where that address lacks',
    async () => {
      const { env } = await inState('A');
      const failure = await plant(env);
      const seen = { due: 1, openFailures: 1, total: 1 };
      expect(await figures(env)).toEqual({ role: 'ops', ...seen });
      expect(await figures(adminOnly(env))).toEqual({ role: 'admin', ...seen });
      const { failures } = queueReader('main', { env });
      expect(await failures.resolve(failure, 'discarded', randomUUID())).toBe(true);
      expect(await failures.get(failure)).toMatchObject({ state: 'discarded' });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'in state B it sees them as erp_ops; without that address the database is not reached',
    async () => {
      const { env } = await inState('B');
      await plant(env);
      expect(await figures(env)).toEqual({
        role: 'ops',
        due: 1,
        openFailures: 1,
        total: 1,
      });
      await expect(queueReader('main', { env: adminOnly(env) }).stats()).rejects.toBeInstanceOf(
        TenantReachOffError,
      );
      // The functions are the staff side's own right in that state: the old role may run none.
      await on(tenantUrl(env, 'ADMIN'), async (sql) => {
        await expect(sql`select jobs.staff_queue_figures()`).rejects.toMatchObject({
          code: '42501',
        });
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'an answer about the reach that a change of state made wrong is asked again, once',
    async () => {
      const { env } = await inState('A');
      await plant(env);
      const admin = adminOnly(env);
      // Kept for a minute: as erp_admin, which holds nothing after the change.
      expect((await tenantReach('main', admin)).role).toBe('admin');
      await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
      await expect(queueReader('main', { env: admin }).stats()).rejects.toBeInstanceOf(
        TenantReachOffError,
      );
      forgetReach('main', env);
      expect((await figures(env)).due).toBe(1);
    },
    SCRATCH_TIMEOUT_MS,
  );
});
