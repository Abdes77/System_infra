// K1, account hosts (docs/design/part-40-sources.md 6.1; case H14 of
// `../connectors/account-cases.ts`): a row of `tenant.integration_connections` changed by a writer
// who holds no key (the migrator, a restored copy) brings no request to another customer's account.
// Two tenants, each with connections to its own account at one fake vendor behind the real gate.
// A row whose settings no longer give its host answers `secrets_unavailable`, also when it holds no
// secret at all, and nothing is sent.
//
// The same for a connection that is signed in (O07: the call, the refresh, the start, the finish,
// the revoke and the removal), and two tenants that sign in at one vendor account (O08).
//
// Last, connections that bring their own client (6.2): two tenants with one account name (K12), and a
// row whose other settings were changed in the database only.
import type { JsonObject } from '@erp/config';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { EgressRequest } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  boxOwner,
  ConnectionNotFoundError,
  type ConnectorDef,
  type ConnectorOAuth,
  callConnector,
  claimRefreshLease,
  connectorTypes,
  defineConnector,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  revokeTokens,
  SecretsUnavailableError,
  sealSecrets,
  stateHash,
  storeTokens,
} from '../../src/connectors/index.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  HOSTILE_NAMES,
  startAccountVendor,
  stopBeforeClaim,
} from '../connectors/account-support.ts';

const SITE = 'timpvhs02-k1.example.test';
const SUFFIX = `.my.${SITE}`;
const A_HOST = `customer-a${SUFFIX}`;
const B_HOST = `customer-b${SUFFIX}`;
const REGIONS = { eu: { api: `api-eu.${SITE}` }, us: { api: `api-us.${SITE}` } };
/** Where the connections of O07 and O08 sign in: one host for all names, one for each region. */
const SIGN_IN = `login.${SITE}`;
const SIGNED_REGIONS = {
  eu: { api: REGIONS.eu.api, oauth: `accounts-eu.${SITE}` },
  us: { api: REGIONS.us.api, oauth: `accounts-us.${SITE}` },
};
const labelKey = 'connectors:x.y';

function define(key: string, account: AccountHosts, oauth?: ConnectorOAuth): ConnectorDef {
  const operation = (name: string, headers: Record<string, string>) => ({
    key: name,
    labelKey,
    input: [],
    output: [],
    build: (conn: { host: string }): EgressRequest => ({
      method: 'GET',
      url: `https://${conn.host}/v1/items`,
      headers,
    }),
    read: () => ({}),
  });
  return defineConnector({
    key,
    feature: 'connectors.http',
    nameKey: labelKey,
    hosts: { account },
    settings: [
      account.choices === undefined
        ? { name: account.setting, type: 'text', labelKey, required: true }
        : {
            name: account.setting,
            type: 'choice',
            labelKey,
            required: true,
            options: Object.keys(account.choices),
          },
      { name: 'tenantId', type: 'text', labelKey },
    ],
    secrets: [{ name: 'token', labelKey }],
    operations: [
      operation('items', { authorization: 'Bearer {{secret:token}}' }),
      operation('open', {}),
      operation('own', { authorization: 'Bearer {{secret:oauthAccessToken}}' }),
    ],
    test: { operation: 'open', input: {} },
    ...(oauth === undefined ? {} : { oauth }),
  });
}

const PATTERN = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const nameDef = define('timpvhs02_k1_name', {
  setting: 'account',
  label: { pattern: PATTERN, suffix: SUFFIX, seconds: ['sandbox'] },
});
/** A second connector at the same vendor: the same account gives the same host. */
const twinDef = define('timpvhs02_k1_twin', {
  setting: 'account',
  label: { pattern: PATTERN, suffix: SUFFIX },
});
const regionDef = define('timpvhs02_k1_region', { setting: 'region', choices: REGIONS });
const signIn: ConnectorOAuth = {
  flow: 'code',
  authorizeUrl: 'https://{oauth}/authorize',
  tokenUrl: 'https://{oauth}/token',
  revokeUrl: 'https://{oauth}/revoke',
  scopes: ['read'],
  clientIdEnv: 'OAUTH_TIMPVHS03_K1_CLIENT_ID',
  clientSecretEnv: 'OAUTH_TIMPVHS03_K1_CLIENT_SECRET',
};
const signedNameDef = define(
  'timpvhs03_k1_name',
  { setting: 'account', label: { pattern: PATTERN, suffix: SUFFIX, oauth: SIGN_IN } },
  signIn,
);
const signedRegionDef = define(
  'timpvhs03_k1_region',
  { setting: 'region', choices: SIGNED_REGIONS },
  signIn,
);

const A_TOKEN = 'planted-k1-customer-a-31f7';
const B_TOKEN = 'planted-k1-customer-b-8c02';

let vendor: AccountVendor;
let a: AccountWorkspace;
let b: AccountWorkspace;

const call = (ws: AccountWorkspace, id: string, operation: string) =>
  callConnector(ws.db, ws.actor, {
    connectionId: id,
    operation,
    input: {},
    source: 'workflow',
    features: ws.features,
  });

beforeAll(async () => {
  vendor = await startAccountVendor({
    api: [A_HOST, B_HOST, REGIONS.eu.api, REGIONS.us.api],
    oauth: [`unused.${SITE}`, SIGN_IN, SIGNED_REGIONS.eu.oauth, SIGNED_REGIONS.us.oauth],
    other: () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' }),
  });
  setEgressForTests(vendor.gate);
  vendor.stubClient(signIn.clientIdEnv, signIn.clientSecretEnv);
  [a, b] = await Promise.all([accountWorkspace(), accountWorkspace()]);
}, 120_000);

beforeEach(() => {
  vendor.reset();
  vendor.watch('tokenA', A_TOKEN);
  vendor.watch('tokenB', B_TOKEN);
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await vendor?.close();
});

interface Shape {
  def: ConnectorDef;
  own: JsonObject;
  host: string;
  /** What a writer of the table changes: a name for the message, and the columns. */
  changes: [string, { host?: string; settings?: JsonObject }][];
}

const NAMES: Shape = {
  def: nameDef,
  own: { account: 'customer-a' },
  host: A_HOST,
  changes: [
    ["the setting, to the other customer's account", { settings: { account: 'customer-b' } }],
    ['the host column alone', { host: B_HOST }],
    ['the host column, to a host outside the constants', { host: 'evil.example' }],
    ['the setting, to a second part', { settings: { account: 'customer-a.sandbox' } }],
    ['the setting gone', { settings: {} }],
    ['the setting, no text', { settings: { account: ['customer-a'] } }],
    ['another spelling of the same host', { settings: { account: 'Customer-A' } }],
    ['the host column in capitals', { host: A_HOST.toUpperCase() }],
    ['the host column with a dot', { host: `${A_HOST}.` }],
    ['the host column empty of the ending', { host: 'customer-a' }],
    ['both, to a name that is none', { settings: { account: 'x@evil' }, host: `x@evil${SUFFIX}` }],
    [
      'both, to a host that ends early',
      { settings: { account: 'evil.example/' }, host: 'evil.example' },
    ],
    ...HOSTILE_NAMES.filter(({ name, only }) => only === undefined && !name.includes('\u0000')).map(
      ({ name }): Shape['changes'][number] => [
        `the setting ${JSON.stringify(name)}`,
        { settings: { account: name } },
      ],
    ),
  ],
};
const CHOICES: Shape = {
  def: regionDef,
  own: { region: 'eu' },
  host: REGIONS.eu.api,
  changes: [
    ['the choice', { settings: { region: 'us' } }],
    ['the host column alone', { host: REGIONS.us.api }],
    ['a choice that is none', { settings: { region: 'asia' } }],
    ...['constructor', '__proto__', 'toString', ''].map((region): Shape['changes'][number] => [
      `the choice ${JSON.stringify(region)}`,
      { settings: { region } },
    ]),
    ['the choice gone', { settings: {} }],
  ],
};

describe('a connection changed in its row only', () => {
  for (const secrets of [{ token: A_TOKEN }, {}] as Record<string, string>[]) {
    const held = 'token' in secrets ? 'with a secret box' : 'without a secret box';
    const operation = 'token' in secrets ? 'items' : 'open';
    for (const shape of [NAMES, CHOICES]) {
      const form = shape === NAMES ? 'a typed name' : 'a closed list';
      it(`H14: ${form}, ${held}: secrets_unavailable, and nothing is sent`, async () => {
        const { def, own, host, changes } = shape;
        const id = await a.create({ connector: def.key, settings: own, secrets });
        // Positive control: as the tenant made it, the connection calls its own account.
        expect(await call(a, id, operation)).toMatchObject({ ok: true, status: 200 });
        expect(vendor.seen).toMatchObject([
          { host, secrets: 'token' in secrets ? ['tokenA'] : [] },
        ]);
        for (const [what, change] of changes) {
          vendor.asked.length = 0;
          await a.changeRow(id, { host, settings: own, ...change });
          expect(await call(a, id, operation), what).toMatchObject({
            ok: false,
            code: 'secrets_unavailable',
          });
          const test = await a.call('connections.test', { id });
          // The settings page allows ten tests an hour; each refused call has the one code.
          if (test.status === 200) {
            expect(test.data, what).toMatchObject({ ok: false, code: 'secrets_unavailable' });
          }
          expect(vendor.asked, what).toEqual([]);
        }
        // The row as it was: the connection is its own again.
        await a.changeRow(id, { host, settings: own });
        expect(await call(a, id, operation)).toMatchObject({ ok: true });
      }, 60_000);
    }
  }

  it("H14: the whole row moved to the other customer's account: its box opens nowhere", async () => {
    const id = await a.create({
      connector: nameDef.key,
      settings: { account: 'customer-a' },
      secrets: { token: A_TOKEN },
    });
    await a.changeRow(id, { host: B_HOST, settings: { account: 'customer-b' } });
    for (const operation of ['items', 'open']) {
      expect(await call(a, id, operation)).toMatchObject({
        ok: false,
        code: 'secrets_unavailable',
      });
    }
    // Another connector with the same host and settings: the box is sealed for the connector too.
    await a.changeRow(id, {
      host: A_HOST,
      settings: { account: 'customer-a' },
      connector: twinDef.key,
    });
    expect(await call(a, id, 'items')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    // A connector of the other form finds no setting of its own, with or without a box.
    await a.changeRow(id, { connector: regionDef.key });
    expect(await call(a, id, 'open')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(vendor.asked).toEqual([]);
  });

  it('H14: a row without a secret moved as a whole reaches a host of the constants, with nothing', async () => {
    // No key guards a row that holds no secret: it is a connection like one the tenant could make
    // itself, to an account of the same vendor, and carries neither tenant's token.
    const id = await a.create({ connector: nameDef.key, settings: { account: 'customer-a' } });
    await b.create({
      connector: nameDef.key,
      settings: { account: 'customer-b' },
      secrets: { token: B_TOKEN },
    });
    await a.changeRow(id, { host: B_HOST, settings: { account: 'customer-b' } });
    expect(await call(a, id, 'open')).toMatchObject({ ok: true });
    expect(await call(a, id, 'items')).toMatchObject({ ok: false, code: 'secret_unknown' });
    expect(vendor.seen).toMatchObject([{ host: B_HOST, secrets: [] }]);
    expect(vendor.asked.map((r) => r.hosts)).toEqual([[B_HOST], [B_HOST]]);
  });

  it("H14: the other tenant's connection is none of this tenant's, and stays as it was", async () => {
    const settings = { account: 'customer-b' };
    const secrets = { token: B_TOKEN };
    const id = await b.create({ connector: nameDef.key, settings, secrets });
    expect(await call(a, id, 'items')).toMatchObject({ ok: false, code: 'connection_missing' });
    await expect(a.changeRow(id, { host: A_HOST })).rejects.toThrow('no such connection');
    expect(await call(b, id, 'items')).toMatchObject({ ok: true });
    expect(vendor.seen).toMatchObject([{ host: B_HOST, secrets: ['tokenB'] }]);
  });

  it('H14: an update of a changed row keeps no secret for it and ends in no unnamed error', async () => {
    const id = await a.create({
      connector: nameDef.key,
      settings: { account: 'customer-a' },
      secrets: { token: A_TOKEN },
    });
    await a.changeRow(id, { settings: { account: 'x@evil' } });
    expect((await a.update(id, { name: 'Renamed' })).status).toBe(200);
    expect(await call(a, id, 'items')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    // The settings stated again without the secret: the box was sealed for another row.
    const settings = { account: 'customer-a' };
    const kept = await a.update(id, { settings });
    expect({ status: kept.status, issues: kept.issues }).toEqual({
      status: 422,
      issues: [{ path: 'secrets', code: 'secrets_unavailable' }],
    });
    // The secret given without the settings is sealed for a row that still names no host.
    expect((await a.update(id, { secrets: { token: A_TOKEN } })).status).toBe(200);
    expect(await call(a, id, 'items')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(vendor.asked).toEqual([]);
    const again = { settings, secrets: { token: A_TOKEN } };
    expect((await a.update(id, again)).status).toBe(200);
    expect(await call(a, id, 'items')).toMatchObject({ ok: true });
    expect(vendor.seen).toMatchObject([{ host: A_HOST, secrets: ['tokenA'] }]);
  });

  it('H14: the token store opens the box of a row only on the host its settings give', async () => {
    for (const [def, own, host] of [
      [nameDef, { account: 'customer-a' }, A_HOST],
      [regionDef, { region: 'eu' }, REGIONS.eu.api],
    ] as const) {
      const id = await a.create({ connector: def.key, settings: own });
      const made = await readConnection(a.db, id);
      if (made === null) throw new Error('no such connection');
      // Sealed for whatever row it is put in: what refuses is the comparison of the hosts alone.
      const sealed = (change: { host?: string; settings?: JsonObject }) => {
        const row = { ...made, ...change };
        const tokens = { oauthAccessToken: A_TOKEN, oauthRefreshToken: B_TOKEN };
        return { ...row, secretBox: sealSecrets(row.tenantId, boxOwner(row), tokens) };
      };
      expect(openTokens(sealed({}), def)).toEqual({ accessToken: A_TOKEN, refreshToken: B_TOKEN });
      const changes: { host?: string; settings?: JsonObject }[] = [
        { host: 'evil.example' },
        { host: `${host}.` },
        { settings: {} },
        { settings: { account: 'x@evil', region: 'constructor' } },
        { settings: { account: 'customer-b', region: 'us' } },
      ];
      for (const change of changes) {
        const open = () => openTokens(sealed(change), def);
        expect(open, JSON.stringify(change)).toThrow(SecretsUnavailableError);
      }
      expect(() => openTokens(sealed({}), twinDef)).toThrow(SecretsUnavailableError);
    }
    // A host from a base URL has no tokens, as before.
    const http = connectorTypes().find((def) => def.key === 'http') as ConnectorDef;
    const id = await a.create({
      connector: 'http',
      settings: { baseUrl: `https://${A_HOST}/v1`, auth: 'bearer' },
      secrets: { token: A_TOKEN },
    });
    const row = await readConnection(a.db, id);
    expect(() => openTokens(row as NonNullable<typeof row>, http)).toThrow(SecretsUnavailableError);
  });
});

/** A connection of the workspace, signed in at the vendor; its token runs out in 30 seconds. */
async function signedIn(
  ws: AccountWorkspace,
  def: ConnectorDef,
  settings: JsonObject,
  given?: string,
): Promise<string> {
  const id = await ws.create({
    connector: def.key,
    settings,
    ...(given === undefined ? {} : { id: given }),
  });
  const { url, state } = await ws.startSignIn(id);
  expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
  await ws.asMigrator(
    `update tenant.integration_oauth
        set expires_at = now() + interval '30 seconds', connected_at = now() - interval '10 minutes'
      where tenant_id = $1::uuid and connection_id = $2::uuid`,
    [ws.tenantId, id],
  );
  return id;
}
const refresh = (ws: AccountWorkspace, id: string) =>
  refreshConnection(ws.db, ws.actor, id, { within: 60, features: ws.features });
async function rowOf(ws: AccountWorkspace, id: string) {
  const row = await readConnection(ws.db, id);
  if (row === null) throw new Error('no such connection');
  return row;
}

describe('a signed-in connection changed in its row only', () => {
  const NAMED = {
    def: signedNameDef,
    own: { account: 'customer-a' },
    other: { settings: { account: 'customer-b' }, host: B_HOST },
  };
  const LISTED = {
    def: signedRegionDef,
    own: { region: 'eu' },
    other: { settings: { region: 'us' }, host: REGIONS.us.api },
  };

  for (const { def, own, other } of [NAMED, LISTED]) {
    const form = def === signedNameDef ? 'a typed name' : 'a closed list';
    /** The row fits a host again only when both columns were changed to one account. */
    const changes: [string, { host?: string; settings?: JsonObject }, boolean][] = [
      ['the settings alone', { settings: other.settings }, false],
      ['the host column alone', { host: other.host }, false],
      ['a host outside the constants', { host: 'evil.example' }, false],
      ['a name that is none', { settings: { account: 'x@evil', region: 'constructor' } }, false],
      ['the setting gone', { settings: {} }, false],
      ["both, to the other customer's account", other, true],
    ];

    it(`O07: ${form}: the call, the refresh, the start, the finish and the revoke are refused, and nothing is sent`, async () => {
      for (const [what, change, fits] of changes) {
        const id = await signedIn(a, def, own);
        const opened = await a.startSignIn(id);
        const code = vendor.codeFor(opened.url);
        const { secretBox } = await rowOf(a, id);
        await a.changeRow(id, change);
        vendor.asked.length = 0;

        const unavailable = { ok: false, code: 'secrets_unavailable' };
        expect(await call(a, id, 'own'), what).toMatchObject(unavailable);
        const test = await a.call('connections.test', { id });
        expect(test, what).toMatchObject({ status: 200, data: unavailable });
        expect(await refresh(a, id), what).toEqual({ ...unavailable, transient: false });
        expect(await a.finishSignIn(opened.state, code), what).toBe('oauth_state_invalid');
        expect(await revokeTokens(a.db, id), what).toBe('secrets_unavailable');
        const start = await a.call<{ url?: string; data?: { issues?: unknown } }>(
          'connections.oauth.start',
          { connectionId: id },
        );
        if (fits) {
          // The row names an account like one the tenant could name itself: the person is sent to
          // the sign-in host of the constants, with nothing of the connection in the address.
          expect(start.status, what).toBe(200);
          const host = def === signedNameDef ? SIGN_IN : SIGNED_REGIONS.us.oauth;
          expect(new URL(start.data.url ?? '').host).toBe(host);
        } else {
          expect({ status: start.status, issues: start.data.data?.issues }, what).toEqual({
            status: 422,
            issues: [{ path: 'connectionId', code: 'secrets_unavailable' }],
          });
        }
        expect(vendor.asked, what).toEqual([]);

        // The box is as it was, no lease is left and no failure is marked.
        expect((await rowOf(a, id)).secretBox, what).toEqual(secretBox);
        expect(await a.oauthRow(id), what).toMatchObject({
          refresh_lease_id: null,
          refreshed_at: null,
          refresh_failed_at: null,
        });
        // The removal goes on without the vendor.
        expect((await a.call('connections.remove', { id })).status, what).toBe(200);
        expect(await readConnection(a.db, id), what).toBeNull();
        expect(vendor.asked, what).toEqual([]);
      }
    }, 60_000);

    it(`O07: ${form}: a refresh of a row that fits no host claims no lease and writes nothing`, async () => {
      const id = await signedIn(a, def, own);
      const written = async () => {
        const [row] = await a.asMigrator(
          `select (select count(*)::int from tenant.audit_log
                    where tenant_id = $1::uuid and object_id = $2) as audit,
                  (select count(*)::int from tenant.outbox
                    where tenant_id = $1::uuid and payload->>'connectionId' = $2) as outbox`,
          [a.tenantId, id],
        );
        return row as { audit: number; outbox: number };
      };
      const unavailable = { ok: false, code: 'secrets_unavailable', transient: false };
      const { host } = await rowOf(a, id);
      const before = { rows: await written(), oauth: await a.oauthRow(id) };
      expect(before.rows.audit).toBeGreaterThan(0);
      vendor.asked.length = 0;
      for (const [what, change, fits] of changes) {
        if (fits) continue;
        await a.changeRow(id, change);
        expect(await refresh(a, id), what).toEqual(unavailable);
        expect(await written(), what).toEqual(before.rows);
        expect(await a.oauthRow(id), what).toEqual(before.oauth);
        await a.changeRow(id, { host, settings: own });
      }
      expect(vendor.asked).toEqual([]);
      expect(await refresh(a, id)).toEqual({ ok: true, refreshed: true });
    });

    it(`O07: ${form}: the row as it was works again, at its own host`, async () => {
      const id = await signedIn(a, def, own);
      const { host } = await rowOf(a, id);
      await a.changeRow(id, other);
      expect(await call(a, id, 'own')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
      await a.changeRow(id, { host, settings: own });
      vendor.asked.length = 0;
      expect(await call(a, id, 'own')).toMatchObject({ ok: true });
      const oauth = def === signedNameDef ? SIGN_IN : SIGNED_REGIONS.eu.oauth;
      expect(vendor.asked.map((r) => [r.host, r.hosts])).toEqual([
        [oauth, [oauth]],
        [host, [host]],
      ]);
    });
  }

  it("O07: a sign-in anew on a row moved to the other customer's account keeps no token", async () => {
    const id = await signedIn(a, signedNameDef, NAMED.own);
    const { secretBox } = await rowOf(a, id);
    await a.changeRow(id, NAMED.other);
    const { url, state } = await a.startSignIn(id);
    // The box the row still holds was sealed for the first account, so no token goes beside it.
    expect(await a.finishSignIn(state, vendor.codeFor(url))).toBe('secrets_unavailable');
    expect((await rowOf(a, id)).secretBox).toEqual(secretBox);
  });
});

describe('two tenants with one account at the vendor', () => {
  const settings = { account: 'customer-a' };

  it("O08: neither reads, refreshes, revokes, leases or writes the other's connection", async () => {
    const id = await signedIn(a, signedNameDef, settings);
    await signedIn(b, signedNameDef, settings);
    const before = { row: await rowOf(a, id), oauth: await a.oauthRow(id) };
    vendor.asked.length = 0;
    expect(await readOAuthStatus(b.db, id)).toBeNull();
    expect(await refresh(b, id)).toMatchObject({ ok: false, code: 'connection_missing' });
    expect(await call(b, id, 'own')).toMatchObject({ ok: false, code: 'connection_missing' });
    expect(await revokeTokens(b.db, id)).toBe('none');
    expect(await claimRefreshLease(b.db, b.actor, id, signedNameDef)).toBeNull();
    expect((await b.call('connections.oauth.start', { connectionId: id })).status).toBe(404);
    await expect(
      storeTokens(b.db, b.actor, {
        connectionId: id,
        flow: 'code',
        tokens: { accessToken: 'at-of-b', expiresAt: null, scopes: [] },
        kind: 'connect',
        connector: signedNameDef.key,
        apiHost: A_HOST,
      }),
    ).rejects.toThrow(ConnectionNotFoundError);
    expect({ row: await rowOf(a, id), oauth: await a.oauthRow(id) }).toEqual(before);
    expect(vendor.asked).toEqual([]);
  });

  it("O08: a state of the one finishes nothing in the other's workspace, and stays good in its own", async () => {
    const id = await a.create({ connector: signedNameDef.key, settings });
    // Even under one id: the state belongs to its tenant.
    await b.create({ connector: signedNameDef.key, settings, id });
    const { url, state } = await a.startSignIn(id);
    const code = vendor.codeFor(url);
    expect(await b.finishSignIn(state, code)).toBe('http_400');
    expect(vendor.asked).toEqual([]);
    expect(await b.oauthRow(id)).toBeNull();
    expect(await a.finishSignIn(state, code)).toBe('ok');
    expect(await b.oauthRow(id)).toBeNull();
    expect((await rowOf(b, id)).secretBox).toBeNull();
  });

  it("O08: the hosts sealed in the one tenant's state open in no state of the other", async () => {
    const id = await a.create({ connector: signedNameDef.key, settings });
    await b.create({ connector: signedNameDef.key, settings, id });
    const ofA = await a.startSignIn(id);
    const ofB = await b.startSignIn(id);
    const box = (await platformApi().oauth_state_peek(stateHash(ofA.state)))?.codeVerifierBox;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.oauth_states
            set code_verifier_box = jsonb_set(code_verifier_box, '{connection}', $2::text::jsonb)
          where state_hash = $1`,
        [stateHash(ofB.state), JSON.stringify(box?.connection)],
      ),
    );
    expect(await b.finishSignIn(ofB.state, vendor.codeFor(ofB.url))).toBe('oauth_state_invalid');
    expect(vendor.asked).toEqual([]);
    expect(await a.finishSignIn(ofA.state, vendor.codeFor(ofA.url))).toBe('ok');
  });

  it('O08: a refresh of the one holds no lease of the other, and each sends its own token', async () => {
    const id = await signedIn(a, signedNameDef, settings);
    await signedIn(b, signedNameDef, settings, id);
    const tokens = async (ws: AccountWorkspace) => openTokens(await rowOf(ws, id), signedNameDef);
    vendor.watch('refreshOfA', (await tokens(a)).refreshToken ?? '');
    vendor.watch('refreshOfB', (await tokens(b)).refreshToken ?? '');
    const from = vendor.seen.length;
    const hold = vendor.hold();
    const ofA = refresh(a, id);
    try {
      await hold.reached;
      expect((await a.oauthRow(id))?.refresh_lease_id).not.toBeNull();
      expect((await b.oauthRow(id))?.refresh_lease_id).toBeNull();
      expect(await refresh(b, id)).toEqual({ ok: true, refreshed: true });
    } finally {
      hold.release();
    }
    expect(await ofA).toEqual({ ok: true, refreshed: true });
    const own = (name: string) => ['clientSecret', name, 'refreshToken'].sort();
    expect(vendor.seen.slice(from)).toMatchObject([
      { host: SIGN_IN, secrets: own('refreshOfA') },
      { host: SIGN_IN, secrets: own('refreshOfB') },
    ]);

    vendor.watch('accessOfA', (await tokens(a)).accessToken ?? '');
    vendor.watch('accessOfB', (await tokens(b)).accessToken ?? '');
    expect(await call(a, id, 'own')).toMatchObject({ ok: true });
    expect(await call(b, id, 'own')).toMatchObject({ ok: true });
    expect(vendor.seen.slice(from + 2)).toMatchObject([
      { host: A_HOST, secrets: ['accessOfA', 'accessToken'] },
      { host: A_HOST, secrets: ['accessOfB', 'accessToken'] },
    ]);
  });

  it("O08: the box of the one opens nowhere in the other's row, though id, connector, host and settings are the same", async () => {
    const id = await signedIn(a, signedNameDef, settings);
    await signedIn(b, signedNameDef, settings, id);
    const { secretBox } = await rowOf(a, id);
    await b.asMigrator(
      `update tenant.integration_connections set secret_box = $3::text::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [b.tenantId, id, JSON.stringify(secretBox)],
    );
    expect((await rowOf(b, id)).secretBox).toEqual(secretBox);
    vendor.asked.length = 0;
    expect(await call(b, id, 'own')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(await refresh(b, id)).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(await revokeTokens(b.db, id)).toBe('secrets_unavailable');
    expect(vendor.asked).toEqual([]);
    expect(await call(a, id, 'own')).toMatchObject({ ok: true });
  });
});

describe('a client of the connection', () => {
  /** Salesforce's shape: the sign-in is at the customer's own host. */
  const ownDef = defineConnector({
    ...nameDef,
    key: 'timpvhs04a_k1_own',
    secrets: ['clientId', 'clientSecret'].map((name) => ({ name, labelKey })),
    oauth: {
      client: 'connection',
      flow: 'client_credentials',
      tokenUrl: 'https://{oauth}/token',
      revokeUrl: 'https://{oauth}/revoke',
      scopes: ['read'],
    },
  });
  const settings = { account: 'customer-a' };
  let clients = 0;
  const secretsOfNew = () => {
    clients += 1;
    const { id, secret } = vendor.addClient(`k12-client-${clients}`);
    return { clientId: id, clientSecret: secret };
  };
  const tokenOf = async (ws: AccountWorkspace, id: string) =>
    openTokens(await rowOf(ws, id), ownDef).accessToken;
  /** The audit and outbox rows of the connection. */
  async function written(ws: AccountWorkspace, id: string) {
    const [row] = await ws.asMigrator(
      `select (select count(*)::int from tenant.audit_log
                where tenant_id = $1::uuid and object_id = $2) as audit,
              (select count(*)::int from tenant.outbox
                where tenant_id = $1::uuid and payload->>'connectionId' = $2) as outbox`,
      [ws.tenantId, id],
    );
    return row;
  }

  for (const shared of [false, true]) {
    const which = shared ? 'with one client' : 'with two clients';
    it(`K12: two tenants with one account name, ${which}, share no token and no lease`, async () => {
      const ofA = secretsOfNew();
      const ofB = shared ? ofA : secretsOfNew();
      const input = { connector: ownDef.key, settings };
      const id = await a.create({ ...input, secrets: ofA });
      // Under one id too: nothing but the tenant tells the two connections apart.
      await b.create({ ...input, secrets: ofB, id });

      const hold = vendor.hold();
      const refreshing = refresh(a, id);
      try {
        await hold.reached;
        expect((await a.oauthRow(id))?.refresh_lease_id).not.toBeNull();
        expect(await b.oauthRow(id)).toBeNull();
        expect(await refresh(b, id)).toEqual({ ok: true, refreshed: true });
      } finally {
        hold.release();
      }
      expect(await refreshing).toEqual({ ok: true, refreshed: true });
      const [tokenA = '', tokenB = ''] = [await tokenOf(a, id), await tokenOf(b, id)];
      expect(tokenA).not.toBe(tokenB);
      expect(vendor.clientOf(tokenA)).toBe(ofA.clientId);
      expect(vendor.clientOf(tokenB)).toBe(ofB.clientId);
      vendor.watch('accessOfA', tokenA);
      vendor.watch('accessOfB', tokenB);
      const from = vendor.seen.length;
      expect(await call(a, id, 'own')).toMatchObject({ ok: true });
      expect(await call(b, id, 'own')).toMatchObject({ ok: true });
      expect(vendor.seen.slice(from)).toMatchObject([
        { host: A_HOST, client: ofA.clientId, secrets: ['accessOfA', 'accessToken'] },
        { host: A_HOST, client: ofB.clientId, secrets: ['accessOfB', 'accessToken'] },
      ]);

      // A change of the one's client ends the one's token alone.
      expect((await a.update(id, { secrets: ofA })).status).toBe(200);
      expect(await tokenOf(a, id)).toBeUndefined();
      expect(await tokenOf(b, id)).toBe(tokenB);
      expect(await b.oauthRow(id)).not.toBeNull();
      // The one's client and token open nowhere in the other's row.
      const { secretBox } = await rowOf(a, id);
      await b.asMigrator(
        `update tenant.integration_connections set secret_box = $3::text::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [b.tenantId, id, JSON.stringify(secretBox)],
      );
      await b.asMigrator(
        'delete from tenant.integration_oauth where tenant_id = $1::uuid and connection_id = $2::uuid',
        [b.tenantId, id],
      );
      vendor.asked.length = 0;
      expect(await refresh(b, id)).toMatchObject({ ok: false, code: 'secrets_unavailable' });
      expect(await call(b, id, 'own')).toMatchObject({ ok: false, code: 'secrets_unavailable' });
      expect(await b.oauthRow(id)).toBeNull();
      expect(vendor.asked).toEqual([]);
    });
  }

  it('a tenantId changed in the database only: secrets_unavailable, with no lease, no audit row and nothing sent', async () => {
    const unavailable = { ok: false, code: 'secrets_unavailable', transient: false };
    const changed = { settings: { ...settings, tenantId: 'another' } };
    const input = { connector: ownDef.key, settings: { ...settings, tenantId: 'mine' } };
    for (const state of ['no token yet', 'a token that runs out', 'a good token']) {
      const id = await a.create({ ...input, secrets: secretsOfNew() });
      if (state !== 'no token yet') await refresh(a, id);
      if (state === 'a token that runs out') {
        await a.asMigrator(
          `update tenant.integration_oauth set expires_at = now() + interval '30 seconds'
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [a.tenantId, id],
        );
      }
      await a.changeRow(id, changed);
      const before = { oauth: await a.oauthRow(id), rows: await written(a, id) };
      vendor.asked.length = 0;
      expect(await call(a, id, 'own'), state).toMatchObject(unavailable);
      if (state !== 'a good token') expect(await refresh(a, id), state).toEqual(unavailable);
      expect(await revokeTokens(a.db, id), state).toBe('secrets_unavailable');
      expect({ oauth: await a.oauthRow(id), rows: await written(a, id) }, state).toEqual(before);
      expect(vendor.asked, state).toEqual([]);
      // The row as it was works again.
      await a.changeRow(id, { settings: input.settings });
      expect(await call(a, id, 'own'), state).toMatchObject({ ok: true });
    }
  });

  it('a tenantId changed in the database only between the first read and the claim: the same, the lease given back', async () => {
    const id = await a.create({ connector: ownDef.key, settings, secrets: secretsOfNew() });
    const stop = stopBeforeClaim(id);
    const refreshing = refresh(a, id);
    try {
      await stop.reached;
      await a.changeRow(id, { settings: { ...settings, tenantId: 'another' } });
    } finally {
      stop.release();
    }
    expect(await refreshing).toEqual({ ok: false, code: 'secrets_unavailable', transient: false });
    expect(vendor.asked).toEqual([]);
    expect(await a.oauthRow(id)).toMatchObject({
      refresh_lease_id: null,
      refresh_lease_until: null,
      connected_at: null,
      refresh_failed_at: null,
    });
  });
});
