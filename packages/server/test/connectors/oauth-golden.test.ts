// The golden test of every sign-in (autobuild/SPEC.md Q41.401, step TADHS02): what the OAuth flow
// code did before the advertising sign-ins came is held byte for byte in `oauth-golden.json`. A
// later step may add connectors, dialects and optional members; for the connectors and the
// parameters here nothing may differ, so the JSON never changes.
//
// No connector of `main` had an `oauth` member when it was written (the section `registered` holds
// that, by key), so the sign-ins are fakes of `defineFakeOAuthConnector` with keys of this file.
// Clock, verifier, states, clients and vendor answers are constants of this file, none of them a
// real secret; the tenant's id and the hosts, which differ per run, are replaced by placeholders.
//
// The JSON was written by this test: `WRITE_GOLDEN=1 pnpm test <this file>`, only while there is
// no such file. Without the switch the test only compares, and a missing entry fails.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Actor, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { EgressPolicy, EgressRequest, EgressResponse } from '@erp/egress';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  authorizeUrl,
  type ConnectorDef,
  challengeOf,
  createConnection,
  getConnector,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthStateOwner,
  readTokenAnswer,
  revokeRequest,
  sealSecrets,
  stateHash,
  type TokenGrant,
  tokenRequest,
} from '../../src/connectors/index.ts';
import {
  finishOAuthFlow,
  type OAuthQuery,
  oauthForward,
  readOAuthQuery,
} from '../../src/connectors/oauth/callback.ts';
import { platformAppHost, resolveWorkspace } from '../../src/domain.ts';
import type { HostInfo } from '../../src/middleware/context.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FILE = fileURLToPath(new URL('./oauth-golden.json', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const WRITE = process.env.WRITE_GOLDEN === '1';

// ---------- the constants ----------

const NOW = new Date('2026-12-22T10:00:00.000Z');
const VERIFIER = 'golden-verifier.of_TADHS02~0123456789-abcdefghij';
const REDIRECT_URI = 'https://app.example.com/api/connections/oauth/callback';
/** Characters that RFC 6749 appendix B form-encodes, in every value a request carries. */
const CLIENT = { id: 'golden client:1', secret: 'golden+secret/of=this%file&é' };
const CODE = 'golden/code+with=odd&chars?é #1';
const CODE_2048 = 'k'.repeat(2048);
const CODE_2049 = 'k'.repeat(2049);
/** A fixed state per use: 43 base64url characters. */
const stateOf = (use: string) => createHash('sha256').update(`TADHS02 ${use}`).digest('base64url');
const STATE = stateOf('the state');

const HOST = 'id.tadhs02.example.test';
const FAKES: Record<string, ConnectorDef> = Object.fromEntries(
  [
    defineFakeOAuthConnector({
      key: 'tadhs02_code_basic',
      host: HOST,
      flow: 'code',
      clientAuth: 'basic',
      revoke: true,
      scopes: ['me.read', 'https://scopes.example.test/ads:write'],
      extraParams: { access_type: 'offline', prompt: 'consent & more' },
    }),
    defineFakeOAuthConnector({
      key: 'tadhs02_code_body',
      host: HOST,
      flow: 'code',
      clientAuth: 'body',
      scopes: ['me.read', 'me.write'],
    }),
    defineFakeOAuthConnector({
      key: 'tadhs02_code_body_full',
      host: HOST,
      flow: 'code',
      clientAuth: 'body',
      revoke: true,
      extraParams: { audience: 'https://api.example.test/' },
    }),
    // `clientAuth` left out is `basic`; no scope, no extra parameter, no revoke.
    defineFakeOAuthConnector({
      key: 'tadhs02_code_plain',
      host: HOST,
      flow: 'code',
      scopes: [],
    }),
    defineFakeOAuthConnector({
      key: 'tadhs02_cc_basic',
      host: HOST,
      flow: 'client_credentials',
      clientAuth: 'basic',
      scopes: ['me.read', 'me.write'],
    }),
    defineFakeOAuthConnector({
      key: 'tadhs02_cc_body',
      host: HOST,
      flow: 'client_credentials',
      clientAuth: 'body',
      revoke: true,
      scopes: [],
    }),
  ].map((def) => [def.key, def]),
);
const fakeOf = (key: string): ConnectorDef => FAKES[key] as ConnectorDef;

/** The connectors of `main` when the JSON was written; none had an `oauth` member. */
const REGISTERED = ['calendly', 'http', 'slack'];

// ---------- the JSON ----------

type Golden = Record<string, Record<string, unknown>>;
const written: Golden = {};
const golden: Golden = WRITE ? {} : (JSON.parse(readFileSync(FILE, 'utf8')) as Golden);

/** What differs per run, and its placeholder; the longer text first. */
const placeholders: [text: string, placeholder: string][] = [
  [CODE_2049, '{code of 2049 characters}'],
  [CODE_2048, '{code of 2048 characters}'],
];

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, member]) => [name, sorted(member)]),
  );
};

/** Compares a value with its entry of the JSON (or keeps it for the writing). */
function check(section: string, name: string, actual: unknown): void {
  let text = JSON.stringify(actual);
  for (const [found, placeholder] of placeholders) text = text.replaceAll(found, placeholder);
  const value: unknown = JSON.parse(text);
  if (WRITE) {
    written[section] = { ...written[section], [name]: value };
    return;
  }
  const entries = golden[section] ?? {};
  expect(Object.hasOwn(entries, name), `oauth-golden.json has no ${section} / ${name}`).toBe(true);
  expect(value).toStrictEqual(entries[name]);
}

/**
 * A request for the gate, whole: the headers in their order, and the body's bytes as the one text
 * that encodes to them (bytes that are no UTF-8 throw, a byte order mark is kept).
 */
function requestShape(request: EgressRequest, policy: EgressPolicy) {
  const { headers, body, ...rest } = request;
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : (body ?? new Uint8Array());
  return {
    request: {
      ...rest,
      headers: Object.entries(headers ?? {}),
      body: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
    },
    policy,
  };
}

/** The value, or the kind of error for a call the flow code refuses. */
function outcomeOf<T>(run: () => T): T | { throws: string } {
  try {
    return run();
  } catch (error) {
    return { throws: (error as Error).name };
  }
}

// ---------- the answers of a token endpoint ----------

const answer = (status: number, body: unknown): EgressResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'),
  address: '203.0.113.1',
  ms: 1,
  call: { method: 'POST', host: HOST, path: '/token' },
});

const A = { access_token: 'golden-access', token_type: 'Bearer' };
const R = { ...A, refresh_token: 'golden-refresh' };
const TOKEN_ANSWERS: Record<string, EgressResponse> = {
  'valid with a refresh token': answer(200, { ...R, expires_in: 3600, scope: 'me.read me.write' }),
  'valid without a refresh token': answer(200, { ...A, expires_in: 3600 }),
  'valid with status 201': answer(201, { ...R, expires_in: 3600 }),
  'valid with unknown members': answer(200, { ...R, expires_in: 3600, code: 0, data: { x: 1 } }),
  'no token_type': answer(200, { access_token: 'golden-access', expires_in: 60 }),
  'token_type in lower case': answer(200, { ...A, token_type: 'bearer', expires_in: 60 }),
  'token_type of another kind': answer(200, { ...A, token_type: 'mac', expires_in: 60 }),
  'expires_in as text': answer(200, { ...R, expires_in: '5184000' }),
  'expires_in missing with a refresh token': answer(200, R),
  'expires_in missing without a refresh token': answer(200, A),
  'expires_in null': answer(200, { ...R, expires_in: null }),
  'expires_in zero': answer(200, { ...R, expires_in: 0 }),
  'expires_in negative': answer(200, { ...R, expires_in: -1 }),
  'expires_in with a fraction': answer(200, { ...R, expires_in: 1.5 }),
  'expires_in as other text': answer(200, { ...R, expires_in: '1h' }),
  'expires_in too large': answer(200, { ...R, expires_in: 2_147_483_648 }),
  'scope with commas': answer(200, { ...A, scope: 'ads_read,ads_management' }),
  'scope with commas and spaces': answer(200, { ...A, scope: 'ads_read, ads_management' }),
  'scope empty': answer(200, { ...A, scope: '' }),
  'scope as a list': answer(200, { ...A, scope: ['me.read'] }),
  'scope with a quote': answer(200, { ...A, scope: 'me"read' }),
  'no access token': answer(200, { token_type: 'Bearer', expires_in: 3600 }),
  'access token empty': answer(200, { ...A, access_token: '' }),
  'access token with a control character': answer(200, { ...A, access_token: 'a\u0007b' }),
  'refresh token not text': answer(200, { ...A, refresh_token: 7 }),
  'tokens with status 400': answer(400, R),
  'error with status 200': answer(200, { error: 'invalid_grant', error_description: 'gone' }),
  'error with status 400': answer(400, { error: 'invalid_grant', error_description: 'gone' }),
  'error that is no plain code': answer(400, { error: 'Bad Code!' }),
  'error that is an object': answer(400, { error: { message: 'no', code: 190 } }),
  'error beside tokens': answer(200, { ...R, error: 'invalid_scope' }),
  'no JSON': answer(200, '<html>no</html>'),
  'no JSON with status 502': answer(502, 'bad gateway'),
  'empty body': answer(200, ''),
  'a JSON list': answer(200, [R]),
  'tokens inside data with code 0': answer(200, { code: 0, data: { access_token: 'x' } }),
};

// ---------- the parameters of both hops ----------

type Params = [name: string, value: string][];
const QUERIES: Record<string, (state: string) => Params> = {
  valid: (s) => [
    ['state', s],
    ['code', CODE],
  ],
  'valid with other parameters': (s) => [
    ['iss', 'https://id.example.test'],
    ['code', CODE],
    ['scope', 'me.read'],
    ['scope', 'me.write'],
    ['state', s],
  ],
  'no code': (s) => [['state', s]],
  'an empty code': (s) => [
    ['state', s],
    ['code', ''],
  ],
  'two codes': (s) => [
    ['state', s],
    ['code', CODE],
    ['code', 'golden-code-2'],
  ],
  'no state': () => [['code', CODE]],
  'two states': (s) => [
    ['state', s],
    ['state', s],
    ['code', CODE],
  ],
  'a state of another shape': (s) => [
    ['state', s.slice(0, 42)],
    ['code', CODE],
  ],
  'an unknown state': () => [
    ['state', stateOf('never stored')],
    ['code', CODE],
  ],
  error: (s) => [
    ['state', s],
    ['error', 'access_denied'],
    ['error_description', 'The person said no'],
  ],
  'an error as the callback forwards it': (s) => [
    ['state', s],
    ['error', 'oauth_access_denied'],
  ],
  'an error that is no plain code': (s) => [
    ['state', s],
    ['error', 'The person said <no>'],
  ],
  'two errors': (s) => [
    ['state', s],
    ['error', 'access_denied'],
    ['error', 'server_error'],
  ],
  'code and error': (s) => [
    ['state', s],
    ['code', CODE],
    ['error', 'access_denied'],
  ],
  'a code of 2048 characters': (s) => [
    ['state', s],
    ['code', CODE_2048],
  ],
  'a code of 2049 characters': (s) => [
    ['state', s],
    ['code', CODE_2049],
  ],
  'a code with a control character': (s) => [
    ['state', s],
    ['code', 'golden\u0007code'],
  ],
  'code and auth_code': (s) => [
    ['state', s],
    ['code', CODE],
    ['auth_code', 'golden-auth-code'],
  ],
  'auth_code before code': (s) => [
    ['auth_code', 'golden-auth-code'],
    ['code', CODE],
    ['state', s],
  ],
  'code and two auth_code': (s) => [
    ['state', s],
    ['code', CODE],
    ['auth_code', 'golden-auth-code'],
    ['auth_code', 'golden-auth-code-2'],
  ],
  'auth_code alone': (s) => [
    ['state', s],
    ['auth_code', 'golden-auth-code'],
  ],
  'two auth_code alone': (s) => [
    ['state', s],
    ['auth_code', 'golden-auth-code'],
    ['auth_code', 'golden-auth-code-2'],
  ],
  'auth_code and error': (s) => [
    ['state', s],
    ['auth_code', 'golden-auth-code'],
    ['error', 'access_denied'],
  ],
};
const queryNames = Object.keys(QUERIES);
const paramsOf = (name: string, state: string) =>
  new URLSearchParams((QUERIES[name] as (state: string) => Params)(state)).toString();

/** The members of today, by name: a later step may add one without a difference here. */
const querySeen = (q: OAuthQuery | null) =>
  q === null ? null : { state: q.state, code: q.code, error: q.error };

// ---------- the database side: a workspace, a connection per code connector, the gate ----------

let ws: Workspace;
let appHost: string;
let host: HostInfo;
let otherHost: HostInfo;
const connections: Record<string, string> = {};
/** What the gate answers now, and the requests it saw. */
let vendorAnswer: EgressResponse;
const sent: ReturnType<typeof requestShape>[] = [];

async function hostInfo(hostname: string): Promise<HostInfo> {
  const ref = await resolveWorkspace(hostname);
  if (ref === null) throw new Error(`no workspace at ${hostname}`);
  const { tenantId: id, name, databaseId, region, branding } = ref;
  const subdomain = hostname.split('.')[0] as string;
  return {
    hostname,
    scope: 'tenant',
    tenant: { id, name, subdomain, host: hostname, databaseId, region, branding },
    workspace: false,
  };
}

beforeAll(async () => {
  for (const def of Object.values(FAKES)) {
    vi.stubEnv(def.oauth?.clientIdEnv ?? '', CLIENT.id);
    vi.stubEnv(def.oauth?.clientSecretEnv ?? '', CLIENT.secret);
  }
  setEgressForTests({
    check: () => ({ ok: true, host: HOST }),
    request: async (request, policy) => {
      sent.push(requestShape(request, policy));
      return vendorAnswer;
    },
  });
  appHost = platformAppHost();
  ws = await crmWorkspace();
  const other = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'connectors.core': true, 'connectors.oauth': true });
  host = await hostInfo(ws.host);
  otherHost = await hostInfo(other.host);
  placeholders.push(
    [other.host, '{other-tenant-host}'],
    [ws.host, '{tenant-host}'],
    [appHost, '{app-host}'],
    [ws.tenantId, '{tenant-id}'],
  );
  const actor: Actor = {
    userId: ws.members.admin.userId,
    staffId: null,
    requestId: 'tadhs02-golden',
  };
  for (const key of Object.keys(FAKES)) {
    const id = newId();
    await createConnection(
      ws.db,
      actor,
      { id, key, name: 'Golden sign-in', connector: key, settings: {} },
      { features: ['connectors.oauth'] },
    );
    connections[key] = id;
  }
}, 120_000);

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  if (!WRITE) return;
  // `wx`: a file that is there is never written over.
  writeFileSync(FILE, JSON.stringify(sorted(written)), { flag: 'wx' });
  execFileSync('node_modules/.bin/biome', ['format', '--write', FILE], { cwd: ROOT });
});

const deleteState = (hash: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.oauth_states where state_hash = $1', [hash]),
  );

interface StateOptions {
  connector?: string;
  /** The members of the sealed box, besides the verifier. */
  box?: Record<string, string>;
}

/** Runs with the state's row stored; the row is deleted by its hash before and after. */
async function withState<T>(
  state: string,
  run: () => Promise<T>,
  { connector = 'tadhs02_code_basic', box }: StateOptions = {},
): Promise<T & { stateLeft: boolean }> {
  const hash = stateHash(state);
  await deleteState(hash);
  try {
    const sealed = sealSecrets(ws.tenantId, oauthStateOwner(hash), {
      verifier: VERIFIER,
      ...(box ?? { userId: ws.members.admin.userId, host: ws.host }),
    });
    await platformApi().oauth_state_put(
      hash,
      ws.tenantId,
      connections[connector] as string,
      sealed,
    );
    const result = await run();
    const stateLeft = (await platformApi().oauth_state_peek(hash)) !== null;
    return { ...result, stateLeft };
  } finally {
    await deleteState(hash);
  }
}

/** Hop 1 as its route calls it. */
async function forward(params: string) {
  const query = readOAuthQuery(`https://${appHost}${OAUTH_CALLBACK_PATH}?${params}`);
  return query === null ? 'no query' : await oauthForward(query);
}

/** Hop 2 as its route calls it: the outcome and what the gate saw. */
async function finish(
  params: string,
  {
    at = host,
    cookie = ws.members.admin.session.cookie,
    vendor = TOKEN_ANSWERS['valid with a refresh token'] as EgressResponse,
  }: { at?: HostInfo; cookie?: string; vendor?: EgressResponse } = {},
) {
  const url = `https://${at.hostname}${OAUTH_FINISH_PATH}?${params}`;
  const query = readOAuthQuery(url);
  if (query === null) return { outcome: 'no query', sent: [] };
  vendorAnswer = vendor;
  sent.length = 0;
  const outcome = await finishOAuthFlow({
    request: new Request(url, { headers: cookie === '' ? {} : { cookie } }),
    host: at,
    requestId: 'tadhs02-golden',
    query,
  });
  return { outcome, sent: [...sent] };
}

// ---------- the cases that are not a query ----------

const FORWARDS: Record<string, () => Promise<unknown>> = {
  'no host in the box': async () => {
    const state = stateOf('forward without a host');
    const box = { userId: ws.members.admin.userId };
    return withState(state, async () => ({ to: await forward(paramsOf('valid', state)) }), { box });
  },
  "another tenant's host in the box": async () => {
    const state = stateOf('forward to a foreign host');
    const box = { userId: ws.members.admin.userId, host: otherHost.hostname };
    return withState(state, async () => ({ to: await forward(paramsOf('valid', state)) }), { box });
  },
  'a state of another shape given directly': async () => ({
    to: await oauthForward({ state: STATE.slice(0, 42), code: CODE }),
  }),
  'repeated, and once more after the finish': async () => {
    const state = stateOf('forward repeated');
    const params = paramsOf('valid', state);
    return withState(state, async () => {
      const before = [await forward(params), await forward(params)];
      const { outcome } = await finish(params);
      return { before, outcome, after: await forward(params) };
    });
  },
};

const finishCase = (
  use: string,
  options: () => Parameters<typeof finish>[1] = () => ({}),
  connector?: string,
) => {
  const state = stateOf(`finish ${use}`);
  return withState(state, () => finish(paramsOf('valid', state), options()), { connector });
};
const FINISHES: Record<string, () => Promise<unknown>> = {
  repeated: async () => {
    const state = stateOf('finish repeated');
    const params = paramsOf('valid', state);
    return withState(state, async () => ({
      first: await finish(params),
      second: await finish(params),
    }));
  },
  'a state of another shape given directly': async () => ({
    outcome: await finishOAuthFlow({
      request: new Request(`https://${ws.host}${OAUTH_FINISH_PATH}`),
      host,
      requestId: 'tadhs02-golden',
      query: { state: STATE.slice(0, 42), code: CODE },
    }),
  }),
  "on another tenant's host": () => finishCase('other host', () => ({ at: otherHost })),
  'without a session': () => finishCase('no session', () => ({ cookie: '' })),
  'as another member': () =>
    finishCase('other member', () => ({ cookie: ws.members.sales.session.cookie })),
  ...Object.fromEntries(
    Object.keys(FAKES).map((key) => [
      `the connector ${key}`,
      () => finishCase(`with ${key}`, undefined, key),
    ]),
  ),
  ...Object.fromEntries(
    [
      'error with status 200',
      'error with status 400',
      'no JSON',
      'scope with commas',
      'tokens inside data with code 0',
    ].map((name) => [
      `the vendor answers: ${name}`,
      () => finishCase(`vendor ${name}`, () => ({ vendor: TOKEN_ANSWERS[name] })),
    ]),
  ),
};

// ---------- the tests ----------

/** Every entry the JSON must hold: no more and no fewer. */
const SECTIONS: Record<string, string[]> = {
  registered: REGISTERED,
  connectors: Object.keys(FAKES),
  readTokenAnswer: Object.keys(TOKEN_ANSWERS),
  readOAuthQuery: [...queryNames, 'no URL'],
  oauthForward: [...queryNames, ...Object.keys(FORWARDS)],
  finishOAuthFlow: [...queryNames, ...Object.keys(FINISHES)],
  bothHops: queryNames,
};

describe('oauth-golden.json', () => {
  it('holds exactly the entries this test compares, and is not being written over', () => {
    if (WRITE) {
      expect(existsSync(FILE), 'the golden values never change: the file exists').toBe(false);
      return;
    }
    const names = (sections: Record<string, string[]>) =>
      Object.fromEntries(Object.entries(sections).map(([s, list]) => [s, [...list].sort()]));
    const held = Object.entries(golden).map(([s, entries]) => [s, Object.keys(entries)]);
    expect(names(Object.fromEntries(held))).toEqual(names(SECTIONS));
  });
});

describe('the connectors of main', () => {
  // By the keys of the JSON, never `connectorTypes()`: later connectors may have a sign-in.
  it.each(WRITE ? REGISTERED : Object.keys(golden.registered ?? {}))('%s has no oauth', (key) => {
    const def = getConnector(key);
    expect(def, key).toBeDefined();
    check('registered', key, { oauth: def?.oauth ?? null });
  });
});

describe('the requests of a sign-in', () => {
  it.each(Object.keys(FAKES))('%s: authorize URL, token, refresh and revoke requests', (key) => {
    const def = fakeOf(key);
    const token = (grant: TokenGrant) =>
      outcomeOf(() => {
        const { request, secrets, policy, ...rest } = tokenRequest(def, CLIENT, grant);
        return { ...requestShape(request, policy), secrets, ...rest };
      });
    const revoke = (value: string, hint: 'access_token' | 'refresh_token') =>
      outcomeOf(() => {
        const { request, secrets, policy, ...rest } = revokeRequest(def, CLIENT, value, hint);
        return { ...requestShape(request, policy), secrets, ...rest };
      });
    check('connectors', key, {
      authorizeUrl: outcomeOf(() =>
        authorizeUrl(def, {
          clientId: CLIENT.id,
          redirectUri: REDIRECT_URI,
          state: STATE,
          challenge: challengeOf(VERIFIER),
        }),
      ),
      authorizationCode: token({
        type: 'authorization_code',
        code: CODE,
        verifier: VERIFIER,
        redirectUri: REDIRECT_URI,
      }),
      refreshToken: token({ type: 'refresh_token', refreshToken: 'golden/refresh+1=é' }),
      clientCredentials: token({ type: 'client_credentials' }),
      revokeAccessToken: revoke('golden/access+1=é', 'access_token'),
      revokeRefreshToken: revoke('golden/refresh+1=é', 'refresh_token'),
    });
  });
});

describe('readTokenAnswer', () => {
  it.each(Object.keys(TOKEN_ANSWERS))('%s', (name) => {
    const res = TOKEN_ANSWERS[name] as EgressResponse;
    check('readTokenAnswer', name, readTokenAnswer(res, NOW, ['asked.one', 'asked.two']));
  });
});

describe('readOAuthQuery', () => {
  it.each(queryNames)('%s', (name) => {
    const url = `https://app.example.com${OAUTH_CALLBACK_PATH}?${paramsOf(name, STATE)}`;
    check('readOAuthQuery', name, querySeen(readOAuthQuery(url)));
  });
  it('no URL', () => {
    check('readOAuthQuery', 'no URL', querySeen(readOAuthQuery(`state=${STATE}`)));
  });
});

describe('oauthForward', () => {
  it.each(queryNames)('%s', async (name) => {
    const state = stateOf(`forward ${name}`);
    const result = await withState(state, async () => ({
      to: await forward(paramsOf(name, state)),
    }));
    check('oauthForward', name, result);
  });
  it.each(Object.keys(FORWARDS))('%s', async (name) => {
    check('oauthForward', name, await FORWARDS[name]?.());
  });
});

describe('finishOAuthFlow', () => {
  it.each(queryNames)('%s', async (name) => {
    const state = stateOf(`finish query ${name}`);
    check('finishOAuthFlow', name, await withState(state, () => finish(paramsOf(name, state))));
  });
  it.each(Object.keys(FINISHES))('%s', async (name) => {
    check('finishOAuthFlow', name, await FINISHES[name]?.());
  });
});

describe('both hops, the finish with what the callback forwarded', () => {
  it.each(queryNames)('%s', async (name) => {
    const state = stateOf(`both hops ${name}`);
    const result = await withState(state, async () => {
      const to = await forward(paramsOf(name, state));
      if (to === null || to === 'no query') return { to };
      return { to, ...(await finish(new URL(to).search.slice(1))) };
    });
    check('bothHops', name, result);
  });
});
