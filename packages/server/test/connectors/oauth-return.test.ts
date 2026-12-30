// Where a sign-in comes back to (autobuild/SPEC.md Q58.112, step TPO1S14): a flow that the server's
// own code starts with `back: 'post_channels'` ends on `/settings/post-channels` whatever happened on
// the way, every other flow on `/settings/connections`, and nobody can choose another address: not
// with the query, a header, the input of a procedure or the box of another state.
//
// Whole flows through both routes (`testApp()`). The gate is a stand-in that answers a token or
// throws what a case asks for; the exchange itself is proven in `../isolation/oauth.test.ts` and the
// files of the connectors. `hop` checks what every answer of both hops must carry, `finish` what every
// final address must not hold; the tables compare the whole `Location`.
import { type Actor, PlatformApiError, platformApi, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { EgressError, type EgressErrorCode, type EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  createConnection,
  defineConnector,
  getConnector,
  newState,
  newVerifier,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthStateOwner,
  openSecrets,
  type SecretBox,
  sealSecrets,
  startOAuthFlow,
  stateHash,
} from '../../src/connectors/index.ts';
import { openStateTarget, type StartOAuthFlowInput } from '../../src/connectors/oauth/start.ts';
import { platformAppHost } from '../../src/domain.ts';
import { connectCalendar } from '../../src/schedule/calendars/link.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { randomNetwork, setNetworkPolicy } from '../network/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type RoleName, type Workspace } from '../procedures/support.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const POSTS = '/settings/post-channels';
const CONNECTIONS = '/settings/connections';
const ok = (page: string) => `${page}?oauth=ok`;
const failed = (page: string, code: string) => `${page}?oauth=failed&code=${code}`;
const INVALID = { status: 400, location: null, body: '{"code":"oauth_state_invalid"}' };
/** The members of a box as it was before this step, and as every default flow still has it. */
const TODAY = ['host', 'userId', 'verifier'];

const code = defineFakeOAuthConnector({
  key: 'tpo1s14_code',
  host: 'id.tpo1s14.example.test',
  flow: 'code',
});
const cc = defineFakeOAuthConnector({
  key: 'tpo1s14_cc',
  host: 'cc.tpo1s14.example.test',
  flow: 'client_credentials',
});
/** A code connector with a feature of its own, which a case can turn off. */
const OWN_FEATURE = 'connectors.slack';
const own: ConnectorDef =
  getConnector('tpo1s14_own') ??
  defineConnector({ ...code, key: 'tpo1s14_own', feature: OWN_FEATURE });
/** The longest target a state can name: account hosts of 253 characters under a key of 40. */
const longHost = (start: string) =>
  [start.padEnd(60, 'a'), ...Array(3).fill('a'.repeat(59)), 'example.test'].join('.');
const LONG_KEY = 'tpo1s14_'.padEnd(40, 'k');
const long: ConnectorDef =
  getConnector(LONG_KEY) ??
  defineConnector({
    ...code,
    key: LONG_KEY,
    hosts: {
      account: {
        setting: 'region',
        choices: { one: { api: longHost('api'), oauth: longHost('auth') } },
      },
    },
    settings: [
      { name: 'region', type: 'choice', labelKey: 'x:y', required: true, options: ['one'] },
    ],
    oauth: {
      ...(code.oauth as NonNullable<ConnectorDef['oauth']>),
      authorizeUrl: 'https://{oauth}/authorize',
      tokenUrl: 'https://{oauth}/token',
    },
  });
const calendar = getConnector('google_calendar') as ConnectorDef;
const ads = getConnector('google_ads') as ConnectorDef;
const DEFS = [code, cc, own, calendar, ads];
const FEATURES = ['connectors.core', 'connectors.oauth', OWN_FEATURE];

const app = testApp();
const appHost = platformAppHost();
let ws: Workspace;
let other: Workspace;

/** What the vendor's token endpoint does in a case, and how often it was asked. */
const TOKEN = { access_token: 'tpo1s14-access', token_type: 'Bearer', expires_in: 3600 };
const reply = (status: number, body: unknown): EgressResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: Buffer.from(JSON.stringify(body), 'utf8'),
  address: '203.0.113.1',
  ms: 1,
  call: { method: 'POST', host: 'id.tpo1s14.example.test', path: '/token' },
});
let vendor: () => EgressResponse | Promise<EgressResponse>;
let exchanges = 0;

const platform = (sql: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(sql, params));
const inTenant = (sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, [ws.tenantId, ...params]);
    await c.query('commit');
    return rows;
  });

beforeAll(async () => {
  for (const def of DEFS) {
    vi.stubEnv(def.oauth?.clientIdEnv ?? '', 'tpo1s14-client');
    vi.stubEnv(def.oauth?.clientSecretEnv ?? '', 'tpo1s14-client-secret');
  }
  setEgressForTests({
    check: () => ({ ok: true, host: 'id.tpo1s14.example.test' }),
    request: async () => {
      exchanges += 1;
      return vendor();
    },
  });
  ws = await crmWorkspace();
  other = await crmWorkspace();
  for (const w of [ws, other]) {
    await overrideFeatures(w.tenantId, {
      ...Object.fromEntries(FEATURES.map((key) => [key, true])),
      [calendar.feature]: true,
      [ads.feature]: true,
    });
  }
}, 120_000);

const reset = () => {
  vendor = () => reply(200, TOKEN);
  exchanges = 0;
};
reset();
afterEach(async () => {
  reset();
  vi.restoreAllMocks();
  await platform('delete from platform.oauth_states where tenant_id = any($1::uuid[])', [
    [ws.tenantId, other.tenantId],
  ]);
});
afterAll(() => setEgressForTests(null));

// ---------- a flow ----------

const actorOf = (w: Workspace, role: RoleName = 'admin'): Actor => ({
  userId: w.members[role].userId,
  staffId: null,
  requestId: 'tpo1s14',
});

async function connectionOf(
  def: ConnectorDef = code,
  w: Workspace = ws,
  settings: Record<string, string> = {},
): Promise<string> {
  const id = newId();
  await createConnection(
    w.db,
    actorOf(w),
    { id, key: `r_${id.slice(-10)}`, name: 'Return', connector: def.key, settings },
    { features: [...FEATURES, def.feature] },
  );
  return id;
}

interface Flow {
  state: string;
  connectionId: string;
  /** The vendor's address the browser was sent to; empty for a planted state. */
  url: string;
}
interface FlowOptions {
  w?: Workspace;
  def?: ConnectorDef;
  /** Who starts it. */
  role?: RoleName;
  back?: StartOAuthFlowInput['back'];
  /** The connection's settings. */
  settings?: Record<string, string>;
  /** The host the start came on; the workspace's own unless said. */
  host?: string;
}

/** A flow started as the server's own code starts one; `post_channels` unless said. */
async function begin(options: FlowOptions = {}): Promise<Flow> {
  const { w = ws, def = code, role = 'admin', host = w.host } = options;
  const back = 'back' in options ? options.back : 'post_channels';
  const connectionId = await connectionOf(def, w, options.settings);
  const { url } = await startOAuthFlow(w.db, actorOf(w, role), {
    userId: w.members[role].userId,
    connectionId,
    host,
    features: [...FEATURES, def.feature],
    ...(back === undefined ? {} : { back }),
  });
  return { state: new URL(url).searchParams.get('state') ?? '', connectionId, url };
}

/** A state stored with a first box alone, of these values, as every state was before the second. */
async function plant(values: Record<string, string>, def: ConnectorDef = code): Promise<Flow> {
  const connectionId = await connectionOf(def);
  const state = newState();
  const hash = stateHash(state);
  await platformApi().oauth_state_put(
    hash,
    ws.tenantId,
    connectionId,
    sealSecrets(ws.tenantId, oauthStateOwner(hash), values),
  );
  return { state, connectionId, url: '' };
}
/** The box of a flow of the administrator, as the release before this step sealed it. */
const oldBox = () => ({
  verifier: newVerifier(),
  userId: ws.members.admin.userId,
  host: ws.host,
});

async function storedBox(state: string): Promise<SecretBox> {
  const [row] = await platform(
    'select code_verifier_box from platform.oauth_states where state_hash = $1',
    [stateHash(state)],
  );
  return row?.code_verifier_box as SecretBox;
}
const openBox = async (state: string, tenantId = ws.tenantId) =>
  openSecrets(tenantId, oauthStateOwner(stateHash(state)), await storedBox(state));
/** Puts another second box into a state: what the sign-in was opened for. */
const replaceTarget = (state: string, box: unknown) =>
  platform(
    `update platform.oauth_states
        set code_verifier_box = jsonb_set(code_verifier_box, '{connection}', $2::text::jsonb)
      where state_hash = $1`,
    [stateHash(state), JSON.stringify(box)],
  );
const stateLeft = async (state: string) =>
  (await platformApi().oauth_state_peek(stateHash(state))) !== null;

// ---------- the two hops ----------

type Params = Record<string, string> | [string, string][];
interface Hop {
  status: number;
  location: string | null;
  body: string;
}
/** One request of the browser; every answer of both hops is private. */
async function hop(
  host: string,
  path: string,
  params: Params,
  session: TestSession | null,
  headers: Record<string, string> = {},
): Promise<Hop> {
  const res = await app.fetch(
    new Request(`https://${host}${path}?${new URLSearchParams(params)}`, {
      headers: { ...(session ? { cookie: session.cookie } : {}), ...headers },
      redirect: 'manual',
    }),
  );
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}

const CODE = 'tpo1s14-authorization-code';
const forward = (params: Params, headers?: Record<string, string>) =>
  hop(appHost, OAUTH_CALLBACK_PATH, params, null, headers);

interface FinishOptions {
  w?: Workspace;
  /** Whose session; null: none. */
  as?: RoleName | null;
  /** What the browser brings beside the state. */
  bring?: Params;
  headers?: Record<string, string>;
}
/** Hop 2; the address it ends on holds `oauth` and `code` and nothing of the flow. */
async function finish(flow: Flow, options: FinishOptions = {}): Promise<Hop> {
  const { w = ws, as = 'admin', bring = { code: CODE }, headers } = options;
  const params: [string, string][] = [
    ['state', flow.state],
    ...(Array.isArray(bring) ? bring : Object.entries(bring)),
  ];
  const session = as === null ? null : w.members[as].session;
  const done = await hop(w.host, OAUTH_FINISH_PATH, params, session, headers);
  if (done.location !== null) {
    expect(done.status).toBe(302);
    expect(done.body).toBe('');
    const keys = [...new URL(done.location, `https://${w.host}`).searchParams.keys()];
    expect(keys).toEqual(done.location.includes('oauth=ok') ? ['oauth'] : ['oauth', 'code']);
    for (const secret of [flow.state, flow.connectionId, CODE]) {
      expect(done.location).not.toContain(secret);
    }
  }
  return done;
}
/** Both hops, as the browser goes: the callback with these, then the address it answers. */
async function both(flow: Flow, bring: Params = { code: CODE }): Promise<Hop> {
  const first = await forward([
    ['state', flow.state],
    ...(Array.isArray(bring) ? bring : Object.entries(bring)),
  ]);
  const to = new URL(first.location ?? '');
  expect(`${to.origin}${to.pathname}`).toBe(`https://${ws.host}${OAUTH_FINISH_PATH}`);
  expect(
    [...to.searchParams.keys()].filter((k) => !['state', 'code', 'error'].includes(k)),
  ).toEqual([]);
  return finish(flow, { bring: [...to.searchParams].filter(([name]) => name !== 'state') });
}

const features = (on: boolean, ...keys: string[]) =>
  overrideFeatures(ws.tenantId, Object.fromEntries(keys.map((key) => [key, on])));
/** Runs with features of the workspace off. */
async function without<T>(keys: string[], run: () => Promise<T>): Promise<T> {
  await features(false, ...keys);
  try {
    return await run();
  } finally {
    await features(true, ...keys);
  }
}
/** Runs while the workspace has not paid for so many days. */
async function overdue<T>(days: number, run: () => Promise<T>): Promise<T> {
  const set = (since: string | null) =>
    platform(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2::timestamptz, now())
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [ws.tenantId, since],
    );
  await set(new Date(Date.now() - days * 86_400_000).toISOString());
  try {
    return await run();
  } finally {
    await set(null);
  }
}

// ---------- the tests ----------

describe('started with post_channels', () => {
  it('ends on the page of the channels; the key is in the sealed box and nowhere else', async () => {
    const flow = await begin();
    const box = await openBox(flow.state);
    expect(Object.keys(box).sort()).toEqual(['back', ...TODAY]);
    expect(box.back).toBe('post_channels');
    // What the reader of the release before takes from a box is what it takes from its own.
    expect(box).toMatchObject({ userId: ws.members.admin.userId, host: ws.host });
    expect(box.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The second box says what the sign-in is for, and nothing of the page.
    const hash = stateHash(flow.state);
    expect(openStateTarget(ws.tenantId, hash, await storedBox(flow.state))).toEqual({
      connectionId: flow.connectionId,
      connector: code.key,
    });

    const first = await forward({ state: flow.state, code: CODE });
    expect(first.location).toBe(
      `https://${ws.host}${OAUTH_FINISH_PATH}?${new URLSearchParams({ state: flow.state, code: CODE })}`,
    );
    const stored = JSON.stringify(await storedBox(flow.state));
    expect(await both(flow)).toEqual({ status: 302, location: ok(POSTS), body: '' });
    expect(await stateLeft(flow.state)).toBe(false);
    expect(exchanges).toBe(1);

    const audit = await inTenant(
      `select x::text as t from tenant.audit_log x
        where x.tenant_id = $1::uuid and x.object_kind = 'connection' and x.object_id = $2`,
      [flow.connectionId],
    );
    const events = await inTenant(
      `select x::text as t from tenant.outbox x
        where x.tenant_id = $1::uuid and x.payload->>'connectionId' = $2`,
      [flow.connectionId],
    );
    // The start and the connect are in both.
    expect(audit.map((r) => r.t).join()).toContain('connection.oauth.start');
    expect(events.map((r) => r.t).join()).toContain('connection.oauth.started');
    const places = { url: flow.url, forward: first.location, stored, audit, events };
    expect(JSON.stringify(places)).not.toMatch(/post.channels/);
  });

  it('the key beside the longest host and target there are fits in the row of the state', async () => {
    const { oauth, api } = { oauth: longHost('auth'), api: longHost('api') };
    expect([oauth.length, api.length, LONG_KEY.length]).toEqual([253, 253, 40]);
    const flow = await begin({ def: long, settings: { region: 'one' }, host: longHost('ws') });
    expect((await openBox(flow.state)).back).toBe('post_channels');
    const [row] = await platform(
      `select octet_length(code_verifier_box::text)::int as bytes from platform.oauth_states
        where state_hash = $1`,
      [stateHash(flow.state)],
    );
    // The longest key id (16) in both boxes would add this much at most.
    expect(Number(row?.bytes) + 2 * 16).toBeLessThanOrEqual(2048);
  });

  it('a workspace of another region: the forward address holds no page and no key', async () => {
    const flow = await begin();
    // This deployment serves another region than the one of the workspace's database.
    vi.stubEnv('APP_REGION', 'na');
    let first: Hop;
    try {
      first = await forward({ state: flow.state, code: CODE, auth_code: 'a1', back: 'x' });
    } finally {
      vi.stubEnv('APP_REGION', undefined);
    }
    // Both names of the code go on: nothing of the workspace was read to choose one.
    const query = new URLSearchParams({ state: flow.state, code: CODE, auth_code: 'a1' });
    expect(first.location).toBe(`https://${ws.host}${OAUTH_FINISH_PATH}?${query}`);
    // The finish, where the workspace is served, ends on the page.
    expect((await finish(flow, { bring: { code: CODE, auth_code: 'a1' } })).location).toBe(
      ok(POSTS),
    );
  });

  describe('a refusal before the state is taken: the same page, the state still there', () => {
    const refusals: [string, string, (flow: Flow) => Promise<Hop>, FlowOptions?][] = [
      ['no session', 'oauth_not_signed_in', (f) => finish(f, { as: null })],
      ['another member', 'oauth_wrong_user', (f) => finish(f, { as: 'sales' })],
      ['no grant', 'oauth_no_grant', (f) => finish(f, { as: 'viewer' }), { role: 'viewer' }],
      ...['connectors.oauth', 'connectors.core'].map(
        (key): [string, string, (flow: Flow) => Promise<Hop>] => [
          `${key} off`,
          'connector_off',
          (f) => without([key], () => finish(f)),
        ],
      ),
      [
        'the connector off',
        'connector_off',
        (f) => without([OWN_FEATURE], () => finish(f)),
        { def: own },
      ],
      ...[20, 40].map((days): [string, string, (flow: Flow) => Promise<Hop>] => [
        `the workspace locked, ${days} days overdue`,
        'tenant_locked',
        (f) => overdue(days, () => finish(f)),
      ]),
    ];
    it.each(refusals)('%s: %s', async (_name, refusal, run, options) => {
      const flow = await begin(options);
      expect((await run(flow)).location).toBe(failed(POSTS, refusal));
      expect(await stateLeft(flow.state)).toBe(true);
      expect(exchanges).toBe(0);
      if (options?.role !== undefined) return;
      // The starter still ends it, on the same page.
      expect((await finish(flow)).location).toBe(ok(POSTS));
    });

    it('a box that opens without a verifier or a user', async () => {
      const { verifier, userId, host } = oldBox();
      for (const box of [
        { userId, host },
        { verifier, host },
        { verifier: 'x', userId, host },
      ]) {
        const flow = await plant({ ...box, back: 'post_channels' });
        expect((await finish(flow)).location).toBe(failed(POSTS, 'secrets_unavailable'));
        expect(await stateLeft(flow.state)).toBe(true);
      }
    });
  });

  describe('a failure after the state is taken: the same page, the state spent', () => {
    const disable = (f: Flow) =>
      inTenant(
        `update tenant.integration_connections set status = 'disabled'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [f.connectionId],
      );
    const remove = (f: Flow) =>
      inTenant(
        `delete from tenant.integration_connections where tenant_id = $1::uuid and id = $2::uuid`,
        [f.connectionId],
      );
    const spoil = (f: Flow) =>
      inTenant(
        `update tenant.integration_connections set secret_box = $3::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [f.connectionId, JSON.stringify(sealSecrets(ws.tenantId, 'another owner', { a: 'b' }))],
      );
    /** The connection is another connector's, whose hosts and sign-in are the same. */
    const turn = (f: Flow) =>
      inTenant(
        `update tenant.integration_connections set connector = $3
          where tenant_id = $1::uuid and id = $2::uuid returning id`,
        [f.connectionId, own.key],
      );
    const lead = async (f: Flow) =>
      platform('update platform.oauth_states set connection_id = $2::uuid where state_hash = $1', [
        stateHash(f.state),
        await connectionOf(),
      ]);
    const damageTarget = (f: Flow) => replaceTarget(f.state, { v: 1 });
    const foreignTarget = async (f: Flow) => {
      const theirs = (await storedBox((await begin()).state)) as SecretBox & {
        connection: unknown;
      };
      expect(theirs.connection).toBeTypeOf('object');
      await replaceTarget(f.state, theirs.connection);
    };
    /** What the vendor's endpoint does while the exchange runs. */
    const meanwhile = (run: (f: Flow) => Promise<unknown>) => (f: Flow) => {
      vendor = async () => {
        await run(f);
        return reply(200, TOKEN);
      };
    };
    const answers = (status: number, body: unknown) => () => {
      vendor = () => reply(status, body);
    };

    /** Whether the connection holds a box and a sign-in; no row for one that is gone. */
    const stored = (f: Flow) =>
      inTenant(
        `select c.secret_box is not null as box, exists (
                  select 1 from tenant.integration_oauth o
                   where o.tenant_id = c.tenant_id and o.connection_id = c.id) as oauth
           from tenant.integration_connections c
          where c.tenant_id = $1::uuid and c.id = $2::uuid`,
        [f.connectionId],
      );

    const failures: [
      name: string,
      code: string,
      exchanged: 0 | 1,
      bring?: Params,
      prepare?: (f: Flow) => unknown,
    ][] = [
      ['a vendor error', 'oauth_access_denied', 0, { error: 'access_denied' }],
      ['a vendor error that is no code', 'oauth_vendor_error', 0, { error: '<b>//evil.example' }],
      ['no code', 'oauth_bad_code', 0, {}],
      ['a code too long', 'oauth_bad_code', 0, { code: 'k'.repeat(2049) }],
      ['a code with a control character', 'oauth_bad_code', 0, { code: 'a\u0007b' }],
      ['the connection gone', 'connection_missing', 0, undefined, remove],
      ['the connection disabled', 'connection_disabled', 0, undefined, disable],
      ['the connection gone meanwhile', 'connection_missing', 1, undefined, meanwhile(remove)],
      [
        'the token refused',
        'oauth_invalid_grant',
        1,
        undefined,
        answers(400, { error: 'invalid_grant' }),
      ],
      [
        'a refusal in no words of ours',
        'oauth_vendor_error',
        1,
        undefined,
        answers(400, { error: '//evil.example' }),
      ],
      ['no answer that can be read', 'oauth_bad_answer', 1, undefined, answers(502, 'down')],
      ["the connection's box does not open", 'secrets_unavailable', 1, undefined, spoil],
      ['the connection has another connector', 'oauth_state_invalid', 0, undefined, turn],
      ['the state led to another connection', 'oauth_state_invalid', 0, undefined, lead],
      ['the second box does not open', 'oauth_state_invalid', 0, undefined, damageTarget],
      ["the second box is another state's", 'oauth_state_invalid', 0, undefined, foreignTarget],
      ['another connector meanwhile', 'oauth_state_invalid', 1, undefined, meanwhile(turn)],
    ];
    it.each(failures)('%s: %s', async (_name, failure, exchanged, bring, prepare) => {
      const flow = await begin();
      await prepare?.(flow);
      expect((await both(flow, bring)).location).toBe(failed(POSTS, failure));
      expect(await stateLeft(flow.state)).toBe(false);
      expect(exchanges).toBe(exchanged);
      // No token is stored: a box is there only where the case put one, and it is still that one.
      const gone = failure === 'connection_missing';
      expect(await stored(flow)).toEqual(gone ? [] : [{ box: prepare === spoil, oauth: false }]);
    });

    it('a vendor error given to the finish itself, in its own words', async () => {
      const flow = await begin();
      const done = await finish(flow, { bring: { error: 'https://evil.example/' } });
      expect(done.location).toBe(failed(POSTS, 'oauth_vendor_error'));
      expect(await stateLeft(flow.state)).toBe(false);
    });

    it.each(['clientIdEnv', 'clientSecretEnv'] as const)('not configured: %s', async (name) => {
      const variable = code.oauth?.[name] as string;
      const flow = await begin();
      const value = process.env[variable];
      vi.stubEnv(variable, '');
      try {
        expect((await finish(flow)).location).toBe(failed(POSTS, 'oauth_not_configured'));
      } finally {
        vi.stubEnv(variable, value);
      }
      expect(await stateLeft(flow.state)).toBe(false);
    });

    it('a connector without this kind of sign-in: oauth_off', async () => {
      const flow = await plant({ ...oldBox(), back: 'post_channels' }, cc);
      expect((await finish(flow)).location).toBe(failed(POSTS, 'oauth_off'));
      expect(await stateLeft(flow.state)).toBe(false);
    });

    // A code the gate learns later does not compile here until it is named.
    const GATE_CODES: Record<EgressErrorCode, true> = {
      scheme: true,
      credentials_in_url: true,
      ip_literal: true,
      port: true,
      host_not_allowed: true,
      host_blocked: true,
      self_host: true,
      dns_failed: true,
      address_not_public: true,
      header_not_allowed: true,
      secret_unknown: true,
      body_too_large: true,
      response_too_large: true,
      timeout: true,
      connect_failed: true,
      tls: true,
      too_many_redirects: true,
    };
    it.each(Object.keys(GATE_CODES) as EgressErrorCode[])('the gate says %s', async (gate) => {
      const flow = await begin();
      vendor = () => Promise.reject(new EgressError(gate));
      expect((await finish(flow)).location).toBe(failed(POSTS, gate));
      expect(await stateLeft(flow.state)).toBe(false);
    });
  });

  it('two finishes at the same moment: both to the page, one exchange', async () => {
    const flow = await begin();
    // Both have looked the state up and wait to take it, behind a lock of its row.
    const done = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('select 1 from platform.oauth_states where state_hash = $1 for update', [
        stateHash(flow.state),
      ]);
      const running = Promise.all([finish(flow), finish(flow)]);
      try {
        await expect
          .poll(
            async () => {
              const [row] = await platform(
                `with recursive waiting as (
                   select a.pid from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))
                   union
                   select a.pid from pg_stat_activity a
                     join waiting w on w.pid = any(pg_blocking_pids(a.pid)))
                 select count(*)::int as n from waiting`,
                [me?.pid],
              );
              return row?.n;
            },
            { timeout: 10_000, interval: 20 },
          )
          .toBe(2);
      } finally {
        await c.query('commit');
      }
      return running;
    });
    expect(done.map((d) => d.location).sort()).toEqual([
      failed(POSTS, 'oauth_state_invalid'),
      ok(POSTS),
    ]);
    expect(exchanges).toBe(1);
    // A third one finds nothing.
    expect(await finish(flow)).toEqual(INVALID);
  }, 30_000);
});

describe('what is not sent back stays as it was', () => {
  it('400: a state unknown, twice, spent, too old, or of another workspace', async () => {
    const flow = await begin();
    const unknown = { ...flow, state: newState() };
    expect(await forward({ state: unknown.state, code: CODE })).toEqual(INVALID);
    expect(await finish(unknown)).toEqual(INVALID);
    expect(await finish(flow, { bring: [['state', flow.state]] })).toEqual(INVALID);
    expect(await finish(flow, { w: other })).toEqual(INVALID);
    expect(await stateLeft(flow.state)).toBe(true);
    expect((await finish(flow)).location).toBe(ok(POSTS));
    expect(await finish(flow)).toEqual(INVALID);

    const old = await begin();
    await platform(
      `update platform.oauth_states set created_at = now() - interval '11 minutes'
        where state_hash = $1`,
      [stateHash(old.state)],
    );
    expect(await forward({ state: old.state, code: CODE })).toEqual(INVALID);
    expect(await finish(old)).toEqual(INVALID);
  });

  it('403 from outside the network of the workspace; from inside it ends on the page', async () => {
    const w = await crmWorkspace();
    await overrideFeatures(w.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
    await grantTenantFeature(w.tenantId, 'signin.network');
    const flow = await begin({ w });
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const refused = await finish(flow, { w, headers: { 'x-forwarded-for': net.outside } });
    expect(refused).toMatchObject({ status: 403, location: null });
    expect(JSON.parse(refused.body)).toMatchObject({ json: { code: 'NETWORK_NOT_ALLOWED' } });
    expect(await stateLeft(flow.state)).toBe(true);
    const inside = await finish(flow, { w, headers: { 'x-forwarded-for': net.inside } });
    expect(inside.location).toBe(ok(POSTS));
  }, 60_000);
});

describe('everything else ends on the page of the connections', () => {
  it.each([
    ['an error', () => new Error('the vendor said tpo1s14')],
    ['a save held up by a restore', () => new TenantBusyError()],
    ['a refusal of the platform', () => new PlatformApiError('INTERNAL' as never)],
  ])('a throw inside the finish: %s', async (_name, thrown) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const flow = await begin();
    vendor = () => Promise.reject(thrown());
    expect((await finish(flow)).location).toBe(failed(CONNECTIONS, 'oauth_error'));
  });

  const NO_KEYS = [
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
    'POST_CHANNELS',
    ' post_channels',
    'post_channels\n',
    'connections',
    POSTS,
    '/evil',
    '//evil.example',
    'https://evil.example/',
    '',
    'p'.repeat(1000),
  ];
  it.each(NO_KEYS.map((key) => [JSON.stringify(key).slice(0, 40), key]))(
    'a box sealed with the key %s, after a success and after a refusal',
    async (_name, back) => {
      const flow = await plant({ ...oldBox(), back });
      expect((await finish(flow, { as: null })).location).toBe(
        failed(CONNECTIONS, 'oauth_not_signed_in'),
      );
      expect((await finish(flow)).location).toBe(ok(CONNECTIONS));
    },
  );

  it('a key of 2,000 characters is in no box: the table of the states does not take one', async () => {
    const planted = plant({ ...oldBox(), back: 'p'.repeat(2000) });
    await expect(planted).rejects.toThrow('oauth_states_box_check');
  });

  it('a box whose key stands under another name', async () => {
    const flow = await plant(
      Object.fromEntries([
        ...Object.entries(oldBox()),
        ['__proto__', 'post_channels'],
        ['Back', 'post_channels'],
        ['return', 'post_channels'],
      ]),
    );
    expect((await finish(flow)).location).toBe(ok(CONNECTIONS));
  });

  it('a state of the release before: its box without a key finishes and fails as it did', async () => {
    const done = await plant(oldBox());
    expect((await both(done)).location).toBe(ok(CONNECTIONS));
    const refused = await plant(oldBox());
    expect((await both(refused, { error: 'access_denied' })).location).toBe(
      failed(CONNECTIONS, 'oauth_access_denied'),
    );
  });

  it('a start without the key makes that same box', async () => {
    const flow = await begin({ back: undefined });
    expect(Object.keys(await openBox(flow.state)).sort()).toEqual(TODAY);
    expect((await both(flow)).location).toBe(ok(CONNECTIONS));
  });

  it('a box that does not open: none, damaged, of another state, of another workspace', async () => {
    const mine = await begin();
    const theirs = await begin({ w: other });
    const box = await storedBox(mine.state);
    for (const copied of [
      { v: 1 },
      { ...box, tag: Buffer.alloc(16).toString('base64') },
      box,
      await storedBox(theirs.state),
    ]) {
      const flow = await begin({ back: undefined });
      await platform(
        'update platform.oauth_states set code_verifier_box = $2::jsonb where state_hash = $1',
        [stateHash(flow.state), JSON.stringify(copied)],
      );
      expect((await both(flow)).location).toBe(failed(CONNECTIONS, 'secrets_unavailable'));
    }
    expect(exchanges).toBe(0);
    // The flow the box was copied from still ends on its own page.
    expect((await finish(mine)).location).toBe(ok(POSTS));
  });

  it('a box of post_channels under a row moved to another workspace: 400 or its own page', async () => {
    const flow = await begin();
    await platform('update platform.oauth_states set tenant_id = $2::uuid where state_hash = $1', [
      stateHash(flow.state),
      other.tenantId,
    ]);
    expect(await finish(flow)).toEqual(INVALID);
    expect((await finish(flow, { w: other })).location).toBe(
      failed(CONNECTIONS, 'secrets_unavailable'),
    );
  });
});

describe('nobody chooses the page', () => {
  const NOISE: [string, string][] = [
    'back',
    'return',
    'return_to',
    'redirect_uri',
    'next',
    'host',
  ].flatMap((name): [string, string][] => [
    [name, 'post_channels'],
    [name, '//evil.example/x'],
  ]);
  const HEADERS = {
    'x-forwarded-host': 'evil.example',
    'x-original-host': 'evil.example',
    forwarded: 'host=evil.example;proto=https',
    referer: `https://evil.example${POSTS}`,
    origin: 'https://evil.example',
  };

  it.each([
    ['post_channels', POSTS],
    [undefined, CONNECTIONS],
  ] as const)('the query and the headers of both hops, flow %s', async (back, page) => {
    const flow = await begin({ back });
    const params: [string, string][] = [['state', flow.state], ['code', CODE], ...NOISE];
    const first = await forward(params, HEADERS);
    expect(first.location).toBe(
      `https://${ws.host}${OAUTH_FINISH_PATH}?${new URLSearchParams({ state: flow.state, code: CODE })}`,
    );
    const bring: [string, string][] = [['code', CODE], ...NOISE];
    const refused = await finish(flow, { as: null, bring, headers: HEADERS });
    expect(refused.location).toBe(failed(page, 'oauth_not_signed_in'));
    expect((await finish(flow, { bring, headers: HEADERS })).location).toBe(ok(page));
  });

  // A list that holds the key reads as the key when it is made text.
  const NO_VALUES = [
    'connections',
    '__proto__',
    'constructor',
    'toString',
    'POST_CHANNELS',
    POSTS,
    '//evil.example',
    '',
    null,
    0,
    true,
    {},
    ['post_channels'],
  ].map((value) => ({ value }));
  it.each(NO_VALUES)('startOAuthFlow takes no other value: $value', async ({ value: back }) => {
    const connectionId = await connectionOf();
    const input = {
      userId: ws.members.admin.userId,
      connectionId,
      host: ws.host,
      features: FEATURES,
      back,
    } as StartOAuthFlowInput;
    const refused = await startOAuthFlow(ws.db, actorOf(ws), input).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(TypeError);
    expect((refused as Error).message).toBe('startOAuthFlow: not a key of a page to come back to');
    const states = await platform(
      'select 1 from platform.oauth_states where tenant_id = $1::uuid and connection_id = $2::uuid',
      [ws.tenantId, connectionId],
    );
    expect(states).toEqual([]);
  });

  /** The final page of a flow whose vendor's address a procedure or a caller answered. */
  async function endOf(url: string, connectionId: string): Promise<string | null> {
    const state = new URL(url).searchParams.get('state') ?? '';
    expect(Object.keys(await openBox(state)).sort()).toEqual(TODAY);
    return (await both({ state, connectionId, url })).location;
  }
  const start = async (procedure: string, input: unknown) => {
    const res = await answer<{ url: string }>(
      app.as(ws.members.admin.session, ws.host).call(procedure, input),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.url;
  };

  it.each(['post_channels', '//evil.example'])(
    'connections.oauth.start ignores a member back: %s; an advertising sign-in is as it was',
    async (back) => {
      for (const def of [code, ads]) {
        const connectionId = await connectionOf(def);
        const url = await start('connections.oauth.start', { connectionId, back, return: back });
        expect(await endOf(url, connectionId), def.key).toBe(ok(CONNECTIONS));
      }
    },
  );

  it('a calendar is linked as it was', async () => {
    const connectionId = await connectionOf(calendar);
    const { url } = await connectCalendar(ws.db, actorOf(ws), {
      connectionId,
      userId: ws.members.admin.userId,
      host: ws.host,
      features: [...FEATURES, calendar.feature],
    });
    expect(await endOf(url, connectionId)).toBe(ok(CONNECTIONS));
  });
});
