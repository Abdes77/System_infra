// A sealed credential is read again as soon as its database refuses the role or does not answer
// (TS7CS09a): what brings the tenants of a registry database back after a switch to its standby
// without a redeploy. Three scratch databases on the shared cluster: a platform database with the
// registry rows, and two tenant databases, `old` and `new`. Each case has a registry id, a tenant
// and pools of its own; its credential names `old` (or an address that answers nothing) and is
// then replaced by one that names `new`. Fencing here is `CONNECT` revoked on the scratch database,
// never a change of a role. The reads of a credential are counted by a module mock of
// platform-api.ts; everything else is real. Every key and id is made at run time.
import { randomBytes } from 'node:crypto';
import { type AddressInfo, connect, createServer, type Server, type Socket } from 'node:net';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDbUnavailable, raisedInTransaction } from '../../src/connection-failure.ts';
import {
  type Change,
  DatabaseMismatchError,
  type TenantReadTx,
  WrongRegionError,
} from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { withCrossRegion } from '../../src/region-scope.ts';
import {
  CREDENTIAL_REREAD_MS,
  databaseUrl,
  forgetCredential,
  resetRegistryCaches,
  setRegistryClock,
} from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, type RingKey, sealSecret } from '../../src/seal.ts';
import {
  endTenantPools,
  getTenantDb,
  openTenantPool,
  reportingPool,
  tenantStatement,
} from '../../src/tenant-db.ts';
import { setTenantWorkLimit } from '../../src/tenant-work.ts';
import { setReportingProbeForTests, setTenantWorkWaitMs } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from './scratch.ts';

/** The reads of a credential: how many, what runs during one, and whether the platform answers. */
const endpoint = vi.hoisted(() => ({
  reads: 0,
  down: false,
  during: undefined as (() => Promise<void>) | undefined,
}));

vi.mock('../../src/platform-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/platform-api.ts')>();
  return {
    ...actual,
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        database_endpoint: async (databaseId: string) => {
          endpoint.reads += 1;
          const during = endpoint.during;
          endpoint.during = undefined;
          await during?.();
          if (endpoint.down) {
            throw Object.assign(new Error('connect ECONNREFUSED platform'), {
              code: 'ECONNREFUSED',
              syscall: 'connect',
              address: 'platform',
            });
          }
          return api.database_endpoint(databaseId);
        },
      };
    },
  };
});

type Sql = ReturnType<typeof postgres>;
type Failure = Error & { code?: string; severity?: string; syscall?: string };

const PREFIX = 'erp_ts6a_fenced_';
const run = `f${randomBytes(4).toString('hex')}`;
const names = { platform: '', old: '', new: '' };
let keys: RingKey[] = [];
let platform: Sql | undefined;
const owners: Partial<Record<'old' | 'new', Sql>> = {};
/** An address of this machine nothing listens on. */
let closedPort = 0;
const proxies: Proxy[] = [];

/** A TCP address in front of the cluster that a case can take away, as a region that is gone. */
interface Proxy {
  port: number;
  /** Ends every connection and listens no more: `ECONNREFUSED` from now on. */
  gone(): Promise<void>;
  /** Ends every connection and resets each new one: `ECONNRESET` before the server speaks. */
  resetting(): void;
  /** Ends every connection, agrees to TLS on each new one and hangs up in its handshake. */
  hangingUp(): void;
}

async function proxy(): Promise<Proxy> {
  const target = platformUrlFor('client');
  const open = new Set<Socket>();
  let resets = false;
  let hangsUp = false;
  const server: Server = createServer((socket) => {
    socket.on('error', () => {});
    if (resets) {
      socket.once('data', () => socket.resetAndDestroy());
      return;
    }
    if (hangsUp) {
      // The request for TLS is answered with yes, the handshake that follows with the end.
      socket.once('data', () => {
        socket.once('data', () => socket.destroy());
        socket.write('S');
      });
      return;
    }
    const upstream = connect(Number(target.port || 5432), target.hostname);
    upstream.on('error', () => socket.destroy());
    upstream.on('close', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
    socket.pipe(upstream).pipe(socket);
    open.add(socket);
    socket.on('close', () => open.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const cut = (): void => {
    for (const socket of open) socket.destroy();
  };
  const made: Proxy = {
    port: (server.address() as AddressInfo).port,
    gone: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        cut();
      }),
    resetting: () => {
      resets = true;
      cut();
    },
    hangingUp: () => {
      hangsUp = true;
      cut();
    },
  };
  proxies.push(made);
  return made;
}

/** The client's URL of one of the tenant databases, on another port when given. */
function urlOf(side: 'old' | 'new', port?: number): string {
  const url = platformUrlFor('client', names[side]);
  if (port !== undefined) {
    url.hostname = '127.0.0.1';
    url.port = String(port);
  }
  // Each case opens pools of its own.
  url.searchParams.set('application_name', `fenced_${side}`);
  return url.toString();
}

const seal = async (databaseId: string, url: string): Promise<void> => {
  await platform?.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, 'client', $2, $3)
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
    [databaseId, sealSecret(url, credentialAad(databaseId, 'client'), keys), keys[0]?.kid ?? ''],
  );
};

let made = 0;
/** A registry database whose credential is `url`, with one tenant. */
async function place(url: string): Promise<{ databaseId: string; tenantId: string }> {
  made += 1;
  const databaseId = `${run}_${made}`;
  await platform?.unsafe(
    `insert into platform.databases (id, region, kind, host, state)
     values ($1, 'eu', 'shared', 'local', 'active')`,
    [databaseId],
  );
  await seal(databaseId, url);
  return { databaseId, tenantId: await tenantIn(databaseId) };
}

/** A new tenant of a registry database. */
async function tenantIn(databaseId: string): Promise<string> {
  const tenantId = newId();
  await platform?.unsafe(
    `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
     values ($1::uuid, 'Fenced', $2, 'active', $3, 'testing', now())`,
    [tenantId, `f${tenantId.replaceAll('-', '').slice(-20)}`, databaseId],
  );
  return tenantId;
}

/** `CONNECT` to `old` taken from the application role, as the fence of a switch does. */
const fence = (): string =>
  superuserSql(`revoke connect on database "${names.old}" from public, erp_client`);
const unfence = (): string =>
  superuserSql(`grant connect on database "${names.old}" to public, erp_client`);

/** How often a caller's function ran. */
const calls = { read: 0, change: 0 };

function change(
  request: string,
  after: (tx: TenantReadTx) => Promise<unknown> = async () => {},
): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.fenced',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      calls.change += 1;
      await tx.query(
        `insert into tenant.outbox (tenant_id, id, topic, payload)
         values ($1::uuid, $2::uuid, 'test.fenced', jsonb_build_object('request', $3::text))`,
        [tx.tenantId, newId(), request],
      );
      await after(tx);
      return 'written';
    },
    audit: () => ({ request }),
    events: () => [{ topic: 'test.event', payload: { request } }],
  };
}

/** The database a transaction ran in and the requests of the tenant's rows there. */
async function seen(tx: TenantReadTx): Promise<{ database: string; requests: string[] }> {
  calls.read += 1;
  const [db] = await tx.query<{ name: string }>('select current_database() as name');
  const rows = await tx.query<{ request: string }>(
    `select payload->>'request' as request from tenant.outbox
      where tenant_id = $1::uuid and topic = 'test.fenced' order by created_at, id`,
    [tx.tenantId],
  );
  return { database: String(db?.name), requests: rows.map((r) => r.request) };
}

/** How many rows of the tenant one side holds, read by its owner. */
async function rowsOn(side: 'old' | 'new', tenantId: string): Promise<number> {
  const rows = await owners[side]?.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    return tx.unsafe(
      `select count(*)::int as n from tenant.outbox where tenant_id = $1::uuid and topic = 'test.fenced'`,
      [tenantId],
    );
  });
  return Number(rows?.[0]?.n);
}

async function rejection(promise: Promise<unknown>): Promise<Failure> {
  try {
    await promise;
  } catch (error) {
    return error as Failure;
  }
  throw new Error('expected a rejection');
}

/** What was logged since the case began, of the one event. */
let warn: ReturnType<typeof vi.spyOn>;
const refetches = (): unknown[] =>
  warn.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .filter((line: string) => line.startsWith('db.credential_refetch '))
    .map((line: string) => JSON.parse(line.slice('db.credential_refetch '.length)));
const line = (databaseId: string, reason: string) => ({ databaseId, role: 'client', reason });

/** A warm pool of the database without a connection, so its next use has to connect. */
const idle = async (databaseId: string): Promise<void> => {
  await (await openTenantPool(databaseId, 'client')).close();
};

beforeAll(async () => {
  names.platform = await createScratch(PREFIX);
  names.old = await createScratch(PREFIX);
  names.new = await createScratch(PREFIX);
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  for (const [name, value] of Object.entries(envFor(names.platform))) {
    if (value !== undefined && process.env[name] !== value) vi.stubEnv(name, value);
  }
  vi.stubEnv('DATABASE_SECRET_KEYS', ring);
  const owner = (db: string): Sql =>
    postgres(platformUrlFor('migrator', db).toString(), { max: 1, onnotice: () => {} });
  platform = owner(names.platform);
  await platform.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  for (const side of ['old', 'new'] as const) {
    owners[side] = owner(names[side]);
    // A copy says it is `main`; without the id it serves the ids of this file.
    await owners[side].unsafe(`delete from hosting.settings where key = 'database_id'`);
  }
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closedPort = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await endTenantPools();
  await Promise.all(proxies.map((p) => p.gone()));
  await Promise.all([platform, ...Object.values(owners)].map((sql) => sql?.end({ timeout: 5 })));
  vi.unstubAllEnvs();
  resetRegistryCaches();
  for (const name of Object.values(names)) dropScratch(name);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  endpoint.reads = 0;
  calls.read = 0;
  calls.change = 0;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  warn.mockRestore();
  setRegistryClock();
  endpoint.down = false;
  endpoint.during = undefined;
  unfence();
  await endTenantPools();
});

describe('a fenced side: CONNECT refused', () => {
  it('a warm pool: the next transaction writes and reads on the new side, one refetch', async () => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    await commitChange(getTenantDb(tenantId, 'client'), change('before'));
    expect(await getTenantDb(tenantId, 'client').read(seen)).toEqual({
      database: names.old,
      requests: ['before'],
    });
    await idle(databaseId);
    fence();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    calls.change = 0;
    expect(await commitChange(getTenantDb(tenantId, 'client'), change('after'))).toBe('written');
    expect(await getTenantDb(tenantId, 'client').read(seen)).toEqual({
      database: names.new,
      requests: ['after'],
    });
    expect(calls.change).toBe(1);
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'fenced')]);
    expect(await rowsOn('old', tenantId)).toBe(1);
  });

  it('a warm pool whose backends the fence ends: no call fails', async () => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    const db = getTenantDb(tenantId, 'client');
    await Promise.all(Array.from({ length: 4 }, () => db.read(seen)));
    fence();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    superuserSql(
      `select pg_terminate_backend(pid) from pg_stat_activity
        where datname = '${names.old}' and usename = 'erp_client'`,
    );
    // The backends' last words may arrive before or after `begin` is sent: neither fails a call.
    const results = await Promise.all(Array.from({ length: 4 }, () => db.read(seen)));
    expect(results.map((r) => r.database)).toEqual(Array(4).fill(names.new));
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toHaveLength(1);
  });

  it.each(['warm', 'cold'])('ten calls at once on a %s pool share one refetch', async (state) => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    const db = getTenantDb(tenantId, 'client');
    if (state === 'warm') {
      await db.read(seen);
      await idle(databaseId);
    } else {
      // Only the credential is cached: the pool is opened by the ten.
      await databaseUrl(databaseId, 'client');
    }
    fence();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    calls.read = 0;
    const results = await Promise.all(Array.from({ length: 10 }, () => db.read(seen)));
    expect(results.map((r) => r.database)).toEqual(Array(10).fill(names.new));
    expect(calls.read).toBe(10);
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'fenced')]);
  });

  it('a single statement outside a transaction finds the new side too', async () => {
    const { databaseId } = await place(urlOf('old'));
    const sql = await openTenantPool(databaseId, 'client');
    await sql.close();
    fence();
    await seal(databaseId, urlOf('new'));
    const text = 'select current_database() as name';
    expect(await tenantStatement(sql, databaseId, 'client', undefined, text)).toEqual([
      { name: names.new },
    ]);
    expect(refetches()).toEqual([line(databaseId, 'fenced')]);
    // A caller that still holds the pool replaced meanwhile: the driver refuses to take the
    // statement, which therefore was never sent; it runs on the new side, without another read.
    endpoint.reads = 0;
    expect((await rejection(sql.unsafe(text))).code).toBe('CONNECTION_ENDED');
    expect(await tenantStatement(sql, databaseId, 'client', undefined, text)).toEqual([
      { name: names.new },
    ]);
    expect(endpoint.reads).toBe(0);
    expect(refetches()).toHaveLength(1);
  });

  // The merge of TS7B and TS7C: a credential read again leads to a pool the region guard judges like
  // the first one (TS7BS12), for a caller whose provisioning has ended too.
  it('a database of another region: its new side is reached inside provisioning only', async () => {
    const text = 'select current_database() as name';
    const sessionsOnNew = () =>
      superuserSql(
        `select count(*) from pg_stat_activity
          where datname = '${names.new}' and application_name = 'fenced_new'`,
      );
    for (const silent of [false, true]) {
      made += 1;
      const databaseId = `${run}_${made}`;
      await platform?.unsafe(
        `insert into platform.databases (id, region, kind, host, state)
         values ($1, 'na', 'shared', 'local', 'active')`,
        [databaseId],
      );
      const way = silent ? await proxy() : undefined;
      await seal(databaseId, urlOf('old', way?.port));
      const held = await withCrossRegion('provision', async () => {
        const sql = await openTenantPool(databaseId, 'client');
        await sql.close();
        return sql;
      });
      if (way) await way.gone();
      else fence();
      await seal(databaseId, urlOf('new'));
      const again = () => tenantStatement(held, databaseId, 'client', undefined, text);
      // What provisioning left behind: the refusal, not the other region's rows.
      expect(await rejection(again())).toBeInstanceOf(WrongRegionError);
      expect(await rejection(openTenantPool(databaseId, 'client'))).toBeInstanceOf(
        WrongRegionError,
      );
      expect(sessionsOnNew()).toBe('0');
      expect(await withCrossRegion('provision', again)).toEqual([{ name: names.new }]);
      await endTenantPools();
      unfence();
    }
  });

  it('a refusal drops only the credential that was refused', async () => {
    const { databaseId } = await place(urlOf('old'));
    const forget = (refused: string) => forgetCredential(databaseId, 'client', undefined, refused);
    // One that is being read right now stays: it was asked for after the refusal of another caller.
    const reading = databaseUrl(databaseId, 'client');
    expect(forget(urlOf('old'))).toBe(false);
    expect(await reading).toBe(urlOf('old'));
    expect(forget(urlOf('new'))).toBe(false);
    await databaseUrl(databaseId, 'client');
    expect(endpoint.reads).toBe(1);
    expect(forget(urlOf('old'))).toBe(true);
    await databaseUrl(databaseId, 'client');
    expect(endpoint.reads).toBe(2);
  });

  it('an unchanged credential: the refusal is thrown after one read, still "unavailable"', async () => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    await databaseUrl(databaseId, 'client');
    fence();
    endpoint.reads = 0;
    const error = await rejection(getTenantDb(tenantId, 'client').read(seen));
    expect(error).toMatchObject({ code: '42501', severity: 'FATAL' });
    expect(isDbUnavailable(error)).toBe(true);
    expect(calls.read).toBe(0);
    expect(endpoint.reads).toBe(1);
  });

  it('a statement refused with 42501 is neither repeated nor read again for', async () => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    const db = getTenantDb(tenantId, 'client');
    await db.read(seen);
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    let ran = 0;
    const refused = 'select * from hosting.settings';
    const inside = await rejection(
      db.read(async (tx) => {
        ran += 1;
        await tx.query(refused);
      }),
    );
    expect(inside).toMatchObject({ code: '42501', severity: 'ERROR' });
    expect(ran).toBe(1);
    const sql = await openTenantPool(databaseId, 'client');
    const alone = await rejection(tenantStatement(sql, databaseId, 'client', undefined, refused));
    expect(alone).toMatchObject({ code: '42501', severity: 'ERROR' });
    expect(await openTenantPool(databaseId, 'client')).toBe(sql);
    expect(endpoint.reads).toBe(0);
    expect(refetches()).toEqual([]);
  });
});

describe('a side that does not answer', () => {
  it('a refusing address and a changed credential: the next call answers from the new side', async () => {
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    await databaseUrl(databaseId, 'client');
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    expect(await commitChange(getTenantDb(tenantId, 'client'), change('moved'))).toBe('written');
    expect(await getTenantDb(tenantId, 'client').read(seen)).toEqual({
      database: names.new,
      requests: ['moved'],
    });
    expect(calls).toEqual({ read: 1, change: 1 });
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'unreachable')]);
  });

  it('a warm pool whose address is gone: ten calls and those that join them, one read', async () => {
    const way = await proxy();
    const { databaseId, tenantId } = await place(urlOf('old', way.port));
    const db = getTenantDb(tenantId, 'client');
    expect((await db.read(seen)).database).toBe(names.old);
    await idle(databaseId);
    await way.gone();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    // Calls that come while the credential is being read wait on the old pool, which is then ended
    // under them: they were never sent and go to the new side as well.
    const late: Promise<{ database: string }>[] = [];
    endpoint.during = async () => {
      for (let i = 0; i < 3; i += 1) late.push(db.read(seen));
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const first = await Promise.all(Array.from({ length: 10 }, () => db.read(seen)));
    const all = [...first, ...(await Promise.all(late))];
    expect(all.map((r) => r.database)).toEqual(Array(13).fill(names.new));
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'unreachable')]);
  });

  it('a single statement: repeated when it could not connect, never when its connection broke', async () => {
    const way = await proxy();
    const { databaseId } = await place(urlOf('old', way.port));
    const sql = await openTenantPool(databaseId, 'client');
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    const statement = (text: string) => tenantStatement(sql, databaseId, 'client', undefined, text);
    const sent = rejection(statement('select pg_sleep(20)'));
    await vi.waitFor(() =>
      expect(
        superuserSql(
          `select count(*) from pg_stat_activity where datname = '${names.old}' and query like 'select pg_sleep(20)%'`,
        ).trim(),
      ).toBe('1'),
    );
    await way.gone();
    expect((await sent).code).toBe('CONNECTION_CLOSED');
    expect(endpoint.reads).toBe(0);
    expect(await statement('select current_database() as name')).toEqual([{ name: names.new }]);
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'unreachable')]);
  });

  it('a connection reset while it opens: a transaction moves on, a single statement does not', async () => {
    const way = await proxy();
    const { databaseId, tenantId } = await place(urlOf('old', way.port));
    const db = getTenantDb(tenantId, 'client');
    await db.read(seen);
    const sql = await openTenantPool(databaseId, 'client');
    await sql.close();
    way.resetting();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    const alone = await rejection(
      tenantStatement(sql, databaseId, 'client', undefined, 'select 1'),
    );
    expect(alone.code).toBe('ECONNRESET');
    expect(endpoint.reads).toBe(0);
    expect((await db.read(seen)).database).toBe(names.new);
    expect(endpoint.reads).toBe(1);
  });

  it('a side that hangs up during the TLS handshake: a transaction moves on', async () => {
    const way = await proxy();
    way.hangingUp();
    const old = new URL(urlOf('old', way.port));
    old.searchParams.set('sslmode', 'require');
    const { databaseId, tenantId } = await place(old.toString());
    await databaseUrl(databaseId, 'client');
    const error = await rejection(openTenantPool(databaseId, 'client'));
    expect(error.code).toBe('ECONNRESET');
    expect(error.syscall).toBeUndefined();
    resetRegistryCaches();
    await databaseUrl(databaseId, 'client');
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    expect((await getTenantDb(tenantId, 'client').read(seen)).database).toBe(names.new);
    expect(endpoint.reads).toBe(1);
  });

  it('a refused caller that drops the credential during the re-read: both reach the new side', async () => {
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    await databaseUrl(databaseId, 'client');
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    let refused: Promise<string> | undefined;
    endpoint.during = async () => {
      expect(forgetCredential(databaseId, 'client', undefined, urlOf('old', closedPort))).toBe(
        true,
      );
      // Its own lookup is slower than the re-read, so that one ends while it is under way.
      endpoint.during = () => new Promise((resolve) => setTimeout(resolve, 300));
      refused = databaseUrl(databaseId, 'client');
    };
    expect((await getTenantDb(tenantId, 'client').read(seen)).database).toBe(names.new);
    expect(await refused).toBe(urlOf('new'));
    expect(endpoint.reads).toBe(2);
  });

  it('an unchanged credential: the first error, and a hundred calls in 5 seconds read it once', async () => {
    let now = 1_000_000;
    setRegistryClock(() => now);
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    const db = getTenantDb(tenantId, 'client');
    await databaseUrl(databaseId, 'client');
    endpoint.reads = 0;
    const errors: Failure[] = [];
    // Some at once and some after each other, all within the 5 seconds.
    for (let round = 0; round < 10; round += 1) {
      errors.push(
        ...(await Promise.all(Array.from({ length: 10 }, () => rejection(db.read(seen))))),
      );
      now += CREDENTIAL_REREAD_MS / 10 - 1;
    }
    expect(errors).toHaveLength(100);
    for (const error of errors) {
      expect(error).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect', port: closedPort });
      expect(isDbUnavailable(error)).toBe(true);
    }
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([line(databaseId, 'unreachable')]);
    expect(calls.read).toBe(0);
    // A credential replaced now is found once the 5 seconds are over.
    await seal(databaseId, urlOf('new'));
    expect((await rejection(db.read(seen))).code).toBe('ECONNREFUSED');
    expect(endpoint.reads).toBe(1);
    now = 1_000_000 + CREDENTIAL_REREAD_MS;
    expect((await db.read(seen)).database).toBe(names.new);
    expect(endpoint.reads).toBe(2);
  });

  it('a platform database that does not answer either: the first error, the credential stays', async () => {
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    const db = getTenantDb(tenantId, 'client');
    await rejection(db.read(seen)); // the tenant's database id and the credential are cached
    setRegistryClock(() => Date.now() + CREDENTIAL_REREAD_MS);
    await seal(databaseId, urlOf('new'));
    endpoint.down = true;
    endpoint.reads = 0;
    for (let i = 0; i < 3; i += 1) {
      const error = await rejection(db.read(seen));
      expect(error).toMatchObject({ code: 'ECONNREFUSED', port: closedPort });
      expect(isDbUnavailable(error)).toBe(true);
    }
    expect(endpoint.reads).toBe(1);
    expect(await databaseUrl(databaseId, 'client')).toBe(urlOf('old', closedPort));
  });
});

describe('what is never read again or repeated', () => {
  it('an environment URL, whatever refuses it', async () => {
    for (const [url, code] of [
      [urlOf('old', closedPort), 'ECONNREFUSED'],
      [urlOf('old'), '42501'],
    ] as const) {
      const { databaseId, tenantId } = await place(urlOf('new'));
      vi.stubEnv(`CLIENT_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`, url);
      fence();
      const error = await rejection(getTenantDb(tenantId, 'client').read(seen));
      expect(error.code).toBe(code);
      const sql = await openTenantPool(databaseId, 'client');
      const alone = await rejection(
        tenantStatement(sql, databaseId, 'client', undefined, 'select 1'),
      );
      expect(alone.code).toBe(code);
      expect(await openTenantPool(databaseId, 'client')).toBe(sql);
    }
    expect(endpoint.reads).toBe(0);
    expect(refetches()).toEqual([]);
  });

  it('a transaction that had begun: no row on either side, the function ran once', async () => {
    const { databaseId, tenantId } = await place(urlOf('old'));
    const db = getTenantDb(tenantId, 'client');
    await db.read(seen);
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    const error = await rejection(
      commitChange(
        db,
        change('lost', (tx) => tx.query('select pg_terminate_backend(pg_backend_pid())')),
      ),
    );
    expect(raisedInTransaction(error)).toBe(true);
    expect(isDbUnavailable(error)).toBe(false);
    expect(calls.change).toBe(1);
    expect(await rowsOn('old', tenantId)).toBe(0);
    expect(await rowsOn('new', tenantId)).toBe(0);
    expect(endpoint.reads).toBe(0);
    expect(refetches()).toEqual([]);
  });

  it('a new credential that names another tenant database: DATABASE_MISMATCH, nothing ran', async () => {
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    await databaseUrl(databaseId, 'client');
    await seal(databaseId, urlOf('new'));
    await owners.new?.unsafe(
      `insert into hosting.settings (key, value) values ('database_id', 'another')`,
    );
    try {
      const error = await rejection(commitChange(getTenantDb(tenantId, 'client'), change('wrong')));
      expect(error).toBeInstanceOf(DatabaseMismatchError);
      expect(calls.change).toBe(0);
      expect(refetches()).toEqual([line(databaseId, 'unreachable')]);
    } finally {
      await owners.new?.unsafe(`delete from hosting.settings where key = 'database_id'`);
    }
    expect(await rowsOn('new', tenantId)).toBe(0);
  });
});

// The merge with TS9A: pools are kept by URL, so a reporting copy and a sealed credential that name
// the very same URL share one pool, and a renewal ends it under the reads of the copy as well.
describe('a reporting copy at the URL of the sealed credential, whose renewal ends their pool', () => {
  const name = (databaseId: string) => `REPORTING_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`;
  const fallbacks = () =>
    warn.mock.calls
      .map((call: unknown[]) => String(call[0]))
      .filter((text: string) => text.startsWith('reporting.fallback '));

  /** A database whose pool the copy opened first, its tenant's reporting handle, another tenant. */
  async function shared() {
    const { databaseId, tenantId } = await place(urlOf('old'));
    vi.stubEnv(name(databaseId), urlOf('old'));
    // A job worker's limit: in an API process a read reaches its own 5 s before the pool's.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '30000');
    setReportingProbeForTests(null);
    const copy = await reportingPool(databaseId);
    const db = getTenantDb(tenantId, 'client', { copy: 'reporting' });
    const first = await db.read(async (tx) => ({ source: tx.source, ...(await seen(tx)) }));
    expect(first).toEqual({ source: 'reporting', database: names.old, requests: [] });
    expect(await openTenantPool(databaseId, 'client')).toBe(copy);
    return { databaseId, tenantId, copy, db, other: await tenantIn(databaseId) };
  }

  /** `old` is fenced, `new` takes over, and an ordinary read of `tenantId` renews the credential. */
  async function renewedBy(databaseId: string, tenantId: string, copy: Sql): Promise<void> {
    fence();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    // The idle connections go, those of a running transaction stay: the next one has to connect.
    superuserSql(
      `select pg_terminate_backend(pid) from pg_stat_activity
        where datname = '${names.old}' and usename = 'erp_client' and state = 'idle'`,
    );
    expect((await getTenantDb(tenantId, 'client').read(seen)).database).toBe(names.new);
    expect(endpoint.reads).toBe(1);
    // A backend's last words may arrive after `begin` was sent: then its connection was lost.
    expect(refetches()).toEqual([
      line(databaseId, expect.stringMatching(/^(fenced|unreachable)$/) as string),
    ]);
    expect(await openTenantPool(databaseId, 'client')).not.toBe(copy);
  }

  /** What the copy's reads ran on, and a read of it that stays open until `finish` is called. */
  function held(db: ReturnType<typeof getTenantDb>) {
    let finish = (): void => {};
    let begun = (): void => {};
    const open = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const read = db.read(async (tx) => {
      begun();
      await tx.query('select 1');
      await open;
      return { source: tx.source, database: (await seen(tx)).database };
    });
    return { read, started, finish: () => finish() };
  }

  afterEach(() => {
    setReportingProbeForTests(null);
    setTenantWorkWaitMs(null);
    vi.stubEnv('TENANT_TX_LIMIT_MS', undefined);
  });

  it('a read that runs ends where it began; one that waits on the ended pool runs once, on the new side', async () => {
    const { databaseId, tenantId, copy, db, other } = await shared();
    setTenantWorkLimit(tenantId, { max: 1, enforce: true });
    setTenantWorkWaitMs(20_000);
    const running = held(db);
    await running.started;
    // Its pool is chosen, its place of the tenant's cap is not free yet.
    const sources: unknown[] = [];
    const waiting = db.read(async (tx) => {
      sources.push(tx.source);
      return (await seen(tx)).database;
    });
    await renewedBy(databaseId, other, copy);
    expect((await rejection(copy.unsafe('select 1'))).code).toBe('CONNECTION_ENDED');
    expect(sources).toEqual([]);
    running.finish();
    expect(await running.read).toEqual({ source: 'reporting', database: names.old });
    expect(await waiting).toBe(names.new);
    expect(sources).toEqual(['main']);
    expect(endpoint.reads).toBe(1);
    expect(fallbacks()).toEqual([
      `reporting.fallback ${JSON.stringify({ databaseId, reason: 'error' })}`,
    ]);
  });

  it('a read still running when the pool closes its connections runs once more, on the new side', async () => {
    const { databaseId, copy, db, other } = await shared();
    // An ended pool gives a running transaction its whole limit (TS6CS07), and 5 s without one.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '0');
    const sources: unknown[] = [];
    let begun = (): void => {};
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const long = db.read(async (tx) => {
      sources.push(tx.source);
      begun();
      if (tx.source === 'reporting') await tx.query('select pg_sleep(20)');
      return (await seen(tx)).database;
    });
    await started;
    await renewedBy(databaseId, other, copy);
    expect(sources).toEqual(['reporting']);
    expect(await long).toBe(names.new);
    expect(sources).toEqual(['reporting', 'main']);
    expect(endpoint.reads).toBe(1);
  }, 20_000);

  it('the same URL named by the environment afterwards: refused, never read again', async () => {
    const { databaseId, tenantId, copy } = await shared();
    vi.stubEnv(`CLIENT_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`, urlOf('old'));
    await copy.close();
    fence();
    await seal(databaseId, urlOf('new'));
    endpoint.reads = 0;
    const error = await rejection(getTenantDb(tenantId, 'client').read(seen));
    expect(error).toMatchObject({ code: '42501', severity: 'FATAL' });
    expect(await openTenantPool(databaseId, 'client')).toBe(copy);
    expect(endpoint.reads).toBe(0);
    expect(refetches()).toEqual([]);
  });

  it('a refusal by the copy forgets no credential; the same one by the database itself does', async () => {
    const { databaseId, tenantId } = await place(urlOf('new'));
    vi.stubEnv(name(databaseId), `${urlOf('new')}_copy`);
    setReportingProbeForTests(null);
    const db = getTenantDb(tenantId, 'client', { copy: 'reporting' });
    expect(await db.read(async (tx) => tx.source)).toBe('reporting');
    // Both now answer for another database id: `hosting.enter` refuses the copy's run, then the
    // one on the database itself, which would have read a credential the copy's refusal forgot.
    await owners.new?.unsafe(
      `insert into hosting.settings (key, value) values ('database_id', 'another')`,
    );
    endpoint.reads = 0;
    try {
      expect(await rejection(db.read(seen))).toBeInstanceOf(DatabaseMismatchError);
      expect(endpoint.reads).toBe(0);
    } finally {
      await owners.new?.unsafe(`delete from hosting.settings where key = 'database_id'`);
    }
    expect(calls.read).toBe(0);
    expect((await getTenantDb(tenantId, 'client').read(seen)).database).toBe(names.new);
    expect(endpoint.reads).toBe(1);
    expect(refetches()).toEqual([]);
  });
});

// Finding TS7C-F2: the mark of a started transaction belongs to one caller.
describe('callers that wait for the same promise', () => {
  it('one failing opening, one caller inside a started transaction: the other is unavailable', async () => {
    const healthy = await place(urlOf('new'));
    const { databaseId, tenantId } = await place(urlOf('old', closedPort));
    await databaseUrl(databaseId, 'client');
    const broken = getTenantDb(tenantId, 'client');
    let other: Promise<Failure> | undefined;
    const outer = await rejection(
      getTenantDb(healthy.tenantId, 'client').read(async () => {
        // Both start in one turn, so they wait for one opening of the pool.
        const inner = broken.read(seen);
        other = rejection(broken.read(seen));
        await inner;
      }),
    );
    const plain = await other;
    expect(outer).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect', port: closedPort });
    expect(raisedInTransaction(outer)).toBe(true);
    expect(isDbUnavailable(outer)).toBe(false);
    expect(plain).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect', port: closedPort });
    expect(plain).not.toBe(outer);
    expect(isDbUnavailable(plain)).toBe(true);
  });

  it('one failing read of a credential: an error for each, with its code and syscall', async () => {
    const { databaseId } = await place(urlOf('old'));
    endpoint.down = true;
    const errors = await Promise.all([
      rejection(databaseUrl(databaseId, 'client')),
      rejection(databaseUrl(databaseId, 'client')),
    ]);
    expect(endpoint.reads).toBe(1);
    expect(errors[0]).not.toBe(errors[1]);
    for (const error of errors) {
      expect(error).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect' });
      expect(isDbUnavailable(error)).toBe(true);
    }
  });
});
