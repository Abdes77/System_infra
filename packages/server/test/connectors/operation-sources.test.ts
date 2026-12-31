// Operations for one caller (docs/design/part-40-sources.md 6.5, TIMPVHS06): P01 to P05 and P08 of
// `account-cases.ts` (P06 and P07 are in `../intake/sources/read-error.test.ts`).
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorCallSource,
  type ConnectorDef,
  type ConnectorOperation,
  callConnector,
  connectorTypes,
  defineConnector,
  storeTokens,
} from '../../src/connectors/index.ts';
import { connectorRows } from '../../src/datasources/rows.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  staffConnectorTypes,
  startAccountVendor,
} from './account-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** The built-in connectors, read before this file registers its own. */
const BUILT_IN = [...connectorTypes()];
const importOperations = BUILT_IN.flatMap((def) =>
  def.operations.filter((op) => op.key.startsWith('import_')).map((op) => ({ def, op })),
);

const SOURCES: readonly ConnectorCallSource[] = [
  'test',
  'workflow',
  'schedule',
  'datasource',
  'import',
  'script',
  'inbox',
];

const SITE = 'timpvhs06.example.test';
const API = `api.${SITE}`;
const AUTH = `auth.${SITE}`;
const labelKey = 'connectors:x.y';

const operation = (
  key: string,
  secret: string,
  sources?: readonly ConnectorCallSource[],
): ConnectorOperation => ({
  key,
  labelKey,
  input: [],
  output: [],
  build: () => ({
    method: 'GET',
    url: `https://${API}/ops`,
    headers: { authorization: `Bearer {{secret:${secret}}}` },
  }),
  read: () => ({}),
  ...(sources === undefined ? {} : { sources }),
});

const definition = (key: string, over: Partial<ConnectorDef> = {}): ConnectorDef => ({
  key,
  feature: 'connectors.http',
  nameKey: labelKey,
  hosts: { fixed: [API, AUTH] },
  settings: [],
  secrets: [{ name: 'token', labelKey }],
  operations: [
    operation('open', 'token'),
    operation('for_import', 'token', ['import']),
    operation('for_two', 'token', ['workflow', 'test']),
    operation('for_test', 'token', ['test']),
  ],
  ...over,
});

const plain = defineConnector(definition('timpvhs06_plain'));
const signedIn = defineConnector(
  definition('timpvhs06_signin', {
    secrets: [],
    operations: [
      operation('open', 'oauthAccessToken'),
      operation('for_import', 'oauthAccessToken', ['import']),
    ],
    oauth: {
      flow: 'code',
      authorizeUrl: `https://${AUTH}/authorize`,
      tokenUrl: `https://${AUTH}/token`,
      scopes: ['read'],
      clientIdEnv: 'OAUTH_TIMPVHS06_CLIENT_ID',
      clientSecretEnv: 'OAUTH_TIMPVHS06_CLIENT_SECRET',
    },
  }),
);

let vendor: AccountVendor;
let ws: AccountWorkspace;

beforeAll(async () => {
  vendor = await startAccountVendor({
    api: [API],
    oauth: [AUTH],
    other: () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' }),
  });
  ws = await accountWorkspace({ features: ['intake.pipedrive'] });
}, 60_000);
beforeEach(() => {
  vendor.reset();
  setEgressForTests(vendor.gate);
  vendor.stubClient('OAUTH_TIMPVHS06_CLIENT_ID', 'OAUTH_TIMPVHS06_CLIENT_SECRET');
});
afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await vendor.close();
});

const call = (connectionId: string, name: string, source: ConnectorCallSource) =>
  callConnector(ws.db, ws.actor, {
    connectionId,
    operation: name,
    input: {},
    source,
    features: ws.features,
  });

const connect = () =>
  ws.create({ connector: plain.key, secrets: { token: 'planted-token-55d0a1' } });

const recorded = async (connectionId: string): Promise<number> => {
  const rows = await ws.asMigrator(
    `select 1 from tenant.connector_calls where tenant_id = $1::uuid and connection_id = $2::uuid`,
    [ws.tenantId, connectionId],
  );
  return rows.length;
};

/** A signed-in connection whose token has to be refreshed before the next call. */
async function runningOut(): Promise<string> {
  const connectionId = await ws.create({ connector: signedIn.key });
  await storeTokens(ws.db, ws.actor, {
    connectionId,
    flow: 'code',
    tokens: {
      accessToken: `access-${newId()}`,
      refreshToken: `refresh-${newId()}`,
      expiresAt: new Date(Date.now() + 10_000),
      scopes: ['read'],
    },
    kind: 'connect',
  });
  return connectionId;
}

describe('a caller that is not listed', () => {
  it('P01: invalid_input, with nothing sent and no call record', async () => {
    const connectionId = await connect();
    for (const source of SOURCES.filter((word) => word !== 'import')) {
      expect(await call(connectionId, 'for_import', source)).toMatchObject({
        ok: false,
        code: 'invalid_input',
        transient: false,
      });
    }
    expect(vendor.asked).toEqual([]);
    expect(await recorded(connectionId)).toBe(0);
  });

  it('P01: no token is refreshed for it', async () => {
    const connectionId = await runningOut();
    expect(await call(connectionId, 'for_import', 'workflow')).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(vendor.asked).toEqual([]);
    // The same connection does ask for a new token for a caller that may go on.
    await call(connectionId, 'for_import', 'import');
    expect(vendor.asked.map((request) => request.path)).toEqual(['/token']);
  });
});

describe('a listed caller', () => {
  it('P02: calls the operation, and every caller calls one without a list', async () => {
    const connectionId = await connect();
    const listed: [string, ConnectorCallSource][] = [
      ['for_import', 'import'],
      ['for_two', 'workflow'],
      ['for_two', 'test'],
      ...SOURCES.map((source): [string, ConnectorCallSource] => ['open', source]),
    ];
    for (const [name, source] of listed) {
      expect(await call(connectionId, name, source)).toMatchObject({ ok: true, status: 200 });
    }
    expect(vendor.asked).toHaveLength(listed.length);
  });
});

describe('the built-in connectors', () => {
  it("P03: every import_* operation lists exactly ['import']", () => {
    expect(importOperations.length).toBeGreaterThanOrEqual(7);
    for (const { def, op } of importOperations) {
      expect([def.key, op.key, op.sources]).toEqual([def.key, op.key, ['import']]);
    }
  });

  it("P03: Pipedrive's connection test stays open", () => {
    const pipedrive = BUILT_IN.find((def) => def.key === 'pipedrive');
    expect(pipedrive?.test?.operation).toBe('current_user');
    expect(pipedrive?.operations.find((op) => op.key === 'current_user')?.sources).toBeUndefined();
  });

  it.each([
    ['monday', 'current_user', 6],
    ['notion', 'current_user', 6],
    ['airtable', 'current_user', 4],
    ['airtable_signin', 'current_user', 4],
    ['jobber', 'current_account', 4],
  ])('P03: the connection test of %s stays open too', (key, tested, imports) => {
    const def = BUILT_IN.find((one) => one.key === key);
    const own = importOperations.filter((one) => one.def.key === key);
    expect(own.length).toBeGreaterThanOrEqual(imports);
    expect(def?.test?.operation).toBe(tested);
    expect(def?.operations.find((op) => op.key === tested)?.sources).toBeUndefined();
  });

  // A sign-in is one person's own: its test is for nobody but the test of a connection.
  it.each([
    ['google_sheets', 'check_access', 3],
    ['google_contacts', 'check_access', 4],
    ['microsoft_contacts', 'current_user', 8],
  ])('P03: every operation of %s names its callers, its test only test', (key, tested, imports) => {
    const def = BUILT_IN.find((one) => one.key === key);
    const own = importOperations.filter((one) => one.def.key === key);
    expect(own).toHaveLength(imports);
    expect(def?.operations).toHaveLength(imports + 1);
    expect(def?.test?.operation).toBe(tested);
    expect(def?.operations.find((op) => op.key === tested)?.sources).toEqual(['test']);
  });
});

describe('the lists', () => {
  it('P04: connections.types leaves out what a workflow may not call', async () => {
    const types = await ws.types();
    const keysOf = (key: string) =>
      types.find((type) => type.key === key)?.operations.map((op) => op.key);
    for (const key of ['pipedrive', 'monday', 'notion']) {
      expect(keysOf(key)).toEqual(['current_user']);
    }
    for (const key of ['google_sheets', 'google_contacts', 'microsoft_contacts']) {
      expect(keysOf(key)).toEqual([]);
    }
    expect(keysOf(plain.key)).toEqual(['open', 'for_two']);
    for (const type of types) {
      expect(type.operations.filter((op) => op.key.startsWith('import_'))).toEqual([]);
    }
  });

  it('P04: the staff list shows all of them', async () => {
    const types = await staffConnectorTypes();
    for (const def of [...BUILT_IN, plain]) {
      const shown = types.find((type) => type.key === def.key)?.operations.map((op) => op.key);
      expect(shown).toEqual(def.operations.map((op) => op.key));
    }
  });
});

describe('a definition', () => {
  let made = 0;
  const define = (sources: unknown, over: Partial<ConnectorDef> = {}) => {
    made += 1;
    const op = { ...operation('only', 'token'), sources } as ConnectorOperation;
    return () =>
      defineConnector(definition(`timpvhs06_bad_${made}`, { operations: [op], ...over }));
  };

  it.each([
    ['an empty list', [], /sources is no list of callers/],
    ['a word in place of a list', 'import', /sources is no list of callers/],
    ['null', null, /sources is no list of callers/],
    ['an unknown word', ['import', 'cron'], /sources names an unknown caller/],
    ['a prototype name', ['constructor'], /sources names an unknown caller/],
    ['a list in the list', [['import']], /sources names an unknown caller/],
    ['a repeated word', ['import', 'import'], /sources names a caller twice/],
  ])('P05: with %s is refused', (_name, sources, why) => {
    expect(define(sources)).toThrow(why);
  });

  it('P05: whose tested operation does not list test is refused', () => {
    const test = { operation: 'only', input: {} };
    expect(define(['import'], { test })).toThrow(/tests an operation closed to test/);
    expect(define(['import', 'test'], { test })).not.toThrow();
    expect(define(undefined, { test })).not.toThrow();
  });
});

describe('the rows of data sources', () => {
  const rows = (connectionId: string, name: string, source: 'datasource' | 'import') =>
    connectorRows(ws.db, ws.actor, {
      connectionId,
      operation: name,
      input: {},
      rows: { format: 'json', pointer: '' },
      columns: [],
      maxRows: 1,
      source,
      features: ws.features,
    });

  it('P08: no import_* operation may be read for rows', () => {
    for (const { def, op } of importOperations) {
      expect([def.key, op.key, op.rows]).toEqual([def.key, op.key, undefined]);
    }
  });

  it('P08: a data source or an import schedule reaches none of them', async () => {
    const connectionId = await ws.create({
      connector: 'pipedrive',
      secrets: { token: 'planted-token-55d0a1' },
    });
    const own = importOperations.filter(({ def }) => def.key === 'pipedrive');
    expect(own.length).toBeGreaterThanOrEqual(7);
    for (const { op } of own) {
      for (const source of ['datasource', 'import'] as const) {
        expect(await rows(connectionId, op.key, source)).toMatchObject({
          ok: false,
          code: 'operation_not_allowed',
        });
      }
    }
    expect(vendor.asked).toEqual([]);
  });
});
