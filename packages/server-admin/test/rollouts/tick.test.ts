// T11ES01b (autobuild/steps/T11E-contract.md sections 5 and 9, design part 11 2.9): the rollout
// tick's frame, lease and planning; the admin cron route's `rolloutTick`; `startFleetTicks` with a
// second loop and the widened `withFleetTicks`. One set of this file's own templates (made and
// published through the template store) and three tenants pinned to them, made once; every tick
// passes `rolloutIds` and the file's own `cursorPrefix`, every rollout is restricted to the file's
// tenants with the selector `tenantIds`. Time decisions through the injected `now` and `clock`;
// fake timers only around the loops, which do no database work. Everything written is deleted.
import type { DraftOp } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAdminApp, rolloutCronBudgetMs } from '../../src/app.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import {
  createRollout,
  leaseRollout,
  planRolloutPage,
  ROLLOUT_CRON_BUDGET_MS,
  ROLLOUT_MIN_LEFT_MS,
  ROLLOUT_WORKER_BUDGET_MS,
  ROLLOUT_WORKER_EVERY_MS,
  type RolloutTickOptions,
  type RolloutTickSummary,
  releaseRollout,
  runRolloutTick,
} from '../../src/fleet/rollouts/index.ts';
import {
  FLEET_STOP_MARGIN_MS,
  type FleetTickSummary,
  startFleetTicks,
  withFleetTicks,
} from '../../src/fleet/tick.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';
import { addRolloutStaff } from './staff.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// The cron route's tests run without the dispatch URL: `dispatchConfigured()` answers false, so
// no drain touches the shared queue.
vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return { ...real, dispatchConfigured: () => false };
});

// Nor does any part or gate of this file ask a queue: the staff process reads them without that URL
// since TS6BS14c.
beforeAll(() => {
  setJobsQueueOpener(async () => {
    throw new Error('no queue is asked in this file');
  });
});
afterAll(() => {
  setJobsQueueOpener(null);
});

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_tick_${SUFFIX}`;
const NOW = new Date('2026-12-18T10:00:00.000Z');
const staff = { userId: null, staffId: newId(), requestId: 't11e-tick-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
let otherTemplateId = '';
/** Three tenants on version 1 of `templateId`. */
const tenants: string[] = [];

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    const made = await createTemplate(conn, staff, { key: `t11e_tick_${SUFFIX}`, name: 'Tick' });
    templateId = made.id;
    const type = newId();
    await saveTemplateDraft(conn, staff, templateId, [
      add(type, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [
      add(newId(), 'field', 'code', {
        typeId: type,
        name: { en: 'Code' },
        type: 'text',
        order: 10,
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    const other = await createTemplate(conn, staff, { key: `t11e_tko_${SUFFIX}`, name: 'Other' });
    otherTemplateId = other.id;
    await saveTemplateDraft(conn, staff, otherTemplateId, [
      add(newId(), 'record_type', 'other', {
        name: { en: 'Other' },
        pluralName: { en: 'Others' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, otherTemplateId);
  });
  for (let i = 0; i < 3; i++) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    await commitVersion(getTenantDb(tenantId), staff, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
}, 30_000);

afterAll(async () => {
  await platform(
    `delete from platform.rollout_targets
      where rollout_id in (select id from platform.rollouts where template_id = any($1::uuid[]))`,
    [[templateId, otherTemplateId]],
  );
  await platform('delete from platform.rollouts where template_id = any($1::uuid[])', [
    [templateId, otherTemplateId],
  ]);
  await platform(`delete from platform.job_cursors where name like $1`, [`${PREFIX}%`]);
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A rollout of version 2 (or of the other template) restricted to the file's tenants. */
const create = async (template = templateId, version = 2) =>
  (await createRollout({ templateId: template, version, selector: { tenantIds: tenants } }, staff))
    .id;
const cancel = (id: string) =>
  platform(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [id]);
const tick = (id: string | string[], opts: Partial<RolloutTickOptions> = {}) =>
  runRolloutTick({
    budgetMs: 60_000,
    now: NOW,
    clock: () => 0,
    cursorPrefix: PREFIX,
    rolloutIds: Array.isArray(id) ? id : [id],
    ...opts,
  });
const leaseOf = async (id: string) =>
  (
    await platform<{ lease_until: Date | null; holder: string | null; state: string }>(
      `select lease_until, cursor ->> 'holder' as holder, state
         from platform.rollouts where id = $1::uuid`,
      [id],
    )
  )[0];
const targets = (id: string) =>
  platform<{ tenant_id: string; state: string; wave: number | null }>(
    `select tenant_id::text as tenant_id, state, wave
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );

describe('the rollout lease', () => {
  it('a rollout leased by another holder is skipped, never waited for; only the holder releases it', async () => {
    const id = await create();
    const other = newId();
    const until = new Date(NOW.getTime() + 60_000);
    await platform(
      `update platform.rollouts
          set lease_until = $2::timestamptz, cursor = jsonb_set(cursor, '{holder}', to_jsonb($3::text))
        where id = $1::uuid`,
      [id, until.toISOString(), other],
    );
    const started = Date.now();
    const skipped = await tick(id);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(skipped).toMatchObject({ rollouts: {}, stoppedEarly: false, errors: [] });
    expect(await targets(id)).toEqual([]);
    // Another holder releases nothing.
    expect(await releaseRollout(id, newId())).toBeNull();
    expect(await leaseOf(id)).toEqual({ lease_until: until, holder: other, state: 'planning' });
    // The holder does.
    expect(await releaseRollout(id, other)).toBe('planning');
    expect(await leaseOf(id)).toEqual({ lease_until: null, holder: null, state: 'planning' });
    await cancel(id);
  });

  it('a lease past its time is taken over; the old holder then moves and releases nothing', async () => {
    const id = await create();
    const old = newId();
    const opts = { now: NOW, leaseMs: 1_000, states: ['planning' as const] };
    expect(await leaseRollout(id, old, opts)).toEqual({ id, state: 'planning' });
    // Held: a second lease at the same time is refused.
    expect(await leaseRollout(id, newId(), opts)).toBeNull();
    const later = new Date(NOW.getTime() + 2_000);
    const next = newId();
    expect(await leaseRollout(id, next, { ...opts, now: later })).toEqual({
      id,
      state: 'planning',
    });
    const page = { now: later, left: () => 10_000 };
    expect(await planRolloutPage(id, { ...page, holder: old })).toEqual({
      planned: 0,
      blocked: 0,
      skipped: 0,
      finished: false,
    });
    expect(await releaseRollout(id, old)).toBeNull();
    expect(await targets(id)).toEqual([]);
    expect((await leaseOf(id))?.holder).toBe(next);
    expect(await releaseRollout(id, next)).toBe('planning');

    // The tick takes over a lease past its time and plans the rollout to the end.
    await platform(
      `update platform.rollouts
          set lease_until = $2::timestamptz, cursor = jsonb_set(cursor, '{holder}', to_jsonb($3::text))
        where id = $1::uuid`,
      [id, new Date(NOW.getTime() - 1_000).toISOString(), old],
    );
    const summary = await tick(id);
    expect(summary).toMatchObject({ stoppedEarly: false, errors: [] });
    expect(summary.rollouts).toEqual({
      [id]: { state: 'ready', planned: 3, applied: 0, failed: 0 },
    });
    expect((await targets(id)).map((t) => [t.tenant_id, t.state, t.wave])).toEqual(
      [...tenants].sort().map((t) => [t, 'planned', 1]),
    );
    // Released by its holder.
    expect(await leaseOf(id)).toEqual({ lease_until: null, holder: null, state: 'ready' });
    await cancel(id);
  });
});

describe('the rollout tick', () => {
  it('no unit starts with less than ROLLOUT_MIN_LEFT_MS; a planning rollout reaches ready over several ticks', async () => {
    expect(ROLLOUT_MIN_LEFT_MS).toBe(5_000);
    const id = await create();
    const short = await tick(id, { budgetMs: ROLLOUT_MIN_LEFT_MS - 1 });
    expect(short).toMatchObject({ rollouts: {}, stoppedEarly: true, errors: [] });
    expect(await leaseOf(id)).toEqual({ lease_until: null, holder: null, state: 'planning' });
    expect(await targets(id)).toEqual([]);

    // A clock that moves 1.5 s at each reading: each tick has time for a page that starts only a
    // few candidates, and stops before the next page.
    const stepping = () => {
      let reads = 0;
      return () => reads++ * 1_500;
    };
    const summaries: RolloutTickSummary[] = [];
    for (let i = 0; i < 10; i++) {
      const s = await tick(id, { budgetMs: 8_000, clock: stepping() });
      summaries.push(s);
      expect(s.errors).toEqual([]);
      expect(await leaseOf(id)).toMatchObject({ lease_until: null, holder: null });
      if (s.rollouts[id]?.state !== 'planning') break;
      expect(s.stoppedEarly).toBe(true);
    }
    expect(summaries.length).toBeGreaterThan(1);
    expect(summaries[0]?.rollouts[id]).toMatchObject({ state: 'planning' });
    expect(summaries[0]?.rollouts[id]?.planned).toBeGreaterThan(0);
    expect(summaries[0]?.rollouts[id]?.planned).toBeLessThan(tenants.length);
    expect(summaries.at(-1)?.rollouts[id]?.state).toBe('ready');
    expect(summaries.reduce((n, s) => n + (s.rollouts[id]?.planned ?? 0), 0)).toBe(tenants.length);
    expect((await targets(id)).map((t) => t.state)).toEqual(['planned', 'planned', 'planned']);
    await cancel(id);
  });

  it('a throwing unit gives a code and releases the lease; the tick goes on with the next rollout', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = await create();
    // A selector no planning page can read: the candidate query fails on the cast.
    await platform(
      `update platform.rollouts set selector = '{"tenantIds": ["not-a-uuid"]}' where id = $1::uuid`,
      [broken],
    );
    const next = await create(otherTemplateId, 1);
    // What is sent names the unit and the kind of the error, never its words: the database quotes the value.
    const sent: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@reports.example.test/1');
    vi.stubGlobal('fetch', async (_url: unknown, init?: { body?: unknown }) => {
      sent.push(String(init?.body));
      return new Response(null, { status: 200 });
    });
    const summary = await tick([broken, next]).finally(async () => {
      await settleReports();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('rollout tick: plan failed');
    expect(sent[0]).not.toMatch(/not-a-uuid|invalid input/);
    expect(summary.errors).toEqual(['plan:PostgresError']);
    expect(summary.stoppedEarly).toBe(false);
    expect(summary.rollouts[broken]).toEqual({
      state: 'planning',
      planned: 0,
      applied: 0,
      failed: 0,
    });
    expect(await leaseOf(broken)).toEqual({ lease_until: null, holder: null, state: 'planning' });
    // No tenant pins the other template at a lower version: nothing planned, the rollout is empty.
    expect(summary.rollouts[next]).toEqual({ state: 'empty', planned: 0, applied: 0, failed: 0 });
    expect(await targets(next)).toEqual([]);
    await cancel(broken);
  });
});

describe('the admin cron route', () => {
  const SECRET = `t11e-cron-${SUFFIX}`;
  const FLEET: FleetTickSummary = { parts: {}, stoppedEarly: false, elapsedMs: 1, errors: [] };
  const ROLLOUTS: RolloutTickSummary = {
    rollouts: { [newId()]: { state: 'ready', planned: 2, applied: 0, failed: 0 } },
    stoppedEarly: false,
    elapsedMs: 4,
    errors: [],
  };
  const call = (app: ReturnType<typeof createAdminApp>) =>
    app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET },
      }),
    );

  it('the budget is what is left of the 20 seconds, at most ROLLOUT_CRON_BUDGET_MS', () => {
    expect(ROLLOUT_CRON_BUDGET_MS).toBe(8_000);
    expect(rolloutCronBudgetMs(1_000, 1_000)).toBe(8_000);
    expect(rolloutCronBudgetMs(1_000, 13_000)).toBe(8_000);
    expect(rolloutCronBudgetMs(1_000, 15_000)).toBe(6_000);
    expect(rolloutCronBudgetMs(1_000, 30_000)).toBe(0);
  });

  it('runs the rollout tick after the fleet tick with its budget and answers its summary', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const order: string[] = [];
    const fleetTick = vi.fn(async (_budgetMs: number) => {
      order.push('fleet');
      return FLEET;
    });
    const rolloutTick = vi.fn(async (_budgetMs: number) => {
      order.push('rollouts');
      return ROLLOUTS;
    });
    const started = Date.now();
    const res = await call(
      createAdminApp({
        fleetTick,
        rolloutTick,
        lifecycleTick: false,
        staffTasks: false,
        capacityTick: false,
      }),
    );
    const spent = Date.now() - started;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: FLEET,
      rollouts: ROLLOUTS,
      reach: expect.any(Object),
    });
    expect(order).toEqual(['fleet', 'rollouts']);
    expect(rolloutTick).toHaveBeenCalledTimes(1);
    const budget = rolloutTick.mock.calls[0]?.[0] ?? -1;
    expect(budget).toBeLessThanOrEqual(ROLLOUT_CRON_BUDGET_MS);
    expect(budget).toBeGreaterThanOrEqual(Math.min(ROLLOUT_CRON_BUDGET_MS, 20_000 - spent));
  });

  it('with the seam false no rollout tick runs and rollouts is null; a failed tick answers null too', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const off = await call(
      createAdminApp({
        fleetTick: false,
        rolloutTick: false,
        lifecycleTick: false,
        staffTasks: false,
        capacityTick: false,
      }),
    );
    expect(await off.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
    const failing = await call(
      createAdminApp({
        capacityTick: false,
        reportError: () => {},
        lifecycleTick: false,
        staffTasks: false,
        fleetTick: async () => FLEET,
        rolloutTick: async () => {
          throw new Error('boom');
        },
      }),
    );
    expect(failing.status).toBe(200);
    expect(await failing.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: FLEET,
      rollouts: null,
      reach: expect.any(Object),
    });
  });
});

describe('the staff worker loops', () => {
  it('startFleetTicks runs a second loop of the rollout tick; one handle stops the worker and both loops', async () => {
    expect(ROLLOUT_WORKER_EVERY_MS).toBe(30_000);
    expect(ROLLOUT_WORKER_BUDGET_MS).toBe(20_000);
    expect(FLEET_STOP_MARGIN_MS).toBeLessThan(ROLLOUT_MIN_LEFT_MS);
    vi.useFakeTimers();
    const fleetTick = vi.fn(async (_options: { budgetMs: number }) => FLEET_EMPTY);
    let endRollouts: () => void = () => {};
    const rolloutTick = vi.fn(
      (_options: { budgetMs: number }) =>
        new Promise<RolloutTickSummary>((resolve) => {
          endRollouts = () => resolve(ROLLOUTS_EMPTY);
        }),
    );
    const loops = [
      startFleetTicks({ tick: fleetTick, everyMs: 10_000, budgetMs: 5_000 }),
      startFleetTicks({
        tick: rolloutTick,
        everyMs: ROLLOUT_WORKER_EVERY_MS,
        budgetMs: ROLLOUT_WORKER_BUDGET_MS,
      }),
    ];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fleetTick).toHaveBeenCalledTimes(3);
    expect(rolloutTick).toHaveBeenCalledTimes(1);
    expect(rolloutTick.mock.calls[0]?.[0]).toEqual({ budgetMs: 20_000 });

    const order: string[] = [];
    const worker = {
      id: 'w-rollouts',
      stop: vi.fn(async () => {
        order.push('worker');
      }),
    };
    const handle = withFleetTicks(worker, loops);
    expect(handle.id).toBe('w-rollouts');
    let done = false;
    const stopping = handle.stop().then(() => {
      done = true;
    });
    expect(order).toEqual(['worker']);
    // The running rollout tick is waited for.
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    endRollouts();
    await stopping;
    expect(done).toBe(true);
    expect(worker.stop).toHaveBeenCalledTimes(1);
    // Neither loop ticks again.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fleetTick).toHaveBeenCalledTimes(3);
    expect(rolloutTick).toHaveBeenCalledTimes(1);
    // An empty list (FLEET_TICKS=off) stops the worker alone.
    const alone = { id: 'w-alone', stop: vi.fn(async () => {}) };
    await withFleetTicks(alone, []).stop();
    expect(alone.stop).toHaveBeenCalledTimes(1);
    // The staff worker's list (merge of T11F): the fleet and the rollout loop, then the lifecycle
    // loop, or null under LIFECYCLE_TICKS=off.
    const stops = [vi.fn(async () => {}), vi.fn(async () => {}), vi.fn(async () => {})];
    const three = stops.map((stop) => ({ stop }));
    await withFleetTicks(alone, three).stop();
    await withFleetTicks(alone, [...three.slice(0, 2), null]).stop();
    expect(stops.map((stop) => stop.mock.calls.length)).toEqual([2, 2, 1]);
    expect(alone.stop).toHaveBeenCalledTimes(3);
  });
});

// T11ES02: the rule slot of the tick (contract sections 4 and 5).
describe('the rule slot', () => {
  it('evaluates rollout_paused once a minute, for the given rollouts only', async () => {
    const id = await create();
    const key = `rollout_paused:${id}`;
    const open = () =>
      platform('select 1 from platform.alerts where key = $1 and resolved_at is null', [key]);
    // A minute after every other tick of this file.
    const minute = new Date('2026-12-18T11:00:00.000Z');
    const at = (seconds: number) => new Date(minute.getTime() + seconds * 1000);
    const deps = { alert: { env: {} } };
    try {
      await platform(
        `update platform.rollouts set state = 'paused', pause_reason = 'errors', current_wave = 1
          where id = $1::uuid`,
        [id],
      );
      // Paused without an applying target: no unit runs, the rule does.
      const first = await tick(id, { now: minute, deps });
      expect(first).toMatchObject({ rollouts: {}, errors: [] });
      expect(await open()).toHaveLength(1);
      expect(await readCursor(`${PREFIX}.rule.rollout_paused`)).toEqual({
        slot: minute.toISOString(),
      });
      await cancel(id);
      // The same minute: the slot is taken, the alert stays as it was.
      await tick(id, { now: at(30), deps });
      expect(await open()).toHaveLength(1);
      // The next minute: evaluated again, the cancelled rollout's alert resolves.
      await tick(id, { now: at(60), deps });
      expect(await open()).toHaveLength(0);
      expect(await readCursor(`${PREFIX}.rule.rollout_paused`)).toEqual({
        slot: at(60).toISOString(),
      });
    } finally {
      await platform('delete from platform.alerts where key = $1', [key]);
    }
  });
});

const FLEET_EMPTY: FleetTickSummary = { parts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };
const ROLLOUTS_EMPTY: RolloutTickSummary = {
  rollouts: {},
  stoppedEarly: false,
  elapsedMs: 0,
  errors: [],
};
