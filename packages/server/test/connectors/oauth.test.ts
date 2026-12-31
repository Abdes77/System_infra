// KO1 of the TOAU track (autobuild/SPEC.md Q37.63, Q37.66): the OAuth flows of a connection end to
// end with the fake vendor of `oauth-fake.ts` behind the real gate (`setEgressForTests`) and the
// whole client API (`testApp()`). Later steps add their `describe` blocks: the refresh before a
// call (`connections.test` after `expires_at` was moved near) and client credentials (TOAUS06);
// the revoke on removal (TOAUS08) follows the refresh blocks.
//
// The code flow: start as the owner on the tenant's host, play the browser with
// `fake.issueCode(challenge)`, call the callback on the app host, follow its `302` to the finish on
// the tenant's host with the owner's cookie, and land on `/settings/connections?oauth=ok`; then the
// status is connected and `connections.test` reaches the vendor's `/api/me` with the token. Every
// refusal of both hops, and every answer's headers. At the end: no state, code, verifier or token
// in any answer, `location`, audit row, outbox row or captured log line (the forms of
// `needles.ts`), except the state and code the callback's forward carries to the finish by design.
import { format } from 'node:util';
import { resetLoaderCaches } from '@erp/config/server';
import { type Actor, type JsonObject, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { EgressError } from '@erp/egress';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  challengeOf,
  createConnection,
  newState,
  newVerifier,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  oauthStateOwner,
  openSecrets,
  type SecretBox,
  sealSecrets,
  stateHash,
  storeTokens,
} from '../../src/connectors/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const VENDOR_HOST = 'id.toaus05.example.test';
const def = defineFakeOAuthConnector({ key: 'toaus05_code', host: VENDOR_HOST, flow: 'code' });
const FEATURES = { 'connectors.core': true, 'connectors.oauth': true };
const DAY = 86_400_000;

const app = testApp();
let fake: FakeVendor;
let ws: Workspace;
/** A second tenant: its host must never receive a flow of `ws`. */
let other: Workspace;
let actor: Actor;
let appHost: string;
const tag = () => newId().replaceAll('-', '').slice(-10);

/** Every answer of either hop, as text: status, `location` and body. */
interface Seen {
  hop: 'callback' | 'finish';
  /** The callback's forward to the finish: it carries the state and the code by design. */
  forward: boolean;
  text: string;
}
const seen: Seen[] = [];
/** The states, codes, verifiers and tokens of the file; the states' hashes too. */
const flowSecrets: Needle[] = [];
const browserSecrets: Needle[] = [];
const consoleLines: string[] = [];
const streamWrites: string[] = [];

const remember = (into: Needle[], name: string, value: string) => {
  if (value !== '') into.push(...formsOf(name, value));
};

async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(FEATURES)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(FEATURES)],
    );
  });
}

async function connectionOf(w: Workspace = ws): Promise<string> {
  const id = newId();
  await createConnection(
    w.db,
    actor,
    { id, key: `o_${tag()}`, name: 'Fake vendor', connector: def.key, settings: {} },
    { features: [def.feature, 'connectors.oauth'] },
  );
  return id;
}

async function statesOf(tenantId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query<{ state_hash: string; connection_id: string; code_verifier_box: SecretBox }>(
      `select state_hash, connection_id::text, code_verifier_box from platform.oauth_states
        where tenant_id = $1::uuid order by created_at`,
      [tenantId],
    ),
  );
}

async function clearStates(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.oauth_states where tenant_id = $1::uuid', [tenantId]),
  );
}

/** Sets the non-payment clock of a tenant (`past_due_since`), as the migrator. */
async function setOverdue(tenantId: string, since: Date | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, since],
    ),
  );
}

interface Started {
  connectionId: string;
  state: string;
  challenge: string;
  verifier: string;
}

/** `connections.oauth.start` as a member on the tenant's host; its state and verifier. */
async function start(
  connectionId: string,
  session = ws.members.admin.session,
  w: Workspace = ws,
): Promise<Started> {
  const res = await answer<{ url: string }>(
    app.as(session, w.host).call('connections.oauth.start', { connectionId }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const q = new URL(res.data.url).searchParams;
  const state = q.get('state') ?? '';
  const challenge = q.get('code_challenge') ?? '';
  const hash = stateHash(state);
  const row = (await statesOf(w.tenantId)).find((r) => r.state_hash === hash);
  const verifier =
    row === undefined
      ? ''
      : (openSecrets(w.tenantId, oauthStateOwner(hash), row.code_verifier_box).verifier ?? '');
  remember(browserSecrets, 'state', state);
  remember(flowSecrets, 'state hash', hash);
  remember(flowSecrets, 'verifier', verifier);
  return { connectionId, state, challenge, verifier };
}

/** The vendor's code for a challenge, remembered as a secret. */
function codeFor(challenge: string): string {
  const code = fake.issueCode(challenge);
  remember(browserSecrets, 'code', code);
  return code;
}

interface Hop {
  status: number;
  location: string | null;
  body: string;
  headers: Headers;
}

/** Both private headers on an answer. */
function expectPrivate(hop: Hop, what: string): void {
  expect(hop.headers.get('cache-control'), what).toBe('no-store');
  expect(hop.headers.get('referrer-policy'), what).toBe('no-referrer');
}

async function hop(
  kind: Seen['hop'],
  host: string,
  path: string,
  session: { cookie: string } | null,
): Promise<Hop> {
  const res = await app.as(session, host).get(path);
  const body = await res.text();
  const location = res.headers.get('location');
  const out: Hop = { status: res.status, location, body, headers: res.headers };
  const forward = kind === 'callback' && res.status === 302;
  seen.push({ hop: kind, forward, text: `${res.status} ${location ?? ''} ${body}` });
  expectPrivate(out, `${kind} ${res.status}`);
  return out;
}

const query = (params: Record<string, string> | [string, string][]): string =>
  new URLSearchParams(params).toString();

/** The callback on the app host (or another host) with these parameters. */
const callback = (params: Record<string, string> | [string, string][], host = appHost) =>
  hop('callback', host, `${OAUTH_CALLBACK_PATH}?${query(params)}`, null);

/** Follows a forward of the callback: its path and query, on `host` (default its own). */
function finishAt(
  location: string,
  session: { cookie: string } | null = ws.members.admin.session,
  host?: string,
): Promise<Hop> {
  const url = new URL(location);
  return hop('finish', host ?? url.host, `${url.pathname}${url.search}`, session);
}

const finish = (
  params: Record<string, string> | [string, string][],
  session: { cookie: string } | null = ws.members.admin.session,
  host = ws.host,
) => hop('finish', host, `${OAUTH_FINISH_PATH}?${query(params)}`, session);

const OK = '/settings/connections?oauth=ok';
const failedWith = (code: string) => `/settings/connections?oauth=failed&code=${code}`;

/** The callback's forward for a state and code, checked to go to the tenant's own host. */
async function forwarded(started: Started, code: string, w: Workspace = ws): Promise<string> {
  const cb = await callback({ state: started.state, code });
  expect(cb.status, cb.body).toBe(302);
  const to = new URL(cb.location ?? '');
  expect(to.protocol).toBe('https:');
  expect(to.host).toBe(w.host);
  expect(to.pathname).toBe(OAUTH_FINISH_PATH);
  expect([...to.searchParams.keys()].sort()).toEqual(['code', 'state']);
  expect(to.searchParams.get('state')).toBe(started.state);
  expect(to.searchParams.get('code')).toBe(code);
  return cb.location ?? '';
}

async function stateLeft(started: Started): Promise<boolean> {
  const hash = stateHash(started.state);
  return (await statesOf(ws.tenantId)).some((r) => r.state_hash === hash);
}

interface Status {
  connected: boolean;
  expiresAt: string | null;
  scopes: string[];
  connectedAt: string | null;
}
async function statusOf(connectionId: string): Promise<Status> {
  const res = await answer<Status>(
    app.as(ws.members.admin.session, ws.host).call('connections.oauth.status', { connectionId }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

const tokenCalls = () => fake.requests.filter((r) => r.path === '/token').length;

/** Every audit row and outbox entry of a tenant, as text (read as erp_admin in the tenant). */
async function trailText(tenantId: string): Promise<string> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const audit = await c.query('select * from tenant.audit_log');
    const outbox = await c.query('select * from tenant.outbox');
    await c.query('commit');
    return JSON.stringify({ audit, outbox });
  });
}

async function connectAudits(connectionId: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<{ actor_user_id: string; detail: unknown }>(
      `select actor_user_id::text, detail from tenant.audit_log
        where object_kind = 'connection' and object_id = $1 and action = 'connection.oauth.connect'`,
      [connectionId],
    );
    await c.query('commit');
    return rows;
  });
}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

beforeAll(async () => {
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      streamWrites.push(text);
      return write(chunk, ...rest);
    }) as never);
  }
  appHost = platformAppHost();
  const redirectUri = oauthRedirectUri();
  expect(appHost).not.toBe('');
  expect(redirectUri).not.toBeNull();
  fake = await startFakeVendor({ host: VENDOR_HOST, redirectUri: redirectUri as string });
  fake.stubClientEnv(def);
  setEgressForTests(fake.gate);
  ws = await crmWorkspace();
  other = await crmWorkspace();
  await grant(ws.tenantId);
  await grant(other.tenantId);
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: `req-${tag()}` };
}, 120_000);

beforeEach(() => {
  fake.reset();
});

afterEach(async () => {
  for (const token of [...fake.live.access, ...fake.live.refresh]) {
    remember(flowSecrets, 'token', token);
  }
  await clearStates(ws.tenantId);
  await clearStates(other.tenantId);
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fake?.close();
});

describe('KO1 code flow: callback on the app host, finish on the tenant host', () => {
  it('a sign-in keeps nothing of the client secret, in whatever form the vendor repeats it', async () => {
    const id = await connectionOf();
    const { clientId, clientSecret } = fake;
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    fake.mode.scope = `me.read ${clientSecret} token:${basic}`;
    const started = await start(id);
    const fin = await finishAt(await forwarded(started, codeFor(started.challenge)));
    expect(fin.location).toBe(OK);
    const { scopes } = await statusOf(id);
    // The gate writes `[secret]` for the header it sent, the reading takes the rest out.
    expect(scopes).toEqual(['me.read', 'token:[secret]']);
    const trail = await trailText(ws.tenantId);
    for (const value of [clientSecret, basic]) expect(trail).not.toContain(value);
  });

  it('the reading itself knows every form of the client secret, also one the gate left in', async () => {
    const id = await connectionOf();
    const basic = Buffer.from(`${fake.clientId}:${fake.clientSecret}`).toString('base64');
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    const body = { access_token: `access-${tag()}`, scope: `me.read token:${basic}` };
    setEgressForTests({
      ...fake.gate,
      request: async (req) => ({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify(body)),
        address: '192.0.2.1',
        ms: 1,
        call: { method: req.method, host: VENDOR_HOST, path: '/token' },
      }),
    });
    try {
      expect((await finishAt(location)).location).toBe(OK);
    } finally {
      setEgressForTests(fake.gate);
    }
    expect((await statusOf(id)).scopes).toEqual(['me.read']);
    expect(await trailText(ws.tenantId)).not.toContain(basic);
  });

  it('connects: callback, finish with the owner, status connected, the token reaches /api/me', async () => {
    const id = await connectionOf();
    const started = await start(id);
    expect(started.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challengeOf(started.verifier)).toBe(started.challenge);
    const code = codeFor(started.challenge);

    const location = await forwarded(started, code);
    const fin = await finishAt(location);
    expect(fin.status, fin.body).toBe(302);
    expect(fin.location).toBe(OK);
    expect(await stateLeft(started)).toBe(false);

    // One token request: the code, the verifier, the redirect URI on the app host.
    const tokenRequests = fake.requests.filter((r) => r.path === '/token');
    expect(tokenRequests).toHaveLength(1);
    const form = new URLSearchParams(tokenRequests[0]?.body ?? '');
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe(code);
    expect(form.get('code_verifier')).toBe(started.verifier);
    expect(form.get('redirect_uri')).toBe(oauthRedirectUri());

    const status = await statusOf(id);
    expect(status.connected).toBe(true);
    expect(status.scopes).toEqual(['me.read']);
    const expires = Date.parse(status.expiresAt ?? '');
    expect(Math.abs(expires - (Date.now() + 3_600_000))).toBeLessThan(120_000);

    // The session's user is the actor of the connect.
    const audits = await connectAudits(id);
    expect(audits.map((a) => a.actor_user_id)).toEqual([ws.members.admin.userId]);

    // The connection's test calls the vendor with the token the vendor issued.
    const [access] = [...fake.live.access];
    expect(access).toBeDefined();
    const tested = await answer<{ ok: boolean; status?: number }>(
      app.as(ws.members.admin.session, ws.host).call('connections.test', { id }),
    );
    expect(tested.status, JSON.stringify(tested.data)).toBe(200);
    expect(tested.data).toMatchObject({ ok: true, status: 200 });
    const me = fake.requests.filter((r) => r.path === '/api/me');
    expect(me).toHaveLength(1);
    expect(me[0]?.headers.authorization).toBe(`Bearer ${access}`);
  });

  it('the callback consumes nothing: twice the same forward, and the state still finishes', async () => {
    const started = await start(await connectionOf());
    const code = codeFor(started.challenge);
    const first = await forwarded(started, code);
    const second = await forwarded(started, code);
    expect(second).toBe(first);
    expect(await stateLeft(started)).toBe(true);
    expect((await finishAt(first)).location).toBe(OK);
  });

  it('answers the callback on a tenant host the same way: the state names the tenant', async () => {
    const started = await start(await connectionOf());
    const code = codeFor(started.challenge);
    const cb = await callback({ state: started.state, code }, other.host);
    expect(cb.status).toBe(302);
    expect(new URL(cb.location ?? '').host).toBe(ws.host);
    expect(await stateLeft(started)).toBe(true);
  });

  it('refuses a finish without a session, and leaves the state for the owner', async () => {
    const started = await start(await connectionOf());
    const location = await forwarded(started, codeFor(started.challenge));
    const fin = await finishAt(location, null);
    expect(fin.status).toBe(302);
    expect(fin.location).toBe(failedWith('oauth_not_signed_in'));
    expect(await stateLeft(started)).toBe(true);
    expect(tokenCalls()).toBe(0);
    expect((await finishAt(location)).location).toBe(OK);
  });

  it("refuses another member's session, and leaves the state for the owner", async () => {
    const id = await connectionOf();
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    for (const member of [ws.members.viewer, ws.members.sales]) {
      const fin = await finishAt(location, member.session);
      expect(fin.location, member.role).toBe(failedWith('oauth_wrong_user'));
    }
    expect(await stateLeft(started)).toBe(true);
    expect(tokenCalls()).toBe(0);
    expect((await statusOf(id)).connected).toBe(false);
    expect((await finishAt(location)).location).toBe(OK);
    expect((await statusOf(id)).connected).toBe(true);
  });

  it('refuses a session of another tenant (a host-only cookie of that tenant)', async () => {
    const started = await start(await connectionOf());
    const location = await forwarded(started, codeFor(started.challenge));
    // The other tenant's cookie on this tenant's host: no session here.
    const fin = await finishAt(location, other.members.admin.session);
    expect(fin.location).toBe(failedWith('oauth_not_signed_in'));
    expect(await stateLeft(started)).toBe(true);
  });

  it('refuses the starter after they lost config.edit.workflows', async () => {
    const mover = ws.mover;
    await setUserRoles(ws.db, actor, mover.userId, [ROLE_IDS.admin]);
    resetLoaderCaches();
    try {
      const started = await start(await connectionOf(), mover.session);
      const location = await forwarded(started, codeFor(started.challenge));
      await setUserRoles(ws.db, actor, mover.userId, [ROLE_IDS.viewer]);
      resetLoaderCaches();
      const fin = await finishAt(location, mover.session);
      expect(fin.location).toBe(failedWith('oauth_no_grant'));
      expect(await stateLeft(started)).toBe(true);
      expect(tokenCalls()).toBe(0);
    } finally {
      await setUserRoles(ws.db, actor, mover.userId, [ROLE_IDS.viewer]);
      resetLoaderCaches();
    }
  });

  it('refuses on a locked or read-only workspace (read fresh), then finishes once unlocked', async () => {
    const id = await connectionOf();
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    try {
      for (const [stage, days] of [
        ['shut', 40],
        ['restricted', 20],
      ] as const) {
        await setOverdue(ws.tenantId, new Date(Date.now() - days * DAY));
        expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe(stage);
        const fin = await finishAt(location);
        expect(fin.location, stage).toBe(failedWith('tenant_locked'));
        expect(await stateLeft(started)).toBe(true);
      }
    } finally {
      await setOverdue(ws.tenantId, null);
    }
    expect(tokenCalls()).toBe(0);
    expect((await finishAt(location)).location).toBe(OK);
  });

  it('refuses when connectors.oauth is off, leaving the state', async () => {
    const started = await start(await connectionOf());
    const location = await forwarded(started, codeFor(started.challenge));
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides
            set features = features || '{"connectors.oauth": false}'::jsonb
          where tenant_id = $1::uuid`,
        [ws.tenantId],
      ),
    );
    try {
      const fin = await finishAt(location);
      expect(fin.location).toBe(failedWith('connector_off'));
      expect(await stateLeft(started)).toBe(true);
    } finally {
      await grant(ws.tenantId);
    }
  });

  it('finishes a state once: the second finish is 400 and changes nothing', async () => {
    const id = await connectionOf();
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    expect((await finishAt(location)).location).toBe(OK);
    const before = await statusOf(id);
    const calls = tokenCalls();
    const again = await finishAt(location);
    expect(again.status).toBe(400);
    expect(JSON.parse(again.body)).toEqual({ code: 'oauth_state_invalid' });
    expect(await statusOf(id)).toEqual(before);
    expect(tokenCalls()).toBe(calls);
    expect(await connectAudits(id)).toHaveLength(1);
    // The callback refuses the spent state too.
    const cb = await callback({ state: started.state, code: 'x' });
    expect(cb.status).toBe(400);
  });

  it('lets only one of two finishes at the same moment store tokens', async () => {
    const id = await connectionOf();
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    const both = await Promise.all([finishAt(location), finishAt(location)]);
    const ok = both.filter((h) => h.location === OK);
    expect(ok).toHaveLength(1);
    const loser = both.find((h) => h.location !== OK);
    expect(
      loser?.status === 400 || loser?.location === failedWith('oauth_state_invalid'),
      JSON.stringify(loser?.location),
    ).toBe(true);
    expect(tokenCalls()).toBe(1);
    expect(await connectAudits(id)).toHaveLength(1);
  });

  it('answers 400 for a forged state and for every malformed query, on both hops', async () => {
    const forged = newState();
    remember(browserSecrets, 'state', forged);
    const malformed: [string, string][][] = [
      [['state', forged]],
      [['code', 'abc']],
      [],
      [['state', 'short']],
      [['state', `${forged}x`]],
      [
        ['state', forged],
        ['state', forged],
      ],
    ];
    const started = await start(await connectionOf());
    const real = started.state;
    malformed.push(
      [
        ['state', real],
        ['state', real],
      ],
      [
        ['state', real],
        ['code', 'a'],
        ['code', 'b'],
      ],
      [
        ['state', real],
        ['error', 'a'],
        ['error', 'b'],
      ],
    );
    for (const params of malformed) {
      const cb = await callback(params);
      expect(cb.status, JSON.stringify(params)).toBe(400);
      expect(JSON.parse(cb.body)).toEqual({ code: 'oauth_state_invalid' });
      const fin = await finish(params);
      expect(fin.status, JSON.stringify(params)).toBe(400);
      expect(JSON.parse(fin.body)).toEqual({ code: 'oauth_state_invalid' });
    }
    expect(await stateLeft(started)).toBe(true);
    expect(tokenCalls()).toBe(0);
  });

  it('answers 404 for the finish on the app host', async () => {
    const started = await start(await connectionOf());
    const fin = await hop(
      'finish',
      appHost,
      `${OAUTH_FINISH_PATH}?${query({ state: started.state, code: 'x' })}`,
      null,
    );
    expect(fin.status).toBe(404);
    expect(await stateLeft(started)).toBe(true);
  });

  it('answers 400 for a state made 11 minutes ago, on both hops', async () => {
    const started = await start(await connectionOf());
    const location = await forwarded(started, codeFor(started.challenge));
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.oauth_states set created_at = now() - interval '11 minutes'
          where state_hash = $1`,
        [stateHash(started.state)],
      ),
    );
    const cb = await callback({ state: started.state, code: 'abc' });
    expect(cb.status).toBe(400);
    const fin = await finishAt(location);
    expect(fin.status).toBe(400);
    expect(JSON.parse(fin.body)).toEqual({ code: 'oauth_state_invalid' });
    expect(tokenCalls()).toBe(0);
  });

  it("passes the vendor's error=access_denied on as a code, and spends the state", async () => {
    const id = await connectionOf();
    const started = await start(id);
    const cb = await callback({ state: started.state, error: 'access_denied' });
    expect(cb.status).toBe(302);
    const to = new URL(cb.location ?? '');
    expect(to.host).toBe(ws.host);
    expect([...to.searchParams.keys()].sort()).toEqual(['error', 'state']);
    expect(to.searchParams.get('error')).toBe('oauth_access_denied');
    const fin = await finishAt(cb.location ?? '');
    expect(fin.location).toBe(failedWith('oauth_access_denied'));
    expect(await stateLeft(started)).toBe(false);
    expect(tokenCalls()).toBe(0);
    expect((await statusOf(id)).connected).toBe(false);
  });

  it('never reflects the text of a vendor error', async () => {
    const started = await start(await connectionOf());
    const text = 'Denied <b>by</b> toaus05-vendor-text';
    const cb = await callback({
      state: started.state,
      error: text,
      error_description: 'toaus05 description',
      code: 'ignored',
    });
    expect(cb.status).toBe(302);
    expect(cb.location).not.toContain('toaus05');
    expect(cb.location).not.toContain('Denied');
    expect(new URL(cb.location ?? '').searchParams.get('error')).toBe('oauth_vendor_error');
    // A finish called with any other error text answers the generic code.
    const fin = await finish({ state: started.state, error: text });
    expect(fin.location).toBe(failedWith('oauth_vendor_error'));
    expect(`${fin.location} ${fin.body}`).not.toContain('toaus05');
  });

  it('answers oauth_bad_code for no code, a code over 2048 characters or with a control character', async () => {
    for (const code of [null, 'c'.repeat(2049), 'abc\u0001def']) {
      const started = await start(await connectionOf());
      const fin = await finish(
        code === null ? { state: started.state } : { state: started.state, code },
      );
      expect(fin.location, String(code?.length)).toBe(failedWith('oauth_bad_code'));
      expect(await stateLeft(started)).toBe(false);
    }
    expect(tokenCalls()).toBe(0);
  });

  it('answers oauth_invalid_grant when the token endpoint refuses, without its text', async () => {
    const id = await connectionOf();
    const started = await start(id);
    const location = await forwarded(started, codeFor(started.challenge));
    fake.mode.error = { status: 400, error: 'invalid_grant', description: 'toaus05 grant text' };
    const fin = await finishAt(location);
    expect(fin.location).toBe(failedWith('oauth_invalid_grant'));
    expect(`${fin.location} ${fin.body}`).not.toContain('toaus05');
    expect(tokenCalls()).toBe(1);
    expect((await statusOf(id)).connected).toBe(false);
    expect(await connectAudits(id)).toHaveLength(0);
  });

  it('answers oauth_invalid_grant when the verifier does not match the challenge', async () => {
    const id = await connectionOf();
    const started = await start(id);
    // The vendor bound the code to another challenge than the stored verifier's.
    const code = codeFor(challengeOf(newVerifier()));
    const fin = await finishAt(await forwarded(started, code));
    expect(fin.location).toBe(failedWith('oauth_invalid_grant'));
    expect(tokenCalls()).toBe(1);
    expect((await statusOf(id)).connected).toBe(false);
  });

  it('answers connection_disabled and connection_missing after the take', async () => {
    const disabled = await connectionOf();
    const a = await start(disabled);
    const res = await answer(
      app
        .as(ws.members.admin.session, ws.host)
        .call('connections.update', { id: disabled, expectedVersion: 1, status: 'disabled' }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const finA = await finishAt(await forwarded(a, codeFor(a.challenge)));
    expect(finA.location).toBe(failedWith('connection_disabled'));

    const removed = await connectionOf();
    const b = await start(removed);
    const del = await answer(
      app.as(ws.members.admin.session, ws.host).call('connections.remove', { id: removed }),
    );
    expect(del.status, JSON.stringify(del.data)).toBe(200);
    const finB = await finishAt(await forwarded(b, codeFor(b.challenge)));
    expect(finB.location).toBe(failedWith('connection_missing'));
    expect(tokenCalls()).toBe(0);
  });

  it('answers oauth_not_configured without the client secret', async () => {
    const started = await start(await connectionOf());
    const location = await forwarded(started, codeFor(started.challenge));
    const secretEnv = def.oauth?.clientSecretEnv ?? '';
    const secret = process.env[secretEnv];
    vi.stubEnv(secretEnv, '');
    try {
      expect((await finishAt(location)).location).toBe(failedWith('oauth_not_configured'));
    } finally {
      vi.stubEnv(secretEnv, secret);
    }
    expect(tokenCalls()).toBe(0);
  });

  it('never forwards to a host in the box that names another tenant', async () => {
    const id = await connectionOf();
    /** A state row of `ws` for the connection, with this box. */
    const plant = async (box: (state: string) => JsonObject): Promise<string> => {
      const state = newState();
      remember(browserSecrets, 'state', state);
      await platformApi().oauth_state_put(stateHash(state), ws.tenantId, id, box(state));
      return state;
    };
    for (const host of [other.host, 'evil.example.com', `${ws.host}/x`, 'a b']) {
      const state = await plant(
        (s) =>
          sealSecrets(ws.tenantId, oauthStateOwner(stateHash(s)), {
            verifier: newVerifier(),
            userId: ws.members.admin.userId,
            host,
          }) as unknown as JsonObject,
      );
      const cb = await callback({ state, code: 'abc' });
      expect(cb.status, host).toBe(302);
      expect(new URL(cb.location ?? '').host, host).toBe(ws.host);
      // The finish on the other tenant's host: the state is not that tenant's.
      const fin = await finish({ state, code: 'abc' }, other.members.admin.session, other.host);
      expect(fin.status, host).toBe(400);
    }

    // A box that does not open: the registered host; the finish refuses before the take.
    const broken = await plant(() => ({ v: 1 }));
    const cb = await callback({ state: broken, code: 'abc' });
    expect(new URL(cb.location ?? '').host).toBe(ws.host);
    const fin = await finishAt(cb.location ?? '');
    expect(fin.location).toBe(failedWith('secrets_unavailable'));
    expect((await statesOf(ws.tenantId)).some((r) => r.state_hash === stateHash(broken))).toBe(
      true,
    );
    expect(tokenCalls()).toBe(0);
  });
});

/** One statement as the migrator in a tenant. */
async function asMigrator(tenantId: string, sql: string, params: unknown[]): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(sql, params);
    await c.query('commit');
  });
}

/** `connections.test` as the owner on the tenant's host. */
async function testCall(id: string) {
  return answer<{ ok: boolean; status?: number; code?: string }>(
    app.as(ws.members.admin.session, ws.host).call('connections.test', { id }),
  );
}

/** `connections.oauth.status` with its refresh and flow fields. */
async function fullStatusOf(connectionId: string) {
  const res = await answer<
    Status & { flow: string | null; refreshedAt: string | null; refreshFailedAt: string | null }
  >(app.as(ws.members.admin.session, ws.host).call('connections.oauth.status', { connectionId }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

describe('KO1 refresh: a token that runs out is refreshed before the call', () => {
  it('connections.test refreshes a token moved to run out in 30 s, then calls with the new one', async () => {
    const id = await connectionOf();
    const started = await start(id);
    expect((await finishAt(await forwarded(started, codeFor(started.challenge)))).location).toBe(
      OK,
    );
    const [oldAccess] = [...fake.live.access];
    const [oldRefresh] = [...fake.live.refresh];
    expect(oldRefresh).toBeDefined();
    await asMigrator(
      ws.tenantId,
      `update tenant.integration_oauth set expires_at = now() + interval '30 seconds'
        where connection_id = $1::uuid`,
      [id],
    );
    const calls = tokenCalls();

    const tested = await testCall(id);
    expect(tested.status, JSON.stringify(tested.data)).toBe(200);
    expect(tested.data).toMatchObject({ ok: true, status: 200 });
    expect(tokenCalls()).toBe(calls + 1);
    const refresh = fake.requests.filter((r) => r.path === '/token').at(-1);
    const form = new URLSearchParams(refresh?.body ?? '');
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe(oldRefresh);
    // The vendor rotated the refresh token; the call carried the new access token.
    expect(fake.live.refresh.has(oldRefresh as string)).toBe(false);
    const me = fake.requests.filter((r) => r.path === '/api/me');
    expect(me).toHaveLength(1);
    expect(me[0]?.headers.authorization).toMatch(/^Bearer at-/);
    expect(me[0]?.headers.authorization).not.toBe(`Bearer ${oldAccess}`);

    const status = await fullStatusOf(id);
    expect(status.connected).toBe(true);
    expect(status.refreshedAt).not.toBeNull();
    expect(status.refreshFailedAt).toBeNull();
    expect(Math.abs(Date.parse(status.expiresAt ?? '') - (Date.now() + 3_600_000))).toBeLessThan(
      120_000,
    );

    // A second test reuses the new token.
    expect((await testCall(id)).data).toMatchObject({ ok: true, status: 200 });
    expect(tokenCalls()).toBe(calls + 1);
  });

  it('a refused refresh answers oauth_refresh_failed and is not asked again', async () => {
    const id = await connectionOf();
    const started = await start(id);
    await finishAt(await forwarded(started, codeFor(started.challenge)));
    await asMigrator(
      ws.tenantId,
      `update tenant.integration_oauth set expires_at = now() + interval '30 seconds'
        where connection_id = $1::uuid`,
      [id],
    );
    const calls = tokenCalls();
    fake.mode.error = { status: 400, error: 'invalid_grant', description: 'toaus06 grant text' };
    const first = await testCall(id);
    expect(first.data).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(JSON.stringify(first.data)).not.toContain('toaus06');
    expect(tokenCalls()).toBe(calls + 1);
    const second = await testCall(id);
    expect(second.data).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenCalls()).toBe(calls + 1);
    const status = await fullStatusOf(id);
    expect(status.refreshFailedAt).not.toBeNull();
  });
});

describe('KO1 client credentials: a token with no person', () => {
  const ccDef = defineFakeOAuthConnector({
    key: 'toaus06_ko1_cc',
    host: VENDOR_HOST,
    flow: 'client_credentials',
  });

  beforeAll(() => {
    fake.stubClientEnv(ccDef);
  });

  it('the first test call fetches a token, the second reuses it, the status shows it', async () => {
    const id = newId();
    await createConnection(
      ws.db,
      actor,
      { id, key: `cc_${tag()}`, name: 'CC vendor', connector: ccDef.key, settings: {} },
      { features: [ccDef.feature, 'connectors.oauth'] },
    );
    const before = await fullStatusOf(id);
    expect(before).toMatchObject({ connected: false, flow: 'client_credentials' });

    const first = await testCall(id);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toMatchObject({ ok: true, status: 200 });
    const tokens = fake.requests.filter((r) => r.path === '/token');
    expect(tokens).toHaveLength(1);
    const form = new URLSearchParams(tokens[0]?.body ?? '');
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('scope')).toBe('me.read');
    expect(form.has('code')).toBe(false);
    expect(form.has('refresh_token')).toBe(false);
    const [access] = [...fake.live.access];
    expect(fake.requests.filter((r) => r.path === '/api/me')[0]?.headers.authorization).toBe(
      `Bearer ${access}`,
    );

    const second = await testCall(id);
    expect(second.data).toMatchObject({ ok: true, status: 200 });
    expect(fake.requests.filter((r) => r.path === '/token')).toHaveLength(1);
    expect(fake.requests.filter((r) => r.path === '/api/me')).toHaveLength(2);

    const status = await fullStatusOf(id);
    expect(status).toMatchObject({
      connected: true,
      flow: 'client_credentials',
      scopes: ['me.read'],
      refreshFailedAt: null,
    });
    expect(status.connectedAt).not.toBeNull();
    expect(Math.abs(Date.parse(status.expiresAt ?? '') - (Date.now() + 3_600_000))).toBeLessThan(
      120_000,
    );
  });
});

describe('revoke: removing a connection asks the vendor to forget its grant', () => {
  const revDef = defineFakeOAuthConnector({
    key: 'toaus08_revoke',
    host: VENDOR_HOST,
    flow: 'code',
    revoke: true,
  });

  beforeAll(() => {
    fake.stubClientEnv(revDef);
  });

  afterEach(() => {
    setEgressForTests(fake.gate);
  });

  /** A connection of the revoking connector, signed in through the flow. */
  async function connected(connector: ConnectorDef = revDef): Promise<string> {
    const id = newId();
    await createConnection(
      ws.db,
      actor,
      { id, key: `r_${tag()}`, name: 'Revoking vendor', connector: connector.key, settings: {} },
      { features: [connector.feature, 'connectors.oauth'] },
    );
    const started = await start(id);
    const fin = await finishAt(await forwarded(started, codeFor(started.challenge)));
    expect(fin.location).toBe(OK);
    for (const t of [...fake.live.access, ...fake.live.refresh]) remember(flowSecrets, 'token', t);
    return id;
  }

  const remove = (id: string) =>
    answer<{ ok: boolean }>(
      app.as(ws.members.admin.session, ws.host).call('connections.remove', { id }),
    );

  const revokeCalls = () => fake.requests.filter((r) => r.path === '/revoke');

  /** The audit rows of the removal of a connection, and what is left of it. */
  async function afterRemoval(id: string) {
    return withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const audit = await c.query<{ detail: Record<string, unknown> }>(
        `select detail from tenant.audit_log
          where object_kind = 'connection' and object_id = $1 and action = 'connection.remove'`,
        [id],
      );
      const outbox = await c.query<{ payload: unknown }>(
        `select payload from tenant.outbox where topic = 'connection.remove' and payload->>'connectionId' = $1`,
        [id],
      );
      const connections = await c.query(
        'select 1 from tenant.integration_connections where id = $1::uuid',
        [id],
      );
      const oauth = await c.query(
        'select 1 from tenant.integration_oauth where connection_id = $1::uuid',
        [id],
      );
      await c.query('commit');
      return {
        audit: audit.map((r) => r.detail),
        outbox: outbox.map((r) => r.payload),
        connections: connections.length,
        oauth: oauth.length,
      };
    });
  }

  it('sends the refresh token with the hint and the clients proof, then removes everything', async () => {
    const id = await connected();
    const [refreshToken] = [...fake.live.refresh];
    expect(refreshToken).toBeDefined();
    const res = await remove(id);
    expect(res).toMatchObject({ status: 200, data: { ok: true } });
    const calls = revokeCalls();
    expect(calls).toHaveLength(1);
    const form = new URLSearchParams(calls[0]?.body ?? '');
    expect(form.get('token')).toBe(refreshToken);
    expect(form.get('token_type_hint')).toBe('refresh_token');
    // The fake accepts only the client's own proof in the form it was set up for.
    const basic = Buffer.from(`${fake.clientId}:${fake.clientSecret}`, 'utf8').toString('base64');
    expect(calls[0]?.headers.authorization).toBe(`Basic ${basic}`);
    expect(fake.live.refresh.has(refreshToken as string)).toBe(false);

    const left = await afterRemoval(id);
    expect(left).toMatchObject({ connections: 0, oauth: 0 });
    expect(left.audit).toEqual([{ key: expect.any(String), connector: revDef.key, revoke: 'ok' }]);
    expect(await statusOf(id).catch(() => null)).toBeNull();
    // A second removal is NOT_FOUND and asks the vendor nothing.
    expect((await remove(id)).status).toBe(404);
    expect(revokeCalls()).toHaveLength(1);
  });

  it('revokes the access token when there is no refresh token', async () => {
    const id = await connected();
    // Rewrite the box without a refresh token through the store, as a client-credentials one holds.
    const [access] = [...fake.live.access];
    await storeTokens(ws.db, actor, {
      connectionId: id,
      flow: 'code',
      kind: 'connect',
      tokens: { accessToken: access as string, scopes: ['me.read'], expiresAt: null },
    });
    expect((await remove(id)).status).toBe(200);
    const calls = revokeCalls();
    expect(calls).toHaveLength(1);
    const form = new URLSearchParams(calls[0]?.body ?? '');
    expect(form.get('token')).toBe(access);
    expect(form.get('token_type_hint')).toBe('access_token');
    expect((await afterRemoval(id)).audit[0]).toMatchObject({ revoke: 'ok' });
  });

  it('removes the connection when the vendor answers 503, and the audit row names the code', async () => {
    const id = await connected();
    const seenRequests: string[] = [];
    setEgressForTests({
      check: (url, policy) => fake.gate.check(url, policy),
      request: async (req, policy) => {
        if (req.url.endsWith('/revoke')) {
          seenRequests.push(req.url);
          return {
            status: 503,
            headers: {},
            body: new TextEncoder().encode('vendor-text-5d1c'),
            address: '127.0.0.1',
            ms: 1,
            call: { method: 'POST', host: VENDOR_HOST, path: '/revoke' },
          };
        }
        return fake.gate.request(req, policy);
      },
    });
    const res = await remove(id);
    expect(res).toMatchObject({ status: 200, data: { ok: true } });
    expect(JSON.stringify(res.data)).not.toContain('vendor-text-5d1c');
    expect(seenRequests).toHaveLength(1);
    const left = await afterRemoval(id);
    expect(left).toMatchObject({ connections: 0, oauth: 0 });
    expect(left.audit[0]).toMatchObject({ revoke: 'http_503' });
    expect(JSON.stringify(left)).not.toContain('vendor-text-5d1c');
  });

  it('removes the connection when the vendor does not answer (a timeout of the gate, no wait)', async () => {
    const id = await connected();
    setEgressForTests({
      check: (url, policy) => fake.gate.check(url, policy),
      request: async (req, policy) => {
        if (req.url.endsWith('/revoke')) throw new EgressError('timeout');
        return fake.gate.request(req, policy);
      },
    });
    const res = await remove(id);
    expect(res).toMatchObject({ status: 200, data: { ok: true } });
    const left = await afterRemoval(id);
    expect(left).toMatchObject({ connections: 0, oauth: 0 });
    expect(left.audit[0]).toMatchObject({ revoke: 'timeout' });
  });

  it('removes the connection when the socket is dropped', async () => {
    const id = await connected();
    setEgressForTests({
      check: (url, policy) => fake.gate.check(url, policy),
      request: async (req, policy) => {
        if (req.url.endsWith('/revoke')) throw new EgressError('connect_failed');
        return fake.gate.request(req, policy);
      },
    });
    expect((await remove(id)).status).toBe(200);
    expect((await afterRemoval(id)).audit[0]).toMatchObject({ revoke: 'connect_failed' });
  });

  it('removes the connection and says oauth_not_configured without the clients secret', async () => {
    const id = await connected();
    const secretEnv = revDef.oauth?.clientSecretEnv ?? '';
    const secret = process.env[secretEnv];
    vi.stubEnv(secretEnv, '');
    try {
      expect((await remove(id)).status).toBe(200);
    } finally {
      vi.stubEnv(secretEnv, secret);
    }
    expect(revokeCalls()).toHaveLength(0);
    expect((await afterRemoval(id)).audit[0]).toMatchObject({ revoke: 'oauth_not_configured' });
  });

  it('removes the connection and says secrets_unavailable for a box that does not open', async () => {
    const id = await connected();
    await asMigrator(
      ws.tenantId,
      `update tenant.integration_connections set secret_box = '{"v":1}'::jsonb where id = $1::uuid`,
      [id],
    );
    expect((await remove(id)).status).toBe(200);
    expect(revokeCalls()).toHaveLength(0);
    expect((await afterRemoval(id)).audit[0]).toMatchObject({ revoke: 'secrets_unavailable' });
  });

  it('makes no call for a connector without revokeUrl, nor for a connection with no token', async () => {
    const id = await connectedWithout();
    expect((await remove(id)).status).toBe(200);
    expect(revokeCalls()).toHaveLength(0);
    expect((await afterRemoval(id)).audit[0]).toMatchObject({ revoke: 'none' });

    const bare = newId();
    await createConnection(
      ws.db,
      actor,
      { id: bare, key: `r_${tag()}`, name: 'Never connected', connector: revDef.key, settings: {} },
      { features: [revDef.feature, 'connectors.oauth'] },
    );
    expect((await remove(bare)).status).toBe(200);
    expect(revokeCalls()).toHaveLength(0);
    expect((await afterRemoval(bare)).audit[0]).toMatchObject({ revoke: 'none' });
  });

  /** A connection of the connector without `revokeUrl`, signed in. */
  async function connectedWithout(): Promise<string> {
    const id = await connectionOf();
    const started = await start(id);
    expect((await finishAt(await forwarded(started, codeFor(started.challenge)))).location).toBe(
      OK,
    );
    for (const t of [...fake.live.access, ...fake.live.refresh]) remember(flowSecrets, 'token', t);
    return id;
  }

  it('puts no token and no vendor text in the answer, the audit row or the outbox row', async () => {
    const id = await connected();
    const tokens = [...fake.live.access, ...fake.live.refresh];
    expect(tokens.length).toBeGreaterThan(0);
    const res = await remove(id);
    const needles = [...flowSecrets, ...tokens.flatMap((t) => formsOf('token', t))];
    expect(foundIn(JSON.stringify(res.data), needles)).toEqual([]);
    const left = await afterRemoval(id);
    expect(foundIn(JSON.stringify(left), needles)).toEqual([]);
    expect(foundIn(await trailText(ws.tenantId), needles)).toEqual([]);
  });
});

describe('KO1 code flow: nothing secret leaves', () => {
  it('no state, code, verifier or token in an answer, location, audit or outbox row, or log', async () => {
    // The file above ran: answers were seen, secrets planted.
    expect(seen.length).toBeGreaterThan(20);
    expect(browserSecrets.length).toBeGreaterThan(0);
    expect(flowSecrets.some((n) => n.label.startsWith('token'))).toBe(true);
    expect(flowSecrets.some((n) => n.label.startsWith('verifier'))).toBe(true);
    const all = [...browserSecrets, ...flowSecrets];
    for (const s of seen) {
      // The forward carries the state and the code to the finish by design; nothing else.
      const needles = s.forward ? flowSecrets : all;
      expect(foundIn(s.text, needles), `${s.hop}: ${s.text.slice(0, 80)}`).toEqual([]);
    }
    for (const w of [ws, other]) {
      expect(foundIn(await trailText(w.tenantId), all), 'audit and outbox').toEqual([]);
    }
    // The needles find what they look for: the forwards do carry the state and the code.
    expect(
      seen.filter((s) => s.forward).every((s) => foundIn(s.text, browserSecrets).length > 0),
    ).toBe(true);
    // The capture of the console is live.
    console.error('toaus05-log-canary');
    expect(consoleLines.some((line) => line.includes('toaus05-log-canary'))).toBe(true);
    const logs = [...consoleLines, ...streamWrites].join('\n');
    expect(foundIn(logs, all), 'log output').toEqual([]);
    // Every answer of both hops was checked for the two headers by `hop`.
    expect(seen.filter((s) => s.hop === 'callback').length).toBeGreaterThan(5);
    expect(seen.filter((s) => s.hop === 'finish').length).toBeGreaterThan(5);
  });
});
