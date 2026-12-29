// Signing in to Airtable, refreshing, the switches, the tenants and the direct call, attacked
// (TIMPVAS04a): with the real definition of `airtable_signin`, the procedures a settings page calls,
// the real gate and a made-up Airtable. The letters A1 to A4, H10 to H15 and G1 to G6 are the rows of
// the step's report. What the connector asks for and gives back is airtable-connector.test.ts, what
// every OAuth connection does is test/connectors/oauth*.test.ts.
//
// A test whose name begins `known gap:` pins a fault that is not repaired here. It asserts the faulty
// end and is alone in it: when it turns red the gap is closed, and it is to be turned round.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { ConfigObject, Json, JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { type Egress, EgressError } from '@erp/egress';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorCallInput,
  type ConnectorDef,
  callConnector,
  createConnection,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  openSecrets,
  readConnection,
  readOAuthStatus,
  removeConnection,
  storeTokens,
  updateConnection,
} from '../../../src/connectors/index.ts';
import { refreshConnection } from '../../../src/connectors/oauth/refresh.ts';
import {
  AIRTABLE_HOST,
  airtableSignin,
  airtable as airtableToken,
} from '../../../src/connectors/types/airtable.ts';
import { connectorRows } from '../../../src/datasources/rows.ts';
import { platformAppHost } from '../../../src/domain.ts';
import { definitionIssues } from '../../../src/import-schedules/definition.ts';
import { airtable as source } from '../../../src/intake/sources/airtable.ts';
import {
  askSource,
  type OpenSource,
  openSource,
  type ReadState,
  readPage,
  readSlice,
  type SliceOptions,
} from '../../../src/intake/sources/index.ts';
import { refreshOAuthConnections } from '../../../src/jobs/connections-oauth-refresh.ts';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../../src/testing.ts';
import { startRun } from '../../../src/workflows/runs.ts';
import { setStepRuntime } from '../../../src/workflows/testing.ts';
import { type FakeVendor, startFakeVendor } from '../../connectors/oauth-fake.ts';
import {
  AIRTABLE,
  AIRTABLE_TOKEN,
  type AirtableWorld,
  airtableWorld,
  FIELD,
} from './fakes/airtable.ts';
import { kitClock, textOf } from './kit.ts';

const { BOAT_YARD, CLUBHOUSE, BOATS, MEMBERS } = AIRTABLE;
const A_OBJECT = `${BOAT_YARD}:${BOATS}`;
const B_OBJECT = `${CLUBHOUSE}:${MEMBERS}`;
const PAGE_INPUT = { base: BOAT_YARD, table: BOATS, size: 100 };
const SCOPES = ['data.records:read', 'schema.bases:read'];
const SOURCE_KEY = 'intake.airtable';
const TOKEN_KEY = 'intake.airtable_token';
/** Every key both entries need. */
const KEYS = ['connectors.core', 'connectors.oauth', SOURCE_KEY, TOKEN_KEY];
const TOKEN_URL = 'https://airtable.com/oauth2/v1/token';
const B_TOKEN = 'patPlantedToken02.planted-77aa01b2c3d4e5f6';

type EntryKey = 'airtable_signin' | 'airtable';
const ENTRIES: readonly EntryKey[] = ['airtable_signin', 'airtable'];
const DEFS: Readonly<Record<EntryKey, ConnectorDef>> = {
  airtable_signin: airtableSignin,
  airtable: airtableToken,
};
/** One good input of every operation. */
const ALL: readonly [operation: string, input: JsonObject][] = [
  ['import_account', {}],
  ['import_bases', {}],
  ['import_tables', { base: BOAT_YARD }],
  ['import_page', PAGE_INPUT],
  ['current_user', {}],
];

// ---------- the made-up Airtable ----------

/** Somebody's account at the vendor: a world of its own, and what of its answers is different. */
interface Account {
  world: AirtableWorld;
  id: string;
  pasted: string;
  /** A base this person was never shown. */
  without?: string;
}
let vendor: FakeVendor;
let accounts: { a: Account; b: Account };
/** Whose a token is; every other token is the first account's. */
let owners: Map<string, Account>;
/** Answers a request for data in place of the vendor. */
let fault: ((req: RecordedRequest) => TestReply | null) | null;
/** Answers a request for tokens in place of the vendor. */
let tokenFault: (() => TestReply) | null;

const JSON_TYPE = { 'content-type': 'application/json' };
const raw =
  (body: string, status = 200) =>
  (): TestReply => ({ status, headers: JSON_TYPE, body });
const says = (body: Json, status = 200) => raw(JSON.stringify(body), status);

function dataOf(req: RecordedRequest): TestReply {
  const replaced = fault?.(req) ?? null;
  if (replaced !== null) return replaced;
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
  const account = owners.get(token) ?? accounts.a;
  const good = new Set([...vendor.live.access, accounts.a.pasted, accounts.b.pasted]);
  const reply = account.world.answer(req, good) as TestReply;
  if (!('body' in reply) || reply.status !== 200) return reply;
  const body = JSON.parse(String(reply.body)) as JsonObject;
  if (req.path === '/v0/meta/whoami') body.id = account.id;
  if (req.path === '/v0/meta/bases') {
    body.bases = (body.bases as JsonObject[]).filter((base) => base.id !== account.without);
  }
  return { ...reply, body: JSON.stringify(body) };
}

/** What Airtable's list of rights of a sign-in says, whatever the sign-in gave. */
const withScopes = (scopes: Json) => (req: RecordedRequest) =>
  req.path === '/v0/meta/whoami' ? says({ id: accounts.a.id, scopes })() : null;

const isToken = (req: RecordedRequest) => req.headers.host === 'airtable.com';
const tokenPosts = () => vendor.requests.filter(isToken);
const dataGets = () => vendor.requests.filter((req) => !isToken(req));
const paths = () => dataGets().map((req) => req.path);
/** The one refresh or access token of a request. */
const refreshSent = (req?: RecordedRequest) =>
  new URLSearchParams(req?.body ?? '').get('refresh_token');
const bearerOf = (req?: RecordedRequest) => req?.headers.authorization?.replace('Bearer ', '');
const clearRequests = () => {
  vendor.requests.length = 0;
};
/** The newest token the vendor gave. */
const newest = (kind: 'access' | 'refresh'): string => {
  const token = [...vendor.live[kind]].at(-1);
  if (token === undefined) throw new Error(`the vendor gave no ${kind} token`);
  return token;
};
/** Ends tokens at the vendor. The fake lets an old access token live, which Airtable does not. */
const ends = (kind: 'access' | 'refresh', token: string) =>
  (vendor.live[kind] as Set<string>).delete(token);

// ---------- the two workspaces ----------

interface Place {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** Who may keep the connections. */
  actor: Actor;
  session: TestSession;
  /** A member without any right. */
  colleague: string;
  account: 'a' | 'b';
}
let a: Place;
let b: Place;

const tail = () => newId().replaceAll('-', '').slice(-12);

async function workspace(account: 'a' | 'b', extra: ConfigObject[] = []): Promise<Place> {
  const name = tail();
  const [email, other] = [`keeper${name}@example.test`, `other${name}@example.test`] as const;
  const { tenantId, host, users } = await seedTenant({
    subdomain: `ah${name}`,
    plan: `ah${name}`,
    users: [email, other],
  });
  for (const key of [...KEYS, 'workflows.core', 'workflows.connectors']) {
    await grantTenantFeature(tenantId, key);
  }
  const db = getTenantDb(tenantId);
  const session = await signInAs(email, host);
  const actor: Actor = { userId: session.userId, staffId: null, requestId: 'timpvas04a' };
  const role = {
    id: newId(),
    kind: 'role',
    key: 'x_connects',
    rev: 1,
    body: { name: { en: 'Connects' }, grants: { 'config.edit.workflows': true }, rules: {} },
  } as ConfigObject;
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [role, ...extra] },
  });
  await setUserRoles(db, actor, session.userId, [role.id]);
  return { tenantId, host, db, actor, session, colleague: users[other] as string, account };
}

/** Rows of a workspace, read past the application. */
function rowsOf(p: Place, sql: string, params: unknown[] = []): Promise<JsonObject[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [p.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as JsonObject[];
  });
}
const callRecords = (p: Place) =>
  rowsOf(p, 'select * from tenant.connector_calls where tenant_id = $1::uuid', [p.tenantId]);

const setFeature = (p: Place, key: string, on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set features = features || jsonb_build_object($2::text, $3::boolean)
        where tenant_id = $1::uuid`,
      [p.tenantId, key, on],
    ),
  );

/** The person who keeps the connections; a new app, since one remembers the features for 30 s. */
const keeper = (p: Place) => testApp().as(p.session, p.host);

/** The answer of `connections.test`, the button of the settings page. */
const tested = async (p: Place, id: string) =>
  (await keeper(p).call('connections.test', { id })).data as JsonObject;

// ---------- signing in ----------

async function make(p: Place, key: EntryKey, id = newId()): Promise<string> {
  const { db, actor } = p;
  const secrets: Record<string, string> =
    key === 'airtable' ? { token: accounts[p.account].pasted } : {};
  const input = { id, key: `c_${tail()}`, name: 'Airtable', connector: key, settings: {}, secrets };
  await createConnection(db, actor, input, { features: KEYS });
  return id;
}

/** The start on the settings page: what the browser takes to Airtable. */
async function start(p: Place, id: string): Promise<{ state: string; challenge: string }> {
  const started = await keeper(p).call('connections.oauth.start', { connectionId: id });
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  const { searchParams } = new URL((started.data as { url: string }).url);
  return {
    state: searchParams.get('state') ?? '',
    challenge: searchParams.get('code_challenge') ?? '',
  };
}
const forward = (state: string, code: string) =>
  testApp()
    .as(null, platformAppHost())
    .get(`${OAUTH_CALLBACK_PATH}?${new URLSearchParams({ state, code })}`);
const finish = (p: Place, state: string, code: string) =>
  keeper(p).get(`${OAUTH_FINISH_PATH}?${new URLSearchParams({ state, code })}`);

const DONE = '/settings/connections?oauth=ok';
/** The whole way there and back; where the browser ends. `as` is who signs in at Airtable. */
async function goAndReturn(p: Place, id: string, as = accounts[p.account]): Promise<string | null> {
  const { state, challenge } = await start(p, id);
  const code = vendor.issueCode(challenge);
  const hop = await forward(state, code);
  const { search } = new URL(hop.headers.get('location') ?? '');
  const before = vendor.live.access.size;
  const done = await keeper(p).get(`${OAUTH_FINISH_PATH}${search}`);
  if (vendor.live.access.size > before) owners.set(newest('access'), as);
  return done.headers.get('location');
}
/** A sign-in that must work, and forgets the requests of it. */
async function signIn(p: Place, id: string, as = accounts[p.account]): Promise<string> {
  expect(await goAndReturn(p, id, as)).toBe(DONE);
  clearRequests();
  return id;
}
const signedIn = async (p: Place) => signIn(p, await make(p, 'airtable_signin'));
/** A connection of this entry that works. */
const connected = (p: Place, key: EntryKey) => (key === 'airtable' ? make(p, key) : signedIn(p));

// ---------- calling and reading ----------

const call = (
  p: Place,
  connectionId: string,
  operation = 'import_account',
  input: JsonObject = {},
  more: Partial<ConnectorCallInput> = {},
) =>
  callConnector(p.db, p.actor, {
    connectionId,
    operation,
    input,
    source: 'import',
    features: KEYS,
    ...more,
  });

const opening = (p: Place, connectionId: string, features: readonly string[] = KEYS) =>
  openSource(p.db, p.actor, { connectionId, source, features });
async function opened(p: Place, id: string, features = KEYS): Promise<OpenSource> {
  const open = await opening(p, id, features);
  if (!open.ok) throw new Error(`openSource answers ${open.code}`);
  return open.value;
}
/** Whose account the source says it is, or its code. */
async function account(open: OpenSource): Promise<string | null> {
  const got = await askSource(open, 'account', {});
  return got.ok ? got.value.id : got.code;
}
const query = (object: string, cursor: string | null = null, size = 100) => ({
  object,
  fields: [],
  params: {},
  since: null,
  cursor,
  size,
});
const slice = (
  open: OpenSource,
  state: ReadState | null,
  onPage: SliceOptions['onPage'] = async () => {},
  object = A_OBJECT,
) =>
  readSlice(
    open,
    { object, fields: [], params: {}, since: null, state },
    // A later slice begins after the pause the one before it left.
    { clock: kitClock(Date.now() + (state === null ? 0 : 1_000)), onPage },
  );

// ---------- the workflows of H15 ----------

const WF = { small: newId(), full: newId() };
const WF_CONNECTION = newId();
/** A button without a record, whose one step asks for a page of a connection. */
const workflow = (id: string, size: number): ConfigObject => {
  const step = newId();
  return {
    id,
    kind: 'workflow',
    key: `x_wf_page_${size}`,
    rev: 1,
    body: {
      name: { en: 'Take a page' },
      enabled: true,
      start: step,
      trigger: { kind: 'button' },
      runAs: { kind: 'trigger' },
      steps: [
        {
          id: step,
          type: 'callConnector',
          connectionId: WF_CONNECTION,
          operation: 'import_page',
          input: {
            base: { en: BOAT_YARD },
            table: { en: BOATS },
            size: { formula: String(size) },
          },
          outputs: [],
          saveAs: 'page',
        },
      ],
    },
  } as unknown as ConfigObject;
};

beforeAll(async () => {
  vendor = await startFakeVendor({
    host: 'airtable.com',
    hosts: [AIRTABLE_HOST],
    tokenUrl: TOKEN_URL,
    redirectUri: oauthRedirectUri() as string,
    other: dataOf,
    // Without an answer from here the fake gives its own.
    tokenEndpoint: () => tokenFault?.() as TestReply,
  });
  a = await workspace('a', [workflow(WF.small, 3), workflow(WF.full, 100)]);
  b = await workspace('b');
}, 120_000);

beforeEach(() => {
  vendor.reset();
  vendor.stubClientEnv(airtableSignin);
  setEgressForTests(vendor.gate);
  fault = null;
  tokenFault = null;
  owners = new Map();
  accounts = {
    a: { world: airtableWorld(), id: 'usrAccountOfA0001', pasted: AIRTABLE_TOKEN },
    b: {
      // The base of the first account is nowhere in it: not listed, and refused when asked for.
      world: airtableWorld({ hiddenBase: BOAT_YARD, basesPerPage: 3 }),
      id: 'usrAccountOfB0001',
      pasted: B_TOKEN,
      without: BOAT_YARD,
    },
  };
  owners.set(B_TOKEN, accounts.b);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  setEgressForTests(null);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.oauth_states where tenant_id = any($1::uuid[])', [
      [a.tenantId, b.tenantId],
    ]),
  );
});

afterAll(() => vendor?.close());

describe('connector answers: what one may hold', () => {
  const escaped = (text: string, change = (hex: string) => hex) =>
    [...text]
      .map((sign) => `\\u${change(sign.charCodeAt(0).toString(16).padStart(4, '0'))}`)
      .join('');
  /** Ways to write a text in JSON so that no search for the text finds it. */
  const FORMS: Readonly<Record<string, (token: string) => string>> = {
    'all signs': (token) => escaped(token),
    'all signs, in capitals': (token) => escaped(token, (hex) => hex.toUpperCase()),
    'the first sign': (token) => `${escaped(token[0] as string)}${token.slice(1)}`,
    'the last sign': (token) => `${token.slice(0, -1)}${escaped(token.at(-1) as string)}`,
    'one sign, after a backslash': (token) => `\\\\${escaped(token[0] as string)}${token.slice(1)}`,
  };
  /** Every place of an answer that is handed on; `@@` is where the token goes. */
  const PLACES: readonly [operation: string, input: JsonObject, body: Json][] = [
    ['import_account', {}, { id: '@@' }],
    ['import_account', {}, { id: 'usrX', '@@': 1 }],
    ['import_bases', {}, { bases: [{ id: BOAT_YARD, name: '@@', permissionLevel: 'read' }] }],
    ['import_bases', {}, { bases: [{ id: BOAT_YARD, name: 'x', permissionLevel: '@@' }] }],
    ['import_bases', {}, { bases: [], offset: '@@' }],
    ['import_tables', { base: BOAT_YARD }, { tables: [{ id: BOATS, name: '@@' }] }],
    ['import_tables', { base: BOAT_YARD }, { tables: [{ id: BOATS, '@@': 1 }] }],
    ['import_page', PAGE_INPUT, { records: [{ id: '@@', fields: {} }] }],
    ['import_page', PAGE_INPUT, { records: [{ id: 'recX', fields: { fldX: '@@' } }] }],
    ['import_page', PAGE_INPUT, { records: [{ id: 'recX', fields: { fldX: [{ '@@': 1 }] } }] }],
    ['import_page', PAGE_INPUT, { records: [], offset: '@@' }],
  ];

  it.each(ENTRIES)('A1 %s: a token written back in escapes is bad_answer', async (key) => {
    const id = await connected(a, key);
    const token = key === 'airtable' ? AIRTABLE_TOKEN : newest('access');
    const seen: unknown[] = [];
    for (const [form, write] of Object.entries(FORMS)) {
      for (const [operation, input, body] of PLACES) {
        const text = JSON.stringify(body).replace('@@', () => write(token));
        // The attack is one: whoever reads the JSON has the token.
        expect(textOf(JSON.parse(text)), form).toContain(token);
        fault = raw(text);
        const got = await call(a, id, operation, input);
        seen.push(got);
        const what = `${form}: ${operation} ${JSON.stringify(body)}`;
        expect(got, what).toMatchObject({ ok: true, output: { error: 'bad_answer' } });
      }
      fault = raw(`{"id":"${write(token)}"}`);
      seen.push(await call(a, id, 'current_user'));
      expect(seen.at(-1), form).toMatchObject({ ok: false, code: 'invalid_answer' });
      seen.push(await call(a, id, 'import_page', PAGE_INPUT));
    }
    // An answer that says no is read too, for its word.
    fault = raw(`{"error":{"type":"${escaped(token)}"}}`, 429);
    seen.push(await call(a, id, 'import_page', PAGE_INPUT));
    expect(textOf(seen)).not.toContain(token);
    const kept = [
      await callRecords(a),
      await rowsOf(a, 'select * from tenant.audit_log where object_id = $1', [id]),
    ];
    expect(textOf(kept)).not.toContain(token);
  });

  it('A1: exactly the signs a bearer token may hold may not be escaped', () => {
    const read = airtableToken.operations.find(({ key }) => key === 'import_page')?.read;
    const page = (text: string) =>
      read?.({
        status: 200,
        headers: {},
        body: Buffer.from(`{"records":[{"id":"recX","fields":{"fldX":"${text}"}}]}`),
        address: '127.0.0.1',
        ms: 1,
        call: { method: 'GET', host: AIRTABLE_HOST, path: '/' },
      });
    const cell = (value: string) => ({ rows: [{ id: 'recX', fields: { fldX: value } }] });
    for (let n = 0; n < 0x100; n += 1) {
      const sign = String.fromCharCode(n);
      const want = /[A-Za-z0-9._~+/=-]/.test(sign) ? { error: 'bad_answer' } : cell(sign);
      expect(page(escaped(sign)), `U+${n.toString(16)}`).toEqual(want);
      const capitals = escaped(sign, (hex) => hex.toUpperCase());
      expect(page(capitals), capitals).toEqual(want);
    }
    // What servers do write, and signs far from the first 256 with the same last digits.
    const more = 'https:\\/\\/x \\u003cb\\u003e \\ud83d\\udea4 \\u0141 \\u2041 \\" \\n \\u0000';
    expect(page(more)).toEqual(cell(JSON.parse(`"${more}"`)));
    // Behind an even number of backslashes stands an escape, behind an odd one plain text.
    for (let n = 1; n <= 7; n += 1) {
      const text = `${'\\'.repeat(n)}u0041`;
      const want = n % 2 === 1 ? { error: 'bad_answer' } : cell(`${'\\'.repeat(n / 2)}u0041`);
      expect(page(text), text).toEqual(want);
    }
    expect(page('\\\\u0041 \\\\\\u0041')).toEqual({ error: 'bad_answer' });
  });

  it('A1: 4 MiB of backslashes are read like any other text', async () => {
    const id = await connected(a, 'airtable');
    const slashes = '\\'.repeat(4_194_000);
    fault = raw(`{"records":[{"id":"${slashes}"}]}`);
    const got = await call(a, id, 'import_page', PAGE_INPUT);
    expect(got.ok && (got.output.rows as JsonObject[])[0]?.id === slashes.slice(0, 2_097_000)).toBe(
      true,
    );
    fault = raw(`{"records":[{"id":"${slashes}\\u0041"}]}`);
    const bad = await call(a, id, 'import_page', PAGE_INPUT);
    expect(bad.ok && bad.output.error).toBe('bad_answer');
  });

  it.each(ENTRIES)('A2 %s: the test fails unless the rights are the two asked for', async (key) => {
    const id = await connected(a, key);
    const [records, schema] = SCOPES as [string, string];
    const right: Json[] = [SCOPES, [schema, records]];
    const wrong: Json[] = [
      [],
      [records],
      [schema],
      [records, records],
      [...SCOPES, 'data.records:write'],
      [...SCOPES, 'user.email:read'],
      [records, 'schema.bases:write'],
      [records, 'SCHEMA.BASES:READ'],
      SCOPES.join(' '),
      { 0: records, 1: schema },
      [...SCOPES, null],
      null,
    ];
    for (const scopes of [...right, ...wrong]) {
      fault = withScopes(scopes);
      const want = right.includes(scopes)
        ? { ok: true, status: 200, output: { id: accounts.a.id } }
        : { ok: false, code: 'invalid_answer' };
      expect(await call(a, id, 'current_user'), JSON.stringify(scopes)).toMatchObject(want);
      // The source asks whose account it is, not what may be done with it.
      expect(await call(a, id)).toMatchObject({ ok: true, output: { id: accounts.a.id } });
    }
    fault = withScopes([records]);
    expect(await tested(a, id)).toMatchObject({ ok: false, code: 'invalid_answer' });
    fault = withScopes(SCOPES);
    expect(await tested(a, id)).toMatchObject({ ok: true, status: 200 });
    // Airtable names them for a sign-in only: without them nothing is said.
    fault = says({ id: accounts.a.id });
    expect(await tested(a, id)).toMatchObject({ ok: true, status: 200 });
  });

  it.each(ENTRIES)('A3 %s: the test fails on a good status without an account', async (key) => {
    const id = await connected(a, key);
    const html = '<!doctype html><title>Sign in</title>';
    const answers: Record<string, () => TestReply> = {
      '{}': raw('{}'),
      HTML: () => ({ status: 200, headers: { 'content-type': 'text/html' }, body: html }),
      'a 204': () => ({ status: 204, body: '' }),
      'an empty 200': () => ({ status: 200, body: '' }),
      null: raw('null'),
      'half a text': raw('{"id":"usrX"'),
      'the account in a list': raw('[{"id":"usrX"}]'),
      'a way elsewhere': () => ({ status: 302, headers: { location: '/login' }, body: '' }),
    };
    for (const [what, answer] of Object.entries(answers)) {
      fault = answer;
      const outcome = await tested(a, id);
      expect(outcome, what).toMatchObject({ ok: false, code: 'invalid_answer' });
      // What the source asks ends as before.
      expect(await call(a, id), what).toMatchObject({ ok: true, output: { error: 'bad_answer' } });
    }
    fault = null;
    expect(await tested(a, id)).toMatchObject({ ok: true, status: 200 });
  });

  it.each(ENTRIES)('A4 %s: an account id that is none is no answer', async (key) => {
    const id = await connected(a, key);
    const good = ['usrX', '!~', 'a'.repeat(200)];
    const bad = [
      'a'.repeat(100_000),
      'a'.repeat(201),
      '',
      'usr X',
      'usrX\n',
      'usr\u0000X',
      'usr\u007f',
      'usr\ud800',
      'usrå',
      'usr🚤',
    ];
    for (const value of [...good, ...bad]) {
      // `JSON.stringify` writes half a surrogate pair as an escape, which passes the look of A1.
      fault = says({ id: value });
      const what = JSON.stringify(value).slice(0, 40);
      const isGood = good.includes(value);
      const answer = isGood ? { id: value } : { error: 'bad_answer' };
      expect(await call(a, id), what).toMatchObject({ ok: true, output: answer });
      const test = isGood ? { ok: true } : { ok: false, code: 'invalid_answer' };
      expect(await call(a, id, 'current_user'), what).toMatchObject(test);
    }
  });
});

describe('H10 sign-in', () => {
  it('a forged state and one used before are 400, with one request for a token in all', async () => {
    const id = await make(a, 'airtable_signin');
    const { state, challenge } = await start(a, id);
    const code = vendor.issueCode(challenge);
    const turned = `${state.startsWith('A') ? 'B' : 'A'}${state.slice(1)}`;
    for (const forged of [turned, randomBytes(32).toString('base64url'), `${state}A`, '']) {
      expect((await forward(forged, code)).status, forged).toBe(400);
      expect((await finish(a, forged, code)).status, forged).toBe(400);
    }
    expect(vendor.requests).toEqual([]);
    expect((await finish(a, state, code)).headers.get('location')).toBe(DONE);
    // Used: also with a code that is still good.
    const again = vendor.issueCode(challenge);
    expect((await forward(state, again)).status).toBe(400);
    expect((await finish(a, state, again)).status).toBe(400);
    expect(tokenPosts()).toHaveLength(1);
    expect(vendor.requests).toHaveLength(1);
  });

  // How the finish ends is G5, so nothing here looks at it.
  it.each([
    ['fewer', 'data.records:read'],
    ['more', `${SCOPES.join(' ')} data.records:write`],
  ])('%s rights than asked: the test of the connection fails', async (_what, scope) => {
    const id = await make(a, 'airtable_signin');
    vendor.mode.scope = scope;
    fault = withScopes(scope.split(' '));
    await goAndReturn(a, id);
    expect(await tested(a, id)).toMatchObject({ ok: false });
  });

  it('with the right to write in the token every request is still a GET without a body', async () => {
    const id = await signedIn(a);
    const accessToken = newest('access');
    await storeTokens(a.db, a.actor, {
      connectionId: id,
      flow: 'code',
      tokens: {
        accessToken,
        refreshToken: newest('refresh'),
        expiresAt: new Date(Date.now() + 3_600_000),
        scopes: [...SCOPES, 'data.records:write'],
      },
      kind: 'connect',
    });
    for (const [operation, input] of ALL) await call(a, id, operation, input);
    expect(vendor.requests.map(({ method, body }) => [method, body])).toEqual(
      ALL.map(() => ['GET', '']),
    );
    expect(new Set(vendor.requests.map(bearerOf))).toEqual(new Set([accessToken]));
    for (const { build } of airtableSignin.operations) {
      const input = { ...PAGE_INPUT, method: 'POST', body: '{}' };
      expect(() => build({ host: AIRTABLE_HOST, settings: {} }, input)).toThrow();
    }
  });

  // Airtable's page joins id and secret as they are; RFC 6749 encodes each first, and so do we. With
  // these signs alone both are the same: letters, digits, `-`, `_`, `.` and `*`.
  it('the client secret goes form-encoded into the header, which changes some signs', async () => {
    const headerWith = async (secret: string) => {
      vi.stubEnv('OAUTH_AIRTABLE_CLIENT_SECRET', secret);
      clearRequests();
      await goAndReturn(a, await make(a, 'airtable_signin'));
      const [post, ...more] = tokenPosts();
      expect(more).toEqual([]);
      const [kind, value = ''] = (post?.headers.authorization ?? '').split(' ');
      expect(kind).toBe('Basic');
      return Buffer.from(value, 'base64').toString();
    };
    expect(await headerWith('a+b/c=')).toBe(`${vendor.clientId}:a%2Bb%2Fc%3D`);
    expect(await headerWith('Az09-_.*')).toBe(`${vendor.clientId}:Az09-_.*`);
  });
});

describe('H11 refresh', () => {
  /** A sign-in whose token our row calls run out. */
  async function runOut(): Promise<string> {
    vendor.mode.expiresIn = 30;
    return signedIn(a);
  }

  it('run out: each read refreshes once, with a new pair, and sends no old one again', async () => {
    const id = await runOut();
    const pairs = [[newest('access'), newest('refresh')]];
    for (let n = 1; n <= 2; n += 1) {
      const [oldAccess = '', oldRefresh = ''] = pairs.at(-1) ?? [];
      ends('access', oldAccess);
      expect(await call(a, id), `read ${n}`).toMatchObject({ ok: true });
      expect(tokenPosts()).toHaveLength(n);
      expect(refreshSent(tokenPosts().at(-1))).toBe(oldRefresh);
      pairs.push([newest('access'), newest('refresh')]);
      expect(dataGets().map(bearerOf)).toEqual(pairs.slice(1).map(([access]) => access));
    }
    expect(new Set(pairs.flat()).size).toBe(6);
  });

  it('run out, two reads at once: one refresh, and both read with its token', async () => {
    const id = await runOut();
    vendor.mode.expiresIn = 3_600;
    const open = await opened(a, id);
    expect(await Promise.all([account(open), account(open)])).toEqual([
      accounts.a.id,
      accounts.a.id,
    ]);
    expect(tokenPosts()).toHaveLength(1);
    expect(dataGets().map(bearerOf)).toEqual([newest('access'), newest('access')]);
  });

  it('run out, two reads at once and a slow Airtable: the second is unavailable after 5 s', async () => {
    const id = await runOut();
    vendor.mode.expiresIn = 3_600;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached = () => {};
    const asked = new Promise<void>((resolve) => {
      reached = resolve;
    });
    setEgressForTests({
      check: (url, policy) => vendor.gate.check(url, policy),
      async request(req, policy) {
        if (req.url === TOKEN_URL) {
          reached();
          await held;
        }
        return vendor.gate.request(req, policy);
      },
    });
    const open = await opened(a, id);
    const first = call(a, id);
    await asked;
    const from = Date.now();
    try {
      expect(await account(open)).toBe('unavailable');
      expect(Date.now() - from).toBeLessThan(9_000);
      expect(vendor.requests).toEqual([]);
    } finally {
      release();
    }
    expect(await first).toMatchObject({ ok: true, output: { id: accounts.a.id } });
    expect(tokenPosts()).toHaveLength(1);
  }, 30_000);

  it('run out and refused with invalid_grant: signed_out, asked once, until a new sign-in', async () => {
    const id = await runOut();
    ends('refresh', newest('refresh'));
    const open = await opened(a, id);
    expect(await account(open)).toBe('signed_out');
    expect([tokenPosts().length, dataGets().length]).toEqual([1, 0]);
    // It is this refusal that is final, and no other (G3).
    expect((await readOAuthStatus(a.db, id))?.refreshFailedCode).toBe('oauth_invalid_grant');
    expect(await account(open)).toBe('signed_out');
    expect(await slice(open, null)).toMatchObject({ state: 'stopped', code: 'signed_out' });
    expect(vendor.requests).toHaveLength(1);

    vendor.mode.expiresIn = 3_600;
    await signIn(a, id);
    expect(await account(open)).toBe(accounts.a.id);
    expect((await readOAuthStatus(a.db, id))?.refreshFailedAt).toBeNull();
  });

  it.each(['OAUTH_AIRTABLE_CLIENT_ID', 'OAUTH_AIRTABLE_CLIENT_SECRET'])(
    'run out, and the server lost %s: refused, with no request',
    async (name) => {
      const id = await runOut();
      vi.stubEnv(name, '');
      expect(await call(a, id)).toMatchObject({ ok: false, code: 'oauth_not_configured' });
      const open = await opened(a, id);
      expect(await account(open)).toBe('refused');
      expect(await slice(open, null)).toMatchObject({ state: 'stopped', code: 'refused' });
      expect(vendor.requests).toEqual([]);
      // Nothing is marked: with the variable back the connection works.
      vendor.stubClientEnv(airtableSignin);
      expect(await account(open)).toBe(accounts.a.id);
    },
  );

  it('taken away at Airtable while our row calls it good: one request, signed_out', async () => {
    const id = await signedIn(a);
    const open = await opened(a, id);
    ends('access', newest('access'));
    ends('refresh', newest('refresh'));
    expect(await call(a, id)).toMatchObject({ ok: false, code: 'http_401', status: 401 });
    expect(paths()).toEqual(['/v0/meta/whoami']);
    clearRequests();
    expect(await account(open)).toBe('signed_out');
    expect(paths()).toEqual(['/v0/meta/whoami']);
    clearRequests();
    expect(await slice(open, null)).toMatchObject({ state: 'stopped', code: 'signed_out' });
    expect(paths()).toEqual([`/v0/${BOAT_YARD}/${BOATS}`]);
    expect(tokenPosts()).toEqual([]);
  });

  it('refreshed between two calls, the old token ended: the next call sends the new one', async () => {
    const id = await signedIn(a);
    const open = await opened(a, id);
    expect(await account(open)).toBe(accounts.a.id);
    const old = newest('access');
    // The refresh job, or a page of another read.
    const options = { within: 7_200, features: KEYS };
    expect(await refreshConnection(a.db, a.actor, id, options)).toEqual({
      ok: true,
      refreshed: true,
    });
    ends('access', old);
    clearRequests();
    expect(await account(open)).toBe(accounts.a.id);
    expect(vendor.requests.map(bearerOf)).toEqual([newest('access')]);
    expect(newest('access')).not.toBe(old);
  });

  /**
   * Before the `n`-th request for data reaches Airtable, the refresh job runs, and Airtable ends the
   * token that request carries, as it says it does.
   */
  function refreshedDuring(id: string, n: number): void {
    let asked = 0;
    setEgressForTests({
      check: (url, policy) => vendor.gate.check(url, policy),
      async request(req, policy) {
        if (req.url !== TOKEN_URL) {
          asked += 1;
          if (asked === n) {
            const old = newest('access');
            const options = { within: 7_200, features: KEYS };
            const done = await refreshConnection(a.db, a.actor, id, options);
            expect(done).toEqual({ ok: true, refreshed: true });
            ends('access', old);
          }
        }
        return vendor.gate.request(req, policy);
      },
    });
  }

  it.each([1, 2, 4])(
    'G1 refreshed during page %i: the read is whole, the sign-in sound',
    async (n) => {
      const id = await signedIn(a);
      const open = await opened(a, id);
      const old = newest('access');
      refreshedDuring(id, n);
      const ids: string[] = [];
      const ended = await slice(open, null, async (page) => {
        ids.push(...page.ids);
      });
      expect(ended).toMatchObject({ state: 'done', read: { rows: 340, refusals: null } });
      expect([ids.length, new Set(ids).size]).toEqual([340, 340]);
      // The page it fell on is asked twice, with the old token and the new one, at the same place.
      const fresh = newest('access');
      expect(fresh).not.toBe(old);
      expect(dataGets().map(bearerOf)).toEqual([
        ...Array.from({ length: n }, () => old),
        ...Array.from({ length: 5 - n }, () => fresh),
      ]);
      const offsets = dataGets().map((req) => req.query.offset);
      expect(offsets[n]).toBe(offsets[n - 1]);
      expect(tokenPosts()).toHaveLength(1);

      const status = await readOAuthStatus(a.db, id);
      expect(status).toMatchObject({ connected: true, refreshFailedAt: null, refreshTries: 0 });
      // One record a page, and none says 401.
      const records = (await callRecords(a)).filter((row) => row.connection_id === id);
      expect(records.map((row) => row.status)).toEqual([200, 200, 200, 200]);
      setEgressForTests(vendor.gate);
      expect(await account(open)).toBe(accounts.a.id);
    },
  );

  it('G1 refreshed during a question: it is answered, not signed_out', async () => {
    const id = await signedIn(a);
    const open = await opened(a, id);
    const old = newest('access');
    refreshedDuring(id, 1);
    expect(await account(open)).toBe(accounts.a.id);
    expect(dataGets().map(bearerOf)).toEqual([old, newest('access')]);
    expect((await readOAuthStatus(a.db, id))?.refreshFailedAt).toBeNull();
  });

  it('G3 a refusal that says nothing of the grant pauses: the read keeps its place and goes on', async () => {
    const html = '<!doctype html><title>Blocked</title>';
    const odd: readonly [what: string, code: string, goWrong: () => void][] = [
      [
        'a 403 with HTML',
        'http_403',
        () => {
          const headers = { 'content-type': 'text/html' };
          tokenFault = () => ({ status: 403, headers, body: html });
        },
      ],
      [
        'a 409 without a body',
        'http_409',
        () => {
          tokenFault = () => ({ status: 409, body: '' });
        },
      ],
      [
        'a wrong client secret',
        'oauth_invalid_client',
        () => vi.stubEnv('OAUTH_AIRTABLE_CLIENT_SECRET', 'mistyped'),
      ],
    ];
    const line = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [what, code, goWrong] of odd) {
        const id = await runOut();
        const open = await opened(a, id);
        const pages: { ids: string[]; state: ReadState }[] = [];
        await slice(open, null, async (page, state) => {
          pages.push({ ids: page.ids, state });
        });
        const [first] = pages;
        if (first === undefined) throw new Error('no page came');
        // The pair it ended with lives on at Airtable.
        const refresh = newest('refresh');
        goWrong();
        clearRequests();
        expect(await account(open), what).toBe('unavailable');
        expect(tokenPosts().map(refreshSent), what).toEqual([refresh]);
        expect(await readOAuthStatus(a.db, id), what).toMatchObject({
          connected: true,
          refreshFailedAt: null,
          refreshFailedCode: null,
          refreshRefusedCode: code,
          refreshTries: 1,
        });

        // Within the pause nobody asks, and a read that was under way waits at its place.
        clearRequests();
        const waiting = await slice(open, first.state);
        expect(waiting, what).toMatchObject({
          state: 'again',
          code: 'unavailable',
          read: { cursor: first.state.cursor, rows: 100 },
        });
        expect(vendor.requests, what).toEqual([]);

        // All is well again and the pause is over: no sign-in is needed.
        tokenFault = null;
        vendor.stubClientEnv(airtableSignin);
        vendor.mode.expiresIn = 3_600;
        await rowsOf(
          a,
          `update tenant.integration_oauth set refresh_retry_at = now()
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [a.tenantId, id],
        );
        const rest: string[] = [];
        const ended = await slice(open, first.state, async (page) => {
          rest.push(...page.ids);
        });
        expect(ended, what).toMatchObject({ state: 'done', read: { rows: 340 } });
        expect(new Set([...first.ids, ...rest]).size, what).toBe(340);
        expect(tokenPosts().map(refreshSent), what).toEqual([refresh]);
        expect(await readOAuthStatus(a.db, id), what).toMatchObject({
          refreshRetryAt: null,
          refreshRefusedCode: null,
          refreshTries: 0,
        });
      }
    } finally {
      line.mockRestore();
      await withConn('migrator', 'platform', (c) =>
        c.query(`delete from platform.oauth_client_refusals where connector = 'airtable_signin'`),
      );
    }
  }, 30_000);

  it('N1 and N2: 150 names or a token in the rights cost no pair, and no token is kept there', async () => {
    const id = await signedIn(a);
    const again = () => refreshConnection(a.db, a.actor, id, { within: 7_200, features: KEYS });
    vendor.mode.scope = [...SCOPES, ...Array.from({ length: 148 }, (_, i) => `more:${i}`)].join(
      ' ',
    );
    expect(await goAndReturn(a, id)).toBe(DONE);
    expect((await readOAuthStatus(a.db, id))?.scopes).toHaveLength(100);
    expect(await again()).toEqual({ ok: true, refreshed: true });
    const pair = { access_token: `at-${tail()}-planted`, refresh_token: `rt-${tail()}-planted` };
    const planted = Object.values(pair);
    tokenFault = says({
      ...pair,
      token_type: 'Bearer',
      expires_in: 3_600,
      scope: [...SCOPES, ...planted].join(' '),
    });
    expect(await again()).toEqual({ ok: true, refreshed: true });
    (vendor.live.access as Set<string>).add(pair.access_token);
    expect((await readOAuthStatus(a.db, id))?.scopes).toEqual(SCOPES);
    const kept = await rowsOf(
      a,
      `select o::text as row from tenant.integration_oauth o where connection_id = $1::uuid
        union all select l::text from tenant.audit_log l where object_id = $1::text`,
      [id],
    );
    expect(kept.length).toBeGreaterThan(2);
    for (const value of planted) expect(textOf(kept)).not.toContain(value);
    expect(await account(await opened(a, id))).toBe(accounts.a.id);
  });
});

describe('H13 switches and tenants', () => {
  afterEach(() => setFeature(a, SOURCE_KEY, true));

  it('intake.airtable off: no start, no finish and no refresh, and the state is not spent', async () => {
    const id = await make(a, 'airtable_signin');
    const { state, challenge } = await start(a, id);
    const code = vendor.issueCode(challenge);
    await setFeature(a, SOURCE_KEY, false);
    const refused = await keeper(a).call('connections.oauth.start', { connectionId: id });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.data)).toContain('connector_off');
    expect((await finish(a, state, code)).headers.get('location')).toBe(
      '/settings/connections?oauth=failed&code=connector_off',
    );
    expect(vendor.requests).toEqual([]);
    // On again, the very same state is still good.
    await setFeature(a, SOURCE_KEY, true);
    expect((await finish(a, state, code)).headers.get('location')).toBe(DONE);

    // A token that is due, stored long enough ago for the job.
    await rowsOf(
      a,
      `update tenant.integration_oauth
          set expires_at = now() + interval '10 minutes', connected_at = now() - interval '1 hour'
        where connection_id = $1::uuid`,
      [id],
    );
    clearRequests();
    const { tenantId, db, actor } = a;
    const job = { tenantId, db, actor, signal: new AbortController().signal } as JobContext;
    await setFeature(a, SOURCE_KEY, false);
    await refreshOAuthConnections(job);
    const features = KEYS.filter((key) => key !== SOURCE_KEY);
    expect(await refreshConnection(db, actor, id, { within: 3_600, features })).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(vendor.requests).toEqual([]);
    await setFeature(a, SOURCE_KEY, true);
    await refreshOAuthConnections(job);
    expect(tokenPosts()).toHaveLength(1);
  });

  const NEEDED: readonly [EntryKey, string][] = [
    ['airtable_signin', 'connectors.core'],
    ['airtable_signin', 'connectors.oauth'],
    ['airtable_signin', SOURCE_KEY],
    ['airtable', 'connectors.core'],
    ['airtable', SOURCE_KEY],
    ['airtable', TOKEN_KEY],
  ];
  it.each(NEEDED)(
    '%s: %s taken away between two slices: what is open still reads, the next is not opened',
    async (key, feature) => {
      const id = await connected(a, key);
      const open = await opened(a, id);
      const states: ReadState[] = [];
      const first = await slice(open, null, async (_page, state) => {
        states.push(state);
      });
      expect(first).toMatchObject({ state: 'done', read: { rows: 340 } });
      clearRequests();
      const left = KEYS.filter((one) => one !== feature);
      expect(await opening(a, id, left)).toEqual({ ok: false, code: 'connection_off' });
      expect(vendor.requests).toEqual([]);
      expect(await slice(open, states[0] ?? null)).toMatchObject({ state: 'done' });
      expect(vendor.requests).toHaveLength(3);
    },
  );

  const ENDS: Readonly<Record<string, (p: Place, id: string) => Promise<unknown>>> = {
    disabled: async (p, id) => {
      const expectedVersion = (await readConnection(p.db, id))?.version ?? 0;
      await updateConnection(p.db, p.actor, { id, expectedVersion, status: 'disabled' });
    },
    removed: (p, id) => removeConnection(p.db, p.actor, id),
  };
  it.each(ENTRIES.flatMap((key) => Object.keys(ENDS).map((how) => [key, how] as const)))(
    '%s %s in the middle of a slice: connection_off at the very next call',
    async (key, how) => {
      const id = await connected(a, key);
      const got = await slice(await opened(a, id), null, async () => {
        await ENDS[how]?.(a, id);
      });
      expect(got).toMatchObject({ state: 'stopped', code: 'connection_off', read: { rows: 100 } });
      expect(vendor.requests).toHaveLength(1);
    },
  );

  it.each(ENTRIES)("%s: another tenant with the connection's id reaches nothing", async (key) => {
    vendor.mode.expiresIn = 30;
    const id = await connected(a, key);
    const before = (await callRecords(b)).length;
    expect(await opening(b, id)).toEqual({ ok: false, code: 'connection_off' });
    for (const [operation, input] of ALL) {
      const got = await call(b, id, operation, input);
      expect(got, operation).toMatchObject({ ok: false, code: 'connection_missing' });
    }
    const options = { within: 3_600, features: KEYS };
    expect(await refreshConnection(b.db, b.actor, id, options)).toMatchObject({
      ok: false,
      code: 'connection_missing',
    });
    // By the page of the settings too.
    expect((await keeper(b).call('connections.test', { id })).status).toBe(404);
    if (key === 'airtable_signin') {
      const started = await keeper(b).call('connections.oauth.start', { connectionId: id });
      expect(started.status).toBe(404);
    }
    expect(vendor.requests).toEqual([]);
    expect(await callRecords(b)).toHaveLength(before);
    expect(await call(a, id)).toMatchObject({ ok: true });
  });

  it.each(ENTRIES)("%s: another tenant's object, offset and cursor open nothing", async (key) => {
    const mine = await opened(a, await connected(a, key));
    const first = await readPage(mine, query(A_OBJECT));
    const offset = first.ok ? first.value.page.cursor : null;
    expect(offset).toMatch(/^itr/);
    const theirs = await opened(b, await connected(b, key));
    clearRequests();

    expect(await readPage(theirs, query(A_OBJECT))).toEqual({ ok: false, code: 'not_allowed' });
    for (const object of [A_OBJECT, B_OBJECT]) {
      const got = await readPage(theirs, query(object, offset));
      // The base is refused before its offset is looked at.
      const code = object === A_OBJECT ? 'not_allowed' : 'cursor_expired';
      expect(got, object).toEqual({ ok: false, code });
    }
    clearRequests();
    const cursor = JSON.stringify({ n: 1, at: null, left: [BOAT_YARD] });
    const listed = await askSource(theirs, 'objects', { cursor, params: {} });
    expect(listed).toEqual({
      ok: true,
      value: { items: [], cursor: null, notices: [{ code: 'base_gone', count: 1 }] },
    });
    expect(paths()).toEqual(['/v0/meta/bases']);
  });

  it.each(ENTRIES)('%s: two tenants with one source see nothing of each other', async (key) => {
    accounts.a.world.addRow(B_OBJECT);
    accounts.b.world.deleteRow(B_OBJECT, 'recMember00000001');
    const [mine, theirs] = [
      await opened(a, await connected(a, key)),
      await opened(b, await connected(b, key)),
    ];
    const seen = async (open: OpenSource) => {
      const page = await readPage(open, query(B_OBJECT));
      if (!page.ok) throw new Error(page.code);
      return { account: await account(open), ids: [...page.value.page.ids].sort() };
    };
    const before = await seen(mine);
    const other = await seen(theirs);
    expect(before.account).toBe(accounts.a.id);
    expect(other.account).toBe(accounts.b.id);
    expect(before.ids).toHaveLength(other.ids.length + 2);
    expect(await seen(mine)).toEqual(before);
    // And side by side.
    const both = await Promise.all([seen(mine), seen(theirs), seen(mine), seen(theirs)]);
    expect(both).toEqual([before, other, before, other]);
  });
});

describe('H15 direct calls', () => {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
    setStepRuntime(runtimeReader());
  });
  afterEach(() => setFeature(a, SOURCE_KEY, true));
  afterAll(async () => {
    setStepRuntime(null);
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [a.tenantId]),
    );
    resetJobs();
  }, 30_000);

  /** The run of a workflow a colleague without any right starts, on the keeper's sign-in. */
  async function run(workflowId: string): Promise<{ run: JsonObject; calls: number }> {
    if ((await readConnection(a.db, WF_CONNECTION)) === null) {
      await make(a, 'airtable_signin', WF_CONNECTION);
    }
    await signIn(a, WF_CONNECTION);
    const started = await startRun(
      a.db,
      null,
      {
        workflowId,
        trigger: { kind: 'button', commandId: newId() },
        startedBy: a.colleague,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
    await runJobsUntilIdle({ tenantIds: [a.tenantId], maxPasses: 500 });
    const [row] = await rowsOf(a, 'select * from tenant.workflow_runs where id = $1::uuid', [
      started.runId,
    ]);
    return { run: row ?? {}, calls: dataGets().length };
  }

  // TIMPVH closes it: with `sources: ['import']` on every `import_*` operation the step is refused.
  // Then: the run fails with `connector_refused`, no row is in its `vars` and nothing is asked.
  it("known gap: H15 a workflow step reads a page with a colleague's sign-in (turn round when repaired)", async () => {
    const { run: row, calls } = await run(WF.small);
    expect(row.status).toBe('done');
    const { page } = row.vars as { page: { status: number; rows: JsonObject[] } };
    expect(page.status).toBe(200);
    expect(page.rows).toHaveLength(3);
    expect(page.rows[0]?.fields).toHaveProperty(FIELD.boatName);
    expect(calls).toBe(1);
  }, 30_000);

  // As above, by TIMPVH: then the run fails with `connector_refused` and nothing is asked.
  it('known gap: H15 a full page is asked for, and is then too large for the run (turn round when repaired)', async () => {
    const { run: row, calls } = await run(WF.full);
    expect(row).toMatchObject({ status: 'failed', error_code: 'too_large' });
    expect(textOf(row.vars)).not.toContain('recBoat');
    expect(calls).toBe(1);
  }, 30_000);

  // Airtable's terms forbid this use without its permission. TIMPVH closes the reading: then the call
  // of `import_page` by a workflow is refused with no request. That `create` and `test` ask for the
  // key of the connector only is for the same track to judge.
  it('known gap: H15 without intake.airtable a pasted token is taken, tested and read (turn round when repaired)', async () => {
    await setFeature(a, SOURCE_KEY, false);
    const id = newId();
    const created = await keeper(a).call('connections.create', {
      id,
      key: `h_${tail()}`,
      name: 'Airtable',
      connector: 'airtable',
      settings: {},
      secrets: { token: AIRTABLE_TOKEN },
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    expect(await tested(a, id)).toMatchObject({ ok: true, status: 200 });
    const features = ['connectors.core', TOKEN_KEY];
    const got = await call(a, id, 'import_page', PAGE_INPUT, { source: 'workflow', features });
    expect(got.ok && (got.output.rows as Json[]).length).toBe(100);
    expect(paths()).toEqual(['/v0/meta/whoami', `/v0/${BOAT_YARD}/${BOATS}`]);
  });

  it.each(ENTRIES)(
    '%s: no data source and no scheduled import may use an operation',
    async (key) => {
      const id = await connected(a, key);
      const connection = await readConnection(a.db, id);
      const rows = { format: 'json', pointer: '/records' } as const;
      const not = { ok: false, code: 'operation_not_allowed', transient: false };
      expect(DEFS[key].operations.map((o) => o.key).sort()).toEqual(
        ALL.map(([operation]) => operation).sort(),
      );
      for (const [operation, input] of ALL) {
        for (const from of ['datasource', 'import'] as const) {
          const got = await connectorRows(a.db, a.actor, {
            connectionId: id,
            operation,
            input,
            rows,
            columns: [{ key: 'id', from: '/id', type: 'text' }],
            maxRows: 10,
            source: from,
            features: KEYS,
          });
          expect(got, `${from} ${operation}`).toEqual(not);
        }
        // When it is saved.
        const issues = definitionIssues(
          { schema: { types: [] } as never, policy: { types: {} } as never, features: KEYS },
          connection,
          { connectionId: id, operation, input, rows, typeId: newId(), mapping: [] } as never,
        );
        expect(issues, operation).toContainEqual({
          path: 'operation',
          code: 'operation_not_allowed',
        });
      }
      expect(vendor.requests).toEqual([]);
    },
  );
});

describe('known gaps in shared code', () => {
  afterEach(() => setFeature(a, TOKEN_KEY, true));

  // To repair in connectors/oauth/refresh.ts, step 8: a request that may have reached the vendor and
  // whose answer is lost has spent the refresh token. Then: the row says that the pair is doubtful,
  // and the administrators are told at the first loss, not at the next refresh.
  it('known gap: G2 a refresh whose answer is lost leaves a dead token that our row calls good (turn round when repaired)', async () => {
    vendor.mode.expiresIn = 1_800;
    const id = await signedIn(a);
    const [access, refresh] = [newest('access'), newest('refresh')];
    const lossy: Egress = {
      check: (url, policy) => vendor.gate.check(url, policy),
      async request(req, policy) {
        const res = await vendor.gate.request(req, policy);
        if (req.url !== TOKEN_URL) return res;
        // Airtable has ended the pair it was given.
        ends('access', access);
        throw new EgressError('timeout');
      },
    };
    setEgressForTests(lossy);
    // As the job does, half an hour before the end.
    const again = () => refreshConnection(a.db, a.actor, id, { within: 3_600, features: KEYS });
    expect(await again()).toEqual({ ok: false, code: 'timeout', transient: true });
    setEgressForTests(vendor.gate);
    expect(vendor.live.refresh.has(refresh)).toBe(false);

    const status = await readOAuthStatus(a.db, id);
    expect(status).toMatchObject({ connected: true, refreshFailedAt: null });
    expect(status?.expiresAt?.getTime()).toBeGreaterThan(Date.now() + 1_000_000);
    const open = await opened(a, id);
    expect(await account(open)).toBe('signed_out');
    // The next refresh sends the used token once more; only then is the connection marked.
    clearRequests();
    expect(await again()).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenPosts().map(refreshSent)).toEqual([refresh]);
    expect((await readOAuthStatus(a.db, id))?.refreshFailedCode).toBe('oauth_invalid_grant');
    expect(await account(open)).toBe('signed_out');
    await signIn(a, id);
    expect(await account(open)).toBe(accounts.a.id);
  });

  // To repair in connectors/store.ts, `updateConnection`, and procedures/connections.ts, `update`: ask
  // for the connector's own key as `createConnection` does. Then: the update is refused with
  // `connector_off` at `connector`, and the token that was there stays.
  it('known gap: G4 with intake.airtable_token off a new token is still taken (turn round when repaired)', async () => {
    const id = await make(a, 'airtable');
    await setFeature(a, TOKEN_KEY, false);
    const token = 'patPlantedToken03.planted-0123456789abcdef';
    const updated = await keeper(a).call('connections.update', {
      id,
      expectedVersion: 1,
      secrets: { token },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    const row = await readConnection(a.db, id);
    if (row?.secretBox == null) throw new Error('no secrets are kept');
    expect(openSecrets(a.tenantId, boxOwner(row), row.secretBox)).toEqual({ token });
    const features = KEYS.filter((key) => key !== TOKEN_KEY);
    expect(await call(a, id, 'import_account', {}, { features })).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(vendor.requests).toEqual([]);
  });

  // To repair in connectors/oauth/callback.ts, step 5, with flow.ts: compare the scopes of the answer
  // with those of the definition. Then: the finish ends with `oauth=failed` and a code that says so.
  it('known gap: G5 a sign-in with too few or too many rights ends as if all were well (turn round when repaired)', async () => {
    for (const scope of ['data.records:read', `${SCOPES.join(' ')} data.records:write`]) {
      const id = await make(a, 'airtable_signin');
      vendor.mode.scope = scope;
      expect(await goAndReturn(a, id), scope).toBe(DONE);
      // Our own row knows it.
      expect((await readOAuthStatus(a.db, id))?.scopes).toEqual(scope.split(' '));
    }
  });

  // For TIMPVW, which will be the first to keep a state: it keeps `account().id` beside it, asks for
  // the account at the start of each slice, and starts anew when it is another. Then: this test goes to
  // TIMPVW's own tests and expects a read from the first page with the second person's token. Where
  // the state is kept cannot be seen from here, so the last lines turn red as soon as somebody reads.
  it('known gap: G6 signed in again as another person, a read goes on from the place of the first (turn round when repaired)', async () => {
    const id = await signedIn(a);
    const open = await opened(a, id);
    const version = (await readConnection(a.db, id))?.version;
    expect(await account(open)).toBe(accounts.a.id);
    const states: ReadState[] = [];
    await slice(open, null, async (_page, state) => {
      states.push(state);
    });
    const [state] = states;
    if (state === undefined) throw new Error('no page came');

    // Both were let into the same base.
    const second = { ...accounts.a, id: 'usrSecondPerson01' };
    await signIn(a, id, second);
    const anew = await opened(a, id);
    expect(await account(anew)).toBe(second.id);
    clearRequests();
    const rest = await slice(anew, state);
    expect(rest).toMatchObject({ state: 'done', read: { rows: 340 } });
    expect(dataGets()[0]?.query.offset).toBe(state.cursor);
    expect(new Set(dataGets().map(bearerOf))).toEqual(new Set([newest('access')]));

    // Nothing a caller has tells it: not the version, not the state.
    expect((await readConnection(a.db, id))?.version).toBe(version);
    expect(textOf(states)).not.toContain(accounts.a.id);
    const callers = readdirSync('packages/server/src', { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('intake/sources/run.ts'))
      .filter((file) => /\breadSlice\(/.test(readFileSync(`packages/server/src/${file}`, 'utf8')));
    expect(callers, 'does this caller keep account().id with the state? See G6').toEqual([]);
  });
});
