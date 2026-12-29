// The connectors `airtable_signin` and `airtable` through the real gate, against the made-up Airtable
// of fakes/airtable.ts: what each operation asks for and gives back, every input they refuse, that no
// secret comes out of them, which key opens what, and that they do nothing but read. What a vendor's
// answer must be is written from the pages in autobuild/reports/TIMPVAS01.md. The source that uses
// them is tested on its own.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FEATURES, type FeatureKey, type Json, type JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  type ConnectorCallSource,
  type ConnectorDef,
  callConnector,
  createConnection,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  readConnection,
} from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import {
  AIRTABLE_HOST,
  airtable,
  airtableProblem,
  airtableSignin,
} from '../../../src/connectors/types/airtable.ts';
import { platformAppHost } from '../../../src/domain.ts';
import type { IntakeSource } from '../../../src/intake/sources/index.ts';
import { askSource, openSource } from '../../../src/intake/sources/run.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { type FakeVendor, startFakeVendor } from '../../connectors/oauth-fake.ts';
import {
  AIRTABLE,
  AIRTABLE_TOKEN,
  type AirtableOptions,
  airtableVendor,
  airtableWorld,
  boat,
  FIELD,
  visit,
} from './fakes/airtable.ts';
import {
  badRequest,
  type FakeEntry,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type SourceFake,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const API = `https://${AIRTABLE_HOST}`;
const { BOAT_YARD, PRIVATE, CLUBHOUSE, BOATS, VISITS, ODDITIES } = AIRTABLE;
const fake: SourceFake = { ...airtableVendor, objects: [], notices: [] };

/** A source that asks only whose account it is. */
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const reader: IntakeSource = {
  key: 'airtable',
  feature: 'intake.airtable',
  connectors: ['airtable_signin', 'airtable'],
  kind: 'sheet',
  operations: ['import_account', 'import_bases', 'import_tables', 'import_page'],
  params: [],
  pace: { minIntervalMs: 0, pageSize: 100, maxCalls: 1, timeoutMs: 6_000 },
  async account(ctx) {
    const got = await ctx.call('import_account', {});
    return got.ok ? { ok: true, value: { id: got.value.id as string, label: null } } : got;
  },
  objects: none,
  fields: none,
  read: none,
};

type EntryKey = 'airtable_signin' | 'airtable';
const ENTRIES: readonly EntryKey[] = ['airtable_signin', 'airtable'];
const DEFS: Readonly<Record<EntryKey, ConnectorDef>> = {
  airtable_signin: airtableSignin,
  airtable,
};
const PLACEHOLDERS: Readonly<Record<EntryKey, string>> = {
  airtable_signin: 'Bearer {{secret:oauthAccessToken}}',
  airtable: 'Bearer {{secret:token}}',
};
const entryOf = (key: EntryKey): FakeEntry => {
  const found = fake.entries.find((entry) => entry.connector === key);
  if (found === undefined) throw new Error(`the fake has no entry ${key}`);
  return found;
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
afterEach(async () => {
  await s?.close();
});

async function begin(key: EntryKey, options: AirtableOptions = {}): Promise<void> {
  s = await startSource(
    reader,
    { ...fake, world: () => airtableWorld(options) },
    { entry: entryOf(key) },
  );
}

const call = (
  operation: string,
  input: JsonObject = {},
  features: readonly string[] = s.features,
  source: ConnectorCallSource = 'import',
) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    source,
    features,
  });

interface Page {
  rows: JsonObject[];
  next?: string;
  empty?: true;
}

/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const got = await call(operation, input);
  if (!got.ok) throw new Error(`${operation} answers ${got.code}`);
  return got.output;
}
const page = async (operation: string, input: JsonObject = {}): Promise<Page> =>
  (await output(operation, input)) as unknown as Page;
const ids = (of: Page): Json[] => of.rows.map((row) => row.id ?? null);

/** The method, the path and the query of the last request, as the vendor got them. */
function asked() {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return { method: got.method, path: got.path, query: got.query, body: got.body };
}
const get = (path: string, query: Record<string, string> = {}) => ({
  method: 'GET',
  path,
  query,
  body: '',
});

/** The vendor answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const saysText =
  (body: string, status: number): Fault =>
  () => ({ status, headers: { 'content-type': 'text/html' }, body });

const operationOf = (key: EntryKey, operation: string) => {
  const found = DEFS[key].operations.find((o) => o.key === operation);
  if (found === undefined) throw new Error(`no operation ${operation}`);
  return found;
};
const view = { host: AIRTABLE_HOST, settings: {} };
/** The text of a `connectors:` label key in the catalog. */
function catalogText(key: string): unknown {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as object;
  const [ns = '', path = ''] = key.split(':');
  return [ns, ...path.split('.')].reduce<unknown>(
    (node, part) => (node as Record<string, unknown> | undefined)?.[part],
    en,
  );
}

const PAGE_INPUT = { base: BOAT_YARD, table: BOATS, size: 100 };
/** One good input of every operation; the first three give rows. */
const ROWS: readonly [operation: string, input: JsonObject, list: string][] = [
  ['import_bases', {}, 'bases'],
  ['import_tables', { base: BOAT_YARD }, 'tables'],
  ['import_page', PAGE_INPUT, 'records'],
];
const ALL: readonly [operation: string, input: JsonObject][] = [
  ...ROWS.map(([operation, input]): [string, JsonObject] => [operation, input]),
  ['import_account', {}],
  ['current_user', {}],
];
const BAD_ANSWER = { error: 'bad_answer' };

/** An answer nobody can read: a code of the source, and for the test of a connection a failed call. */
async function isBad(operation: string, input: JsonObject, what: string): Promise<void> {
  const want =
    operation === 'current_user'
      ? { ok: false, code: 'invalid_answer' }
      : { ok: true, output: BAD_ANSWER };
  expect(await call(operation, input), what).toMatchObject(want);
}

describe('registered', () => {
  const OPERATIONS = [
    'import_account',
    'import_bases',
    'import_tables',
    'import_page',
    'current_user',
  ];

  it('as two entries of the same operations, each with its hosts, its secret and its key', () => {
    expect(getConnector('airtable_signin')).toBe(airtableSignin);
    expect(getConnector('airtable')).toBe(airtable);
    expect(airtableSignin.hosts).toEqual({ fixed: ['api.airtable.com', 'airtable.com'] });
    expect(airtable.hosts).toEqual({ fixed: ['api.airtable.com'] });
    expect([airtableSignin.feature, airtable.feature]).toEqual([
      'intake.airtable',
      'intake.airtable_token',
    ]);
    expect(airtableSignin.secrets).toEqual([]);
    expect(airtable.secrets.map((secret) => secret.name)).toEqual(['token']);
    expect(airtable.oauth).toBeUndefined();
    expect(airtableSignin.oauth).toStrictEqual({
      flow: 'code',
      authorizeUrl: 'https://airtable.com/oauth2/v1/authorize',
      tokenUrl: 'https://airtable.com/oauth2/v1/token',
      clientAuth: 'basic',
      scopes: ['data.records:read', 'schema.bases:read'],
      clientIdEnv: 'OAUTH_AIRTABLE_CLIENT_ID',
      clientSecretEnv: 'OAUTH_AIRTABLE_CLIENT_SECRET',
    });
    for (const def of Object.values(DEFS)) {
      expect(def.settings).toEqual([]);
      expect(def.operations.map((o) => o.key)).toEqual(OPERATIONS);
      expect(def.test).toMatchObject({ operation: 'current_user', input: {} });
      expect([199, 200, 204, 301, 401].map((status) => def.test?.ok?.(status))).toEqual([
        false,
        true,
        true,
        false,
        false,
      ]);
    }
  });

  it('gives no rows to a data source or a scheduled import, no bytes, and declares no output', () => {
    for (const operation of Object.values(DEFS).flatMap((def) => def.operations)) {
      expect(operation.output).toEqual([]);
      expect(operation.rows).toBeUndefined();
      expect(operation.raw).toBeUndefined();
    }
  });

  it('every label is in the catalog, and that of the token says when it may be used', () => {
    for (const def of Object.values(DEFS)) {
      const labels = [
        def.nameKey,
        ...def.secrets.map((secret) => secret.labelKey),
        ...def.operations.flatMap((o) => [o.labelKey, ...o.input.map((field) => field.labelKey)]),
      ];
      for (const label of labels) expect(catalogText(label), label).toEqual(expect.any(String));
    }
    expect(catalogText(airtableSignin.nameKey)).toBe('Airtable (sign in)');
    expect(catalogText(airtable.nameKey)).toBe('Airtable (access token)');
    expect(catalogText(airtable.secrets[0]?.labelKey ?? '')).toBe(
      'Personal access token (only if Airtable has allowed it)',
    );
  });

  it.each(['intake.airtable', 'intake.airtable_token'] as FeatureKey[])(
    '%s is known, off unless granted, and in no plan',
    (key) => {
      const [feature, ...more] = FEATURES.filter((f) => f.key === key);
      expect(more).toEqual([]);
      expect(feature?.description).toMatch(/never writing; off unless granted$/);
      // The plans of the seed name their features one by one.
      expect(readFileSync('tools/seed/platform.mjs', 'utf8')).not.toContain(key);
    },
  );
});

describe.each(ENTRIES)('operations of %s', (key) => {
  beforeEach(() => begin(key));

  /** The header the vendor got, with the secret the connection holds. */
  const isSigned = () => {
    const secret = key === 'airtable' ? AIRTABLE_TOKEN : s.planted.oauthAccessToken;
    expect(s.requests.at(-1)?.headers.authorization).toBe(`Bearer ${secret}`);
    expect(s.requests.at(-1)?.headers.host).toBe('api.airtable.com');
  };

  it.each(['import_account', 'current_user'])(
    '%s says whose account it is, and nothing else of the person',
    async (operation) => {
      expect(await output(operation)).toEqual({ id: airtableVendor.account.id });
      expect(asked()).toEqual(get('/v0/meta/whoami'));
      isSigned();
      const person = {
        id: 'usrSomebody00001',
        email: 'maja@example.com',
        scopes: airtableSignin.oauth?.scopes ?? [],
      };
      s.fault = says(person);
      expect(await output(operation)).toEqual({ id: person.id });
      const odd: Json[] = [{}, { id: null }, { id: 7 }, { id: '' }, [person], 'x', null];
      for (const body of odd) {
        s.fault = says(body);
        await isBad(operation, {}, JSON.stringify(body));
      }
      s.fault = faults.empty(204);
      await isBad(operation, {}, 'a 204');
    },
  );

  it('import_bases gives three members of each base, and the place where the list goes on', async () => {
    const first = await page('import_bases');
    expect(asked()).toEqual(get('/v0/meta/bases'));
    isSigned();
    expect(first).toEqual({
      rows: [
        { id: BOAT_YARD, name: 'Boat yard', permissionLevel: 'create' },
        { id: PRIVATE, name: 'Private', permissionLevel: 'none' },
      ],
      next: `itrTurn0000000001/${PRIVATE}`,
    });
    const last = await page('import_bases', { offset: first.next as string });
    expect(asked()).toEqual(get('/v0/meta/bases', { offset: first.next as string }));
    // The end: no `next` at all.
    expect(last).toEqual({
      rows: [{ id: CLUBHOUSE, name: 'Club "house" 🏠', permissionLevel: 'read' }],
    });
  });

  it('import_bases leaves out what is not asked for, and keeps a level nobody knows', async () => {
    const base = { id: BOAT_YARD, name: '', permissionLevel: 'captain' };
    s.fault = says({ bases: [{ ...base, owner: 'usrSomebody00001' }] });
    expect(await output('import_bases')).toEqual({ rows: [base] });
  });

  it('import_tables gives the tables as they came', async () => {
    const { rows, ...rest } = await page('import_tables', { base: BOAT_YARD });
    expect(asked()).toEqual(get(`/v0/meta/bases/${BOAT_YARD}/tables`));
    isSigned();
    expect(rest).toEqual({});
    expect(rows.map(({ id, name, primaryFieldId }) => [id, name, primaryFieldId])).toEqual([
      [BOATS, 'Boats', FIELD.boatName],
      [VISITS, 'Visits', FIELD.title],
      [ODDITIES, 'Oddities', FIELD.oddName],
    ]);
    const table = { id: BOATS, name: 'Boats', fields: [{ id: 'fldX' }], views: [], new: { a: 1 } };
    s.fault = says({ tables: [table] });
    expect(await output('import_tables', { base: BOAT_YARD })).toEqual({ rows: [table] });
  });

  it('import_page asks for whole records with the fields by id, and gives them as they came', async () => {
    const input = { base: BOAT_YARD, table: VISITS, size: 2 };
    const query = { pageSize: '2', returnFieldsByFieldId: 'true' };
    const first = await page('import_page', input);
    expect(asked()).toEqual(get(`/v0/${BOAT_YARD}/${VISITS}`, query));
    isSigned();
    expect(first.rows).toHaveLength(2);
    expect(Object.keys(first.rows[0] ?? {}).sort()).toEqual(['createdTime', 'fields', 'id']);
    const second = await page('import_page', { ...input, offset: first.next as string });
    expect(asked().query).toEqual({ ...query, offset: first.next });
    expect(ids(second)).not.toContain(ids(first)[0]);
    // An id nobody would write is the source's to judge, and so is what else a record holds.
    const record = {
      id: '../rec {{secret:token}}',
      createdTime: 5,
      fields: { fldX: [1] },
      x: null,
    };
    s.fault = says({ records: [record] });
    expect(await output('import_page', input)).toEqual({ rows: [record] });
  });

  it.each(ROWS)('%s: a 204 and a 304 without a body say so', async (operation, input) => {
    for (const status of [204, 304]) {
      s.fault = faults.empty(status);
      expect(await output(operation, input)).toEqual({ rows: [], empty: true });
    }
  });

  it.each(ROWS)(
    '%s: an empty list is one, a missing list is none',
    async (operation, input, list) => {
      s.fault = says({ [list]: [] });
      expect(await output(operation, input)).toEqual({ rows: [] });
      const good = { id: list === 'bases' ? BOAT_YARD : BOATS, name: 'x', permissionLevel: 'read' };
      const odd: Json[] = [
        {},
        [],
        null,
        'x',
        { [list]: null },
        { [list]: {} },
        { [list]: 'x' },
        { [list]: [good, null] },
        { [list]: [good, 'x'] },
        { [list]: [good, [good]] },
        { error: { type: 'NOT_FOUND' } },
      ];
      for (const body of odd) {
        s.fault = says(body);
        expect(await output(operation, input), JSON.stringify(body)).toEqual(BAD_ANSWER);
      }
    },
  );

  it('an id of a base or a table that could not stand in a path is no answer', async () => {
    const base = { id: BOAT_YARD, name: 'x', permissionLevel: 'read' };
    const wrong: Json[] = [
      null,
      7,
      '',
      'app',
      'meta',
      BOAT_YARD.toUpperCase(),
      `${BOAT_YARD}/${BOATS}`,
      `${BOAT_YARD}?x=1`,
      `${BOAT_YARD}\n`,
      '../meta',
      'app{{secret:token}}',
      `app${'a'.repeat(61)}`,
      `tbl${'a'.repeat(61)}`,
      'tbl../whoami',
    ];
    for (const id of wrong) {
      s.fault = says({ bases: [base, { ...base, id }] });
      expect(await output('import_bases'), String(id)).toEqual(BAD_ANSWER);
      s.fault = says({ tables: [{ id: BOATS, name: 'x' }, { id }] });
      expect(await output('import_tables', { base: BOAT_YARD }), String(id)).toEqual(BAD_ANSWER);
    }
    for (const row of [{ ...base, name: null }, { ...base, permissionLevel: 1 }, { id: base.id }]) {
      s.fault = says({ bases: [row] });
      expect(await output('import_bases')).toEqual(BAD_ANSWER);
    }
  });

  it.each(ALL)('%s %j never throws: bad_answer, or a test that fails', async (operation, input) => {
    const levels = `{"records":${'['.repeat(10_000)}${']'.repeat(10_000)}}`;
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'half a text': faults.halfText(),
      'nothing in a 200': faults.empty(200),
      '10,000 levels': saysText(levels, 200),
      'broken UTF-8': () => ({ status: 200, body: Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x7d]) }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      await isBad(operation, input, what);
    }
  });
});

describe('inputs', () => {
  /** What no operation takes in place of an id. */
  const HOSTILE: (Json | undefined)[] = [
    undefined,
    null,
    '',
    'app',
    'tbl',
    'meta',
    'meta/whoami',
    'Boats',
    '../meta/whoami',
    `${BOAT_YARD}/${BOATS}`,
    `${BOATS}/${boat(1)}`,
    `${BOAT_YARD}?maxRecords=1`,
    `${BOATS}?view=x`,
    `${BOAT_YARD}#`,
    `${BOATS}#`,
    `${BOAT_YARD}%2F..`,
    `${BOATS}%2e%2e`,
    ` ${BOAT_YARD}`,
    `${BOATS} `,
    `${BOAT_YARD}\n`,
    `${BOATS}\r\nx-sent-by: y`,
    `${BOATS}\u0000`,
    'app{{secret:token}}',
    'tbl{{secret:token}}',
    'https://foreign.example.com/x',
    '//foreign.example.com',
    'appå1',
    'tblå1',
    `app${'a'.repeat(61)}`,
    `tbl${'a'.repeat(61)}`,
    BOAT_YARD.toUpperCase(),
    '__proto__',
    7,
    true,
    [BOAT_YARD],
    [BOATS],
    { id: BOATS },
  ];
  const BAD_OFFSETS: Json[] = [
    '',
    ' ',
    'a b',
    ' itrA/recB',
    'itrA/recB\n',
    'a\r\nb',
    'a\u0000',
    'a\u007f',
    'a\tb',
    '{',
    '}',
    '{{secret:token}}',
    '{{secret:oauthAccessToken}}',
    'å',
    '🚤',
    'a'.repeat(4097),
    5,
    true,
    ['a'],
    { a: 1 },
  ];
  type Bad = [operation: string, input: JsonObject, path: string, code: string];
  const BAD: Bad[] = [
    ...HOSTILE.flatMap((bad): Bad[] => [
      ['import_tables', { base: bad as Json }, 'base', 'invalid_id'],
      ['import_page', { ...PAGE_INPUT, base: bad as Json }, 'base', 'invalid_id'],
      ['import_page', { ...PAGE_INPUT, table: bad as Json }, 'table', 'invalid_id'],
    ]),
    // The one kind of id in the place of the other.
    ['import_tables', { base: BOATS }, 'base', 'invalid_id'],
    ['import_page', { ...PAGE_INPUT, base: BOATS }, 'base', 'invalid_id'],
    ['import_page', { ...PAGE_INPUT, table: BOAT_YARD }, 'table', 'invalid_id'],
    ...[undefined, null, 0, -1, 101, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '100', [5]].map(
      (bad): Bad => ['import_page', { ...PAGE_INPUT, size: bad as Json }, 'size', 'invalid_number'],
    ),
    ...BAD_OFFSETS.flatMap((bad): Bad[] => [
      ['import_bases', { offset: bad }, 'offset', 'invalid_offset'],
      ['import_page', { ...PAGE_INPUT, offset: bad }, 'offset', 'invalid_offset'],
    ]),
    // What would hide records or fields, a place to go to, a method, a header or a body.
    ...ALL.flatMap(([operation, input]) =>
      [
        ...['view', 'sort', 'fields', 'fields[]', 'maxRecords', 'filterByFormula', 'pageSize'],
        ...['path', 'url', 'host', 'baseUrl', 'method', 'headers', 'body', 'query', 'include'],
      ].map((name): Bad => [operation, { ...input, [name]: 'x' }, name, 'unknown_input']),
    ),
    ['import_account', { offset: 'a' }, 'offset', 'unknown_input'],
    ['current_user', { base: BOAT_YARD }, 'base', 'unknown_input'],
    ['import_bases', { base: BOAT_YARD }, 'base', 'unknown_input'],
    ['import_tables', { base: BOAT_YARD, offset: 'a' }, 'offset', 'unknown_input'],
    ['import_tables', { base: BOAT_YARD, table: BOATS }, 'table', 'unknown_input'],
  ];

  it.each(ENTRIES)('%s refuses every bad one, naming the input and not its value', (key) => {
    expect(BAD.length).toBeGreaterThan(200);
    for (const [operation, input, path, code] of BAD) {
      const what = `${operation} ${JSON.stringify(input)}`;
      let error: unknown;
      try {
        operationOf(key, operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      const { path: at, code: why, message } = error as ConnectorInputError;
      expect([at, why], what).toEqual([path, code]);
      expect(message, what).toBe(`connector input refused: ${code} at ${path}`);
    }
  });

  it.each(ENTRIES)('%s: a refusal makes no request and no call record', async (key) => {
    await begin(key);
    for (const [operation, input] of BAD) {
      expect(await call(operation, input), `${operation} ${JSON.stringify(input)}`).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(await call('import_everything')).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(s.handed).toEqual([]);
    expect(s.requests).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  });

  it('takes null as left out, and every edge of a limit', () => {
    const [base, table] = [`app${'a'.repeat(60)}`, `tbl${'Z'.repeat(60)}`];
    const good: [string, JsonObject, string][] = [
      ['import_bases', { offset: null, view: null }, '/v0/meta/bases'],
      ['import_tables', { base: 'app1' }, '/v0/meta/bases/app1/tables'],
      [
        'import_page',
        { base, table, size: 1, offset: null },
        `/v0/${base}/${table}?pageSize=1&returnFieldsByFieldId=true`,
      ],
    ];
    for (const [operation, input, address] of good) {
      expect(operationOf('airtable', operation).build(view, input).url).toBe(`${API}${address}`);
    }
  });
});

describe('offsets', () => {
  const PRINTABLE = Array.from({ length: 0x7f - 0x21 }, (_, i) => String.fromCharCode(0x21 + i));
  /** Every sign an offset may hold. */
  const SIGNS = PRINTABLE.filter((sign) => sign !== '{' && sign !== '}').join('');
  const LISTS = ROWS.filter(([operation]) => operation !== 'import_tables');

  it.each(LISTS)(
    '%s: all allowed signs come and go as one value',
    async (operation, input, list) => {
      await begin('airtable_signin');
      expect(SIGNS).toHaveLength(92);
      s.fault = says({ [list]: [], offset: SIGNS });
      const first = await page(operation, input);
      const before = asked().query;
      expect(first.next).toBe(SIGNS);
      const second = await page(operation, { ...input, offset: first.next as string });
      expect(second.next).toBe(SIGNS);
      expect(s.requests).toHaveLength(2);
      expect(asked().query).toEqual({ ...before, offset: SIGNS });
      // One parameter, whatever `&`, `=`, `#`, `+` and `%` are in it.
      const sent = [...new URL(`${API}${s.requests[1]?.url}`).searchParams];
      expect(sent.filter(([name]) => name === 'offset')).toEqual([['offset', SIGNS]]);
      expect(sent).toHaveLength(Object.keys(before).length + 1);
    },
  );

  it.each(LISTS)('%s: the longest one stays within the address', async (operation, input, list) => {
    await begin('airtable');
    const longest = '%'.repeat(4096);
    s.fault = says({ [list]: [], offset: longest });
    expect(await output(operation, { ...input, offset: longest })).toEqual({
      rows: [],
      next: longest,
    });
    expect(`${API}${s.requests[0]?.url}`.length).toBeLessThan(16_000);
  });

  it.each(LISTS)('%s: another form in an answer is no answer', async (operation, input, list) => {
    await begin('airtable');
    const odd: Json[] = [
      null,
      '',
      5,
      true,
      ['a'],
      { a: 1 },
      'a b',
      'a\r\nb',
      '{{secret:token}}',
      '}',
      'å',
      'a'.repeat(4097),
    ];
    for (const offset of odd) {
      s.fault = says({ [list]: [], offset });
      expect(await output(operation, input), JSON.stringify(offset)).toEqual(BAD_ANSWER);
    }
  });

  it('tables that go on, which no page tells of, are never taken as whole', async () => {
    await begin('airtable');
    s.fault = says({ tables: [{ id: BOATS }], offset: 'itrA/tblB' });
    expect(await output('import_tables', { base: BOAT_YARD })).toEqual(BAD_ANSWER);
  });

  it('340 records come in four pages, each once', async () => {
    await begin('airtable_signin');
    const sizes: number[] = [];
    const seen: Json[] = [];
    let offset: string | null = null;
    do {
      const got: Page = await page('import_page', { ...PAGE_INPUT, offset });
      sizes.push(got.rows.length);
      seen.push(...ids(got));
      offset = got.next ?? null;
    } while (offset !== null);
    expect(sizes).toEqual([100, 100, 100, 40]);
    expect([...seen].sort()).toEqual(Array.from({ length: 340 }, (_, i) => boat(i + 1)));
  });
});

describe('refusals', () => {
  const SPENT = 'PUBLIC_API_BILLING_LIMIT_EXCEEDED';
  const GONE = 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE';
  const MISSING = 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND';
  const forms = (word: string): Json[] => [
    { error: { type: word, message: 'a text of the vendor' } },
    { errors: [{ error: word, message: 'a text of the vendor' }] },
  ];
  type Case = [status: number, body: Json, code: string | null];
  const ODD_BODIES: Json[] = [
    ...[null, 'x', 7, [], {}],
    { error: null },
    { errors: SPENT },
    { errors: [null, SPENT] },
  ];
  const CASES: Case[] = [
    ...forms(SPENT).map((body): Case => [429, body, 'quota_spent']),
    ...['RATE_LIMIT_REACHED', 'TOO_MANY_REQUESTS', 'SOMETHING_NEW', GONE, MISSING]
      .flatMap(forms)
      .map((body): Case => [429, body, 'rate_limited']),
    ...ODD_BODIES.map((body): Case => [429, body, 'rate_limited']),
    [422, { error: { type: GONE } }, 'cursor_expired'],
    [422, { error: { type: 'INVALID_REQUEST_UNKNOWN' } }, null],
    [422, { error: { type: SPENT } }, null],
    [422, null, null],
    [403, { error: { type: MISSING } }, 'not_allowed'],
    [403, { error: { type: 'INVALID_PERMISSIONS' } }, null],
    [403, null, null],
    // A word of one status under another says nothing.
    ...[400, 401, 404, 406, 413, 500, 502, 503].flatMap((status) =>
      [SPENT, GONE, MISSING].map((type): Case => [status, { error: { type } }, null]),
    ),
    [404, { error: 'NOT_FOUND' }, null],
  ];

  it('airtableProblem names what the status alone does not say', () => {
    for (const [status, body, code] of CASES) {
      expect(airtableProblem(status, body), `${status} ${JSON.stringify(body)}`).toBe(code);
    }
    expect(new Set(CASES.map(([, , code]) => code))).toEqual(
      new Set(['quota_spent', 'rate_limited', 'cursor_expired', 'not_allowed', null]),
    );
  });

  it('every operation gives it as `{ error }` and nothing of the vendor', async () => {
    await begin('airtable_signin');
    for (const [operation, input] of ALL) {
      for (const [status, body, code] of CASES.filter(([, , c], i) => c !== null || i % 5 === 0)) {
        s.fault = says(body, status);
        const got = await call(operation, input);
        const what = `${operation} ${status} ${JSON.stringify(body)}`;
        expect(got, what).toMatchObject({ ok: false, code: `http_${status}`, status });
        expect(!got.ok && got.detail, what).toEqual(code === null ? undefined : { error: code });
        expect(textOf(got), what).not.toContain('a text of the vendor');
      }
    }
  });

  it('a body that is no JSON, or half of one, leaves what the status says', async () => {
    await begin('airtable');
    const page_ = '<!doctype html><title>Blocked</title>';
    const cases: [number, string, Json | undefined][] = [
      [406, page_, undefined],
      [401, '', undefined],
      [403, page_, undefined],
      [403, `{"error":{"type":"${MISSING}"`, undefined],
      [404, page_, undefined],
      [422, '', undefined],
      [429, page_, { error: 'rate_limited' }],
      [429, `{"error":{"type":"${SPENT}"`, { error: 'rate_limited' }],
      [503, page_, undefined],
    ];
    for (const [status, body, detail] of cases) {
      s.fault = saysText(body, status);
      const got = await call('import_page', PAGE_INPUT);
      expect(got).toMatchObject({ ok: false, code: `http_${status}`, status });
      expect(!got.ok && got.detail, `${status} ${body}`).toEqual(detail);
    }
  });

  it.each([
    ['error', 'rate_limited'],
    ['errors', 'rate_limited'],
    ['spent', 'quota_spent'],
  ] as const)('the made-up Airtable refuses in the form %s: %s', async (form, code) => {
    await begin('airtable_signin', { tooFast: { form, count: 1 } });
    expect(await call('import_page', PAGE_INPUT)).toMatchObject({
      ok: false,
      code: 'http_429',
      transient: true,
      detail: { error: code },
    });
    expect((await page('import_page', PAGE_INPUT)).rows).toHaveLength(100);
  });

  it('a base without the right, a table that is gone and an offset no longer taken', async () => {
    await begin('airtable', { lostTable: { table: VISITS, from: 1 } });
    const notAllowed = {
      ok: false,
      code: 'http_403',
      status: 403,
      detail: { error: 'not_allowed' },
    };
    expect(await call('import_tables', { base: PRIVATE })).toMatchObject(notAllowed);
    expect(await call('import_page', { ...PAGE_INPUT, table: VISITS })).toMatchObject(notAllowed);
    const { next } = await page('import_page', PAGE_INPUT);
    s.world.expireCursors();
    for (const offset of [next as string, `itrNever/${visit(1)}`]) {
      expect(await call('import_page', { ...PAGE_INPUT, offset })).toMatchObject({
        ok: false,
        code: 'http_422',
        status: 422,
        detail: { error: 'cursor_expired' },
      });
    }
  });

  it.each(ENTRIES)('%s: a token the vendor does not know is its 401', async (key) => {
    await begin(key);
    s.fault = (req) => s.world.answer(req, new Set(['another token']));
    const got = await call('current_user');
    expect(got).toMatchObject({ ok: false, code: 'http_401', status: 401 });
    expect(got).not.toHaveProperty('detail');
  });
});

describe('sign-in', () => {
  const app = testApp();
  const TOKEN_URL = 'https://airtable.com/oauth2/v1/token';
  const features = ['connectors.core', 'connectors.oauth', 'intake.airtable'];
  /** A workspace and the person in it who may keep its connections. */
  let ws: { tenantId: string; host: string; db: TenantDb; session: TestSession };
  let actor: Actor;
  let vendor: FakeVendor;

  beforeAll(async () => {
    const world = airtableWorld();
    vendor = await startFakeVendor({
      host: 'airtable.com',
      hosts: [AIRTABLE_HOST],
      tokenUrl: TOKEN_URL,
      redirectUri: oauthRedirectUri() as string,
      other: (req) => world.answer(req, vendor.live.access),
    });
    const name = newId().replaceAll('-', '').slice(-12);
    const email = `airtable${name}@example.test`;
    const { tenantId, host } = await seedTenant({
      subdomain: `at${name}`,
      plan: `at${name}`,
      users: [email],
    });
    for (const feature of features) await grantTenantFeature(tenantId, feature);
    const db = getTenantDb(tenantId);
    const session = await signInAs(email, host);
    actor = { userId: session.userId, staffId: null, requestId: 'timpvas02' };
    const role = newId();
    const grants = { 'config.edit.workflows': true };
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: {
        schemaVersion: 1,
        objects: [
          {
            id: role,
            kind: 'role',
            key: 'x_connects',
            rev: 1,
            body: { name: { en: 'Connects' }, grants, rules: {} },
          },
        ],
      },
    });
    await setUserRoles(db, actor, session.userId, [role]);
    ws = { tenantId, host, db, session };
  }, 120_000);

  beforeEach(() => {
    vendor.reset();
    vendor.stubClientEnv(airtableSignin);
    setEgressForTests(vendor.gate);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    setEgressForTests(null);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.oauth_states where tenant_id = $1::uuid', [ws.tenantId]),
    );
  });

  afterAll(() => vendor?.close());

  const owner = () => app.as(ws.session, ws.host);
  const sent = () => vendor.requests.map((r) => `${r.method} https://${r.headers.host}${r.url}`);
  const basic = () =>
    `Basic ${Buffer.from(`${vendor.clientId}:${vendor.clientSecret}`).toString('base64')}`;

  async function connection(): Promise<string> {
    const id = newId();
    await createConnection(
      ws.db,
      actor,
      {
        id,
        key: `a_${id.replaceAll('-', '').slice(-12)}`,
        name: 'Airtable',
        connector: 'airtable_signin',
        settings: {},
      },
      { features },
    );
    return id;
  }

  /** `connections.oauth.start`, as the settings page asks for it: the address the browser opens. */
  async function start(connectionId: string): Promise<URL> {
    const started = await owner().call('connections.oauth.start', { connectionId });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    return new URL((started.data as { url: string }).url);
  }

  /** The browser's way back with a code, over both hops; the challenge the start sent. */
  async function signIn(connectionId: string): Promise<{ code: string; challenge: string }> {
    const url = await start(connectionId);
    const challenge = url.searchParams.get('code_challenge') ?? '';
    const code = vendor.issueCode(challenge);
    const back = new URLSearchParams({ state: url.searchParams.get('state') ?? '', code });
    const forward = await app.as(null, platformAppHost()).get(`${OAUTH_CALLBACK_PATH}?${back}`);
    expect(forward.status).toBe(302);
    const { search } = new URL(forward.headers.get('location') ?? '');
    const done = await owner().get(`${OAUTH_FINISH_PATH}${search}`);
    expect(done.headers.get('location')).toBe('/settings/connections?oauth=ok');
    return { code, challenge };
  }

  const read = (connectionId: string) =>
    callConnector(ws.db, actor, {
      connectionId,
      operation: 'import_bases',
      input: {},
      source: 'import',
      features,
    });

  it('sends the person to Airtable with the two scopes that read and PKCE', async () => {
    const url = await start(await connection());
    expect(`${url.origin}${url.pathname}`).toBe('https://airtable.com/oauth2/v1/authorize');
    const query = Object.fromEntries(url.searchParams);
    expect([...url.searchParams]).toHaveLength(Object.keys(query).length);
    expect(query).toEqual({
      response_type: 'code',
      client_id: vendor.clientId,
      redirect_uri: oauthRedirectUri(),
      scope: 'data.records:read schema.bases:read',
      state: expect.stringMatching(/^\S{20,}$/),
      code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge_method: 'S256',
    });
    expect(vendor.requests).toEqual([]);
  });

  it('takes the code to the token address with Basic and the verifier, then tests and reads', async () => {
    const id = await connection();
    const { code, challenge } = await signIn(id);
    expect(sent()).toEqual([`POST ${TOKEN_URL}`]);
    const [request] = vendor.requests;
    expect(request?.headers.authorization).toBe(basic());
    expect(request?.headers['content-type']).toMatch(/^application\/x-www-form-urlencoded/);
    const form = Object.fromEntries(new URLSearchParams(request?.body));
    expect(form).toMatchObject({
      grant_type: 'authorization_code',
      code,
      redirect_uri: oauthRedirectUri(),
    });
    expect(form).not.toHaveProperty('client_secret');
    expect(
      createHash('sha256')
        .update(form.code_verifier ?? '')
        .digest('base64url'),
    ).toBe(challenge);

    const tested = await owner().call('connections.test', { id });
    expect(tested.data).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject({ ok: true, output: { rows: [{ id: BOAT_YARD }, {}] } });
    expect(sent().slice(1)).toEqual([
      'GET https://api.airtable.com/v0/meta/whoami',
      'GET https://api.airtable.com/v0/meta/bases',
    ]);
  });

  it('refreshes at the same address with Basic, and reads with the new token', async () => {
    const id = await connection();
    vendor.mode.expiresIn = 30;
    await signIn(id);
    const [first] = vendor.live.refresh;
    vendor.mode.expiresIn = 3_600;
    expect(await read(id)).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject({ ok: true });
    expect(sent().slice(1)).toEqual([
      `POST ${TOKEN_URL}`,
      'GET https://api.airtable.com/v0/meta/bases',
      'GET https://api.airtable.com/v0/meta/bases',
    ]);
    const refresh = vendor.requests[1];
    expect(refresh?.headers.authorization).toBe(basic());
    const form = Object.fromEntries(new URLSearchParams(refresh?.body));
    expect(form).toMatchObject({ grant_type: 'refresh_token', refresh_token: first });
    expect(vendor.live.refresh.has(first as string)).toBe(false);
    // The fake still takes the access token of before, which Airtable ends: so what was sent is looked at.
    const [old, renewed, ...more] = vendor.live.access;
    expect([old === renewed, more]).toEqual([false, []]);
    const bearer = `Bearer ${renewed}`;
    expect(vendor.requests.slice(2).map((r) => r.headers.authorization)).toEqual([bearer, bearer]);
  });

  it('removing the connection asks Airtable nothing: there is no address to end a grant', async () => {
    const id = await connection();
    await signIn(id);
    const before = vendor.requests.length;
    const removed = await owner().call('connections.remove', { id });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(vendor.requests).toHaveLength(before);
    // Our tokens are gone with it.
    expect(await readConnection(ws.db, id)).toBeNull();
    expect(await read(id)).toMatchObject({ ok: false, code: 'connection_missing' });
  });

  it.each(['OAUTH_AIRTABLE_CLIENT_ID', 'OAUTH_AIRTABLE_CLIENT_SECRET'])(
    'without %s no sign-in starts',
    async (name) => {
      const id = await connection();
      vi.stubEnv(name, undefined);
      const res = await owner().call('connections.oauth.start', { connectionId: id });
      expect(res.status).toBe(422);
      expect(JSON.stringify(res.data)).toContain('oauth_not_configured');
      expect(vendor.requests).toEqual([]);
    },
  );
});

describe('switches', () => {
  const BASE_KEYS = ['connectors.core', 'connectors.oauth'];
  const SOURCE = 'intake.airtable';
  const TOKEN = 'intake.airtable_token';
  const SETS: Readonly<Record<string, readonly string[]>> = {
    neither: BASE_KEYS,
    'the source alone': [...BASE_KEYS, SOURCE],
    'the token alone': [...BASE_KEYS, TOKEN],
    both: [...BASE_KEYS, SOURCE, TOKEN],
    'both without connectors.core': ['connectors.oauth', SOURCE, TOKEN],
    'both without connectors.oauth': ['connectors.core', SOURCE, TOKEN],
  };
  /** Which sets open which entry, through the source and by a direct call. */
  const OPEN: Readonly<Record<EntryKey, { source: string[]; direct: string[] }>> = {
    airtable_signin: { source: ['the source alone', 'both'], direct: ['the source alone', 'both'] },
    airtable: {
      source: ['both', 'both without connectors.oauth'],
      // `the token alone` and the one without `connectors.core` are the known gap below.
      direct: [
        'the token alone',
        'both',
        'both without connectors.core',
        'both without connectors.oauth',
      ],
    },
  };
  const ACCOUNT = { id: airtableVendor.account.id, label: null };

  it.each(ENTRIES)('%s through the source: what each set of keys opens', async (key) => {
    await begin(key);
    for (const [set, features] of Object.entries(SETS)) {
      const before = s.requests.length;
      const input = { connectionId: s.connectionId, source: reader, features };
      const opened = await openSource(s.db, s.actor, input);
      if (OPEN[key].source.includes(set)) {
        if (!opened.ok) throw new Error(`${set}: ${opened.code}`);
        const account = await askSource(opened.value, 'account', {});
        expect(account, set).toEqual({ ok: true, value: ACCOUNT });
        expect(s.requests.length, set).toBe(before + 1);
      } else {
        expect(opened, set).toEqual({ ok: false, code: 'connection_off' });
        expect(s.requests.length, set).toBe(before);
      }
    }
  });

  it.each(ENTRIES)('%s by a direct call: what each set of keys opens', async (key) => {
    await begin(key);
    for (const [set, features] of Object.entries(SETS)) {
      for (const [operation, input] of ALL) {
        const before = s.requests.length;
        const got = await call(operation, input, features);
        const open = OPEN[key].direct.includes(set);
        const what = `${set} ${operation}`;
        expect(got, what).toMatchObject(open ? { ok: true } : { ok: false, code: 'connector_off' });
        expect(s.requests.length, what).toBe(before + (open ? 1 : 0));
      }
    }
  });

  it('a connection is made only with the key of its entry', async () => {
    await begin('airtable');
    const make = (key: EntryKey, set: string) =>
      createConnection(
        s.db,
        s.actor,
        {
          id: newId(),
          key: `m_${newId().replaceAll('-', '').slice(-12)}`,
          name: 'Airtable',
          connector: key,
          settings: {},
          secrets: entryOf(key).secrets,
        },
        { features: SETS[set] ?? [] },
      );
    for (const [key, set] of [
      ['airtable', 'neither'],
      ['airtable', 'the source alone'],
      ['airtable_signin', 'neither'],
      ['airtable_signin', 'the token alone'],
    ] as const) {
      await expect(make(key, set), `${key} with ${set}`).rejects.toMatchObject({
        issues: [expect.objectContaining({ code: 'connector_off' })],
      });
    }
    await expect(make('airtable_signin', 'the source alone')).resolves.toBeDefined();
  });

  // Airtable's terms forbid this use without its permission. `createConnection` and `callConnector` ask
  // for the connector's own key only, and both are closed to this track. TIMPVH closes the reading, with
  // `sources: ['import']` on every `import_*`: then the call of `import_page` by a workflow is refused
  // and nothing is asked. The way through the settings page is in airtable-signin-harden.test.ts.
  it('known gap: with the key of the token alone a connection is made, tested, and read by a workflow (turn round when repaired)', async () => {
    await begin('airtable');
    const alone = ['connectors.core', TOKEN];
    const connectionId = newId();
    await createConnection(
      s.db,
      s.actor,
      {
        id: connectionId,
        key: `g_${connectionId.replaceAll('-', '').slice(-12)}`,
        name: 'Airtable',
        connector: 'airtable',
        settings: {},
        secrets: { token: AIRTABLE_TOKEN },
      },
      { features: alone },
    );
    const direct = (operation: string, input: JsonObject, source: ConnectorCallSource) =>
      callConnector(s.db, s.actor, { connectionId, operation, input, source, features: alone });
    expect(await direct('current_user', {}, 'test')).toMatchObject({ ok: true, status: 200 });
    const got = await direct('import_page', PAGE_INPUT, 'workflow');
    expect(got.ok && (got.output.rows as Json[]).length).toBe(100);
    // The source itself stays shut.
    const input = { connectionId, source: reader, features: alone };
    expect(await openSource(s.db, s.actor, input)).toEqual({ ok: false, code: 'connection_off' });
  });
});

describe('secrets', () => {
  it.each(ENTRIES)(
    '%s: none in an output, a detail, a call record or an audit row',
    async (key) => {
      await begin(key);
      const planted = Object.entries(s.planted);
      expect(planted.map(([name]) => name)).toEqual(
        key === 'airtable' ? ['token'] : ['oauthAccessToken', 'oauthRefreshToken'],
      );
      const values = planted.map(([, value]) => value);
      const seen: unknown[] = [];
      let runs = 0;
      const run = async (fault: Fault | null) => {
        s.fault = fault;
        runs += 1;
        for (const [operation, input] of ALL) seen.push(await call(operation, input));
      };
      await run(null);
      await run(faults.echo(fake, values));
      expect(textOf(seen)).toContain('[secret]');
      for (const value of values) {
        await run(faults.edit(fake, { next: value }));
        await run(
          says({ id: value, bases: [], tables: [], records: [{ id: value, [value]: value }] }),
        );
        await run(says(value));
        for (const status of [400, 401, 403, 422, 429, 503]) {
          await run(says({ error: { type: value, message: value } }, status));
          await run(says({ errors: [{ error: value, [value]: value }] }, status));
        }
        seen.push(await call('import_page', { ...PAGE_INPUT, table: value }));
        seen.push(await call('import_page', { ...PAGE_INPUT, [value]: value }));
      }
      const records = await recordsOf(s);
      expect(records.calls).toHaveLength(ALL.length * runs);
      expect(records.audit?.length).toBeGreaterThan(0);
      for (const [name, value] of planted) {
        expect(foundIn(textOf(seen), formsOf(name, value))).toEqual([]);
        expect(foundIn(textOf(records), formsOf(name, value))).toEqual([]);
      }
    },
  );

  it.each(ENTRIES)(
    '%s hands the gate the placeholder, in one header and nowhere else',
    async (key) => {
      await begin(key);
      for (const [operation, input] of ALL) await call(operation, input);
      expect(s.handed).toHaveLength(ALL.length);
      for (const request of s.handed) {
        expect(request.headers).toEqual({ authorization: PLACEHOLDERS[key] });
        expect(`${request.url}${request.body}`).not.toMatch(/secret/);
      }
      const planted = Object.entries(s.planted).flatMap(([name, value]) => formsOf(name, value));
      expect(foundIn(textOf(s.handed), planted)).toEqual([]);
      for (const request of s.requests) expect(foundIn(request.url, planted)).toEqual([]);
    },
  );
});

describe('only reading', () => {
  it.each(ENTRIES)('%s builds a GET to a path that reads, within the limits', (key) => {
    const inputs: Record<string, readonly JsonObject[]> = { ...fake.inputs, current_user: [{}] };
    const { operations } = DEFS[key];
    expect(Object.keys(inputs).sort()).toEqual(operations.map((o) => o.key).sort());
    let built = 0;
    for (const { key: operation, build } of operations) {
      const more = ALL.filter(([name]) => name === operation).map(([, input]) => input);
      for (const input of [...(inputs[operation] ?? []), ...more]) {
        const request = build(view, input);
        expect(
          badRequest(fake, { ...request, body: '', headers: { ...request.headers } }),
        ).toBeNull();
        // No body among them.
        expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method).toBe('GET');
        expect(new URL(request.url).origin).toBe('https://api.airtable.com');
        expect(request.headers).toEqual({ authorization: PLACEHOLDERS[key] });
        expect(request.policy).toEqual({ timeoutMs: 6_000, maxResponseBytes: 4_194_304 });
        built += 1;
      }
    }
    expect(built).toBeGreaterThan(8);
  });

  it('the two entries differ in the header only', () => {
    for (const [operation, input] of ALL) {
      const mine = operationOf('airtable', operation).build(view, input);
      const other = operationOf('airtable_signin', operation).build(view, input);
      expect(other).toEqual({
        ...mine,
        headers: { authorization: PLACEHOLDERS.airtable_signin },
      });
    }
  });

  it.each(ENTRIES)('%s: the vendor receives nothing else, and would refuse it', async (key) => {
    await begin(key);
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.requests).toHaveLength(ALL.length);
    expect(s.badRequests()).toEqual([]);
    expect(new Set(s.requests.map((r) => `${r.method} ${r.headers.host}`))).toEqual(
      new Set(['GET api.airtable.com']),
    );
    const [request] = s.requests;
    if (request === undefined) throw new Error('nothing was sent');
    const token = new Set([Object.values(s.planted)[0] as string]);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(await s.world.answer({ ...request, method }, token)).toMatchObject({ status: 404 });
    }
  });

  it.each(ENTRIES)('%s follows no other address, also none on a host it knows', async (key) => {
    await begin(key);
    const places = ['https://airtable.com/x', 'https://foreign.example.com/', '/v0/meta/bases'];
    for (const location of places) {
      for (const status of [301, 302, 307, 308]) {
        s.fault = () => ({ status, headers: { location }, body: '' });
        const before = s.requests.length;
        expect(await output('import_page', PAGE_INPUT)).toEqual(BAD_ANSWER);
        expect(s.requests.length).toBe(before + 1);
      }
    }
  });
});
