// The hourly pass that queues `automations.results` (TSI1S07): which tenants, how many a minute,
// that none is queued twice within the hour and none is missed. The clock is the test's; every case
// has its own cursor and tenants, and a stand-in for the queue.
import { getTenantDb, markEventDone, TenantMovingError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, scratchQueue, withConn } from '@erp/db/testing';
import { dispatchOnce } from '@erp/jobs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerAutomationsResultsJob } from '../../../server/src/automations/results-job.ts';
import { automationsPart } from '../../src/automations/part.ts';
import { type QueueResultsDeps, queueResults } from '../../src/automations/queue-results.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { build, newKey } from './support.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type TestTenant = Awaited<ReturnType<typeof createTestTenant>>;
const ZERO = '00000000-0000-0000-0000-000000000000';
const TRIAL = newId();
const T0 = Date.parse('2026-12-24T08:00:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const HOUR = 3600;
const PLENTY = () => 10_000;
const newPrefix = () => `tsi1q_${newId().replaceAll('-', '').slice(-10)}`;

interface Total {
  trial?: string;
  counted?: number;
  /** Seconds from the start of the clock; null: no figure is open. */
  due?: number | null;
  day?: string;
}
const addTotals = (tenantIds: string[], { trial, counted, due = -60, day }: Total = {}) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.automation_totals
         (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
          touches, mosts, quiet, figures, due_at)
       select $1, 1, $2::uuid, 1, t, $5::text::date, 1, 1, $3::int, 1, 0, 0, 0, '{}', '{}',
              $4::text::timestamptz
         from unnest($6::uuid[]) t`,
      [
        newKey(),
        trial ?? TRIAL,
        counted ?? 1,
        due === null ? null : at(due).toISOString(),
        day ?? '2026-12-20',
        tenantIds,
      ],
    ),
  );
/** Many tenants at once, in the order of their ids; nothing but the platform's row. */
async function manyTenants(count: number): Promise<string[]> {
  const { tenantId } = await createTestTenant();
  const ids = Array.from({ length: count }, () => newId()).sort();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select i, 'Many', 'm' || replace(i::text, '-', ''), 'active', t.region, t.database_id,
              t.plan_key
         from platform.tenants t, unnest($2::uuid[]) i where t.id = $1::uuid`,
      [tenantId, ids],
    ),
  );
  return ids;
}
const remove = (tenantIds: string[]) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.automation_totals where tenant_id = any($1::uuid[])', [
      tenantIds,
    ]);
    await c.query('delete from platform.tenant_billing where tenant_id = any($1::uuid[])', [
      tenantIds,
    ]);
    await c.query('delete from platform.tenants where id = any($1::uuid[])', [tenantIds]);
  });
/** Since how many days these tenants have not paid; null: they have. */
const unpaid = (tenantIds: string[], days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       select t, now() - $2::int * interval '1 day' from unnest($1::uuid[]) t
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [tenantIds, days],
    ),
  );

/** Passes of one cursor for these tenants, and what was sent. */
function pass(tenantIds: string[], deps: QueueResultsDeps = {}) {
  const sent: string[] = [];
  const cursorPrefix = newPrefix();
  const queue = async (tenantId: string) => {
    sent.push(tenantId);
    return true;
  };
  return {
    ids: () => [...sent],
    tick: (seconds: number, left: () => number = PLENTY, over: QueueResultsDeps = {}) =>
      queueResults({ now: at(seconds), cursorPrefix, tenantIds }, left, {
        queue,
        ...deps,
        ...over,
      }),
  };
}

describe('the hourly pass', () => {
  it('queues the job for tenants with a counted unit of a trial that is due, and only those', async () => {
    const tenants = [];
    for (let i = 0; i < 7; i++) tenants.push((await createTestTenant()).tenantId);
    const [due, daily, uncounted, open, finished, bare, later] = tenants as string[] as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const closed = (await createTestTenant({ status: 'closed' })).tenantId;
    await addTotals([due, closed]);
    // A second due total makes no second job.
    await addTotals([due], { day: '2026-12-21' });
    await addTotals([daily], { trial: ZERO });
    await addTotals([uncounted], { counted: 0 });
    await addTotals([open], { due: 60 });
    await addTotals([finished], { due: null });
    await addTotals([later], { due: HOUR - 1 });
    const { ids, tick } = pass([...tenants, closed]);
    expect(await tick(0)).toEqual({ queued: 1, failed: 0 });
    expect(ids()).toEqual([due]);
    // The next pass, an hour later: also those that are due by then.
    expect(await tick(HOUR - 1)).toEqual({ queued: 0, failed: 0 });
    expect(await tick(HOUR)).toEqual({ queued: 3, failed: 0 });
    expect(ids().slice(1).sort()).toEqual([due, open, later].sort());
    expect(ids()).not.toContain(bare);
  });

  it('takes 401 tenants in three minutes and none twice within the hour', async () => {
    const tenants = await manyTenants(401);
    try {
      await addTotals(tenants);
      const { ids, tick } = pass(tenants);
      const counts = [];
      // A tick every 30 seconds, as the staff worker makes them; two processes in the first one.
      const both = await Promise.all([tick(0), tick(0)]);
      expect(both.map((c) => c.queued).sort((a, b) => a - b)).toEqual([0, 200]);
      for (let s = 30; s < HOUR; s += 30) counts.push((await tick(s)).queued);
      expect(counts.slice(0, 5)).toEqual([0, 200, 0, 1, 0]);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(201);
      expect(ids()).toEqual(tenants);
      expect((await tick(HOUR)).queued).toBe(200);
    } finally {
      await remove(tenants);
    }
  });

  it('goes on with the tenant after the last one when the time ran out, and always does one', async () => {
    const tenants = [];
    for (let i = 0; i < 4; i++) tenants.push((await createTestTenant()).tenantId);
    tenants.sort();
    await addTotals(tenants);
    const { ids, tick } = pass(tenants);
    // Asked before the claim, then before the second and the third tenant.
    const left = [1, 1, 0];
    expect((await tick(0, () => left.shift() ?? 0)).queued).toBe(2);
    const short = [1, 0];
    expect((await tick(60, () => short.shift() ?? 0)).queued).toBe(1);
    // No time at all: nothing is claimed.
    expect((await tick(120, () => 0)).queued).toBe(0);
    expect((await tick(121)).queued).toBe(1);
    expect(ids()).toEqual(tenants);
  });

  it('leaves out a tenant whose account is not open, as the queue does, and finds it once it is', async () => {
    const tenants = [];
    for (let i = 0; i < 4; i++) tenants.push((await createTestTenant()).tenantId);
    const [paying, late, restricted, shut] = tenants as [string, string, string, string];
    await addTotals(tenants);
    await unpaid([late], 3);
    await unpaid([restricted], 20);
    await unpaid([shut], 40);
    const { ids, tick } = pass(tenants);
    expect(await tick(0)).toEqual({ queued: 2, failed: 0 });
    expect(ids().sort()).toEqual([paying, late].sort());
    expect((await tick(HOUR)).queued).toBe(2);
    await unpaid([restricted, shut], null);
    expect((await tick(2 * HOUR)).queued).toBe(4);
    expect(ids().slice(4).sort()).toEqual([...tenants].sort());
  });

  it('gives the page to the tenants behind those that are left out', async () => {
    const tenants = await manyTenants(402);
    try {
      await addTotals(tenants);
      await unpaid(tenants.slice(0, 201), 40);
      const { ids, tick } = pass(tenants);
      expect((await tick(0)).queued).toBe(200);
      expect((await tick(60)).queued).toBe(1);
      expect((await tick(120)).queued).toBe(0);
      expect(ids()).toEqual(tenants.slice(201));
    } finally {
      await remove(tenants);
    }
  });

  it('gets on when the time runs out among those that are left out', async () => {
    const tenants = [];
    for (let i = 0; i < 3; i++) tenants.push((await createTestTenant()).tenantId);
    tenants.sort();
    await addTotals(tenants);
    await unpaid(tenants.slice(0, 2), 40);
    const { ids, tick } = pass(tenants);
    const left = [1, 0];
    expect((await tick(0, () => left.shift() ?? 0)).queued).toBe(0);
    const short = [1, 0];
    expect((await tick(60, () => short.shift() ?? 0)).queued).toBe(0);
    const last = [1, 0];
    expect((await tick(120, () => last.shift() ?? 0)).queued).toBe(1);
    expect(ids()).toEqual(tenants.slice(2));
  });

  it('sends a page again whose process died before it moved the position', async () => {
    const { tenantId } = await createTestTenant();
    await addTotals([tenantId]);
    const { tick } = pass([tenantId]);
    const dying: QueueResultsDeps['db'] = {
      query: (text, params) =>
        text.includes('platform.tenants')
          ? Promise.reject(new Error('killed'))
          : withConn('admin', 'platform', (c) => c.query(text, params)),
    };
    await expect(tick(0, PLENTY, { db: dying })).rejects.toThrow('killed');
    expect((await tick(30)).queued).toBe(0);
    expect((await tick(60)).queued).toBe(1);
  });

  it('passes over a tenant whose database cannot be reached, and says so by a code', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenants = [(await createTestTenant()).tenantId, (await createTestTenant()).tenantId];
    await addTotals(tenants);
    const { ids, tick } = pass(tenants);
    const queue = vi.fn(async () => {
      throw Object.assign(new Error('a text'), { code: 'ECONNREFUSED' });
    });
    expect(await tick(0, PLENTY, { queue })).toEqual({ queued: 0, failed: 2 });
    expect(queue).toHaveBeenCalledTimes(1);
    expect(error.mock.calls).toEqual([['automations.results: not queued ECONNREFUSED']]);
    expect((await tick(60)).queued).toBe(0);
    expect((await tick(HOUR)).queued).toBe(2);
    expect(ids()).toHaveLength(2);
  });

  it('waits 5 seconds for a database that hangs, not longer, and once for all its tenants', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenants = [(await createTestTenant()).tenantId, (await createTestTenant()).tenantId];
    await addTotals(tenants);
    const { tick } = pass(tenants);
    const asked: string[] = [];
    const queue = (id: string) => {
      asked.push(id);
      return new Promise<boolean>(() => {});
    };
    const started = performance.now();
    expect(await tick(0, PLENTY, { queue })).toEqual({ queued: 0, failed: 2 });
    expect(performance.now() - started).toBeGreaterThan(4_900);
    expect(asked).toHaveLength(1);
    expect(error.mock.calls).toEqual([['automations.results: not queued no_answer']]);
  }, 20_000);

  it('goes on with the others of the database when one tenant is gone or being moved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenants = [(await createTestTenant()).tenantId, (await createTestTenant()).tenantId];
    tenants.sort();
    const [gone, other] = tenants as [string, string];
    await addTotals(tenants);
    const queued: string[] = [];
    const { tick } = pass(tenants, {
      queue: async (id) => {
        if (id === gone) throw new TenantMovingError(id, 'main');
        queued.push(id);
        return true;
      },
    });
    expect(await tick(0)).toEqual({ queued: 1, failed: 1 });
    expect(queued).toEqual([other]);
    expect(error.mock.calls).toEqual([['automations.results: not queued TENANT_MOVING']]);
  });
});

describe('in the fleet tick', () => {
  /** The events of the job in the tenant's outbox. */
  const eventsOf = ({ tenantId, target }: TestTenant) =>
    withConn('migrator', target, async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
      return c.query(
        `select o.id::text as id, o.payload, o.processed_at is not null as processed
           from (select id, tenant_id, topic, payload, processed_at from tenant.outbox_v2
                 union all
                 select id, tenant_id, topic, payload, processed_at from tenant.outbox) o
          where o.tenant_id = $1::uuid and o.topic = 'job.automations.results' order by o.id`,
        [tenantId],
      );
    });
  /** Ticks of the part alone, for one tenant. */
  const ticker = (tenantId: string) => {
    const cursorPrefix = newPrefix();
    const definitions = [build(newKey(), 'A')];
    return async (seconds: number) =>
      (
        await runFleetTick({
          budgetMs: 20_000,
          now: at(seconds),
          cursorPrefix,
          tenantIds: [tenantId],
          parts: [automationsPart({ definitions })],
        })
      ).parts.automations;
  };

  it('the part `automations` queues the job without the login of the queue, once while it waits', async () => {
    const tenant = await createTestTenant();
    const { tenantId } = tenant;
    await addTotals([tenantId]);
    // As on a host: the staff side has no address and no key of `erp_dispatch`.
    for (const name of Object.keys(process.env)) {
      if (name.includes('DISPATCH')) vi.stubEnv(name, undefined);
    }
    const tick = ticker(tenantId);
    expect(await tick(0)).toEqual({
      ran: true,
      units: 2,
      detail: { added: 1, moved: 0, queued: 1 },
    });
    expect(await eventsOf(tenant)).toEqual([
      { id: expect.any(String), payload: {}, processed: false },
    ]);
    // No worker took it: the next pass writes no second one.
    expect(await tick(HOUR)).toEqual({ ran: true, units: 0, detail: { added: 0, moved: 0 } });
    expect(await eventsOf(tenant)).toHaveLength(1);
  });

  it('a dispatcher makes the job of the event, and the next pass queues again once it has ended', async () => {
    const tenant = await createTestTenant();
    const { tenantId } = tenant;
    await addTotals([tenantId]);
    registerAutomationsResultsJob();
    const tick = ticker(tenantId);
    await tick(0);
    const [event] = await eventsOf(tenant);
    const scratch = await scratchQueue();
    try {
      await dispatchOnce(scratch.queue, { tenantIds: [tenantId], workerIds: [] });
      const jobs = await scratch.queue.fetch('bulk', { batchSize: 10 });
      expect(jobs.map((j) => j.data)).toEqual([
        { v: 1, job: 'automations.results', tenantId, ref: event?.id, n: 0 },
      ]);
    } finally {
      await scratch.drop();
    }
    const job = 'automations.results';
    await markEventDone(getTenantDb(tenantId, 'admin'), String(event?.id), job, [job]);
    expect((await tick(HOUR))?.detail).toMatchObject({ queued: 1 });
    expect((await eventsOf(tenant)).map((e) => e.processed)).toEqual([true, false]);
  });
});
