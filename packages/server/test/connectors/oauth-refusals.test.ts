// What a vendor's refusal of a refresh does to the connection (repairs 7 of chain F). One answer
// 401 `invalid_client`, a wrong client secret of ours after a deploy, used to end every customer's
// connection of that vendor until a person signed in again. Now only a dead token ends one at once;
// a fault of ours pauses, growing, with one alert to staff per connector; everything else passes.
// And what the answer holds beside the token never costs the token, nor shows one: `scope`.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { Egress, EgressResponse } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorDef,
  createConnection,
  getConnector,
  openSecrets,
  REFRESH_PAUSE_SECONDS,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  storeTokens,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const HOST = 'id.oauth-refusals.example.test';
const oneDef = defineFakeOAuthConnector({ key: 'refusals_one', host: HOST, flow: 'code' });
const twoDef = defineFakeOAuthConnector({ key: 'refusals_two', host: HOST, flow: 'code' });
const CLIENT_SECRET = 'planted-client/secret+value';

let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;
/** The vendor's next answer, and how often it was asked. */
let answer: { status: number; body: string };
let asked = 0;

const json = (status: number, body: unknown) => ({ status, body: JSON.stringify(body) });
const good = (over: object = {}) =>
  json(200, {
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
    token_type: 'Bearer',
    expires_in: 3600,
    ...over,
  });

const gate = {
  check: () => ({ ok: true }),
  request: async (): Promise<EgressResponse> => {
    asked += 1;
    return {
      status: answer.status,
      headers: {},
      body: new TextEncoder().encode(answer.body),
      ms: 1,
      call: { method: 'POST', host: HOST, path: '/token' },
    } as unknown as EgressResponse;
  },
} as unknown as Egress;

async function asMigrator(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}

/** The OAuth row, with the seconds its pause still runs. */
const rowOf = async (id: string) =>
  (
    await asMigrator(
      `select *, extract(epoch from refresh_retry_at - now())::float8 as pause
         from tenant.integration_oauth where connection_id = $1::uuid`,
      [id],
    )
  )[0];

const endPause = (id: string) =>
  asMigrator(
    'update tenant.integration_oauth set refresh_retry_at = now() where connection_id = $1::uuid',
    [id],
  );

const notified = async () => (await asMigrator('select 1 from tenant.notifications')).length;

/** A signed-in connection whose access token has run out. */
async function connected(def: ConnectorDef = oneDef): Promise<string> {
  const id = newId();
  const key = `r_${id.replaceAll('-', '').slice(-10)}`;
  const at = { id, key, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(db, actor, at, { features: featuresOf(def) });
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

const featuresOf = (def: ConnectorDef) => ['connectors.core', 'connectors.oauth', def.feature];
const refresh = (id: string, def: ConnectorDef = oneDef) =>
  refreshConnection(db, actor, id, { within: 60, features: featuresOf(def) });

async function boxOf(id: string): Promise<Record<string, string>> {
  const row = await readConnection(db, id);
  if (row === null || row.secretBox === null) return {};
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}

const PAUSED = { ok: false, code: 'oauth_refresh_paused', transient: true };

beforeAll(async () => {
  const real = [
    ...['linkedin_ads', 'google_calendar', 'microsoft_calendar', 'microsoft_ads'],
    ...['google_sheets', 'google_contacts', 'microsoft_contacts'],
  ];
  for (const def of [oneDef, twoDef, ...real.map((key) => getConnector(key) as ConnectorDef)]) {
    vi.stubEnv(def.oauth?.clientIdEnv ?? '', 'client-id');
    vi.stubEnv(def.oauth?.clientSecretEnv ?? '', CLIENT_SECRET);
  }
  setEgressForTests(gate);
  const tag = newId().replaceAll('-', '').slice(-10);
  const owner = `owner${tag}@example.test`;
  tenant = await seedTenant({ subdomain: `rfs${tag}`, plan: `plan${tag}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
}, 60_000);

beforeEach(() => {
  asked = 0;
});

afterAll(() => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
});

describe('a refusal that is a fault of ours', () => {
  it.each([
    ['401 invalid_client', json(401, { error: 'invalid_client' })],
    ['400 unauthorized_client', json(400, { error: 'unauthorized_client' })],
    ['400 invalid_request', json(400, { error: 'invalid_request' })],
    ['401 with a page', { status: 401, body: '<html>no</html>' }],
  ])('%s: the connection stays, and works again without a sign-in', async (_, refusal) => {
    const id = await connected();
    answer = refusal;
    expect(await refresh(id)).toEqual(PAUSED);
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_at: null,
      refresh_failed_code: null,
      refresh_lease_id: null,
      refresh_tries: 1,
    });
    // Within the pause the vendor is not asked.
    expect(await refresh(id)).toEqual(PAUSED);
    expect(asked).toBe(1);
    expect(await notified()).toBe(0);
    // The client is right again: the token that lived all the time is spent.
    answer = good();
    await endPause(id);
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: 'new-access-token',
      oauthRefreshToken: 'new-refresh-token',
    });
    expect(await rowOf(id)).toMatchObject({ refresh_retry_at: null, refresh_tries: 0 });
  });

  it('pauses longer with every refusal in a row, half an hour at most', async () => {
    const id = await connected();
    answer = json(401, { error: 'invalid_client' });
    const { first, most } = REFRESH_PAUSE_SECONDS;
    for (const seconds of [first, 2 * first, 4 * first, 8 * first, 16 * first, most, most]) {
      await endPause(id);
      expect(await refresh(id)).toEqual(PAUSED);
      const pause = Number((await rowOf(id))?.pause);
      expect(pause).toBeLessThanOrEqual(seconds);
      expect(pause).toBeGreaterThan(seconds - 30);
    }
    expect(asked).toBe(7);
  });

  it('tells staff once per connector, not per customer, with no word of either', async () => {
    const line = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refusals = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(`select connector, code, x::text as whole from platform.oauth_client_refusals x
                  where connector like 'refusals_%' order by connector`),
      );
    const ids = [await connected(), await connected(), await connected(twoDef)];
    answer = json(401, { error: 'invalid_client', error_description: 'vendor-text' });
    await refresh(ids[0] as string);
    await refresh(ids[1] as string);
    await refresh(ids[2] as string, twoDef);
    expect(asked).toBe(3);
    const rows = await refusals();
    expect(rows).toMatchObject([
      { connector: 'refusals_one', code: 'oauth_invalid_client' },
      { connector: 'refusals_two', code: 'oauth_invalid_client' },
    ]);
    const text = JSON.stringify([rows, line.mock.calls]);
    line.mockRestore();
    expect(text).toContain('oauth.client_refused');
    for (const word of [tenant.tenantId, ...ids, 'vendor-text', CLIENT_SECRET]) {
      expect(text).not.toContain(word);
    }
  });

  it.each([
    'google_calendar',
    'microsoft_calendar',
    // The imports that sign a person in (TIMPVM-F3).
    'google_sheets',
    'google_contacts',
    'microsoft_contacts',
  ])(
    'a %s connection works again after the secret is put right, with no new sign-in',
    async (key) => {
      const def = getConnector(key) as ConnectorDef;
      const id = await connected(def);
      for (const error of ['invalid_client', 'unauthorized_client']) {
        answer = json(401, { error });
        await endPause(id);
        expect(await refresh(id, def), error).toEqual(PAUSED);
        expect(await readOAuthStatus(db, id), error).toMatchObject({ refreshFailedAt: null });
      }
      expect(await notified()).toBe(0);
      answer = good();
      await endPause(id);
      expect(await refresh(id, def)).toEqual({ ok: true, refreshed: true });
      expect(await readOAuthStatus(db, id)).toMatchObject({
        connected: true,
        refreshFailedAt: null,
      });
    },
  );

  it('gives back a connection an earlier version marked for it', async () => {
    const id = await connected();
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_failed_at = now(), refresh_failed_code = 'oauth_invalid_client'
        where connection_id = $1::uuid`,
      [id],
    );
    answer = good();
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_failed_code: null });
  });
});

describe('LinkedIn’s invalid_request', () => {
  it('may be a malformed request of ours as well as a dead token, so it pauses', async () => {
    const def = getConnector('linkedin_ads') as ConnectorDef;
    const id = await connected(def);
    answer = json(400, { error: 'invalid_request' });
    expect(await refresh(id, def)).toEqual(PAUSED);
    expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_tries: 1 });
  });
});

describe('LinkedIn’s own words for a dead token', () => {
  const DEAD = 'The provided authorization grant or refresh token is invalid, expired or revoked';
  const REFUSED = { ok: false, code: 'oauth_refresh_failed', transient: false };
  it.each([
    [DEAD, REFUSED],
    [`${DEAD}.`, REFUSED],
    ['A required parameter "refresh_token" is missing', PAUSED],
    [`${DEAD} or not`, PAUSED],
  ])('%s', async (error_description, result) => {
    const def = getConnector('linkedin_ads') as ConnectorDef;
    const id = await connected(def);
    answer = json(400, { error: 'invalid_request', error_description });
    expect(await refresh(id, def)).toEqual(result);
  });
  it('are nobody else’s', async () => {
    const id = await connected();
    answer = json(400, { error: 'invalid_request', error_description: DEAD });
    expect(await refresh(id)).toEqual(PAUSED);
  });
});

describe('LinkedIn’s invalid_request, for a day', () => {
  const def = () => getConnector('linkedin_ads') as ConnectorDef;
  const platform = (sql: string) => withConn('migrator', 'platform', (c) => c.query(sql));
  beforeEach(async () => {
    await platform(`delete from platform.oauth_refresh_outcomes where connector = 'linkedin_ads'`);
    await platform(`delete from platform.oauth_client_refusals where connector = 'linkedin_ads'`);
    answer = json(400, { error: 'invalid_request' });
  });

  it('tells the customer to connect again, though nobody else refreshed since', async () => {
    const id = await connected(def());
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
              refresh_refused_code = 'oauth_invalid_request'
        where connection_id = $1::uuid`,
      [id],
    );
    expect(await refresh(id, def())).toEqual({
      ok: false,
      code: 'oauth_refresh_failed',
      transient: false,
    });
    expect((await rowOf(id))?.refresh_failed_code).toBe('oauth_refresh_refused');
  });

  it('is a warning to staff from the third in a row, never the critical alert', async () => {
    const id = await connected(def());
    const warned = () =>
      platform(`select outcome from platform.oauth_refresh_outcomes
                 where connector = 'linkedin_ads'`);
    for (const seen of [[], [], [{ outcome: 'oauth_invalid_request' }]]) {
      await endPause(id);
      expect(await refresh(id, def())).toEqual(PAUSED);
      expect(await warned()).toEqual(seen);
    }
    expect(
      await platform(`select 1 from platform.oauth_client_refusals
                       where connector = 'linkedin_ads'`),
    ).toEqual([]);
  });
});

describe('a refusal that passes', () => {
  it.each([
    ['408', { status: 408, body: 'late' }],
    ['400 temporarily_unavailable', json(400, { error: 'temporarily_unavailable' })],
  ])('%s writes nothing, and the next caller asks again', async (_, passing) => {
    const id = await connected();
    answer = passing;
    expect(await refresh(id)).toEqual({
      ok: false,
      code: 'oauth_refresh_unavailable',
      transient: true,
    });
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_at: null,
      refresh_retry_at: null,
      refresh_lease_id: null,
      refresh_tries: 0,
    });
    answer = good();
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
  });
});

describe('a refusal of our client that is one customer’s own', () => {
  const FAILED = { ok: false, code: 'oauth_refresh_failed', transient: false };
  const platform = (sql: string) => withConn('migrator', 'platform', (c) => c.query(sql));
  /** Refused for 25 hours; the connector's last refresh of anybody `hours` ago, or never. */
  const refusedForADay = async (hours: number | null, code = 'http_401') => {
    const id = await connected(twoDef);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
              refresh_refused_code = $2
        where connection_id = $1::uuid`,
      [id, code],
    );
    await platform(`delete from platform.oauth_refresh_outcomes where connector = 'refusals_two'`);
    await platform(`delete from platform.oauth_client_refusals where connector = 'refusals_two'`);
    if (hours !== null) {
      await platform(`insert into platform.oauth_refresh_outcomes
        values ('refusals_two', 'refreshed', now() - interval '${hours} hours')`);
    }
    return id;
  };
  const alarms = () =>
    platform(`select 1 from platform.oauth_client_refusals where connector = 'refusals_two'`);

  it.each([
    ['401 without a code', { status: 401, body: '' }, 'http_401'],
    [
      'unauthorized_client',
      json(400, { error: 'unauthorized_client' }),
      'oauth_unauthorized_client',
    ],
  ])('%s, while others still refresh: the customer is told, not staff', async (_, no, code) => {
    const id = await refusedForADay(2);
    answer = no;
    expect(await refresh(id, twoDef)).toEqual(FAILED);
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_code: 'oauth_refresh_refused',
      refresh_refused_code: code,
    });
    expect(await alarms()).toEqual([]);
  });

  it.each([
    ['nobody refreshed since', 30],
    ['nobody ever refreshed', null],
  ])('%s: it is ours, however long it lasts', async (_, hours) => {
    const id = await refusedForADay(hours);
    answer = json(401, { error: 'invalid_client' });
    expect(await refresh(id, twoDef)).toEqual(PAUSED);
    expect(await alarms()).toHaveLength(1);
  });

  it.each([
    ['one block page after a day of a wrong secret', 'oauth_invalid_client', 403, 'http_403'],
    ['one 401 after a day of block pages', 'http_403', 401, 'http_401'],
  ])('%s ends nothing: the day and the count start again', async (_, before, status, code) => {
    const id = await refusedForADay(2, before);
    answer = { status, body: '' };
    expect(await refresh(id, twoDef)).toEqual(PAUSED);
    const row = await rowOf(id);
    expect(row).toMatchObject({
      refresh_failed_at: null,
      refresh_refused_code: code,
      refresh_tries: 1,
    });
    const since = new Date(String(row?.refresh_refused_since)).getTime();
    expect(Date.now() - since).toBeLessThan(60_000);
    expect(Number(row?.pause)).toBeLessThanOrEqual(REFRESH_PAUSE_SECONDS.first);
  });

  it('another code of the same kind goes on with the day', async () => {
    const id = await refusedForADay(2, 'oauth_unauthorized_client');
    answer = { status: 401, body: '' };
    expect(await refresh(id, twoDef)).toEqual(FAILED);
  });

  it('a refresh that works is noted for the others', async () => {
    const own = await refusedForADay(null);
    const other = await connected(twoDef);
    answer = good();
    expect(await refresh(other, twoDef)).toEqual({ ok: true, refreshed: true });
    answer = { status: 401, body: '' };
    expect(await refresh(own, twoDef)).toEqual(FAILED);
  });
});

describe('a refusal nobody listed', () => {
  const REFUSED = json(400, { error: 'admin_policy_enforced' });
  const FAILED = { ok: false, code: 'oauth_refresh_failed', transient: false };
  /** The row as if it had been refused `tries` times over `hours`, its pause at an end. */
  const age = (id: string, tries: number, hours: number) =>
    asMigrator(
      `update tenant.integration_oauth
          set refresh_retry_at = now(), refresh_tries = $2::int,
              refresh_refused_since = now() - make_interval(hours => $3::int),
              refresh_refused_code = 'oauth_admin_policy_enforced'
        where connection_id = $1::uuid`,
      [id, tries, hours],
    );

  it.each([
    ['400 admin_policy_enforced', REFUSED, 'oauth_admin_policy_enforced'],
    ['403', { status: 403, body: '' }, 'http_403'],
    ['404', json(404, { message: 'gone' }), 'http_404'],
    ['a page of HTML with 200', { status: 200, body: '<html>no</html>' }, 'oauth_bad_answer'],
  ])('%s keeps its code and pauses; it heals when the vendor says yes', async (_, no, code) => {
    const id = await connected();
    answer = no;
    expect(await refresh(id)).toEqual(PAUSED);
    expect(await refresh(id)).toEqual(PAUSED);
    expect(asked).toBe(1);
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_at: null,
      refresh_refused_code: code,
      refresh_refused_since: expect.anything(),
      refresh_tries: 1,
    });
    answer = good();
    await endPause(id);
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(await rowOf(id)).toMatchObject({
      refresh_refused_code: null,
      refresh_refused_since: null,
      refresh_tries: 0,
    });
  });

  it('the day runs from the first refusal in a row, through every pause', async () => {
    const id = await connected();
    answer = REFUSED;
    await refresh(id);
    await age(id, 1, 5);
    const first = (await rowOf(id))?.refresh_refused_since;
    expect(await refresh(id)).toEqual(PAUSED);
    await endPause(id);
    expect(await refresh(id)).toEqual(PAUSED);
    expect(await rowOf(id)).toMatchObject({ refresh_refused_since: first, refresh_tries: 3 });
  });

  it('ends the connection after a day of it, not before, nor after few refusals', async () => {
    const id = await connected();
    answer = REFUSED;
    await refresh(id);
    await age(id, 30, 23);
    expect(await refresh(id)).toEqual(PAUSED);
    await age(id, 3, 30);
    expect(await refresh(id)).toEqual(PAUSED);
    await age(id, 30, 25);
    expect(await refresh(id)).toEqual(FAILED);
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_code: 'oauth_refresh_refused',
      refresh_refused_code: 'oauth_admin_policy_enforced',
    });
    const calls = asked;
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(calls);
  });

  it('is shown to staff from the third in a row, with the code and no customer', async () => {
    const seen = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(`select outcome from platform.oauth_refresh_outcomes
                  where connector = 'refusals_two' and outcome <> 'refreshed'`),
      );
    await withConn('migrator', 'platform', (c) =>
      c.query(`delete from platform.oauth_refresh_outcomes where connector = 'refusals_two'`),
    );
    const id = await connected(twoDef);
    answer = REFUSED;
    await refresh(id, twoDef);
    await endPause(id);
    await refresh(id, twoDef);
    expect(await seen()).toEqual([]);
    await endPause(id);
    await refresh(id, twoDef);
    expect(await seen()).toEqual([{ outcome: 'oauth_admin_policy_enforced' }]);
  });
});

describe('a dead token', () => {
  const FAILED = { ok: false, code: 'oauth_refresh_failed', transient: false };

  it('invalid_grant ends the connection at once', async () => {
    const id = await connected();
    answer = json(400, { error: 'invalid_grant' });
    expect(await refresh(id)).toEqual(FAILED);
    answer = good();
    expect(await refresh(id)).toEqual(FAILED);
    expect(asked).toBe(1);
    expect((await rowOf(id))?.refresh_failed_code).toBe('oauth_invalid_grant');
  });

  it.each([
    ['microsoft_ads', 'consent_required'],
    ['microsoft_calendar', 'interaction_required'],
  ])('%s says it with %s', async (key, error) => {
    const def = getConnector(key) as ConnectorDef;
    const id = await connected(def);
    answer = json(400, { error });
    expect(await refresh(id, def)).toEqual(FAILED);
    expect((await rowOf(id))?.refresh_failed_code).toBe('oauth_invalid_grant');
  });
});

describe('the scopes of a refresh answer', () => {
  it('never hold a token or the client secret, in the row, the audit log or the status', async () => {
    const id = await connected();
    const basic = Buffer.from(`client-id:${encodeURIComponent(CLIENT_SECRET)}`).toString('base64');
    const tokens = ['new-access-token', 'new-refresh-token', 'old-refresh-token'];
    const planted = [...tokens, CLIENT_SECRET, basic];
    const scope = [
      'me.read',
      ...planted.flatMap((s) => [s, `token:${s}`, encodeURIComponent(s)]),
      'me.write',
    ].join(' ');
    answer = good({ scope });
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    const status = await readOAuthStatus(db, id);
    expect(status?.scopes).toEqual(['me.read', 'me.write']);
    const audit = await asMigrator('select * from tenant.audit_log where object_id = $1', [id]);
    expect(audit.length).toBeGreaterThan(2);
    const text = JSON.stringify([await rowOf(id), audit, status]);
    for (const secret of planted) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(encodeURIComponent(secret));
    }
  });

  it('nor does an error that repeats the client secret become a code of ours', async () => {
    const id = await connected();
    const name = oneDef.oauth?.clientSecretEnv ?? '';
    vi.stubEnv(name, 'planted_secret_of_small_letters');
    try {
      answer = json(400, { error: 'planted_secret_of_small_letters' });
      expect(await refresh(id)).toEqual(PAUSED);
      expect((await rowOf(id))?.refresh_refused_code).toBe('oauth_vendor_error');
    } finally {
      vi.stubEnv(name, CLIENT_SECRET);
    }
  });

  it.each([
    ['more than 100', Array.from({ length: 1_000 }, (_, i) => `scope.${i}`).join(' '), 100],
    ['a number', 42, 1],
    ['text no scope may hold', 'a"b', 1],
    ['one very long scope', 'x'.repeat(100_000), 1],
    [
      'long ones',
      Array.from({ length: 50 }, (_, i) => `${i}${'y'.repeat(998)}`.slice(0, 999)).join(' '),
      4,
    ],
  ])('%s cost only scopes, never the new tokens', async (_, scope, kept) => {
    const id = await connected();
    answer = good({ scope });
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: 'new-access-token',
      oauthRefreshToken: 'new-refresh-token',
    });
    const scopes = (await readOAuthStatus(db, id))?.scopes ?? [];
    expect(scopes).toHaveLength(kept);
    expect(scopes.join(' ').length).toBeLessThanOrEqual(4096);
  });
});
