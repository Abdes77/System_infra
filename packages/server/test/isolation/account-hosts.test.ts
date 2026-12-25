// K1, account hosts (docs/design/part-40-sources.md 6.1; case H14 of
// `../connectors/account-cases.ts`): a row of `tenant.integration_connections` changed by a writer
// who holds no key (the migrator, a restored copy) brings no request to another customer's account.
// Two tenants, each with connections to its own account at one fake vendor behind the real gate.
// A row whose settings no longer give its host answers `secrets_unavailable`, also when it holds no
// secret at all, and nothing is sent.
import type { JsonObject } from '@erp/config';
import type { EgressRequest } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  boxOwner,
  type ConnectorDef,
  callConnector,
  connectorTypes,
  defineConnector,
  readConnection,
  SecretsUnavailableError,
  sealSecrets,
} from '../../src/connectors/index.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  HOSTILE_NAMES,
  startAccountVendor,
} from '../connectors/account-support.ts';

const SITE = 'timpvhs02-k1.example.test';
const SUFFIX = `.my.${SITE}`;
const A_HOST = `customer-a${SUFFIX}`;
const B_HOST = `customer-b${SUFFIX}`;
const REGIONS = { eu: { api: `api-eu.${SITE}` }, us: { api: `api-us.${SITE}` } };
const labelKey = 'connectors:x.y';

function define(key: string, account: AccountHosts): ConnectorDef {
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
    ],
    test: { operation: 'open', input: {} },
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
    oauth: [`unused.${SITE}`],
    other: () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' }),
  });
  setEgressForTests(vendor.gate);
  [a, b] = await Promise.all([accountWorkspace(), accountWorkspace()]);
}, 120_000);

beforeEach(() => {
  vendor.reset();
  vendor.watch('tokenA', A_TOKEN);
  vendor.watch('tokenB', B_TOKEN);
});

afterAll(async () => {
  setEgressForTests(null);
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
