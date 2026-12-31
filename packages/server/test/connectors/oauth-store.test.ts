// The OAuth token store (TOAUS03; autobuild/SPEC.md Q37.61, Q37.64): tokens sealed into the
// connection's own box beside its other secrets, for the row's `boxOwner` only; the
// `integration_oauth` row; a token write that leaves the connection's version alone, and an
// administrator's update that reseals from the box under its row lock; the refresh lease (granted
// once, also with no OAuth row; null for a removed connection, with no row left; taken again only
// after it ran out, moved into the past by the migrator, never by waiting); a stale refresher that
// writes nothing; `turned` once; a 16 KiB token; and no token in any audit row, outbox row, error
// or answer (the forms of `needles.ts`).
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  boxOwner,
  ConnectionInputError,
  ConnectionNotFoundError,
  type ConnectorDef,
  claimRefreshLease,
  createConnection,
  defineConnector,
  ensureRefreshLease,
  getConnector,
  MAX_TOKEN_BYTES,
  markRefreshFailed,
  OAuthLeaseLostError,
  type OAuthTokens,
  openSecrets,
  readConnection,
  readOAuthStatus,
  releaseRefreshLease,
  removeConnection,
  SecretsUnavailableError,
  sealSecrets,
  storeTokens,
  updateConnection,
} from '../../src/connectors/index.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

/** The administrators for one case, instead of the real ones: more than one `notify` takes. */
const crowd = vi.hoisted(() => ({ userIds: null as string[] | null }));
vi.mock('../../src/tenant-admins.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/tenant-admins.ts')>();
  return {
    ...real,
    tenantAdmins: async (...args: Parameters<typeof real.tenantAdmins>) =>
      crowd.userIds?.map((userId) => ({ userId, email: `${userId}@example.test`, name: '' })) ??
      real.tenantAdmins(...args),
  };
});
afterEach(() => {
  crowd.userIds = null;
});

const HOST = 'api.store-vendor.example.com';
const run = newId().replaceAll('-', '').slice(-12);
const tag = () => newId().replaceAll('-', '').slice(-10);

/** A code-flow connector with a secret of its own and a setting that does not move it. */
const keyed: ConnectorDef =
  getConnector('oauthstore_keyed') ??
  defineConnector({
    key: 'oauthstore_keyed',
    feature: 'connectors.oauth',
    nameKey: 'connectors:oauthstore.name',
    hosts: { fixed: [HOST] },
    settings: [{ name: 'region', type: 'text', labelKey: 'connectors:oauthstore.region' }],
    secrets: [{ name: 'apiKey', labelKey: 'connectors:oauthstore.apiKey' }],
    operations: [
      {
        key: 'me',
        labelKey: 'connectors:oauthstore.me',
        input: [],
        output: [],
        build: () => ({ method: 'GET', url: `https://${HOST}/api/me` }),
        read: () => ({}),
      },
    ],
    oauth: {
      flow: 'code',
      authorizeUrl: `https://${HOST}/authorize`,
      tokenUrl: `https://${HOST}/token`,
      scopes: ['me.read'],
      clientIdEnv: 'OAUTH_OAUTHSTORE_CLIENT_ID',
      clientSecretEnv: 'OAUTH_OAUTHSTORE_CLIENT_SECRET',
    },
  });
const cc = defineFakeOAuthConnector({
  key: 'oauthstore_cc',
  host: 'id.store-cc.example.com',
  flow: 'client_credentials',
});

/** Every planted value; each holds characters that base64 and URL encoding change. */
const planted = new Map<string, string>();
const plant = (name: string): string => {
  const value = `${name}-planted/${run}+${tag()}=é`;
  planted.set(`${name} ${planted.size}`, value);
  return value;
};
const needles = (): Needle[] => [...planted].flatMap(([name, value]) => formsOf(name, value));
/** Answers and error texts the test saw; searched at the end. */
const seen: string[] = [];
const keep = <T>(value: T): T => {
  seen.push(JSON.stringify(value) ?? '');
  return value;
};

let tenant: SeededTenant;
let other: SeededTenant;
let db: TenantDb;
let actor: Actor;

beforeAll(async () => {
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `oas${tag()}`, plan: `plan${tag()}`, users: [owner] });
  other = await seedTenant({
    subdomain: `oasb${tag()}`,
    plan: `plan${tag()}`,
    users: [`b${tag()}@example.test`],
  });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);

const tokensOf = (over: Partial<OAuthTokens> = {}): OAuthTokens => ({
  accessToken: plant('access'),
  refreshToken: plant('refresh'),
  expiresAt: new Date(Date.now() + 3_600_000),
  scopes: ['me.read'],
  ...over,
});

/** The administrator's secret of the last keyed connection. */
let plantedKey = '';

async function keyedConnection(): Promise<string> {
  const id = newId();
  plantedKey = plant('apiKey');
  await createConnection(
    db,
    actor,
    {
      id,
      key: `k_${tag()}`,
      name: 'Keyed vendor',
      connector: keyed.key,
      settings: { region: 'eu' },
      secrets: { apiKey: plantedKey },
    },
    { features: ['connectors.oauth'] },
  );
  return id;
}

async function ccConnection(): Promise<string> {
  const id = newId();
  await createConnection(
    db,
    actor,
    { id, key: `c_${tag()}`, name: 'CC vendor', connector: cc.key, settings: {} },
    { features: ['connectors.oauth'] },
  );
  return id;
}

async function rowOf(id: string) {
  const row = await readConnection(db, id);
  if (row === null) throw new Error('no such connection');
  return row;
}

/** One statement as the migrator in the tenant (a writer of the table that holds no key). */
async function asMigrator(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}

const oauthRows = (id: string) =>
  asMigrator('select * from tenant.integration_oauth where connection_id = $1::uuid', [id]);

/** The audit and outbox rows of a connection. */
async function auditCount(id: string): Promise<number> {
  const [row] = await asMigrator(
    `select (select count(*)::int from tenant.audit_log where object_id = $1)
          + (select count(*)::int from tenant.outbox where payload->>'connectionId' = $1) as n`,
    [id],
  );
  return Number(row?.n);
}

/** What fails, kept to be searched: the error's name, message and own fields. */
async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    keep({ ...(error as object), name: (error as Error).name, message: (error as Error).message });
    return error;
  }
  throw new Error('expected a failure');
}

describe('storeTokens and readOAuthStatus', () => {
  it('seals the tokens beside an existing secret, keeps it, and shows the state without a token', async () => {
    const id = await keyedConnection();
    expect(keep(await readOAuthStatus(db, id))).toBeNull();
    const tokens = tokensOf({ scopes: ['me.read', 'me.write'] });
    const stored = keep(
      await storeTokens(db, actor, { connectionId: id, flow: 'code', tokens, kind: 'connect' }),
    );
    expect(stored).toEqual({ expiresAt: tokens.expiresAt });
    const row = await rowOf(id);
    expect(row.secretNames).toEqual(['apiKey', 'oauthAccessToken', 'oauthRefreshToken']);
    expect(row.version).toBe(1);
    const opened = openSecrets(tenant.tenantId, boxOwner(row), row.secretBox as never);
    expect(opened).toEqual({
      apiKey: plantedKey,
      oauthAccessToken: tokens.accessToken,
      oauthRefreshToken: tokens.refreshToken,
    });
    expect(openTokens(row, keyed)).toEqual({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
    const status = keep(await readOAuthStatus(db, id));
    expect(status).toMatchObject({
      connectionId: id,
      flow: 'code',
      connected: true,
      expiresAt: tokens.expiresAt,
      scopes: ['me.read', 'me.write'],
      refreshedAt: null,
      refreshFailedAt: null,
      refreshFailedCode: null,
    });
    expect(status?.connectedAt).toBeInstanceOf(Date);
    const [oauth] = await oauthRows(id);
    expect(oauth).toMatchObject({
      flow: 'code',
      connected_by: actor.userId,
      refresh_lease_id: null,
    });
    expect(JSON.stringify(oauth)).not.toContain(tokens.accessToken);
  });

  it('opens the box only for the row’s own owner: not for another tenant or another row', async () => {
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    const row = await rowOf(id);
    const box = row.secretBox as never;
    expect(() => openSecrets(other.tenantId, boxOwner(row), box)).toThrow(SecretsUnavailableError);
    expect(() => openSecrets(tenant.tenantId, boxOwner({ ...row, id: newId() }), box)).toThrow(
      SecretsUnavailableError,
    );
    expect(() => openTokens({ ...row, id: newId() }, keyed)).toThrow(SecretsUnavailableError);
    expect(() => openTokens({ ...row, tenantId: other.tenantId }, keyed)).toThrow(
      SecretsUnavailableError,
    );
    expect(() => openTokens({ ...row, host: 'elsewhere.example.com' }, keyed)).toThrow(
      SecretsUnavailableError,
    );
    expect(() => openTokens({ ...row, settings: { region: 'us' } }, keyed)).toThrow(
      SecretsUnavailableError,
    );
    // A box the migrator copied into another connection of the tenant does not open there, and
    // a token write to that connection refuses rather than drop its secrets.
    const twin = await keyedConnection();
    await asMigrator(
      'update tenant.integration_connections set secret_box = $2::jsonb where id = $1::uuid',
      [twin, JSON.stringify(row.secretBox)],
    );
    expect(() => openTokens(row, keyed)).not.toThrow();
    const twinRow = await rowOf(twin);
    expect(() => openTokens(twinRow, keyed)).toThrow(SecretsUnavailableError);
    const before = await auditCount(twin);
    const error = await failure(
      storeTokens(db, actor, {
        connectionId: twin,
        flow: 'code',
        tokens: tokensOf(),
        kind: 'connect',
      }),
    );
    expect(error).toBeInstanceOf(SecretsUnavailableError);
    expect(await auditCount(twin)).toBe(before);
    expect(await oauthRows(twin)).toEqual([]);
  });

  it('leaves the version alone; an administrator’s update right after a refresh succeeds and keeps the new tokens', async () => {
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    const lease = await claimRefreshLease(db, actor, id, keyed);
    expect(lease).not.toBeNull();
    const fresh = tokensOf();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: fresh,
      kind: 'refresh',
      leaseId: lease as string,
    });
    expect((await rowOf(id)).version).toBe(1);
    expect(
      keep(await updateConnection(db, actor, { id, expectedVersion: 1, name: 'Renamed' })),
    ).toEqual({
      version: 2,
    });
    expect(openTokens(await rowOf(id), keyed)).toEqual({
      accessToken: fresh.accessToken,
      refreshToken: fresh.refreshToken,
    });
    // A setting that does not move the connection: the box is sealed again for the new settings,
    // the tokens and the administrator's secret with it, and the OAuth row stays.
    await updateConnection(db, actor, { id, expectedVersion: 2, settings: { region: 'us' } });
    const moved = await rowOf(id);
    expect(moved.secretNames).toEqual(['apiKey', 'oauthAccessToken', 'oauthRefreshToken']);
    expect(openTokens(moved, keyed).accessToken).toBe(fresh.accessToken);
    expect(openSecrets(tenant.tenantId, boxOwner(moved), moved.secretBox as never).apiKey).toBe(
      plantedKey,
    );
    expect((await readOAuthStatus(db, id))?.connected).toBe(true);
    const status = await readOAuthStatus(db, id);
    expect(status?.refreshedAt).toBeInstanceOf(Date);
  });

  it('reseals in an update from the box under its row lock: a refresh between its first read and its lock is kept', async () => {
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    const before = await rowOf(id);
    const newer = plant('newer-access');
    // The migrator holds the row; the update reads the box, then waits for the lock.
    let update: Promise<{ version: number }> | undefined;
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query('select 1 from tenant.integration_connections where id = $1::uuid for update', [
        id,
      ]);
      update = updateConnection(db, actor, { id, expectedVersion: 1, settings: { region: 'ap' } });
      const deadline = Date.now() + 10_000;
      for (;;) {
        // A session that waits for this transaction: the update at its row lock.
        const waiting = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_locks w
             join pg_locks h on h.locktype = 'transactionid'
              and h.transactionid = w.transactionid and h.granted and h.pid = pg_backend_pid()
            where w.locktype = 'transactionid' and not w.granted`,
        );
        if (Number(waiting[0]?.n) > 0) break;
        if (Date.now() > deadline) throw new Error('the update never waited for the row lock');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      // A refresh writes a newer access token, as storeTokens seals it, while the update waits.
      const opened = openSecrets(tenant.tenantId, boxOwner(before), before.secretBox as never);
      const box = sealSecrets(tenant.tenantId, boxOwner(before), {
        ...opened,
        oauthAccessToken: newer,
      });
      await c.query(
        'update tenant.integration_connections set secret_box = $2::jsonb where id = $1::uuid',
        [id, JSON.stringify(box)],
      );
      await c.query('commit');
    });
    expect(await update).toEqual({ version: 2 });
    expect(openTokens(await rowOf(id), keyed).accessToken).toBe(newer);
  });

  it('keeps the old refresh token when a refresh answer has none; a new sign-in without one drops it', async () => {
    const id = await keyedConnection();
    const first = tokensOf();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: first,
      kind: 'connect',
    });
    const { refreshToken: _none, ...noRefresh } = tokensOf();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: noRefresh,
      kind: 'refresh',
    });
    expect(openTokens(await rowOf(id), keyed)).toEqual({
      accessToken: noRefresh.accessToken,
      refreshToken: first.refreshToken,
    });
    const again = { ...tokensOf(), refreshToken: undefined };
    delete again.refreshToken;
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: again,
      kind: 'connect',
    });
    const row = await rowOf(id);
    expect(openTokens(row, keyed)).toEqual({ accessToken: again.accessToken });
    expect(row.secretNames).toEqual(['apiKey', 'oauthAccessToken']);
  });

  it('stores a token of 16 KiB and refuses a longer one with no value in the error', async () => {
    const id = await keyedConnection();
    const start = plant('big');
    const exact = `${start}${'x'.repeat(MAX_TOKEN_BYTES - Buffer.byteLength(start, 'utf8'))}`;
    expect(Buffer.byteLength(exact, 'utf8')).toBe(MAX_TOKEN_BYTES);
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf({ accessToken: exact }),
      kind: 'connect',
    });
    expect(openTokens(await rowOf(id), keyed).accessToken).toBe(exact);
    const tooLong = `${exact}z`;
    const error = await failure(
      storeTokens(db, actor, {
        connectionId: id,
        flow: 'code',
        tokens: tokensOf({ accessToken: tooLong }),
        kind: 'refresh',
      }),
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(openTokens(await rowOf(id), keyed).accessToken).toBe(exact);
  });

  it('refuses a connection that is gone or whose connector has no OAuth, writing nothing', async () => {
    expect(
      await failure(
        storeTokens(db, actor, {
          connectionId: newId(),
          flow: 'code',
          tokens: tokensOf(),
          kind: 'connect',
        }),
      ),
    ).toBeInstanceOf(ConnectionNotFoundError);
    const plain = newId();
    await createConnection(
      db,
      actor,
      {
        id: plain,
        key: `h_${tag()}`,
        name: 'Plain',
        connector: 'http',
        settings: { baseUrl: 'https://api.example.com/v1', auth: 'none' },
      },
      { features: ['connectors.http'] },
    );
    const before = await auditCount(plain);
    const error = await failure(
      storeTokens(db, actor, {
        connectionId: plain,
        flow: 'code',
        tokens: tokensOf(),
        kind: 'connect',
      }),
    );
    expect(error).toBeInstanceOf(ConnectionInputError);
    expect((error as ConnectionInputError).issues).toEqual([
      { path: 'connector', code: 'oauth_off' },
    ]);
    expect(await auditCount(plain)).toBe(before);
    expect((await rowOf(plain)).secretNames).toEqual([]);
    expect(await oauthRows(plain)).toEqual([]);
  });
});

describe('the refresh lease', () => {
  it('grants a lease on a connection with no OAuth row once, and that row is not connected', async () => {
    const id = await ccConnection();
    const leases = keep(
      await Promise.all(Array.from({ length: 5 }, () => claimRefreshLease(db, actor, id, cc))),
    );
    expect(leases.filter((l) => l !== null)).toHaveLength(1);
    const rows = await oauthRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      flow: 'client_credentials',
      connected_at: null,
      refresh_lease_id: leases.find((l) => l !== null),
    });
    expect(keep(await readOAuthStatus(db, id))).toMatchObject({
      connected: false,
      flow: 'client_credentials',
    });
  });

  it('answers null to a second claim while the first holds, and grants it once the lease ran out', async () => {
    const id = await ccConnection();
    const first = await claimRefreshLease(db, actor, id, cc);
    expect(first).not.toBeNull();
    expect(await claimRefreshLease(db, actor, id, cc)).toBeNull();
    // The lease runs out: moved into the past by the migrator, no waiting.
    await asMigrator(
      `update tenant.integration_oauth set refresh_lease_until = now() - interval '1 second'
        where connection_id = $1::uuid`,
      [id],
    );
    const second = await claimRefreshLease(db, actor, id, cc);
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    // The first holder lost it: its tokens are not written, nor its failure, nor its release.
    const before = await auditCount(id);
    const stale = await failure(
      storeTokens(db, actor, {
        connectionId: id,
        flow: 'client_credentials',
        tokens: tokensOf(),
        kind: 'refresh',
        leaseId: first as string,
      }),
    );
    expect(stale).toBeInstanceOf(OAuthLeaseLostError);
    expect(
      await failure(markRefreshFailed(db, actor, id, 'oauth_invalid_grant', first as string)),
    ).toBeInstanceOf(OAuthLeaseLostError);
    expect(await releaseRefreshLease(db, actor, id, first as string)).toBe(false);
    expect(await auditCount(id)).toBe(before);
    expect((await rowOf(id)).secretBox).toBeNull();
    expect((await oauthRows(id))[0]).toMatchObject({
      refresh_lease_id: second,
      refresh_failed_at: null,
    });
    // The holder gives it back; a new claim is granted at once.
    expect(await releaseRefreshLease(db, actor, id, second as string)).toBe(true);
    expect(await claimRefreshLease(db, actor, id, cc)).not.toBeNull();
  });

  it('answers null for a removed connection and leaves no row', async () => {
    const id = await ccConnection();
    await removeConnection(db, actor, id);
    expect(await claimRefreshLease(db, actor, id, cc)).toBeNull();
    expect(await oauthRows(id)).toEqual([]);
    expect(await claimRefreshLease(db, actor, newId(), cc)).toBeNull();
  });

  it('removes the OAuth row with its connection, in the same change', async () => {
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    expect(await oauthRows(id)).toHaveLength(1);
    await removeConnection(db, actor, id);
    expect(await oauthRows(id)).toEqual([]);
    expect(keep(await readOAuthStatus(db, id))).toBeNull();
  });

  it('writes the tokens of the lease holder, clears its lease, and the client-credentials connection is connected by a connect', async () => {
    const id = await ccConnection();
    const lease = await claimRefreshLease(db, actor, id, cc);
    const tokens = tokensOf({ refreshToken: undefined });
    delete tokens.refreshToken;
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'client_credentials',
      tokens,
      kind: 'connect',
      leaseId: lease as string,
    });
    expect((await oauthRows(id))[0]).toMatchObject({
      refresh_lease_id: null,
      refresh_lease_until: null,
    });
    expect((await readOAuthStatus(db, id))?.connected).toBe(true);
    expect(openTokens(await rowOf(id), cc)).toEqual({ accessToken: tokens.accessToken });
  });

  it('ensureRefreshLease: no write while enough is left, renews a short or run-out lease, refuses a lost one', async () => {
    const id = await ccConnection();
    const left = async () =>
      Number(
        (
          await asMigrator(
            `select extract(epoch from refresh_lease_until - now())::float8 as left
               from tenant.integration_oauth where connection_id = $1::uuid`,
            [id],
          )
        )[0]?.left,
      );
    const moveTo = (seconds: number) =>
      asMigrator(
        `update tenant.integration_oauth
            set refresh_lease_until = now() + make_interval(secs => $2::int)
          where connection_id = $1::uuid`,
        [id, seconds],
      );
    const lease = (await claimRefreshLease(db, actor, id, cc)) as string;
    expect(await left()).toBeGreaterThan(50);
    // Enough left: one read, nothing written.
    let before = await auditCount(id);
    await ensureRefreshLease(db, actor, id, lease, 50);
    expect(await auditCount(id)).toBe(before);
    // Five seconds left: renewed to the whole lease.
    await moveTo(5);
    await ensureRefreshLease(db, actor, id, lease, 50);
    expect(await left()).toBeGreaterThan(55);
    // Run out, and no one claimed it since: still this caller's, renewed; the tokens are stored.
    await moveTo(-5);
    await ensureRefreshLease(db, actor, id, lease, 50);
    expect(await left()).toBeGreaterThan(55);
    await moveTo(-5);
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'client_credentials',
      tokens: tokensOf(),
      kind: 'connect',
      leaseId: lease,
    });
    expect((await readOAuthStatus(db, id))?.connected).toBe(true);
    // Run out and claimed by another caller: lost, nothing written.
    const mine = (await claimRefreshLease(db, actor, id, cc)) as string;
    await moveTo(-5);
    const theirs = await claimRefreshLease(db, actor, id, cc);
    expect(theirs).not.toBeNull();
    before = await auditCount(id);
    expect(await failure(ensureRefreshLease(db, actor, id, mine, 50))).toBeInstanceOf(
      OAuthLeaseLostError,
    );
    expect(await auditCount(id)).toBe(before);
    expect((await oauthRows(id))[0]).toMatchObject({ refresh_lease_id: theirs });
    expect(await releaseRefreshLease(db, actor, id, theirs as string)).toBe(true);
  });

  it('turns a connection failed once: turned is true for the first failure only, and a success clears it', async () => {
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    const one = await claimRefreshLease(db, actor, id, keyed);
    expect(
      keep(await markRefreshFailed(db, actor, id, 'oauth_invalid_grant', one as string)),
    ).toEqual({
      turned: true,
    });
    const failedAt = (await readOAuthStatus(db, id))?.refreshFailedAt;
    expect(failedAt).toBeInstanceOf(Date);
    const two = await claimRefreshLease(db, actor, id, keyed);
    expect(two).not.toBeNull();
    expect(await markRefreshFailed(db, actor, id, 'oauth_vendor_error', two as string)).toEqual({
      turned: false,
    });
    expect(keep(await readOAuthStatus(db, id))).toMatchObject({
      refreshFailedAt: failedAt,
      refreshFailedCode: 'oauth_vendor_error',
      connected: true,
    });
    expect((await oauthRows(id))[0]).toMatchObject({ refresh_lease_id: null });
    const three = await claimRefreshLease(db, actor, id, keyed);
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'refresh',
      leaseId: three as string,
    });
    expect(await readOAuthStatus(db, id)).toMatchObject({
      refreshFailedAt: null,
      refreshFailedCode: null,
    });
  });
});

describe('the notice of a failed refresh', () => {
  it('reaches every administrator of a workspace that has more than 200, once each', async () => {
    for (const key of ['notifications.inbox', 'connectors.core', 'connectors.oauth']) {
      await grantTenantFeature(tenant.tenantId, key, true);
    }
    const id = await keyedConnection();
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      tokens: tokensOf(),
      kind: 'connect',
    });
    const lease = (await claimRefreshLease(db, actor, id, keyed)) as string;
    crowd.userIds = Array.from({ length: 401 }, () => newId());
    expect(await markRefreshFailed(db, actor, id, 'oauth_invalid_grant', lease)).toEqual({
      turned: true,
    });
    const told = await db.read((tx) =>
      tx.query<{ user_id: string }>(
        `select user_id::text as user_id from tenant.notifications
          where tenant_id = $1::uuid and kind = 'connections.oauth.failed'
            and subject->>'connectionId' = $2`,
        [tenant.tenantId, id],
      ),
    );
    expect(told.map((n) => n.user_id).sort()).toEqual([...crowd.userIds].sort());
    expect((await readOAuthStatus(db, id))?.refreshFailedCode).toBe('oauth_invalid_grant');
  }, 30_000);
});

describe('another tenant', () => {
  it('neither reads, leases, marks nor writes the OAuth state of this tenant’s connection', async () => {
    const id = await keyedConnection();
    const tokens = tokensOf();
    await storeTokens(db, actor, { connectionId: id, flow: 'code', tokens, kind: 'connect' });
    const otherDb = getTenantDb(other.tenantId);
    const otherActor: Actor = {
      userId: Object.values(other.users)[0] ?? null,
      staffId: null,
      requestId: `req-${tag()}`,
    };
    expect(await readOAuthStatus(otherDb, id)).toBeNull();
    // The claim's `where exists` finds no connection of the other tenant: no lease, no row.
    expect(await claimRefreshLease(otherDb, otherActor, id, keyed)).toBeNull();
    const stray = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [other.tenantId]);
      const rows = await c.query(
        'select 1 from tenant.integration_oauth where connection_id = $1::uuid',
        [id],
      );
      await c.query('commit');
      return rows;
    });
    expect(stray).toEqual([]);
    const lease = await claimRefreshLease(db, actor, id, keyed);
    expect(lease).not.toBeNull();
    expect(
      await failure(
        markRefreshFailed(otherDb, otherActor, id, 'oauth_invalid_grant', lease as string),
      ),
    ).toBeInstanceOf(OAuthLeaseLostError);
    expect(
      await failure(
        storeTokens(otherDb, otherActor, {
          connectionId: id,
          flow: 'code',
          tokens: tokensOf(),
          kind: 'refresh',
          leaseId: lease as string,
        }),
      ),
    ).toBeInstanceOf(ConnectionNotFoundError);
    // This tenant's state is as it was: its tokens, its lease, no failure.
    expect(openTokens(await rowOf(id), keyed)).toEqual({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
    expect((await oauthRows(id))[0]).toMatchObject({
      refresh_lease_id: lease,
      refresh_failed_at: null,
    });
    expect(await releaseRefreshLease(db, actor, id, lease as string)).toBe(true);
  });
});

describe('no token anywhere but the box', () => {
  it('finds no form of a planted value in any audit row, outbox row, OAuth row, error or answer', async () => {
    expect(planted.size).toBeGreaterThan(5);
    const { audit, outbox, oauth, connections } = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const audit = await c.query('select * from tenant.audit_log');
      const outbox = await c.query('select * from tenant.outbox');
      const oauth = await c.query('select * from tenant.integration_oauth');
      const connections = await c.query(
        'select id, key, name, connector, host, settings, secret_names from tenant.integration_connections',
      );
      await c.query('commit');
      return { audit, outbox, oauth, connections };
    });
    // The sinks are live: the actions and topics of this test are there.
    const actions = new Set(audit.map((r) => (r as { action: string }).action));
    for (const action of [
      'connection.oauth.connect',
      'connection.oauth.refresh',
      'connection.oauth.lease',
      'connection.oauth.refresh_failed',
      'connection.oauth.release',
    ]) {
      expect(actions, action).toContain(action);
    }
    const topics = new Set(outbox.map((r) => (r as { topic: string }).topic));
    expect(topics).toContain('connection.oauth.connected');
    expect(topics).toContain('connection.oauth.refreshed');
    const connect = audit.find(
      (r) => (r as { action: string }).action === 'connection.oauth.connect',
    );
    expect(Object.keys((connect as { detail: object }).detail).sort()).toEqual([
      'expiresAt',
      'flow',
      'scopes',
    ]);
    const refreshed = outbox.find(
      (r) => (r as { topic: string }).topic === 'connection.oauth.refreshed',
    ) as { payload: object };
    expect(Object.keys(refreshed.payload)).toEqual(['connectionId']);
    const all = needles();
    for (const [sink, text] of [
      ['audit', JSON.stringify(audit)],
      ['outbox', JSON.stringify(outbox)],
      ['integration_oauth', JSON.stringify(oauth)],
      ['connections without the box', JSON.stringify(connections)],
      ['answers and errors', seen.join('\n')],
    ] as const) {
      expect(foundIn(text, all), sink).toEqual([]);
    }
    expect(seen.length).toBeGreaterThan(5);
  });
});
