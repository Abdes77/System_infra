// `assertSafeDbRole('client')` by region (docs/design/part-31.md 2.19; TS7BS13). A regional
// deployment names no tenant URL: the client's sealed credential of each database it serves is
// checked instead, and a database, key or list that cannot be reached is one log line, not a
// refusal. The control plane's client and the staff processes check the databases only the registry
// knows in the same way (security review of track TS6B, F3), a dedicated one only while it is in use.
// In every deployment a database the environment names is left out when its listed region
// is served elsewhere, and nothing else is. `postgres` is recorded, so "0 connections" means that
// no client was made. Databases, roles and registry rows of this file only.
import { randomBytes } from 'node:crypto';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localUrl } from '../../../../tools/db/regions-target.mjs';
import { UnsafeDbRoleError } from '../../src/contract.ts';
import type { DbLimits } from '../../src/db-limits.ts';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import {
  CREDENTIAL_TTL_MS,
  PENDING_SHARE_MS,
  REGISTRY_LIST_TTL_MS,
  resetRegistryCaches,
  setRegistryClock,
} from '../../src/registry.ts';
import {
  assertSafeDbRole,
  forgetUnsafeRoles,
  type RoleHearer,
  type RoleWord,
  tellUnsafeOps,
} from '../../src/role-safety.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../../src/seal.ts';
import { endTenantPools, getTenantDb, openTenantPool } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { psql } from '../dated/scratch.ts';
import { on } from '../ops-role/support.ts';
import { recorded, resetRecorded } from './recording.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('postgres', async (importOriginal) =>
  (await import('./recording.ts')).recordPostgres(await importOriginal<{ default: unknown }>()),
);

const BYPASS = `scratch_bypass_${randomBytes(4).toString('hex')}`;
const PASSWORD = 'scratch-marker-word';

let regions: TwoRegions;
/** Closed after the last case. */
const servers: Server[] = [];
let lines: string[];

beforeAll(async () => {
  regions = await twoRegions();
  psql(`create role ${BYPASS} login bypassrls password '${PASSWORD}'`);
  // Another database of region `eu`; what the environment names for it is up to the case.
  await regions.sql(
    'platform',
    `insert into platform.databases (id, region, host) values ('eu2', 'eu', 'local')`,
  );
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  for (const server of servers) server.close();
  await regions?.drop();
  psql(`drop role if exists ${BYPASS}`);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  resetRegistryCaches();
  await seal('na1', localUrl('client', regions.naDatabase));
  lines = [];
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
  resetRecorded();
});

afterEach(() => {
  forgetUnsafeRoles();
  setRegistryClock();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function deploy(region: 'eu' | 'na', more: Record<string, string | undefined> = {}): void {
  for (const [name, value] of Object.entries({ ...regions.stub(region), ...more })) {
    vi.stubEnv(name, value);
  }
}

/** Stores `url` as the sealed credential of the database `id` for `role`. */
async function seal(
  id: string,
  url: string,
  role: 'client' | 'admin' | 'ops' = 'client',
): Promise<void> {
  const keys = loadSecretKeys(regions.env('eu'));
  await regions.sql(
    'platform',
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $4, $2, $3)
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
    [id, sealSecret(url, credentialAad(id, role), keys), keys[0]?.kid, role],
  );
}

/** `url` of another login; `erp_migrator` owns the tenant tables. */
function as(login: string, password: string, url: string): string {
  const u = new URL(url);
  u.username = login;
  u.password = password;
  return u.toString();
}
const owner = (database: string) => localUrl('migrator', database);
const bypass = (database: string) => as(BYPASS, PASSWORD, localUrl('client', database));

const outcome = (kind: 'client' | 'admin' = 'client'): Promise<string> =>
  assertSafeDbRole(kind).then(
    () => 'safe',
    (e: unknown) => (e instanceof UnsafeDbRoleError ? e.reason : `other: ${String(e)}`),
  );
/** The line of `eu2` while it has no credential; the check itself is not stopped by it. */
const NO_CREDENTIAL = 'db.registry_skipped {"ids":["eu2"],"role":"client"}';
/** Takes out every credential a case stored; `beforeEach` brings the client's of `na1` back. */
const unseal = () =>
  regions.sql(
    'platform',
    `delete from platform.database_credentials where database_id = 'eu2' or role = 'admin'`,
  );
const clientsOf = (database: string) => recorded.made.filter((c) => c.database === database);

/** The line of a database of the registry whose role is refused. */
const unsafeLine = (id: string, reason: string) =>
  `db.role_unsafe ${JSON.stringify({ id, reason })}`;

/** A list that came after the answer writes its line in the case that asked for it, not in the next. */
const listCame = () =>
  vi.waitFor(() => expect(lines.join()).toContain('db.registry_skipped'), 9_000);

/** Runs `work` while the list of databases answers an error. */
async function withoutList(work: () => Promise<void>): Promise<void> {
  const list = 'platform_api.databases_list()';
  await regions.sql('platform', `alter function ${list} rename to databases_list_later`);
  try {
    await work();
  } finally {
    await regions.sql(
      'platform',
      'alter function platform_api.databases_list_later() rename to databases_list',
    );
  }
}

/** The server's message ReadyForQuery, and AuthenticationOk before it. */
const READY = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);
const SIGNED_IN = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]);

/**
 * A port that takes connections and never answers (`signsIn`: that lets the client in and then
 * answers no statement), or (closed) one nothing listens on.
 */
async function port(open: boolean, signsIn = false): Promise<number> {
  const server = createServer((socket) => {
    socket.on('error', () => {});
    if (signsIn) socket.once('data', () => void socket.write(SIGNED_IN));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port: number } = server.address() as { port: number };
  if (open) servers.push(server);
  else await new Promise<void>((resolve) => server.close(() => resolve()));
  return number;
}

describe('a regional deployment', () => {
  it('checks the sealed credential of the databases it serves, and none of another region', async () => {
    deploy('na');
    expect(await outcome()).toBe('safe');
    expect(clientsOf(regions.naDatabase)).toEqual([
      { login: 'erp_client', database: regions.naDatabase, tenant: false },
    ]);
    expect(lines).toEqual([]);
  });

  it('refuses a table owner and a role that bypasses row security', async () => {
    deploy('na');
    await seal('na1', owner(regions.naDatabase));
    expect(await outcome()).toBe('owns-tenant-table');
    resetRegistryCaches();
    await seal('na1', bypass(regions.naDatabase));
    expect(await outcome()).toBe('bypassrls');
    // Which database it was: the refusal itself is the whole process's.
    expect(lines).toEqual([unsafeLine('na1', 'owns-tenant-table'), unsafeLine('na1', 'bypassrls')]);
  });

  it('an unsafe role on one database is found although another one cannot be reached', async () => {
    deploy('na');
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, host) values ('na0', 'na', 'local')`,
    );
    try {
      await seal('na0', `postgres://erp_client:${PASSWORD}@127.0.0.1:${await port(false)}/x`);
      await seal('na1', bypass(regions.naDatabase));
      expect(await outcome()).toBe('bypassrls');
      expect(lines.sort()).toEqual([
        expect.stringMatching(/^db\.role_unchecked \{"id":"na0",/),
        unsafeLine('na1', 'bypassrls'),
      ]);
    } finally {
      await regions.sql(
        'platform',
        `delete from platform.database_credentials where database_id = 'na0'`,
      );
      await regions.sql('platform', `delete from platform.databases where id = 'na0'`);
    }
  });

  it('an unsafe sealed credential is found although the platform cannot be reached', async () => {
    await seal('na1', owner(regions.naDatabase));
    // The platform behind a door: it is there for the list and the credential, then it is shut.
    const real = new URL(String(regions.stub('na').CLIENT_PLATFORM_DATABASE_URL));
    const open = new Set<Socket>();
    const door = createServer((from) => {
      const to = connect(Number(real.port || 5432), real.hostname);
      for (const socket of [from, to]) open.add(socket.on('error', () => {}));
      from.pipe(to).pipe(from);
    });
    await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
    const behind = new URL(real);
    behind.hostname = '127.0.0.1';
    behind.port = String((door.address() as { port: number }).port);
    deploy('na', { CLIENT_PLATFORM_DATABASE_URL: behind.toString() });
    expect(await outcome()).toBe('owns-tenant-table');
    door.close();
    for (const socket of open) socket.destroy();
    expect(await outcome()).toBe('owns-tenant-table');
    // With a safe one the platform's own error is said.
    await seal('na1', localUrl('client', regions.naDatabase));
    resetRegistryCaches();
    expect(await outcome()).toMatch(/^other: /);
  });

  it('a credential that does not open costs its database alone: an unsafe role beside it is refused', async () => {
    deploy('na');
    await regions.sql(
      'platform',
      `insert into platform.databases (id, region, host) values ('ca1', 'ca', 'local')`,
    );
    try {
      await seal('ca1', localUrl('client', regions.naDatabase));
      // The value of `na1`: it opens under no other id.
      await regions.sql(
        'platform',
        `update platform.database_credentials c set sealed = n.sealed
           from platform.database_credentials n
          where c.database_id = 'ca1' and c.role = 'client'
            and n.database_id = 'na1' and n.role = 'client'`,
      );
      const line = 'regions.credential_unopened {"id":"ca1","role":"client"}';
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual([line]);
      expect(clientsOf(regions.naDatabase)).toHaveLength(1);

      for (const [url, reason] of [
        [bypass(regions.naDatabase), 'bypassrls'],
        [owner(regions.naDatabase), 'owns-tenant-table'],
      ] as const) {
        lines.length = 0;
        resetRegistryCaches();
        await seal('na1', url);
        expect(await outcome()).toBe(reason);
        expect(lines).toEqual([line, unsafeLine('na1', reason)]);
      }
    } finally {
      await regions.sql(
        'platform',
        `delete from platform.database_credentials where database_id = 'ca1'`,
      );
      await regions.sql('platform', `delete from platform.databases where id = 'ca1'`);
    }
  });

  it('a missing key and an unreadable list are one log line, and the platform role is still checked', async () => {
    deploy('na', { DATABASE_SECRET_KEYS: undefined });
    expect(await outcome()).toBe('safe');
    expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed \{"role":"client",/)]);
    lines.length = 0;
    resetRegistryCaches();

    await withoutList(async () => {
      deploy('na');
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed .*"code":"42883"/)]);
      lines.length = 0;
      deploy('na', { CLIENT_PLATFORM_DATABASE_URL: owner(regions.euDatabase) });
      expect(await outcome()).toBe('owns-tenant-table');
    });
    expect(clientsOf(regions.naDatabase)).toEqual([]);
  });

  it('a database that refuses or does not answer is one log line without its URL', async () => {
    deploy('na');
    for (const open of [false, true]) {
      lines.length = 0;
      resetRegistryCaches();
      await seal('na1', `postgres://erp_client:${PASSWORD}@127.0.0.1:${await port(open)}/x`);
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual([expect.stringMatching(/^db\.role_unchecked \{"id":"na1","code":"/)]);
      expect(lines[0]).not.toContain(PASSWORD);
      expect(lines[0]).not.toContain('postgres://');
    }
  }, 20_000);

  it('several that do not answer take no longer than one, and hide no unsafe role', async () => {
    deploy('na');
    const silent = { na0: await port(true), na00: await port(true, true) };
    for (const [id, at] of Object.entries(silent)) {
      await regions.sql(
        'platform',
        `insert into platform.databases (id, region, host) values ($1, 'na', 'local')`,
        [id],
      );
      await seal(id, `postgres://erp_client:${PASSWORD}@127.0.0.1:${at}/x`);
    }
    try {
      for (const [url, expected] of [
        [localUrl('client', regions.naDatabase), 'safe'],
        [bypass(regions.naDatabase), 'bypassrls'],
      ] as const) {
        lines.length = 0;
        resetRegistryCaches();
        await seal('na1', url);
        const started = performance.now();
        expect(await outcome()).toBe(expected);
        // Each is given 3 s; one after the other they would take 6.
        expect(performance.now() - started).toBeLessThan(6000);
        const unchecked = lines.filter((l) => l.startsWith('db.role_unchecked '));
        expect(unchecked.map((l) => /"id":"(\w+)"/.exec(l)?.[1]).sort()).toEqual(['na0', 'na00']);
        expect(lines.filter((l) => !unchecked.includes(l))).toEqual(
          expected === 'safe' ? [] : [unsafeLine('na1', expected)],
        );
        expect(lines.join('\n')).not.toContain(PASSWORD);
      }
    } finally {
      for (const table of ['database_credentials where database_id', 'databases where id']) {
        await regions.sql('platform', `delete from platform.${table} in ('na0', 'na00')`);
      }
    }
  }, 60_000);

  it('leaves out a named database of another region, and one without a row', async () => {
    deploy('na', {
      CLIENT_TENANT_DATABASE_URL: owner(regions.euDatabase),
      CLIENT_TENANT_DATABASE_URL_OWN: owner(regions.euDatabase),
    });
    expect(await outcome()).toBe('safe');
    // One it serves is checked by the URL the environment names.
    deploy('na', { CLIENT_TENANT_DATABASE_URL_NA1: bypass(regions.naDatabase) });
    expect(await outcome()).toBe('bypassrls');
    expect(lines).toEqual([]);
  });
});

/** Leads these variables to a server that lets the client in and then answers no statement. */
async function goesSilent(names: readonly string[]): Promise<Silence> {
  const silent = `postgres://erp_client:x@127.0.0.1:${await port(true, true)}/x`;
  for (const name of names) vi.stubEnv(name, silent);
  const server = servers.at(-1) as Server;
  const open = () => new Promise<number>((done) => server.getConnections((_, n) => done(n)));
  return { open, asked: async () => (await open()) > 0 };
}

interface Silence {
  /** Whether something waits for an answer that does not come. */
  asked(): Promise<boolean>;
  /** The connections to the silent server. */
  open(): Promise<number>;
  /** How many looks at the role have ended, of those that this server answers. */
  looked?(): number;
}

/**
 * A door to the platform's database that swallows each statement with `text` in it, and whatever
 * else that connection says, until `heal()`; every other connection is answered. `butFirst`: the
 * first such statement is answered in full, and the connection goes silent after it.
 */
async function swallows(
  text: string,
  { butFirst = false, kind = 'client' as 'client' | 'admin' } = {},
): Promise<{ url: string; heal(): void; answered(): boolean } & Silence> {
  const real = new URL(String(regions.stub('eu')[`${kind.toUpperCase()}_PLATFORM_DATABASE_URL`]));
  let swallowed = 0;
  let healed = false;
  let answered = false;
  let looked = 0;
  const door = createServer((from) => {
    let looks = false;
    const to = connect(Number(real.port || 5432), real.hostname);
    let dead = false;
    let ends = false;
    for (const socket of [from, to]) socket.on('error', () => {});
    from.on('data', (data) => {
      looks ||= data.includes('rolbypassrls');
      const last = data.includes(text) && butFirst && !answered;
      if (!healed && !dead && !last && ((ends && answered) || data.includes(text))) {
        dead = true;
        swallowed += 1;
      }
      ends ||= last;
      if (!dead) to.write(data);
    });
    to.on('data', (data) => {
      if (ends && data.subarray(-READY.length).equals(READY)) answered = true;
      from.write(data);
    });
    from.on('close', () => {
      if (looks) looked += 1;
      to.destroy();
    });
    to.on('close', () => from.destroy());
  });
  await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
  servers.push(door);
  const url = new URL(real);
  url.hostname = '127.0.0.1';
  url.port = String((door.address() as { port: number }).port);
  return {
    url: url.toString(),
    asked: async () => swallowed > 0,
    open: async () => swallowed,
    looked: () => looked,
    answered: () => answered,
    heal: () => {
      healed = true;
    },
  };
}

/**
 * A door to the platform's database (or `to`) through which a statement with `text` in it passes only after
 * `ms`. For the client it also ends the connection that looks at the role: a platform that fails.
 */
async function late(
  text: string,
  ms: number,
  kind: 'client' | 'admin',
  to = String(regions.stub('eu')[`${kind.toUpperCase()}_PLATFORM_DATABASE_URL`]),
): Promise<string> {
  const url = new URL(to);
  const real = { port: Number(url.port || 5432), host: url.hostname };
  const door = createServer((from) => {
    const to = connect(real.port, real.host);
    for (const socket of [from, to]) socket.on('error', () => {});
    let passed = Promise.resolve();
    from.on('data', (data) => {
      if (kind === 'client' && data.includes('rolbypassrls')) {
        from.destroy();
        return;
      }
      const held = data.includes(text) ? new Promise((go) => setTimeout(go, ms)) : undefined;
      passed = passed.then(() => held).then(() => void to.write(data));
    });
    to.pipe(from);
    from.on('close', () => to.destroy());
  });
  await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
  servers.push(door);
  url.hostname = '127.0.0.1';
  url.port = String((door.address() as { port: number }).port);
  return url.toString();
}

/**
 * What a check says that waits in `silence`, on a clock that passes its limits at once. `beside`: a
 * real database is asked beside it once the limit is over; from there the clock goes no faster than
 * the real one, or it would drop that database before it could answer.
 */
async function overTheLimit(
  silence: Silence,
  kind: 'client' | 'admin',
  { beside = false, limitMs = 10_000 } = {},
): Promise<string> {
  const turn = () => new Promise((next) => setImmediate(next));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let said: string | undefined;
    const before = silence.looked?.();
    const first = outcome(kind).then((text) => {
      said = text;
    });
    const until = performance.now() + 4_000;
    // The look at the platform runs beside the question that hangs. It ends first: the clock would
    // drop it too, and its error would be taken for the one of that question.
    while (!(await silence.asked()) || (before !== undefined && silence.looked?.() === before)) {
      if (performance.now() > until) throw new Error('nobody asked the silent database');
      await turn();
    }
    await vi.advanceTimersByTimeAsync(limitMs - 1_000);
    expect(said).toBeUndefined();
    // The limit; then what the other looks may still take.
    await vi.advanceTimersByTimeAsync(1_000);
    let at = performance.now();
    while (said === undefined) {
      if (performance.now() > until) throw new Error('the check did not end');
      await turn();
      const passed = Math.floor(performance.now() - at);
      at += passed;
      await vi.advanceTimersByTimeAsync(beside ? passed : 50);
    }
    await first;
    return said;
  } finally {
    vi.useRealTimers();
  }
}

describe("the control plane's deployment", () => {
  it('makes no connection to a named database of region na, whatever its role', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NA1: owner(regions.naDatabase) });
    expect(await outcome()).toBe('safe');
    expect(clientsOf(regions.naDatabase)).toEqual([]);
    const read = recorded.asked.filter((s) => s.text.includes('database_endpoint'));
    expect(read.map((s) => s.params[0])).toEqual(['eu2']);
    expect(lines).toEqual([NO_CREDENTIAL]);
  });

  it('refuses an unsafe role on main, on an id of region eu and on an id without a row', async () => {
    for (const name of ['', '_EU2', '_OWN']) {
      deploy('eu', { [`CLIENT_TENANT_DATABASE_URL${name}`]: owner(regions.euDatabase) });
      expect(await outcome(), name).toBe('owns-tenant-table');
      vi.unstubAllEnvs();
    }
    // One it serves and cannot reach stops it, as before.
    const away = `postgres://erp_client:x@127.0.0.1:${await port(false)}/x`;
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_EU2: away });
    expect(await outcome()).toMatch(/^other: /);
  });

  it.each([
    ['client', 'the one before'],
    ['client', 'the one after'],
    ['admin', 'the one before'],
    ['admin', 'the one after'],
  ] as const)(
    '%s: an unsafe role is found although %s it cannot be reached',
    async (kind, order) => {
      const away = `postgres://erp_client:x@127.0.0.1:${await port(false)}/x`;
      const both = [away, owner(regions.euDatabase)];
      const [main, eu2] = order === 'the one before' ? both : both.toReversed();
      const name = `${kind.toUpperCase()}_TENANT_DATABASE_URL`;
      for (const [key, value] of Object.entries(regions.stubWithHelpers('eu')))
        vi.stubEnv(key, value);
      vi.stubEnv(name, main);
      vi.stubEnv(`${name}_EU2`, eu2);
      expect(await outcome(kind)).toBe('owns-tenant-table');
      // Without the unsafe one the error of the one that is away is said.
      vi.stubEnv(name, away);
      vi.stubEnv(`${name}_EU2`, localUrl(kind, regions.euDatabase));
      expect(await outcome(kind)).toMatch(/^other: .*ECONNREFUSED/);
    },
  );

  it.each([
    ['client', 'takes the connection and says nothing', false],
    ['client', 'lets the client in and answers no statement', true],
    ['admin', 'takes the connection and says nothing', false],
    ['admin', 'lets the client in and answers no statement', true],
  ] as const)('%s: an unsafe role is told although a database %s', async (kind, _, signsIn) => {
    const hangs = `postgres://erp_client:x@127.0.0.1:${await port(true, signsIn)}/x`;
    const name = `${kind.toUpperCase()}_TENANT_DATABASE_URL`;
    for (const [key, value] of Object.entries(regions.stubWithHelpers('eu')))
      vi.stubEnv(key, value);
    vi.stubEnv(name, hangs);
    vi.stubEnv(`${name}_EU2`, owner(regions.euDatabase));
    const start = performance.now();
    expect(await outcome(kind)).toBe('owns-tenant-table');
    // Before the readiness route gives up at 5 s.
    expect(performance.now() - start).toBeLessThan(4_500);
    // Signed in, the connection is given back at once. One that still opens is not looked at here.
    if (!signsIn) return;
    const server = servers.at(-1) as Server;
    await vi.waitFor(async () =>
      expect(await new Promise((done) => server.getConnections((_, n) => done(n)))).toBe(0),
    );
  });

  it.each([
    // The region of the deployment, and its variables that lead to the silent database.
    ['client', 'the platform', 'eu', ['CLIENT_PLATFORM_DATABASE_URL'], {}],
    ['client', 'a tenant database', 'eu', ['CLIENT_TENANT_DATABASE_URL'], {}],
    // Two that read the list of databases from the platform first.
    [
      'client',
      'the platform, with a list',
      'eu',
      ['CLIENT_PLATFORM_DATABASE_URL'],
      { eu2: 'safe' },
    ],
    ['client', 'the platform of another region', 'na', ['CLIENT_PLATFORM_DATABASE_URL'], {}],
    ['admin', 'the platform', 'eu', ['ADMIN_PLATFORM_DATABASE_URL'], {}],
    ['admin', 'a tenant database', 'eu', ['ADMIN_TENANT_DATABASE_URL'], {}],
  ] as const)(
    '%s: silent after the sign-in is %s: the check ends, and the database checks out once it answers',
    async (kind, _, region, names, more) => {
      const env = region === 'na' ? regions.stub('na') : regions.stubWithHelpers('eu');
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      if ('eu2' in more) {
        vi.stubEnv('CLIENT_TENANT_DATABASE_URL_EU2', localUrl('client', regions.euDatabase));
      }
      const answers = new Map(names.map((name) => [name, process.env[name]]));
      const silence = await goesSilent(names);
      expect(await overTheLimit(silence, kind)).toBe(
        'other: NoAnswerError: the database gave no answer within 10 s',
      );
      // The connection of the check itself is given back; the list, which every check asks the
      // platform for, is asked for the whole process and keeps its one.
      const lists = names[0].includes('PLATFORM') ? 1 : 0;
      await vi.waitFor(async () => expect(await silence.open()).toBe(lists));
      for (const [name, value] of answers) vi.stubEnv(name, value);
      expect(await outcome(kind)).toBe('safe');
    },
  );

  it('an unsafe role is told although the list of databases never comes', async () => {
    for (const [key, value] of Object.entries(regions.stubWithHelpers('eu'))) {
      vi.stubEnv(key, value);
    }
    vi.stubEnv('CLIENT_TENANT_DATABASE_URL_EU2', owner(regions.euDatabase));
    const silence = await goesSilent(['CLIENT_PLATFORM_DATABASE_URL']);
    expect(await overTheLimit(silence, 'client', { beside: true })).toBe('owns-tenant-table');
  });

  it.each([
    ['the list of databases', 'databases_list'],
    ['a sealed credential', 'database_endpoint'],
  ])(
    'never answered is only %s: refused, not passed; on the same address the check passes later',
    async (_, statement) => {
      const door = await swallows(statement);
      deploy('na', { CLIENT_PLATFORM_DATABASE_URL: door.url });
      expect(await overTheLimit(door, 'client', { beside: true })).toBe(
        'other: NoAnswerError: the database gave no answer within 10 s',
      );
      door.heal();
      setRegistryClock(() => Date.now() + PENDING_SHARE_MS);
      expect(await outcome()).toBe('safe');
      // The database whose list or credential was missing is now among those looked at.
      expect(clientsOf(regions.naDatabase)).toHaveLength(1);
    },
  );

  // The databases only the registry knows, which this deployment and the staff look at too (F3).
  it.each([
    ['client', 'the list of databases', 'databases_list'],
    ['client', 'a sealed credential', 'database_endpoint'],
    ['admin', 'the list of databases', 'databases_list'],
    ['admin', 'a sealed credential', 'database_endpoint'],
  ] as const)(
    '%s: never answered is only %s: refused, and later the unsafe role behind it is found',
    async (kind, _, statement) => {
      await seal('na1', localUrl('admin', regions.naDatabase), 'admin');
      await seal('eu2', bypass(regions.euDatabase), kind);
      try {
        const door = await swallows(statement, { kind });
        deploy('eu', { [`${kind.toUpperCase()}_PLATFORM_DATABASE_URL`]: door.url });
        expect(await overTheLimit(door, kind, { beside: true })).toBe(
          'other: NoAnswerError: the database gave no answer within 10 s',
        );
        expect(lines.filter((l) => !l.startsWith('regions.list_failed '))).toEqual([]);
        door.heal();
        setRegistryClock(() => Date.now() + PENDING_SHARE_MS);
        expect(await outcome(kind)).toBe('bypassrls');
        expect(lines).toContain(unsafeLine('eu2', 'bypassrls'));
      } finally {
        await unseal();
      }
    },
  );

  it('never answered is only the list, beside safe named databases: refused, twice', async () => {
    const door = await swallows('databases_list');
    deploy('eu', {
      CLIENT_PLATFORM_DATABASE_URL: door.url,
      CLIENT_TENANT_DATABASE_URL_EU2: localUrl('client', regions.euDatabase),
    });
    for (const _ of [1, 2])
      expect(await overTheLimit(door, 'client', { beside: true })).toBe(
        'other: NoAnswerError: the database gave no answer within 10 s',
      );
    // The second check shared the question of the first.
    expect(await door.open()).toBe(1);
  });

  it('a credential known to the list and never answered when it is asked again: refused', async () => {
    const door = await swallows('database_endpoint', { butFirst: true });
    deploy('na', { CLIENT_PLATFORM_DATABASE_URL: door.url });
    // It runs out between the list of the databases and the look at them.
    setRegistryClock(() => Date.now() + (door.answered() ? CREDENTIAL_TTL_MS + 1 : 0));
    expect(await overTheLimit(door, 'client', { beside: true, limitMs: 3_000 })).toBe(
      'other: NoAnswerError: the database gave no answer within 3 s',
    );
    expect(await door.open()).toBe(1);
    expect(clientsOf(regions.naDatabase)).toEqual([]);
    expect(lines).toEqual([]);
  });

  // `REST_MS` is over before the list is there: the error that came first does not end the check.
  it.each(['client', 'admin'] as const)(
    '%s: one fails at once and the list comes late: the unsafe role it leads to is told',
    async (kind) => {
      await seal('na1', localUrl('admin', regions.naDatabase), 'admin');
      await seal('eu2', bypass(regions.euDatabase), kind);
      try {
        const door = await late('databases_list', 2_600, kind);
        deploy('eu', {
          [`${kind.toUpperCase()}_PLATFORM_DATABASE_URL`]: door,
          ...(kind === 'admin' && {
            ADMIN_TENANT_DATABASE_URL: `postgres://erp_admin:x@127.0.0.1:${await port(false)}/x`,
          }),
        });
        expect(await outcome(kind)).toBe('bypassrls');
        // With a safe one the error is told as before.
        await seal('eu2', localUrl(kind, regions.euDatabase), kind);
        resetRegistryCaches();
        expect(await outcome(kind)).toMatch(/^other: /);
      } finally {
        await unseal();
      }
    },
    30_000,
  );

  it('one fails at once, an unsafe one answers after 2 s and the list later still: it is told', async () => {
    deploy('eu', {
      ADMIN_PLATFORM_DATABASE_URL: await late('databases_list', 3_500, 'admin'),
      ADMIN_TENANT_DATABASE_URL: `postgres://erp_admin:x@127.0.0.1:${await port(false)}/x`,
      ADMIN_TENANT_DATABASE_URL_EU2: await late(
        'rolbypassrls',
        2_300,
        'admin',
        bypass(regions.euDatabase),
      ),
    });
    expect(await outcome('admin')).toBe('bypassrls');
    await listCame();
  }, 20_000);

  it('an unsafe role found at once does not wait for a list that is late', async () => {
    deploy('eu', {
      ADMIN_PLATFORM_DATABASE_URL: await late('databases_list', 7_000, 'admin'),
      ADMIN_TENANT_DATABASE_URL: bypass(regions.euDatabase),
    });
    const started = performance.now();
    expect(await outcome('admin')).toBe('bypassrls');
    // The readiness route gives up after 5 s.
    expect(performance.now() - started).toBeLessThan(4_500);
    await listCame();
  }, 20_000);

  it('a database that refuses is said at once although another one hangs', async () => {
    deploy('eu', {
      CLIENT_TENANT_DATABASE_URL: `postgres://erp_client:x@127.0.0.1:${await port(false)}/x`,
      CLIENT_TENANT_DATABASE_URL_EU2: `postgres://erp_client:x@127.0.0.1:${await port(true)}/x`,
    });
    expect(await outcome()).toMatch(/^other: .*ECONNREFUSED/);
  });

  it('when several cannot be reached, the first of them is said', async () => {
    const urls = await Promise.all(
      [1, 2].map(async (n) => `postgres://erp_client:x@127.0.0.1:${await port(false)}/x${n}`),
    );
    deploy('eu', {
      CLIENT_TENANT_DATABASE_URL: urls[0],
      CLIENT_TENANT_DATABASE_URL_EU2: urls[1],
    });
    expect(await outcome()).toContain(new URL(String(urls[0])).port);
  });

  it('with an unreadable list checks every id but one known to be of another region', async () => {
    deploy('eu', { CLIENT_TENANT_DATABASE_URL_NA1: owner(regions.naDatabase) });
    expect(await outcome()).toBe('safe');
    // Refused to the client's role, the list fails in another way than one that is not there yet.
    const list = 'function platform_api.databases_list()';
    await regions.sql('platform', `revoke execute on ${list} from erp_client`);
    try {
      setRegistryClock(() => Date.now() + REGISTRY_LIST_TTL_MS + 1);
      // The region is known from the earlier list, and a database keeps it: nothing is opened there.
      expect(await outcome()).toBe('safe');
      expect(clientsOf(regions.naDatabase)).toEqual([]);
      expect(lines).toEqual([
        NO_CREDENTIAL,
        expect.stringMatching(/^regions\.list_failed .*"code":"42501"/),
      ]);
      // Nothing is known of it in a process that starts now: checked, never left out unsaid.
      resetRegistryCaches();
      expect(await outcome()).toBe('owns-tenant-table');
      deploy('eu', {
        CLIENT_TENANT_DATABASE_URL_NA1: undefined,
        CLIENT_TENANT_DATABASE_URL_EU2: owner(regions.euDatabase),
      });
      expect(await outcome()).toBe('owns-tenant-table');
    } finally {
      await regions.sql('platform', `grant execute on ${list} to erp_client`);
    }
  });

  it('with only main checks one URL once and asks for one list', async () => {
    deploy('eu');
    expect(await outcome()).toBe('safe');
    expect(recorded.asked.filter((s) => s.text.includes('databases_list'))).toHaveLength(1);
    // The platform is in the same database here: one URL, one connection for its check.
    expect(recorded.asked.filter((s) => s.text.includes('rolbypassrls'))).toHaveLength(1);
  });

  it('refuses an unsafe role on a database only the registry knows, and names it', async () => {
    deploy('eu');
    await seal('eu2', bypass(regions.euDatabase));
    try {
      expect(await outcome()).toBe('bypassrls');
      expect(lines).toEqual([unsafeLine('eu2', 'bypassrls')]);
      // One that is taken out of service stops nobody.
      await regions.sql(
        'platform',
        `update platform.databases set state = 'disabled' where id = 'eu2'`,
      );
      resetRegistryCaches();
      expect(await outcome()).toBe('safe');
    } finally {
      await regions.sql(
        'platform',
        `update platform.databases set state = 'active' where id = 'eu2'`,
      );
      await unseal();
    }
  });

  it('starts all the same when that database does not answer, its credential does not open, there is no key or no list', async () => {
    deploy('eu');
    await seal('eu2', `postgres://erp_client:${PASSWORD}@127.0.0.1:${await port(true)}/x`);
    try {
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual([expect.stringMatching(/^db\.role_unchecked \{"id":"eu2",/)]);
      expect(lines[0]).not.toContain(PASSWORD);

      lines.length = 0;
      resetRegistryCaches();
      await regions.sql(
        'platform',
        `update platform.database_credentials set sealed = 'v1.k1.a.b.c' where database_id = 'eu2'`,
      );
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual(['regions.credential_unopened {"id":"eu2","role":"client"}']);

      lines.length = 0;
      resetRegistryCaches();
      deploy('eu', { DATABASE_SECRET_KEYS: undefined });
      expect(await outcome()).toBe('safe');
      expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed /)]);

      lines.length = 0;
      resetRegistryCaches();
      deploy('eu');
      await withoutList(async () => expect(await outcome()).toBe('safe'));
      expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed /)]);
    } finally {
      await unseal();
    }
  }, 20_000);
});

describe('a dedicated database', () => {
  const touched = (value: string) =>
    regions.sql('platform', `update platform.databases set touched_at = ${value} where id = 'eu2'`);

  it('is checked while it is in use, and never woken for the check', async () => {
    await regions.sql(
      'platform',
      `update platform.databases set kind = 'dedicated' where id = 'eu2'`,
    );
    try {
      for (const kind of ['client', 'admin'] as const) {
        // Staff know every region: `na1` is safe for them.
        await seal('na1', localUrl('admin', regions.naDatabase), 'admin');
        await seal('eu2', bypass(regions.naDatabase), kind);
        deploy('eu');
        for (const [at, expected] of [
          ['null', 'safe'],
          [`now() - interval '6 minutes'`, 'safe'],
          [`now() - interval '1 minute'`, 'bypassrls'],
        ] as const) {
          resetRegistryCaches();
          resetRecorded();
          await touched(at);
          expect(await outcome(kind), `${kind} ${at}`).toBe(expected);
          const opened = clientsOf(regions.naDatabase).filter((c) => c.login === BYPASS);
          expect(opened, `${kind} ${at}`).toHaveLength(expected === 'safe' ? 0 : 1);
        }
        await unseal();
      }
    } finally {
      await touched('null');
      await regions.sql(
        'platform',
        `update platform.databases set kind = 'shared' where id = 'eu2'`,
      );
      await unseal();
    }
  });
});

describe('a dedicated database that is only read', () => {
  it('is looked at while this process reads it, never woken after, and seen safe before it is left out', async () => {
    const tenant = await regions.createTenant('na');
    await regions.sql(
      'platform',
      `update platform.databases set kind = 'dedicated', touched_at = null where id = 'na1'`,
    );
    /** One check with this credential: what it says, and how many connections it made there. */
    const check = async (url: string) => {
      await seal('na1', url);
      resetRegistryCaches();
      resetRecorded();
      return [await outcome(), clientsOf(regions.naDatabase).length];
    };
    const safe = localUrl('client', regions.naDatabase);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      deploy('na');
      expect(await check(bypass(regions.naDatabase))).toEqual(['safe', 0]);
      const read = async () => {
        await seal('na1', safe);
        resetRegistryCaches();
        await getTenantDb(tenant.tenantId).read((tx) => tx.query('select 1'));
        await endTenantPools();
      };
      await read();
      // Nobody it refuses reads it any more: it is looked at all the same, until it is safe.
      for (let i = 0; i < 3; i += 1) {
        vi.setSystemTime(Date.now() + 4 * 60_000);
        expect(await check(bypass(regions.naDatabase))).toEqual(['bypassrls', 1]);
      }
      vi.setSystemTime(Date.now() + 4 * 60_000);
      expect(await check(safe)).toEqual(['safe', 1]);
      vi.setSystemTime(Date.now() + 2 * 60_000);
      expect(await check(safe)).toEqual(['safe', 0]);
    } finally {
      vi.useRealTimers();
      await endTenantPools();
      await regions.sql(
        'platform',
        `update platform.databases set kind = 'shared' where id = 'na1'`,
      );
    }
  });
});

describe('what a check says beside its answer', () => {
  /** What a hearer was told, as `found:database`. */
  const hearer = () => {
    const words: string[] = [];
    const hear = ({ found, databaseId }: RoleWord) => void words.push(`${found}:${databaseId}`);
    return { words, hear };
  };
  const answer = (hear: RoleHearer, kind: 'client' | 'admin' = 'client') =>
    assertSafeDbRole(kind, hear).then(
      () => 'safe',
      (e: unknown) => (e instanceof UnsafeDbRoleError ? e.reason : `other: ${String(e)}`),
    );

  it('an unsafe role at once, though the answer waits for a database that hangs', async () => {
    deploy('eu', {
      CLIENT_TENANT_DATABASE_URL: `postgres://erp_client:x@127.0.0.1:${await port(true)}/x`,
      CLIENT_TENANT_DATABASE_URL_EU2: owner(regions.euDatabase),
    });
    const first = hearer();
    let said: string | undefined;
    const answered = answer(first.hear).then((text) => {
      said = text;
    });
    await vi.waitFor(() => expect(first.words).toEqual(['unsafe:null']), 1_500);
    expect(said).toBeUndefined();
    // Who comes later to the same check hears it too.
    const second = hearer();
    const same = answer(second.hear);
    expect(second.words).toEqual(['unsafe:null']);
    await answered;
    expect([said, await same]).toEqual(['owns-tenant-table', 'owns-tenant-table']);
    expect(first.words).toEqual(['unsafe:null']);
  });

  it('which database of the registry was unsafe or not seen, and a list that could not be read', async () => {
    deploy('eu');
    try {
      for (const [url, said, words] of [
        [localUrl('client', regions.euDatabase), 'safe', []],
        [bypass(regions.euDatabase), 'bypassrls', ['unsafe:eu2']],
        [`postgres://erp_client:x@127.0.0.1:${await port(false)}/x`, 'safe', ['unseen:eu2']],
      ] as const) {
        await seal('eu2', url);
        resetRegistryCaches();
        const { words: heard, hear } = hearer();
        expect(await answer(hear)).toBe(said);
        expect(heard).toEqual(words);
      }
      resetRegistryCaches();
      await withoutList(async () => {
        const { words, hear } = hearer();
        expect(await answer(hear)).toBe('safe');
        expect(words).toEqual(['unseen:null']);
      });
    } finally {
      await unseal();
    }
  });

  it('a dedicated one that is asleep only after it was found unsafe, until it is seen safe', async () => {
    deploy('eu');
    await regions.sql(
      'platform',
      `update platform.databases set kind = 'dedicated', touched_at = null where id = 'eu2'`,
    );
    try {
      await seal('eu2', bypass(regions.naDatabase));
      const touch = (at: string) =>
        regions.sql(
          'platform',
          `update platform.databases set touched_at = ${at} where id = 'eu2'`,
        );
      const look = async () => {
        resetRegistryCaches();
        resetRecorded();
        const { words, hear } = hearer();
        return [await answer(hear), words, clientsOf(regions.naDatabase).length > 0];
      };
      expect(await look()).toEqual(['safe', [], false]);
      await touch('now()');
      expect(await look()).toEqual(['bypassrls', ['unsafe:eu2'], true]);
      await touch('null');
      expect(await look()).toEqual(['bypassrls', ['unsafe:eu2'], true]);
      await seal('eu2', localUrl('client', regions.naDatabase));
      expect(await look()).toEqual(['safe', [], true]);
      expect(await look()).toEqual(['safe', [], false]);
    } finally {
      await regions.sql(
        'platform',
        `update platform.databases set kind = 'shared' where id = 'eu2'`,
      );
      await unseal();
    }
  });

  it('a refusal names each database that was not looked at, one whose turn never came too', async () => {
    deploy('na');
    // One connection to tenant databases at a time: behind one that hangs, `na1` gets no turn.
    // (`setDbLimits` is for good, so the place it writes to is set here and emptied again.)
    const process = (globalThis as Record<symbol, unknown>)[Symbol.for('erp.db.limits')] as {
      limits: DbLimits | null;
    };
    process.limits = { tenantConnections: 1 };
    for (const [id, url] of [
      ['na0', bypass(regions.naDatabase)],
      ['na00', `postgres://erp_client:x@127.0.0.1:${await port(true, true)}/x`],
    ] as const) {
      await regions.sql(
        'platform',
        `insert into platform.databases (id, region, host) values ($1, 'na', 'local')`,
        [id],
      );
      await seal(id, url);
    }
    try {
      resetRegistryCaches();
      const { words, hear } = hearer();
      expect(await answer(hear)).toBe('bypassrls');
      expect(words[0]).toBe('unsafe:na0');
      expect(words.slice(1).sort()).toEqual(['unseen:na00', 'unseen:na1']);
    } finally {
      process.limits = null;
      for (const table of ['database_credentials where database_id', 'databases where id']) {
        await regions.sql('platform', `delete from platform.${table} in ('na0', 'na00')`);
      }
    }
  }, 20_000);
});

describe('a staff process', () => {
  it('refuses an unsafe role on a database of any region only the registry knows', async () => {
    deploy('eu');
    await seal('na1', localUrl('admin', regions.naDatabase), 'admin');
    try {
      expect(await outcome('admin')).toBe('safe');
      expect(clientsOf(regions.naDatabase).map((c) => c.login)).toEqual(['erp_admin']);
      resetRegistryCaches();
      lines.length = 0;
      await seal('na1', bypass(regions.naDatabase), 'admin');
      expect(await outcome('admin')).toBe('bypassrls');
      expect(lines).toContain(unsafeLine('na1', 'bypassrls'));
    } finally {
      await unseal();
    }
  });

  it('starts all the same when one does not answer, a credential does not open, there is no key or no list', async () => {
    deploy('eu');
    await seal('na1', `postgres://erp_admin:${PASSWORD}@127.0.0.1:${await port(true)}/x`, 'admin');
    try {
      expect(await outcome('admin')).toBe('safe');
      expect(lines).toContainEqual(expect.stringMatching(/^db\.role_unchecked \{"id":"na1",/));

      resetRegistryCaches();
      lines.length = 0;
      await regions.sql(
        'platform',
        `update platform.database_credentials set sealed = 'v1.k1.a.b.c'
          where database_id = 'na1' and role = 'admin'`,
      );
      expect(await outcome('admin')).toBe('safe');
      expect(lines).toContain('regions.credential_unopened {"id":"na1","role":"admin"}');

      resetRegistryCaches();
      lines.length = 0;
      deploy('eu', { DATABASE_SECRET_KEYS: undefined });
      expect(await outcome('admin')).toBe('safe');
      expect(lines).toEqual([expect.stringMatching(/^regions\.list_failed \{"role":"admin",/)]);

      resetRegistryCaches();
      lines.length = 0;
      deploy('eu');
      await withoutList(async () => {
        expect(await outcome('admin')).toBe('safe');
        // What the environment names stops it, as before.
        deploy('eu', { ADMIN_TENANT_DATABASE_URL: owner(regions.euDatabase) });
        expect(await outcome('admin')).toBe('owns-tenant-table');
      });
      expect(lines[0]).toMatch(/^regions\.list_failed /);
    } finally {
      await unseal();
    }
  }, 20_000);
});

// T12HS15b: a right `erp_admin` still holds where the rights are `erp_ops`'s is one more answer of the
// same look, so a database of the registry is checked as one the environment names is.
describe('a database in state B whose erp_admin still holds a right', () => {
  const ADD = ['bb1', 'bb2'];
  const planted = (verb: 'grant' | 'revoke') =>
    regions.sql(
      'na',
      `${verb} usage on schema tenant ${verb === 'grant' ? 'to' : 'from'} erp_admin`,
    );
  const admin = () => localUrl('admin', regions.naDatabase);

  beforeAll(async () => {
    await regions.sql('na', `update hosting.settings set value = 'na1' where key = 'database_id'`);
    await on(owner(regions.naDatabase), (sql) => flipToOps(sql, 'na1'));
    for (const id of ADD) {
      await regions.sql(
        'platform',
        `insert into platform.databases (id, region, host) values ($1, 'na', 'local')`,
        [id],
      );
    }
  }, SCRATCH_TIMEOUT_MS);
  beforeEach(async () => {
    await seal('na1', admin(), 'admin');
    deploy('eu');
  });
  afterEach(async () => {
    await planted('revoke');
    await regions.sql(
      'platform',
      `delete from platform.database_credentials where role <> 'client'`,
    );
  });
  afterAll(async () => {
    await regions.sql('platform', `delete from platform.databases where id = any ($1)`, [ADD]);
    await on(owner(regions.naDatabase), (sql) => giveBack(sql, 'na1'));
  }, SCRATCH_TIMEOUT_MS);

  it('is refused and named when only the registry knows it, and passes once the right is gone', async () => {
    expect(await outcome('admin')).toBe('safe');
    await planted('grant');
    lines.length = 0;
    expect(await outcome('admin')).toBe('tenant-privilege');
    expect(lines).toContain(unsafeLine('na1', 'tenant-privilege'));
    // One connection: the question is asked on that of the look.
    resetRecorded();
    expect(await outcome('admin')).toBe('tenant-privilege');
    expect(clientsOf(regions.naDatabase)).toHaveLength(1);
    await planted('revoke');
    expect(await outcome('admin')).toBe('safe');
  });

  it('two that do not answer beside it hide nothing, within the limit of one', async () => {
    await planted('grant');
    await seal('bb1', `postgres://erp_admin:x@127.0.0.1:${await port(true)}/x`, 'admin');
    await seal('bb2', `postgres://erp_admin:x@127.0.0.1:${await port(true, true)}/x`, 'admin');
    const started = performance.now();
    expect(await outcome('admin')).toBe('tenant-privilege');
    expect(performance.now() - started).toBeLessThan(6_000);
    // Without the right: two lines, and nobody is refused.
    await planted('revoke');
    lines.length = 0;
    expect(await outcome('admin')).toBe('safe');
    expect(
      lines.filter((l) => l.startsWith('db.role_')).map((l) => /"id":"(\w+)"/.exec(l)?.[1]),
    ).toEqual(expect.arrayContaining(['bb1', 'bb2']));
    expect(lines.join('\n')).not.toContain('tenant-privilege');
  }, 30_000);

  it('the list never comes: an error, and refused for one the environment names', async () => {
    await planted('grant');
    const door = await swallows('databases_list', { kind: 'admin' });
    deploy('eu', { ADMIN_PLATFORM_DATABASE_URL: door.url });
    expect(await overTheLimit(door, 'admin', { beside: true })).toBe(
      'other: NoAnswerError: the database gave no answer within 10 s',
    );
    // By the real clock: one that was found does not wait for the list.
    resetRegistryCaches();
    vi.stubEnv('ADMIN_TENANT_DATABASE_URL_NA1', admin());
    expect(await outcome('admin')).toBe('tenant-privilege');
    door.heal();
  }, 30_000);

  it('a credential that is never answered for: an error, never a refusal', async () => {
    await planted('grant');
    const door = await swallows('database_endpoint', { kind: 'admin' });
    deploy('eu', { ADMIN_PLATFORM_DATABASE_URL: door.url });
    expect(await overTheLimit(door, 'admin', { beside: true })).toBe(
      'other: NoAnswerError: the database gave no answer within 10 s',
    );
    door.heal();
  }, 30_000);

  it('a dedicated one nobody wrote to lately is not opened', async () => {
    const set = (kind: string, at: string) =>
      regions.sql(
        'platform',
        `update platform.databases set kind = '${kind}', touched_at = ${at} where id = 'na1'`,
      );
    await planted('grant');
    try {
      await set('dedicated', `now() - interval '6 minutes'`);
      resetRegistryCaches();
      resetRecorded();
      expect(await outcome('admin')).toBe('safe');
      expect(clientsOf(regions.naDatabase)).toEqual([]);
      await set('dedicated', 'now()');
      resetRegistryCaches();
      expect(await outcome('admin')).toBe('tenant-privilege');
    } finally {
      await set('shared', 'null');
    }
  });

  it('a dedicated one where this process works as erp_ops alone is looked at while it does', async () => {
    const set = (kind: string) =>
      regions.sql(
        'platform',
        `update platform.databases set kind = '${kind}', touched_at = null where id = 'na1'`,
      );
    await planted('grant');
    await seal('na1', localUrl('ops', regions.naDatabase), 'ops');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // Away from whatever an earlier case did there.
      vi.setSystemTime(Date.now() + 10 * 60_000);
      await set('dedicated');
      resetRegistryCaches();
      expect(await outcome('admin')).toBe('safe');
      await openTenantPool('na1', 'ops');
      await endTenantPools();
      expect(await outcome('admin')).toBe('tenant-privilege');
      // Once it was seen safe and nobody works there any more it may sleep.
      await planted('revoke');
      expect(await outcome('admin')).toBe('safe');
      vi.setSystemTime(Date.now() + 6 * 60_000);
      resetRegistryCaches();
      resetRecorded();
      expect(await outcome('admin')).toBe('safe');
      expect(clientsOf(regions.naDatabase)).toEqual([]);
    } finally {
      vi.useRealTimers();
      await endTenantPools();
      await set('shared');
    }
  });

  it('an unsafe erp_ops of the registry: its line names it, and one more says the kind', async () => {
    const ops = (database: string) => localUrl('ops', database);
    await seal('na1', ops(regions.naDatabase), 'ops');
    vi.stubEnv('OPS_PLATFORM_DATABASE_URL', ops(regions.euDatabase));
    vi.stubEnv('OPS_TENANT_DATABASE_URL', ops(regions.euDatabase));
    await tellUnsafeOps();
    expect(lines.filter((l) => /^db\.(role_unsafe|ops_)/.test(l))).toEqual([]);
    resetRegistryCaches();
    await seal('na1', admin(), 'ops');
    await tellUnsafeOps();
    expect(lines.filter((l) => /^db\.(role_unsafe|ops_)/.test(l))).toEqual([
      unsafeLine('na1', 'wrong-role'),
      'db.ops_unsafe {"kind":"ops","reason":"wrong-role"}',
    ]);
    // One that does not answer where the environment leads: its code, never its address.
    lines.length = 0;
    const away = await port(false);
    vi.stubEnv('OPS_TENANT_DATABASE_URL', `postgres://erp_ops:x@127.0.0.1:${away}/x`);
    await unseal();
    await regions.sql('platform', `delete from platform.database_credentials where role = 'ops'`);
    resetRegistryCaches();
    await tellUnsafeOps();
    const said = lines.filter((l) => l.startsWith('db.ops_'));
    expect(said).toEqual(['db.ops_unchecked {"kind":"ops","code":"ECONNREFUSED"}']);
  });
});

it('an unfit APP_REGION leaves no named database out, and its value reaches no log line', async () => {
  const value = 'postgres://u:secret@h/db';
  deploy('eu', {
    APP_REGION: value,
    CLIENT_TENANT_DATABASE_URL_NA1: owner(regions.naDatabase),
  });
  expect(await outcome()).toBe('owns-tenant-table');
  expect(lines).toEqual([expect.stringMatching(/^regions\.unfit APP_REGION is no region/)]);
  expect(lines[0]).not.toContain('secret');
});

it('a running check does not answer for another region', async () => {
  await seal('na1', owner(regions.naDatabase));
  deploy('na');
  const na = outcome();
  deploy('eu');
  expect(await Promise.all([na, outcome()])).toEqual(['owns-tenant-table', 'safe']);
});
