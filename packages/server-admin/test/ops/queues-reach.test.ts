// What came with main's change of the queue for staff (TS6BS14c: read by functions on the pool of the staff
// side, no login of the queue) and with the results pass that queues its job as an event: both open a
// tenant database, so they go by the reach (track T12H, merge of main 4321c84b0). Two databases, `b` in
// state B. On a host without the addresses of `erp_ops` it is not reached: the alert rules of the queues
// say nothing of it and leave their interval to a host that reaches it, and the results pass goes past
// its tenants; each names it. With the addresses all is asked as `erp_ops`. The gate of a wave, which waits
// then: ../rollouts/waves.test.ts.

import { withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetAsked, openedAs } from '../../../db/test/ops-role/pools.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { queueResults } from '../../src/automations/queue-results.ts';
import { JOBS_FAILING_RULE, rulesPart, WORKER_DOWN_RULE } from '../../src/fleet/alert-rules.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { jobsQueueOf } from '../../src/procedures/jobs.ts';

vi.mock('postgres', async (original) =>
  (await import('../../../db/test/ops-role/pools.ts')).recorded(await original()),
);

let world: World;
const tenants: Record<'main' | 'b', string> = { main: '', b: '' };
const PREFIX = `queues_${newId().slice(-10)}`;
const NOW = new Date();

beforeAll(async () => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  world = await makeWorld('B');
  for (const id of ['main', 'b'] as const) {
    tenants[id] = (await createTestTenant({ database: id })).tenantId;
    // A worker that was seen in the last day and not in the last minutes, and 15 open failures.
    await world.owner(
      id,
      `insert into jobs.workers (id, kind, queues, started_at, seen_at)
       values ($1::uuid, 'worker', '{}', now() - interval '2 hours', now() - interval '1 hour')`,
      [newId()],
    );
    await world.owner(
      id,
      `insert into jobs.failures (id, queue, job, tenant_id, attempts, code, message)
       select gen_random_uuid(), 'bulk', 'test.queues', $1::uuid, 5, 'timeout', 'it failed'
         from generate_series(1, 15)`,
      [tenants[id]],
    );
    await world.owner(
      'main',
      `insert into platform.automation_totals
         (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
          touches, mosts, quiet, figures, due_at)
       values ('test.queues', 1, $1::uuid, 1, $2::uuid, current_date, 1, 1, 1, 1, 0, 0, 0, '{}',
               '{}', now() - interval '1 hour')`,
      [newId(), tenants[id]],
    );
  }
}, WORLD_MS);
beforeEach(() => forgetAsked());
afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

/** The context of a rule, and what it is told. */
function told() {
  const leftOut: string[] = [];
  const notReached: string[] = [];
  return {
    leftOut,
    notReached,
    ctx: {
      now: NOW,
      databaseIds: ['main', 'b'],
      leftOut: (id: string) => void leftOut.push(id),
      notReached: (id: string) => void notReached.push(id),
    },
  };
}
const down = (databaseId: string) => ({
  key: `worker_down:${databaseId}:worker`,
  subjectId: databaseId,
  params: { databaseId, kind: 'worker' },
});
const slotOf = async (code: string) =>
  (
    await world.owner(
      'main',
      'select cursor::text as c from platform.job_cursors where name = $1',
      [`${PREFIX}.rule.${code}`],
    )
  )[0]?.c;
/** The rule in the fleet tick of this process. */
const tick = () =>
  runFleetTick({
    budgetMs: 60_000,
    now: NOW,
    cursorPrefix: PREFIX,
    parts: [
      rulesPart([WORKER_DOWN_RULE], {
        databaseIds: ['main', 'b'],
        alert: { env: {} },
      }),
    ],
  });

describe('a host that does not reach the second database', () => {
  it('worker_down says nothing of it, and its open alerts stay', async () => {
    world.host(false);
    const { ctx, leftOut, notReached } = told();
    expect(await WORKER_DOWN_RULE.evaluate(ctx)).toEqual([down('main')]);
    expect([leftOut, notReached]).toEqual([['b'], ['b']]);
    expect(await openedAs('tenant')).not.toContain(`${world.names.b} erp_ops`);
  });

  it('jobs_failing does not take a part of the databases for all: it ends no open alert', async () => {
    world.host(false);
    const { ctx, leftOut } = told();
    await expect(JOBS_FAILING_RULE.evaluate(ctx)).rejects.toThrow('not every database');
    expect(leftOut).toEqual(['b']);
  });

  it('the interval of the rule stays due, and a host that reaches both takes it', async () => {
    world.host(false);
    const summary = await tick();
    expect(summary.errors).toEqual([]);
    expect(summary.unreached).toEqual(['b']);
    expect(JSON.parse(String(await slotOf('worker_down')))).toEqual({
      slot: '',
    });
    world.host(true);
    const other = await tick();
    expect(other).not.toHaveProperty('unreached');
    expect(other.parts.rules).toMatchObject({ ran: true, units: 1 });
    const open = await world.owner(
      'main',
      `select subject_id from platform.alerts
        where rule = 'worker_down' and resolved_at is null order by 1`,
    );
    expect(open.map((row) => row.subject_id)).toEqual(['b', 'main']);
    // Done for this interval.
    expect((await tick()).parts.rules).toMatchObject({ ran: false });
  });

  it('the results pass goes past its tenants and names it', async () => {
    world.host(false);
    const left: string[] = [];
    const ctx = {
      now: NOW,
      cursorPrefix: `${PREFIX}_off`,
      tenantIds: Object.values(tenants),
      leftOut: (id: string) => void left.push(id),
    };
    expect(await withTickReach(() => queueResults(ctx, () => 10_000))).toEqual({
      queued: 1,
      failed: 1,
    });
    expect(left).toEqual(['b']);
  });
});

describe('a host with the addresses of erp_ops', () => {
  it('asks the queues of both databases as erp_ops alone', async () => {
    world.host(true);
    forgetAsked();
    const { ctx, leftOut } = told();
    expect(await WORKER_DOWN_RULE.evaluate(ctx)).toEqual([down('main'), down('b')]);
    expect(await JOBS_FAILING_RULE.evaluate(ctx)).toEqual([
      { key: 'jobs_failing', subjectId: null, params: { open: 30 } },
    ]);
    expect(leftOut).toEqual([]);
    expect((await (await jobsQueueOf('b')).stats()).openFailures).toBe(15);
    expect(await openedAs('tenant')).toEqual(
      [`${world.names.b} erp_ops`, `${world.names.main} erp_ops`].sort(),
    );
  });

  it('queues the results job in the second database, by the reach', async () => {
    world.host(true);
    const ctx = {
      now: NOW,
      cursorPrefix: `${PREFIX}_on`,
      tenantIds: [tenants.b],
    };
    expect(await withTickReach(() => queueResults(ctx, () => 10_000))).toEqual({
      queued: 1,
      failed: 0,
    });
    const due = await world.owner(
      'b',
      `select o.topic from tenant.outbox_v2 o where o.tenant_id = $1::uuid
       union all select o.topic from tenant.outbox o where o.tenant_id = $1::uuid`,
      [tenants.b],
      tenants.b,
    );
    expect(due.map((row) => row.topic)).toContain('job.automations.results');
  });
});
