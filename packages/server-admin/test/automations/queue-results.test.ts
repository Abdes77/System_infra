// The hourly pass that queues `automations.results` (TSI1S07): which tenants, how many a minute,
// that none is queued twice within the hour and none is missed. The clock is the test's; every case
// has its own cursor and tenants, and a stand-in for the queue.
import { newId } from '@erp/db/id';
import type { QueueJobData, SendJobOptions } from '@erp/db/queue';
import { createTestTenant, scratchQueue, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { automationsPart } from '../../src/automations/part.ts';
import { type QueueResultsDeps, queueResults } from '../../src/automations/queue-results.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { build, newKey } from './support.ts';

const configured = vi.hoisted(() => ({ dispatch: true }));
vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return { ...real, dispatchConfigured: () => configured.dispatch };
});
afterEach(() => {
  configured.dispatch = true;
  vi.restoreAllMocks();
});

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
  const sent: { queue: string; data: QueueJobData }[] = [];
  const cursorPrefix = newPrefix();
  const queueOf: QueueResultsDeps['queueOf'] = async () => ({
    send: async (queue: string, data: QueueJobData, _options?: SendJobOptions) => {
      sent.push({ queue, data });
      return newId();
    },
  });
  return {
    sent,
    ids: () => sent.map((s) => s.data.tenantId),
    tick: (seconds: number, left: () => number = PLENTY, over: QueueResultsDeps = {}) =>
      queueResults({ now: at(seconds), cursorPrefix, tenantIds }, left, {
        queueOf,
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
    const { sent, ids, tick } = pass([...tenants, closed]);
    expect(await tick(0)).toEqual({ queued: 1, failed: 0 });
    expect(sent).toEqual([
      {
        queue: 'bulk',
        data: { v: 1, job: 'automations.results', tenantId: due, ref: null, n: 0 },
      },
    ]);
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

  it('passes over a tenant whose queue cannot be reached, and says so by a code', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenants = [(await createTestTenant()).tenantId, (await createTestTenant()).tenantId];
    await addTotals(tenants);
    const { ids, tick } = pass(tenants);
    const queueOf = vi.fn(async () => {
      throw Object.assign(new Error('a text'), { code: 'ECONNREFUSED' });
    });
    expect(await tick(0, PLENTY, { queueOf })).toEqual({ queued: 0, failed: 2 });
    expect(queueOf).toHaveBeenCalledTimes(1);
    expect(error.mock.calls).toEqual([['automations.results: not queued ECONNREFUSED']]);
    expect((await tick(60)).queued).toBe(0);
    expect((await tick(HOUR)).queued).toBe(2);
    expect(ids()).toHaveLength(2);
  });

  it('touches each database that got a job once, so that a sleeping one wakes, and no other', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenants = [];
    for (let i = 0; i < 4; i++) tenants.push((await createTestTenant()).tenantId);
    const [one, two, refused] = tenants as [string, string, string, string];
    const [awake, broken] = [`d${newId()}`, `d${newId()}`];
    // Which database a tenant has is read from the platform; here two of the four are moved.
    const db: QueueResultsDeps['db'] = {
      query: async (text, params) => {
        const rows = await withConn('admin', 'platform', (c) => c.query(text, params));
        const of: Record<string, string> = { [one]: awake, [two]: awake, [refused]: broken };
        return rows.map((r) =>
          'database_id' in r ? { ...r, database_id: of[String(r.id)] ?? r.database_id } : r,
        ) as never;
      },
    };
    await addTotals([one, two, refused]);
    const events: string[] = [];
    const { tick } = pass(tenants, {
      db,
      queueOf: async (id) => ({
        send: async () => {
          if (id === broken) throw Object.assign(new Error('a text'), { code: 'ECONNREFUSED' });
          events.push(`sent ${id}`);
          return newId();
        },
      }),
      touch: async (id) => {
        events.push(`touched ${id}`);
      },
    });
    expect(await tick(0)).toEqual({ queued: 2, failed: 1 });
    expect(events).toEqual([`sent ${awake}`, `sent ${awake}`, `touched ${awake}`]);
  });

  it('does nothing without the dispatch URL', async () => {
    const { tenantId } = await createTestTenant();
    await addTotals([tenantId]);
    const { tick } = pass([tenantId]);
    configured.dispatch = false;
    expect(await tick(0)).toEqual({ queued: 0, failed: 0 });
    configured.dispatch = true;
    expect((await tick(1)).queued).toBe(1);
  });
});

describe('in the fleet tick', () => {
  it('the part `automations` puts the job in the queue of the tenant once, however often it is sent', async () => {
    const { tenantId } = await createTestTenant();
    await addTotals([tenantId]);
    const scratch = await scratchQueue();
    try {
      const tick = (seconds: number) =>
        runFleetTick({
          budgetMs: 20_000,
          now: at(seconds),
          cursorPrefix,
          tenantIds: [tenantId],
          parts: [
            automationsPart({
              definitions: [build(newKey(), 'A')],
              queueOf: async () => scratch.queue,
            }),
          ],
        });
      const cursorPrefix = newPrefix();
      expect((await tick(0)).parts.automations).toEqual({
        ran: true,
        units: 2,
        detail: { added: 1, moved: 0, queued: 1 },
      });
      await tick(HOUR);
      const jobs = await scratch.queue.fetch('bulk', { batchSize: 10 });
      expect(jobs.map((j) => j.data)).toEqual([
        { v: 1, job: 'automations.results', tenantId, ref: null, n: 0 },
      ]);
    } finally {
      await scratch.drop();
    }
  });
});
