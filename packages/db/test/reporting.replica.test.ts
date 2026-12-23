// TS9AS04 (design part-32 2.15, autobuild/SPEC.md Q32.8, KR1): the reporting copy against a real
// PostgreSQL hot standby. Run only by `pnpm test:replica` (ERP_REPLICA_TESTS=1), which starts the
// standby of the local cluster on port 5434 (`pnpm db:replica`), hands its `erp_client` URL to this
// file as REPORTING_TENANT_DATABASE_URL and stops it afterwards. No probe is injected: the state
// is the real measurement of the standby's replay.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Change, Row, TestTenant } from '../src/contract.ts';
import { setHosting } from '../src/copy/hosting.ts';
import { reportingCopySees } from '../src/copy/reporting-copy.ts';
import { commitChange, getTenantDb, reportingState } from '../src/index.ts';
import {
  createTestTenant,
  endReportingPools,
  LOCAL_SUPERUSER,
  newTenantId,
  purgeTenant,
  setReportingProbeForTests,
  withConn,
} from '../src/testing.ts';

const REPORTING = { copy: 'reporting' } as const;
const STANDBY_PORT = '5434';
const CATCH_UP_MS = 30_000;
/** The limit of a case that waits for the standby: the catch-up and some room. */
const WAITS_MS = CATCH_UP_MS + 15_000;

/** The standby's URL, set by `pnpm test:replica`; never printed. */
function standbyUrl(): string {
  const value = process.env.REPORTING_TENANT_DATABASE_URL;
  if (!value) throw new Error('REPORTING_TENANT_DATABASE_URL is not set: run pnpm test:replica');
  return value;
}

/**
 * One statement on the standby itself as the local superuser of `pnpm db:setup` (the standby's URL
 * with that user, built at run time): only it may pause and resume the standby's replay.
 */
async function onStandby<R extends Row = Row>(text: string): Promise<R[]> {
  const url = new URL(standbyUrl());
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql.unsafe(text);
    return rows.map((row) => ({ ...row })) as unknown as R[];
  } finally {
    await sql.end({ timeout: 5 });
  }
}

afterAll(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
});

describe('TS9AS04: the reporting copy on a real hot standby', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    const url = new URL(standbyUrl());
    expect(url.port).toBe(STANDBY_PORT);
    expect(url.username).toBe('erp_client');
    expect(url.searchParams.get('application_name')).toBe('erp_reporting');
    tenant = await createTestTenant();
    expect(tenant.databaseId).toBe('main');
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Polls `reportingState('main')` (a fresh check each time) until usable with lag 0. */
  async function caughtUp(): Promise<void> {
    const deadline = Date.now() + CATCH_UP_MS;
    let last: Awaited<ReturnType<typeof reportingState>> | undefined;
    while (Date.now() < deadline) {
      setReportingProbeForTests(null);
      last = await reportingState('main');
      if (last.usable && last.lagSeconds === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`the standby did not catch up within 30 s: ${JSON.stringify(last)}`);
  }

  it(
    'a read of the reporting handle runs on the standby: pg_is_in_recovery() is true, source "reporting"',
    async () => {
      await caughtUp();
      const seen = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
        const [row] = await tx.query<{ recovery: boolean; app: string; tenant: string }>(
          `select pg_is_in_recovery() as recovery, current_setting('application_name') as app,
                current_setting('app.tenant_id', true) as tenant`,
        );
        return { ...row, source: tx.source, asOf: tx.asOf };
      });
      expect(seen.recovery).toBe(true);
      expect(seen.app).toBe('erp_reporting');
      expect(seen.tenant).toBe(tenant.tenantId);
      expect(seen.source).toBe('reporting');
      expect(seen.asOf).toBeInstanceOf(Date);

      // Without the option the read stays on the database itself, which is not in recovery.
      const main = await getTenantDb(tenant.tenantId).read(async (tx) => {
        const [row] = await tx.query<{ recovery: boolean }>(
          'select pg_is_in_recovery() as recovery',
        );
        return row?.recovery;
      });
      expect(main).toBe(false);
    },
    WAITS_MS,
  );

  it('a write sent straight to the standby as erp_client is refused by PostgreSQL with 25006', async () => {
    const sql = postgres(standbyUrl(), { max: 1, onnotice: () => {} });
    try {
      const [row] = await sql<{ recovery: boolean }[]>`select pg_is_in_recovery() as recovery`;
      expect(row?.recovery).toBe(true);
      const write = sql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenant.tenantId}, true)`;
        await tx`insert into tenant.user_roles (tenant_id, user_id, role_id)
                 values (${tenant.tenantId}::uuid, ${newTenantId()}::uuid, ${newTenantId()}::uuid)`;
      });
      await expect(write).rejects.toMatchObject({ code: '25006' });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it(
    'a row written on the primary through commitChange is read on the standby once caught up',
    async () => {
      const request = newTenantId();
      const userId = newTenantId();
      const roleId = newTenantId();
      const change: Change<string> = {
        actor: { userId: null, staffId: newTenantId(), requestId: request },
        action: 'test.replica',
        object: { kind: 'test', id: request },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await tx.query(
            'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)',
            [tx.tenantId, userId, roleId],
          );
          return roleId;
        },
        audit: () => ({ request }),
        events: () => [{ topic: 'test.replica', payload: { request } }],
      };
      expect(await commitChange(getTenantDb(tenant.tenantId), change)).toBe(roleId);

      await caughtUp();
      const seen = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
        const [row] = await tx.query<{ recovery: boolean; roles: number; events: number }>(
          `select pg_is_in_recovery() as recovery,
                (select count(*) from tenant.user_roles
                  where user_id = $1::uuid and role_id = $2::uuid)::int as roles,
                (select count(*) from tenant.outbox where payload->>'request' = $3)::int as events`,
          [userId, roleId, request],
        );
        return { ...row, source: tx.source };
      });
      expect(seen).toEqual({ recovery: true, roles: 1, events: 1, source: 'reporting' });
    },
    WAITS_MS,
  );

  // TS9A-MERGE review: the measurement itself, no probe. The cases above never see a standby that
  // is behind, and the other suites force that state through the probe, past `reportingState`'s
  // own arithmetic.
  it(
    'a standby that is behind: its lag is measured from its replay time and asOf is that time; past REPORTING_MAX_LAG_SECONDS the state is "lag" and the read runs on the database itself',
    async () => {
      await caughtUp();
      const userId = newTenantId();
      const roleId = newTenantId();
      const change: Change<string> = {
        actor: { userId: null, staffId: newTenantId(), requestId: newTenantId() },
        action: 'test.replica',
        object: { kind: 'test', id: roleId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await tx.query(
            'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)',
            [tx.tenantId, userId, roleId],
          );
          return roleId;
        },
        audit: () => ({ roleId }),
        events: () => [{ topic: 'test.replica', payload: { roleId } }],
      };
      /** Where a read with the option ran, whether it sees the row, and what it says of itself. */
      const read = () =>
        getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
          const [row] = await tx.query<{ recovery: boolean; roles: number }>(
            `select pg_is_in_recovery() as recovery,
                    (select count(*) from tenant.user_roles
                      where user_id = $1::uuid and role_id = $2::uuid)::int as roles`,
            [userId, roleId],
          );
          return { ...row, source: tx.source, asOf: tx.asOf?.getTime() };
        });
      const freshState = () => {
        // Empties the kept state, so the next one is measured.
        setReportingProbeForTests(null);
        return reportingState('main');
      };

      await onStandby('select pg_wal_replay_pause()');
      try {
        for (let i = 0; i < 100; i += 1) {
          const [row] = await onStandby<{ state: string }>(
            'select pg_get_wal_replay_pause_state() as state',
          );
          if (row?.state === 'paused') break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const paused = await onStandby<{ state: string }>(
          'select pg_get_wal_replay_pause_state() as state',
        );
        expect(paused[0]?.state).toBe('paused');
        const pausedAt = Date.now();
        // Written on the primary and not replayed: the standby is behind from here on.
        expect(await commitChange(getTenantDb(tenant.tenantId), change)).toBe(roleId);

        // Behind, within the limit (300 s unless set): still the standby, and it says how old.
        vi.stubEnv('REPORTING_MAX_LAG_SECONDS', '');
        const behind = await freshState();
        expect(behind.usable).toBe(true);
        expect(behind.reason).toBeUndefined();
        expect(behind.lagSeconds).toBeGreaterThan(0);
        expect(behind.lagSeconds).toBeLessThan(300);
        // Up to its last replayed transaction, which is before the pause, never the time of the check.
        expect(behind.asOf.getTime()).toBeLessThanOrEqual(pausedAt);
        const old = await read();
        expect(old).toEqual({
          recovery: true,
          roles: 0,
          source: 'reporting',
          asOf: behind.asOf.getTime(),
        });

        // Past the limit: not usable, reason `lag`, and the read runs on the database itself.
        vi.stubEnv('REPORTING_MAX_LAG_SECONDS', '1');
        while (Date.now() - behind.asOf.getTime() < 1300) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const late = await freshState();
        expect(late.usable).toBe(false);
        expect(late.reason).toBe('lag');
        expect(late.lagSeconds).toBeGreaterThan(1);
        expect(late.asOf.getTime()).toBe(behind.asOf.getTime());
        const fresh = await read();
        expect(fresh.recovery).toBe(false);
        expect(fresh.roles).toBe(1);
        expect(fresh.source).toBe('main');
        expect(fresh.asOf).toBeGreaterThanOrEqual(pausedAt);
      } finally {
        vi.unstubAllEnvs();
        await onStandby('select pg_wal_replay_resume()');
      }
      // Replay goes on: the standby catches up and serves the row.
      await caughtUp();
      expect(await read()).toMatchObject({ recovery: true, roles: 1, source: 'reporting' });
    },
    WAITS_MS * 2,
  );

  // TS6A's hosting state on a copy that is behind: `hosting.enter` runs there like on the database.
  it(
    'a standby that still refuses the tenant (a move not replayed yet): the read runs on the database itself, its function once',
    async () => {
      const setState = (state: string | null) =>
        withConn('migrator', 'tenant', (c) =>
          c.query('select hosting.set_state($1::uuid, $2, null)', [tenant.tenantId, state]),
        );
      let runs = 0;
      const read = () =>
        getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
          runs += 1;
          return tx.source;
        });
      await setState('incoming');
      try {
        await caughtUp();
        await onStandby('select pg_wal_replay_pause()');
        await vi.waitFor(async () => {
          const [row] = await onStandby('select pg_get_wal_replay_pause_state() as state');
          expect(row?.state).toBe('paused');
        }, 5_000);
        await setState('active');
        expect(await reportingState('main')).toMatchObject({ usable: true });
        expect(await read()).toBe('main');
        expect(runs).toBe(1);
      } finally {
        await onStandby('select pg_wal_replay_resume()');
        await setState('active');
      }
      await caughtUp();
      expect(await read()).toBe('reporting');
    },
    WAITS_MS * 2,
  );

  // TS6DS06b: what a move asks before its window opens (`copy/reporting-copy.ts`).
  it(
    'reportingCopySees: "behind" until the standby has replayed the hosting row of a move, then "yes"',
    async () => {
      const hosting = (state: 'incoming' | 'active') =>
        withConn('migrator', 'tenant', (lane) => setHosting(lane, tenant.tenantId, state));
      const sees = () => reportingCopySees(tenant.tenantId, 'main', process.env);
      await caughtUp();
      await onStandby('select pg_wal_replay_pause()');
      try {
        await vi.waitFor(async () => {
          const [row] = await onStandby('select pg_get_wal_replay_pause_state() as state');
          expect(row?.state).toBe('paused');
        }, 5_000);
        await hosting('incoming');
        expect(await sees()).toBe('behind');
        await onStandby('select pg_wal_replay_resume()');
        await vi.waitFor(async () => expect(await sees()).toBe('yes'), CATCH_UP_MS);
      } finally {
        await onStandby('select pg_wal_replay_resume()');
        await hosting('active');
      }
      await caughtUp();
      expect(await sees()).toBe('behind');
    },
    WAITS_MS * 2,
  );

  // TS9A-MERGE review. The last case of this file: it ends this standby's life as a standby
  // (`pnpm test:replica` stops and removes it afterwards in every case).
  it(
    'a standby that was promoted is no copy any more: it is not in recovery and not the database itself, so the state is "error" and the read runs on the database itself',
    async () => {
      await caughtUp();
      const userId = newTenantId();
      const roleId = newTenantId();
      const change: Change<string> = {
        actor: { userId: null, staffId: newTenantId(), requestId: newTenantId() },
        action: 'test.replica',
        object: { kind: 'test', id: roleId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await tx.query(
            'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)',
            [tx.tenantId, userId, roleId],
          );
          return roleId;
        },
        audit: () => ({ roleId }),
        events: () => [{ topic: 'test.replica', payload: { roleId } }],
      };

      await onStandby('select pg_promote(true, 60)');
      const [promoted] = await onStandby<{ recovery: boolean }>(
        'select pg_is_in_recovery() as recovery',
      );
      expect(promoted?.recovery).toBe(false);
      // Written on the database itself after the promotion: the promoted server never gets it.
      expect(await commitChange(getTenantDb(tenant.tenantId), change)).toBe(roleId);
      const [there] = await onStandby<{ roles: number }>(
        `select count(*)::int as roles from tenant.user_roles where role_id = '${roleId}'::uuid`,
      );
      expect(there?.roles).toBe(0);

      setReportingProbeForTests(null);
      const state = await reportingState('main');
      expect(state.usable).toBe(false);
      expect(state.reason).toBe('error');
      const seen = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
        const [row] = await tx.query<{ app: string; roles: number }>(
          `select current_setting('application_name') as app,
                  (select count(*) from tenant.user_roles
                    where user_id = $1::uuid and role_id = $2::uuid)::int as roles`,
          [userId, roleId],
        );
        return { ...row, source: tx.source };
      });
      expect(seen.app).not.toBe('erp_reporting');
      expect(seen).toMatchObject({ roles: 1, source: 'main' });
    },
    WAITS_MS * 3,
  );
});
