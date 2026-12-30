// TS9AS01 (design part-32 2.13, 2.15, 5.1; tenancy.md §4.1): the reporting option of
// getTenantDb. A local stand-in for the copy (the test database itself, seen through a URL with
// its own `application_name`) shows which pool ran a read; the probe seam forces each state.
// One application name for the whole file: each name is a pool of up to ten connections.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import type { Change, TenantReadTx, TestTenant } from '../src/contract.ts';
import { TransactionTimeoutError } from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';
import { commitChange, getTenantDb, markEventDone, reportingState } from '../src/index.ts';
import { unsafeReason } from '../src/role-safety.ts';
import {
  closeConnections,
  createTestTenant,
  endReportingPools,
  newTenantId,
  poolProbe,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
  tenantDatabases,
  testRecordLayout,
  unsafeDbEnv,
  withConn,
} from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const NAME = 'erp_reporting_ts9as01';
const MAIN_VAR = 'REPORTING_TENANT_DATABASE_URL';
const REPORTING = { copy: 'reporting' } as const;

const stub = (vars: Record<string, string>): void => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
};
/** The stand-in URL alone, built at run time (no test names a URL). */
const standInUrl = (...args: Parameters<typeof reportingStandInEnv>): string => {
  const [url] = Object.values(reportingStandInEnv(...args));
  if (!url) throw new Error('no stand-in URL');
  return url;
};

interface Seen {
  app: string;
  tenant: string;
  pid: number;
  source: TenantReadTx['source'];
  asOf: TenantReadTx['asOf'];
  hasSource: boolean;
  hasAsOf: boolean;
}
const SEE = `select current_setting('application_name') as app,
  current_setting('app.tenant_id', true) as tenant, pg_backend_pid() as pid`;
async function see(tx: TenantReadTx): Promise<Seen> {
  const [row] = await tx.query<{ app: string; tenant: string; pid: number }>(SEE);
  if (!row) throw new Error('no row');
  return {
    ...row,
    source: tx.source,
    asOf: tx.asOf,
    hasSource: 'source' in tx,
    hasAsOf: 'asOf' in tx,
  };
}

afterAll(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
});

describe('TS9AS01: getTenantDb(tenantId, role?, { copy: "reporting" })', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });
  beforeEach(() => {
    stub(reportingStandInEnv(tenant.databaseId, NAME));
  });
  afterEach(() => {
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
  });

  const read = (role?: 'client' | 'admin' | 'migrator', opts = REPORTING) =>
    getTenantDb(tenant.tenantId, role, opts).read(see);

  /** Connections of this file's name in the cluster, once closing ones are gone (up to 3 s). */
  const openOfName = async (settle: boolean): Promise<number> => {
    const count = () =>
      withConn('client', tenant.target, async (c) => {
        const [row] = await c.query<{ n: number }>(
          'select count(*)::int as n from pg_stat_activity where application_name = $1',
          [NAME],
        );
        return row?.n ?? -1;
      });
    let n = await count();
    for (let i = 0; settle && n > 0 && i < 30; i++) {
      await new Promise((r) => setTimeout(r, 100));
      n = await count();
    }
    return n;
  };

  /**
   * Every open connection of the reporting pool, by ten probes held at once: each pid with the
   * tenant its session holds outside a transaction.
   */
  const reportingConnections = async () =>
    Promise.all(
      Array.from({ length: 10 }, () =>
        poolProbe<{ pid: number; tenant: string | null }>(
          tenant.databaseId,
          `select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant,
                  pg_sleep(0.1)::text as slept`,
          undefined,
          REPORTING,
        ),
      ),
    ).then((rows) => rows.flat());

  const expectNoTenantOn = async (pid: number) => {
    const connections = await reportingConnections();
    expect(connections.map((c) => c.pid)).toContain(pid);
    for (const c of connections) expect(['', null]).toContain(c.tenant);
  };

  it('a read of role client runs on the usable copy with source "reporting" and asOf, the tenant set', async () => {
    const state = await reportingState(tenant.databaseId);
    expect(state).toMatchObject({ usable: true, lagSeconds: 0 });
    expect(state.reason).toBeUndefined();
    const seen = await read('client');
    expect(seen.app).toBe(NAME);
    expect(seen.tenant).toBe(tenant.tenantId);
    expect(seen.source).toBe('reporting');
    expect(seen.asOf).toBeInstanceOf(Date);
    // The default role is the process role, client.
    expect((await read()).app).toBe(NAME);
  });

  it('without the option nothing changes: the database itself, no source and no asOf', async () => {
    const seen = await getTenantDb(tenant.tenantId).read(see);
    expect(seen.app).not.toBe(NAME);
    expect(seen.tenant).toBe(tenant.tenantId);
    expect(seen.hasSource).toBe(false);
    expect(seen.hasAsOf).toBe(false);
    const handle = getTenantDb(tenant.tenantId, 'client', REPORTING);
    expect(Object.keys(handle).sort()).toEqual(['copy', 'read', 'tenantId']);
    expect(() => getTenantDb(tenant.tenantId, 'client', { copy: 'other' as never })).toThrow(
      TypeError,
    );
  });

  it('admin and migrator with the option read the database itself; the state is not asked and no reporting pool is opened', async () => {
    await endReportingPools();
    expect(await openOfName(true)).toBe(0);
    let asked = 0;
    setReportingProbeForTests(() => {
      asked++;
      return { usable: true, lagSeconds: 0, asOf: new Date() };
    });
    for (const role of ['admin', 'migrator'] as const) {
      const before = Date.now();
      const seen = await read(role);
      expect(seen.app).not.toBe(NAME);
      expect(seen.tenant).toBe(tenant.tenantId);
      expect(seen.source).toBe('main');
      expect(seen.asOf).toBeInstanceOf(Date);
      expect(seen.asOf?.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(seen.asOf?.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    }
    expect(asked).toBe(0);
    expect(await openOfName(false)).toBe(0);
  });

  it('not configured: reportingState says so and the read runs on the database itself with source "main"', async () => {
    vi.stubEnv(MAIN_VAR, '');
    const state = await reportingState(tenant.databaseId);
    expect(state).toMatchObject({ usable: false, lagSeconds: null, reason: 'not_configured' });
    expect(state.asOf).toBeInstanceOf(Date);
    const before = Date.now();
    const seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
    expect(seen.asOf?.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it('each probe result picks the pool: usable the copy with its asOf, lag and error the database itself', async () => {
    const asOf = new Date('2026-12-01T10:00:00.000Z');
    setReportingProbeForTests(() => ({ usable: true, lagSeconds: 12, asOf }));
    expect(await reportingState(tenant.databaseId)).toEqual({ usable: true, lagSeconds: 12, asOf });
    let seen = await read('client');
    expect(seen.app).toBe(NAME);
    expect(seen.source).toBe('reporting');
    expect(seen.asOf?.toISOString()).toBe(asOf.toISOString());

    setReportingProbeForTests(async () => ({
      usable: false,
      lagSeconds: 900,
      asOf,
      reason: 'lag',
    }));
    expect((await reportingState(tenant.databaseId)).reason).toBe('lag');
    seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
    expect(seen.asOf?.getTime()).toBeGreaterThan(asOf.getTime());

    setReportingProbeForTests(() => ({
      usable: false,
      lagSeconds: null,
      asOf: new Date(),
      reason: 'error',
    }));
    seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');

    // A probe that throws is an error, never a rejection.
    setReportingProbeForTests(() => {
      throw new Error('probe failed');
    });
    expect(await reportingState(tenant.databaseId)).toMatchObject({
      usable: false,
      reason: 'error',
    });
    expect((await read('client')).source).toBe('main');
    await expect(reportingState(42 as never)).resolves.toMatchObject({ reason: 'error' });
  });

  it('a check slower than 2 s is an error and the read runs on the database itself', async () => {
    let answers: NodeJS.Timeout | undefined;
    setReportingProbeForTests(
      () =>
        new Promise((resolve) => {
          answers = setTimeout(
            () => resolve({ usable: true, lagSeconds: 0, asOf: new Date() }),
            4000,
          );
        }),
    );
    // It would answer into the next file of this worker.
    onTestFinished(() => clearTimeout(answers));
    const started = Date.now();
    const seen = await read('client');
    expect(Date.now() - started).toBeLessThan(3500);
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
    expect((await reportingState(tenant.databaseId)).reason).toBe('error');
  }, 15_000);

  it('a stand-in from the admin URL or of another database is refused (error) and the read runs on the database itself', async () => {
    setReportingProbeForTests(() => ({ usable: true, lagSeconds: 0, asOf: new Date() }));
    vi.stubEnv(MAIN_VAR, standInUrl('main', NAME, tenant.databaseId, 'admin'));
    expect(await reportingState('main')).toMatchObject({ usable: false, reason: 'error' });
    let seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');

    // Another database: a further tenant database of the run, else the cluster's `postgres`.
    const other = tenantDatabases().find((d) => d.id !== tenant.databaseId);
    let url: string;
    if (other) {
      url = standInUrl('main', NAME, other.id);
    } else {
      const parsed = new URL(standInUrl('main', NAME, tenant.databaseId));
      parsed.pathname = '/postgres';
      url = parsed.toString();
    }
    vi.stubEnv(MAIN_VAR, url);
    expect(await reportingState('main')).toMatchObject({ usable: false, reason: 'error' });
    seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
  });

  // TS9A-MERGE review: the case above is refused by two parts of the proof at once (the admin role
  // fails the role-safety check here and is not the client's user), so it passes with either one
  // missing. These two are refused by one part each.
  it('each part of the proof of a copy refuses on its own: another role that is safe (erp_dispatch) on the same database, and the very user and database of the client URL when that role is unsafe', async () => {
    setReportingProbeForTests(() => ({ usable: true, lagSeconds: 0, asOf: new Date() }));
    const clientUser = new URL(standInUrl('main', NAME)).username;
    // The stand-in as erp_dispatch: it passes the role-safety check, so only "the same user as the
    // client URL" refuses it.
    const dispatch = new URL(
      loadDbEnv('dispatch', commandEnv(undefined)).tenantUrls[tenant.databaseId] as string,
    );
    const asDispatch = new URL(standInUrl('main', NAME, tenant.databaseId));
    asDispatch.username = dispatch.username;
    asDispatch.password = dispatch.password;
    expect(asDispatch.username).not.toBe(clientUser);
    expect(await unsafeReason(asDispatch.toString(), 'client')).toBeNull();
    vi.stubEnv(MAIN_VAR, asDispatch.toString());
    expect(await reportingState('main')).toMatchObject({ usable: false, reason: 'error' });
    const seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');

    // The client URL itself as an unsafe role (the local superuser) and, as its copy, the same
    // user on the same database: only the role-safety check refuses it. No read is made here: the
    // database itself would be read as that role.
    stub(unsafeDbEnv('superuser'));
    const unsafe = new URL(
      loadDbEnv('client', commandEnv(undefined)).tenantUrls[tenant.databaseId] as string,
    );
    expect(unsafe.username).not.toBe(clientUser);
    unsafe.searchParams.set('application_name', NAME);
    expect(await unsafeReason(unsafe.toString(), 'client')).toBe('superuser');
    vi.stubEnv(MAIN_VAR, unsafe.toString());
    expect(await reportingState('main')).toMatchObject({ usable: false, reason: 'error' });
  });

  it('the copy has statement_timeout REPORTING_STATEMENT_TIMEOUT_MS (30 s by default), capped by the deadline', async () => {
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    const timeoutOf = (opts?: typeof REPORTING) =>
      getTenantDb(tenant.tenantId, 'client', opts).read(async (tx) => {
        const [row] = await tx.query<{ app: string; limit: string }>(
          `select current_setting('application_name') as app,
                  current_setting('statement_timeout') as limit`,
        );
        return row;
      });
    vi.stubEnv('REPORTING_STATEMENT_TIMEOUT_MS', '');
    expect(await timeoutOf(REPORTING)).toEqual({ app: NAME, limit: '30s' });
    vi.stubEnv('REPORTING_STATEMENT_TIMEOUT_MS', '1234');
    expect(await timeoutOf(REPORTING)).toEqual({ app: NAME, limit: '1234ms' });
    vi.stubEnv('REPORTING_STATEMENT_TIMEOUT_MS', 'nonsense');
    expect((await timeoutOf(REPORTING))?.limit).toBe('30s');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '7000');
    expect((await timeoutOf(REPORTING))?.limit).toBe('7s');
    // The database itself keeps its own limit.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '4321');
    expect((await timeoutOf())?.limit).toBe('4321ms');
  });

  it('tx.storage is read on the copy too', async () => {
    const storage = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
      expect((await see(tx)).app).toBe(NAME);
      return tx.storage;
    });
    expect(storage).toEqual({ records: testRecordLayout(), types: {} });
  });

  it('no tenant is left on the copy connection after a read, a timeout or a throw', async () => {
    const db = getTenantDb(tenant.tenantId, 'client', REPORTING);

    const seen = await db.read(see);
    expect(seen.app).toBe(NAME);
    await expectNoTenantOn(seen.pid);

    // A short deadline still ends a read on the copy.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '300');
    let timedPid = 0;
    await expect(
      db.read(async (tx) => {
        const s = await see(tx);
        expect(s.app).toBe(NAME);
        timedPid = s.pid;
        await tx.query('select pg_sleep(2)');
      }),
    ).rejects.toBeInstanceOf(TransactionTimeoutError);
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    expect(timedPid).toBeGreaterThan(0);
    await expectNoTenantOn(timedPid);

    let thrownPid = 0;
    await expect(
      db.read(async (tx) => {
        const s = await see(tx);
        expect(s.app).toBe(NAME);
        thrownPid = s.pid;
        throw new Error('fn failed');
      }),
    ).rejects.toThrow('fn failed');
    await expectNoTenantOn(thrownPid);
  });

  it('a variable for a database id the tenant does not use opens no connection', async () => {
    vi.stubEnv(MAIN_VAR, '');
    stub(reportingStandInEnv('zz', NAME, tenant.databaseId));
    await endReportingPools();
    expect(await openOfName(true)).toBe(0);
    const seen = await read('client');
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
    expect(await openOfName(false)).toBe(0);
  });

  it('commitChange with a reporting handle rejects with TypeError and writes nothing', async () => {
    const request = newTenantId();
    let ran = false;
    const change: Change<number> = {
      actor: { userId: null, staffId: newTenantId(), requestId: request },
      action: 'test.write',
      object: { kind: 'test', id: request },
      authorize: async () => {
        ran = true;
      },
      validate: async () => {},
      apply: async () => 1,
      audit: () => ({ request }),
      events: () => [{ topic: 'test.reporting', payload: { request } }],
    };
    for (const role of ['client', 'admin'] as const) {
      const failure = commitChange(getTenantDb(tenant.tenantId, role, REPORTING), change);
      await expect(failure).rejects.toThrow(new TypeError('the reporting copy is read-only'));
    }
    // Before any lookup: a tenant with no platform row gets the same refusal.
    await expect(
      commitChange(getTenantDb(newTenantId(), 'client', REPORTING), change),
    ).rejects.toThrow(new TypeError('the reporting copy is read-only'));
    // The outbox-only transactions are refused the same way.
    await expect(
      markEventDone(getTenantDb(tenant.tenantId, 'client', REPORTING), newTenantId(), 'x', null),
    ).rejects.toThrow(new TypeError('the reporting copy is read-only'));
    expect(ran).toBe(false);
    const counts = await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const [row] = await c.query(
        `select (select count(*) from tenant.audit_log where request_id = $1)::int as audit,
                (select count(*) from tenant.outbox where payload->>'request' = $1)::int as outbox`,
        [request],
      );
      await c.query('rollback');
      return row;
    });
    expect(counts).toEqual({ audit: 0, outbox: 0 });
  });
});
