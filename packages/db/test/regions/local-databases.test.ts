// The two lists client code loops over (docs/design/part-31.md 2.19; TS7BS13): `localDatabaseIds`
// and `localDispatchIds` name the databases of the regions the deployment serves, from the registry
// and from the environment. What the loops do with them is proven where they are
// (packages/server/test/regions/database-loops.test.ts, packages/jobs/test/region-databases.test.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDbRole } from '../../src/db-role.ts';
import { localDatabaseIds } from '../../src/index.ts';
import { localDispatchIds } from '../../src/queue.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

const URL_OF_NONE = 'postgres://erp_client:marker-word@127.0.0.1:1/x';

let regions: TwoRegions;
let lines: string[];

beforeAll(async () => {
  regions = await twoRegions();
  // The first tenant of `ca` adds its database `ca1`, which `na` serves.
  await regions.createTenant('ca');
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  lines = [];
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
});

afterEach(() => {
  setDbRole('client');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The environment of a deployment that names databases of its own region and of the other. */
const named = (region: 'eu' | 'na', prefix: 'CLIENT' | 'DISPATCH') => ({
  ...regions.env(region),
  [`${prefix}_TENANT_DATABASE_URL`]: URL_OF_NONE,
  [`${prefix}_TENANT_DATABASE_URL_NA1`]: URL_OF_NONE,
  [`${prefix}_TENANT_DATABASE_URL_OWN`]: URL_OF_NONE,
});

describe('localDatabaseIds', () => {
  it('names the databases of the served regions, from the registry', async () => {
    expect(await localDatabaseIds({ env: regions.env('eu') })).toEqual(['main']);
    expect(await localDatabaseIds({ env: regions.env('na') })).toEqual(['ca1', 'na1']);
    expect(lines).toEqual([]);
  });

  it('leaves out a named one of another region; one without a row stays in the control plane', async () => {
    expect(await localDatabaseIds({ env: named('eu', 'CLIENT') })).toEqual(['main', 'own']);
    expect(await localDatabaseIds({ env: named('na', 'CLIENT') })).toEqual(['ca1', 'na1']);
    expect(lines).toEqual([]);
  });

  it('as admin, named or the process role, is every region', async () => {
    const env = regions.env('eu');
    expect(await localDatabaseIds({ env, role: 'admin' })).toEqual(['ca1', 'main', 'na1']);
    setDbRole('admin');
    expect(await localDatabaseIds({ env })).toEqual(['ca1', 'main', 'na1']);
    expect(await localDatabaseIds({ env, role: 'client' })).toEqual(['main']);
  });

  it('an unreadable list is one line and the ids the environment names; an unfit region none', async () => {
    const away = { CLIENT_PLATFORM_DATABASE_URL: URL_OF_NONE };
    expect(await localDatabaseIds({ env: { ...named('eu', 'CLIENT'), ...away } })).toEqual([
      'main',
      'na1',
      'own',
    ]);
    expect(await localDatabaseIds({ env: { ...regions.env('na'), ...away } })).toEqual([]);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toMatch(/^regions\.list_failed \{"role":"client","code":"ECONNREFUSED",/);
      expect(line).not.toContain('marker-word');
    }
    lines.length = 0;
    const env = { ...named('eu', 'CLIENT'), APP_REGION: 'postgres://u:secret@h/db' };
    expect(await localDatabaseIds({ env })).toEqual([]);
    expect(lines).toEqual([expect.stringMatching(/^regions\.unfit APP_REGION is no region/)]);
    expect(lines[0]).not.toContain('secret');
  });
});

describe('localDispatchIds', () => {
  it('filters the ids with a dispatch URL the same way; as admin it is all of them', async () => {
    expect(await localDispatchIds(named('eu', 'DISPATCH'))).toEqual(['main', 'own']);
    expect(await localDispatchIds(named('na', 'DISPATCH'))).toEqual(['na1']);
    expect(await localDispatchIds(named('na', 'DISPATCH'), 'admin')).toEqual([
      'main',
      'na1',
      'own',
    ]);
    expect(lines).toEqual([]);
  });

  it('an unreadable list is one line and every id; an unfit region none', async () => {
    const env = { ...named('eu', 'DISPATCH'), CLIENT_PLATFORM_DATABASE_URL: URL_OF_NONE };
    expect(await localDispatchIds(env)).toEqual(['main', 'na1', 'own']);
    expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed /)]);
    lines.length = 0;
    expect(await localDispatchIds({ ...env, APP_REGION: 'ca' })).toEqual([]);
    expect(lines).toEqual([expect.stringMatching(/^regions\.unfit /)]);
  });
});
