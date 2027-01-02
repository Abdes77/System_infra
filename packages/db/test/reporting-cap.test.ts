// TS9A merge of main (design part-32 2.13 with part-06 2.9; tenancy.md §4.1): a reporting read goes
// through everything `inTenantTransaction` has for any transaction of the role `client`. It takes
// one place of its tenant's cap on database work, on the copy as on the database itself, and gives
// it back once; the rerun on the database itself runs under that same place; a refusal by the cap is
// no failure of the copy; the check of the copy holds no place. And a reporting handle is refused by
// every way to write main has, the outbox-only transactions included. The stand-in for the copy is
// the test database itself under this file's one `application_name`.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, TenantReadTx, TestTenant } from '../src/contract.ts';
import {
  commitChange,
  failEvent,
  getTenantDb,
  insertBeacon,
  logTables,
  markEventDone,
  reportingState,
  resetLogFlagCache,
  setTenantWorkLimit,
  settleEvents,
  sweepCommands,
  TenantBusyError,
  TransactionTimeoutError,
  takeTenantWorkOver,
  tenantWorkInUse,
} from '../src/index.ts';
import { transactionDatabaseKey } from '../src/tenant-db.ts';
import {
  closeConnections,
  createTestTenant,
  endReportingPools,
  newTenantId,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
  setTenantWorkWaitMs,
  testLogFlag,
} from '../src/testing.ts';
import { runOutboxTransaction } from '../src/write-path.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const NAME = 'erp_reporting_ts9a_cap';
const REPORTING = { copy: 'reporting' } as const;
const WAIT_MS = 150;
const CONFLICT = { code: '40001', message: 'canceling statement due to conflict with recovery' };
const LOST = { code: '57P01', message: 'terminating connection due to administrator command' };
const usable = () => ({ usable: true, lagSeconds: 0, asOf: new Date() });
/** The statement `logTables` reads a database's flag with, and the tables of each flag. */
const FLAG = `select value from lifecycle.settings where key = 'logs'`;
const tablesOf = (flag: 'legacy' | 'v2') =>
  flag === 'v2'
    ? { audit: 'tenant.audit_log_v2', outbox: 'tenant.outbox_v2' }
    : { audit: 'tenant.audit_log', outbox: 'tenant.outbox' };

const stub = (vars: Record<string, string>): void => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
};
/** A promise and the function that resolves it. */
function gate() {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}
const appOf = async (tx: TenantReadTx): Promise<string | undefined> =>
  (await tx.query<{ app: string }>(`select current_setting('application_name') as app`))[0]?.app;

describe("TS9A: a reporting read and the tenant's cap on database work", () => {
  let a: TestTenant;
  let b: TestTenant;
  let lines: string[];

  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
    await endReportingPools();
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });
  beforeEach(() => {
    setReportingProbeForTests(null);
    stub(reportingStandInEnv(a.databaseId, NAME));
    setTenantWorkWaitMs(WAIT_MS);
    for (const t of [a, b]) {
      setTenantWorkLimit(t.tenantId, { max: 1, enforce: true });
      takeTenantWorkOver(t.tenantId);
    }
    lines = [];
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      const line = String(args[0]);
      if (line.startsWith('reporting.fallback ')) lines.push(line);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
    setTenantWorkWaitMs(null);
    // Every case gives back every place it took.
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
    expect(tenantWorkInUse(b.tenantId)).toBe(0);
  });

  const inUse = () => tenantWorkInUse(a.tenantId);
  const reporting = () => getTenantDb(a.tenantId, 'client', REPORTING);
  const plain = () => getTenantDb(a.tenantId, 'client');

  it('takes one place of its own tenant on the copy and gives it back after a read, a throw and a timeout', async () => {
    await reporting().read(async (tx) => {
      expect(await appOf(tx)).toBe(NAME);
      expect(tx.source).toBe('reporting');
      expect(inUse()).toBe(1);
      expect(tenantWorkInUse(b.tenantId)).toBe(0);
    });
    expect(inUse()).toBe(0);

    await expect(
      reporting().read(async () => {
        expect(inUse()).toBe(1);
        throw new Error('fn failed');
      }),
    ).rejects.toThrow('fn failed');
    expect(inUse()).toBe(0);

    vi.stubEnv('TENANT_TX_LIMIT_MS', '200');
    await expect(
      reporting().read(async (tx) => {
        expect(await appOf(tx)).toBe(NAME);
        await tx.query('select pg_sleep(2)');
      }),
    ).rejects.toBeInstanceOf(TransactionTimeoutError);
    expect(inUse()).toBe(0);
  });

  it('with the copy, the cap is shared with reads of the database itself: the next one waits its turn', async () => {
    setTenantWorkWaitMs(5000);
    const started = gate();
    const until = gate();
    const first = reporting().read(async (tx) => {
      await tx.query('select 1');
      started.open();
      await until.promise;
    });
    await started.promise;
    let ran = false;
    const second = plain().read(async () => {
      ran = true;
    });
    await new Promise((r) => setTimeout(r, 60));
    expect(ran).toBe(false);
    until.open();
    await first;
    await second;
    expect(ran).toBe(true);
  });

  for (const [what, failure] of [
    ['a recovery conflict', CONFLICT],
    ['a lost connection', LOST],
  ] as const) {
    it(`the rerun after ${what} runs under the place the first run took: no second place, none given up in between, none left`, async () => {
      setTenantWorkWaitMs(5000);
      const order: string[] = [];
      const running = gate();
      const queued = gate();
      const read = reporting().read(async (tx) => {
        order.push(String(tx.source));
        expect(inUse()).toBe(1);
        if (tx.source !== 'reporting') return;
        running.open();
        await queued.promise;
        await tx.query('select 1');
        throw failure;
      });
      await running.promise;
      // Queued behind that read (outside its transaction): it must not get the place in between.
      const waiting = plain().read(async () => {
        order.push('waiter');
      });
      await new Promise((r) => setTimeout(r, 30));
      queued.open();
      await read;
      await waiting;
      expect(order).toEqual(['reporting', 'main', 'waiter']);
      expect(inUse()).toBe(0);
      expect(lines).toHaveLength(failure === LOST ? 1 : 0);
    });
  }

  it('in observe the rerun is not counted as a transaction above the cap', async () => {
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: false });
    const sources: unknown[] = [];
    await reporting().read(async (tx) => {
      sources.push(tx.source);
      expect(inUse()).toBe(1);
      if (tx.source === 'reporting') throw CONFLICT;
    });
    expect(sources).toEqual(['reporting', 'main']);
    expect(takeTenantWorkOver(a.tenantId)).toBe(0);
  });

  it('a rerun that fails too gives the one place back', async () => {
    let runs = 0;
    await expect(
      reporting().read(async () => {
        runs += 1;
        expect(inUse()).toBe(1);
        throw CONFLICT;
      }),
    ).rejects.toBe(CONFLICT);
    expect(runs).toBe(2);
    expect(inUse()).toBe(0);
  });

  it('a refusal by the cap is passed on: no run on the copy or the database itself, no fallback line, the state of the copy kept', async () => {
    let probed = 0;
    setReportingProbeForTests(() => {
      probed += 1;
      return usable();
    });
    expect(await reportingState(a.databaseId)).toMatchObject({ usable: true });
    const started = gate();
    const until = gate();
    const holding = plain().read(async (tx) => {
      await tx.query('select 1');
      started.open();
      await until.promise;
    });
    await started.promise;
    let runs = 0;
    const at = Date.now();
    await expect(
      reporting().read(async () => {
        runs += 1;
      }),
    ).rejects.toBeInstanceOf(TenantBusyError);
    // One wait, not one for the copy and one for the database itself.
    expect(Date.now() - at).toBeLessThan(WAIT_MS * 2);
    expect(runs).toBe(0);
    expect(lines).toEqual([]);
    expect(inUse()).toBe(1);
    until.open();
    await holding;
    await reportingState(a.databaseId);
    expect(probed).toBe(1);
  });

  it('a refusal by the cap of another tenant inside a read on the copy is no failure of the copy either', async () => {
    const started = gate();
    const until = gate();
    const holding = getTenantDb(b.tenantId, 'client').read(async (tx) => {
      await tx.query('select 1');
      started.open();
      await until.promise;
    });
    await started.promise;
    let runs = 0;
    await expect(
      reporting().read(async () => {
        runs += 1;
        await getTenantDb(b.tenantId, 'client').read(async () => {});
      }),
    ).rejects.toBeInstanceOf(TenantBusyError);
    expect(runs).toBe(1);
    expect(lines).toEqual([]);
    until.open();
    await holding;
  });

  it('while the copy is being checked no place is held: reads of the tenant go on, and a check that fails leaves none', async () => {
    const checking = gate();
    const answer = gate();
    setReportingProbeForTests(async () => {
      checking.open();
      await answer.promise;
      return usable();
    });
    // More reads than the tenant has places, all waiting for the one check.
    setTenantWorkWaitMs(5000);
    const reads = [1, 2, 3].map(() => reporting().read(async (tx) => tx.source));
    await checking.promise;
    expect(inUse()).toBe(0);
    // At one place, a read of the database itself is served at once.
    expect(await plain().read(async () => inUse())).toBe(1);
    expect(inUse()).toBe(0);
    answer.open();
    expect(await Promise.all(reads)).toEqual(['reporting', 'reporting', 'reporting']);

    setReportingProbeForTests(() => {
      throw new Error('probe failed');
    });
    expect(await reporting().read(async (tx) => tx.source)).toBe('main');
    expect(inUse()).toBe(0);
  });

  it('inside a running transaction of the tenant it runs under the place that one holds, its rerun too, and so does a transaction inside it', async () => {
    const sources: unknown[] = [];
    await plain().read(async () => {
      await reporting().read(async (tx) => {
        sources.push(tx.source);
        expect(inUse()).toBe(1);
        await plain().read(async () => {
          expect(inUse()).toBe(1);
        });
        if (tx.source === 'reporting') throw CONFLICT;
      });
      expect(inUse()).toBe(1);
    });
    expect(sources).toEqual(['reporting', 'main']);
    expect(inUse()).toBe(0);
  });

  it('a rerun whose outer transaction has ended meanwhile takes a place of its own, once', async () => {
    const inside = gate();
    const outerEnded = gate();
    let nested: Promise<unknown> | undefined;
    const seen: [unknown, number][] = [];
    await plain().read(async () => {
      nested = reporting().read(async (tx) => {
        if (tx.source === 'reporting') {
          inside.open();
          await outerEnded.promise;
          throw CONFLICT;
        }
        seen.push([tx.source, inUse()]);
      });
      await inside.promise;
    });
    expect(inUse()).toBe(0);
    outerEnded.open();
    await nested;
    expect(seen).toEqual([['main', 1]]);
  });

  it('role admin with the option is not counted, as without it', async () => {
    await getTenantDb(a.tenantId, 'admin', REPORTING).read(async (tx) => {
      expect(tx.source).toBe('main');
      expect(inUse()).toBe(0);
    });
  });

  it('a transaction on a copy at another address has its own database key, so nothing kept per database comes from it', async () => {
    const main = await plain().read(async (tx) => transactionDatabaseKey(tx));
    expect(main).toEqual(expect.any(String));
    const [variable, standIn] = Object.entries(reportingStandInEnv(a.databaseId, NAME))[0] as [
      string,
      string,
    ];
    const url = new URL(standIn);
    url.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    vi.stubEnv(variable, url.toString());
    const seen = await reporting().read(async (tx) => ({
      source: tx.source,
      key: transactionDatabaseKey(tx),
    }));
    expect(seen.source).toBe('reporting');
    expect(seen.key).toEqual(expect.any(String));
    expect(seen.key).not.toBe(main);
    expect(seen.key).not.toMatch(/@/);
  });

  it('a copy reached at the address of the database itself has its own database key too: the logs flag a copy that is behind answers is never the one a transaction of the database itself is given', async () => {
    resetLogFlagCache();
    try {
      // What a copy that is behind still says: the flag of before the switch of the logs.
      const behind = testLogFlag() === 'v2' ? 'legacy' : 'v2';
      // This file's stand-in differs from the database's own URL by its `application_name` only.
      const onCopy = await reporting().read(async (tx) => {
        expect(await appOf(tx)).toBe(NAME);
        expect(tx.source).toBe('reporting');
        const tables = await logTables({
          tenantId: tx.tenantId,
          query: (async (text: string, params?: readonly unknown[]) =>
            text === FLAG ? [{ value: behind }] : tx.query(text, params)) as TenantReadTx['query'],
        });
        return {
          key: transactionDatabaseKey(tx),
          wrapper: transactionDatabaseKey({ ...tx }),
          tables,
        };
      });
      expect(onCopy.tables).toEqual(tablesOf(behind));
      const asked: string[] = [];
      const onMain = await plain().read(async (tx) => {
        const tables = await logTables({
          tenantId: tx.tenantId,
          query: ((text: string, params?: readonly unknown[]) => {
            asked.push(text);
            return tx.query(text, params);
          }) as TenantReadTx['query'],
        });
        return { key: transactionDatabaseKey(tx), tables };
      });
      // The database itself reads its own flag: nothing the copy answered was kept for it.
      expect(asked).toEqual([FLAG]);
      expect(onMain.tables).toEqual(tablesOf(testLogFlag()));
      expect(onMain.key).toEqual(expect.any(String));
      expect(onCopy.key).toEqual(expect.any(String));
      expect(onCopy.key).not.toBe(onMain.key);
      expect(onCopy.wrapper).toBe(onCopy.key);
      expect(onCopy.key).not.toMatch(/@/);
      // The fallback (the read runs on the database itself) has the database's own key.
      setReportingProbeForTests(() => ({
        usable: false,
        lagSeconds: 900,
        asOf: new Date(),
        reason: 'lag' as const,
      }));
      const fellBack = await reporting().read(async (tx) => ({
        source: tx.source,
        key: transactionDatabaseKey(tx),
      }));
      expect(fellBack).toEqual({ source: 'main', key: onMain.key });
    } finally {
      resetLogFlagCache();
    }
  });

  it('every way to write refuses a reporting handle before any statement and takes no place', async () => {
    const id = newTenantId();
    const refusal = new TypeError('the reporting copy is read-only');
    let ran = 0;
    const change: Change<number> = {
      actor: { userId: null, staffId: null, requestId: id },
      action: 'test.write',
      object: { kind: 'test', id },
      authorize: async () => {
        ran += 1;
      },
      validate: async () => {},
      apply: async () => 1,
      audit: () => ({ id }),
      events: () => [{ topic: 'test.reporting', payload: { id } }],
    };
    const beacon = {
      siteId: id,
      visitorId: id,
      versionId: id,
      pageKey: 'home',
      at: new Date(),
      events: ['view'],
      whole: null,
      cut: null,
    };
    for (const role of ['client', 'admin'] as const) {
      const db = getTenantDb(a.tenantId, role, REPORTING);
      const writes: Record<string, () => Promise<unknown>> = {
        commitChange: () => commitChange(db, change),
        runOutboxTransaction: () =>
          runOutboxTransaction(db, async () => {
            ran += 1;
          }),
        markEventDone: () => markEventDone(db, id, 'x', null),
        'markEventDone hold': () => markEventDone(db, id, 'x', ['x'], { hold: true }),
        'markEventDone pointBefore': () =>
          markEventDone(db, id, 'x', ['x'], { pointBefore: new Date() }),
        settleEvents: () => settleEvents(db, [id]),
        failEvent: () => failEvent(db, id),
        insertBeacon: () => insertBeacon(db, [beacon]),
      };
      for (const [name, write] of Object.entries(writes)) {
        await expect(write(), `${name} as ${role}`).rejects.toThrow(refusal);
      }
    }
    // The sweep of the command log reads first and writes only through `commitChange`.
    const old = getTenantDb(a.tenantId, 'client', REPORTING);
    const found = {
      ...old,
      read: async () => [{ one: 1 }],
    } as unknown as typeof old;
    await expect(sweepCommands(found, 0, (sweep) => commitChange(old, sweep))).rejects.toThrow(
      refusal,
    );
    expect(ran).toBe(0);
    expect(inUse()).toBe(0);
  });
});
