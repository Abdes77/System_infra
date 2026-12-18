// TS9AS04 (design part-32 2.15, autobuild/SPEC.md Q32.8, KR1): the reporting copy against a real
// PostgreSQL hot standby. Run only by `pnpm test:replica` (ERP_REPLICA_TESTS=1), which starts the
// standby of the local cluster on port 5434 (`pnpm db:replica`), hands its `erp_client` URL to this
// file as REPORTING_TENANT_DATABASE_URL and stops it afterwards. No probe is injected: the state
// is the real measurement of the standby's replay.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, TestTenant } from '../src/contract.ts';
import { commitChange, getTenantDb, reportingState } from '../src/index.ts';
import {
  createTestTenant,
  endReportingPools,
  newTenantId,
  purgeTenant,
  setReportingProbeForTests,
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

afterAll(async () => {
  setReportingProbeForTests(null);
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
});
