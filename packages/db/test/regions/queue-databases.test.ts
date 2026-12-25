// The databases whose queue a deployment serves (docs/design/part-31.md 2.19; TS6CS07 joined with
// TS7BS13): `queueDatabases` and what is built on it know the registry's databases of every region
// and, with a sealed `dispatch` credential, could open each of them, and nothing behind the list
// asks for a region again. So every other region's database is left out before its credential is
// read. Every database of this file has such a credential, and every read of one is noted.
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDbRole } from '../../src/db-role.ts';
import { DbEnvError, type Env } from '../../src/env.ts';
import {
  dispatchConfigured,
  namedQueueDatabases,
  openQueue,
  queueDatabases,
  queueDatabasesUnlisted,
  queueUrlInEnvironment,
  servesQueueDatabase,
} from '../../src/queue.ts';
import { REGISTRY_LIST_TTL_MS, resetRegistryCaches, setRegistryClock } from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../../src/seal.ts';
import { recorded, resetRecorded } from './recording.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

vi.mock('postgres', async (importOriginal) =>
  (await import('./recording.ts')).recordPostgres(await importOriginal<{ default: unknown }>()),
);

const URL_OF_NONE = 'postgres://erp_dispatch:marker-word@127.0.0.1:1/x';
const RING = `k1:${randomBytes(32).toString('base64')}`;

let regions: TwoRegions;
let lines: string[];

beforeAll(async () => {
  regions = await twoRegions();
  await regions.createTenant('ca');
  const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: RING });
  for (const id of ['na1', 'ca1']) {
    await regions.sql(
      'platform',
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, 'dispatch', $2, 'k1')`,
      [id, sealSecret(URL_OF_NONE, credentialAad(id, 'dispatch'), keys)],
    );
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  resetRecorded();
  lines = [];
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
});

afterEach(() => {
  setRegistryClock();
  setDbRole('client');
  vi.restoreAllMocks();
  expect(lines.join('\n')).not.toContain('marker-word');
});

/** The environment of a deployment; `names` are the variables that name a dispatch URL. */
function envOf(region: 'eu' | 'na', names: readonly string[]): Env {
  const env: Env = { ...regions.env(region), DATABASE_SECRET_KEYS: RING };
  for (const name of Object.keys(env)) if (name.startsWith('DISPATCH_')) delete env[name];
  for (const name of names) env[`DISPATCH_TENANT_DATABASE_URL${name}`] = URL_OF_NONE;
  return env;
}
const idsOf = (list: readonly { id: string }[]) => list.map((d) => d.id);
/** The databases whose dispatch credential was read. */
const read = () =>
  recorded.asked.filter((s) => s.text.includes('dispatch_endpoint')).map((s) => s.params[0]);

describe('queueDatabases', () => {
  it('names the databases of the served regions only, and reads no credential of another one', async () => {
    expect(idsOf(await queueDatabases({ env: envOf('eu', ['']) }))).toEqual(['main']);
    expect(read()).toEqual([]);
    // Any `_<ID>` is enough in a region (`dispatchConfigured`); the other database is the registry's.
    const na = envOf('na', ['_NA1']);
    expect(dispatchConfigured(na)).toBe(true);
    expect(idsOf(await queueDatabases({ env: na }))).toEqual(['na1', 'ca1']);
    expect(read()).toEqual(['ca1']);
    expect(lines).toEqual([]);
  });

  it('leaves out one of another region the environment names, `main` included', async () => {
    const all = ['', '_NA1', '_CA1'];
    expect(idsOf(await queueDatabases({ env: envOf('eu', all) }))).toEqual(['main']);
    expect(idsOf(await queueDatabases({ env: envOf('na', all) }))).toEqual(['na1', 'ca1']);
    expect(lines).toEqual([]);
    // Without its row `main` is the control plane's own, and nobody else's.
    await regions.sql('platform', `update platform.databases set state = 'retired' where id = $1`, [
      'main',
    ]);
    try {
      resetRegistryCaches();
      expect(idsOf(await queueDatabases({ env: envOf('na', all) }))).toEqual(['na1', 'ca1']);
      expect(idsOf(await queueDatabases({ env: envOf('eu', all) }))).toEqual(['main']);
    } finally {
      await regions.sql(
        'platform',
        `update platform.databases set state = 'active' where id = $1`,
        ['main'],
      );
    }
  });

  it('as admin, named or the process role, is every region, whichever the deployment', async () => {
    const { ADMIN_TENANT_DATABASE_URL } = regions.stubWithHelpers('na');
    const staff: Env = { ADMIN_TENANT_DATABASE_URL };
    for (const at of [envOf('eu', ['']), envOf('na', ['', '_NA1'])]) {
      const env = { ...at, ...staff };
      expect(idsOf(await queueDatabases({ env, role: 'admin' })).sort()).toEqual([
        'ca1',
        'main',
        'na1',
      ]);
    }
    setDbRole('admin');
    const env = envOf('eu', ['']);
    expect(idsOf(await queueDatabases({ env })).sort()).toEqual(['ca1', 'main', 'na1']);
    expect(idsOf(await queueDatabases({ env, role: 'client' }))).toEqual(['main']);
  });

  it('with an unfit region is empty, asks nothing and says so in one line without the value', async () => {
    for (const value of ['ca', 'postgres://u:secret@h/db']) {
      lines.length = 0;
      const env = { ...envOf('na', ['', '_NA1']), APP_REGION: value };
      expect(await queueDatabases({ env })).toEqual([]);
      expect(recorded.asked).toEqual([]);
      expect(lines).toEqual([expect.stringMatching(/^regions\.unfit APP_REGION is no region/)]);
      expect(lines[0]).not.toContain('secret');
      expect(queueDatabasesUnlisted({ env })).toEqual([]);
    }
  });
});

describe('without a list', () => {
  const main = { id: 'main', kind: 'shared' };
  const na1 = { id: 'na1', kind: 'shared' } as const;

  it('is `main` in the control plane only; elsewhere what is known to be its own, and one line', async () => {
    const [eu, na] = [envOf('eu', ['']), envOf('na', ['', '_NA1'])];
    const error = new Error('no list');
    expect(queueDatabasesUnlisted({ env: eu, error })).toEqual([main]);
    expect(queueDatabasesUnlisted({ env: na })).toEqual([]);
    expect(queueDatabasesUnlisted({ env: na, role: 'admin' })).toEqual([]);
    expect(lines).toEqual([]);
    // Nothing tells yet whose `na1` is.
    const last = [na1, { id: 'main', kind: 'shared' } as const];
    expect(queueDatabasesUnlisted({ env: na, last, error })).toEqual([]);
    expect(lines).toEqual(['regions.list_failed {"role":"client","message":"no list"}']);
    await queueDatabases({ env: na });
    setRegistryClock(() => Date.now() + REGISTRY_LIST_TTL_MS + 1);
    expect(queueDatabasesUnlisted({ env: na, last })).toEqual([na1]);
  });
});

describe('one database', () => {
  it('servesQueueDatabase says whose it is; as admin every one is served', async () => {
    const [eu, na] = [envOf('eu', ['']), envOf('na', ['_NA1'])];
    const asked = async (env: Env, role: 'client' | 'admin' = 'client') =>
      Promise.all(['main', 'na1', 'ca1'].map((id) => servesQueueDatabase(id, { env, role })));
    expect(await asked(eu)).toEqual([true, false, false]);
    expect(await asked(na)).toEqual([false, true, true]);
    expect(await asked(eu, 'admin')).toEqual([true, true, true]);
  });

  it('one a test names itself stays as given, in any region', async () => {
    const env = envOf('eu', ['']);
    expect([...(await namedQueueDatabases(['main', 'na1', 'nope'], env))]).toEqual([
      ['main', 'shared'],
      ['na1', 'shared'],
    ]);
    expect(queueUrlInEnvironment('main', env)).toBe(true);
    expect(queueUrlInEnvironment('na1', env)).toBe(false);
  });

  it('openQueue without an id means main, and names the variable that is missing', async () => {
    const missing = new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set');
    await expect(openQueue({ env: envOf('na', []) })).rejects.toThrow(missing);
    await expect(openQueue({ env: envOf('na', ['_NA1']) })).rejects.toThrow(missing);
    await expect(openQueue({ env: envOf('na', ['_NA1']), databaseId: 'na2' })).rejects.toThrow(
      new DbEnvError('DISPATCH_TENANT_DATABASE_URL_NA2 is not set'),
    );
  });
});
