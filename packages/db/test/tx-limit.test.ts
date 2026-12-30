// T02AS11: the deadline of a tenant transaction (docs/contracts/tenancy.md §4.1, design part-02
// 2.10). With a limit of a few hundred milliseconds: the running statement is cancelled, later
// statements and the call reject with TransactionTimeoutError, the transaction rolls back and
// its pooled connection goes back without a tenant or a changed setting. The backstops in the
// database, the migrator's exemption, TENANT_TX_LIMIT_MS, the wait for a busy pool and the two
// log lines.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, TenantWriteTx, TestTenant } from '../src/contract.ts';
import {
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  TransactionTimeoutError,
} from '../src/index.ts';
import {
  closeConnections,
  createTestTenant,
  newTenantId,
  poolProbe,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const LIMIT_MS = 300;
const SETTINGS = `select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant,
  current_setting('statement_timeout') as statement,
  current_setting('idle_in_transaction_session_timeout') as idle`;
const COUNT = `select (select count(*) from tenant.audit_log where request_id = $1)::int as audit,
  (select count(*) from tenant.outbox where payload->>'request' = $1)::int as outbox,
  (select count(*) from tenant.files where kind = $1)::int as files`;

interface Settings {
  pid: number;
  tenant: string | null;
  statement: string;
  idle: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const failureOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'accepted',
    (e: unknown) => e,
  );
const pidOf = async (tx: TenantWriteTx): Promise<number> =>
  (await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid ?? 0;

describe('the transaction limit (§4.1, design 2.10)', () => {
  let a: TestTenant;
  let b: TestTenant;
  /** What a fresh connection of each role has, before any transaction sets something. */
  const fresh: Record<'client' | 'migrator', { statement: string; idle: string }> = {
    client: { statement: '', idle: '' },
    migrator: { statement: '', idle: '' },
  };
  const saved = {
    limit: process.env.TENANT_TX_LIMIT_MS,
    statement: process.env.TENANT_STATEMENT_TIMEOUT_MS,
  };
  let lines: string[] = [];

  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
    for (const role of ['client', 'migrator'] as const) {
      const [row] = await withConn(role, a.target, (c) => c.query<Settings>(SETTINGS));
      fresh[role] = { statement: String(row?.statement), idle: String(row?.idle) };
    }
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });
  beforeEach(() => {
    delete process.env.TENANT_TX_LIMIT_MS;
    delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
    setTransactionLimitMs(LIMIT_MS);
    lines = [];
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setTransactionLimitMs(5000);
    for (const [name, value] of [
      ['TENANT_TX_LIMIT_MS', saved.limit],
      ['TENANT_STATEMENT_TIMEOUT_MS', saved.statement],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const read = (tenant: TestTenant, fn: (tx: TenantWriteTx) => Promise<unknown>) =>
    getTenantDb(tenant.tenantId).read(fn);

  /** The rows a change of request `request` left in tenant `a`. */
  const stored = (request: string) =>
    withConn('admin', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const rows = await c.query(COUNT, [request]);
      await c.query('rollback');
      return rows[0];
    });

  /** A change whose `apply` writes a file row first and then runs `then`. */
  const writing = (
    request: string,
    then: (tx: TenantWriteTx) => Promise<void>,
  ): Change<string> => ({
    actor: { userId: null, staffId: newTenantId(), requestId: request },
    action: 'test.txlimit',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
         values ($1::uuid, $2::uuid, $3, 'text/plain', 1, 'x'::bytea)`,
        [a.tenantId, newTenantId(), request],
      );
      await then(tx);
      return 'done';
    },
    audit: (r) => ({ r }),
    events: () => [{ topic: 'test.txlimit', payload: { request } }],
  });

  /**
   * After a transaction on connection `pid` was ended: every pooled connection, that one
   * included, has no tenant and the server's settings, and the next transaction, of tenant `b`,
   * works.
   */
  const afterwards = async (pid: number) => {
    expect(pid).toBeGreaterThan(0);
    const next = await read(b, (tx) => tx.query<Settings>(SETTINGS));
    expect(next[0]).toMatchObject({ tenant: b.tenantId, statement: `${LIMIT_MS}ms` });
    const seen: Settings[] = [];
    for (let round = 0; round < 5 && !seen.some((r) => r.pid === pid); round++) {
      const batch = await Promise.all(
        Array.from({ length: 10 }, () => poolProbe<Settings>(a.databaseId, SETTINGS)),
      );
      seen.push(...batch.flat());
    }
    expect(seen.map((r) => r.pid)).toContain(pid);
    for (const row of seen) {
      expect(row.tenant ?? '').toBe('');
      expect({ statement: row.statement, idle: row.idle }).toEqual(fresh.client);
    }
  };

  it('a pg_sleep past the limit rejects with TransactionTimeoutError well before the sleep would end', async () => {
    let pid = 0;
    const started = Date.now();
    const error = await failureOf(
      read(a, async (tx) => {
        pid = await pidOf(tx);
        return tx.query('select pg_sleep(5)');
      }),
    );
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    expect(error).toMatchObject({ code: 'TRANSACTION_TIMEOUT', limitMs: LIMIT_MS });
    expect(Date.now() - started).toBeLessThan(2_000);
    await afterwards(pid);
  });

  it('the deadline cancels the running statement itself, before its statement timeout would', async () => {
    // The statement starts 250 ms in, so its own timeout (400 ms) would end it at 650 ms at the
    // earliest; the deadline ends it at 400 ms.
    setTransactionLimitMs(400);
    let pid = 0;
    const started = Date.now();
    const error = await failureOf(
      read(a, async (tx) => {
        pid = await pidOf(tx);
        await sleep(250);
        return tx.query('select pg_sleep(5)');
      }),
    );
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    expect(Date.now() - started).toBeLessThan(620);
    setTransactionLimitMs(LIMIT_MS);
    await afterwards(pid);
  });

  it('a fn that catches the error and queries again gets TransactionTimeoutError again', async () => {
    let pid = 0;
    const seen: unknown[] = [];
    let fnDone: () => void = () => {};
    const ended = new Promise<void>((resolve) => {
      fnDone = resolve;
    });
    const error = await failureOf(
      read(a, async (tx) => {
        pid = await pidOf(tx);
        for (const text of ['select pg_sleep(5)', 'select 1', 'select 2']) {
          await tx.query(text).catch((e: unknown) => seen.push(e));
        }
        fnDone();
        return 'swallowed';
      }),
    );
    await ended;
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    expect(seen).toHaveLength(3);
    for (const e of seen) expect(e).toBe(error);
    await afterwards(pid);
  });

  it('a fn that waits past the limit without a statement and then queries is refused; the call does not wait for it', async () => {
    let pid = 0;
    let refused: unknown = null;
    let fnDone: () => void = () => {};
    const ended = new Promise<void>((resolve) => {
      fnDone = resolve;
    });
    const started = Date.now();
    const error = await failureOf(
      read(a, async (tx) => {
        pid = await pidOf(tx);
        await sleep(LIMIT_MS + 700);
        refused = await failureOf(tx.query('select 1'));
        fnDone();
        return 'late';
      }),
    );
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    // Ended at its deadline, with the connection back in the pool, while fn still waited.
    expect(Date.now() - started).toBeLessThan(LIMIT_MS + 500);
    await afterwards(pid);
    await ended;
    expect(refused).toBe(error);
  });

  it('a commitChange ended during a statement or while it waits leaves no row, audit or outbox entry', async () => {
    for (const then of [
      async (tx: TenantWriteTx) => {
        await tx.query('select pg_sleep(5)');
      },
      async () => sleep(LIMIT_MS + 100),
    ]) {
      const request = newTenantId();
      let pid = 0;
      const change = writing(request, async (tx) => {
        pid = await pidOf(tx);
        await then(tx);
      });
      const error = await failureOf(commitChange(getTenantDb(a.tenantId), change));
      expect(error).toBeInstanceOf(TransactionTimeoutError);
      expect(await stored(request)).toEqual({ audit: 0, outbox: 0, files: 0 });
      await afterwards(pid);
    }
  });

  it('a transaction that ends in time commits, or rolls back with its own error, and is not ended later', async () => {
    // The deadline and the slow line are read through fake timers (`performance.now`,
    // `setTimeout`): the transaction's clock moves only by the 50 ms its `apply` spends, not by
    // the wall time a busy machine takes for its statements (340 ms of a 300 ms limit in
    // GitHub's verify, run 50828318755). docs/DECISIONS.md, "Chain C test repairs 2".
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const request = newTenantId();
    await commitChange(
      getTenantDb(a.tenantId),
      writing(request, async () => {
        await vi.advanceTimersByTimeAsync(50);
      }),
    );
    expect(await stored(request)).toEqual({ audit: 1, outbox: 1, files: 1 });
    const own = new Error('own failure');
    expect(
      await failureOf(
        read(a, async (tx) => {
          await tx.query('select 1');
          throw own;
        }),
      ),
    ).toBe(own);
    // Its timer is gone: past the limit nothing is logged and the connection is clean.
    await vi.advanceTimersByTimeAsync(LIMIT_MS + 100);
    expect(lines).toEqual([]);
    const [row] = await poolProbe<Settings>(a.databaseId, SETTINGS);
    expect(row?.tenant ?? '').toBe('');
  });

  it('a transaction whose connection is lost ends with that error and its timer: a later statement of fn is refused, not called a timeout', async () => {
    let later: unknown = null;
    let fnDone: () => void = () => {};
    const ended = new Promise<void>((resolve) => {
      fnDone = resolve;
    });
    const error = await failureOf(
      read(a, async (tx) => {
        const pid = await pidOf(tx);
        // The same role may end its own session: the server closes the connection.
        await withConn('client', a.target, (c) =>
          c.query('select pg_terminate_backend($1::int)', [pid]),
        );
        await sleep(LIMIT_MS + 150);
        later = await failureOf(tx.query('select 1'));
        fnDone();
        return 'late';
      }),
    );
    await ended;
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TransactionTimeoutError);
    // Past the deadline nothing ended it a second time: no timeout for fn, and no log line.
    expect(later).toBeInstanceOf(Error);
    expect(later).not.toBeInstanceOf(TransactionTimeoutError);
    expect(lines).toEqual([]);
    const next = await read(b, (tx) => tx.query<Settings>(SETTINGS));
    expect(next[0]).toMatchObject({ tenant: b.tenantId, statement: `${LIMIT_MS}ms` });
    const [row] = await poolProbe<Settings>(a.databaseId, SETTINGS);
    expect(row?.tenant ?? '').toBe('');
  });

  it('inside a transaction statement_timeout is the smaller of the two values and idle_in_transaction_session_timeout is the limit plus 2 s', async () => {
    const settings = async () => (await read(a, (tx) => tx.query<Settings>(SETTINGS)))[0];
    expect(await settings()).toMatchObject({ statement: '300ms', idle: '2300ms' });
    process.env.TENANT_STATEMENT_TIMEOUT_MS = '200';
    expect(await settings()).toMatchObject({ statement: '200ms', idle: '2300ms' });
    delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
    setTransactionLimitMs(30_000);
    expect(await settings()).toMatchObject({ statement: '10s', idle: '32s' });
    // The write transaction has them too.
    setTransactionLimitMs(LIMIT_MS);
    let inWrite: Settings | undefined;
    await commitChange(
      getTenantDb(a.tenantId),
      writing(newTenantId(), async (tx) => {
        [inWrite] = await tx.query<Settings>(SETTINGS);
      }),
    );
    expect(inWrite).toMatchObject({ statement: '300ms', idle: '2300ms' });
  });

  it('the migrator has neither and no deadline', async () => {
    const rows = await getTenantDb(a.tenantId, 'migrator').read(async (tx) => {
      await sleep(LIMIT_MS + 150);
      return tx.query<Settings>(SETTINGS);
    });
    expect(rows[0]).toMatchObject({ tenant: a.tenantId, ...fresh.migrator });
    expect(lines).toEqual([]);
  });

  it('TENANT_TX_LIMIT_MS=0 switches the limit off', async () => {
    process.env.TENANT_TX_LIMIT_MS = '0';
    const rows = await read(a, async (tx) => {
      await sleep(LIMIT_MS + 150);
      await tx.query('select pg_sleep(0.1)');
      return tx.query<Settings>(SETTINGS);
    });
    // Today's statement timeout, and no idle backstop.
    expect(rows[0]).toMatchObject({
      tenant: a.tenantId,
      statement: '10s',
      idle: fresh.client.idle,
    });
    expect(lines).toEqual([]);
  });

  it('TENANT_TX_LIMIT_MS=250 wins over setTransactionLimitMs(60000)', async () => {
    setTransactionLimitMs(60_000);
    process.env.TENANT_TX_LIMIT_MS = '250';
    const rows = await read(a, (tx) => tx.query<Settings>(SETTINGS));
    expect(rows[0]).toMatchObject({ statement: '250ms', idle: '2250ms' });
    const started = Date.now();
    const error = await failureOf(read(a, (tx) => tx.query('select pg_sleep(5)')));
    expect(error).toBeInstanceOf(TransactionTimeoutError);
    expect(error).toMatchObject({ limitMs: 250 });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('setTransactionLimitMs takes a positive whole number of milliseconds only', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => setTransactionLimitMs(bad)).toThrow(TypeError);
    }
  });

  it('a limit too large for a timer or for the idle backstop is refused, and ignored in TENANT_TX_LIMIT_MS', async () => {
    // 2^31 - 1 ms is the longest timer and the largest timeout of the server; the backstop adds 2 s.
    const max = 2_147_483_647 - 2_000;
    for (const bad of [max + 1, 2_147_483_647, 3_000_000_000]) {
      expect(() => setTransactionLimitMs(bad)).toThrow(TypeError);
    }
    const settings = async () => (await read(a, (tx) => tx.query<Settings>(SETTINGS)))[0];
    // The limit of the process applies, as for any value that is not usable.
    for (const bad of [String(max + 1), '3000000000', '99999999999999999999']) {
      process.env.TENANT_TX_LIMIT_MS = bad;
      expect(await settings()).toMatchObject({ statement: '300ms', idle: '2300ms' });
    }
    // The largest limit works: the transaction is not ended at once and the server takes it.
    process.env.TENANT_TX_LIMIT_MS = String(max);
    expect(await settings()).toMatchObject({ statement: '10s', idle: '2147483647ms' });
    delete process.env.TENANT_TX_LIMIT_MS;
    setTransactionLimitMs(max);
    expect(await settings()).toMatchObject({ statement: '10s', idle: '2147483647ms' });
    expect(lines).toEqual([]);
  });

  it('tx.slow and tx.timeout are logged once each, with no SQL text or parameters', async () => {
    setTransactionLimitMs(400);
    const secret = `param-${newTenantId()}`;
    await read(a, (tx) => tx.query('select $1::text as v', [secret]));
    expect(lines).toEqual([]);
    await read(a, (tx) => tx.query('select $1::text as v, pg_sleep(0.25)', [secret]));
    await failureOf(read(a, (tx) => tx.query('select $1::text as v, pg_sleep(5)', [secret])));
    expect(lines.map((l) => l.split(' ')[0])).toEqual(['tx.slow', 'tx.timeout']);
    const [slow, timeout] = lines.map((l) => JSON.parse(l.slice(l.indexOf(' ') + 1)));
    for (const entry of [slow, timeout]) {
      expect(Object.keys(entry).sort()).toEqual(['limitMs', 'mode', 'ms', 'role', 'tenantId']);
      expect(entry).toMatchObject({
        tenantId: a.tenantId,
        role: 'client',
        mode: 'read only',
        limitMs: 400,
      });
    }
    expect(slow.ms).toBeGreaterThan(200);
    expect(slow.ms).toBeLessThan(400);
    expect(timeout.ms).toBeGreaterThanOrEqual(400);
    for (const line of lines) {
      expect(line).not.toMatch(/select|pg_sleep|\$1/i);
      expect(line).not.toContain(secret);
    }
  });

  it('waiting for a busy pool is not counted', async () => {
    setTransactionLimitMs(700);
    const hold = () => read(a, (tx) => tx.query('select pg_sleep(0.45)'));
    // The pool has 10 connections: ten transactions take them all for 450 ms.
    const busy = Array.from({ length: 10 }, hold);
    await sleep(50);
    const started = Date.now();
    const waited = await read(b, async (tx) => {
      const queued = Date.now() - started;
      await tx.query('select pg_sleep(0.45)');
      return queued;
    });
    await Promise.all(busy);
    // It waited for a connection, and with the wait it ran longer than the limit.
    expect(waited).toBeGreaterThan(250);
    expect(Date.now() - started).toBeGreaterThan(700);
  });
});
