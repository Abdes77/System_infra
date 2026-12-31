// The isolation entry of the scheduled job `lifecycle.sweep` (T11AS08; README.md of this folder).
// It runs on its queued topic with an empty payload (a schedule gives it none); the events naming
// B's and C's ids are the same run, which reads nothing from its payload. Before the case reads
// B's and C's rows (`setup`), old sweepable rows are planted for B and C: an old processed and an
// old failed row of the old outbox, an old `jobs_done` row whose event is in neither outbox table,
// and an automation's unit older than 180 days (TSI1S07), the same one in every tenant. A gets the same rows (`prepare`), and what the run produced is checked to be A's sweep:
// A's planted rows are gone. B's and C's planted rows are part of their fingerprints, so the case
// fails when A's sweep deleted any of them.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobInputs } from './types.ts';

const SWEEP_TOPIC = 'job.lifecycle.sweep';
const DAY = 86_400_000;

/** The ids planted for A, checked after the run. */
const planted: { outbox: string[]; done: string[] } = { outbox: [], done: [] };

/** Old sweepable rows of `tenantId` in the shared tenant database; their ids. */
async function plant(tenantId: string): Promise<{ outbox: string[]; done: string[] }> {
  const outbox = [newId(), newId()];
  const done = [newId()];
  const old = new Date(Date.now() - 20 * DAY).toISOString();
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.outbox (tenant_id, id, topic, payload, created_at, available_at, attempts, processed_at)
       values ($1::uuid, $2::uuid, 'k1sweep.x', '{}'::jsonb, $4::timestamptz, $4::timestamptz, 1, $4::timestamptz),
              ($1::uuid, $3::uuid, 'k1sweep.x', '{}'::jsonb, $4::timestamptz, $4::timestamptz, 10, null)`,
      [tenantId, outbox[0], outbox[1], old],
    );
    await c.query(
      `insert into tenant.jobs_done (tenant_id, outbox_id, job, done_at)
       values ($1::uuid, $2::uuid, 'k1sweep.job', $3::timestamptz)`,
      [tenantId, done[0], old],
    );
    await c.query(
      `insert into tenant.automation_units (tenant_id, key, unit, number, began_at)
       values ($1::uuid, 'ksweep.unit', 'old', 1, now() - interval '200 days')
       on conflict do nothing`,
      [tenantId],
    );
    await c.query('commit');
  });
  return { outbox, done };
}

export const jobs: JobInputs = {
  'lifecycle.sweep': {
    setup: async ({ b, c }) => {
      await plant(b.tenantId);
      await plant(c.tenantId);
    },
    prepare: async ({ a }) => {
      const mine = await plant(a.tenantId);
      planted.outbox = mine.outbox;
      planted.done = mine.done;
    },
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const left = await withConn('admin', 'tenant', async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const rows = await conn.query<{ n: number }>(
          `select ((select count(*) from tenant.outbox where tenant_id = $1::uuid and id = any($2::uuid[]))
                 + (select count(*) from tenant.jobs_done where tenant_id = $1::uuid
                                                           and outbox_id = any($3::uuid[]))
                 + (select count(*) from tenant.automation_units
                     where tenant_id = $1::uuid and key = 'ksweep.unit'))::int as n`,
          [a.tenantId, planted.outbox, planted.done],
        );
        await conn.query('commit');
        return rows[0]?.n ?? -1;
      });
      // The run swept A's own rows: without it the case would prove nothing.
      if (left !== 0) throw new Error(`lifecycle.sweep left ${left} of A's planted rows`);
      return [];
    },
  },
};
