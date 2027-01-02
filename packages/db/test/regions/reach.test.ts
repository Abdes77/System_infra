// The two rules of a tenant database side by side (merge of TS7B into T12H, 30 December 2026): the
// region guard (docs/design/part-31.md 2.18) asks the role `client` alone, and background work of the
// staff side opens every database by its reach (src/reach.ts), whatever region it is in. So the staff
// side of the control plane reaches `na1` through the sealed credential of `erp_ops`, a database it has
// no credential for is named with its reason and never passed by, and no reach lets the client through.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_DATABASE_SECRET_KEYS } from '../../../../tools/db/regions-target.mjs';
import type { TestTenant } from '../../src/contract.ts';
import { WrongRegionError } from '../../src/contract.ts';
import { setDbRole } from '../../src/db-role.ts';
import {
  closeTenantUnless,
  commitChange,
  getTenantDb,
  localDatabaseIds,
  servesDatabase,
  staffDatabaseIds,
  TenantReachOffError,
  tenantIsOpen,
  tenantReach,
  withTickReach,
} from '../../src/index.ts';
import { localDispatchIds, queueDatabases } from '../../src/queue.ts';
import { forgetReach } from '../../src/reach.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { openTenantPool } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let regions: TwoRegions;
let eu: TestTenant;
let na: TestTenant;

beforeAll(async () => {
  regions = await twoRegions();
  [eu, na] = await Promise.all([regions.createTenant('eu'), regions.createTenant('na')]);
}, SCRATCH_TIMEOUT_MS);
beforeEach(() => {
  resetRegistryCaches();
  setDbRole('admin');
  deploy({});
  for (const id of ['main', 'na1']) forgetReach(id);
});
afterEach(() => {
  setDbRole('client');
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

/** The staff process of the control plane, whose settings `more` changes. */
function deploy(more: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries({ ...regions.stub('eu'), ...more })) {
    vi.stubEnv(name, value);
  }
}

/** Where background work of the staff side finds the tenant, and as whom. */
const seen = (tenant: TestTenant) =>
  withTickReach(() =>
    getTenantDb(tenant.tenantId).read(async (tx) => {
      const [row] = await tx.query<{ name: string; login: string }>(
        'select current_database() as name, session_user as login',
      );
      return row;
    }),
  );

/** Runs `fn` while the registry holds no credential of `roles` for `na1`. */
async function without(roles: string[], fn: () => Promise<void>): Promise<void> {
  const held = await regions.sql<{ role: string }>(
    'platform',
    `select role from platform.database_credentials where database_id = 'na1' and role = any($1)`,
    [roles],
  );
  expect(held.map((r) => r.role).sort()).toEqual([...roles].sort());
  const rename = (from: string, to: string) =>
    regions.sql(
      'platform',
      `update platform.database_credentials set role = $2 where database_id = 'na1' and role = $1`,
      [from, to],
    );
  for (const role of roles) await rename(role, `x${role}`);
  resetRegistryCaches();
  forgetReach('na1');
  try {
    await fn();
  } finally {
    for (const role of roles) await rename(`x${role}`, role);
    resetRegistryCaches();
    forgetReach('na1');
  }
}

describe('the staff side of the control plane and a database of another region', () => {
  it('opens each region’s database by its reach, `na1` with the sealed credential of erp_ops', async () => {
    expect(await tenantReach('main')).toMatchObject({ role: 'ops' });
    expect(await tenantReach('na1')).toMatchObject({ role: 'ops' });
    expect(await seen(eu)).toEqual({ name: regions.euDatabase, login: 'erp_ops' });
    expect(await seen(na)).toEqual({ name: regions.naDatabase, login: 'erp_ops' });
  });

  it('the last look and the closing of a deletion reach it too, and write there alone', async () => {
    const gone = await regions.createTenant('na');
    expect(await tenantIsOpen(gone.tenantId)).toBe(true);
    const asked: boolean[] = [];
    const keep = (answer: boolean) => async (_tx: unknown, wasOpen: boolean) => {
      asked.push(wasOpen);
      return answer;
    };
    expect(await closeTenantUnless(gone.tenantId, keep(true))).toBe(false);
    expect(await tenantIsOpen(gone.tenantId)).toBe(true);
    expect(await closeTenantUnless(gone.tenantId, keep(false))).toBe(true);
    expect(await tenantIsOpen(gone.tenantId)).toBe(false);
    // Once more, as after a process that died right after the closing: it was closed before.
    expect(await closeTenantUnless(gone.tenantId, keep(true))).toBe(false);
    expect(asked).toEqual([true, true, false]);
    // The migrator sees the rows of one tenant at a time (the forced policy).
    const marks = async (where: 'na' | 'eu') => {
      await regions.sql(where, 'begin');
      await regions.sql(where, `select set_config('app.tenant_id', $1, true)`, [gone.tenantId]);
      const [row] = await regions.sql<{ n: number }>(
        where,
        'select count(*)::int as n from hosting.tenants where tenant_id = $1::uuid',
        [gone.tenantId],
      );
      await regions.sql(where, 'rollback');
      return row?.n;
    };
    expect([await marks('na'), await marks('eu')]).toEqual([1, 0]);
  });

  it('without the credential of erp_ops it is erp_admin; without either it is off, by its name', async () => {
    await without(['ops'], async () => {
      expect(await tenantReach('na1')).toMatchObject({ role: 'admin', why: 'no credential' });
      expect(await seen(na)).toEqual({ name: regions.naDatabase, login: 'erp_admin' });
    });
    await without(['ops', 'admin'], async () => {
      expect(await tenantReach('na1')).toEqual({ role: 'off', why: 'no credential', state: null });
      // In the list all the same, so that who walks it names it.
      expect(await staffDatabaseIds()).toEqual(['main', 'na1']);
      const answers = [
        () => seen(na),
        () => tenantIsOpen(na.tenantId),
        () => closeTenantUnless(na.tenantId, async () => false),
      ];
      for (const answer of answers) {
        const error = await answer().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TenantReachOffError);
        expect((error as Error).message).toContain('"na1" (no credential)');
      }
      expect(await seen(eu)).toMatchObject({ login: 'erp_ops' });
    });
  });

  it('a key that opens no credential is an error, never off', async () => {
    vi.stubEnv('DATABASE_SECRET_KEYS', LOCAL_DATABASE_SECRET_KEYS);
    resetRegistryCaches();
    forgetReach('na1');
    await expect(tenantReach('na1')).rejects.toMatchObject({ name: 'SealError' });
  });

  it('no list leaves a database of another region out for a role of the staff side', async () => {
    vi.stubEnv(
      'DISPATCH_TENANT_DATABASE_URL_NA1',
      regions.stub('na').DISPATCH_TENANT_DATABASE_URL_NA1,
    );
    for (const role of ['admin', 'ops'] as const) {
      expect(await localDatabaseIds({ role }), role).toEqual(['main', 'na1']);
      expect(await servesDatabase('na1', { role }), role).toBe(true);
      expect(await localDispatchIds(undefined, role), role).toEqual(['main', 'na1']);
      expect(
        (await queueDatabases({ role })).map((d) => d.id),
        role,
      ).toEqual(['main', 'na1']);
    }
    expect(await localDatabaseIds({ role: 'client' })).toEqual(['main']);
    expect(await localDispatchIds(undefined, 'client')).toEqual(['main']);
  });
});

describe('the client of a deployment', () => {
  it('is refused another region’s database also inside the scope of a tick', async () => {
    const refused = [
      () => openTenantPool('na1', 'client'),
      () => withTickReach(() => openTenantPool('na1', 'client')),
      () => withTickReach(() => getTenantDb(na.tenantId, 'client').read(async () => 1)),
      () =>
        withTickReach(() =>
          commitChange(getTenantDb(na.tenantId, 'client'), {
            actor: { userId: null, staffId: null, requestId: 'regions-reach' },
            action: 'test.regions',
            object: { kind: 'test', id: 'x' },
            authorize: async () => {},
            validate: async () => {},
            apply: async () => null,
            audit: () => ({}),
            events: () => [],
          }),
        ),
    ];
    for (const open of refused) await expect(open()).rejects.toBeInstanceOf(WrongRegionError);
  });
});
