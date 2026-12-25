// The fixtures of track TIMPVH (autobuild/SPEC.md, Q40.229; the cases are `account-cases.ts`): what
// the tests of account hosts and of clients per connection need beside `oauth-fake.ts`.
//
// 1. `startAccountVendor`: a fake vendor on several hosts, its sign-in hosts other than its
//    API hosts. It remembers every request it received (`seen`: host, path, the names of the secrets
//    that came, whose client) and every one the gate was asked for (`asked`, refused ones too).
// 2. `AccountVendor.hold`: the next token answer waits between the vendor and the platform.
// 3. `stopBeforeClaim`: a caller of a refresh waits between its first read and its claim.
// 4. `AccountVendor.addClient`: several clients, each token remembered with the client it is for.
// 5. `/json/token` and `/json/revoke`: addresses that take JSON alone; `/token` and `/revoke` take
//    the form alone.
// 6. `accountWorkspace`: a tenant with the connector features on, its signed-in owner, and what a
//    writer of the table without a key can do (`changeRow`).
// 7. `HOSTILE_NAMES` and `settingsFrom`: account names that must reach no host, and seeded settings.
//
// Nothing here sleeps: a wait ends when the test says so. The server, the gate and the sets of
// living tokens are those of `startFakeVendor`; the token endpoints are written here, because that
// one knows one client and the form alone. A test file that uses this one calls, in `afterAll`,
// `setEgressForTests(null)`, `vi.unstubAllEnvs()` and `vendor.close()`.
import { createHash, randomBytes } from 'node:crypto';
import type { ConfigObject, JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb, registerPreCommitCheck, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { type Egress, EgressError } from '@erp/egress';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { setUserRoles } from '@erp/permissions/server';
import { vi } from 'vitest';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { OAUTH_FINISH_PATH, readConnection } from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { int, pick, random } from '../intake/decide/fixtures/random.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import { type FakeVendorMode, startFakeVendor } from './oauth-fake.ts';

const tag = () => newId().replaceAll('-', '').slice(-10);

/** A wait that ends when `end` is called; calling it again does nothing. */
function gateway(): { ended: Promise<void>; end: () => void } {
  let end = () => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { ended, end };
}

/** Something stopped on its way: `reached` resolves when it waits, `release` lets it go on. */
export interface Hold {
  reached: Promise<void>;
  release(): void;
}

// ---------- 1, 2, 4 and 5: the vendor ----------

export interface VendorClient {
  id: string;
  secret: string;
}

/** A request the vendor received. */
export interface SeenRequest {
  host: string;
  method: string;
  path: string;
  /**
   * The names of the secrets it carried anywhere, in any usual encoding, sorted: `clientSecret` of
   * any client, `accessToken` and `refreshToken` the vendor gave, and the names given to `watch`.
   */
  secrets: string[];
  /** The id of the client whose secret or token it carried; null for none or for several. */
  client: string | null;
}

/** A request the gate was asked for, also one it refused. */
export interface AskedRequest {
  host: string;
  path: string;
  /** The hosts and ports of the policy it came with. */
  hosts: readonly string[];
  ports: readonly number[];
  /** The names of the secrets handed over with it. */
  secretNames: string[];
  /** `http_<status>`, the gate's code, or null while it runs. */
  outcome: string | null;
}

export interface AccountVendorOptions {
  /** The API hosts, one per account; at least one. */
  api: readonly [string, ...string[]];
  /** The sign-in hosts, none of them an API host; a vendor with data centres has one in each. */
  oauth: readonly [string, ...string[]];
  /** How a client must prove itself, and only so; default 'basic'. */
  clientAuth?: 'basic' | 'body';
  /** false: no refresh token for a code. Default true; may be changed between calls (`mode`). */
  refreshTokens?: boolean;
  /** Answers every other path (an echo, a redirect); without it they are 404. */
  other?: (req: RecordedRequest) => TestReply | Promise<TestReply>;
}

export interface AccountVendor {
  /** The real gate, its sockets for the vendor's hosts led here: for `setEgressForTests`. */
  gate: Egress;
  /** The client `stubClient` names when none is given: the platform's. */
  platformClient: VendorClient;
  /** The switches of `oauth-fake.ts`, obeyed by all four addresses, and `refreshTokens`. */
  mode: FakeVendorMode & { refreshTokens: boolean };
  /** The requests received, oldest first. */
  readonly seen: SeenRequest[];
  /** The same as received, with headers and body. */
  readonly requests: readonly RecordedRequest[];
  /** What the gate was asked for, oldest first. */
  readonly asked: AskedRequest[];
  /** The tokens alive now. */
  readonly live: { access: ReadonlySet<string>; refresh: ReadonlySet<string> };
  /** A new client; a secret made when none is given. */
  addClient(id: string, secret?: string): VendorClient;
  /** The id of the client a token was given to, also once the token is dead; null for no token of this vendor. */
  clientOf(token: string): string | null;
  /** Looks for this value too, under the name, in every request (at least 8 characters). */
  watch(name: string, value: string): void;
  /** Puts a client into the two environment variables a connector names (`vi.stubEnv`). */
  stubClient(idEnv: string, secretEnv: string, client?: VendorClient): void;
  /**
   * The code the browser would bring back for an authorize URL of the platform. Throws for a URL
   * that is not on one of the vendor's hosts: a person sent elsewhere signs in at no vendor.
   */
  codeFor(authorizeUrl: string): string;
  /** The next token answer waits after the vendor gave it and before the platform reads it. */
  hold(): Hold;
  /** Forgets codes, tokens, requests, switches and holds (what waits goes on); clients stay. */
  reset(): void;
  close(): Promise<void>;
}

const FORM_PATHS = { token: '/token', revoke: '/revoke' } as const;
const JSON_PATHS = { token: '/json/token', revoke: '/json/revoke' } as const;
/** The token and revoke paths of a vendor, by the body they take. */
export const TOKEN_PATHS = { form: FORM_PATHS, json: JSON_PATHS } as const;

const answer = (status: number, body: unknown): TestReply => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});
const made = (prefix: string): string => `${prefix}-${randomBytes(24).toString('base64url')}`;

type Fields = ReadonlyMap<string, string>;

/** The members of a body in the one form the address takes, or null. */
function fieldsOf(req: RecordedRequest, form: 'form' | 'json'): Fields | null {
  const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim();
  if (form === 'form') {
    if (type !== 'application/x-www-form-urlencoded') return null;
    return new Map(new URLSearchParams(req.body));
  }
  if (type !== 'application/json') return null;
  try {
    const body: unknown = JSON.parse(req.body);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
    const members = Object.entries(body);
    if (members.some(([, value]) => typeof value !== 'string')) return null;
    return new Map(members as [string, string][]);
  } catch {
    return null;
  }
}

/** The id and secret of a Basic header, each form-decoded (RFC 6749 2.3.1), or null. */
function basicPair(header: string | undefined): VendorClient | null {
  const encoded = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header ?? '')?.[1];
  if (encoded === undefined) return null;
  const pair = Buffer.from(encoded, 'base64').toString('utf8');
  const colon = pair.indexOf(':');
  if (colon < 0) return null;
  const decode = (text: string) => new URLSearchParams(`v=${text}`).get('v') ?? '';
  return { id: decode(pair.slice(0, colon)), secret: decode(pair.slice(colon + 1)) };
}

/** Everything of a request a value can stand in, as sent and as the vendor decodes it. */
function textOf(req: RecordedRequest): string {
  const decoded = [...(fieldsOf(req, 'form') ?? []), ...(fieldsOf(req, 'json') ?? [])].flat();
  const pair = basicPair(req.headers.authorization);
  return [
    req.url,
    ...Object.values(req.query),
    ...Object.values(req.headers),
    ...(pair === null ? [] : [pair.id, pair.secret]),
    req.body,
    ...decoded,
  ].join('\n');
}

export async function startAccountVendor(options: AccountVendorOptions): Promise<AccountVendor> {
  const { api, oauth } = options;
  if (oauth.some((host) => api.includes(host))) {
    throw new TypeError('startAccountVendor: a sign-in host is an API host');
  }
  const clientAuth = options.clientAuth ?? 'basic';
  const clients = new Map<string, VendorClient>();
  const codes = new Map<
    string,
    { client: string; challenge: string | null; redirectUri: string }
  >();
  /** Every token given, alive or dead, with its client. */
  const given = new Map<string, { name: 'accessToken' | 'refreshToken'; client: string }>();
  const watched: { name: string; needles: Needle[] }[] = [];
  const asked: AskedRequest[] = [];
  let armed: { arrive: () => void; released: Promise<void> } | null = null;
  const releases = new Set<() => void>();

  const proven = (req: RecordedRequest, fields: Fields): VendorClient | null => {
    const header = req.headers.authorization;
    let proof: VendorClient | null;
    if (clientAuth === 'body') {
      if (header !== undefined) return null;
      proof = { id: fields.get('client_id') ?? '', secret: fields.get('client_secret') ?? '' };
    } else {
      if (fields.has('client_secret')) return null;
      proof = basicPair(header);
    }
    const client = proof === null ? undefined : clients.get(proof.id);
    return client !== undefined && client.secret === proof?.secret ? client : null;
  };

  const give = (client: VendorClient, refresh: 'none' | 'new' | { keep: string }): TestReply => {
    const accessToken = made('at');
    given.set(accessToken, { name: 'accessToken', client: client.id });
    live.access.add(accessToken);
    const body: Record<string, unknown> = { access_token: accessToken };
    if (mode.tokenType !== null) body.token_type = mode.tokenType;
    if (mode.expiresIn !== null) body.expires_in = mode.expiresIn;
    if (mode.scope !== null) body.scope = mode.scope;
    if (refresh !== 'none') {
      const refreshToken = refresh === 'new' ? made('rt') : refresh.keep;
      given.set(refreshToken, { name: 'refreshToken', client: client.id });
      live.refresh.add(refreshToken);
      body.refresh_token = refreshToken;
    }
    return answer(200, body);
  };

  /** The code's own client, challenge and redirect URI; a code is good once, whatever comes of it. */
  const spendCode = (client: VendorClient, fields: Fields): boolean => {
    const code = fields.get('code') ?? '';
    const issued = codes.get(code);
    codes.delete(code);
    if (issued === undefined || issued.client !== client.id) return false;
    if (fields.get('redirect_uri') !== issued.redirectUri) return false;
    const verifier = fields.get('code_verifier');
    if (issued.challenge === null) return verifier === undefined;
    const s256 = createHash('sha256')
      .update(verifier ?? '')
      .digest('base64url');
    return s256 === issued.challenge;
  };

  const tokenAnswer = (req: RecordedRequest, form: 'form' | 'json'): TestReply => {
    const fields = req.method === 'POST' ? fieldsOf(req, form) : null;
    if (fields === null) return answer(400, { error: 'invalid_request' });
    const client = proven(req, fields);
    if (client === null) return answer(401, { error: 'invalid_client' });
    if (mode.error !== null) {
      const { status, error, description } = mode.error;
      return answer(status, {
        error,
        ...(description === undefined ? {} : { error_description: description }),
      });
    }
    switch (fields.get('grant_type')) {
      case 'authorization_code':
        if (!spendCode(client, fields)) return answer(400, { error: 'invalid_grant' });
        return give(client, mode.refreshTokens ? 'new' : 'none');
      case 'refresh_token': {
        const old = fields.get('refresh_token') ?? '';
        if (!live.refresh.has(old) || given.get(old)?.client !== client.id) {
          return answer(400, { error: 'invalid_grant' });
        }
        if (!mode.rotate) return give(client, { keep: old });
        live.refresh.delete(old);
        return give(client, 'new');
      }
      case 'client_credentials':
        return give(client, 'none');
      default:
        return answer(400, { error: 'unsupported_grant_type' });
    }
  };

  const revokeAnswer = (req: RecordedRequest, form: 'form' | 'json'): TestReply => {
    const fields = req.method === 'POST' ? fieldsOf(req, form) : null;
    if (fields === null) return answer(400, { error: 'invalid_request' });
    const client = proven(req, fields);
    if (client === null) return answer(401, { error: 'invalid_client' });
    const token = fields.get('token') ?? '';
    const owner = given.get(token)?.client;
    // RFC 7009 2.1 and 2.2: another client's token is refused, one that is not valid is a success.
    if (owner !== undefined && owner !== client.id) return answer(400, { error: 'invalid_grant' });
    live.access.delete(token);
    live.refresh.delete(token);
    return { status: 200, body: '' };
  };

  const fake = await startFakeVendor({
    host: api[0],
    hosts: [...api.slice(1), ...oauth],
    clientAuth,
    tokenEndpoint: (req) => tokenAnswer(req, 'form'),
    // Its own revoke knows one client: moved out of the way, `/revoke` is answered below.
    revokeUrl: 'https://unused.invalid/unused',
    other: (req) => {
      if (req.path === FORM_PATHS.revoke) return revokeAnswer(req, 'form');
      if (req.path === JSON_PATHS.token) return tokenAnswer(req, 'json');
      if (req.path === JSON_PATHS.revoke) return revokeAnswer(req, 'json');
      return options.other?.(req) ?? answer(404, { error: 'not_found' });
    },
  });
  // The sets `/api/me` of the fake reads: a token given here is alive there, a revoked one dead.
  const live = fake.live as { access: Set<string>; refresh: Set<string> };
  const mode: AccountVendor['mode'] = Object.assign(fake.mode, {
    refreshTokens: options.refreshTokens !== false,
  });
  const platformClient: VendorClient = { id: fake.clientId, secret: fake.clientSecret };
  clients.set(platformClient.id, platformClient);

  const seenOf = (req: RecordedRequest): SeenRequest => {
    const text = textOf(req);
    const secrets = new Set<string>();
    const owners = new Set<string>();
    const look = (name: string, value: string, owner?: string) => {
      if (foundIn(text, formsOf(name, value)).length === 0) return;
      secrets.add(name);
      if (owner !== undefined) owners.add(owner);
    };
    for (const client of clients.values()) look('clientSecret', client.secret, client.id);
    for (const [token, { name, client }] of given) look(name, token, client);
    for (const { name, needles } of watched) {
      if (foundIn(text, needles).length > 0) secrets.add(name);
    }
    return {
      host: req.headers.host ?? '',
      method: req.method,
      path: req.path,
      secrets: [...secrets].sort(),
      client: owners.size === 1 ? ([...owners][0] as string) : null,
    };
  };

  const isToken = (path: string) => path === FORM_PATHS.token || path === JSON_PATHS.token;
  const gate: Egress = {
    check: (url, policy) => fake.gate.check(url, policy),
    async request(req, policy) {
      const url = URL.canParse(req.url) ? new URL(req.url) : null;
      const note: AskedRequest = {
        host: url?.host ?? '',
        path: url?.pathname ?? '',
        hosts: [...policy.hosts],
        ports: [...(policy.ports ?? [])],
        secretNames: Object.keys(req.secrets ?? {}).sort(),
        outcome: null,
      };
      asked.push(note);
      try {
        const res = await fake.gate.request(req, policy);
        note.outcome = `http_${res.status}`;
        if (armed !== null && isToken(note.path)) {
          const held = armed;
          armed = null;
          held.arrive();
          await held.released;
        }
        return res;
      } catch (error) {
        note.outcome = error instanceof EgressError ? error.code : 'threw';
        throw error;
      }
    },
  };

  const letGo = () => {
    armed = null;
    for (const release of releases) release();
    releases.clear();
  };

  return {
    gate,
    platformClient,
    mode,
    get seen() {
      return fake.requests.map(seenOf);
    },
    get requests() {
      return fake.requests;
    },
    asked,
    live,
    addClient(id, secret = made('client-secret')) {
      if (clients.has(id)) throw new Error(`addClient: ${id} is there already`);
      // A shorter one is found by chance in a request that does not hold it.
      if (secret.length < 8) throw new TypeError('addClient: the secret has under 8 characters');
      const client = { id, secret };
      clients.set(id, client);
      return client;
    },
    clientOf: (token) => given.get(token)?.client ?? null,
    watch(name, value) {
      if (value.length < 8) throw new TypeError('watch: the value has under 8 characters');
      watched.push({ name, needles: formsOf(name, value) });
    },
    stubClient(idEnv, secretEnv, client = platformClient) {
      vi.stubEnv(idEnv, client.id);
      vi.stubEnv(secretEnv, client.secret);
    },
    codeFor(authorizeUrl) {
      const url = new URL(authorizeUrl);
      if (url.protocol !== 'https:' || ![...api, ...oauth].includes(url.host)) {
        throw new Error('codeFor: the authorize URL is on no host of this vendor');
      }
      const query = url.searchParams;
      const client = query.get('client_id') ?? '';
      const redirectUri = query.get('redirect_uri') ?? '';
      if (!clients.has(client) || redirectUri === '') {
        throw new Error('codeFor: the authorize URL names no client of this vendor');
      }
      const code = made('code');
      codes.set(code, { client, challenge: query.get('code_challenge'), redirectUri });
      return code;
    },
    hold() {
      if (armed !== null) throw new Error('hold: a hold is waiting for a token answer already');
      const arrived = gateway();
      const released = gateway();
      armed = { arrive: arrived.end, released: released.ended };
      releases.add(released.end);
      return { reached: arrived.ended, release: released.end };
    },
    reset() {
      letGo();
      fake.reset();
      mode.refreshTokens = options.refreshTokens !== false;
      codes.clear();
      given.clear();
      watched.length = 0;
      asked.length = 0;
    },
    async close() {
      letGo();
      await fake.close();
    },
  };
}

// ---------- 3: the stop between a caller's first read and its claim ----------

/**
 * The next caller that claims the refresh lease of the connection waits just before the claim: all
 * its reads are done and nothing of it is written or locked, so the test may change the connection
 * or let another caller refresh it. Later claims do not wait. `commitChange` takes only a handle
 * that `getTenantDb` made, so the wait is a pre-commit check of the claim's own change and not a
 * wrapper of the handle; the claim's transaction is open meanwhile, for at most the
 * `TENANT_TX_LIMIT_MS` of the tests (10 s). `release` also takes the check away.
 */
export function stopBeforeClaim(connectionId: string): Hold {
  const arrived = gateway();
  const released = gateway();
  let taken = false;
  const remove = registerPreCommitCheck(async (change) => {
    if (taken || change.action !== 'connection.oauth.lease') return;
    if (change.object.id !== connectionId.toLowerCase()) return;
    taken = true;
    arrived.end();
    await released.ended;
  });
  return {
    reached: arrived.ended,
    release() {
      remove();
      released.end();
    },
  };
}

// ---------- 6: the workspace ----------

/** One entry of `connections.types`. */
export interface ConnectorTypeEntry extends JsonObject {
  key: string;
  operations: { key: string; labelKey: string }[];
}

/** What the owner's browser holds after `connections.oauth.start`. */
export interface StartedSignIn {
  url: string;
  state: string;
}

export interface ConnectionInput {
  connector: string;
  settings?: JsonObject;
  secrets?: Record<string, string>;
  /** A given id, to make a removed connection again. */
  id?: string;
}

export interface AccountWorkspace {
  tenant: SeededTenant;
  tenantId: string;
  host: string;
  /** Handle, actor (the owner) and features for calls beside the API. */
  db: TenantDb;
  actor: Actor;
  features: readonly string[];
  /** A procedure of the tenant API as the owner. */
  call<T = unknown>(procedure: string, input?: unknown): Promise<{ status: number; data: T }>;
  /** `connections.types`. */
  types(): Promise<ConnectorTypeEntry[]>;
  /** `connections.create`; the id. Throws what the API refused. */
  create(input: ConnectionInput): Promise<string>;
  /** `connections.update` at the version the row has now, whatever it answers. */
  update(
    id: string,
    change: JsonObject,
  ): Promise<{ status: number; data: unknown; issues: { path: string; code: string }[] }>;
  /** `connections.oauth.start`. */
  startSignIn(id: string): Promise<StartedSignIn>;
  /** The finish on the workspace's host with the owner's session: `ok`, the code, or `http_<status>`. */
  finishSignIn(state: string, code: string): Promise<string>;
  /** A statement as the migrator in this tenant. */
  asMigrator(sql: string, params?: readonly unknown[]): Promise<Record<string, unknown>[]>;
  /** Changes columns of the connection's row as the migrator: the secret box stays as it was. */
  changeRow(
    id: string,
    change: { host?: string; settings?: JsonObject; connector?: string },
  ): Promise<void>;
  /** The connection's row of `tenant.integration_oauth`, or null. */
  oauthRow(id: string): Promise<Record<string, unknown> | null>;
}

const CORE_FEATURES = ['connectors.core', 'connectors.oauth', 'connectors.http'] as const;

/**
 * A new tenant with `connectors.core`, `connectors.oauth`, `connectors.http` and `features` on, and
 * its owner signed in, whose role may change connections. Two at once: `Promise.all([accountWorkspace(), accountWorkspace()])`.
 */
export async function accountWorkspace(
  options: { features?: readonly string[] } = {},
): Promise<AccountWorkspace> {
  const name = tag();
  const email = `owner${name}@example.test`;
  const tenant = await seedTenant({ subdomain: `acc${name}`, plan: `plan${name}`, users: [email] });
  const { tenantId, host } = tenant;
  const features = [...new Set([...CORE_FEATURES, ...(options.features ?? [])])];
  const db = getTenantDb(tenantId);
  const actor: Actor = {
    userId: tenant.users[email] ?? null,
    staffId: null,
    requestId: `req-${name}`,
  };
  // The one role of a configuration without a template: it may change connections and no more.
  const role = {
    id: newId(),
    kind: 'role',
    key: 'x_connections',
    rev: 1,
    body: {
      name: { en: 'Connections' },
      grants: { 'config.edit.workflows': true },
      rules: {},
    },
  } as ConfigObject;
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [role] },
  });
  await setUserRoles(db, actor, actor.userId as string, [role.id]);
  // Before the app is made: it keeps the features it read first.
  for (const feature of features) await grantTenantFeature(tenantId, feature);
  const app = testApp();
  const session = await signInAs(email, host);
  const client = app.as(session, host);

  const call = async <T>(procedure: string, input?: unknown) => {
    const { status, data } = await client.call(procedure, input);
    return { status, data: data as T };
  };
  /** The answer of a call that must succeed. */
  const must = async <T>(procedure: string, input?: unknown): Promise<T> => {
    const { status, data } = await call<T>(procedure, input);
    if (status !== 200) throw new Error(`${procedure}: ${status} ${JSON.stringify(data)}`);
    return data;
  };
  const asMigrator: AccountWorkspace['asMigrator'] = (sql, params = []) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(sql, [...params]);
      await c.query('commit');
      return rows as Record<string, unknown>[];
    });

  return {
    tenant,
    tenantId,
    host,
    db,
    actor,
    features,
    call,
    types: async () => (await must<{ types: ConnectorTypeEntry[] }>('connections.types')).types,
    async create({ connector, settings = {}, secrets = {}, id = newId() }) {
      const input = { id, key: `c_${tag()}`, name: 'Account', connector, settings, secrets };
      return (await must<{ id: string }>('connections.create', input)).id;
    },
    async update(id, change) {
      const row = await readConnection(db, id);
      if (row === null) throw new Error('update: no such connection');
      const input = { ...change, id, expectedVersion: row.version };
      const { status, data } = await call<{
        data?: { issues?: { path: string; code: string }[] };
      }>('connections.update', input);
      return { status, data, issues: data?.data?.issues ?? [] };
    },
    async startSignIn(connectionId) {
      const { url } = await must<{ url: string }>('connections.oauth.start', { connectionId });
      return { url, state: new URL(url).searchParams.get('state') ?? '' };
    },
    async finishSignIn(state, code) {
      const query = new URLSearchParams({ state, code });
      const res = await client.get(`${OAUTH_FINISH_PATH}?${query}`);
      const location = res.headers.get('location');
      if (location === null) return `http_${res.status}`;
      const outcome = new URL(location, `https://${host}`).searchParams;
      return outcome.get('oauth') === 'ok' ? 'ok' : (outcome.get('code') ?? 'no code');
    },
    asMigrator,
    async changeRow(id, change) {
      const settings = change.settings === undefined ? null : JSON.stringify(change.settings);
      const rows = await asMigrator(
        `update tenant.integration_connections
            set host = coalesce($3, host), settings = coalesce($4::jsonb, settings),
                connector = coalesce($5, connector)
          where tenant_id = $1::uuid and id = $2::uuid returning id`,
        [tenantId, id, change.host ?? null, settings, change.connector ?? null],
      );
      if (rows.length !== 1) throw new Error('changeRow: no such connection');
    },
    async oauthRow(id) {
      const rows = await asMigrator(
        `select * from tenant.integration_oauth
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [tenantId, id],
      );
      return rows[0] ?? null;
    },
  };
}

/** One entry of the staff list `connectorTypes.list`. */
export interface StaffTypeEntry extends JsonObject {
  key: string;
  operations: { key: string; labelKey: string }[];
}

/** `connectorTypes.list` as a member of staff. */
export async function staffConnectorTypes(): Promise<StaffTypeEntry[]> {
  const staff = adminTestApp({
    session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
  });
  const { status, data } = await staff.call('connectorTypes.list');
  if (status !== 200) throw new Error(`connectorTypes.list: ${status} ${JSON.stringify(data)}`);
  return (data as { types: StaffTypeEntry[] }).types;
}

// ---------- 7: names and settings ----------

export interface HostileName {
  /** The case that refuses it (`account-cases.ts`). */
  case: string;
  name: string;
  /** Only a closed list refuses it: as the name before a fixed ending it is a good one. */
  only?: 'choices';
}

/** Account names no connector may take. */
export const HOSTILE_NAMES: readonly HostileName[] = [
  ...[
    'evil.example',
    'acme.evil',
    '127.0.0.1',
    '.acme',
    '..',
    'acme..acme',
    'acme.sandbox.evil',
  ].map((name) => ({ case: 'H03', name })),
  ...['evil.example/', 'acme/x', '/acme', '//evil.example', 'acme\\x', '\\\\evil.example'].map(
    (name) => ({ case: 'H04', name }),
  ),
  ...[
    'x@evil',
    'x:y@evil.example',
    '@acme',
    'evil.example#',
    'acme#x',
    'evil.example?',
    'acme?x=1',
  ].map((name) => ({ case: 'H05', name })),
  ...['acme:8443', 'acme:443', 'evil.example:443', 'acme:', '[::1]', 'acme.', '2130706433.'].map(
    (name) => ({ case: 'H06', name }),
  ),
  ...['evil%2eexample', 'evil%2Eexample', 'acme%00', 'evil%2fx'].map((name) => ({
    case: 'H07',
    name,
  })),
  ...[
    'evil\uff0eexample',
    'evil\u3002example',
    'evil\uff61example',
    'ac\u00adme',
    'ac\u200bme',
  ].map((name) => ({ case: 'H07', name })),
  ...['xn--80ak6aa92e', 'XN--80AK6AA92E', '\u0430cme', 'acm\u00e9', '\uff41cme', '\u212aelvin'].map(
    (name) => ({ case: 'H08', name }),
  ),
  ...[
    'Acme',
    'ACME',
    ' acme',
    'acme ',
    'ac me',
    'acme\t',
    'acme\n',
    'acme\r\nhost: evil',
    'ac\u00a0me',
  ].map((name) => ({ case: 'H09', name })),
  ...['acme\u0000', 'ac\u007fme', 'ac_me', '{{secret:token}}', '-acme', 'acme-', '-'].map(
    (name) => ({ case: 'H09', name }),
  ),
  ...['', 'a'.repeat(64), 'a'.repeat(300)].map((name) => ({ case: 'H10', name })),
  { case: 'H11', name: 'constructor', only: 'choices' },
  ...['__proto__', 'toString', 'hasOwnProperty', '*', '{api}', '{oauth}', '$&'].map((name) => ({
    case: 'H11',
    name,
  })),
];

/** Account names a `label` connector takes; `--` inside a name passes (Salesforce). */
export const GOOD_NAMES: readonly string[] = [
  'a',
  '7',
  'acme',
  'acme-2',
  '0day',
  'acme--uat',
  'a'.repeat(63),
];

/** Parts of the random names: what a host, a URL or a placeholder is made of. */
const PIECES: readonly string[] = [
  ...['a', 'z', '0', '9', '-', '--', '.', '..', '/', '\\', '@', ':', '#', '?', '%', '%2e', '%2f'],
  ...['_', '*', ' ', '\t', '\n', '\r', '\u0000', '\u00ad', '\u200b', '\u3002', '\uff0e', '\u00e9'],
  ...[
    '\ud800',
    'A',
    'xn--',
    'evil',
    'example',
    'com',
    'localhost',
    '443',
    '{{secret:',
    '}}',
    '{api}',
  ],
];

export interface SettingsOptions {
  /** The setting that holds the name; default 'account'. */
  setting?: string;
  /** The values that are good for the connector; default `GOOD_NAMES`. */
  good?: readonly string[];
}

export interface GeneratedSettings {
  /**
   * `good`: a name of `good`. `hostile`: a name every connector refuses. `random`: anything else,
   * also a name only a closed list refuses (`HostileName.only`) and one that is good by chance.
   */
  kind: 'good' | 'hostile' | 'random';
  settings: JsonObject;
}

export interface SettingsRun {
  seed: number;
  all: readonly GeneratedSettings[];
  /** Runs the check on each in turn; its first error comes back with the seed, the place and the settings. */
  each(check: (one: GeneratedSettings, index: number) => unknown): Promise<void>;
}

/**
 * `n` settings made of a seed, the same ones every time: good names, `HOSTILE_NAMES`, names put
 * together at random, and now and then a value that is no text or no value at all.
 */
export function settingsFrom(seed: number, n: number, options: SettingsOptions = {}): SettingsRun {
  const setting = options.setting ?? 'account';
  const good = options.good ?? GOOD_NAMES;
  const next = random(seed);
  const name = () => Array.from({ length: int(next, 1, 8) }, () => pick(next, PIECES)).join('');
  const one = (): GeneratedSettings => {
    const roll = int(next, 0, 9);
    if (roll < 3) return { kind: 'good', settings: { [setting]: pick(next, good) } };
    if (roll < 6) {
      const { name: value, only } = pick(next, HOSTILE_NAMES);
      const kind = only === undefined ? 'hostile' : 'random';
      return { kind, settings: { [setting]: value } };
    }
    if (roll < 7) {
      // A hostile piece in a good name: what a check of the start or the end alone lets through.
      const base = pick(next, good);
      const at = int(next, 0, base.length);
      const value = `${base.slice(0, at)}${pick(next, PIECES)}${base.slice(at)}`;
      return { kind: 'random', settings: { [setting]: value } };
    }
    if (roll < 9) return { kind: 'random', settings: { [setting]: name() } };
    const odd = pick<JsonObject>(next, [
      {},
      { [setting]: null },
      { [setting]: int(next, 0, 2 ** 31) },
      { [setting]: true },
      { [setting]: [pick(next, good)] },
      { [setting]: { toString: pick(next, good) } },
    ]);
    return { kind: 'random', settings: odd };
  };
  const all = Array.from({ length: n }, one);
  return {
    seed,
    all,
    async each(check) {
      for (const [index, generated] of all.entries()) {
        try {
          await check(generated, index);
        } catch (cause) {
          const why = cause instanceof Error ? cause.message : String(cause);
          throw new Error(
            `settingsFrom(${seed}, ${n}) at ${index}, ${JSON.stringify(generated)}: ${why}`,
            { cause },
          );
        }
      }
    },
  };
}
