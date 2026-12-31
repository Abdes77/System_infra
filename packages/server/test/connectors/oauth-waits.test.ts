// What brings a connection through a vendor's bad hours (TIMPVJ-P1, repairs 26 of chain F): waits that
// grow while a vendor is away, a mark that heals when it was only a long fault, and new tokens that
// are stored whatever else goes wrong, for the old refresh token may be dead by then.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode, type EgressResponse } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  createConnection,
  openSecrets,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  storeTokens,
} from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

/** How often the next writes of new tokens fail, as when the database is away for a moment. */
const store = vi.hoisted(() => ({ failures: 0, after: false, tries: 0 }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  const commitChange: typeof real.commitChange = async (db, change) => {
    if (change.action !== 'connection.oauth.refresh') return real.commitChange(db, change);
    store.tries += 1;
    if (store.failures === 0) return real.commitChange(db, change);
    store.failures -= 1;
    // `after`: committed, and only the answer got lost.
    if (store.after) await real.commitChange(db, change);
    throw new Error('the connection to the database was lost');
  };
  return { ...real, commitChange };
});

const HOST = 'id.oauth-waits.example.test';
const def = defineFakeOAuthConnector({ key: 'waits_one', host: HOST, flow: 'code' });
const FEATURES = ['connectors.core', 'connectors.oauth', def.feature];
const PAUSED = { ok: false, code: 'oauth_refresh_paused', transient: true };
const WAITS = { ok: false, code: 'oauth_refresh_unavailable', transient: true };
const FAILED = { ok: false, code: 'oauth_refresh_failed', transient: false };
const REFRESHED = { ok: true, refreshed: true };

interface Answer {
  status: number;
  body: string;
  headers?: Record<string, string>;
}
let tenantId: string;
let db: TenantDb;
let actor: Actor;
let answer: Answer | EgressErrorCode;
let asked = 0;

const json = (status: number, body: unknown, headers = {}): Answer => ({
  status,
  body: JSON.stringify(body),
  headers,
});
const good = (over: object = {}) =>
  json(200, {
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
    expires_in: 3600,
    ...over,
  });

const gate = {
  check: () => ({ ok: true }),
  request: async (): Promise<EgressResponse> => {
    asked += 1;
    if (typeof answer === 'string') throw new EgressError(answer);
    return {
      status: answer.status,
      headers: answer.headers ?? {},
      body: new TextEncoder().encode(answer.body),
      ms: 1,
      call: { method: 'POST', host: HOST, path: '/token' },
    } as unknown as EgressResponse;
  },
} as unknown as Egress;

async function asMigrator(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}
/** The OAuth row, with the seconds until the vendor may be asked again. */
const rowOf = async (id: string) =>
  (
    await asMigrator(
      `select *, extract(epoch from refresh_retry_at - now())::float8 as pause
         from tenant.integration_oauth where connection_id = $1::uuid`,
      [id],
    )
  )[0] as Record<string, unknown>;
const set = (id: string, what: string) =>
  asMigrator(`update tenant.integration_oauth set ${what} where connection_id = $1::uuid`, [id]);
const endWait = (id: string) => set(id, 'refresh_retry_at = now()');
const told = async (id: string) =>
  (await asMigrator(`select 1 from tenant.notifications where subject->>'connectionId' = $1`, [id]))
    .length;

/** A signed-in connection whose access token has run out. */
async function connected(): Promise<string> {
  const id = newId();
  const key = `w_${id.replaceAll('-', '').slice(-10)}`;
  const at = { id, key, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(db, actor, at, { features: FEATURES });
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: {
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      expiresAt: new Date(Date.now() - 1000),
      scopes: ['me.read'],
    },
    kind: 'connect',
  });
  return id;
}
const refresh = (id: string) =>
  refreshConnection(db, actor, id, { within: 60, features: FEATURES });
async function boxOf(id: string): Promise<Record<string, string>> {
  const row = await readConnection(db, id);
  if (row === null || row.secretBox === null) return {};
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}
const near = (pause: unknown, seconds: number) => {
  expect(Number(pause)).toBeLessThanOrEqual(seconds);
  expect(Number(pause)).toBeGreaterThan(seconds - 10);
};

beforeAll(async () => {
  vi.stubEnv(def.oauth?.clientIdEnv ?? '', 'client-id');
  vi.stubEnv(def.oauth?.clientSecretEnv ?? '', 'planted-client-secret');
  setEgressForTests(gate);
  const tag = newId().replaceAll('-', '').slice(-10);
  const owner = `owner${tag}@example.test`;
  const tenant = await seedTenant({ subdomain: `wts${tag}`, plan: `plan${tag}`, users: [owner] });
  tenantId = tenant.tenantId;
  db = getTenantDb(tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
}, 60_000);

beforeEach(() => {
  asked = 0;
  Object.assign(store, { failures: 0, after: false, tries: 0 });
});

afterAll(() => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
});

describe('a vendor that is away', () => {
  it.each<[string, Answer | EgressErrorCode, string]>([
    ['503', { status: 503, body: '<html>' }, 'http_503'],
    ['429', { status: 429, body: '' }, 'http_429'],
    ['a status nobody defined', { status: 999, body: '' }, 'http_999'],
    ['408', { status: 408, body: '' }, 'oauth_refresh_unavailable'],
    [
      'temporarily_unavailable',
      json(400, { error: 'temporarily_unavailable' }),
      'oauth_refresh_unavailable',
    ],
    ['a timeout', 'timeout', 'timeout'],
    ['no connection', 'connect_failed', 'connect_failed'],
    ['no address', 'dns_failed', 'dns_failed'],
    ['a certificate that ran out', 'tls', 'tls'],
  ])('%s: asked again at once, from the third in a row on after a wait', async (_, no, code) => {
    const id = await connected();
    answer = no;
    for (let i = 1; i <= 3; i += 1) {
      expect(await refresh(id)).toEqual({ ok: false, code, transient: true });
      expect(asked).toBe(i);
      expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_lease_id: null });
    }
    near((await rowOf(id)).pause, 15);
    expect(await refresh(id)).toEqual(WAITS);
    expect(asked).toBe(3);
    answer = good();
    await endWait(id);
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(await rowOf(id)).toMatchObject({
      refresh_retry_at: null,
      refresh_tries: 0,
      refresh_refused_since: null,
      refresh_refused_code: null,
    });
  });

  it('waits twice as long each time, five minutes at most, and never ends the connection', async () => {
    const id = await connected();
    answer = { status: 502, body: '' };
    await refresh(id);
    await refresh(id);
    for (const seconds of [15, 30, 60, 120, 240, 300, 300]) {
      await endWait(id);
      expect(await refresh(id)).toMatchObject({ ok: false, code: 'http_502', transient: true });
      near((await rowOf(id)).pause, seconds);
    }
    // For more than a day.
    await set(id, `refresh_tries = 400, refresh_refused_since = now() - interval '3 days'`);
    await endWait(id);
    expect(await refresh(id)).toMatchObject({ code: 'http_502', transient: true });
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null });
    expect(await told(id)).toBe(0);
  });

  it.each([
    ['120', 120],
    ['86400', 1800],
  ])(
    'a Retry-After of %s seconds is kept from the first time, half an hour at most',
    async (value, seconds) => {
      const id = await connected();
      answer = { status: 429, body: '', headers: { 'retry-after': value } };
      expect(await refresh(id)).toMatchObject({ code: 'http_429' });
      near((await rowOf(id)).pause, seconds);
      expect(await refresh(id)).toEqual(WAITS);
      expect(asked).toBe(1);
    },
  );

  it('says nothing of the refusals before it: their day and count go on', async () => {
    const id = await connected();
    await set(
      id,
      `refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
       refresh_refused_code = 'http_403'`,
    );
    const { refresh_refused_since } = await rowOf(id);
    answer = { status: 503, body: '' };
    expect(await refresh(id)).toMatchObject({ code: 'http_503' });
    const row = await rowOf(id);
    expect(row).toMatchObject({
      refresh_tries: 30,
      refresh_refused_since,
      refresh_refused_code: 'http_403',
    });
    near(row.pause, 300);
  });

  it('and is no day of refusals itself: one block page after it ends nothing', async () => {
    const id = await connected();
    await set(
      id,
      `refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
       refresh_refused_code = 'http_503'`,
    );
    answer = { status: 403, body: '<html>' };
    expect(await refresh(id)).toEqual(PAUSED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_tries: 1 });
  });

  it('a dead token still ends the connection at the first word of it', async () => {
    const id = await connected();
    answer = 'timeout';
    await refresh(id);
    answer = json(400, { error: 'invalid_grant' });
    expect(await refresh(id)).toEqual(FAILED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_code: 'oauth_invalid_grant' });
    answer = good();
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(2);
  });
});

describe('a vendor that is away for long', () => {
  const DOWN: Answer = { status: 502, body: '' };
  const outcomes = (sql = 'select outcome') =>
    withConn('migrator', 'platform', (c) =>
      c.query(`${sql} from platform.oauth_refresh_outcomes
                where connector = 'waits_one' ${sql === 'delete' ? '' : 'order by outcome'}`),
    );
  /** Away for `hours`, last asked `ago` minutes ago. */
  const away = (id: string, hours: number, ago = 30) =>
    set(
      id,
      `refresh_away_since = now() - interval '${hours} hours', refresh_retry_at = null,
       updated_at = now() - interval '${ago} minutes'`,
    );
  beforeEach(async () => {
    await outcomes('delete');
    answer = DOWN;
  });

  it.each<[string, Answer | EgressErrorCode]>([
    ['502', DOWN],
    ['a timeout', 'timeout'],
    ['no address', 'dns_failed'],
    ['a bad certificate', 'tls'],
  ])('%s: staff are warned after six hours, once for all customers', async (_, no) => {
    answer = no;
    const ids = [await connected(), await connected()] as const;
    for (const id of ids) {
      await refresh(id);
      await away(id, 5);
      await refresh(id);
    }
    expect(await outcomes()).toEqual([]);
    for (const id of ids) {
      await away(id, 7);
      expect(await refresh(id)).toMatchObject({ ok: false, transient: true });
      expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null });
      expect(await told(id)).toBe(0);
    }
    expect(await outcomes()).toEqual([{ outcome: 'vendor_away' }]);
  });

  it('counts a row only: after a rest, a refusal or a yes it starts anew', async () => {
    const id = await connected();
    await away(id, 7, 5 * 60);
    expect((await readOAuthStatus(db, id))?.refreshAwaySince).toBeNull();
    await refresh(id);
    const anew = (await readOAuthStatus(db, id))?.refreshAwaySince?.getTime() ?? 0;
    expect(Date.now() - anew).toBeLessThan(60_000);
    await away(id, 7);
    answer = { status: 403, body: '' };
    await refresh(id);
    expect(await rowOf(id)).toMatchObject({ refresh_away_since: null });
    await away(id, 7);
    answer = good();
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(await rowOf(id)).toMatchObject({ refresh_away_since: null });
    expect(await outcomes()).toEqual([{ outcome: 'refreshed' }]);
  });

  it('is no absence when others were answered: staff see the code of the one', async () => {
    const id = await connected();
    await away(id, 7);
    answer = good();
    await refresh(await connected());
    answer = DOWN;
    await refresh(id);
    expect(await outcomes()).toEqual([{ outcome: 'http_502' }, { outcome: 'refreshed' }]);
  });
});

describe('an answer that is no answer', () => {
  it.each<EgressErrorCode>(['response_too_large', 'too_many_redirects'])(
    '%s pauses like a page of HTML that fits',
    async (code) => {
      const id = await connected();
      answer = code;
      expect(await refresh(id)).toEqual(PAUSED);
      expect(await rowOf(id)).toMatchObject({ refresh_refused_code: code, refresh_tries: 1 });
      expect(await refresh(id)).toEqual(PAUSED);
      expect(asked).toBe(1);
    },
  );
});

describe('a fault of ours', () => {
  it('deleted_client is one: staff are told, no customer, however long it lasts', async () => {
    const rows = (sql: string) =>
      withConn('migrator', 'platform', (c) => c.query(`${sql} where connector = 'waits_one'`));
    // Nobody of the connector refreshed since: it is not this customer's account.
    await rows('delete from platform.oauth_refresh_outcomes');
    await rows('delete from platform.oauth_client_refusals');
    const id = await connected();
    await set(
      id,
      `refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
       refresh_refused_code = 'oauth_deleted_client'`,
    );
    answer = json(401, { error: 'deleted_client' });
    expect(await refresh(id)).toEqual(PAUSED);
    expect(await rows('select code from platform.oauth_client_refusals')).toEqual([
      { code: 'oauth_deleted_client' },
    ]);
    expect(await told(id)).toBe(0);
  });
});

describe('a connection marked after a day of refusals nobody listed', () => {
  async function marked(): Promise<string> {
    const id = await connected();
    await set(
      id,
      `refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
       refresh_refused_code = 'http_403'`,
    );
    answer = { status: 403, body: '<html>' };
    expect(await refresh(id)).toEqual(FAILED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_code: 'oauth_refresh_refused' });
    return id;
  }

  it('is asked again after six hours and comes back by itself', async () => {
    const id = await marked();
    near((await rowOf(id)).pause, 6 * 3600);
    answer = good();
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(1);
    await endWait(id);
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_failed_code: null });
  });

  it('stays marked while the vendor says no, and nobody is told a second time', async () => {
    const id = await marked();
    const before = await rowOf(id);
    const count = await told(id);
    for (const no of [answer, json(401, { error: 'invalid_client' })]) {
      answer = no;
      await endWait(id);
      expect(await refresh(id)).toEqual(FAILED);
      const row = await rowOf(id);
      expect(row).toMatchObject({
        refresh_failed_code: 'oauth_refresh_refused',
        refresh_failed_at: before.refresh_failed_at,
      });
      near(row.pause, 6 * 3600);
    }
    answer = { status: 503, body: '' };
    await endWait(id);
    await refresh(id);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_code: 'oauth_refresh_refused' });
    expect(await refresh(id)).toEqual(FAILED);
    expect(await told(id)).toBe(count);
  });

  const outcomes = (sql = 'select outcome') =>
    withConn('migrator', 'platform', (c) =>
      c.query(`${sql} from platform.oauth_refresh_outcomes where connector = 'waits_one'`),
    );
  const audited = async (id: string) =>
    (
      await asMigrator('select action from tenant.audit_log where object_id = $1 order by at', [id])
    ).map((r) => r.action);

  it('keeps the warning to staff up, also when it is our client that is refused', async () => {
    await outcomes('delete');
    const id = await marked();
    expect(await outcomes()).toEqual([{ outcome: 'marked_http_403' }]);
    for (const [no, outcome] of [
      [answer, 'marked_http_403'],
      [json(401, { error: 'invalid_client' }), 'marked_ours_oauth_invalid_client'],
      [{ status: 503, body: '' }, 'marked_http_503'],
    ] as const) {
      await outcomes('delete');
      await endWait(id);
      answer = no;
      await refresh(id);
      expect(await outcomes()).toEqual([{ outcome }]);
    }
  });

  it('a question without a yes leaves one audit row, a change of the refusal two', async () => {
    const id = await marked();
    const before = await audited(id);
    await endWait(id);
    await refresh(id);
    expect((await audited(id)).slice(before.length)).toEqual(['connection.oauth.lease']);
    near((await rowOf(id)).pause, 6 * 3600);
    await set(id, 'refresh_retry_at = now()');
    answer = { status: 404, body: '' };
    await refresh(id);
    expect((await audited(id)).slice(before.length + 1)).toEqual([
      'connection.oauth.lease',
      'connection.oauth.refresh_failed',
    ]);
  });

  it('is asked once a day after 14 days, and after 60 only for a person', async () => {
    const id = await marked();
    const nobody = { ...actor, userId: null };
    const bySystem = () => refreshConnection(db, nobody, id, { within: 60, features: FEATURES });
    const markedFor = (days: number) =>
      set(
        id,
        `refresh_failed_at = now() - interval '${days} days', refresh_retry_at = now(),
         refresh_lease_until = null, refresh_lease_id = null`,
      );
    asked = 0;
    await markedFor(13);
    expect(await bySystem()).toEqual(FAILED);
    near((await rowOf(id)).pause, 6 * 3600);
    await markedFor(15);
    expect(await bySystem()).toEqual(FAILED);
    near((await rowOf(id)).pause, 24 * 3600);
    expect(asked).toBe(2);
    await markedFor(61);
    expect(await bySystem()).toEqual(FAILED);
    expect(asked).toBe(2);
    // A person's call asks, and not at every one of their calls.
    expect(await refresh(id)).toEqual(FAILED);
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(3);
    await markedFor(61);
    answer = good();
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null });
  });

  it('two at once ask the vendor once', async () => {
    const id = await marked();
    await endWait(id);
    asked = 0;
    await Promise.all([refresh(id), refresh(id), refresh(id)]);
    expect(asked).toBe(1);
  }, 30_000);

  it('ends for good once the vendor says that the token is dead', async () => {
    const id = await marked();
    await endWait(id);
    answer = json(400, { error: 'invalid_grant' });
    expect(await refresh(id)).toEqual(FAILED);
    answer = good();
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(2);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_code: 'oauth_invalid_grant' });
  });
});

describe('new tokens the vendor gave', () => {
  it('are stored though the database failed twice; the vendor is asked once', async () => {
    const id = await connected();
    answer = good();
    store.failures = 2;
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(asked).toBe(1);
    expect(store.tries).toBe(3);
    expect(await boxOf(id)).toMatchObject({ oauthRefreshToken: 'new-refresh-token' });
  });

  it('are stored once when only the word of the commit got lost', async () => {
    const id = await connected();
    answer = good();
    Object.assign(store, { failures: 1, after: true });
    expect(await refresh(id)).toMatchObject({ ok: false, transient: true });
    expect(await boxOf(id)).toMatchObject({ oauthRefreshToken: 'new-refresh-token' });
    expect(await refresh(id)).toEqual({ ok: true, refreshed: false });
    expect(asked).toBe(1);
  });

  it.each([0, -1, 'soon', 1.5, 2 ** 31])(
    'are not lost for an expires_in of %s: they get the default hour',
    async (value) => {
      const id = await connected();
      answer = good({ expires_in: value });
      expect(await refresh(id)).toEqual(REFRESHED);
      expect(await boxOf(id)).toMatchObject({ oauthRefreshToken: 'new-refresh-token' });
      const expires = (await readOAuthStatus(db, id))?.expiresAt?.getTime() ?? 0;
      expect(Math.abs(expires - Date.now() - 3600_000)).toBeLessThan(60_000);
    },
  );

  it.each([
    ['an empty refresh token', { refresh_token: '' }, 'old-refresh-token'],
    ['a refresh token that is none', { refresh_token: 5 }, 'old-refresh-token'],
    ['another word for Bearer', { token_type: 'BearerToken' }, 'new-refresh-token'],
    ['a type that is no text', { token_type: 7 }, 'new-refresh-token'],
  ])('are not lost for %s', async (_, over, kept) => {
    const id = await connected();
    answer = good({ ...over, expires_in: undefined });
    expect(await refresh(id)).toEqual(REFRESHED);
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: 'new-access-token',
      oauthRefreshToken: kept,
    });
    // It ends, so that it is refreshed again.
    expect((await readOAuthStatus(db, id))?.expiresAt).not.toBeNull();
  });

  it('nor is the token of before kept as a scope (TIMPVJ-P5)', async () => {
    const id = await connected();
    answer = good({ scope: 'me.read old-access-token x:old-access-token me.write' });
    expect(await refresh(id)).toEqual(REFRESHED);
    expect((await readOAuthStatus(db, id))?.scopes).toEqual(['me.read', 'me.write']);
    const audit = await asMigrator('select * from tenant.audit_log where object_id = $1', [id]);
    expect(JSON.stringify([await rowOf(id), audit])).not.toContain('old-access-token');
  });
});
