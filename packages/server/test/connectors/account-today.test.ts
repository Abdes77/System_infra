// Today's behaviour of the connectors of `main`, held before track TIMPVH teaches the registry hosts
// and clients that belong to a customer (autobuild/SPEC.md, Q40.228): per connector the host a
// connection has, the policy of its calls, its entries in `connections.types` and the staff list,
// and what an update keeps or drops. The values are `account-today.json`; nothing the track adds may
// change one. The second half uses each fixture of `account-support.ts` once, on today's code.
//
// The test walks the keys of its JSON, never `connectorTypes()`: a new connector or an operation
// added to an old one needs no entry here, one that is gone fails. The `import_*` operations are
// left out of `connections.types`, which is to hide them (Q40.227); the staff list shows them.
//
// The JSON was written by this test: `WRITE_GOLDEN=1 pnpm test <this file>`, only while there is no
// such file. Without the switch the test only compares.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressRequest } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorDef,
  ConnectorInputError,
  callConnector,
  connectorTypes,
  defineConnector,
  getConnector,
  hostOf,
  openSecrets,
  policyFor,
  readConnection,
  refreshConnection,
  storeTokens,
} from '../../src/connectors/index.ts';
import { ACCOUNT_CASES } from './account-cases.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  type ConnectorTypeEntry,
  GOOD_NAMES,
  HOSTILE_NAMES,
  type StaffTypeEntry,
  settingsFrom,
  staffConnectorTypes,
  startAccountVendor,
  stopBeforeClaim,
  TOKEN_PATHS,
} from './account-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FILE = fileURLToPath(new URL('./account-today.json', import.meta.url));
const WRITE = process.env.WRITE_GOLDEN === '1';

// ---------- the JSON ----------

/** What is left of a connection after an update. */
interface AfterUpdate {
  status: number;
  issues: { path: string; code: string }[];
  host: string;
  /** The secrets and tokens whose value in the box is still the one from before. */
  kept: string[];
  oauthRow: boolean;
}

interface Today {
  host: string;
  policy: JsonObject;
  /** Without `import_*`; the operations by key. */
  types: ConnectorTypeEntry;
  staff: StaffTypeEntry;
  updates: Record<string, AfterUpdate>;
}

interface TodayFile {
  connectors: Record<string, Today>;
  /** The updates of a signed-in connection of `signInDef`, whose connector has settings. */
  signedIn: Record<string, AfterUpdate>;
}

const today: TodayFile = WRITE
  ? { connectors: {}, signedIn: {} }
  : (JSON.parse(readFileSync(FILE, 'utf8')) as TodayFile);
/** Read before this file defines connectors of its own. */
const KEYS = WRITE ? connectorTypes().map((def) => def.key) : Object.keys(today.connectors);

/** The operations with these keys, by key. */
const only = <T extends { operations: { key: string }[] }>(
  entry: T,
  keys: readonly string[],
): T => ({
  ...entry,
  operations: entry.operations
    .filter((op) => keys.includes(op.key))
    .sort((a, b) => (a.key < b.key ? -1 : 1)),
});
const keysOf = (entry: { operations: { key: string }[] }) => entry.operations.map((op) => op.key);
const isImport = (key: string) => key.startsWith('import_');

// ---------- what a connection of each connector is made with, and the updates ----------

interface Sample {
  settings?: JsonObject;
  secrets?: Record<string, string>;
  /** Updates besides `EVERY`. */
  updates?: Record<string, JsonObject>;
}

const TOKEN = 'planted-token-5b1d77c0';
const HTTP = { baseUrl: 'https://api.today.example.test/v1', auth: 'bearer' };

const SAMPLES: Record<string, Sample> = {
  http: {
    settings: HTTP,
    secrets: { token: TOKEN, username: 'planted-user-81aa03' },
    updates: {
      'the same settings': { settings: HTTP },
      'another path': { settings: { ...HTTP, baseUrl: 'https://api.today.example.test/v2' } },
      'another host': { settings: { ...HTTP, baseUrl: 'https://other.today.example.test/v1' } },
      'another host, each secret given or cleared': {
        settings: { ...HTTP, baseUrl: 'https://other.today.example.test/v1' },
        secrets: { token: 'planted-token-new-90c1', username: null },
      },
      'another way of sending': {
        settings: { ...HTTP, auth: 'header', authHeader: 'x-api-key' },
      },
      'one secret given again': { secrets: { token: 'planted-token-new-90c1' } },
      'one secret cleared': { secrets: { token: null } },
    },
  },
  slack: { secrets: { webhookPath: '/services/T0TODAY/B0TODAY/planted5b1d77c0' } },
  calendly: { secrets: { token: TOKEN } },
  pipedrive: { secrets: { token: TOKEN } },
  whatsapp_cloud: {
    settings: { phoneNumberId: '1001', businessAccountId: '2002' },
    secrets: { accessToken: TOKEN },
    updates: {
      'another phoneNumberId': { settings: { phoneNumberId: '1002', businessAccountId: '2002' } },
      'another businessAccountId': {
        settings: { phoneNumberId: '1001', businessAccountId: '2003' },
      },
    },
  },
  meta_messaging: {
    settings: { pageId: '3003' },
    secrets: { pageAccessToken: TOKEN },
    updates: {
      'another pageId': { settings: { pageId: '3004' } },
      'an instagramAccountId': { settings: { pageId: '3003', instagramAccountId: '4004' } },
    },
  },
};
const EVERY: Record<string, JsonObject> = {
  'another name': { name: 'Renamed' },
  'switched off': { status: 'disabled' },
};
const sampleOf = (key: string): Sample => (Object.hasOwn(SAMPLES, key) ? SAMPLES[key] : {}) ?? {};

// ---------- the connectors of this file, on the fake vendor ----------

const API = 'api.timpvhs01.example.test';
const API_TWO = 'api-two.timpvhs01.example.test';
const ID = 'id.timpvhs01.example.test';

function onVendor(
  key: string,
  flow: 'code' | 'client_credentials',
  over: Partial<ConnectorDef> & { api?: string; token?: string; client?: string } = {},
): ConnectorDef {
  const { api = API, token = TOKEN_PATHS.form.token, client = 'TODAY', ...rest } = over;
  return (
    getConnector(key) ??
    defineConnector({
      key,
      feature: 'connectors.oauth',
      nameKey: `connectors:${key}.name`,
      hosts: { fixed: [api, ID] },
      settings: [],
      secrets: [],
      operations: [
        {
          key: 'me',
          labelKey: `connectors:${key}.operations.me.label`,
          input: [],
          output: [],
          build: (): EgressRequest => ({
            method: 'GET',
            url: `https://${api}/api/me`,
            headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
          }),
          read: () => ({}),
        },
      ],
      oauth: {
        flow,
        ...(flow === 'code' ? { authorizeUrl: `https://${ID}/authorize` } : {}),
        tokenUrl: `https://${ID}${token}`,
        scopes: ['me.read'],
        clientIdEnv: `OAUTH_${client}_CLIENT_ID`,
        clientSecretEnv: `OAUTH_${client}_CLIENT_SECRET`,
      },
      ...rest,
    })
  );
}

const signInDef = onVendor('timpvhs01_code', 'code', {
  settings: [
    { name: 'tenantId', type: 'text', labelKey: 'connectors:timpvhs01_code.tenantId', max: 40 },
    {
      name: 'auth',
      type: 'choice',
      labelKey: 'connectors:timpvhs01_code.auth',
      options: ['bearer', 'header'],
    },
  ],
});
const firstDef = onVendor('timpvhs01_cc_first', 'client_credentials', { client: 'TODAY_FIRST' });
const secondDef = onVendor('timpvhs01_cc_second', 'client_credentials', {
  api: API_TWO,
  client: 'TODAY_SECOND',
});
const jsonDef = onVendor('timpvhs01_cc_json', 'client_credentials', {
  token: TOKEN_PATHS.json.token,
});

let vendor: AccountVendor;
let ws: AccountWorkspace;
let other: AccountWorkspace;
let types: ConnectorTypeEntry[] = [];
let staff: StaffTypeEntry[] = [];

const callMe = (id: string, w: AccountWorkspace = ws) =>
  callConnector(w.db, w.actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'workflow',
    features: w.features,
  });

/** The opened box of a connection. */
async function boxOf(id: string): Promise<Record<string, string>> {
  const row = await readConnection(ws.db, id);
  if (row === null) throw new Error('no such connection');
  if (row.secretBox === null) return {};
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}

/** Makes a connection of the sample, with tokens when its connector signs in, and updates it once. */
async function afterUpdate(key: string, sample: Sample, change: JsonObject): Promise<AfterUpdate> {
  const { settings, secrets } = sample;
  const id = await ws.create({ connector: key, settings, secrets });
  const flow = getConnector(key)?.oauth?.flow;
  if (flow !== undefined) {
    await storeTokens(ws.db, ws.actor, {
      connectionId: id,
      flow,
      kind: 'connect',
      tokens: {
        accessToken: 'planted-access-7f20',
        refreshToken: 'planted-refresh-7f21',
        expiresAt: new Date(Date.now() + 3_600_000),
        scopes: [],
      },
    });
  }
  const before = await boxOf(id);
  expect(Object.keys(before).sort()).toEqual(
    [
      ...Object.keys(secrets ?? {}),
      ...(flow === undefined ? [] : ['oauthAccessToken', 'oauthRefreshToken']),
    ].sort(),
  );
  const { status, issues } = await ws.update(id, change);
  const box = await boxOf(id);
  return {
    status,
    issues,
    host: (await readConnection(ws.db, id))?.host ?? '',
    kept: Object.keys(before)
      .filter((name) => box[name] === before[name])
      .sort(),
    oauthRow: (await ws.oauthRow(id)) !== null,
  };
}

/** Signs a connection of `signInDef` in through the platform's own start and finish. */
async function signedIn(): Promise<string> {
  const id = await ws.create({ connector: signInDef.key });
  const { url, state } = await ws.startSignIn(id);
  expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
  return id;
}

/** Lets the connection's token run out in 10 seconds: the next call refreshes it. */
const runOut = (id: string) =>
  ws.asMigrator(
    `update tenant.integration_oauth set expires_at = now() + interval '10 seconds'
      where connection_id = $1::uuid`,
    [id],
  );

const tokenCalls = () => vendor.seen.filter((r) => r.path === TOKEN_PATHS.form.token);

beforeAll(async () => {
  vendor = await startAccountVendor({ api: [API, API_TWO], oauth: [ID] });
  vendor.stubClient('OAUTH_TODAY_CLIENT_ID', 'OAUTH_TODAY_CLIENT_SECRET');
  setEgressForTests(vendor.gate);
  const features = KEYS.flatMap((key) => getConnector(key)?.feature ?? []);
  [ws, other] = await Promise.all([accountWorkspace({ features }), accountWorkspace()]);
  types = await ws.types();
  staff = await staffConnectorTypes();
}, 120_000);

beforeEach(() => vendor.reset());

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await vendor?.close();
});

describe('the connectors of main, as they are today', () => {
  it('has entries to compare, and is not being written over', () => {
    if (WRITE) expect(existsSync(FILE), 'the values never change: the file exists').toBe(false);
    expect(KEYS.length).toBeGreaterThanOrEqual(13);
  });

  it.each(KEYS)('%s: its host and the policy of its calls', (key) => {
    const def = getConnector(key);
    if (def === undefined) throw new Error(`the connector ${key} is gone`);
    const settings = sampleOf(key).settings ?? {};
    const now = { host: hostOf(def, settings), policy: { ...policyFor(def, settings) } };
    if (WRITE) today.connectors[key] = { ...now, updates: {} } as unknown as Today;
    const { host, policy } = today.connectors[key] as Today;
    expect(now).toEqual({ host, policy });
  });

  it.each(KEYS)('%s: its entries in connections.types and in the staff list', (key) => {
    const entry = types.find((t) => t.key === key);
    const forStaff = staff.find((t) => t.key === key);
    if (entry === undefined || forStaff === undefined) throw new Error(`${key} is not listed`);
    const held = today.connectors[key] as Today;
    if (WRITE) {
      const shown = keysOf(entry).filter((op) => !isImport(op));
      held.types = only(entry, shown);
      held.staff = only(forStaff, keysOf(forStaff));
    }
    expect(keysOf(held.types).filter(isImport)).toEqual([]);
    expect(only(entry, keysOf(held.types))).toEqual(held.types);
    expect(only(forStaff, keysOf(held.staff))).toEqual(held.staff);
  });

  it.each(KEYS)(
    '%s: what an update keeps and drops',
    async (key) => {
      const sample = sampleOf(key);
      const updates = { ...EVERY, ...sample.updates };
      const now: Record<string, AfterUpdate> = {};
      for (const [name, change] of Object.entries(updates)) {
        now[name] = await afterUpdate(key, sample, change);
      }
      const held = today.connectors[key] as Today;
      if (WRITE) held.updates = now;
      expect(now).toEqual(held.updates);
    },
    20_000,
  );

  it('a signed-in connection: which update keeps the tokens and which drops them', async () => {
    const sample: Sample = { settings: { tenantId: 'one', auth: 'bearer' } };
    const updates: Record<string, JsonObject> = {
      ...EVERY,
      'another tenantId': { settings: { tenantId: 'two', auth: 'bearer' } },
      'another way of sending': { settings: { tenantId: 'one', auth: 'header' } },
    };
    const now: Record<string, AfterUpdate> = {};
    for (const [name, change] of Object.entries(updates)) {
      now[name] = await afterUpdate(signInDef.key, sample, change);
    }
    if (WRITE) {
      today.signedIn = now;
      // The last section: written only when every connector above has its values.
      const whole = KEYS.every((key) => Object.keys(today.connectors[key]?.updates ?? {}).length);
      if (whole && !existsSync(FILE)) writeFileSync(FILE, `${JSON.stringify(today, null, 2)}\n`);
    }
    expect(now).toEqual(today.signedIn);
  }, 20_000);
});

describe('the fixtures of the track, each on the code of today', () => {
  it('the cases: 67 ids, none twice, each with a step and a text', () => {
    expect(new Set(ACCOUNT_CASES.map((c) => c.id)).size).toBe(67);
    expect(ACCOUNT_CASES).toHaveLength(67);
    for (const c of ACCOUNT_CASES) {
      expect(c.id).toMatch(/^[HOKVBP]\d\d$/);
      expect(c.step).toMatch(/^TIMPVHS0(2|3|4a|4b|5|6)$/);
      expect(c.text).not.toBe('');
    }
  });

  it('1. the vendor of several hosts: the code goes to its sign-in host, the call to its API host', async () => {
    const id = await signedIn();
    expect(await callMe(id)).toMatchObject({ ok: true, status: 200 });
    const client = vendor.platformClient.id;
    expect(vendor.seen).toEqual([
      { host: ID, method: 'POST', path: '/token', secrets: ['clientSecret'], client },
      { host: API, method: 'GET', path: '/api/me', secrets: ['accessToken'], client },
    ]);
    // Today the policy of a call names every fixed host, that of a token request its own only.
    expect(vendor.asked.map(({ host, hosts, ports }) => ({ host, hosts, ports }))).toEqual([
      { host: ID, hosts: [ID], ports: [443] },
      { host: API, hosts: [API, ID], ports: [443] },
    ]);
    expect(vendor.asked.map((a) => a.secretNames)).toEqual([
      ['oauthClientBasic'],
      ['oauthAccessToken'],
    ]);
    // An authorize URL that leads elsewhere brings no code back, whatever client it names.
    const elsewhere = 'elsewhere.timpvhs01.example.test';
    const query = new URLSearchParams({ client_id: client, redirect_uri: 'https://app.test/back' });
    expect(vendor.codeFor(`https://${ID}/authorize?${query}`)).toMatch(/^code-/);
    for (const origin of [`https://${elsewhere}`, `https://${ID}:8443`, `http://${ID}`]) {
      expect(() => vendor.codeFor(`${origin}/authorize?${query}`)).toThrow(
        'no host of this vendor',
      );
    }
    // A host that is not the vendor's is asked for and never reached.
    vendor.watch('planted', TOKEN);
    const refused = vendor.gate.request(
      { method: 'GET', url: `https://${elsewhere}/x`, headers: { 'x-key': TOKEN } },
      { hosts: [API], ports: [443] },
    );
    await expect(refused).rejects.toMatchObject({ code: 'host_not_allowed' });
    expect(vendor.asked.at(-1)).toMatchObject({ host: elsewhere, outcome: 'host_not_allowed' });
    expect(vendor.seen).toHaveLength(2);
    // The same value at a host of the vendor is found under its name.
    await vendor.gate.request(
      { method: 'GET', url: `https://${API_TWO}/x?key=${TOKEN}` },
      { hosts: [API_TWO], ports: [443] },
    );
    expect(vendor.seen.at(-1)).toMatchObject({ host: API_TWO, secrets: ['planted'], client: null });
  });

  it('2. a held token answer: a rename meanwhile succeeds, and the token is stored after it', async () => {
    const id = await signedIn();
    await runOut(id);
    const before = await boxOf(id);
    const held = vendor.hold();
    const call = callMe(id);
    await held.reached;
    // The vendor has answered; the platform has nothing yet and still holds its lease.
    expect(tokenCalls()).toHaveLength(2);
    expect(await boxOf(id)).toEqual(before);
    expect((await ws.oauthRow(id))?.refresh_lease_id).not.toBeNull();
    expect((await ws.update(id, { name: 'Renamed' })).status).toBe(200);
    held.release();
    expect(await call).toMatchObject({ ok: true, status: 200 });
    const after = await boxOf(id);
    expect(after.oauthRefreshToken).not.toBe(before.oauthRefreshToken);
    expect(vendor.live.refresh.has(after.oauthRefreshToken as string)).toBe(true);
    expect((await readConnection(ws.db, id))?.name).toBe('Renamed');
    expect((await ws.oauthRow(id))?.refresh_lease_id).toBeNull();
  });

  it('3. a stop before the claim: a refresh by another caller meanwhile is used, not repeated', async () => {
    const id = await signedIn();
    await runOut(id);
    const stopped = stopBeforeClaim(id);
    const call = callMe(id);
    await stopped.reached;
    // The caller has read the old token and claimed nothing.
    expect((await ws.oauthRow(id))?.refresh_lease_id).toBeNull();
    const options = { within: 60, features: ws.features };
    expect(await refreshConnection(ws.db, ws.actor, id, options)).toEqual({
      ok: true,
      refreshed: true,
    });
    stopped.release();
    expect(await call).toMatchObject({ ok: true, status: 200 });
    // The sign-in and the one refresh.
    expect(tokenCalls()).toHaveLength(2);
    expect((await ws.oauthRow(id))?.refresh_lease_id).toBeNull();
  });

  it('4. several clients: each connection calls with a token of its own client', async () => {
    const first = vendor.addClient('timpvhs01-first');
    const second = vendor.addClient('timpvhs01-second');
    vendor.stubClient('OAUTH_TODAY_FIRST_CLIENT_ID', 'OAUTH_TODAY_FIRST_CLIENT_SECRET', first);
    vendor.stubClient('OAUTH_TODAY_SECOND_CLIENT_ID', 'OAUTH_TODAY_SECOND_CLIENT_SECRET', second);
    for (const [def, api, client] of [
      [firstDef, API, first],
      [secondDef, API_TWO, second],
    ] as const) {
      const id = await ws.create({ connector: def.key });
      expect(await callMe(id)).toMatchObject({ ok: true, status: 200 });
      const token = (await boxOf(id)).oauthAccessToken as string;
      expect(vendor.clientOf(token)).toBe(client.id);
      expect(vendor.seen.slice(-2).map((r) => [r.host, r.client])).toEqual([
        [ID, client.id],
        [api, client.id],
      ]);
    }
    expect(vendor.clientOf('no token of this vendor')).toBeNull();
  });

  it('5. the addresses that take JSON: a JSON body signs in and revokes, the form of today is refused', async () => {
    const { id, secret } = vendor.platformClient;
    const basic = Buffer.from(`${id}:${secret}`).toString('base64');
    const post = (path: string, body: Record<string, string>) =>
      vendor.gate.request(
        {
          method: 'POST',
          url: `https://${ID}${path}`,
          headers: { 'content-type': 'application/json', authorization: `Basic ${basic}` },
          body: JSON.stringify(body),
        },
        { hosts: [ID], ports: [443] },
      );
    const res = await post(TOKEN_PATHS.json.token, { grant_type: 'client_credentials' });
    expect(res.status).toBe(200);
    const token = JSON.parse(Buffer.from(res.body).toString('utf8')).access_token as string;
    expect(vendor.live.access.has(token)).toBe(true);
    expect((await post(TOKEN_PATHS.json.revoke, { token })).status).toBe(200);
    expect(vendor.live.access.has(token)).toBe(false);
    expect((await post(TOKEN_PATHS.form.token, { grant_type: 'client_credentials' })).status).toBe(
      400,
    );

    const connection = await ws.create({ connector: jsonDef.key });
    // `invalid_request` to the platform's client pauses since chain F's repairs 7; before, it marked
    // the connection (`oauth_refresh_failed`).
    expect(await callMe(connection)).toMatchObject({ ok: false, code: 'oauth_refresh_paused' });
    expect(await ws.oauthRow(connection)).toMatchObject({
      refresh_failed_at: null,
      refresh_refused_code: 'oauth_invalid_request',
    });
    expect(vendor.asked.at(-1)).toMatchObject({
      path: TOKEN_PATHS.json.token,
      outcome: 'http_400',
    });
  });

  it('6. two workspaces: neither sees the other, and a row changed only in the database sends nothing', async () => {
    const input = { connector: 'http', settings: HTTP, secrets: { token: TOKEN } };
    const settings = { baseUrl: `https://${API}/v1`, auth: 'bearer' };
    const id = await ws.create({ ...input, settings });
    expect((await other.call('connections.test', { id })).status).toBe(404);
    expect(await readConnection(other.db, id)).toBeNull();
    // The same id in the other tenant is another connection.
    await other.create({ ...input, settings, id });
    const moved = { baseUrl: `https://${API_TWO}/v1`, auth: 'bearer' };
    await ws.changeRow(id, { host: API_TWO, settings: moved });
    const test = (w: AccountWorkspace) => w.call('connections.test', { id });
    expect((await test(ws)).data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(vendor.asked).toEqual([]);
    // The other tenant's row is as it was: the vendor answers, 404 for a path it does not know.
    expect((await test(other)).data).toMatchObject({ status: 404 });
    expect(vendor.seen.map((r) => r.host)).toEqual([API]);
  });

  it('7. hostile and generated names: the policy is one exact host, and no setting moves a fixed one', async () => {
    const http = getConnector('http') as ConnectorDef;
    const slack = getConnector('slack') as ConnectorDef;
    const check = (account: unknown) => {
      const name = typeof account === 'string' ? account : JSON.stringify(account);
      expect(policyFor(slack, { account: account as string }).hosts).toEqual(['hooks.slack.com']);
      const settings = { ...HTTP, baseUrl: `https://${name}.today.example.test/` };
      let hosts: readonly string[];
      try {
        hosts = policyFor(http, settings).hosts;
      } catch (error) {
        expect(error).toBeInstanceOf(ConnectorInputError);
        return;
      }
      expect(hosts).toEqual([hostOf(http, settings)]);
      expect(hosts[0]).toBe(new URL(settings.baseUrl).hostname.replace(/\.$/, ''));
    };
    for (const { name } of HOSTILE_NAMES) check(name);
    for (const name of GOOD_NAMES) {
      expect(hostOf(http, { baseUrl: `https://${name}.today.example.test` })).toBe(
        `${name}.today.example.test`,
      );
    }
    const run = settingsFrom(20_261_224, 2_000);
    await run.each(({ settings }) => check(settings.account));
    expect(new Set(run.all.map((g) => g.kind))).toEqual(new Set(['good', 'hostile', 'random']));
    // `constructor` is a good name before a fixed ending: never handed out as hostile to all.
    const kinds = run.all.filter((g) => g.settings.account === 'constructor').map((g) => g.kind);
    expect(new Set(kinds)).toEqual(new Set(['random']));
    // The same seed, the same settings; a failure names it.
    expect(settingsFrom(20_261_224, 2_000).all).toEqual(run.all);
    expect(settingsFrom(1, 50).all).not.toEqual(settingsFrom(2, 50).all);
    const failing = settingsFrom(7, 3).each((_one, index) => {
      if (index === 2) throw new Error('outside');
    });
    await expect(failing).rejects.toThrow(/^settingsFrom\(7, 3\) at 2, .*: outside$/);
  });
});
