// The two lists client code loops over (docs/design/part-31.md 2.19; TS7BS13): `localDatabaseIds`
// and `localDispatchIds` name the databases of the regions the deployment serves, from the registry
// and from the environment. What the loops do with them is proven where they are
// (packages/server/test/regions/database-loops.test.ts, packages/jobs/test/region-databases.test.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDbRole } from '../../src/db-role.ts';
import { localDatabaseIds } from '../../src/index.ts';
import { localDispatchIds } from '../../src/queue.ts';
import {
  REGISTRY_LIST_TTL_MS,
  resetRegistryCaches,
  setRegistryClock,
  tenantDatabaseIds,
} from '../../src/registry.ts';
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
  setRegistryClock();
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

/** While `work` runs, the client may not read the list; what it read before is past its time. */
async function withoutList(work: () => Promise<void>): Promise<void> {
  const list = 'function platform_api.databases_list()';
  await regions.sql('platform', `revoke execute on ${list} from erp_client`);
  try {
    setRegistryClock(() => Date.now() + REGISTRY_LIST_TTL_MS + 1);
    await work();
  } finally {
    await regions.sql('platform', `grant execute on ${list} to erp_client`);
  }
}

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

  it('an unreadable list is one line: main in the control plane, nothing elsewhere; an unfit region none', async () => {
    const away = { CLIENT_PLATFORM_DATABASE_URL: URL_OF_NONE };
    expect(await localDatabaseIds({ env: { ...named('eu', 'CLIENT'), ...away } })).toEqual([
      'main',
    ]);
    expect(await localDatabaseIds({ env: { ...named('na', 'CLIENT'), ...away } })).toEqual([]);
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

describe('a sealed credential that does not open', () => {
  const lineOf = (id: string) => `regions.credential_unopened {"id":"${id}","role":"client"}`;

  /** While `work` runs, the client's sealed value of each of `ids` is the admin's. */
  async function broken(ids: string[], work: () => Promise<void>): Promise<void> {
    const sealed = `select c.database_id as id, c.sealed from platform.database_credentials c
                     where c.role = 'client'`;
    const kept = await regions.sql<{ id: string; sealed: string }>('platform', sealed);
    const store = (id: string, text: string) =>
      regions.sql(
        'platform',
        `update platform.database_credentials set sealed = $2
          where database_id = $1 and role = 'client'`,
        [id, text],
      );
    for (const id of ids) {
      const [admin] = await regions.sql<{ sealed: string }>(
        'platform',
        `select sealed from platform.database_credentials where database_id = $1 and role = 'admin'`,
        [id],
      );
      await store(id, String(admin?.sealed));
    }
    try {
      await work();
      for (const { sealed: text } of kept) expect(lines.join('\n')).not.toContain(text);
    } finally {
      for (const { id, sealed: text } of kept) await store(id, text);
    }
  }

  it('leaves out its database alone, with one line; all of them, each with its line', async () => {
    const env = regions.env('na');
    await broken(['ca1'], async () => {
      expect(await localDatabaseIds({ env })).toEqual(['na1']);
      expect(lines).toEqual([lineOf('ca1')]);
      // A URL of the environment needs no credential.
      lines.length = 0;
      const own = { ...env, CLIENT_TENANT_DATABASE_URL_CA1: URL_OF_NONE };
      expect(await localDatabaseIds({ env: own })).toEqual(['ca1', 'na1']);
      expect(lines).toEqual([]);
    });
    resetRegistryCaches();
    await broken(['ca1', 'na1'], async () => {
      expect(await localDatabaseIds({ env })).toEqual([]);
      expect(lines).toEqual([lineOf('ca1'), lineOf('na1')]);
    });
    resetRegistryCaches();
    lines.length = 0;
    expect(await localDatabaseIds({ env })).toEqual(['ca1', 'na1']);
    expect(lines).toEqual([]);
  });

  it('is still an error of tenantDatabaseIds, which staff code asks', async () => {
    await broken(['ca1'], async () => {
      const asked = tenantDatabaseIds({ role: 'client', env: regions.env('na'), region: 'ca' });
      await expect(asked).rejects.toMatchObject({ name: 'SealError' });
      expect(lines).toEqual([]);
    });
  });

  it('a malformed or missing key ring is the whole list, not one database', async () => {
    const marker = 'marker-ring';
    for (const DATABASE_SECRET_KEYS of [`k1:${marker}`, '']) {
      lines.length = 0;
      const env = { ...named('na', 'CLIENT'), DATABASE_SECRET_KEYS };
      // The list was read: of the named ones it told which is served here, without a credential.
      expect(await localDatabaseIds({ env })).toEqual(['na1']);
      expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed \{"role":"client",/)]);
      expect(lines[0]).not.toContain(marker);
    }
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

  it('a retired database of na that only a dispatch URL names is left out, also by a process started after it was retired', async () => {
    const naming = (region: 'eu' | 'na') => ({
      ...named(region, 'DISPATCH'),
      DISPATCH_TENANT_DATABASE_URL_OLD: URL_OF_NONE,
    });
    // `own` has no row at all: it stays the control plane's.
    const mine = ['main', 'own'];
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('old', 'na', 'shared', 'local', 'active')`,
    );
    try {
      expect(await localDispatchIds(naming('eu'))).toEqual(mine);
      await regions.sql(
        'platform',
        `update platform.databases set state = 'retired', accepts_new = false where id = 'old'`,
      );
      expect(await localDispatchIds(naming('eu'))).toEqual(mine);
      // A process that starts now: no list names the database to it any more.
      resetRegistryCaches();
      expect(await localDispatchIds(naming('eu'))).toEqual(mine);
      // Nor does the region it lies in open its queue.
      resetRegistryCaches();
      expect(await localDispatchIds(naming('na'))).toEqual(['na1']);
      expect(lines).toEqual([]);
    } finally {
      await regions.sql('platform', `delete from platform.databases where id = 'old'`);
    }
  });

  it('an unreadable list is one line: [main] in the control plane, [] elsewhere; an unfit region none', async () => {
    const away = { CLIENT_PLATFORM_DATABASE_URL: URL_OF_NONE };
    const env = { ...named('eu', 'DISPATCH'), ...away };
    expect(await localDispatchIds(env)).toEqual(['main']);
    // A North American project that kept the EU's dispatch URL: its queue is not opened.
    expect(await localDispatchIds({ ...named('na', 'DISPATCH'), ...away })).toEqual([]);
    expect(lines).toEqual(Array(2).fill(expect.stringMatching(/^regions\.list_failed /)));
    lines.length = 0;
    expect(await localDispatchIds({ ...env, APP_REGION: 'ca' })).toEqual([]);
    expect(lines).toEqual([expect.stringMatching(/^regions\.unfit /)]);
  });

  it('an unreadable list keeps what this process knows to be its own, and leaves out the rest', async () => {
    const both = async (region: 'eu' | 'na') => [
      await localDispatchIds(named(region, 'DISPATCH')),
      await localDatabaseIds({ env: named(region, 'CLIENT') }),
    ];
    // Read once, so the regions of `main`, `na1` and `ca1` are known; `own` has no row.
    await both('eu');
    await withoutList(async () => {
      expect(await both('eu')).toEqual([['main'], ['main']]);
      expect(await both('na')).toEqual([['na1'], ['na1']]);
      expect(lines).toEqual(Array(4).fill(expect.stringMatching(/^regions\.list_failed .*42501/)));
    });
  });

  it('before `database_region` exists an id no list names stays in the control plane', async () => {
    const rename = (from: string, to: string) =>
      regions.sql('platform', `alter function platform_api.${from}(text) rename to ${to}`);
    await rename('database_region', 'database_region_later');
    try {
      expect(await localDispatchIds(named('eu', 'DISPATCH'))).toEqual(['main', 'own']);
      expect(await localDispatchIds(named('na', 'DISPATCH'))).toEqual(['na1']);
      expect(lines).toEqual([]);
    } finally {
      await rename('database_region_later', 'database_region');
    }
  });

  it('before the list exists the control plane keeps every id it names, as the guard does', async () => {
    const rename = (from: string, to: string) =>
      regions.sql('platform', `alter function platform_api.${from}() rename to ${to}`);
    await rename('databases_list', 'databases_list_later');
    try {
      expect(await localDispatchIds(named('eu', 'DISPATCH'))).toEqual(['main', 'na1', 'own']);
      expect(await localDispatchIds(named('na', 'DISPATCH'))).toEqual([]);
    } finally {
      await rename('databases_list_later', 'databases_list');
    }
  });
});
