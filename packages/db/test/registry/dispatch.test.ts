// The queue finds its databases and its credentials in the registry (TS6CS07; autobuild/SPEC.md
// Q30.41): `platform_api.dispatch_endpoint` read with the process's own role, `queueDatabases`,
// `openQueue` on a database no variable names, the size of a database, and the time a pool that is
// pushed out gives its transactions. Everything runs in one database of this file's own (a copy of
// the scratch template), which is the platform and every tenant database of its registry at once:
// each sealed URL points at it and carries an `application_name` of its own, so a connection tells
// by which credential it came. No password of a shared role is changed: a "rotated" password is a
// credential that was sealed with a wrong one and is corrected after the process has cached it.
// Every line of `console` and every error of this file is searched for its secrets.
import { randomBytes } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { main as databasesCommand } from '../../../../tools/db/databases.mjs';
import { databaseSizeBytes } from '../../src/capacity.ts';
import { SealError, UnknownDatabaseError } from '../../src/contract.ts';
import { setDbRole } from '../../src/db-role.ts';
import { DbEnvError, type Env, loadDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { platformApi } from '../../src/platform-api.ts';
import {
  type OpenQueueOptions,
  openQueue,
  type Queue,
  type QueueJobData,
  queueDatabases,
  type WorkQueueName,
} from '../../src/queue.ts';
import {
  databaseUrl,
  dispatchCredentialOpens,
  forgetCredential,
  listDatabases,
  resetRegistryCaches,
  setRegistryClock,
  tenantDatabaseIds,
  UNUSABLE_TTL_MS,
} from '../../src/registry.ts';
import {
  credentialAad,
  loadRoleKeys,
  loadSecretKeys,
  type RingKey,
  sealSecret,
} from '../../src/seal.ts';
import {
  endTenantPools,
  getTenantDb,
  openTenantPool,
  setTransactionLimitMs,
} from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const run = `d${randomBytes(4).toString('hex')}`;
const id = (suffix: string): string => `${run}${suffix}`;
const secret = (): string => randomBytes(12).toString('hex');
const ringText = (kid: string): string => `${kid}:${randomBytes(32).toString('base64')}`;
const RING = ringText('k1');
/** The ring of the queue's credential (TS6BS14d); its first key has the same name on purpose. */
const OWN_RING = ringText('k1');
const OWN = 'DATABASE_DISPATCH_SECRET_KEYS';

type Kind = 'shared' | 'dedicated' | 'restore';
type State = 'preparing' | 'active' | 'draining' | 'disabled' | 'retired';

let scratch = '';
let env: Env = {};
let keys: RingKey[] = [];
let queueKeys: RingKey[] = [];
let owner: ReturnType<typeof postgres>;
/** The registry's clock (the caches of lists and credentials). */
let now = 1_000_000;
/** What may appear in no error and no log line. */
const secrets = new Set<string>([RING.slice(3), OWN_RING.slice(3)]);
/** Every line of `console` and every error since the case began. */
let seen: string[] = [];
const queues: Queue[] = [];

/** A URL of the scratch database for `role`, told apart by its `application_name` (`app`). */
function urlOf(role: 'dispatch' | 'admin' | 'client', app?: string, password?: string): string {
  const url =
    role === 'dispatch'
      ? new URL(loadDbEnv('dispatch', env).tenantUrls.main as string)
      : platformUrlFor(role, scratch);
  if (password !== undefined) url.password = password;
  if (app !== undefined) url.searchParams.set('application_name', `${run}_${app}`);
  secrets.add(url.toString());
  secrets.add(url.password);
  return url.toString();
}

/** Seals `url` as the credential of `role` for a registry database (replacing the one it has). */
async function seal(
  databaseId: string,
  url: string,
  role = 'dispatch',
  ring = role === 'dispatch' ? queueKeys : keys,
) {
  const sealed = sealSecret(url, credentialAad(databaseId, role), ring);
  secrets.add(sealed);
  await owner.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $2, $3, $4)
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
    [databaseId, role, sealed, ring[0]?.kid ?? ''],
  );
  return sealed;
}

/** Adds a registry database, with a working `dispatch` credential unless `url` is null. */
async function register(
  databaseId: string,
  {
    kind = 'shared',
    state = 'active',
    url,
  }: { kind?: Kind; state?: State; url?: string | null } = {},
): Promise<void> {
  await owner.unsafe(
    `insert into platform.databases (id, region, kind, host, state)
     values ($1, 'eu', $2, 'local', $3)`,
    [databaseId, kind, state],
  );
  if (url !== null) await seal(databaseId, url ?? urlOf('dispatch', databaseId));
}

const setState = (databaseId: string, state: State) =>
  owner.unsafe('update platform.databases set state = $2 where id = $1', [databaseId, state]);

/** The environment that names `databaseId` for `erp_dispatch` too. */
const naming = (databaseId: string, url = urlOf('dispatch', `env_${databaseId}`)): Env => ({
  ...env,
  [`DISPATCH_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`]: url,
});

async function open(options: OpenQueueOptions): Promise<Queue> {
  const queue = await openQueue({ env, ...options });
  queues.push(queue);
  return queue;
}

/** The text of an error with every field and cause, as an error report would print it. */
const errorText = (error: unknown): string =>
  `${inspect(error, { depth: 6 })}\n${JSON.stringify(error)}\n${(error as Error)?.stack}`;

/** The error a promise rejects with, noted for the search; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (error === undefined) throw new Error('expected a rejection');
  seen.push(errorText(error));
  return error as Error & { code?: string };
}

const idsOf = async (e: Env = env): Promise<string[]> =>
  (await queueDatabases({ env: e })).map((d) => d.id);

/** The lines of one event this case logged so far. */
const lines = (event: string): string[] => seen.filter((line) => line.startsWith(`${event} `));

/** The roles of the server's sessions of the credential named `app`. */
const sessions = async (app: string): Promise<string[]> =>
  (
    await owner.unsafe(
      `select usename::text as role from pg_stat_activity
        where datname = current_database() and application_name = $1`,
      [`${run}_${app}`],
    )
  ).map((r) => String(r.role));

/** Runs `pnpm db:databases` as the operator, who holds both rings. */
async function operator(args: string[], stdin = ''): Promise<void> {
  const write = (t: string) => void seen.push(t);
  const io = { stdin: Readable.from([stdin]), stdout: { write }, stderr: { write } };
  expect(await databasesCommand(args, io, env), args[0]).toBe(0);
}

const jobOf = (tenantId = newId()): QueueJobData => ({
  v: 1,
  job: 'test.dispatch',
  tenantId,
  ref: null,
  n: 0,
});

beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_dispatch_');
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: RING });
  queueKeys = loadRoleKeys('dispatch', { [OWN]: OWN_RING });
  env = { ...envFor(scratch), DATABASE_SECRET_KEYS: RING, [OWN]: OWN_RING };
  // Under `pnpm test:split` the environment of the run names a second tenant database (`b`), which
  // the registry of this platform does not know: this file's processes know `main` only.
  for (const name of Object.keys(env)) {
    if (name.startsWith('DISPATCH_TENANT_DATABASE_URL_')) delete env[name];
  }
  owner = postgres(platformUrlFor('migrator', scratch).toString(), { max: 1, onnotice: () => {} });
  setRegistryClock(() => now);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  setRegistryClock();
  resetRegistryCaches();
  await endTenantPools();
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  seen = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args.map((a) => (a instanceof Error ? errorText(a) : String(a))).join(' '));
    });
  }
});

afterEach(async () => {
  await Promise.all(queues.splice(0).map((queue) => queue.close({ timeoutMs: 1000 })));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  setTransactionLimitMs(5000);
  await owner.unsafe('delete from platform.database_credentials');
  await owner.unsafe(`delete from platform.databases where id <> 'main'`);
  const text = seen.join('\n');
  expect(text).not.toMatch(/postgres(?:ql)?:\/\/[^\s/@]*@/i);
  for (const s of secrets) expect(text.includes(s)).toBe(false);
});

describe('which databases a queue runs on', () => {
  it('serves main, the environment, and each registry database in service with a credential, with kind and touch', async () => {
    const [shared, dedicated] = [id('a'), id('b')];
    await register(shared);
    await register(dedicated, { kind: 'dedicated', state: 'draining' });
    const touched = '2026-12-01T10:00:00.000Z';
    await owner.unsafe('update platform.databases set touched_at = $2 where id = $1', [
      dedicated,
      touched,
    ]);
    // One the environment names needs its row, but no sealed credential.
    const only = id('only');
    await register(only, { url: null });
    expect(await queueDatabases({ env: naming(only) })).toEqual([
      { id: 'main', kind: 'shared', touchedAt: null },
      { id: only, kind: 'shared', touchedAt: null },
      { id: shared, kind: 'shared', touchedAt: null },
      { id: dedicated, kind: 'dedicated', touchedAt: new Date(touched) },
    ]);
    // The other lookups of the role know them as well; the list itself stays closed to it.
    expect(await tenantDatabaseIds({ role: 'dispatch', env })).toEqual(
      ['main', shared, dedicated].sort(),
    );
    expect(await listDatabases({ role: 'dispatch', env })).toEqual([]);
    // A process without a queue serves none, and asks nobody.
    const off: Env = { ...naming(only), DISPATCH_TENANT_DATABASE_URL: '' };
    off.CLIENT_PLATFORM_DATABASE_URL = 'postgres://127.0.0.1:1/none';
    expect(await queueDatabases({ env: off })).toEqual([]);
  });

  it('dispatch-restore: a restored copy is never named, with a credential, nor when the environment names it, nor after it was retired', async () => {
    const copy = id('r');
    await register(copy, { kind: 'restore' });
    const named = naming(copy);
    expect(await idsOf()).toEqual(['main']);
    expect(await idsOf(named)).toEqual(['main']);
    // Its credential is not even answered.
    for (const role of ['client', 'admin'] as const) {
      expect(await platformApi(role, env).dispatch_endpoint(copy)).toBeNull();
    }
    expect(await rejection(databaseUrl(copy, 'dispatch', env))).toBeInstanceOf(
      UnknownDatabaseError,
    );
    expect(await rejection(openQueue({ databaseId: copy, env }))).toBeInstanceOf(DbEnvError);
    // Retired it leaves the list: neither the process that saw it before nor a new one serves it.
    await setState(copy, 'retired');
    now += 60_000;
    expect(await idsOf(named)).toEqual(['main']);
    resetRegistryCaches();
    expect(await idsOf(named)).toEqual(['main']);
  });

  it('dispatch-unlisted: a database of the environment that the registry does not list is left out, with one line per id; main is served', async () => {
    const [retired, never] = [id('a'), id('b')];
    await register(retired, { state: 'retired' });
    const e: Env = { ...naming(retired), ...naming(never) };
    // As in a process that has never seen the registry before.
    expect(await idsOf(e)).toEqual(['main']);
    now += 60_000;
    expect(await idsOf(e)).toEqual(['main']);
    expect(lines('queue.database_unlisted')).toEqual(
      [retired, never].map((one) => `queue.database_unlisted ${JSON.stringify({ id: one })}`),
    );
    // Back in service it is served again.
    await setState(retired, 'active');
    now += 60_000;
    expect(await idsOf(e)).toEqual(['main', retired]);
    // `main` needs no row, but a row may forbid it.
    // Nobody may rename a row (3114), so the guard is off while this one is out of the way. Its
    // mark of a passed gate (3011) names the row and goes with it.
    const rename = (from: string, to: string) =>
      owner.begin(async (sql) => {
        const guard = 'trigger databases_id_fixed';
        await sql.unsafe(`alter table platform.databases disable ${guard}`);
        const checked = await sql.unsafe(
          'delete from platform.database_checks where database_id = $1 returning database_id',
          [from],
        );
        await sql.unsafe('update platform.databases set id = $2 where id = $1', [from, to]);
        if (checked.length > 0) {
          await sql.unsafe('insert into platform.database_checks (database_id) values ($1)', [to]);
        }
        await sql.unsafe(`alter table platform.databases enable ${guard}`);
      });
    await rename('main', 'x');
    try {
      now += 60_000;
      expect(await idsOf(e)).toEqual(['main', retired]);
    } finally {
      await rename('x', 'main');
    }
    await setState('main', 'disabled');
    try {
      now += 60_000;
      expect(await idsOf(e)).toEqual([retired]);
    } finally {
      await setState('main', 'active');
    }
  });

  it('dispatch-list-age: with maxAgeMs no older list is used, calls at the same time share one query, and a failed one leaves the cached list', async () => {
    const added = id('a');
    const fresh = async (maxAgeMs: number) =>
      (await queueDatabases({ env, maxAgeMs })).map((d) => d.id);
    expect(await idsOf()).toEqual(['main']);
    await register(added);
    now += 1_000;
    expect([await idsOf(), await fresh(1_000)]).toEqual([['main'], ['main']]);
    expect(await fresh(999)).toEqual(['main', added]);
    // The new list is the cached one now, for 60 seconds of its own.
    expect(await idsOf()).toEqual(['main', added]);

    // Two calls while the query is held share it.
    const lock = postgres(platformUrlFor('migrator', scratch).toString(), { max: 1 });
    const waiting = () =>
      Number(
        superuserSql(
          `select count(*) from pg_stat_activity
            where datname = '${scratch}' and wait_event_type = 'Lock'`,
        ),
      );
    try {
      await lock.unsafe('begin');
      await lock.unsafe('lock table platform.databases in access exclusive mode');
      now += 1_000;
      const both = [fresh(0), fresh(0)];
      await vi.waitFor(() => expect(waiting()).toBe(1));
      now += 29_000;
      both.push(fresh(0));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(waiting()).toBe(1);
      // One that has not answered for more than 30 seconds is asked again beside it.
      now += 2_000;
      both.push(fresh(0));
      await vi.waitFor(() => expect(waiting()).toBe(2));
      await lock.unsafe('rollback');
      expect(await Promise.all(both)).toEqual(both.map(() => ['main', added]));
    } finally {
      await lock.end({ timeout: 5 });
    }

    const right = (verb: string) =>
      owner.unsafe(`${verb} erp_client`.replace('$', 'platform_api.databases_list()'));
    now += 1_000;
    await right('revoke execute on function $ from');
    try {
      expect((await rejection(fresh(0))).code).toBe('42501');
      expect(await idsOf()).toEqual(['main', added]);
    } finally {
      await right('grant execute on function $ to');
    }
  });

  it('dispatch-list-hangs: a credential without an answer after 10 s fails the list, and the next list asks for it anew', async () => {
    const added = id('a');
    await register(added);
    const lock = postgres(platformUrlFor('migrator', scratch).toString(), { max: 1 });
    const waiting = () =>
      Number(
        superuserSql(
          `select count(*) from pg_stat_activity
            where datname = '${scratch}' and wait_event_type = 'Lock'`,
        ),
      );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await lock.unsafe('begin');
      await lock.unsafe('lock table platform.database_credentials in access exclusive mode');
      const first = rejection(queueDatabases({ env }));
      await vi.waitFor(() => expect(waiting()).toBe(1));
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await first).code).toBe('TIMEOUT');
      // The first read still hangs, as on a connection that died: the second does not wait for it.
      const second = queueDatabases({ env });
      await vi.waitFor(() => expect(waiting()).toBe(2));
      await lock.unsafe('rollback');
      expect((await second).map((d) => d.id)).toEqual(['main', added]);
    } finally {
      vi.useRealTimers();
      await lock.end({ timeout: 5 });
    }
  });

  it('dispatch-states: preparing, disabled and retired databases are not served, active and draining are', async () => {
    const states: State[] = ['preparing', 'active', 'draining', 'disabled', 'retired'];
    for (const state of states) await register(id(state), { state });
    expect(await idsOf()).toEqual(['main', id('active'), id('draining')]);
    // The same for those the environment names.
    for (const state of ['preparing', 'disabled'] as const) {
      expect(await idsOf(naming(id(state))), state).not.toContain(id(state));
    }
    expect(await idsOf(naming(id('draining')))).toContain(id('draining'));
    // One that is retired while the process runs leaves, also when the environment names it.
    const named = naming(id('active'));
    expect(await idsOf(named)).toContain(id('active'));
    await setState(id('active'), 'retired');
    now += 60_000;
    expect(await idsOf(named)).toEqual(['main', id('draining')]);
  });

  it('dispatch-bad-one: a broken or missing credential leaves out its database only, is read once in 60 s and logged when it changes', async () => {
    const [good, broken, none, last] = [id('a'), id('b'), id('c'), id('d')];
    await register(good);
    await register(broken, { url: null });
    await seal(
      broken,
      urlOf('dispatch', broken),
      'dispatch',
      loadRoleKeys('dispatch', { [OWN]: ringText('k9') }),
    );
    await register(none, { url: null });
    await register(last);
    const start = now;
    expect(await idsOf()).toEqual(['main', good, last]);
    const line = (databaseId: string, code: string): string =>
      `db.credential_unusable ${JSON.stringify({ id: databaseId, role: 'dispatch', code })}`;
    const first = [line(broken, 'SEAL_FAILED'), line(none, 'NO_CREDENTIAL')];
    expect(lines('db.credential_unusable')).toEqual(first);
    // Repaired at once, but not read again before 60 seconds are over.
    await seal(broken, urlOf('dispatch', broken));
    now = start + UNUSABLE_TTL_MS - 1;
    expect(await idsOf()).toEqual(['main', good, last]);
    now = start + UNUSABLE_TTL_MS;
    expect(await idsOf()).toEqual(['main', good, broken, last]);
    // `none` was looked at again: the same finding is not logged twice, another one is.
    expect(lines('db.credential_unusable')).toEqual(first);
    await owner.unsafe(
      'update platform.database_credentials set sealed = $2 where database_id = $1',
      [last, 'v1.k1.x.y.z'],
    );
    forgetCredential(last, 'dispatch', env);
    expect(await idsOf()).toEqual(['main', good, broken]);
    expect(lines('db.credential_unusable')).toEqual([...first, line(last, 'SEAL_FAILED')]);
  });

  it('dispatch-platform-down: an error of the platform while reading one credential, or the list, rejects the call and is not remembered', async () => {
    const [a, b] = [id('a'), id('b')];
    await register(a);
    await register(b);
    expect(await idsOf()).toEqual(['main', a, b]);
    // `a` is cached; the platform refuses the read of `b`, the list still answers.
    forgetCredential(b, 'dispatch', env);
    const grant = (verb: string) =>
      owner.unsafe(
        `${verb.replace('$', 'execute on function platform_api.dispatch_endpoint(text)')} erp_client`,
      );
    await grant('revoke $ from');
    try {
      expect((await rejection(queueDatabases({ env }))).code).toBe('42501');
      expect((await rejection(queueDatabases({ env }))).code).toBe('42501');
    } finally {
      await grant('grant $ to');
    }
    // No time has passed: the failure said nothing about the credential.
    expect(await idsOf()).toEqual(['main', a, b]);
    expect(lines('db.credential_unusable')).toEqual([]);
    const gone = new URL(platformUrlFor('client', scratch));
    gone.host = '127.0.0.1:1';
    secrets.add(gone.toString());
    const down = { ...env, CLIENT_PLATFORM_DATABASE_URL: gone.toString() };
    expect((await rejection(queueDatabases({ env: down }))).code).toBe('ECONNREFUSED');
  });

  it("dispatch-no-key: without DATABASE_DISPATCH_SECRET_KEYS, or with a malformed one, the environment's databases are served", async () => {
    const [sealed, own] = [id('a'), id('own')];
    await register(sealed);
    await register(own, { url: null });
    const codes = { '': 'NO_KEY_RING', [`k1:${secret()}`]: 'BAD_KEY_RING' };
    for (const [ring, code] of Object.entries(codes)) {
      const e: Env = { ...naming(own), [OWN]: ring };
      expect(await idsOf(e)).toEqual(['main', own]);
      expect(lines('db.credential_unusable').at(-1)).toContain(`"code":"${code}"`);
      const queue = await open({ env: e, databaseId: own });
      expect(queue.databaseId).toBe(own);
    }
    const unset: Env = { ...env };
    delete unset[OWN];
    expect(await idsOf(unset)).toEqual(['main']);
  });
});

describe('the ring of the queue (TS6BS14d)', () => {
  afterEach(() => setDbRole('client'));

  it('dispatch-own-ring: a process that holds DATABASE_SECRET_KEYS only cannot open a dispatch credential', async () => {
    const O = id('o');
    await operator(['add', '--id', O, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    await operator(['set-credential', '--id', O, '--role', 'client'], urlOf('client'));
    await operator(['set-credential', '--id', O, '--role', 'dispatch'], urlOf('dispatch'));
    await setState(O, 'active');
    const app: Env = { ...env };
    delete app[OWN];
    for (const role of ['client', 'admin'] as const) {
      setDbRole(role);
      await rejection(databaseUrl(O, 'dispatch', app));
      expect(await dispatchCredentialOpens(O, app), role).toBe(false);
      expect(await idsOf(app), role).toEqual(['main']);
      expect(await databaseUrl(O, 'client', app), role).toBe(urlOf('client'));
    }
  });
});

describe('a ring that opens nothing', () => {
  const unusable = () => lines('db.credential_unusable');

  it('dispatch-no-ring: one line names every database whose credential waits for it, once in the process', async () => {
    const [a, b, bare] = [id('a'), id('b'), id('c')];
    const without: Env = { ...env };
    delete without[OWN];
    await register(bare, { url: null });
    const start = now;
    expect(await idsOf(without)).toEqual(['main']);
    const noRow = `db.credential_unusable ${JSON.stringify({ id: bare, role: 'dispatch', code: 'NO_CREDENTIAL' })}`;
    // No database has such a row: nothing is said about the ring.
    expect(unusable()).toEqual([noRow]);
    await register(a);
    await register(b);
    resetRegistryCaches();
    seen = [];
    for (const later of [0, UNUSABLE_TTL_MS, 3 * UNUSABLE_TTL_MS]) {
      now = start + later;
      expect(await idsOf(without)).toEqual(['main']);
    }
    const line = `db.credential_unusable ${JSON.stringify({
      ids: [a, b],
      role: 'dispatch',
      code: 'NO_KEY_RING',
      message: `${OWN} is not set: this process runs no background work on these databases`,
    })}`;
    expect(unusable().sort()).toEqual([noRow, line].sort());
  });

  it('a fault of one ring never blocks the other', async () => {
    const both = id('a');
    await register(both);
    await seal(both, urlOf('client'), 'client');
    const badOwn: Env = { ...env, [OWN]: 'k1:broken' };
    expect(await databaseUrl(both, 'client', badOwn)).toBe(urlOf('client'));
    expect(await idsOf(badOwn)).toEqual(['main']);
    const badShared: Env = { ...env, DATABASE_SECRET_KEYS: 'k1:broken' };
    expect(await idsOf(badShared)).toEqual(['main', both]);
    expect((await rejection(databaseUrl(both, 'client', badShared))).message).toMatch(
      /^DATABASE_SECRET_KEYS entry 1 /,
    );
  });

  it('a key that stands in both rings counts as a ring that opens nothing, also after the cache has it', async () => {
    const S = id('s');
    await register(S);
    expect(await databaseUrl(S, 'dispatch', env)).toBe(urlOf('dispatch', S));
    // The same key under another name in the ring that every process holds.
    const shared: Env = { ...env, DATABASE_SECRET_KEYS: `${RING},k7:${OWN_RING.slice(3)}` };
    const error = await rejection(databaseUrl(S, 'dispatch', shared));
    expect(error).toBeInstanceOf(DbEnvError);
    expect(error.message).toContain(`both DATABASE_SECRET_KEYS and ${OWN}`);
    expect(await idsOf(shared)).toEqual(['main']);
    expect(lines('db.credential_unusable').at(-1)).toContain('"code":"BAD_KEY_RING"');
  });

  it('a credential sealed under DATABASE_SECRET_KEYS does not open, whatever its key is called', async () => {
    const O = id('o');
    await register(O, { url: null });
    await seal(O, urlOf('dispatch', O), 'dispatch', keys);
    expect(await rejection(databaseUrl(O, 'dispatch', env))).toBeInstanceOf(SealError);
    expect(await idsOf()).toEqual(['main']);
    await rejection(openQueue({ databaseId: O, env }));
    expect(await sessions(O)).toEqual([]);
    await operator(['reseal']);
    resetRegistryCaches();
    expect(await idsOf()).toEqual(['main', O]);
  });
});

describe('opening a queue', () => {
  it('dispatch-sealed: on a database no variable names it claims and sends; the credential comes from the operator command', async () => {
    const Y = id('y');
    await operator(['add', '--id', Y, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    // The command takes no `application_name` (TS6BS14), so the queue's sessions are told by login.
    await operator(['set-credential', '--id', Y, '--role', 'dispatch'], urlOf('dispatch'));
    await setState(Y, 'active');
    expect(Object.keys(env).filter((name) => name.endsWith(`_${Y.toUpperCase()}`))).toEqual([]);
    expect(await idsOf()).toEqual(['main', Y]);

    const queue = await open({ databaseId: Y });
    expect(queue.databaseId).toBe(Y);
    await queue.ensureQueues();
    const job = jobOf();
    const jobId = await queue.send('automation', job);
    expect((await queue.fetch('automation')).map((j) => [j.id, j.data])).toEqual([[jobId, job]]);
    expect(await queue.complete('automation', String(jobId))).toBe(true);
    // A pointer of a tenant in that database.
    const [tenantId, outboxId] = [newId(), newId()];
    await owner.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await tx.unsafe(
        `insert into jobs.due (tenant_id, outbox_id, topic, run_at)
         values ($1::uuid, $2::uuid, 'test.dispatch', now())`,
        [tenantId, outboxId],
      );
    });
    const claimed = await queue.claimDue(10, { tenantIds: [tenantId] });
    expect(claimed.map((p) => p.outboxId)).toEqual([outboxId]);
    expect(await queue.deleteDue(claimed.map((p) => p.seq))).toBe(1);
    // It all went through the sealed credential (no variable names Y), as erp_dispatch.
    const [mine] = await owner.unsafe(
      `select count(*)::int as n from pg_stat_activity
        where datname = current_database() and usename = 'erp_dispatch'`,
    );
    expect(Number(mine?.n)).toBeGreaterThan(0);
    // The role still reaches neither the platform nor tenant data.
    expect(() => platformApi('dispatch', env)).toThrow(TypeError);
    expect(() => getTenantDb(tenantId, 'dispatch')).toThrow(TypeError);
  });

  it('without a variable and without a credential the error names the variable; in a regional deployment main has the plain one', async () => {
    const PLAIN = 'DISPATCH_TENANT_DATABASE_URL';
    const regional: Env = {
      APP_REGION: 'na',
      DATABASE_SECRET_KEYS: RING,
      [OWN]: OWN_RING,
      PLATFORM_DATABASE_URL: platformUrlFor('client', scratch).toString(),
    };
    const withIds: Env = { ...regional, [`${PLAIN}_NA1`]: urlOf('dispatch') };
    for (const e of [regional, withIds]) {
      const error = await rejection(openQueue({ env: e }));
      expect(error).toBeInstanceOf(DbEnvError);
      expect(error.message).toBe(`${PLAIN} is not set`);
    }
    const other = await rejection(openQueue({ env: withIds, databaseId: 'na2' }));
    expect(other).toBeInstanceOf(DbEnvError);
    expect(other.message).toBe(`${PLAIN}_NA2 is not set`);
  });

  it('dispatch-env-wins: a variable that names the database is used, not its sealed credential', async () => {
    const E = id('e');
    await register(E, { url: urlOf('dispatch', 'sealed', secret()) });
    const named = naming(E);
    expect(await databaseUrl(E, 'dispatch', named)).toBe(urlOf('dispatch', `env_${E}`));
    expect(await idsOf(named)).toEqual(['main', E]);
    await open({ databaseId: E.toUpperCase(), env: named });
    expect(await sessions(`env_${E}`)).not.toEqual([]);
    // A refused password of the environment is not looked up elsewhere.
    const wrong = naming(E, urlOf('dispatch', 'wrong', secret()));
    await seal(E, urlOf('dispatch', 'sealed'));
    expect((await rejection(openQueue({ databaseId: E, env: wrong }))).code).toBe('28P01');
    expect(lines('db.credential_refetch')).toEqual([]);
    expect(await sessions('sealed')).toEqual([]);
  });

  it('dispatch-rotated: a changed password is picked up once', async () => {
    const W = id('w');
    await register(W, { url: urlOf('dispatch', 'old', secret()) });
    const line = `db.credential_refetch ${JSON.stringify({ databaseId: W, role: 'dispatch' })}`;
    // Still wrong after the second read: the refusal is told, no third try.
    expect((await rejection(openQueue({ databaseId: W, env }))).code).toBe('28P01');
    expect(lines('db.credential_refetch')).toEqual([line]);
    // The old one is cached (the second read); the new one is found by the refusal.
    const fresh = urlOf('dispatch', 'new');
    await seal(W, fresh);
    expect(await databaseUrl(W, 'dispatch', env)).not.toBe(fresh);
    const queue = await open({ databaseId: W });
    expect(queue.databaseId).toBe(W);
    expect(lines('db.credential_refetch')).toEqual([line, line]);
    expect(await sessions('new')).not.toEqual([]);
    // From now on it is the cached one.
    await open({ databaseId: W });
    expect(lines('db.credential_refetch')).toHaveLength(2);
  });

  it(
    'dispatch-moved: a database that moved to its standby is found by the refusal, and by the silence, of the old side',
    async () => {
      // The merge of TS6BS14d and TS7CS09a: the same rule as for the pools of the other roles.
      const fenced = await createScratch('erp_ts6a_dispmoved_');
      try {
        superuserSql(
          `revoke connect on database "${fenced}" from public, erp_client, erp_admin, erp_dispatch`,
        );
        const M = id('m');
        const old = new URL(urlOf('dispatch', 'fenced'));
        old.pathname = `/${fenced}`;
        secrets.add(old.toString());
        const silent = new URL(urlOf('dispatch', 'silent'));
        silent.host = '127.0.0.1:1';
        secrets.add(silent.toString());
        await register(M, { url: old.toString() });
        for (const [from, reason, next, code] of [
          [old, 'fenced', 'moved1', '42501'],
          [silent, 'unreachable', 'moved2', 'ECONNREFUSED'],
        ] as const) {
          resetRegistryCaches();
          await seal(M, from.toString());
          const line = `db.credential_refetch ${JSON.stringify({ databaseId: M, role: 'dispatch', reason })}`;
          // Nothing moved yet: the refusal of the database is told.
          expect((await rejection(openQueue({ databaseId: M, env }))).code).toBe(code);
          expect(lines('db.credential_refetch').at(-1)).toBe(line);
          await seal(M, urlOf('dispatch', next));
          // A side that does not answer is asked about again after 5 seconds at the earliest.
          now += 5_000;
          expect(await databaseUrl(M, 'dispatch', env)).toBe(from.toString());
          await open({ databaseId: M });
          expect(lines('db.credential_refetch').at(-1)).toBe(line);
          expect(await sessions(next)).not.toEqual([]);
        }
      } finally {
        dropScratch(fenced);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('dispatch-rotated-scoped: the queue opened by the second try carries the tenant scope', async () => {
    const W = id('ws');
    await register(W, { url: urlOf('dispatch', 'olds', secret()) });
    expect((await rejection(openQueue({ databaseId: W, env }))).code).toBe('28P01');
    await seal(W, urlOf('dispatch', 'news'));
    const refetched = lines('db.credential_refetch').length;
    const [mine, other] = [newId(), newId()];
    // The cached credential is refused: this queue is the one of the second try.
    const scoped = await open({ databaseId: W, tenantIds: [mine] });
    expect(lines('db.credential_refetch')).toHaveLength(refetched + 1);
    expect(await sessions('news')).not.toEqual([]);
    await scoped.ensureQueues();
    const foreign = await scoped.send('automation', jobOf(other));
    // Its own claim, with no tenant named by the call: the other tenant's job is not taken.
    expect(await scoped.fetch('automation', { batchSize: 10 })).toEqual([]);
    const own = await scoped.send('automation', jobOf(mine));
    expect((await scoped.fetch('automation', { batchSize: 10 })).map((j) => j.id)).toEqual([own]);
    expect(await scoped.complete('automation', String(own))).toBe(true);
    // The job was there to take: a queue without a scope takes it.
    const all = await open({ databaseId: W });
    expect((await all.fetch('automation', { batchSize: 10 })).map((j) => j.id)).toEqual([foreign]);
    expect(await all.complete('automation', String(foreign))).toBe(true);
  });

  it('dispatch-one-tenant: at most 2 connections, and 2 loops for `interactive` and 1 for each other client queue', async () => {
    const D = id('one');
    await register(D, { kind: 'dedicated' });
    const queue = await open({ databaseId: D, oneTenant: true });
    await queue.ensureQueues();
    // Jobs of different tenants, which the limit per tenant does not hold back: what runs at once
    // is the number of loops.
    const names: WorkQueueName[] = ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'];
    for (const name of names) {
      for (let i = 0; i < 4; i++) await queue.send(name, jobOf());
    }
    const running: Record<string, number> = {};
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const loops: number[] = [];
    try {
      for (const name of names) {
        const { options } = await queue.work(name, async () => {
          running[name] = (running[name] ?? 0) + 1;
          await held;
        });
        loops.push(options.localConcurrency);
      }
      expect(loops).toEqual([2, 1, 1, 1, 1]);
      await vi.waitFor(() => {
        expect(running).toEqual({ interactive: 2, automation: 1, bulk: 1, pdf: 1, webhooks: 1 });
      });
      // Many statements at once share the 2 connections; meanwhile no further job started.
      await Promise.all(Array.from({ length: 12 }, () => queue.stats()));
      expect(await sessions(D)).toHaveLength(2);
      expect(running).toEqual({ interactive: 2, automation: 1, bulk: 1, pdf: 1, webhooks: 1 });
    } finally {
      release();
    }
  });
});

describe('what is told', () => {
  it('dispatch-no-leak: no URL, password or sealed value in any error or line of a queue that cannot open', async () => {
    const [wrong, gone, closed] = [id('a'), id('b'), id('c')];
    await register(wrong, { url: urlOf('dispatch', 'x', secret()) });
    const far = new URL(urlOf('dispatch', 'far', secret()));
    far.host = '127.0.0.1:1';
    secrets.add(far.toString());
    await register(gone, { url: far.toString() });
    await register(closed, { url: null });
    await seal(closed, urlOf('dispatch', 'x'), 'client', queueKeys);
    await owner.unsafe(
      `update platform.database_credentials set role = 'dispatch' where role = 'client'`,
    );
    await queueDatabases({ env });
    const onError = (error: unknown) => void seen.push(errorText(error));
    const fails = (databaseId: string, e: Env = env) =>
      rejection(openQueue({ databaseId, env: e, onError }));
    expect((await fails(wrong)).code).toBe('28P01');
    expect((await fails(gone)).code).toBe('ECONNREFUSED');
    // A credential of another role, moved to the row of `dispatch`.
    expect(await fails(closed)).toBeInstanceOf(SealError);
    // The platform refuses the process.
    const refused = platformUrlFor('client', scratch, { name: 'erp_client', password: secret() });
    secrets.add(refused.toString());
    secrets.add(refused.password);
    const down: Env = { ...env, CLIENT_PLATFORM_DATABASE_URL: refused.toString() };
    const refetched = lines('db.credential_refetch').length;
    expect((await fails(wrong, down)).code).toBe('28P01');
    // That refusal is the platform's: no credential of the database is dropped for it.
    expect(lines('db.credential_refetch')).toHaveLength(refetched);
    expect((await rejection(queueDatabases({ env: down }))).code).toBe('28P01');
    // An id nobody knows: the text of before the registry.
    const unknown = await fails(id('zz'));
    expect(unknown).toBeInstanceOf(DbEnvError);
    expect(unknown.message).toBe(
      `DISPATCH_TENANT_DATABASE_URL_${id('zz').toUpperCase()} is not set`,
    );
    expect(seen.length).toBeGreaterThan(6);
  });
});

describe('the size of a database', () => {
  it('database-size: one statement as erp_admin, also through a sealed credential, and given up after the limit', async () => {
    const S = id('s');
    await register(S, { url: null });
    await seal(S, urlOf('admin', S), 'admin');
    const pool = await openTenantPool(S, 'admin', env);
    const sent = vi.spyOn(pool, 'unsafe');
    const bytes = await databaseSizeBytes(S, { env });
    expect(sent.mock.calls.map(([text]) => text)).toEqual([
      'select pg_database_size(current_database())',
    ]);
    // What the server saw last on the one connection (the superuser sees the text of others).
    const last = superuserSql(
      `select usename || ': ' || query from pg_stat_activity where application_name = '${run}_${S}'`,
    );
    expect(last).toBe('erp_admin: select pg_database_size(current_database())');
    const real = Number(superuserSql(`select pg_database_size('${scratch}')`));
    expect(Math.abs(bytes - real)).toBeLessThan(1_000_000);
    expect(await rejection(databaseSizeBytes(id('zz'), { env }))).toBeInstanceOf(
      UnknownDatabaseError,
    );

    // A server that takes the connection and never answers.
    const sockets: Socket[] = [];
    const silent = createServer((socket) => void sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = silent.address() as { port: number };
      const e: Env = {
        ...env,
        ADMIN_TENANT_DATABASE_URL_SILENT: `postgres://erp_admin@127.0.0.1:${port}/x`,
      };
      const late = await rejection(databaseSizeBytes('silent', { env: e, timeoutMs: 50 }));
      expect(late.code).toBe('TIMEOUT');
    } finally {
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });
});

describe('a pool that is pushed out', () => {
  it('pool-evicted: its transactions get the limit of the process, at least 5 s, and 5 s without a limit', async () => {
    vi.stubEnv('TENANT_POOL_MAX', '1');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '');
    const other = id('p');
    const e: Env = {
      ...env,
      [`CLIENT_TENANT_DATABASE_URL_${other.toUpperCase()}`]: urlOf('client', other),
    };
    /** What `end` of the pool is given when the next pool pushes it out. */
    const endedWith = async (): Promise<unknown> => {
      const old = await openTenantPool('main', 'client', e);
      const end = vi.spyOn(old, 'end');
      await openTenantPool(other, 'client', e);
      expect(end).toHaveBeenCalledTimes(1);
      return end.mock.calls[0]?.[0];
    };
    expect(await endedWith()).toEqual({ timeout: 5 });
    setTransactionLimitMs(30_000);
    expect(await endedWith()).toEqual({ timeout: 30 });
    // The variable wins over the process; a short limit and none keep the 5 s.
    for (const [text, timeout] of Object.entries({ '45000': 45, '1000': 5, '0': 5 })) {
      vi.stubEnv('TENANT_TX_LIMIT_MS', text);
      expect(await endedWith(), text).toEqual({ timeout });
    }
  });
});
