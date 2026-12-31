// The region guard while the platform answers but refuses the list of databases (docs/design/
// part-31.md 2.18; docs/DECISIONS.md, TS7B's fifth merge of main): in the control plane's deployment
// `main`, its own database, goes on; every other database, also one the environment names, is
// refused with the list's own error, no row is asked in its place and no pool is made. A platform
// that does not answer, and what is remembered: guard.test.ts too.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { expireFeed } from '../../src/change-feed.ts';
import { setDbRole } from '../../src/db-role.ts';
import { servesDatabase } from '../../src/region-sweep.ts';
import { databaseRegion, resetRegistryCaches } from '../../src/registry.ts';
import { endTenantPools, getTenantDb } from '../../src/tenant-db.ts';
import { recorded, resetRecorded } from './recording.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

vi.mock('postgres', async (importOriginal) =>
  (await import('./recording.ts')).recordPostgres(await importOriginal<{ default: unknown }>()),
);

/** What the next reads of the list fail with, before they reach the platform. */
const list = vi.hoisted(() => ({ fails: null as Error | null }));
vi.mock('../../src/platform-api.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/platform-api.ts')>();
  return {
    ...real,
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      const read = () => (list.fails ? Promise.reject(list.fails) : api.databases_list());
      return { ...api, databases_list: read };
    },
  };
});

const LIST = 'platform_api.databases_list()';
const ROW = 'platform_api.database_region(text)';

let regions: TwoRegions;
const tenants = {} as Record<'eu' | 'na', string>;

const right = (what: 'grant' | 'revoke', fn: string, role = 'erp_client') =>
  regions.sql(
    'platform',
    `${what} execute on function ${fn} ${what === 'grant' ? 'to' : 'from'} ${role}`,
  );

beforeAll(async () => {
  regions = await twoRegions();
  for (const region of ['eu', 'na'] as const) {
    tenants[region] = (await regions.createTenant(region)).tenantId;
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  resetRegistryCaches();
  await endTenantPools();
  resetRecorded();
  await right('revoke', LIST);
});

afterEach(async () => {
  for (const fn of [LIST, ROW]) await right('grant', fn);
  list.fails = null;
  setDbRole('client');
  vi.unstubAllEnvs();
});

function deploy(region: 'eu' | 'na', more: Record<string, string> = {}): void {
  for (const [name, value] of Object.entries({ ...regions.stub(region), ...more })) {
    vi.stubEnv(name, value);
  }
}
const euUrl = () => String(regions.env('eu').CLIENT_TENANT_DATABASE_URL);
const read = (region: 'eu' | 'na', role?: 'admin') =>
  getTenantDb(tenants[region], role).read(async (tx) => {
    const [row] = await tx.query<{ name: string }>('select current_database() as name');
    return row?.name;
  });
const failure = (work: Promise<unknown>): Promise<Error & { code?: string }> =>
  work.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: Error) => error,
  );
/** The databases whose row was asked for, and the tenant databases a pool was made of. */
const rows = () =>
  recorded.asked
    .filter((a) => a.login !== 'erp_migrator' && a.text.includes('.database_region'))
    .map((a) => a.params[0]);
const pools = () => recorded.made.filter((c) => c.tenant).map((c) => c.database);

/** Refused with the error of the list, not with that of the row, and no pool was made. */
async function refusedByList(work: Promise<unknown>): Promise<void> {
  const error = await failure(work);
  expect(error.message).toBe('permission denied for function databases_list');
  expect(error.code).toBe('42501');
  expect(pools()).toEqual([]);
}

describe('the list is refused, the platform answers', () => {
  it('main goes on in the control plane, also when no row can be read', async () => {
    deploy('eu');
    await right('revoke', ROW);
    expect(await read('eu')).toBe(regions.euDatabase);
    expect(await read('eu')).toBe(regions.euDatabase);
    expect(await servesDatabase('main')).toBe(true);
    expect(rows()).toEqual([]);
    expect(pools()).toEqual([regions.euDatabase]);
  });

  it('one of another region is refused, though the environment names it, and its turn is not decided', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NA1: euUrl() });
    await refusedByList(read('na'));
    await refusedByList(expireFeed('na1'));
    await refusedByList(servesDatabase('na1'));
    expect(rows()).toEqual([]);
  });

  it('one the environment does not name is refused', async () => {
    deploy('eu');
    await refusedByList(read('na'));
    expect(rows()).toEqual([]);
  });

  it('without a row it is refused: nothing but main counts as eu', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NEVER: euUrl() });
    await refusedByList(expireFeed('never'));
    expect(rows()).toEqual([]);
  });

  it.each(['na', 'ca', 'garbage'])('APP_REGION %s: refused, no row is asked', async (region) => {
    // The environment names both, `main` by mistake.
    const url = euUrl();
    deploy('na', {
      APP_REGION: region,
      CLIENT_TENANT_DATABASE_URL: url,
      CLIENT_TENANT_DATABASE_URL_NA1: url,
    });
    await refusedByList(expireFeed('na1'));
    await refusedByList(expireFeed('main'));
    expect(rows()).toEqual([]);
  });

  it('the staff role asks no region: it reads every database with or without a list', async () => {
    for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
      vi.stubEnv(name, value);
    }
    await right('revoke', LIST, 'erp_admin');
    try {
      setDbRole('admin');
      expect(await read('eu')).toBe(regions.euDatabase);
      expect(await read('na')).toBe(regions.naDatabase);
      expect(rows()).toEqual([]);
    } finally {
      await right('grant', LIST, 'erp_admin');
    }
  });
});

describe('the platform does not answer', () => {
  it('refused with the error of the connection, but for main; no row is asked', async () => {
    deploy('eu', {
      CLIENT_PLATFORM_DATABASE_URL: 'postgres://erp_client:word@127.0.0.1:1/x',
      CLIENT_TENANT_DATABASE_URL_NAMED: euUrl(),
    });
    for (const id of ['named', 'na1']) {
      const error = await failure(databaseRegion(id, 'client'));
      expect(error.code).toBe('ECONNREFUSED');
      expect(`${error.message}${error.stack}`).not.toContain('word@');
    }
    expect(await databaseRegion('main', 'client')).toBe('eu');
    expect(rows()).toEqual([]);
    expect(pools()).toEqual([]);
  });

  it.each(['EPIPE', 'CONNECTION_CLOSED', 'TIMEOUT', '57P01'])(
    '%s of the list refuses a named database, and main alone goes on',
    async (code) => {
      deploy('eu', { CLIENT_TENANT_DATABASE_URL_NA1: euUrl() });
      list.fails = Object.assign(new Error('gone'), { code });
      expect((await failure(read('na'))).code).toBe(code);
      expect(pools()).toEqual([]);
      expect(await read('eu')).toBe(regions.euDatabase);
      expect(rows()).toEqual([]);
    },
  );
});
