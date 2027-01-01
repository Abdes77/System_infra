// T11FS04: the lifecycle tick (docs/design/part-11.md 2.9 and 4.6). Every operation belongs to a
// fresh tenant id of this file (no foreign key: the history outlives the tenant), every tick is
// limited to them (`tenantIds`), uses this file's cursor prefix and gets its runners and parts
// through the seams; time is the injected `now` and a fake `clock` moved by the runners.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  CleanupOwedError,
  cancelOperation,
  createOperation,
  getOperation,
  type LifecycleError,
  type LifecyclePartContext,
  type LifecycleRunner,
  type Operation,
  type OperationKind,
} from '../../src/lifecycle/operations.ts';
import {
  LIFECYCLE_LEASE_MS,
  LIFECYCLE_MAX_ATTEMPTS,
  LIFECYCLE_STOP_MARGIN_MS,
  LIFECYCLE_WORKER_BUDGET_MS,
  type LifecycleSeams,
  runLifecycleTick,
  runOperationInline,
} from '../../src/lifecycle/tick.ts';

const PREFIX = `t11f_tick${newId().replaceAll('-', '').slice(-10)}`;
const tenants: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [
      tenants,
    ]);
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
  });
});

/** A fresh tenant id of this file. */
function tenant(): string {
  const id = newId();
  tenants.push(id);
  return id;
}

/** A fake clock, moved by the runners and parts. */
function fakeClock() {
  let t = 1_000;
  return {
    clock: () => t,
    advance: (ms: number): void => {
      t += ms;
    },
  };
}

/** A time after the database's `now()`, so an operation created now is due at it. */
const soon = (): Date => new Date(Date.now() + 5_000);
const later = (t: Date, ms: number): Date => new Date(t.getTime() + ms);

/** A gate a runner waits on until the test opens it. */
function gate() {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

const rowOf = async (id: string) =>
  (
    await withConn('admin', 'platform', (c) =>
      c.query<{ cursor: Record<string, unknown>; lease_until: string | null; attempts: number }>(
        'select cursor, lease_until::text as lease_until, attempts from platform.tenant_operations where id = $1',
        [id],
      ),
    )
  )[0];

function seamsOf(
  tenantIds: string[],
  runners: Partial<Record<OperationKind, LifecycleRunner>>,
  more: Partial<LifecycleSeams> = {},
): LifecycleSeams {
  return { cursorPrefix: PREFIX, tenantIds, runners, perTick: [], hourly: {}, ...more };
}

const coded = (code: string) => Object.assign(new Error(`failed ${code}`), { code });

describe('operations', () => {
  it('a second open operation of the same tenant and kind is refused; another kind is not', async () => {
    const t = tenant();
    const first = await createOperation(t, 'export', { reason: 'asked' });
    expect(first).toMatchObject({ tenantId: t, kind: 'export', state: 'queued', reason: 'asked' });
    await expect(createOperation(t, 'export')).rejects.toMatchObject({ code: 'operation_open' });
    await createOperation(t, 'delete');
    // A queued one is cancelled in one statement and frees the slot.
    const cancelled = await cancelOperation(first.id, 'staff');
    expect(cancelled).toMatchObject({ state: 'cancelled', errorCode: 'staff' });
    expect(cancelled.finishedAt).not.toBeNull();
    await expect(cancelOperation(first.id, 'again')).rejects.toMatchObject({
      code: 'not_cancellable',
    });
    await expect(cancelOperation(newId(), 'x')).rejects.toMatchObject({ code: 'not_found' });
    expect((await createOperation(t, 'export')).state).toBe('queued');
  });
});

describe('runLifecycleTick: the operation slice', () => {
  it('an operation is due from the millisecond it was made in, not from the next one', async () => {
    // Several, so that a database time without microseconds by chance hides nothing.
    for (let i = 0; i < 5; i += 1) {
      const t = tenant();
      const op = await createOperation(t, 'export');
      const runner: LifecycleRunner = { run: async () => ({ done: {} }), cleanup: async () => {} };
      const { operation } = await runLifecycleTick({
        budgetMs: 60_000,
        now: new Date(op.notBefore),
        clock: () => 0,
        seams: seamsOf([t], { export: runner }),
      });
      expect(operation, op.notBefore).toEqual({ kind: 'export', outcome: 'done' });
    }
  });

  it("hands the database's time to the slice and to every part: the seam, else the database's own", async () => {
    const t = tenant();
    const seen: number[] = [];
    const runner: LifecycleRunner = {
      async run(_op, ctx) {
        seen.push((await ctx.databaseNow()).getTime());
        return { done: {} };
      },
      cleanup: async () => {},
    };
    const part = async (ctx: LifecyclePartContext) => {
      seen.push((await ctx.databaseNow?.())?.getTime() ?? Number.NaN);
      return { ran: true, units: 0 };
    };
    const tick = async (n: number, more: Partial<LifecycleSeams>) => {
      await createOperation(t, 'export');
      // The tick's own clock is a day ahead.
      const now = later(new Date(), 86_400_000 + n * 3_600_000);
      const seams = seamsOf(
        [t],
        { export: runner },
        { hourly: { asks: part }, perTick: [{ name: 'asks', run: part }], ...more },
      );
      expect((await runLifecycleTick({ budgetMs: 10_000, now, seams })).errors).toEqual({});
      return seen.splice(0);
    };
    const given = new Date('2031-02-03T04:05:06.789Z');
    expect(await tick(0, { databaseNow: async () => given })).toEqual(
      Array(3).fill(given.getTime()),
    );
    const asked = await tick(1, {});
    expect(asked).toHaveLength(3);
    for (const time of asked) expect(Math.abs(time - Date.now())).toBeLessThan(60_000);
  });

  it('two ticks at once on one due operation run it once', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    let calls = 0;
    const runner: LifecycleRunner = {
      async run() {
        calls += 1;
        await new Promise((r) => setTimeout(r, 50));
        return { done: { rows: 1 } };
      },
      cleanup: async () => {},
    };
    const now = soon();
    const seams = seamsOf([t], { export: runner });
    const [a, b] = await Promise.all([
      runLifecycleTick({ budgetMs: 10_000, now, seams }),
      runLifecycleTick({ budgetMs: 10_000, now, seams }),
    ]);
    expect(calls).toBe(1);
    expect([a.operation, b.operation].filter((o) => o !== null)).toEqual([
      { kind: 'export', outcome: 'done' },
    ]);
    expect(await getOperation(op.id)).toMatchObject({ state: 'done', result: { rows: 1 } });
  });

  it('a slice cut off after a checkpoint resumes from it only after the lease ended, with no duplicate output', async () => {
    const t = tenant();
    const op = await createOperation(t, 'delete');
    const out: number[] = [];
    let crashAt: number | null = 2;
    const runner: LifecycleRunner = {
      async run(operation, ctx) {
        let n = typeof operation.cursor.n === 'number' ? operation.cursor.n : 0;
        while (n < 5) {
          n += 1;
          out.push(n);
          await ctx.checkpoint({ n }, { done: n });
          if (crashAt === n) {
            crashAt = null;
            throw coded('crash');
          }
        }
        return { done: { n } };
      },
      cleanup: vi.fn(async () => {}),
    };
    const now = soon();
    const seams = seamsOf([t], { delete: runner });
    const first = await runLifecycleTick({ budgetMs: 10_000, now, seams });
    expect(first.operation).toEqual({ kind: 'delete', outcome: 'retry' });
    expect(first.errors).toEqual({ 'operation.delete:crash': 1 });
    expect(await getOperation(op.id)).toMatchObject({ state: 'running', errorCode: 'crash' });
    expect((await rowOf(op.id))?.cursor).toEqual({ n: 2 });

    // The lease still holds: nothing is claimed.
    const held = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 30_000), seams });
    expect(held.operation).toBeNull();
    expect(out).toEqual([1, 2]);

    // After the lease, the next claim goes on from the last checkpoint.
    const after = later(now, LIFECYCLE_LEASE_MS + 1_000);
    const resumed = await runLifecycleTick({ budgetMs: 10_000, now: after, seams });
    expect(resumed.operation).toEqual({ kind: 'delete', outcome: 'done' });
    expect(out).toEqual([1, 2, 3, 4, 5]);
    expect(await getOperation(op.id)).toMatchObject({
      state: 'done',
      errorCode: null,
      progress: { done: 5 },
      result: { n: 5 },
    });
    expect(runner.cleanup).not.toHaveBeenCalled();
  });

  it('a lost lease stops the holder at its next checkpoint; the new holder finishes, no cleanup', async () => {
    const t = tenant();
    const op = await createOperation(t, 'delete');
    const entered = gate();
    const release = gate();
    const seen: string[] = [];
    let calls = 0;
    const runner: LifecycleRunner = {
      async run(_operation, ctx) {
        calls += 1;
        if (calls === 1) {
          await ctx.checkpoint({ n: 1 }, {});
          entered.open();
          await release.opened;
          try {
            await ctx.checkpoint({ n: 2 }, {});
          } catch (error) {
            seen.push((error as LifecycleError).code);
            throw error;
          }
          seen.push('wrote');
          return { done: { by: 'first' } };
        }
        return { done: { by: 'second' } };
      },
      cleanup: vi.fn(async () => {}),
    };
    const now = soon();
    const seams = seamsOf([t], { delete: runner });
    const first = runLifecycleTick({ budgetMs: 10_000, now, seams });
    await entered.opened;
    const second = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, 2 * LIFECYCLE_LEASE_MS),
      seams,
    });
    expect(second.operation).toEqual({ kind: 'delete', outcome: 'done' });
    release.open();
    const summary = await first;
    expect(seen).toEqual(['lease_lost']);
    expect(summary.operation).toEqual({ kind: 'delete', outcome: 'lease_lost' });
    expect(await getOperation(op.id)).toMatchObject({ state: 'done', result: { by: 'second' } });
    expect(runner.cleanup).not.toHaveBeenCalled();
  });

  it('a cancel stops the holder at its next checkpoint and runs cleanup once', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const entered = gate();
    const release = gate();
    const seen: string[] = [];
    const cleaned: Operation[] = [];
    const runner: LifecycleRunner = {
      async run(_operation, ctx) {
        await ctx.checkpoint({ n: 1 }, {});
        entered.open();
        await release.opened;
        try {
          await ctx.checkpoint({ n: 2 }, {});
        } catch (error) {
          seen.push((error as LifecycleError).code);
          throw error;
        }
        return { more: true };
      },
      async cleanup(operation) {
        cleaned.push(operation);
      },
    };
    const now = soon();
    const seams = seamsOf([t], { export: runner });
    const running = runLifecycleTick({ budgetMs: 10_000, now, seams });
    await entered.opened;
    expect(await cancelOperation(op.id, 'staff_cancelled')).toMatchObject({ state: 'cancelled' });
    release.open();
    const summary = await running;
    expect(seen).toEqual(['cancelled']);
    expect(summary.operation).toEqual({ kind: 'export', outcome: 'cancelled' });
    expect(cleaned.map((o) => [o.id, o.state, o.errorCode])).toEqual([
      [op.id, 'cancelled', 'staff_cancelled'],
    ]);
    // It is not claimed again; cleanup is not called again.
    const next = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, 2 * LIFECYCLE_LEASE_MS),
      seams,
    });
    expect(next.operation).toBeNull();
    expect(cleaned).toHaveLength(1);
    // A running deletion is not cancellable.
    const d = await createOperation(t, 'delete');
    const holdDelete: LifecycleRunner = {
      async run() {
        await expect(cancelOperation(d.id, 'x')).rejects.toMatchObject({
          code: 'not_cancellable',
        });
        return { done: {} };
      },
      cleanup: async () => {},
    };
    const ran = await runLifecycleTick({
      budgetMs: 10_000,
      now,
      seams: seamsOf([t], { delete: holdDelete }),
    });
    expect(ran.operation).toEqual({ kind: 'delete', outcome: 'done' });
  });

  it('a cancel between two slices (lease released) is cleaned up once by the next tick', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const cleanup = vi.fn(async (_operation: Operation) => {});
    const run = vi.fn<LifecycleRunner['run']>(async (_operation, ctx) => {
      await ctx.checkpoint({ n: 1 }, {});
      return { more: true };
    });
    const now = soon();
    const seams = seamsOf([t], { export: { run, cleanup } });
    const first = await runLifecycleTick({ budgetMs: 10_000, now, seams });
    expect(first.operation).toEqual({ kind: 'export', outcome: 'more' });
    expect((await rowOf(op.id))?.lease_until).toBeNull();
    // No holder: nobody sees the cancel at a checkpoint.
    await cancelOperation(op.id, 'staff_cancelled');
    const next = await runLifecycleTick({ budgetMs: 10_000, now, seams });
    expect(next.cleanup).toEqual({ kind: 'export' });
    expect(next.operation).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup.mock.calls[0]?.[0]).toMatchObject({ id: op.id, state: 'cancelled' });
    expect((await rowOf(op.id))?.lease_until).toBeNull();
    const after = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 3_600_000), seams });
    expect(after.cleanup).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    // A queued operation cancelled before it ran owes no cleanup.
    const queued = await createOperation(t, 'export');
    await cancelOperation(queued.id, 'staff_cancelled');
    const idle = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 3_600_000), seams });
    expect(idle.cleanup).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('a cancel of a holder that stopped is cleaned up once its lease ended', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const cleanup = vi.fn(async (_operation: Operation) => {});
    const runner: LifecycleRunner = {
      async run(_operation, ctx) {
        await ctx.checkpoint({ n: 1 }, {});
        throw coded('crash');
      },
      cleanup,
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = soon();
    const seams = seamsOf([t], { export: runner });
    // The slice threw: the operation keeps its lease, like a holder whose process ended.
    expect((await runLifecycleTick({ budgetMs: 10_000, now, seams })).operation).toEqual({
      kind: 'export',
      outcome: 'retry',
    });
    await cancelOperation(op.id, 'staff_cancelled');
    const held = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 30_000), seams });
    expect(held.cleanup).toBeNull();
    expect(cleanup).not.toHaveBeenCalled();
    const ended = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, LIFECYCLE_LEASE_MS + 1_000),
      seams,
    });
    expect(ended.cleanup).toEqual({ kind: 'export' });
    expect(cleanup).toHaveBeenCalledTimes(1);
    const again = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, 3 * LIFECYCLE_LEASE_MS),
      seams,
    });
    expect(again.cleanup).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await getOperation(op.id)).toMatchObject({
      state: 'cancelled',
      errorCode: 'staff_cancelled',
    });
  });

  it(`${LIFECYCLE_MAX_ATTEMPTS} failed attempts end failed with the code and run cleanup once`, async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const cleanup = vi.fn(async (_operation: Operation) => {});
    const runner: LifecycleRunner = {
      async run() {
        throw coded('boom');
      },
      cleanup,
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = soon();
    const seams = seamsOf([t], { export: runner });
    const step = LIFECYCLE_LEASE_MS + 1_000;
    for (let i = 0; i < LIFECYCLE_MAX_ATTEMPTS - 1; i++) {
      const s = await runLifecycleTick({ budgetMs: 10_000, now: later(now, i * step), seams });
      expect(s.operation).toEqual({ kind: 'export', outcome: 'retry' });
    }
    expect(await getOperation(op.id)).toMatchObject({ state: 'running', errorCode: 'boom' });
    expect(cleanup).not.toHaveBeenCalled();
    const last = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, (LIFECYCLE_MAX_ATTEMPTS - 1) * step),
      seams,
    });
    expect(last.operation).toEqual({ kind: 'export', outcome: 'failed' });
    expect(last.errors).toEqual({ 'operation.export:boom': 1 });
    expect(await getOperation(op.id)).toMatchObject({ state: 'failed', errorCode: 'boom' });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup.mock.calls[0]?.[0]).toMatchObject({ id: op.id, state: 'failed' });
    const after = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, LIFECYCLE_MAX_ATTEMPTS * step),
      seams,
    });
    expect(after.operation).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('a cleanup that is still owed comes again until it went through; any other that fails does not', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = tenant();
    const step = LIFECYCLE_LEASE_MS + 1_000;
    for (const [error, times] of [
      [new CleanupOwedError(coded('away')), 3],
      [coded('away'), 1],
    ] as const) {
      const op = await createOperation(t, 'export');
      let left = 2;
      const cleanup = vi.fn(async () => {
        left -= 1;
        if (left >= 0) throw error;
      });
      const seams = seamsOf([t], { export: { run: async () => ({ failed: 'boom' }), cleanup } });
      const now = soon();
      const ticks = [];
      for (let i = 0; i < 5; i += 1) {
        ticks.push(await runLifecycleTick({ budgetMs: 10_000, now: later(now, i * step), seams }));
      }
      expect(cleanup).toHaveBeenCalledTimes(times);
      expect(ticks.map((s) => s.errors['cleanup.export:away'] ?? 0)).toEqual(
        times === 3 ? [1, 1, 0, 0, 0] : [1, 0, 0, 0, 0],
      );
      expect(await getOperation(op.id)).toMatchObject({ state: 'failed', errorCode: 'boom' });
      expect((await rowOf(op.id))?.lease_until).toBeNull();
    }
  });

  it('a cleanup that could not begin, for the platform database gave no answer, comes again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = tenant();
    const op = await createOperation(t, 'export');
    const cleanup = vi.fn(async () => {});
    const real = authDb('admin');
    let blip = false;
    const db: typeof real = {
      ...real,
      query: (async (text: string, params?: readonly unknown[]) => {
        if (blip && /^\s*select/.test(text)) {
          blip = false;
          throw coded('away');
        }
        return real.query(text, params);
      }) as typeof real.query,
    };
    const run = async () => {
      blip = true;
      return { failed: 'boom' };
    };
    const seams = seamsOf([t], { export: { run, cleanup } }, { db });
    const now = soon();
    const first = await runLifecycleTick({ budgetMs: 10_000, now, seams });
    expect(first.operation).toEqual({ kind: 'export', outcome: 'failed' });
    expect(first.errors).toEqual({ 'cleanup.export:away': 1 });
    expect(cleanup).not.toHaveBeenCalled();
    const next = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, LIFECYCLE_LEASE_MS + 1_000),
      seams,
    });
    expect(next.cleanup).toEqual({ kind: 'export' });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect((await rowOf(op.id))?.lease_until).toBeNull();
  });

  it('an operation whose not_before is in the future is not claimed', async () => {
    const t = tenant();
    const now = soon();
    const op = await createOperation(t, 'delete', { notBefore: later(now, 3_600_000) });
    const run = vi.fn(async () => ({ done: {} }));
    const seams = seamsOf([t], { delete: { run, cleanup: async () => {} } });
    expect((await runLifecycleTick({ budgetMs: 10_000, now, seams })).operation).toBeNull();
    expect(run).not.toHaveBeenCalled();
    const due = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 3_601_000), seams });
    expect(due.operation).toEqual({ kind: 'delete', outcome: 'done' });
    expect((await getOperation(op.id))?.state).toBe('done');
  });

  it('the operation with the oldest checkpoint (else creation) is claimed first', async () => {
    const a = tenant();
    const b = tenant();
    const c = tenant();
    const opA = await createOperation(a, 'export');
    const opB = await createOperation(b, 'export');
    const opC = await createOperation(c, 'export');
    const now = soon();
    await withConn('admin', 'platform', async (conn) => {
      await conn.query(
        `update platform.tenant_operations set checkpoint_at = $2::timestamptz where id = $1`,
        [opA.id, later(now, -60_000).toISOString()],
      );
      await conn.query(
        `update platform.tenant_operations set checkpoint_at = $2::timestamptz where id = $1`,
        [opB.id, later(now, -7_200_000).toISOString()],
      );
    });
    const order: string[] = [];
    const runner: LifecycleRunner = {
      async run(operation) {
        order.push(operation.tenantId);
        return { done: {} };
      },
      cleanup: async () => {},
    };
    const seams = seamsOf([a, b, c], { export: runner });
    for (let i = 0; i < 4; i++) await runLifecycleTick({ budgetMs: 10_000, now, seams });
    // B's checkpoint is two hours old, A's a minute; C never checkpointed: its creation is now.
    expect(order).toEqual([b, a, c]);
    expect((await getOperation(opC.id))?.state).toBe('done');
  });

  it('a short tick still begins its first operation, though the share of the parts leaves it little', async () => {
    const t = tenant();
    await createOperation(t, 'export');
    const left: number[] = [];
    const runner: LifecycleRunner = {
      async run(_op, ctx) {
        left.push(ctx.left());
        return { more: true };
      },
      cleanup: async () => {},
    };
    // What the tick needs, and a quarter of it is kept for the parts: less than that for the slice.
    const { operation } = await runLifecycleTick({
      budgetMs: LIFECYCLE_STOP_MARGIN_MS,
      now: soon(),
      clock: () => 0,
      seams: seamsOf([t], { export: runner }),
    });
    expect(operation).toEqual({ kind: 'export', outcome: 'more' });
    expect(left).toEqual([(LIFECYCLE_STOP_MARGIN_MS * 3) / 4]);
  });

  it(`nothing starts with less than ${LIFECYCLE_STOP_MARGIN_MS} ms left`, async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const fake = fakeClock();
    const run = vi.fn(async () => {
      fake.advance(8_500);
      return { done: {} };
    });
    const perTick = vi.fn(async () => ({ ran: true, units: 1 }));
    const hourly = vi.fn(async () => ({ ran: true, units: 1 }));
    const seams = seamsOf(
      [t],
      { export: { run, cleanup: async () => {} } },
      { perTick: [{ name: 'p', run: perTick }], hourly: { h: hourly } },
    );
    const now = soon();
    const none = await runLifecycleTick({
      budgetMs: LIFECYCLE_STOP_MARGIN_MS - 1,
      now,
      clock: fake.clock,
      seams,
    });
    expect(none.stoppedEarly).toBe(true);
    expect(none.operation).toBeNull();
    expect(none.perTick.p).toMatchObject({ ran: false, detail: { stopped: 'budget' } });
    expect(none.hourly.h).toMatchObject({ ran: false, detail: { stopped: 'budget' } });
    expect(run).not.toHaveBeenCalled();
    expect(perTick).not.toHaveBeenCalled();
    expect(hourly).not.toHaveBeenCalled();
    expect((await getOperation(op.id))?.state).toBe('queued');

    // The slice uses 8.5 of 10 seconds: the parts after it do not start.
    const cut = await runLifecycleTick({ budgetMs: 10_000, now, clock: fake.clock, seams });
    expect(cut.operation).toEqual({ kind: 'export', outcome: 'done' });
    expect(cut.stoppedEarly).toBe(true);
    expect(perTick).not.toHaveBeenCalled();
    expect(hourly).not.toHaveBeenCalled();
  });
});

describe('checkpointOn: the position in a transaction of the runner', () => {
  /** One slice of `run`; how it ended, the row after it and how often the runner ran. */
  const slice = async (run: LifecycleRunner['run'], fake: ReturnType<typeof fakeClock>) => {
    const t = tenant();
    const op = await createOperation(t, 'delete');
    let calls = 0;
    const runner: LifecycleRunner = {
      run: (operation, ctx) => {
        calls += 1;
        return run(operation, ctx);
      },
      cleanup: async () => {},
    };
    const state = await runOperationInline(op.id, 60_000, {
      now: soon(),
      clock: fake.clock,
      seams: seamsOf([t], { delete: runner }),
    });
    return { state, row: await rowOf(op.id), calls };
  };
  const inTx = authDb('admin').transaction;

  it('rolled back with it: the holder keeps its lease and goes on from the position before', async () => {
    const fake = fakeClock();
    const ended = await slice(async (_op, ctx) => {
      await ctx.checkpoint({ n: 1 }, {});
      fake.advance(1_000);
      await expect(
        inTx(async (tx) => {
          await ctx.checkpointOn(tx, { n: 2 }, {});
          throw new Error('the decision was no');
        }),
      ).rejects.toThrow('the decision was no');
      fake.advance(1_000);
      await ctx.checkpoint({ n: 3 }, {});
      return { done: {} };
    }, fake);
    expect(ended).toMatchObject({ state: 'done', row: { cursor: { n: 3 } } });
  });

  it('committed and taken over: the next write holds the renewed lease', async () => {
    const fake = fakeClock();
    const ended = await slice(async (_op, ctx) => {
      fake.advance(1_000);
      const kept = await inTx((tx) => ctx.checkpointOn(tx, { n: 1 }, {}));
      kept();
      fake.advance(1_000);
      await ctx.checkpoint({ n: 2 }, {});
      return { done: {} };
    }, fake);
    expect(ended).toMatchObject({ state: 'done', row: { cursor: { n: 2 } } });
  });

  it('rolled back it counts as nothing kept: the inline run does not go round again', async () => {
    const fake = fakeClock();
    const ended = await slice(async (_op, ctx) => {
      fake.advance(1_000);
      await inTx(async (tx) => {
        await ctx.checkpointOn(tx, { n: 1 }, {});
        throw new Error('no');
      }).catch(() => {});
      return { more: true };
    }, fake);
    expect(ended).toMatchObject({ state: 'running', row: { cursor: {} }, calls: 1 });
  });
});

describe('runLifecycleTick: the parts', () => {
  it('per-tick parts run every tick, with the seams', async () => {
    const t = tenant();
    const seen: LifecyclePartContext[] = [];
    const part = vi.fn(async (ctx: LifecyclePartContext) => {
      seen.push(ctx);
      return { ran: true, units: 2 };
    });
    const seams = seamsOf(
      [t],
      {},
      { perTick: [{ name: 'archive', run: part }], databaseIds: ['main'] },
    );
    const now = soon();
    for (let i = 0; i < 3; i++) {
      const s = await runLifecycleTick({ budgetMs: 10_000, now, seams });
      expect(s.perTick.archive).toEqual({ ran: true, units: 2 });
    }
    expect(part).toHaveBeenCalledTimes(3);
    expect(seen[0]).toMatchObject({ tenantIds: [t], databaseIds: ['main'], cursorPrefix: PREFIX });
  });

  it('a part that throws is counted by its code and the tick goes on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const next = vi.fn(async () => ({ ran: true, units: 1 }));
    const s = await runLifecycleTick({
      budgetMs: 10_000,
      now: soon(),
      seams: seamsOf(
        [tenant()],
        {},
        {
          perTick: [
            {
              name: 'bad',
              run: async () => {
                throw coded('nope');
              },
            },
            { name: 'good', run: next },
          ],
        },
      ),
    });
    expect(s.errors).toEqual({ 'part.bad:nope': 1 });
    expect(s.perTick.bad).toEqual({ ran: false, units: 0, detail: { error: 'part.bad:nope' } });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('each hourly part runs once per hour across two processes', async () => {
    const a = vi.fn(async () => ({ ran: true, units: 1 }));
    const b = vi.fn(async () => ({ ran: true, units: 1 }));
    const seams = seamsOf(
      [tenant()],
      {},
      {
        cursorPrefix: `${PREFIX}.once`,
        hourly: { a, b },
      },
    );
    const now = new Date('2026-12-20T10:15:00.000Z');
    await Promise.all([
      runLifecycleTick({ budgetMs: 10_000, now, seams }),
      runLifecycleTick({ budgetMs: 10_000, now, seams }),
    ]);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    const again = await runLifecycleTick({ budgetMs: 10_000, now: later(now, 1_800_000), seams });
    expect(again.hourly).toEqual({ a: { ran: false, units: 0 }, b: { ran: false, units: 0 } });
    await runLifecycleTick({ budgetMs: 10_000, now: later(now, 3_600_000), seams });
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it('an hourly part cut off by the budget does not take the next part’s hour', async () => {
    const fake = fakeClock();
    const slow = vi.fn(async () => {
      fake.advance(9_000);
      return { ran: true, units: 1 };
    });
    const quick = vi.fn(async () => ({ ran: true, units: 1 }));
    const seams = seamsOf(
      [tenant()],
      {},
      {
        cursorPrefix: `${PREFIX}.cut`,
        hourly: { slow, quick },
      },
    );
    const now = new Date('2026-12-20T11:05:00.000Z');
    const first = await runLifecycleTick({ budgetMs: 10_000, now, clock: fake.clock, seams });
    expect(first.hourly.quick).toMatchObject({ ran: false, detail: { stopped: 'budget' } });
    expect(first.stoppedEarly).toBe(true);
    expect(quick).not.toHaveBeenCalled();
    const second = await runLifecycleTick({
      budgetMs: 10_000,
      now: later(now, 30_000),
      clock: fake.clock,
      seams,
    });
    expect(slow).toHaveBeenCalledTimes(1);
    expect(quick).toHaveBeenCalledTimes(1);
    expect(second.hourly).toEqual({
      slow: { ran: false, units: 0 },
      quick: { ran: true, units: 1 },
    });
  });

  it('run also while a long operation uses its whole share of every tick', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const fake = fakeClock();
    // Works as the deletion and the export do: while there is room, a second at a time.
    const slices: number[] = [];
    const runner: LifecycleRunner = {
      async run(_operation, ctx) {
        let n = 0;
        while (ctx.left() >= 2_500) {
          fake.advance(1_000);
          n += 1;
          await ctx.checkpoint({ n }, { n });
        }
        slices.push(n);
        return { more: true };
      },
      cleanup: async () => {},
    };
    const perTick = vi.fn(async () => ({ ran: true, units: 1 }));
    const hourly = vi.fn(async () => ({ ran: true, units: 1 }));
    const seams = seamsOf(
      [t],
      { export: runner },
      {
        cursorPrefix: `${PREFIX}.share`,
        perTick: [{ name: 'p', run: perTick }],
        hourly: { h: hourly },
      },
    );
    const now = soon();
    const s = await runLifecycleTick({
      budgetMs: LIFECYCLE_WORKER_BUDGET_MS,
      now,
      clock: fake.clock,
      seams,
    });
    expect(s.operation).toEqual({ kind: 'export', outcome: 'more' });
    // Most of the tick stays with the operation.
    expect(slices[0]).toBeGreaterThanOrEqual(12);
    expect(s.perTick.p).toEqual({ ran: true, units: 1 });
    expect(s.hourly.h).toEqual({ ran: true, units: 1 });
    expect(s.stoppedEarly).toBe(false);
    await cancelOperation(op.id, 'test');
  });

  it('gives the hourly parts room for a notice while an operation and an archive copy both fill the tick', async () => {
    const t = tenant();
    const op = await createOperation(t, 'delete');
    const fake = fakeClock();
    // Stops as the deletion does (DELETE_SLICE_RESERVE_MS).
    const runner: LifecycleRunner = {
      async run(_operation, ctx) {
        while (ctx.left() >= 1_500) {
          fake.advance(500);
          await ctx.checkpoint({}, {});
        }
        return { more: true };
      },
      cleanup: async () => {},
    };
    // Stops as `archiveSlice` does: 2.5 s, or a quarter of what it found.
    const copied = vi.fn(async (ctx: LifecyclePartContext) => {
      const floor = Math.max(2_500, ctx.left() / 4);
      let units = 0;
      while (ctx.left() > floor) {
        fake.advance(500);
        units += 1;
      }
      return { ran: true, units };
    });
    let leftForHourly = 0;
    const s = await runLifecycleTick({
      budgetMs: LIFECYCLE_WORKER_BUDGET_MS,
      now: soon(),
      clock: fake.clock,
      seams: seamsOf(
        [t],
        { delete: runner },
        {
          cursorPrefix: `${PREFIX}.room`,
          perTick: [{ name: 'copy', run: copied }],
          hourly: {
            h: async (ctx) => {
              leftForHourly = ctx.left();
              return { ran: true, units: 1 };
            },
          },
        },
      ),
    });
    expect(s.operation).toEqual({ kind: 'delete', outcome: 'more' });
    // A notice is not sent with less than 3 s left (`notice.ts`), and the hour is used up then.
    expect(leftForHourly).toBeGreaterThanOrEqual(3_000);
    // The copy goes on in the same tick.
    expect(s.perTick.copy?.units).toBeGreaterThan(0);
    await withConn('admin', 'platform', (c) =>
      c.query(`update platform.tenant_operations set state = 'cancelled' where id = $1`, [op.id]),
    );
  });
});

describe('runOperationInline', () => {
  it('finishes a short operation', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const runner: LifecycleRunner = {
      async run(operation, ctx) {
        const n = (typeof operation.cursor.n === 'number' ? operation.cursor.n : 0) + 1;
        await ctx.checkpoint({ n }, { n });
        return n < 3 ? { more: true } : { done: { n } };
      },
      cleanup: async () => {},
    };
    const state = await runOperationInline(op.id, 8_000, {
      now: soon(),
      seams: seamsOf([t], { export: runner }),
    });
    expect(state).toBe('done');
    expect(await getOperation(op.id)).toMatchObject({ result: { n: 3 }, progress: { n: 3 } });
  });

  it('leaves a long operation running with its cursor and its lease released', async () => {
    const t = tenant();
    const op = await createOperation(t, 'delete');
    const fake = fakeClock();
    const runner: LifecycleRunner = {
      async run(operation, ctx) {
        const n = (typeof operation.cursor.n === 'number' ? operation.cursor.n : 0) + 1;
        fake.advance(3_000);
        await ctx.checkpoint({ n }, { n });
        return { more: true };
      },
      cleanup: async () => {},
    };
    const state = await runOperationInline(op.id, 8_000, {
      now: soon(),
      clock: fake.clock,
      seams: seamsOf([t], { delete: runner }),
    });
    expect(state).toBe('running');
    // 8 s: slices start with 8, 5 and 2 s left; none with less than the margin.
    expect(await rowOf(op.id)).toEqual({ cursor: { n: 3 }, lease_until: null, attempts: 0 });
    expect(await runOperationInline(newId(), 8_000)).toBeNull();
  });

  it('ends after a slice that kept nothing, instead of claiming it again until the budget ends', async () => {
    const t = tenant();
    const op = await createOperation(t, 'export');
    const fake = fakeClock();
    let calls = 0;
    // As the export with less than its own reserve left: no room for a unit, so `more` at once.
    const runner: LifecycleRunner = {
      async run() {
        calls += 1;
        fake.advance(10);
        return { more: true };
      },
      cleanup: async () => {},
    };
    const state = await runOperationInline(op.id, LIFECYCLE_STOP_MARGIN_MS + 500, {
      now: soon(),
      clock: fake.clock,
      seams: seamsOf([t], { export: runner }),
    });
    expect(state).toBe('running');
    expect(calls).toBe(1);
    expect(await rowOf(op.id)).toEqual({ cursor: {}, lease_until: null, attempts: 0 });
  });
});
