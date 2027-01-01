// The pool guard (docs/design/part-31.md 2.18, Q31.43; TS7BS12): a client process opens no pool of a
// database another region's deployment serves, whatever asks for it, and learns a database's region
// from the registry's list. A module mock of `postgres` hands out the real driver and records every
// client that is made (`made`: login, database, and whether it is a tenant pool) and every read of
// the list, which it can also make fail; so "0 connections" means that no client was even made.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const driver = vi.hoisted(() => ({
  /** The clients of tenant databases made (`madeByTenantDb` of recording.ts). */
  made: [] as { login: string; database: string }[],
  /** The database of every client made, whoever made it. */
  every: [] as string[],
  /** The logins that read `databases_list`. */
  lists: [] as string[],
  /** What the next reads of the list fail with. */
  listFails: null as (() => Error) | null,
  /** The next read of the list: told it has its rows, and answered with them once `held` resolves. */
  listHeld: null as { found: () => void; held: Promise<void> } | null,
  /** The next read of a sealed credential: told it is asked, and answered once `held` resolves. */
  credential: null as { asked: () => void; held: Promise<void> } | null,
  /** The first statement of a sealed pool (`select 1`): told it is asked, and held until then. */
  proof: null as { asked: () => void; held: Promise<void> } | null,
}));

vi.mock('postgres', async (importOriginal) => {
  const actual = await importOriginal<typeof import('postgres')>();
  const { madeByTenantDb } = await import('./recording.ts');
  type Fn = (...args: unknown[]) => unknown;
  const real = actual.default as unknown as Fn;
  const recording = (...args: unknown[]): unknown => {
    const sql = real(...args) as { unsafe: Fn; reserve: () => Promise<{ unsafe: Fn }> };
    if (typeof args[0] !== 'string') return sql;
    const url = new URL(args[0]);
    const login = url.username;
    driver.every.push(url.pathname.slice(1));
    if (madeByTenantDb()) {
      driver.made.push({ login, database: url.pathname.slice(1) });
    }
    const watched =
      (unsafe: Fn): Fn =>
      (...unsafeArgs) => {
        if (String(unsafeArgs[0]).includes('platform_api.databases_list')) {
          driver.lists.push(login);
          if (driver.listFails) return Promise.reject(driver.listFails());
          const { listHeld } = driver;
          driver.listHeld = null;
          if (listHeld) {
            return Promise.resolve(unsafe(...unsafeArgs)).then((rows) => {
              listHeld.found();
              return listHeld.held.then(() => rows);
            });
          }
        }
        if (driver.credential && String(unsafeArgs[0]).includes('platform_api.database_endpoint')) {
          const { asked, held } = driver.credential;
          driver.credential = null;
          asked();
          return held.then(() => unsafe(...unsafeArgs));
        }
        if (driver.proof && unsafeArgs[0] === 'select 1') {
          const { asked, held } = driver.proof;
          asked();
          return held.then(() => unsafe(...unsafeArgs));
        }
        return unsafe(...unsafeArgs);
      };
    sql.unsafe = watched(sql.unsafe);
    // A statement with a limit goes on a connection of its own.
    const reserve = sql.reserve;
    sql.reserve = () => {
      const lease = reserve() as Promise<{ unsafe: Fn }> & { cancel(): Promise<void> };
      const own = lease.then((conn) => Object.assign(conn, { unsafe: watched(conn.unsafe) }));
      return Object.assign(own, { cancel: () => lease.cancel() });
    };
    return sql;
  };
  Object.assign(recording, actual.default);
  return { ...actual, default: recording };
});

const { expireFeed, readFeedHeads } = await import('../../src/change-feed.ts');
const { UnknownDatabaseError, WrongRegionError } = await import('../../src/contract.ts');
const { setDbRole } = await import('../../src/db-role.ts');
const { withCrossRegion } = await import('../../src/region-scope.ts');
const registry = await import('../../src/registry.ts');
const { REGISTRY_LIST_TTL_MS, resetRegistryCaches, setRegistryClock } = registry;
const {
  endTenantPools,
  getTenantDb,
  openTenantPool,
  reportingStatement,
  runWriteTransaction,
  tenantPool,
} = await import('../../src/tenant-db.ts');
const { localDatabaseIds } = await import('../../src/region-sweep.ts');
const { reportingState } = await import('../../src/reporting.ts');
const testing = await import('../../src/testing.ts');
const { endReportingPools, poolProbe, setReportingProbeForTests } = testing;
const { SCRATCH_TIMEOUT_MS, twoRegions } = await import('./two-regions.ts');
type Regions = Awaited<ReturnType<typeof twoRegions>>;
type Tenant = Awaited<ReturnType<Regions['createTenant']>>;

let regions: Regions;
const tenants = {} as Record<'eu' | 'na' | 'ca', Tenant>;

beforeAll(async () => {
  regions = await twoRegions();
  for (const region of ['eu', 'na', 'ca'] as const) {
    tenants[region] = await regions.createTenant(region);
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  resetRegistryCaches();
  await endReportingPools();
  await endTenantPools();
  setReportingProbeForTests(null);
  driver.made.length = 0;
  driver.every.length = 0;
  driver.lists.length = 0;
});

afterEach(() => {
  driver.listFails = null;
  driver.listHeld = null;
  driver.credential = null;
  driver.proof = null;
  setRegistryClock();
  setDbRole('client');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** This process is the deployment of `region` until the case ends, with these variables beside. */
function deploy(region: 'eu' | 'na', more: Record<string, string> = {}): void {
  for (const [name, value] of Object.entries({ ...regions.stub(region), ...more })) {
    vi.stubEnv(name, value);
  }
}

/** The client's URL of `main`'s database, whose own id no case checks. */
const euUrl = () => String(regions.env('eu').CLIENT_TENANT_DATABASE_URL);

const nothing = async (): Promise<void> => {};
const read = (region: keyof typeof tenants, role?: 'client' | 'admin' | 'migrator') =>
  getTenantDb(tenants[region].tenantId, role).read(async (tx) => {
    const [row] = await tx.query<{ name: string }>('select current_database() as name');
    return row?.name;
  });

/** Everything that opens a client pool of a tenant's database, by name. */
const WAYS: [string, (tenant: Tenant) => Promise<unknown>][] = [
  ['read', (t) => getTenantDb(t.tenantId).read(nothing)],
  ['write', (t) => runWriteTransaction(getTenantDb(t.tenantId), nothing)],
  // Without a copy of its own the read runs on the database itself.
  ['reporting read', (t) => getTenantDb(t.tenantId, 'client', { copy: 'reporting' }).read(nothing)],
  ['feed heads', (t) => readFeedHeads(t.databaseId, null)],
  ['feed expiry', (t) => expireFeed(t.databaseId)],
  ['tenantPool', async (t) => tenantPool(t.databaseId, 'client')],
];

const failure = (work: Promise<unknown>): Promise<Error & { code?: string }> =>
  work.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: Error) => error,
  );

/** The work is refused because the database is another region's, and names ids and regions only. */
async function wrongRegion(work: Promise<unknown>, databaseId: string, region: string) {
  const error = await failure(work);
  expect(error).toBeInstanceOf(WrongRegionError);
  expect(error).toMatchObject({ code: 'WRONG_REGION', databaseId, databaseRegion: region });
  expect(error.message).toBe(
    `database "${databaseId}" of region "${region}" is not served by this deployment`,
  );
}

const lost = () =>
  Object.assign(new Error(`connect failed ${euUrl()}`), {
    code: 'ECONNREFUSED',
    syscall: 'connect',
  });

describe('a client process', () => {
  it.each([
    ['eu', 'na', 'na1', 'na'],
    ['eu', 'ca', 'ca1', 'ca'],
    ['na', 'eu', 'main', 'eu'],
  ] as const)(
    'of %s is refused every way to a tenant of %s, without a connection',
    async (here, there, databaseId, region) => {
      deploy(here);
      for (const [way, open] of WAYS) {
        // Known from here on: `tenantPool` never waits for the list.
        if (way === 'tenantPool') await failure(openTenantPool(databaseId, 'client'));
        await wrongRegion(open(tenants[there]), databaseId, region);
      }
      expect(driver.made).toEqual([]);
    },
  );

  it.each([
    ['eu', ['eu']],
    ['na', ['na', 'ca']],
  ] as const)('of %s reaches the databases its region serves', async (here, served) => {
    deploy(here);
    for (const region of served) {
      for (const [, open] of WAYS) await open(tenants[region]);
    }
    expect(new Set(driver.made.map((m) => m.database)).size).toBe(served.length);
  });

  it('is refused a database of another region that its environment names', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NA1: euUrl() });
    await wrongRegion(read('na'), 'na1', 'na');
    await wrongRegion(expireFeed('na1'), 'na1', 'na');
    expect(driver.made).toEqual([]);
  });

  it('a retired database of na that the environment of the control plane names is refused, also by a process started after it was retired', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_OLD: euUrl() });
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('old', 'na', 'shared', 'local', 'active')`,
    );
    try {
      await wrongRegion(expireFeed('old'), 'old', 'na');
      await regions.sql(
        'platform',
        `update platform.databases set state = 'retired', accepts_new = false where id = 'old'`,
      );
      await wrongRegion(expireFeed('old'), 'old', 'na');
      // A process that starts now: no list names the database to it any more.
      resetRegistryCaches();
      await wrongRegion(expireFeed('old'), 'old', 'na');
      // Remembered from here on, as the region of a listed one.
      expect(() => tenantPool('old', 'client')).toThrow(WrongRegionError);
      // Its id does not come back in `eu` in another case, which the code takes for the same (3115).
      const again = regions.sql(
        'platform',
        `insert into platform.databases (id, region, kind, host, state)
         values ('Old', 'eu', 'shared', 'local', 'active')`,
      );
      await expect(again).rejects.toMatchObject({ code: '23514' });
      resetRegistryCaches();
      await wrongRegion(expireFeed('old'), 'old', 'na');
      resetRegistryCaches();
      expect(await localDatabaseIds()).toEqual(['main']);
      expect(driver.made).toEqual([]);
      // Nor does the region it lies in open it again: it is gone from the list.
      deploy('na', { CLIENT_TENANT_DATABASE_URL_OLD: euUrl() });
      resetRegistryCaches();
      expect(await failure(expireFeed('old'))).toBeInstanceOf(UnknownDatabaseError);
      expect(driver.made).toEqual([]);
    } finally {
      await regions.sql('platform', `delete from platform.databases where id = 'old'`);
    }
  });

  it('is told an id nobody names is unknown', async () => {
    for (const here of ['eu', 'na'] as const) {
      deploy(here);
      expect(await failure(expireFeed('nobody'))).toBeInstanceOf(UnknownDatabaseError);
      expect(() => tenantPool('nobody', 'client')).toThrow(UnknownDatabaseError);
    }
    expect(driver.made).toEqual([]);
  });
});

describe('the reporting copy of a database', () => {
  /** The client's URL of `na1`, as an environment of either region would name its copy. */
  const naCopy = () => {
    const url = new URL(euUrl());
    url.pathname = `/${regions.naDatabase}`;
    return { REPORTING_TENANT_DATABASE_URL_NA1: url.toString() };
  };
  const readCopy = (region: keyof typeof tenants) =>
    getTenantDb(tenants[region].tenantId, 'client', { copy: 'reporting' }).read(async (tx) => {
      const [row] = await tx.query<{ name: string }>('select current_database() as name');
      return [row?.name, tx.source];
    });

  it('of another region is refused before a connection, though the environment names it', async () => {
    deploy('eu', naCopy());
    await wrongRegion(readCopy('na'), 'na1', 'na');
    await wrongRegion(poolProbe('na1', 'select 1', 'client', { copy: 'reporting' }), 'na1', 'na');
    expect(await reportingState('na1')).toMatchObject({ usable: false, reason: 'error' });
    // Nor a client of the role check, which is no tenant pool.
    expect(driver.every).not.toContain(regions.naDatabase);
  });

  it('of another region is told apart from a broken one, and no statement reaches it by its URL', async () => {
    deploy('eu', naCopy());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await wrongRegion(readCopy('na'), 'na1', 'na');
    // Refused before its state is asked for: the read did not fall back from it.
    expect([...warn.mock.calls, ...error.mock.calls].flat().join('\n')).not.toContain(
      'reporting.fallback',
    );
    const url = naCopy().REPORTING_TENANT_DATABASE_URL_NA1;
    await wrongRegion(reportingStatement('na1', undefined, url, 'select 1'), 'na1', 'na');
    expect(driver.every).not.toContain(regions.naDatabase);
  });

  it('serves where its region is served, and what was kept of it serves nobody else', async () => {
    deploy('na', naCopy());
    expect(await readCopy('na')).toEqual([regions.naDatabase, 'reporting']);
    driver.every.length = 0;
    deploy('eu');
    await wrongRegion(readCopy('na'), 'na1', 'na');
    expect(await reportingState('na1')).toMatchObject({ usable: false, reason: 'error' });
    expect(driver.every).not.toContain(regions.naDatabase);
  });

  it('is refused again to what provisioning left behind while the copy was looked at', async () => {
    deploy('eu', naCopy());
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const looking = new Promise<void>((resolve) => {
      asked = resolve;
    });
    setReportingProbeForTests(async () => {
      asked();
      await held;
      return { usable: true, lagSeconds: 0, asOf: new Date() };
    });
    const ran = vi.fn(nothing);
    let left: Promise<Error> | undefined;
    await withCrossRegion('provision', async () => {
      left = failure(getTenantDb(tenants.na.tenantId, 'client', { copy: 'reporting' }).read(ran));
      await looking;
    });
    release();
    expect(await left).toBeInstanceOf(WrongRegionError);
    expect(ran).not.toHaveBeenCalled();
  });
});

describe('admin and migrator', () => {
  it.each(['eu', 'na'] as const)('in the deployment of %s reach every region', async (here) => {
    deploy(here);
    // `main` is not named in a regional deployment: these roles need it there.
    const { ADMIN_TENANT_DATABASE_URL, MIGRATOR_TENANT_DATABASE_URL } = regions.env('eu');
    vi.stubEnv('ADMIN_TENANT_DATABASE_URL', ADMIN_TENANT_DATABASE_URL);
    vi.stubEnv('MIGRATOR_TENANT_DATABASE_URL', MIGRATOR_TENANT_DATABASE_URL);
    for (const role of ['admin', 'migrator'] as const) {
      expect(await read('eu', role)).toBe(regions.euDatabase);
      expect(await read('na', role)).toBe(regions.naDatabase);
      expect(await read('ca', role)).toMatch(/_ca$/);
    }
    // Nothing of it depends on the list of the client.
    expect(driver.lists).not.toContain('erp_client');
  });
});

describe('withCrossRegion', () => {
  const provisioning = <T>(fn: () => Promise<T>) => withCrossRegion('provision', fn);

  it('lets another region pass, for its function only, and hands on its result or error', async () => {
    deploy('eu');
    await wrongRegion(read('na'), 'na1', 'na');
    expect(await provisioning(() => read('na'))).toBe(regions.naDatabase);
    await provisioning(async () => {
      for (const [, open] of WAYS) await open(tenants.ca);
    });
    await expect(provisioning(() => Promise.reject(new Error('its own')))).rejects.toThrow(
      'its own',
    );
    // The pool provisioning opened is still there; nobody else gets it.
    for (const [, open] of WAYS) await wrongRegion(open(tenants.na), 'na1', 'na');
  });

  it('does not leak into work beside it', async () => {
    deploy('eu');
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = (): void => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const running = provisioning(async () => {
      await read('na');
      entered();
      await held;
      return read('na');
    });
    await inside;
    await wrongRegion(read('na'), 'na1', 'na');
    // A scope that ends inside another one leaves that one open.
    release();
    expect(await running).toBe(regions.naDatabase);
    expect(
      await provisioning(async () => {
        await provisioning(() => read('na'));
        return read('na');
      }),
    ).toBe(regions.naDatabase);
  });

  it('refuses again what its function left behind', async () => {
    deploy('eu');
    let go = (): void => {};
    const later = new Promise<void>((resolve) => {
      go = resolve;
    });
    const left: Promise<Error>[] = [];
    await provisioning(async () => {
      left.push(failure(later.then(() => read('na'))));
      left.push(
        failure(
          new Promise((resolve, reject) => {
            setTimeout(() => read('na').then(resolve, reject), 0);
          }),
        ),
      );
      // Started inside and still looking its database up when the scope ends.
      left.push(failure(expireFeed('na1')));
    });
    go();
    for (const error of await Promise.all(left)) expect(error).toBeInstanceOf(WrongRegionError);
    expect(driver.made).toEqual([]);
    expect(driver.every).not.toContain(regions.naDatabase);
  });

  it('refuses again what still waits for its credential when it ends, before any connection', async () => {
    deploy('eu');
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const reading = new Promise<void>((resolve) => {
      asked = resolve;
    });
    driver.credential = { asked, held };
    let left: Promise<Error> | undefined;
    await provisioning(async () => {
      left = failure(read('na'));
      await reading;
    });
    release();
    expect(await left).toBeInstanceOf(WrongRegionError);
    expect(driver.every).not.toContain(regions.naDatabase);
  });

  it('refuses again what still waits for its first connection when it ends', async () => {
    deploy('eu');
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const connecting = new Promise<void>((resolve) => {
      asked = resolve;
    });
    driver.proof = { asked, held };
    const ran = vi.fn(nothing);
    let left: Promise<Error> | undefined;
    await provisioning(async () => {
      left = failure(getTenantDb(tenants.na.tenantId).read(ran));
      await connecting;
    });
    release();
    expect(await left).toBeInstanceOf(WrongRegionError);
    expect(ran).not.toHaveBeenCalled();
  });

  it('is entered by the control plane or the role admin only', async () => {
    const fn = vi.fn(nothing);
    deploy('na');
    await expect(provisioning(fn)).rejects.toThrow('only the control plane');
    vi.stubEnv('APP_REGION', 'ca');
    await expect(provisioning(fn)).rejects.toThrow('only the control plane');
    expect(fn).not.toHaveBeenCalled();
    setDbRole('admin');
    await provisioning(fn);
    setDbRole('client');
    vi.stubEnv('APP_REGION', ' EU ');
    await provisioning(fn);
    expect(fn).toHaveBeenCalledTimes(2);
    await expect(withCrossRegion('other' as 'provision', fn)).rejects.toThrow('unknown purpose');
  });
});

describe('where the region is read', () => {
  it('the list once: no further read over 1,000 transactions, also past its 60 seconds', async () => {
    deploy('eu');
    let now = Date.now();
    setRegistryClock(() => now);
    await read('eu');
    expect(driver.lists).toEqual(['erp_client']);
    for (let i = 0; i < 100; i += 1) {
      now += REGISTRY_LIST_TTL_MS;
      await Promise.all(Array.from({ length: 10 }, () => read('eu')));
    }
    expect(driver.lists).toEqual(['erp_client']);
  });

  it('a list that expired and cannot be read stops nothing that is known, and lets nothing else in', async () => {
    let now = Date.now();
    setRegistryClock(() => now);
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NEVER: euUrl() });
    await read('eu');
    now += REGISTRY_LIST_TTL_MS;
    driver.listFails = lost;
    expect(await read('eu')).toBe(regions.euDatabase);
    await wrongRegion(read('na'), 'na1', 'na');
    for (const id of ['never', 'nobody']) {
      const error = await failure(expireFeed(id));
      expect(error).not.toBeInstanceOf(UnknownDatabaseError);
      expect(error.code).toBe('ECONNREFUSED');
    }
    expect(driver.made).toEqual([{ login: 'erp_client', database: regions.euDatabase }]);
  });

  it('a first list that cannot be read refuses even a named database; the next call reads again', async () => {
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('named', 'eu', 'shared', 'local', 'active')`,
    );
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NAMED: euUrl() });
    driver.listFails = lost;
    for (const refused of [openTenantPool('named', 'client'), read('na')]) {
      const error = await failure(refused);
      expect(error.code).toBe('ECONNREFUSED');
      expect(`${error.message}${error.stack}`).not.toMatch(/postgres:\/\/|erp_client_local/);
    }
    expect(driver.made).toEqual([]);
    driver.listFails = null;
    await openTenantPool('named', 'client');
    expect(driver.made).toEqual([{ login: 'erp_client', database: regions.euDatabase }]);
  });

  it('`main` is the control plane’s own: there it needs no list, in a regional deployment it does', async () => {
    driver.listFails = lost;
    deploy('eu');
    expect(await read('eu')).toBe(regions.euDatabase);
    // Not remembered: another deployment that reads the list later is judged by the row.
    driver.made.length = 0;
    deploy('na', { CLIENT_TENANT_DATABASE_URL: euUrl() });
    expect((await failure(read('eu'))).code).toBe('ECONNREFUSED');
    driver.listFails = null;
    await wrongRegion(read('eu'), 'main', 'eu');
    expect(driver.made).toEqual([]);
  });

  it('a list kept from before that does not name an id is read once more', async () => {
    deploy('eu');
    await read('eu');
    driver.lists.length = 0;
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('late', 'na', 'shared', 'local', 'active')`,
    );
    await wrongRegion(expireFeed('late'), 'late', 'na');
    await wrongRegion(expireFeed('late'), 'late', 'na');
    expect(driver.lists).toHaveLength(1);
  });

  it('so is one that was still being read when the id was asked for', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_DURING: euUrl() });
    let answer = (): void => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let first: Promise<unknown> | undefined;
    await new Promise<void>((found) => {
      driver.listHeld = { found, held };
      first = read('eu');
    });
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('during', 'na', 'shared', 'local', 'active')`,
    );
    // Without the row it would count as one that only the environment names, and open.
    const asked = wrongRegion(expireFeed('during'), 'during', 'na');
    answer();
    await asked;
    expect(await first).toBe(regions.euDatabase);
    expect(driver.lists).toHaveLength(2);
  });

  it('ids are compared in lower case', async () => {
    deploy('eu');
    await wrongRegion(expireFeed('NA1'), 'NA1', 'na');
    await expireFeed('MAIN');
    expect(driver.lists).toHaveLength(1);
  });
});

describe('the upgrade of a running deployment', () => {
  const withLone = () => ({ CLIENT_TENANT_DATABASE_URL_LONE: euUrl() });

  it('a database only the environment names opens in the control plane, and nowhere else', async () => {
    deploy('na', withLone());
    expect(await failure(expireFeed('lone'))).toBeInstanceOf(UnknownDatabaseError);
    expect(driver.made).toEqual([]);
    deploy('eu', withLone());
    await expireFeed('lone');
    expect(driver.made).toHaveLength(1);
    // Not remembered: the row decides as soon as there is one.
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, kind, host, state)
       values ('lone', 'na', 'shared', 'local', 'active')`,
    );
    try {
      await wrongRegion(expireFeed('lone'), 'lone', 'na');
    } finally {
      await regions.sql('platform', `delete from platform.databases where id = 'lone'`);
    }
  });

  it('before the migration that adds the list: the named databases of the control plane only', async () => {
    const rename = (from: string, to: string) =>
      regions.sql('platform', `alter function platform_api.${from}() rename to ${to}`);
    await rename('databases_list', 'databases_list_later');
    try {
      deploy('eu');
      expect(await read('eu')).toBe(regions.euDatabase);
      expect(await failure(read('na'))).toMatchObject({ code: '42883' });
      expect(driver.made).toHaveLength(1);
      deploy('na', withLone());
      expect(await failure(expireFeed('lone'))).toBeInstanceOf(UnknownDatabaseError);
      expect(driver.made).toHaveLength(1);
    } finally {
      await rename('databases_list_later', 'databases_list');
    }
    deploy('eu');
    await wrongRegion(read('na'), 'na1', 'na');
  });

  it('before migration 3113 a named database without a listed row counts as eu, as it did', async () => {
    const rename = (from: string, to: string) =>
      regions.sql('platform', `alter function platform_api.${from}(text) rename to ${to}`);
    deploy('eu', withLone());
    await rename('database_region', 'database_region_later');
    try {
      await expireFeed('lone');
      expect(driver.made).toHaveLength(1);
    } finally {
      await rename('database_region_later', 'database_region');
    }
  });
});
