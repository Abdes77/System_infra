// T11DS01: the fleet tick (contract section 3). The budget through a fake `clock` advanced from
// inside fake parts; a part that throws; the daily credits call carrying its `resume` across
// ticks (a fake run); the daily sweep of `isolation_checks` older than 90 days (its own planted
// rows); the cron route's call with `min(left, FLEET_CRON_BUDGET_MS)`; `startFleetTicks` with fake
// timers (a fake tick, no database work). Every tick passes `parts` and the file's own prefix.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAdminApp, fleetCronBudgetMs } from '../../src/app.ts';
import type { runMonthlyCredits } from '../../src/credits/run.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import {
  CREDITS_MIN_LEFT_MS,
  creditsPart,
  FLEET_CRON_BUDGET_MS,
  FLEET_STOP_MARGIN_MS,
  type FleetPart,
  type FleetPartName,
  type FleetTickSummary,
  runFleetTick,
  startFleetTicks,
  sweepPart,
  withFleetTicks,
} from '../../src/fleet/tick.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// The cron route's tests run without the dispatch URL: `dispatchConfigured()` answers false, so
// no drain touches the shared queue (cron.test.ts proves the tick comes after a real drain).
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

const PREFIX = `t11d_tick${newId().replaceAll('-', '').slice(-10)}`;
const DAY = new Date('2026-12-17T03:00:00.000Z');
const planted: string[] = [];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await withConn('admin', 'platform', async (c) => {
    await c.query(`delete from platform.job_cursors where name like $1`, [`${PREFIX}.%`]);
    await c.query(`delete from platform.isolation_checks where id = any($1::uuid[])`, [planted]);
  });
});

/** A fake clock, moved by the parts. */
function fakeClock() {
  let t = 1_000;
  return {
    clock: () => t,
    advance: (ms: number): void => {
      t += ms;
    },
  };
}

/** A part that does units of `unitMs` while at least the margin is left. */
function unitPart(
  name: FleetPartName,
  advance: (ms: number) => void,
  unitMs: number,
  seen: number[] = [],
): FleetPart {
  return {
    name,
    async run(ctx) {
      let units = 0;
      while (ctx.left() >= FLEET_STOP_MARGIN_MS) {
        seen.push(ctx.left());
        advance(unitMs);
        units++;
      }
      return { ran: units > 0, units, detail: { stopped: 'budget' } };
    },
  };
}

describe('the budget', () => {
  it('every part is given the time at which it starts, so its lease covers all of its own work', async () => {
    const { clock, advance } = fakeClock();
    const given: string[] = [];
    const slow: FleetPart = {
      name: 'rules',
      async run(ctx) {
        given.push(ctx.now.toISOString());
        advance(8_000);
        return { ran: true, units: 1 };
      },
    };
    let held: unknown;
    const prefix = `${PREFIX}.starts`;
    const run = vi.fn<typeof runMonthlyCredits>(async (now) => {
      given.push(now.toISOString());
      held = (await readCursor(`${prefix}.credits`))?.until;
      return {
        month: null,
        phase: null,
        computed: 0,
        applied: 0,
        failed: [],
        done: true,
        resume: null,
      };
    });
    await runFleetTick({
      budgetMs: 20_000,
      now: DAY,
      clock,
      cursorPrefix: prefix,
      parts: [slow, creditsPart({ run })],
    });
    expect(given).toEqual(['2026-12-17T03:00:00.000Z', '2026-12-17T03:00:08.000Z']);
    // The 12 seconds left of the tick and a minute, from the start of the part.
    expect(held).toBe('2026-12-17T03:01:20.000Z');
  });

  it('no unit starts with less than 2 seconds left; the tick stops early within one unit', async () => {
    const { clock, advance } = fakeClock();
    const seen: number[] = [];
    const later = vi.fn(async () => ({ ran: true, units: 1 }));
    const summary = await runFleetTick({
      budgetMs: 10_000,
      now: DAY,
      clock,
      cursorPrefix: PREFIX,
      parts: [unitPart('health', advance, 1_500, seen), { name: 'sweep', run: later }],
    });
    expect(seen).toEqual([10_000, 8_500, 7_000, 5_500, 4_000, 2_500]);
    expect(seen.every((left) => left >= FLEET_STOP_MARGIN_MS)).toBe(true);
    expect(summary.parts.health).toMatchObject({ ran: true, units: 6 });
    // 1 second was left: the next part is not started.
    expect(later).not.toHaveBeenCalled();
    expect(summary.parts.sweep).toEqual({ ran: false, units: 0, detail: { stopped: 'budget' } });
    expect(summary.stoppedEarly).toBe(true);
    expect(summary.elapsedMs).toBe(9_000);
    expect(summary.errors).toEqual([]);
  });

  it('runs past its budget by at most the one unit started with the margin left', async () => {
    const { clock, advance } = fakeClock();
    const summary = await runFleetTick({
      budgetMs: 5_000,
      clock,
      cursorPrefix: PREFIX,
      parts: [unitPart('health', advance, 2_900)],
    });
    // Units start at 5000 and 2100 left; the second ends 800 ms past the budget.
    expect(summary.parts.health?.units).toBe(2);
    expect(summary.elapsedMs).toBe(5_800);
    expect(summary.elapsedMs).toBeLessThanOrEqual(5_000 + 2_900);
  });

  it('a tick with no time to spare starts nothing', async () => {
    const run = vi.fn(async () => ({ ran: true, units: 1 }));
    const summary = await runFleetTick({
      budgetMs: FLEET_STOP_MARGIN_MS - 1,
      cursorPrefix: PREFIX,
      parts: [{ name: 'rules', run }],
    });
    expect(run).not.toHaveBeenCalled();
    expect(summary.stoppedEarly).toBe(true);
  });

  it('a part that needs more time checks before it claims: the day is not taken, then run later', async () => {
    const { clock, advance } = fakeClock();
    const run = vi.fn<typeof runMonthlyCredits>(async () => answer(true, null));
    const prefix = `${PREFIX}.short`;
    // 2.5 s are left when credits come: above the margin, below what credits need.
    const summary = await runFleetTick({
      budgetMs: 10_000,
      now: DAY,
      clock,
      cursorPrefix: prefix,
      parts: [
        {
          name: 'rules',
          run: async () => {
            advance(7_500);
            return { ran: true, units: 1 };
          },
        },
        creditsPart({ run }),
      ],
    });
    expect(CREDITS_MIN_LEFT_MS).toBeGreaterThan(2_500);
    expect(run).not.toHaveBeenCalled();
    expect(summary.parts.credits).toEqual({ ran: false, units: 0, detail: { stopped: 'budget' } });
    expect(summary.stoppedEarly).toBe(true);
    // Nothing was claimed: the cursor was never written.
    expect(await readCursor(`${prefix}.credits`)).toBeNull();
    // The next tick has the time and runs the day.
    const next = await runFleetTick({
      budgetMs: 10_000,
      now: DAY,
      cursorPrefix: prefix,
      parts: [creditsPart({ run })],
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(next.parts.credits?.ran).toBe(true);
  });
});

describe('a part that throws', () => {
  it('is reported by its code and the next part still runs', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const next = vi.fn(async () => ({ ran: true, units: 2 }));
    const secret = `tenant ${newId()} is secret`;
    const sent: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@reports.example.test/1');
    vi.stubGlobal('fetch', async (_url: unknown, init?: { body?: unknown }) => {
      sent.push(String(init?.body));
      return new Response(null, { status: 200 });
    });
    const summary = await runFleetTick({
      budgetMs: 10_000,
      cursorPrefix: PREFIX,
      parts: [
        {
          name: 'rules',
          run: async () => {
            throw Object.assign(new Error(secret), { code: 'E_RULE_DOWN' });
          },
        },
        {
          name: 'health',
          run: async () => {
            throw new TypeError(secret);
          },
        },
        { name: 'sweep', run: next },
      ],
    }).finally(async () => {
      await settleReports();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });
    expect(sent.join()).toContain('fleet tick: rules failed');
    expect(sent.join()).toContain('fleet tick: health failed');
    expect(sent.join()).not.toContain(secret);
    expect(summary.errors).toEqual(['rules:E_RULE_DOWN', 'health:TypeError']);
    expect(next).toHaveBeenCalledTimes(1);
    expect(summary.parts.sweep).toEqual({ ran: true, units: 2 });
    expect(summary.parts.rules).toEqual({
      ran: false,
      units: 0,
      detail: { error: 'rules:E_RULE_DOWN' },
    });
    expect(summary.stoppedEarly).toBe(false);
    expect(JSON.stringify(summary)).not.toContain(secret);
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });
});

function answer(done: boolean, resume: string | null) {
  return {
    month: '2026-11',
    phase: 'compute' as const,
    computed: 3,
    applied: 0,
    failed: [],
    done,
    resume,
  };
}

describe('the credits part', () => {
  it('runs once a day, carrying the resume of the day across ticks until done', async () => {
    const prefix = `${PREFIX}.credits1`;
    const answers = [answer(false, 'r1'), answer(false, 'r2'), answer(true, null)];
    const run = vi.fn<typeof runMonthlyCredits>(async () => answers.shift() ?? answer(true, null));
    const tick = (now: Date) =>
      runFleetTick({ budgetMs: 10_000, now, cursorPrefix: prefix, parts: [creditsPart({ run })] });
    const at = (h: number, day = DAY) => new Date(day.getTime() + h * 3_600_000);

    const first = await tick(at(0));
    expect(first.parts.credits).toMatchObject({ ran: true, units: 1 });
    expect(first.stoppedEarly).toBe(true);
    await tick(at(1));
    await tick(at(2));
    expect(run.mock.calls.map((c) => c[1].resume)).toEqual([null, 'r1', 'r2']);
    // The run's budget leaves the margin free.
    for (const [now, options] of run.mock.calls) {
      expect(options.budgetMs).toBeLessThanOrEqual(10_000 - FLEET_STOP_MARGIN_MS);
      expect(options.budgetMs).toBeGreaterThan(0);
      expect(now.getUTCDate()).toBe(17);
    }
    // Done for the day: later ticks of the day do not call it.
    const done = await tick(at(5));
    expect(done.parts.credits).toEqual({ ran: false, units: 0 });
    expect(run).toHaveBeenCalledTimes(3);
    expect(await readCursor(`${prefix}.credits`)).toMatchObject({
      day: '2026-12-17',
      done: true,
      resume: null,
      holder: null,
    });
    // The next day starts afresh.
    await tick(at(24));
    expect(run).toHaveBeenCalledTimes(4);
    expect(run.mock.calls[3]?.[1].resume).toBeNull();
  });

  it('a failed run keeps the resume of the day and is tried again by the next tick', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const prefix = `${PREFIX}.credits2`;
    const run = vi
      .fn<typeof runMonthlyCredits>()
      .mockResolvedValueOnce(answer(false, 'r1'))
      .mockRejectedValueOnce(Object.assign(new Error('stripe down'), { code: 'stripe_failed' }))
      .mockResolvedValueOnce(answer(true, null));
    const tick = () =>
      runFleetTick({
        budgetMs: 10_000,
        now: DAY,
        cursorPrefix: prefix,
        parts: [creditsPart({ run })],
      });
    await tick();
    expect((await tick()).errors).toEqual(['credits:stripe_failed']);
    expect((await tick()).errors).toEqual([]);
    expect(run.mock.calls.map((c) => c[1].resume)).toEqual([null, 'r1', 'r1']);
  });

  it('two ticks at once run the day once', async () => {
    const prefix = `${PREFIX}.credits3`;
    const run = vi.fn<typeof runMonthlyCredits>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return answer(true, null);
    });
    const tick = () =>
      runFleetTick({
        budgetMs: 10_000,
        now: DAY,
        cursorPrefix: prefix,
        parts: [creditsPart({ run })],
      });
    const [a, b] = await Promise.all([tick(), tick()]);
    expect(run).toHaveBeenCalledTimes(1);
    expect([a.parts.credits?.ran, b.parts.credits?.ran].sort()).toEqual([false, true]);
  });
});

describe('the sweep part', () => {
  it('deletes the isolation_checks rows older than 90 days, once a day', async () => {
    const now = new Date();
    const plant = async (daysAgo: number): Promise<string> => {
      const id = newId();
      planted.push(id);
      await withConn('admin', 'platform', (c) =>
        c.query(
          `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
           values ($1::uuid, $2::timestamptz - make_interval(days => $3::int), true, 1, '[]')`,
          [id, now.toISOString(), daysAgo],
        ),
      );
      return id;
    };
    const old = [await plant(91), await plant(400)];
    const young = [await plant(89), await plant(0)];
    const exist = () =>
      withConn('admin', 'platform', (c) =>
        c.query<{ id: string }>(
          `select id::text as id from platform.isolation_checks where id = any($1::uuid[])`,
          [planted],
        ),
      ).then((rows) => rows.map((r) => r.id).sort());
    const prefix = `${PREFIX}.sweep1`;
    const tick = () =>
      runFleetTick({ budgetMs: 10_000, now, cursorPrefix: prefix, parts: [sweepPart()] });
    const first = await tick();
    expect(first.parts.sweep?.ran).toBe(true);
    expect(Number(first.parts.sweep?.detail?.deleted)).toBeGreaterThanOrEqual(old.length);
    expect(await exist()).toEqual([...young].sort());
    // Once a day: the second tick of the day does nothing.
    expect((await tick()).parts.sweep).toEqual({ ran: false, units: 0 });
  });

  describe('and the automation totals (TSI1S07)', () => {
    // The clock stands in 2001, where only this file's key has totals: every test shares the table.
    const now = new Date('2001-01-15T03:00:00.000Z');
    const key = `t${[...newId().replaceAll('-', '')].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join('')}.unit`;
    const plantTotals = (daysAgo: number, count = 1) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.automation_totals
             (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
              touches, mosts, quiet, figures)
           select $1, 1, '00000000-0000-0000-0000-000000000000', 0, gen_random_uuid(),
                  $2::text::date - $3::int, 1, 1, 0, 1, 0, 0, 0, '{}', '{}'
             from generate_series(1, $4::int)`,
          [key, now.toISOString().slice(0, 10), daysAgo, count],
        ),
      );
    const agesLeft = () =>
      withConn('admin', 'platform', (c) =>
        c.query<{ age: number }>(
          `select $2::text::date - day as age from platform.automation_totals
            where key = $1 order by 1`,
          [key, now.toISOString().slice(0, 10)],
        ),
      ).then((rows) => rows.map((r) => r.age));
    afterEach(async () => {
      await withConn('admin', 'platform', (c) =>
        c.query('delete from platform.automation_totals where key = $1', [key]),
      );
    });

    it('deletes those of days more than 180 days back', async () => {
      for (const days of [0, 179, 180, 181, 400]) await plantTotals(days);
      const { parts } = await runFleetTick({
        budgetMs: 10_000,
        now,
        cursorPrefix: `${PREFIX}.sweep2`,
        parts: [sweepPart()],
      });
      expect(parts.sweep).toEqual({ ran: true, units: 1, detail: { deleted: 0, totals: 2 } });
      expect(await agesLeft()).toEqual([0, 179, 180]);
    });

    it('goes on in batches while there is time, always does the first, and says when it stopped', async () => {
      await plantTotals(181, 10);
      const { clock, advance } = fakeClock();
      const statements = vi.fn();
      const run = (day: number, eachMs: number) =>
        withConn('admin', 'platform', (c) =>
          runFleetTick({
            budgetMs: 5_000,
            now: new Date(now.getTime() + day * 86_400_000),
            clock,
            cursorPrefix: `${PREFIX}.sweep3`,
            parts: [
              sweepPart({
                totalsBatch: 3,
                db: {
                  query: (text, params) => {
                    if (text.includes('automation_totals')) {
                      statements();
                      advance(eachMs);
                    }
                    return c.query(text, params);
                  },
                },
              }),
            ],
          }),
        );
      // 5,000 ms: a batch at 5,000 and one at 3,000 left; at 1,000 none begins.
      const first = await run(0, 2_000);
      expect(statements).toHaveBeenCalledTimes(2);
      expect(first.parts.sweep?.detail).toMatchObject({ totals: 6, stopped: 'budget' });
      expect(first.stoppedEarly).toBe(true);
      expect(await agesLeft()).toHaveLength(4);
      // Short of time after the first batch: that one is done all the same.
      expect((await run(1, 4_000)).parts.sweep?.detail).toMatchObject({ totals: 3 });
      const last = await run(2, 0);
      expect(last.parts.sweep?.detail).toMatchObject({ totals: 1 });
      expect(last.parts.sweep?.detail).not.toHaveProperty('stopped');
      expect(await agesLeft()).toEqual([]);
    });
  });
});

describe('the admin cron route', () => {
  const SECRET = 't11d-cron-secret';
  const SUMMARY: FleetTickSummary = {
    parts: { sweep: { ran: true, units: 1 } },
    stoppedEarly: false,
    elapsedMs: 3,
    errors: [],
  };
  const call = (app: ReturnType<typeof createAdminApp>) =>
    app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET },
      }),
    );

  it('the budget is what is left of the 20 seconds, at most FLEET_CRON_BUDGET_MS', () => {
    expect(FLEET_CRON_BUDGET_MS).toBe(12_000);
    expect(fleetCronBudgetMs(1_000, 1_000)).toBe(12_000);
    expect(fleetCronBudgetMs(1_000, 9_000)).toBe(12_000);
    expect(fleetCronBudgetMs(1_000, 12_000)).toBe(9_000);
    expect(fleetCronBudgetMs(1_000, 30_000)).toBe(0);
  });

  it('runs the tick also without the dispatch URL and answers its summary', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const tick = vi.fn(async (_budgetMs: number) => SUMMARY);
    const started = Date.now();
    const res = await call(
      createAdminApp({
        fleetTick: tick,
        rolloutTick: false,
        lifecycleTick: false,
        staffTasks: false,
        capacityTick: false,
      }),
    );
    const spent = Date.now() - started;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: SUMMARY,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(tick).toHaveBeenCalledTimes(1);
    const budget = tick.mock.calls[0]?.[0] ?? -1;
    expect(budget).toBeLessThanOrEqual(FLEET_CRON_BUDGET_MS);
    expect(budget).toBeGreaterThanOrEqual(Math.min(FLEET_CRON_BUDGET_MS, 20_000 - spent));
  });

  it('with the seam false no tick runs and fleet is null; a failed tick answers null too', async () => {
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
        rolloutTick: false,
        // The real lifecycle tick would run its hourly parts on the shared database (T11FS06).
        lifecycleTick: false,
        staffTasks: false,
        fleetTick: async () => {
          throw new Error('boom');
        },
      }),
    );
    expect(failing.status).toBe(200);
    expect(await failing.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
  });
});

describe('startFleetTicks', () => {
  it('runs one tick at a time every 30 seconds and stops cleanly', async () => {
    vi.useFakeTimers();
    let release: () => void = () => {};
    const tick = vi.fn(
      (_options: { budgetMs: number }) =>
        new Promise<FleetTickSummary>((resolve) => {
          release = () => resolve(SUMMARY_EMPTY);
        }),
    );
    const ticks = startFleetTicks({ tick: tick as unknown as typeof runFleetTick });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(tick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(tick.mock.calls[0]?.[0]).toEqual({ budgetMs: 20_000 });
    // Still running: no second tick, however long it takes.
    await vi.advanceTimersByTimeAsync(90_000);
    expect(tick).toHaveBeenCalledTimes(1);
    release();
    // It took longer than 30 seconds: the next one starts at once.
    await vi.advanceTimersByTimeAsync(0);
    expect(tick).toHaveBeenCalledTimes(2);
    // A tick of 10 seconds: the next one 30 seconds after its start.
    await vi.advanceTimersByTimeAsync(10_000);
    release();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(tick).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(tick).toHaveBeenCalledTimes(3);
    // stop() waits for the running tick, then nothing more runs.
    let stopped = false;
    const stopping = ticks.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    release();
    await stopping;
    expect(stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(3);
    await ticks.stop();
  });

  it('a tick that rejects does not end the ticks', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const tick = vi.fn(async () => {
      throw new Error('down');
    });
    const ticks = startFleetTicks({ everyMs: 1_000, tick });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(tick.mock.calls.length).toBeGreaterThanOrEqual(2);
    await ticks.stop();
    const calls = tick.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(tick).toHaveBeenCalledTimes(calls);
  });
});

describe('the combined stop handle of the staff worker', () => {
  it('stops the worker before anything is awaited, the ticks beside it, and waits for both', async () => {
    const order: string[] = [];
    let endTick: () => void = () => {};
    let endWorker: () => void = () => {};
    const worker = {
      id: 'w1',
      stop: vi.fn(() => {
        order.push('worker');
        return new Promise<void>((resolve) => {
          endWorker = resolve;
        });
      }),
    };
    const ticks = {
      stop: vi.fn(() => {
        order.push('ticks');
        return new Promise<void>((resolve) => {
          endTick = resolve;
        });
      }),
    };
    const handle = withFleetTicks(worker, ticks);
    expect(handle.id).toBe('w1');
    let done = false;
    const stopping = handle.stop().then(() => {
      done = true;
    });
    // Both were asked at once, the worker first, while the running tick has not ended.
    expect(order).toEqual(['worker', 'ticks']);
    endTick();
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    endWorker();
    await stopping;
    expect(done).toBe(true);
  });

  it('without ticks (FLEET_TICKS=off) stops the worker; a failed stop is passed on', async () => {
    const worker = { id: 'w2', stop: vi.fn(async () => {}) };
    await withFleetTicks(worker, null).stop();
    expect(worker.stop).toHaveBeenCalledTimes(1);
    const failing = { id: 'w3', stop: vi.fn(async () => Promise.reject(new Error('closing'))) };
    const ticks = { stop: vi.fn(async () => {}) };
    await expect(withFleetTicks(failing, ticks).stop()).rejects.toThrow('closing');
    expect(ticks.stop).toHaveBeenCalledTimes(1);
  });
});

const SUMMARY_EMPTY: FleetTickSummary = {
  parts: {},
  stoppedEarly: false,
  elapsedMs: 0,
  errors: [],
};
