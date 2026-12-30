// The fixture of two regions (track TS7B, step TS7BS10; `twoRegions` of two-regions.ts): a tenant of
// each region is read and written through `getTenantDb` in its own database, `na1` only through its
// sealed credential; the North American environment holds no `main`; no error names a URL or a key.
//
// The client role is asked only under the environment of the tenant's own region. What it gets
// under another region's environment is the guard of TS7BS12 and is not asserted here.
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerRegionDatabase } from '../../../../tools/db/regions-target.mjs';
import type { Change, DbRole, TestTenant } from '../../src/contract.ts';
import { loadDbEnv, localDbEnv, tenantUrlOf } from '../../src/env.ts';
import { platformApi } from '../../src/platform-api.ts';
import { dispatchDatabaseIds } from '../../src/queue.ts';
import { tenantDatabaseIds } from '../../src/registry.ts';
import { loadSecretKeys } from '../../src/seal.ts';
import { getTenantDb, openTenantPool } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { passwordsOf } from '../../src/url-scrub.ts';
import { commitChange } from '../../src/write-path.ts';
import { psql } from '../dated/scratch.ts';
import {
  type DeployedRegion,
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from './two-regions.ts';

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

/** The environment of a deployment of `region`, in this process until the case ends. */
function deploy(region: DeployedRegion): void {
  for (const [name, value] of Object.entries(regions.stub(region))) vi.stubEnv(name, value);
}

function change(request: string): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.regions',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'written',
    audit: () => ({ request }),
    events: () => [{ topic: 'test.regions', payload: { request } }],
  };
}

/** Where `getTenantDb` reads the tenant, and the requests written for it there. */
async function seen(tenant: TestTenant, role: DbRole) {
  return getTenantDb(tenant.tenantId, role).read(async (tx) => {
    const [db] = await tx.query<{ name: string; login: string }>(
      'select current_database() as name, session_user as login',
    );
    const rows = await tx.query<{ request: string }>(
      `select payload->>'request' as request from tenant.outbox
        where tenant_id = $1::uuid and topic = 'test.regions' order by request`,
      [tx.tenantId],
    );
    return { ...db, requests: rows.map((row) => row.request) };
  });
}
const write = (tenant: TestTenant, role: DbRole, request: string) =>
  commitChange(getTenantDb(tenant.tenantId, role), change(request));

/** The error of `run`; its message, stack and JSON name no URL, password or key of the fixture. */
async function failure(run: () => unknown): Promise<Error> {
  try {
    await run();
  } catch (error) {
    const e = error as Error;
    const text = `${e.message}\n${e.stack ?? ''}\n${JSON.stringify(e)}`;
    expect(text).not.toMatch(/postgre(?:s|sql):\/\//i);
    for (const region of ['eu', 'na'] as const) {
      for (const value of Object.values(regions.env(region)).filter((v) => v !== region)) {
        for (const secret of [value ?? '', ...passwordsOf(value ?? '')]) {
          expect(text).not.toContain(secret.replace(/^k1:/, ''));
        }
      }
    }
    return e;
  }
  throw new Error('expected an error');
}

const exists = (name: string): boolean =>
  psql(`select count(*) from pg_database where datname = '${name}'`) === '1';

beforeAll(async () => {
  regions = await twoRegions();
  [eu, na] = await Promise.all([regions.createTenant('eu'), regions.createTenant('na')]);
}, SCRATCH_TIMEOUT_MS);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

describe('twoRegions', () => {
  it('registers na1 beside main: active, accepting, its own id, sealed credentials, na open', async () => {
    const rows = await regions.sql(
      'platform',
      `select d.id, d.region, d.kind, d.state, d.accepts_new,
              array(select c.role from platform.database_credentials c
                     where c.database_id = d.id order by c.role) as roles
         from platform.databases d order by d.id`,
    );
    const open = { kind: 'shared', state: 'active', accepts_new: true };
    expect(rows).toEqual([
      { id: 'main', region: 'eu', ...open, roles: [] },
      { id: 'na1', region: 'na', ...open, roles: ['admin', 'client', 'migrator', 'ops'] },
    ]);
    for (const [where, id] of [
      ['eu', 'main'],
      ['na', 'na1'],
    ] as const) {
      const text = `select current_database() as name, value from hosting.settings where key = 'database_id'`;
      const name = where === 'eu' ? regions.euDatabase : regions.naDatabase;
      expect(await regions.sql(where, text)).toEqual([{ name, value: id }]);
    }
    expect(await platformApi('client', regions.env('eu')).regions_open()).toContain('na');
  });

  it('the na environment names no main and no tenant URL but the one of its dispatcher', async () => {
    deploy('na');
    expect(process.env.APP_REGION).toBe('na');
    const named = Object.keys(process.env).filter((name) => /TENANT_DATABASE_URL/.test(name));
    expect(named).toEqual(['DISPATCH_TENANT_DATABASE_URL_NA1']);
    for (const role of ['client', 'dispatch'] as const) {
      expect(tenantUrlOf(role, 'main'), role).toBeUndefined();
    }
    expect(loadDbEnv('client').tenantUrls).toEqual({});
    expect(dispatchDatabaseIds()).toEqual(['na1']);
    expect(await tenantDatabaseIds({ role: 'client', region: 'na' })).toEqual(['na1']);
  });

  it('the eu environment is that of today: main by its URL, na1 by its credential only', async () => {
    deploy('eu');
    expect(process.env.APP_REGION).toBeUndefined();
    for (const role of ['client', 'admin', 'migrator', 'dispatch'] as const) {
      expect(Object.keys(loadDbEnv(role).tenantUrls), role).toEqual(['main']);
    }
    expect(dispatchDatabaseIds()).toEqual(['main']);
    expect(await tenantDatabaseIds({ role: 'admin' })).toEqual(['main', 'na1']);
  });

  it('as client, a tenant of each region is read and written in its own database', async () => {
    for (const [region, tenant, name] of [
      ['eu', eu, regions.euDatabase],
      ['na', na, regions.naDatabase],
    ] as const) {
      deploy(region);
      expect(await write(tenant, 'client', 'by client')).toBe('written');
      expect(await seen(tenant, 'client')).toEqual({
        name,
        login: 'erp_client',
        requests: ['by client'],
      });
      vi.unstubAllEnvs();
    }
  });

  it('as admin under eu, both tenants are read and written, each in its own database only', async () => {
    deploy('eu');
    for (const [tenant, name] of [
      [eu, regions.euDatabase],
      [na, regions.naDatabase],
    ] as const) {
      expect(await write(tenant, 'admin', 'by admin')).toBe('written');
      expect(await seen(tenant, 'admin')).toMatchObject({ name, login: 'erp_admin' });
      expect((await seen(tenant, 'admin')).requests).toContain('by admin');
    }
    // The owner's count, with the tenant set: the other database holds no row of the tenant.
    for (const [tenant, where, count] of [
      [eu, 'eu', 1],
      [eu, 'na', 0],
      [na, 'eu', 0],
      [na, 'na', 1],
    ] as const) {
      await regions.sql(where, 'begin');
      await regions.sql(where, `select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await regions.sql(
        where,
        `select count(*)::int as n from tenant.audit_log
          where tenant_id = $1::uuid and request_id = 'by admin'`,
        [tenant.tenantId],
      );
      await regions.sql(where, 'rollback');
      expect(rows, `${tenant.databaseId} in ${where}`).toEqual([{ n: count }]);
    }
  });

  it('a tenant of ca gets a database of its own, which na serves', async () => {
    const [first, second] = await Promise.all([
      regions.createTenant('ca'),
      regions.createTenant('ca'),
    ]);
    expect([first.databaseId, second.databaseId]).toEqual(['ca1', 'ca1']);
    expect(first.target).toBe('tenant:ca1');
    deploy('na');
    expect(await write(first, 'client', 'by client')).toBe('written');
    const { name, requests } = await seen(first, 'client');
    expect(requests).toEqual(['by client']);
    expect([regions.euDatabase, regions.naDatabase]).not.toContain(name);
    expect(await tenantDatabaseIds({ role: 'client' })).toEqual(['ca1', 'na1']);
  });

  it('no error names a URL, a password or a key', async () => {
    deploy('na');
    expect((await failure(() => openTenantPool('main', 'client'))).message).toContain('main');
    await failure(() => loadDbEnv('admin'));
    vi.stubEnv('DATABASE_SECRET_KEYS', `k2:${randomBytes(32).toString('base64')}`);
    await failure(() => getTenantDb(na.tenantId, 'client').read(async () => {}));
    vi.stubEnv('DATABASE_SECRET_KEYS', undefined);
    await failure(() => write(na, 'client', 'no'));
    // A row that is there with another region, kind or host is refused, not changed.
    const refused = await failure(() =>
      registerRegionDatabase(
        { unsafe: (text: string, params?: unknown[]) => regions.sql('platform', text, params) },
        {
          id: 'na1',
          region: 'eu',
          name: regions.naDatabase,
          vars: regions.env('eu'),
          keys: loadSecretKeys(regions.env('eu')),
        },
      ),
    );
    expect(refused.message).toContain('not as a shared local database of region eu');
  });

  it(
    'a second fixture is apart from the first; it removes what a killed run left, and itself',
    async () => {
      const old = `erp_tworeg_${Math.floor(Date.now() / 1000) - 1000}_${randomBytes(4).toString('hex')}_eu`;
      psql(`create database "${old}" owner erp_migrator`);
      const other = await twoRegions();
      try {
        expect(exists(old)).toBe(false);
        const names = [other.euDatabase, other.naDatabase];
        expect(names.map(exists)).toEqual([true, true]);
        expect(other.env('eu').DATABASE_SECRET_KEYS).not.toBe(
          regions.env('eu').DATABASE_SECRET_KEYS,
        );
        // Neither knows the tenants of the other, and neither names a database of the test run.
        const theirs = platformApi('client', other.env('na'));
        expect(await theirs.tenant_runtime(na.tenantId)).toBeNull();
        const shared = loadDbEnv('client', localDbEnv('test')).platformUrl;
        expect(Object.values(other.env('na'))).not.toContain(shared);
        await other.drop();
        expect(names.map(exists)).toEqual([false, false]);
        await other.drop();
        expect([regions.euDatabase, regions.naDatabase].map(exists)).toEqual([true, true]);
        deploy('na');
        expect(await seen(na, 'client')).toMatchObject({ name: regions.naDatabase });
      } finally {
        await other.drop();
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});
