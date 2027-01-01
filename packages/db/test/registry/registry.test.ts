// Registry lookups (TS6AS04a, docs/design/part-30.md 2.2, 2.3 and 4.1): the URL of a tenant
// database for one role comes from the environment when it names the id, else from the role's own
// sealed credential; `tenantDatabaseIds` filters the registry and leaves out, with one log line,
// what the role cannot reach; for `dispatch` the process's own role asks (TS6CS07); the caches expire by an
// injected clock; no failure names a URL or a password. Rows are written only in a platform
// database of this file's own (a copy of the scratch template), never in the shared test platform
// database, which is only read. Every key, password and id is made at run time.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DbRole, SealError, UnknownDatabaseError } from '../../src/contract.ts';
import { DbEnvError, type Env, loadDbEnv } from '../../src/env.ts';
import * as entry from '../../src/index.ts';
import { LOCAL_SUPERUSER } from '../../src/local-superuser.ts';
import {
  CREDENTIAL_TTL_MS,
  cachedDatabaseUrl,
  databaseUrl,
  forgetCredential,
  listDatabases,
  REGISTRY_LIST_TTL_MS,
  resetRegistryCaches,
  setRegistryClock,
  tenantDatabaseIds,
} from '../../src/registry.ts';
import {
  credentialAad,
  loadRoleKeys,
  loadSecretKeys,
  type RingKey,
  sealSecret,
} from '../../src/seal.ts';
import { describeFailure } from '../../src/snapshot-fake.ts';
import { closeConnections } from '../../src/testing.ts';
import { scrubUrlError, scrubUrlText } from '../../src/url-scrub.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SCRATCH_PREFIX = 'erp_ts6a_lookup_';
const run = `r${randomBytes(4).toString('hex')}`;
const id = (suffix: string): string => `${run}${suffix}`;
const secret = (): string => randomBytes(12).toString('hex');
const keyText = (): string => randomBytes(32).toString('base64');

// The databases of the scratch registry: id, kind, state, region, and the roles with a credential.
const S = id('s'); // shared, active: client, admin, migrator (and a dispatch row)
const E = id('e'); // shared, active: client, and named by the client's environment
const O = id('o'); // dedicated, active: admin only (another role's row)
const D = id('d'); // dedicated, draining, region ca: client
const P = id('p'); // shared, preparing: client
const R = id('r'); // restore, active: client
const N = id('n'); // shared, active: no credential at all
const X = id('x'); // shared, disabled: client, sealed under a key outside the ring
const LATE = id('t'); // added during the cache test

/** A made-up connection URL with a password made now; nothing ever connects to it. */
const madeUrl = (role: string, host: string): { url: string; password: string } => {
  const password = secret();
  return { url: `postgres://erp_${role}:${password}@${host}.example.test:5432/erp_db`, password };
};

let scratch = '';
let env: Env = {};
let keys: RingKey[] = [];
/** The ring of the `dispatch` credentials (TS6BS14d). */
let queueKeys: RingKey[] = [];
let migrator: ReturnType<typeof postgres> | undefined;
/** Every URL and password this file made; none may appear in an error. */
const secrets: string[] = [];
const sealed: Record<string, { url: string; password: string }> = {};
const envUrlOfE = madeUrl('client', 'env-e');
secrets.push(envUrlOfE.url, envUrlOfE.password);

let now = 1_000_000;

async function insertCredential(
  databaseId: string,
  role: string,
  ring = role === 'dispatch' ? queueKeys : keys,
): Promise<string> {
  const made = madeUrl(role, `${databaseId}-${role}`);
  secrets.push(made.url, made.password);
  const value = sealSecret(made.url, credentialAad(databaseId, role), ring);
  await migrator?.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $2, $3, $4)
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
    [databaseId, role, value, ring[0]?.kid ?? ''],
  );
  sealed[`${databaseId}:${role}`] = made;
  return made.url;
}

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a rejection');
}

/** The `db.registry_skipped` lines written while `fn` ran. */
async function skippedLines<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const result = await fn();
    const lines = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.startsWith('db.registry_skipped '));
    return { result, lines };
  } finally {
    vi.restoreAllMocks();
  }
}

const envIds = (role: DbRole, e: Env): string[] => Object.keys(loadDbEnv(role, e).tenantUrls);

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  const ring = `k1:${keyText()}`;
  const queueRing = `k1:${keyText()}`;
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  queueKeys = loadRoleKeys('dispatch', { DATABASE_DISPATCH_SECRET_KEYS: queueRing });
  env = {
    ...envFor(scratch),
    DATABASE_SECRET_KEYS: ring,
    DATABASE_DISPATCH_SECRET_KEYS: queueRing,
    [`CLIENT_TENANT_DATABASE_URL_${E.toUpperCase()}`]: envUrlOfE.url,
  };
  migrator = postgres(platformUrlFor('migrator', scratch).toString(), {
    max: 1,
    onnotice: () => {},
  });
  await migrator.unsafe(
    `insert into platform.databases (id, region, kind, host, state)
     values ($1, 'eu', 'shared', 'local', 'active'), ($2, 'eu', 'shared', 'local', 'active'),
            ($3, 'eu', 'dedicated', 'neon', 'active'), ($4, 'ca', 'dedicated', 'neon', 'draining'),
            ($5, 'eu', 'shared', 'local', 'preparing'), ($6, 'eu', 'restore', 'local', 'active'),
            ($7, 'eu', 'shared', 'local', 'active'), ($8, 'eu', 'shared', 'local', 'disabled')`,
    [S, E, O, D, P, R, N, X],
  );
  for (const role of ['client', 'admin', 'migrator', 'dispatch']) await insertCredential(S, role);
  await insertCredential(E, 'client');
  await insertCredential(O, 'admin');
  for (const db of [D, P, R]) await insertCredential(db, 'client');
  await insertCredential(X, 'client', loadSecretKeys({ DATABASE_SECRET_KEYS: `k9:${keyText()}` }));
  setRegistryClock(() => now);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  setRegistryClock();
  resetRegistryCaches();
  await migrator?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('databaseUrl', () => {
  it('lets the environment win over a sealed row', async () => {
    expect(await databaseUrl(E, 'client', env)).toBe(envUrlOfE.url);
    expect(await databaseUrl('main', 'client', env)).toBe(loadDbEnv('client', env).tenantUrls.main);
  });

  it('opens the sealed credential of client, admin and migrator when no variable names the id', async () => {
    for (const role of ['client', 'admin', 'migrator'] as const) {
      expect(await databaseUrl(S, role, env)).toBe(sealed[`${S}:${role}`]?.url);
    }
    expect(await databaseUrl(O, 'admin', env)).toBe(sealed[`${O}:admin`]?.url);
  });

  it("never uses another role's row", async () => {
    const error = await rejection(databaseUrl(O, 'client', env));
    expect(error).toBeInstanceOf(UnknownDatabaseError);
    expect(await rejection(databaseUrl(O, 'migrator', env))).toBeInstanceOf(UnknownDatabaseError);
    expect(await rejection(databaseUrl(D, 'admin', env))).toBeInstanceOf(UnknownDatabaseError);
  });

  it('throws UnknownDatabaseError naming the id only for an id nobody knows', async () => {
    const error = await rejection(databaseUrl(id('zz'), 'client', env));
    expect(error).toBeInstanceOf(UnknownDatabaseError);
    expect(error).toMatchObject({ code: 'UNKNOWN_DATABASE', databaseId: id('zz') });
    expect(error.message).toBe(`no tenant database "${id('zz')}" is configured`);
    // Names of the prototype are no environment ids.
    expect(await rejection(databaseUrl('constructor', 'client', env))).toBeInstanceOf(
      UnknownDatabaseError,
    );
  });

  it('throws SealError for a credential sealed under a key outside the ring', async () => {
    expect(await rejection(databaseUrl(X, 'client', env))).toBeInstanceOf(SealError);
  });
});

describe('tenantDatabaseIds', () => {
  it('holds the environment ids and the reachable shared and dedicated databases, active or draining, and logs the rest once', async () => {
    const { result, lines } = await skippedLines(() => tenantDatabaseIds({ role: 'client', env }));
    expect(result).toEqual([...new Set([...envIds('client', env), S, E, D])].sort());
    expect(lines).toEqual([
      `db.registry_skipped ${JSON.stringify({ ids: [N, O], role: 'client' })}`,
    ]);
  });

  it('warms the credential cache of the role for the ids it lists', async () => {
    await skippedLines(() => tenantDatabaseIds({ role: 'admin', env }));
    // The rows change in the platform database; the warmed values still answer.
    const before = sealed[`${S}:admin`]?.url;
    await insertCredential(S, 'admin');
    expect(await databaseUrl(S, 'admin', env)).toBe(before);
    forgetCredential(S, 'admin', env);
    expect(await databaseUrl(S, 'admin', env)).toBe(sealed[`${S}:admin`]?.url);
  });

  it('asks for the credentials one at a time, on one platform connection', async () => {
    const more = Array.from({ length: 6 }, (_, i) => id(`q${i}`));
    await migrator?.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       select q, 'eu', 'shared', 'local', 'active' from unnest($1::text[]) as q`,
      [more as never],
    );
    try {
      const { lines } = await skippedLines(() => tenantDatabaseIds({ role: 'admin', env }));
      expect(lines).toHaveLength(1);
      for (const q of more) expect(lines[0]).toContain(q);
      const open = await migrator?.unsafe(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and usename = 'erp_admin'`,
      );
      expect(open?.[0]?.n).toBe(1);
    } finally {
      await migrator?.unsafe('delete from platform.databases where id = any($1::text[])', [
        more as never,
      ]);
    }
  });

  it('filters by kind, state and region and still holds the environment ids', async () => {
    const base = envIds('client', env);
    const ids = async (opts: Parameters<typeof tenantDatabaseIds>[0]) =>
      (await skippedLines(() => tenantDatabaseIds({ role: 'client', env, ...opts }))).result;
    expect(await ids({ kinds: ['restore'] })).toEqual([...new Set([...base, E, R])].sort());
    expect(await ids({ states: ['preparing'] })).toEqual([...new Set([...base, E, P])].sort());
    expect(await ids({ region: 'ca' })).toEqual([...new Set([...base, E, D])].sort());
    expect(await ids({ kinds: ['dedicated'], states: ['active'] })).toEqual(
      [...new Set([...base, E])].sort(),
    );
  });

  it('writes no line when nothing is left out', async () => {
    const { lines } = await skippedLines(() =>
      tenantDatabaseIds({ role: 'migrator', env, kinds: ['shared'], states: ['active'] }),
    );
    // Shared and active: main (environment), S (migrator row), E and N without one.
    expect(lines).toEqual([
      `db.registry_skipped ${JSON.stringify({ ids: [E, N], role: 'migrator' })}`,
    ]);
    const none = await skippedLines(() =>
      tenantDatabaseIds({ role: 'admin', env, kinds: ['dedicated'], states: ['active'] }),
    );
    // Dedicated and active: O only, which has an admin row.
    expect(none.result).toEqual([...new Set([...envIds('admin', env), O])].sort());
    expect(none.lines).toEqual([]);
  });

  it("on the test target's own platform database (read only): environment ids, at most one line, nothing listed twice", async () => {
    const entries = await listDatabases({ role: 'client' });
    const { result, lines } = await skippedLines(() => tenantDatabaseIds({ role: 'client' }));
    const own = envIds('client', process.env);
    for (const envId of own) expect(result).toContain(envId);
    expect(lines.length).toBeLessThanOrEqual(1);
    const skipped = lines.length
      ? (JSON.parse(lines[0]?.slice('db.registry_skipped '.length) ?? '{}') as {
          ids: string[];
          role: string;
        })
      : { ids: [], role: 'client' };
    expect(skipped.role).toBe('client');
    expect(Object.keys(skipped).sort()).toEqual(['ids', 'role']);
    for (const skippedId of skipped.ids) expect(result).not.toContain(skippedId);
    const wanted = entries
      .filter((e) => ['shared', 'dedicated'].includes(e.kind))
      .filter((e) => ['active', 'draining'].includes(e.state))
      .map((e) => e.id);
    for (const wantedId of wanted) {
      expect(result.includes(wantedId) !== skipped.ids.includes(wantedId)).toBe(true);
    }
  });
});

describe('dispatch', () => {
  it("reads its environment first, without a platform call, then its own sealed credential with the process's role", async () => {
    const extra = madeUrl('dispatch', 'dispatch-q');
    secrets.push(extra.url, extra.password);
    const q = id('q');
    // Every platform URL points at a database that does not exist: any platform call would fail.
    const absent = `erp_ts6a_absent_${secret()}`;
    const dispatchEnv: Env = {
      ...envFor(absent),
      [`DISPATCH_TENANT_DATABASE_URL_${q.toUpperCase()}`]: extra.url,
    };
    expect(await listDatabases({ role: 'dispatch', env: dispatchEnv })).toEqual([]);
    expect(await databaseUrl(q, 'dispatch', dispatchEnv)).toBe(extra.url);
    // What the environment does not name is asked of the platform, which is not there.
    await expect(databaseUrl(S, 'dispatch', dispatchEnv)).rejects.toThrow();
    await expect(tenantDatabaseIds({ role: 'dispatch', env: dispatchEnv })).rejects.toThrow();
    await expect(listDatabases({ role: 'client', env: dispatchEnv })).rejects.toThrow();
    // The scratch registry holds a dispatch row for S and none for D, which has a client row.
    expect(await databaseUrl(S, 'dispatch', env)).toBe(sealed[`${S}:dispatch`]?.url);
    expect(await rejection(databaseUrl(D, 'dispatch', env))).toBeInstanceOf(UnknownDatabaseError);
    const { result, lines } = await skippedLines(() =>
      tenantDatabaseIds({ role: 'dispatch', env }),
    );
    expect(result).toEqual([...new Set([...envIds('dispatch', env), S])].sort());
    expect(lines).toEqual([
      `db.registry_skipped ${JSON.stringify({ ids: [D, E, N, O].sort(), role: 'dispatch' })}`,
    ]);
    expect(await listDatabases({ role: 'dispatch', env })).toEqual([]);
  });
});

describe('caches', () => {
  it('keeps the list 60 seconds by the injected clock', async () => {
    const start = now;
    expect((await listDatabases({ role: 'client', env })).map((e) => e.id)).not.toContain(LATE);
    await migrator?.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       values ($1, 'eu', 'shared', 'local', 'active')`,
      [LATE],
    );
    now = start + REGISTRY_LIST_TTL_MS - 1;
    expect((await listDatabases({ role: 'client', env })).map((e) => e.id)).not.toContain(LATE);
    // Another role has a cache entry of its own.
    expect((await listDatabases({ role: 'admin', env })).map((e) => e.id)).toContain(LATE);
    now = start + REGISTRY_LIST_TTL_MS;
    expect((await listDatabases({ role: 'client', env })).map((e) => e.id)).toContain(LATE);
  });

  it('keeps an opened credential 5 minutes by the injected clock, per role', async () => {
    const start = now;
    const first = await databaseUrl(S, 'client', env);
    await insertCredential(S, 'client');
    const second = sealed[`${S}:client`]?.url;
    expect(second).not.toBe(first);
    now = start + CREDENTIAL_TTL_MS - 1;
    expect(await databaseUrl(S, 'client', env)).toBe(first);
    now = start + CREDENTIAL_TTL_MS;
    expect(await databaseUrl(S, 'client', env)).toBe(second);
  });

  it('answers an opened credential only under the key ring that opened it (TS6AS09)', async () => {
    const url = await databaseUrl(S, 'client', env);
    expect(cachedDatabaseUrl(S, 'client', env)).toEqual({ url, fromCredential: true });
    const noKeys: Env = { ...env };
    delete noKeys.DATABASE_SECRET_KEYS;
    const otherRing: Env = { ...env, DATABASE_SECRET_KEYS: `k2:${keyText()}` };
    for (const other of [noKeys, otherRing]) {
      expect(cachedDatabaseUrl(S, 'client', other)).toBeUndefined();
      expect(await rejection(databaseUrl(S, 'client', other))).toBeInstanceOf(SealError);
    }
    // The ring that opened it is still answered from the cache, not from the row written since.
    await insertCredential(S, 'client');
    expect(await databaseUrl(S, 'client', env)).toBe(url);
    expect(cachedDatabaseUrl(S, 'client', env)).toEqual({ url, fromCredential: true });
  });

  it('asks again for a database without a credential (a missing one is not remembered)', async () => {
    const late = id('w');
    await migrator?.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       values ($1, 'eu', 'shared', 'local', 'active')`,
      [late],
    );
    expect(await rejection(databaseUrl(late, 'client', env))).toBeInstanceOf(UnknownDatabaseError);
    const url = await insertCredential(late, 'client');
    expect(await databaseUrl(late, 'client', env)).toBe(url);
  });
});

describe('no URL and no password in any failure', () => {
  it('in the errors of a refused connection, a sealed value that does not open, an unknown id and a bad key ring', async () => {
    const password = secret();
    secrets.push(password);
    const bad: Env = { ...env };
    for (const name of ['CLIENT_PLATFORM_DATABASE_URL', 'ADMIN_PLATFORM_DATABASE_URL']) {
      const url = new URL(env[name] as string);
      url.password = password;
      bad[name] = url.toString();
      secrets.push(url.toString());
    }
    const absent = envFor(`erp_ts6a_absent_${secret()}`);
    const keyRing = `k1:${keyText()}`;
    secrets.push(keyRing.slice(3));
    const errors = [
      await rejection(listDatabases({ role: 'client', env: bad })),
      await rejection(tenantDatabaseIds({ role: 'admin', env: bad })),
      await rejection(databaseUrl(S, 'client', bad)),
      await rejection(listDatabases({ role: 'client', env: absent })),
      await rejection(databaseUrl(X, 'client', env)),
      await rejection(databaseUrl(id('zz'), 'admin', env)),
      await rejection(databaseUrl(S, 'client', { ...env, DATABASE_SECRET_KEYS: `${keyRing},x` })),
    ];
    expect(errors[6]).toBeInstanceOf(DbEnvError);
    for (const error of errors) {
      const text = `${error.message}\n${error.stack ?? ''}\n${JSON.stringify(error)}`;
      expect(text).not.toMatch(/postgres(ql)?:\/\//i);
      for (const s of secrets) expect(text).not.toContain(s);
    }
  });

  it('scrubs with one rule: scrubUrlError, scrubUrlText and the fake source share it', () => {
    const { url, password } = madeUrl('client', 'scrub');
    const text = `connect to ${url} failed; password ${password}`;
    expect(scrubUrlText(text, [password, ''])).toBe('connect to <url> failed; password <secret>');
    const error = scrubUrlError(new Error(text), url) as Error;
    expect(error.message).toBe('connect to <url> failed; password <secret>');
    const local = `postgresql://u:${LOCAL_SUPERUSER.password}@localhost/x said ${LOCAL_SUPERUSER.password}`;
    expect(describeFailure(new Error(local))).toBe('<url> said <secret>');
  });

  it('exports the lookups but not databaseUrl or the seams from @erp/db', () => {
    expect(typeof entry.listDatabases).toBe('function');
    expect(typeof entry.tenantDatabaseIds).toBe('function');
    expect(entry.UnknownDatabaseError).toBe(UnknownDatabaseError);
    for (const name of [
      'databaseUrl',
      'forgetCredential',
      'resetRegistryCaches',
      'setRegistryClock',
      'scrubUrlError',
      'scrubUrlText',
    ]) {
      expect(Object.keys(entry)).not.toContain(name);
    }
  });
});
