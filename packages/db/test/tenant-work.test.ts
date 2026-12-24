// T06CS03: the cap on database work per tenant (docs/contracts/tenancy.md §4.1, design part-06
// 2.9 and 2.10). `inTenantTransaction` takes a place of its own tenant before it asks the pool
// for a connection, for the role `client` only; above the tenant's `max` an enforced transaction
// waits in order up to 2 seconds and then fails with `TenantBusyError`, an observed one goes on
// and is counted. The numbered cases are those of the step's brief. The wait is shortened with
// the test seam `setTenantWorkWaitMs`; the 2 seconds themselves are checked with fake timers.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fairUseOf } from '../../config/src/fair-use.ts';
import { limitsMode } from '../../server/src/limits/mode.ts';
import type { Change, TenantWriteTx, TestTenant } from '../src/contract.ts';
import {
  commitChange,
  getTenantDb,
  setTenantWorkLimit,
  setTransactionLimitMs,
  TENANT_WORK_DEFAULT,
  TENANT_WORK_WAIT_MS,
  TenantBusyError,
  TenantNotFoundError,
  TransactionTimeoutError,
  takeTenantWorkOver,
  tenantWorkInUse,
  tenantWorkSettingsOf,
} from '../src/index.ts';
import { takeTenantWorkPlace } from '../src/tenant-work.ts';
import {
  closeConnections,
  createTestTenant,
  newTenantId,
  purgeTenant,
  restoreProcessEnv,
  setTenantWorkWaitMs,
  withConn,
} from '../src/testing.ts';
import { randomRun } from './tenant-work.random.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const WAIT_MS = 150;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const failureOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'accepted',
    (e: unknown) => e,
  );

/** A promise and the function that resolves it. */
function gate() {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

const TENANT_SQL = `select current_setting('app.tenant_id', true) as tenant`;
const tenantIn = async (tx: TenantWriteTx): Promise<string | undefined> =>
  (await tx.query<{ tenant: string }>(TENANT_SQL))[0]?.tenant;

describe('the cap on database work per tenant (§4.1, design 2.9)', () => {
  let a: TestTenant;
  let b: TestTenant;
  // The deadline of the test environment wins over `setTransactionLimitMs`; the cases that let a
  // deadline pass set their own, so it is taken away while they run.
  const savedLimit = process.env.TENANT_TX_LIMIT_MS;

  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });
  beforeEach(() => {
    delete process.env.TENANT_TX_LIMIT_MS;
    setTenantWorkWaitMs(WAIT_MS);
    for (const t of [a, b]) {
      setTenantWorkLimit(t.tenantId, { max: 1, enforce: true });
      takeTenantWorkOver(t.tenantId);
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    setTenantWorkWaitMs(null);
    setTransactionLimitMs(5000);
    if (savedLimit === undefined) delete process.env.TENANT_TX_LIMIT_MS;
    else process.env.TENANT_TX_LIMIT_MS = savedLimit;
    // Every case gives back every place it took.
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    expect(tenantWorkInUse(b.tenantId)).toBe(0);
  });

  const db = (t: TestTenant) => getTenantDb(t.tenantId);

  /**
   * A transaction of `t` that holds its place until `release()`; `started` resolves once `fn`
   * runs. `done` is the transaction's own promise.
   */
  function hold(t: TestTenant, role?: 'admin' | 'migrator') {
    const started = gate();
    const until = gate();
    const done = getTenantDb(t.tenantId, role).read(async (tx) => {
      await tx.query('select 1');
      started.open();
      await until.promise;
    });
    return { started: started.promise, release: until.open, done };
  }

  it('(1) waits in arrival order and starts when a place frees', async () => {
    setTenantWorkWaitMs(5000);
    const first = hold(a);
    await first.started;
    const order: number[] = [];
    const waiting = [1, 2, 3].map((n) =>
      db(a).read(async (tx) => {
        order.push(n);
        expect(tenantWorkInUse(a.tenantId)).toBe(1);
        await tx.query('select pg_sleep(0.02)');
      }),
    );
    await sleep(100);
    // Nothing started while the one place was taken.
    expect(order).toEqual([]);
    expect(tenantWorkInUse(a.tenantId)).toBe(1);
    first.release();
    await first.done;
    await Promise.all(waiting);
    expect(order).toEqual([1, 2, 3]);
  });

  it('(1) a raised cap lets the waiters start at once', async () => {
    setTenantWorkWaitMs(5000);
    const first = hold(a);
    await first.started;
    const started: number[] = [];
    const waiting = [1, 2].map((n) =>
      db(a).read(async () => {
        started.push(n);
      }),
    );
    await sleep(50);
    expect(started).toEqual([]);
    setTenantWorkLimit(a.tenantId, { max: 3, enforce: true });
    await Promise.all(waiting);
    // Both got a place together, so either may reach its connection first.
    expect(started.sort()).toEqual([1, 2]);
    first.release();
    await first.done;
  });

  it('(2) the wait of 2 seconds ends with TenantBusyError and retryAfterSeconds (fake timers)', async () => {
    expect(TENANT_WORK_WAIT_MS).toBe(2000);
    setTenantWorkWaitMs(null);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const id = newTenantId();
    setTenantWorkLimit(id, { max: 1, enforce: true });
    const taken = await takeTenantWorkPlace(id);
    let settled: unknown = 'pending';
    const waiting = takeTenantWorkPlace(id).then(
      () => {
        settled = 'granted';
      },
      (e: unknown) => {
        settled = e;
      },
    );
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(settled).toBeInstanceOf(TenantBusyError);
    expect(settled).toMatchObject({ code: 'TENANT_BUSY', retryAfterSeconds: 1 });
    // The timed-out wait took nothing: the one place is still the first one's.
    expect(tenantWorkInUse(id)).toBe(1);
    taken.release();
    taken.release();
    expect(tenantWorkInUse(id)).toBe(0);
  });

  it('(2) a transaction whose wait runs out rejects with TenantBusyError and never runs fn', async () => {
    const first = hold(a);
    await first.started;
    let ran = false;
    const started = Date.now();
    const error = await failureOf(
      db(a).read(async () => {
        ran = true;
      }),
    );
    expect(error).toBeInstanceOf(TenantBusyError);
    expect(error).toMatchObject({ retryAfterSeconds: 1 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(WAIT_MS - 5);
    expect(ran).toBe(false);
    first.release();
    await first.done;
  });

  it('(3) a nested transaction of the same tenant takes no second place and cannot deadlock at max 1', async () => {
    const change: Change<number> = {
      actor: { userId: null, staffId: newTenantId(), requestId: newTenantId() },
      action: 'test.work',
      object: { kind: 'test', id: newTenantId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {
        expect(tenantWorkInUse(a.tenantId)).toBe(1);
        return 1;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.work', payload: null }],
    };
    const seen = await db(a).read(async (tx) => {
      const outer = await tenantIn(tx);
      const inner = await db(a).read(async (tx2) => {
        expect(tenantWorkInUse(a.tenantId)).toBe(1);
        // Two levels down, and a write: still the one place.
        const deeper = await db(a).read(tenantIn);
        const written = await commitChange(db(a), change);
        return { tenant: await tenantIn(tx2), deeper, written };
      });
      return { outer, inner };
    });
    expect(seen).toEqual({
      outer: a.tenantId,
      inner: { tenant: a.tenantId, deeper: a.tenantId, written: 1 },
    });
  });

  it('(4) a nested transaction of another tenant takes its own place', async () => {
    const inside = await db(a).read(async () =>
      db(b).read(async (tx) => ({
        a: tenantWorkInUse(a.tenantId),
        b: tenantWorkInUse(b.tenantId),
        tenant: await tenantIn(tx),
      })),
    );
    expect(inside).toEqual({ a: 1, b: 1, tenant: b.tenantId });
    // With the place of `b` taken, the nested transaction of `b` waits and is refused.
    const other = hold(b);
    await other.started;
    const error = await failureOf(db(a).read(async () => db(b).read(async () => 'ran')));
    expect(error).toBeInstanceOf(TenantBusyError);
    other.release();
    await other.done;
  });

  it('(5) a transaction under an ended outer scope takes its own place', async () => {
    const outerDone = gate();
    let late: Promise<unknown> = Promise.resolve();
    await db(a).read(async () => {
      // Started inside, run after the outer transaction has ended.
      late = (async () => {
        await outerDone.promise;
        return db(a).read(async (tx) => ({
          inUse: tenantWorkInUse(a.tenantId),
          t: await tenantIn(tx),
        }));
      })();
    });
    // The place of the outer transaction is back; another takes it, so the late one must wait.
    const other = hold(a);
    await other.started;
    outerDone.open();
    expect(await failureOf(late)).toBeInstanceOf(TenantBusyError);
    other.release();
    await other.done;
  });

  it('(5) a transaction opened after its outer one passed its deadline takes its own place', async () => {
    setTransactionLimitMs(200);
    const afterDeadline = gate();
    let late: Promise<unknown> = Promise.resolve();
    const error = await failureOf(
      db(a).read(async (tx) => {
        await tx.query('select pg_sleep(1)').catch(() => {});
        late = db(a).read(async () => tenantWorkInUse(a.tenantId));
        afterDeadline.open();
      }),
    );
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    await afterDeadline.promise;
    // It waited for the place the ended transaction still held, then ran in its own.
    expect(await late).toBe(1);
  });

  it('(6) the place is given back after a throw of fn, a passed deadline, an unknown tenant and a lost connection', async () => {
    const own = new Error('own');
    expect(
      await failureOf(
        db(a).read(async () => {
          throw own;
        }),
      ),
    ).toBe(own);
    expect(tenantWorkInUse(a.tenantId)).toBe(0);

    setTransactionLimitMs(200);
    expect(await failureOf(db(a).read((tx) => tx.query('select pg_sleep(2)')))).toBeInstanceOf(
      TransactionTimeoutError,
    );
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    setTransactionLimitMs(5000);

    const unknown = newTenantId();
    setTenantWorkLimit(unknown, { max: 1, enforce: true });
    expect(await failureOf(getTenantDb(unknown).read(async () => 1))).toBeInstanceOf(
      TenantNotFoundError,
    );
    expect(tenantWorkInUse(unknown)).toBe(0);

    const lost = await failureOf(
      db(a).read(async (tx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        await withConn('client', a.target, (c) =>
          c.query('select pg_terminate_backend($1::int)', [row?.pid]),
        );
        await tx.query('select 1');
      }),
    );
    expect(lost).toBeInstanceOf(Error);
    expect(lost).not.toBeInstanceOf(TenantBusyError);
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    // And the next transaction starts at once.
    expect(await db(a).read(tenantIn)).toBe(a.tenantId);
  });

  it('(6) a wait that timed out gives back nothing it did not take', async () => {
    setTenantWorkLimit(a.tenantId, { max: 2, enforce: true });
    const one = hold(a);
    const two = hold(a);
    await Promise.all([one.started, two.started]);
    const refused = await Promise.all([
      failureOf(db(a).read(async () => 1)),
      failureOf(db(a).read(async () => 2)),
    ]);
    for (const e of refused) expect(e).toBeInstanceOf(TenantBusyError);
    expect(tenantWorkInUse(a.tenantId)).toBe(2);
    one.release();
    await one.done;
    expect(tenantWorkInUse(a.tenantId)).toBe(1);
    // The cap still holds: one more fits, a second waits and is refused.
    const three = hold(a);
    await three.started;
    expect(await failureOf(db(a).read(async () => 3))).toBeInstanceOf(TenantBusyError);
    two.release();
    three.release();
    await Promise.all([two.done, three.done]);
  });

  it('(7) the migrator and the admin role are never counted', async () => {
    const first = hold(a);
    await first.started;
    for (const role of ['migrator', 'admin'] as const) {
      const inside = await getTenantDb(a.tenantId, role).read(async (tx) => ({
        inUse: tenantWorkInUse(a.tenantId),
        tenant: await tenantIn(tx),
      }));
      expect(inside).toEqual({ inUse: 1, tenant: a.tenantId });
    }
    // A client transaction inside an admin one of the same tenant is not covered by it.
    const nested = await failureOf(
      getTenantDb(a.tenantId, 'admin').read(async () => db(a).read(async () => 1)),
    );
    expect(nested).toBeInstanceOf(TenantBusyError);
    first.release();
    await first.done;
    const held = hold(a, 'admin');
    await held.started;
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    held.release();
    await held.done;
  });

  it('(8) observe: nothing waits, the over count rises and resets on takeTenantWorkOver', async () => {
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: false });
    const all = gate();
    let peak = 0;
    const runs = [1, 2, 3].map(() =>
      db(a).read(async () => {
        peak = Math.max(peak, tenantWorkInUse(a.tenantId));
        await all.promise;
      }),
    );
    // All three run at once, two of them above the cap.
    await vi.waitFor(() => expect(peak).toBe(3));
    all.open();
    await Promise.all(runs);
    expect(takeTenantWorkOver(a.tenantId)).toBe(2);
    expect(takeTenantWorkOver(a.tenantId)).toBe(0);
    // Under the cap nothing is counted.
    await db(a).read(async () => 1);
    expect(takeTenantWorkOver(a.tenantId)).toBe(0);
  });

  it('(8) switching to observe lets the waiters go, and they count as over', async () => {
    setTenantWorkWaitMs(5000);
    const first = hold(a);
    await first.started;
    const waiter = db(a).read(async () => tenantWorkInUse(a.tenantId));
    await sleep(50);
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: false });
    expect(await waiter).toBe(2);
    expect(takeTenantWorkOver(a.tenantId)).toBe(1);
    first.release();
    await first.done;
  });

  it('(9) tenant A at its cap: tenant B starts at once', async () => {
    setTenantWorkWaitMs(5000);
    const first = hold(a);
    await first.started;
    const started = Date.now();
    expect(await db(b).read(tenantIn)).toBe(b.tenantId);
    expect(Date.now() - started).toBeLessThan(1000);
    first.release();
    await first.done;
  });

  it('(10) a transaction that waited reads its own app.tenant_id', async () => {
    setTenantWorkWaitMs(5000);
    const firstA = hold(a);
    const firstB = hold(b);
    await Promise.all([firstA.started, firstB.started]);
    const waitedA = db(a).read(tenantIn);
    const waitedB = db(b).read(tenantIn);
    await sleep(50);
    firstB.release();
    firstA.release();
    expect(await waitedA).toBe(a.tenantId);
    expect(await waitedB).toBe(b.tenantId);
    await Promise.all([firstA.done, firstB.done]);
  });

  it('(11) after random commits, throws, deadlines and timed-out waits every in-use count is 0', async () => {
    const run = await randomRun(a, b, { rounds: 4, perRound: 10, seed: 6031 });
    expect(run.unexpected).toEqual([]);
    // The run met every outcome: commits, throws of fn, passed deadlines and timed-out waits.
    for (const kind of ['ok', 'own', 'timeout', 'busy'] as const) {
      expect(run.outcomes[kind]).toBeGreaterThan(0);
    }
    expect(run.peak.a).toBeLessThanOrEqual(2);
    expect(run.peak.b).toBeLessThanOrEqual(1);
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    expect(tenantWorkInUse(b.tenantId)).toBe(0);
  });

  it('(12) tenantWorkSettingsOf agrees with fairUseOf and limitsMode', () => {
    expect(TENANT_WORK_DEFAULT).toBe(4);
    const concurrent = [undefined, 1, 4, 7, 0, -1, 1.5, Number.NaN, 2 ** 53, '3'];
    const enforce = [undefined, 0, 1, 2, -1, 0.5, '1'];
    const envs = [
      {},
      { LIMITS_ENFORCE: '1' },
      { LIMITS_ENFORCE: '0' },
      { LIMITS_ENFORCE: '' },
      { LIMITS_ENFORCE: 'true' },
    ];
    let cases = 0;
    for (const c of concurrent) {
      for (const e of enforce) {
        const limits: Record<string, number> = { 'rate.user': 5 };
        if (c !== undefined) limits['db.concurrent'] = c as number;
        if (e !== undefined) limits['limits.enforce'] = e as number;
        for (const env of envs) {
          expect(tenantWorkSettingsOf(limits, env)).toEqual({
            max: fairUseOf(limits).dbConcurrent,
            enforce: limitsMode(limits, env) === 'enforce',
          });
          cases += 1;
        }
      }
    }
    expect(cases).toBe(concurrent.length * enforce.length * envs.length);
    // The default environment is the process's.
    vi.stubEnv('LIMITS_ENFORCE', '1');
    expect(tenantWorkSettingsOf({})).toEqual({ max: 4, enforce: true });
    vi.unstubAllEnvs();
  });

  it('setTenantWorkLimit takes a positive whole max and a boolean enforce only', () => {
    for (const bad of [
      { max: 0, enforce: true },
      { max: 1.5, enforce: true },
      { max: -1, enforce: false },
      { max: 2, enforce: 1 },
    ]) {
      expect(() => setTenantWorkLimit(a.tenantId, bad as never)).toThrow(TypeError);
    }
    expect(() => setTenantWorkLimit('', { max: 1, enforce: true })).toThrow(TypeError);
  });
});
