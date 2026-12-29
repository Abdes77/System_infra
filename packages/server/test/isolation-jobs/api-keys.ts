// Isolation entry of the job `api_keys.audit` (packages/server/src/jobs/api-keys-audit.ts, step
// T09AS10; see README.md). The job is scheduled hourly; here it is started by its queued topic
// `job.api_keys.audit` of tenant A, which it reads nothing of. It reads and deletes platform rows by
// the tenant id of the run, so the trap is a row of another tenant under A's own key id: B and C
// each hold one of a finished hour and one older than the 100 days. A's run must write A's hour
// (the control), nothing of B's or C's, and delete A's old row only.
import { AUDIT_TABLES } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

const TOPIC = 'job.api_keys.audit';

/** A's key of the world, under whose id the other tenants' rows are planted too. */
let keyId = '';

const platform = (text: string, params: unknown[]): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const onA = (tenantId: string, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('select set_config($1, $2, false)', ['app.tenant_id', tenantId]);
    return (await c.query(text, params)) as Record<string, unknown>[];
  });

/** One hour row `ago` before the running hour. */
const addHour = (tenantId: string, ago: string, calls: number, address: string) =>
  platform(
    `insert into platform.api_key_hours (tenant_id, key_id, hour, calls, errors, addresses)
     values ($1::uuid, $2::uuid, date_trunc('hour', now(), 'UTC') - $3::interval, $4::int, 2,
             array[left($5, 64)])
     on conflict (tenant_id, key_id, hour) do nothing`,
    [tenantId, keyId, ago, calls, address],
  );

const hoursOf = (tenantIds: string[]) =>
  platform(
    `select tenant_id::text as tenant_id, hour::text as hour, calls from platform.api_key_hours
      where tenant_id = any($1::uuid[]) and key_id = $2::uuid order by tenant_id, hour`,
    [tenantIds, keyId],
  );

/** B's and C's rows under A's key id as `setup` left them. */
let othersBefore = '';

const others = ({ b, c }: JobCaseIds) => hoursOf([b.tenantId, c.tenantId]);

export const jobs: JobInputs = {
  'api_keys.audit': {
    setup: async (ids) => {
      const { a, b, c } = ids;
      const [key] = await onA(
        a.tenantId,
        'select id::text as id from tenant.api_keys where tenant_id = $1::uuid order by id limit 1',
        [a.tenantId],
      );
      keyId = String(key?.id);
      for (const other of [b.tenantId, c.tenantId]) {
        await addHour(other, '2 hours', 99, `of ${other}`);
        await addHour(other, '101 days', 98, `of ${other}`);
      }
      othersBefore = JSON.stringify(await others(ids));
    },
    prepare: async ({ a }) => {
      await onA(
        a.tenantId,
        `update tenant.api_keys
            set audited_until = date_trunc('hour', now(), 'UTC') - interval '3 hours'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, keyId],
      );
      await addHour(a.tenantId, '2 hours', 7, '203.0.113.7');
      await addHour(a.tenantId, '101 days', 6, '203.0.113.6');
    },
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async (ids) => {
      const rows = await onA(
        ids.a.tenantId,
        AUDIT_TABLES.map(
          (table) => `select id, object_id::text as key, detail from ${table}
                       where action = 'api_key.usage'`,
        ).join(' union '),
      );
      // The control: A's finished hour was written, once.
      const seven = rows.filter((r) => (r.detail as { calls: number }).calls === 7);
      if (seven.length !== 1 || seven[0]?.key !== keyId) {
        throw new Error(`api_keys.audit wrote ${JSON.stringify(rows)} for A`);
      }
      const foreign = rows.filter((r) => [99, 98].includes((r.detail as { calls: number }).calls));
      if (foreign.length > 0) throw new Error(`A's audit holds ${JSON.stringify(foreign)}`);
      const old = (await hoursOf([ids.a.tenantId])).filter((r) => r.calls === 6);
      if (old.length > 0) throw new Error("A's row older than 100 days is still there");
      const after = JSON.stringify(await others(ids));
      if (after !== othersBefore) throw new Error(`B's or C's hour rows changed: ${after}`);
      return rows;
    },
  },
};
