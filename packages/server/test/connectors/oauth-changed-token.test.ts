// A token refreshed while a call is under way (repairs 7 of chain F, fault 3): the vendor ends the
// old token as it hands out the new one, so the call that carries the old one is answered 401 though
// the connection is sound. A read is sent once more with the token stored meanwhile; a write never
// is, a token that did not change is the vendor's refusal, and everything that would have refused
// the call before (a connection disabled, removed, changed or signed in anew) keeps the 401.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type Egress, type EgressRequest, type EgressResponse, redactSecrets } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  callConnector,
  claimRefreshLease,
  createConnection,
  defineConnector,
  getConnector,
  readConnection,
  refreshConnection,
  removeConnection,
  storeTokens,
  updateConnection,
} from '../../src/connectors/index.ts';
import { REFRESH_WAIT_MS } from '../../src/connectors/oauth/refresh.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

const HOST = 'id.changedtoken.example.test';
const FEATURES = ['connectors.core', 'connectors.oauth'];
const base = defineFakeOAuthConnector({ key: 'changedtoken_base', host: HOST, flow: 'code' });
const me = base.operations[0] as ConnectorDef['operations'][number];
/** The same connector with a read that shows what the vendor said, and with writes. */
const def: ConnectorDef =
  getConnector('changedtoken') ??
  defineConnector({
    ...base,
    key: 'changedtoken',
    operations: [
      me,
      {
        ...me,
        key: 'said',
        read: (res) => ({ id: Buffer.from(res.body).toString('utf8') }),
        readError: (res) => ({ said: Buffer.from(res.body).toString('utf8') }),
      },
      ...(['POST', 'PUT', 'PATCH', 'DELETE'] as const).map((method) => ({
        ...me,
        key: `do_${method.toLowerCase()}`,
        build: () => ({
          method,
          url: `https://${HOST}/api/me`,
          headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
          ...(method === 'DELETE' ? {} : { body: '{"a":1}' }),
        }),
      })),
    ],
  });

const tag = () => newId().replaceAll('-', '').slice(-10);
let fake: FakeVendor;
let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;
/** Every request to the vendor's API: the token each carried. */
const sent: string[] = [];
/** Runs before the vendor sees the `n`-th API request; what it returns is the answer. */
let hook: ((n: number, req: EgressRequest) => Promise<EgressResponse | undefined>) | null = null;

const gate: Egress = {
  check: (url, policy) => fake.gate.check(url, policy),
  async request(req, policy) {
    if (new URL(req.url).pathname === '/api/me') {
      sent.push(req.secrets?.oauthAccessToken ?? '');
      const answer = await hook?.(sent.length, req);
      if (answer !== undefined) return answer;
    }
    return fake.gate.request(req, policy);
  },
};

const live = () => fake.live.access as Set<string>;
const tokenCalls = () => fake.requests.filter((r) => r.path === '/token').length;

/** A connection signed in with a live access token; the vendor keeps `refresh` for one refresh. */
async function connected(): Promise<{ id: string; access: string }> {
  const id = newId();
  const at = { id, key: `ct_${tag()}`, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(db, actor, at, { features: FEATURES });
  const access = await signIn(id);
  return { id, access };
}

async function signIn(id: string, access = `access-${tag()}${tag()}`): Promise<string> {
  live().add(access);
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: {
      accessToken: access,
      refreshToken: `refresh-${tag()}${tag()}`,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: ['me.read'],
    },
    kind: 'connect',
  });
  return access;
}

/** What the schedule does: a new token stored, the old one ended by the vendor. */
async function refreshed(id: string, old: string, ends = true): Promise<string> {
  const lease = await claimRefreshLease(db, actor, id, def);
  if (lease === null) throw new Error('no lease');
  return store(id, old, lease, ends);
}

async function store(
  id: string,
  old: string,
  leaseId: string,
  ends = true,
  access = `access-${tag()}${tag()}`,
): Promise<string> {
  if (ends) live().delete(old);
  live().add(access);
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: {
      accessToken: access,
      refreshToken: `refresh-${tag()}${tag()}`,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: ['me.read'],
    },
    kind: 'refresh',
    leaseId,
  });
  return access;
}

const call = (id: string, operation = 'me') =>
  callConnector(db, actor, {
    connectionId: id,
    operation,
    input: {},
    source: 'test',
    features: FEATURES,
  });

/** The call records and the audit rows of the calls of a connection. */
async function recordsOf(id: string) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const calls = await c.query(
      `select status, error_code, duration_ms from tenant.connector_calls
        where connection_id = $1::uuid`,
      [id],
    );
    const audits = await c.query(
      `select detail::text from tenant.audit_log
        where action = 'connector.call' and object_id = $1`,
      [id],
    );
    await c.query('commit');
    return { calls, audits };
  });
}

beforeAll(async () => {
  fake = await startFakeVendor({ host: HOST });
  fake.stubClientEnv(def);
  setEgressForTests(gate);
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `ct${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);

beforeEach(() => {
  fake.reset();
  sent.length = 0;
  hook = null;
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await fake?.close();
});

describe('a token refreshed while a read is under way', () => {
  it('sends the read once more with the new token; one record, no token in it', async () => {
    const { id, access } = await connected();
    let fresh = '';
    hook = async (n) => {
      if (n === 1) fresh = await refreshed(id, access);
      return undefined;
    };
    const got = await call(id);
    expect(got).toMatchObject({ ok: true, status: 200, output: { id: 'fake-user-1' } });
    expect(sent).toEqual([access, fresh]);
    expect(tokenCalls()).toBe(0);
    const { calls, audits } = await recordsOf(id);
    expect(calls).toMatchObject([{ status: 200, error_code: null }]);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify([got, calls, audits])).not.toContain('access-');
  });

  it('waits for a refresh that is still storing the new token', async () => {
    const { id, access } = await connected();
    let storing: Promise<string> | undefined;
    hook = async (n) => {
      if (n !== 1) return undefined;
      const lease = (await claimRefreshLease(db, actor, id, def)) ?? '';
      live().delete(access);
      storing = new Promise((resolve) => setTimeout(resolve, 600)).then(() =>
        store(id, access, lease),
      );
      return undefined;
    };
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(sent).toEqual([access, await storing]);
  });

  it('two calls at once each go once more with the same new token', async () => {
    const { id, access } = await connected();
    let refresh: Promise<string> | undefined;
    // The token changes when both calls are on their way with the old one, never before the second.
    let bothSent = () => {};
    const sentTwice = new Promise<void>((resolve) => {
      bothSent = resolve;
    });
    hook = async (n) => {
      if (n > 2) return undefined;
      if (n === 2) bothSent();
      await sentTwice;
      refresh ??= refreshed(id, access);
      await refresh;
      return undefined;
    };
    const both = await Promise.all([call(id), call(id)]);
    expect(both.map((r) => r.ok)).toEqual([true, true]);
    expect(sent.slice().sort()).toEqual([access, access, await refresh, await refresh].sort());
    expect((await recordsOf(id)).calls).toHaveLength(2);
  });

  it('is asked once more only: a second 401 is the answer, whatever is stored by then', async () => {
    const { id, access } = await connected();
    let last = access;
    hook = async () => {
      last = await refreshed(id, last);
      return undefined;
    };
    expect(await call(id)).toMatchObject({ ok: false, code: 'http_401', status: 401 });
    expect(sent).toHaveLength(2);
    expect((await recordsOf(id)).calls).toMatchObject([{ status: 401, error_code: 'http_401' }]);
  });

  it.each([
    ['an answer', 200],
    ['an error', 400],
  ])('neither token shows in %s that names both', async (_name, status) => {
    const { id, access } = await connected();
    let fresh = '';
    hook = async (n, req) => {
      if (n === 1) {
        fresh = await refreshed(id, access);
        return undefined;
      }
      // The gate's own part, done here for it: the value it was handed never comes back.
      const said = Buffer.from(redactSecrets(`old ${access} new ${fresh}`, req.secrets ?? {}));
      return {
        status,
        headers: {},
        body: new Uint8Array(said),
        ms: 1,
        call: { method: req.method, host: HOST, path: '/api/me' },
      };
    };
    const got = await call(id, 'said');
    const said = 'old [secret] new [secret]';
    expect(got).toMatchObject(status === 200 ? { output: { id: said } } : { detail: { said } });
    expect(JSON.stringify(got)).not.toContain('access-');
  });
});

// A second try cleans the tokens of both from all it reads, but not from the names the operation
// declares: else a token of one letter would rename them, and tell which letters it has.
it('the tokens of a second try rename no declared output', async () => {
  const { id } = await connected();
  await signIn(id, 'd');
  hook = async (n, req) => {
    if (n === 1) {
      const lease = await claimRefreshLease(db, actor, id, def);
      await store(id, 'd', lease ?? '', true, 'i');
      return undefined;
    }
    return {
      status: 200,
      headers: {},
      body: new Uint8Array(Buffer.from('old d, new i')),
      ms: 1,
      call: { method: req.method, host: HOST, path: '/api/me' },
    };
  };
  const got = await call(id, 'said');
  expect(sent).toEqual(['d', 'i']);
  expect(got).toMatchObject({ ok: true, output: { id: 'ol[secret] [secret], new [secret]' } });
});

it('a second try cleans both tokens in escapes and what the caller named, in every place', async () => {
  const { id, access } = await connected();
  let fresh = '';
  const named = `named-${tag()}`;
  const escaped = (text: string) =>
    text.replace(/./g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  hook = async (n, req) => {
    if (n % 2 === 1) {
      fresh = await refreshed(id, n === 1 ? access : fresh);
      return { status: 401, headers: {}, body: new Uint8Array(), ms: 1, call: record(req) };
    }
    const texts = [`old ${access}`, `new ${fresh}`, `named ${named}`].map(escaped);
    const body = new Uint8Array(Buffer.from(`["${texts.join('","')}","${named}"]`));
    return {
      status: 200,
      headers: { 'content-type': `x/${named}` },
      body,
      ms: 1,
      call: record(req),
    };
  };
  const record = (req: EgressRequest) => ({
    method: req.method,
    host: HOST,
    path: `/api/${named}`,
  });
  const read = (body: Uint8Array) => JSON.parse(Buffer.from(body).toString('utf8'));
  const at = { connectionId: id, operation: 'me', input: {}, source: 'test' } as const;
  const more = { features: FEATURES, clean: [named] };
  // `me` reads an object: a list gives it nothing.
  const got = await callConnector(db, actor, { ...at, ...more, body: { maxBytes: 4096, read } });
  const cleaned = ['old [secret]', 'new [secret]', 'named [secret]', '[secret]'];
  expect(got).toMatchObject({ ok: true, data: cleaned, contentType: 'x/[secret]' });
  const bytes = await callConnector(db, actor, { ...at, ...more, body: { maxBytes: 4096 } });
  expect(bytes.ok && Buffer.from(bytes.body ?? []).toString()).toMatch(/,"\[secret\]"\]$/);
  expect(sent).toHaveLength(4);
  const paths = await db.read((tx) =>
    tx.query('select path from tenant.connector_calls where connection_id = $1::uuid', [id]),
  );
  expect(paths).toEqual([{ path: '/api/[secret]' }, { path: '/api/[secret]' }]);
  // What the caller names is cleaned from a declared name too, as without a second try.
  const input = { ...at, operation: 'said', features: FEATURES, clean: ['id'] };
  const renamed = await callConnector(db, actor, input);
  expect(sent).toHaveLength(6);
  expect(renamed.ok && Object.keys(renamed.output)).toEqual(['[secret]']);
});

describe('what stays a 401 with one request', () => {
  const refusedAfterOne = async (id: string, operation = 'me') => {
    expect(await call(id, operation)).toMatchObject({ ok: false, code: 'http_401', status: 401 });
    expect(sent).toHaveLength(1);
    expect((await recordsOf(id)).calls).toHaveLength(1);
  };

  it('a token the vendor ended and nobody refreshed', async () => {
    const { id, access } = await connected();
    live().delete(access);
    await refusedAfterOne(id);
    expect(tokenCalls()).toBe(0);
  });

  it.each(['post', 'put', 'patch', 'delete'])('a write (%s)', async (method) => {
    const { id, access } = await connected();
    hook = async () => {
      await refreshed(id, access);
      return undefined;
    };
    // The fake answers the API's address by its token whatever the method.
    await refusedAfterOne(id, `do_${method}`);
  });

  it.each([
    [
      'disabled',
      (id: string) => updateConnection(db, actor, { id, expectedVersion: 1, status: 'disabled' }),
    ],
    [
      'changed',
      (id: string) => updateConnection(db, actor, { id, expectedVersion: 1, name: 'Other' }),
    ],
    ['removed', (id: string) => removeConnection(db, actor, id)],
    ['signed in anew, maybe as somebody else', (id: string) => signIn(id)],
  ] as const)('a connection %s meanwhile', async (_name, change) => {
    const { id, access } = await connected();
    hook = async () => {
      await refreshed(id, access);
      // Later than the row the call read, also in milliseconds.
      await new Promise((resolve) => setTimeout(resolve, 5));
      await change(id);
      return undefined;
    };
    await refusedAfterOne(id);
  });

  it(
    'a refresh that does not end in the time a caller waits',
    async () => {
      const { id, access } = await connected();
      hook = async () => {
        await claimRefreshLease(db, actor, id, def);
        live().delete(access);
        return undefined;
      };
      await refusedAfterOne(id);
    },
    REFRESH_WAIT_MS + 15_000,
  );
});

it('the schedule itself: a refresh at the vendor during a read leaves the connection sound', async () => {
  const { id, access } = await connected();
  const row = await readConnection(db, id);
  expect(row?.secretNames).toContain('oauthRefreshToken');
  // The vendor knows no refresh token of `signIn`, so its answer is played here.
  const real = fake.gate.request;
  const fresh = `access-${tag()}${tag()}`;
  hook = async (n) => {
    if (n !== 1) return undefined;
    const spy = vi.spyOn(fake.gate, 'request').mockImplementation(async (req, policy) => {
      if (new URL(req.url).pathname !== '/token') return real(req, policy);
      live().delete(access);
      live().add(fresh);
      const body = { access_token: fresh, token_type: 'Bearer', expires_in: 3600 };
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: new Uint8Array(Buffer.from(JSON.stringify(body))),
        ms: 1,
        call: { method: 'POST', host: HOST, path: '/token' },
      };
    });
    const result = await refreshConnection(db, actor, id, { within: 7_200, features: FEATURES });
    spy.mockRestore();
    expect(result).toEqual({ ok: true, refreshed: true });
    return undefined;
  };
  expect(await call(id)).toMatchObject({ ok: true, status: 200 });
  expect(sent).toEqual([access, fresh]);
});
