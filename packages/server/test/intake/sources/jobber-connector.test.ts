// The connector `jobber` through the real gate, against the made-up Jobber of fakes/jobber.ts: what
// each operation asks for and gives back, every input it refuses, errors that come in a good answer,
// its sign-in with tokens that rotate, and that no token comes out of it. The source that uses it is
// tested on its own (jobber.test.ts).

import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { effectivePolicy } from '@erp/records/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  callConnector,
  createConnection,
  oauthRedirectUri,
  readConnection,
  readOAuthStatus,
} from '../../../src/connectors/index.ts';
import { storeTokens } from '../../../src/connectors/oauth/store.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import { JOBBER_DOCUMENTS, JOBBER_HOST, jobber } from '../../../src/connectors/types/jobber.ts';
import { connectorRows } from '../../../src/datasources/rows.ts';
import { definitionIssues } from '../../../src/import-schedules/definition.ts';
import type { IntakeSource } from '../../../src/intake/sources/index.ts';
import { askSource, openSource } from '../../../src/intake/sources/run.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { type FakeVendor, startFakeVendor } from '../../connectors/oauth-fake.ts';
import { gid, type JobberWorld, jobberFake, jobberWorld } from './fakes/jobber.ts';
import { checkDocument, costOf } from './fakes/jobber-schema.ts';
import {
  badRequest,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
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

const FEATURE_KEYS_ON = ['connectors.core', 'connectors.oauth', 'intake.jobber'];

/** The kit starts a connection for a source; this one only asks for the account. */
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const nobody: IntakeSource = {
  key: 'jobber',
  feature: 'intake.jobber',
  connectors: ['jobber'],
  kind: 'field_service',
  operations: ['import_account'],
  params: [],
  pace: { minIntervalMs: 0, pageSize: 50, maxCalls: 1, timeoutMs: 10_000 },
  account: async (ctx) => {
    const got = await ctx.call('import_account', {});
    if (!got.ok) return { ok: false, code: got.code };
    return { ok: true, value: got.value as { id: string; label: string } };
  },
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
let world: JobberWorld;
beforeAll(prepareKit, 60_000);

/** A signed-in connection of the kit for every test of the describe. */
function withKit(): void {
  beforeEach(async () => {
    s = await startSource(nobody, jobberFake);
    world = s.world as JobberWorld;
  });
  afterEach(() => s.close());
}

const call = (operation: string, input: JsonObject = {}, features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    source: 'import',
    features,
  });

interface Page {
  rows: JsonObject[];
  next?: string;
  total?: number;
  gone?: boolean;
  old?: boolean;
  waitMs?: number;
}

/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const got = await call(operation, input);
  if (!got.ok) throw new Error(`${operation} answers ${got.code}`);
  return got.output;
}
const page = async (operation: string, input: JsonObject = {}): Promise<Page> =>
  (await output(operation, input)) as unknown as Page;
const ids = (rows: JsonObject[]): Json[] => rows.map((row) => row.id ?? null);
const nestedOf = (row: JsonObject | undefined, name: string) =>
  row?.[name] as unknown as { nodes: JsonObject[]; totalCount: number; pageInfo: JsonObject };

/** All pages of a list, to the end the answers name. */
async function whole(operation: string, input: JsonObject): Promise<Page[]> {
  const pages: Page[] = [];
  let cursor: string | null = null;
  do {
    const got: Page = await page(operation, { ...input, cursor });
    pages.push(got);
    cursor = got.next ?? null;
  } while (cursor !== null);
  return pages;
}
const rowsOf = (pages: Page[]) => pages.flatMap((p) => p.rows);

/** What the last request said, as Jobber got it. */
function asked(): { query: string; variables: JsonObject } {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return JSON.parse(got.body);
}

/** Jobber answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Jobber's own answer, changed. */
const changing =
  // biome-ignore lint/suspicious/noExplicitAny: an answer is changed as it comes
    (change: (body: any) => void): Fault =>
    async (_req, real) => {
      const reply = await real();
      if ('hang' in reply) return reply;
      const body = JSON.parse(reply.body as string);
      change(body);
      return { ...reply, body: JSON.stringify(body) };
    };

const operationOf = (key: string) => {
  const found = jobber.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: JOBBER_HOST, settings: {} };
const sentFor = (operation: string, input: JsonObject): { query: string; variables: JsonObject } =>
  JSON.parse(operationOf(operation).build(view, input).body as string);

const LISTS = [
  'clients',
  'properties',
  'requests',
  'quotes',
  'jobs',
  'visits',
  'invoices',
  'users_activated',
  'users_deactivated',
  'quote_lines',
  'client_notes',
];
const SINCE = '2026-03-02T10:29:59Z';
/** One good input of every way to ask for rows. */
const ROWS: readonly [string, JsonObject][] = [
  ...LISTS.map((list): [string, JsonObject] => ['import_page', { list, first: 5 }]),
  ['import_page', { list: 'clients', first: 5, updated_since: SINCE }],
  ['import_page', { list: 'jobs', first: 5, newest_first: true }],
  ['import_page', { list: 'quote_lines', first: 5, ids_only: true }],
  ['import_page', { list: 'client_notes', first: 5, ids_only: true }],
  ['import_rest', { list: 'quote_lines', id: gid('Quote', 20), first: 5 }],
  ['import_rest', { list: 'client_notes', id: gid('Client', 4), first: 5 }],
  ['import_fields', { object: 'clients', kind: 'TEXT' }],
];
const ALL: readonly [string, JsonObject][] = [...ROWS, ['import_account', {}]];

describe('registered', () => {
  withKit();

  it('with the fixed host, no secret of its own and the five operations that read', () => {
    expect(getConnector('jobber')).toBe(jobber);
    expect(jobber.hosts).toEqual({ fixed: ['api.getjobber.com'] });
    expect(jobber.settings).toEqual([]);
    expect(jobber.secrets).toEqual([]);
    expect(jobber.operations.map((o) => o.key)).toEqual([
      'import_page',
      'import_rest',
      'import_fields',
      'import_account',
      'current_account',
    ]);
    for (const operation of jobber.operations) {
      expect(Object.keys(operation).sort()).toEqual([
        'build',
        'input',
        'key',
        'labelKey',
        'output',
        'read',
        // The imports are open to the import alone (TIMPVH).
        ...(operation.key.startsWith('import_') ? ['sources'] : []),
      ]);
      expect(operation.output).toEqual([]);
    }
    expect(jobber.test).toMatchObject({ operation: 'current_account', input: {} });
    expect([199, 200, 204, 301, 401].map((status) => jobber.test?.ok?.(status))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('with a sign-in that sends no scope, the client in the body, and no address to revoke', () => {
    expect(jobber.oauth).toEqual({
      flow: 'code',
      authorizeUrl: 'https://api.getjobber.com/api/oauth/authorize',
      tokenUrl: 'https://api.getjobber.com/api/oauth/token',
      scopes: [],
      clientIdEnv: 'OAUTH_JOBBER_CLIENT_ID',
      clientSecretEnv: 'OAUTH_JOBBER_CLIENT_SECRET',
      clientAuth: 'body',
    });
  });

  it('its feature is off: known, granted to nobody, and without it nothing is called', async () => {
    const [feature, ...more] = FEATURES.filter((f) => f.key === 'intake.jobber');
    expect(more).toEqual([]);
    expect(feature?.description).toMatch(/off unless granted$/);
    expect(jobber.feature).toBe('intake.jobber');
    const without = s.features.filter((key) => key !== 'intake.jobber');
    expect(await call('current_account', {}, without)).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(s.handed).toEqual([]);
  });

  it('no plan of the seed holds its feature', async () => {
    // @ts-expect-error the tool has no types of its own
    const plans: Record<string, unknown> = await import('../../../../../tools/seed/platform.mjs');
    interface Plan {
      key: string;
      features: string[];
    }
    const isPlan = (value: unknown): value is Plan =>
      typeof value === 'object' && value !== null && 'features' in value;
    const all = Object.values(plans).filter(isPlan);
    expect(all.map(({ key }) => key)).toEqual(expect.arrayContaining(['standard', 'basic']));
    for (const { key, features } of all) {
      expect([key, features.length > 0]).toEqual([key, true]);
      expect([key, features.filter((feature) => feature.startsWith('intake.'))]).toEqual([key, []]);
    }
  });
});

describe('fixed documents', () => {
  const inputs = Object.entries(jobberFake.inputs).flatMap(([operation, some]) =>
    some.flatMap((input): [string, JsonObject][] => [
      [operation, input],
      [operation, { ...input, cursor: null }],
    ]),
  );
  // The two operations without an input take no cursor either.
  const samples = inputs.map(([operation, input]): [string, JsonObject] =>
    operation.endsWith('_account') ? [operation, {}] : [operation, input],
  );
  samples.push(
    ['import_page', { list: 'client_notes', first: 1, ids_only: false }],
    ['import_page', { list: 'jobs', first: 100, newest_first: false }],
  );

  it('are 57 texts, each used, each a query that passes, whatever the input', () => {
    const used = new Set<string>();
    for (const [operation, input] of samples) {
      const what = `${operation} ${JSON.stringify(input)}`;
      const { query, variables } = sentFor(operation, input);
      expect(JOBBER_DOCUMENTS.has(query), what).toBe(true);
      expect(checkDocument(query, variables), what).toBeNull();
      used.add(query);
    }
    expect(JOBBER_DOCUMENTS.size).toBe(57);
    expect([...JOBBER_DOCUMENTS].filter((query) => !used.has(query))).toEqual([]);
    for (const query of JOBBER_DOCUMENTS) {
      expect(query).toMatch(/^query [({]/);
      expect(query).not.toMatch(/\b(mutation|subscription|fragment|__schema|__type)\b/);
    }
  });

  it('are the texts of the list asked for', () => {
    const PAGED = 'query ($first: Int!, $after: String)';
    const PLACE = 'totalCount pageInfo { hasNextPage endCursor }';
    const LINE =
      'id name description quantity unitPrice totalPrice category taxable optional recommended textOnly';
    const page = (list: string, more: JsonObject = {}) =>
      sentFor('import_page', { list, first: 5, ...more });
    expect(page('users_activated').query).toBe(
      `${PAGED} { users(first: $first, after: $after, filter: { status: ACTIVATED }) { nodes { id name { first last full } email { raw } phone { raw } status isAccountOwner isAccountAdmin } ${PLACE} } }`,
    );
    expect(page('requests', { updated_since: SINCE }).query).toBe(
      `query ($first: Int!, $after: String, $since: ISO8601DateTime!) { requests(first: $first, after: $after, filter: { updatedAt: { after: $since } }) { nodes { id title requestStatus source client { id } property { id } contactName companyName email phone createdAt updatedAt notes(first: 1) { totalCount } } ${PLACE} } }`,
    );
    expect(page('quote_lines').query).toBe(
      `${PAGED} { quote_lines: quotes(first: $first, after: $after) { nodes { id lineItems(first: 20) { nodes { ${LINE} } ${PLACE} } } ${PLACE} } }`,
    );
    expect(page('client_notes').query).toBe(
      `${PAGED} { client_notes: clients(first: $first, after: $after) { nodes { id notes(first: 10) { nodes { id message createdAt } ${PLACE} } } ${PLACE} } }`,
    );
    expect(page('quote_lines', { ids_only: true }).query).toBe(
      `${PAGED} { quote_ids: quotes(first: $first, after: $after) { nodes { id } ${PLACE} } }`,
    );
    expect(page('client_notes', { ids_only: true }).query).toBe(
      `${PAGED} { client_ids: clients(first: $first, after: $after) { nodes { id } ${PLACE} } }`,
    );
    expect(page('jobs', { newest_first: true }).query).toContain(
      '{ jobs(first: $first, after: $after, sort: [{ key: UPDATED_AT, direction: DESCENDING }]) {',
    );
    expect(sentFor('import_rest', { list: 'quote_lines', id: 'a', first: 5 }).query).toBe(
      `query ($id: EncodedId!, $first: Int!, $after: String) { quote(id: $id) { id lineItems(first: $first, after: $after) { nodes { ${LINE} } ${PLACE} } } }`,
    );
    expect(sentFor('import_fields', { object: 'team', kind: 'TRUE_FALSE' }).query).toBe(
      `${PAGED} { customFieldConfigurations(first: $first, after: $after, filter: { appliesTo: TEAM, valueType: TRUE_FALSE }) { nodes { id name unit dropdownOptions } ${PLACE} } }`,
    );
    expect(sentFor('import_account', {}).query).toBe('query { account { id name } }');
  });

  it.each([
    ['clients', 50, {}, 3350],
    ['clients', 50, { updated_since: SINCE }, 3350],
    ['properties', 50, {}, 1450],
    ['requests', 50, {}, 800],
    ['quotes', 50, {}, 2050],
    ['jobs', 50, {}, 2000],
    ['jobs', 50, { newest_first: true }, 2000],
    ['visits', 50, {}, 1550],
    ['invoices', 50, {}, 2500],
    ['users_deactivated', 50, {}, 650],
    // (1 + 20 x (11 + 1) + 1) x 20, and (1 + 10 x (3 + 1) + 1) x 50: with the sums of the lists inside.
    ['quote_lines', 20, {}, 4840],
    ['client_notes', 50, {}, 2100],
    ['quote_lines', 50, { ids_only: true }, 100],
    ['client_notes', 50, { ids_only: true }, 100],
  ])('%s, %i rows, %j costs %i', (list, first, more, cost) => {
    const { query, variables } = sentFor('import_page', { list, first, ...more });
    expect(costOf(query, variables)).toBe(cost);
  });

  it('go as a POST to the one address, with the placeholder, the version and nothing else', () => {
    for (const [operation, input] of [...samples, ...ALL]) {
      const { body, ...request } = operationOf(operation).build(view, input);
      expect(request).toEqual({
        method: 'POST',
        url: 'https://api.getjobber.com/api/graphql',
        headers: {
          authorization: 'Bearer {{secret:oauthAccessToken}}',
          'x-jobber-graphql-version': '2026-09-25',
          'content-type': 'application/json',
        },
        policy: { timeoutMs: 10_000, maxResponseBytes: 4_194_304 },
      });
      expect(Object.keys(JSON.parse(body as string))).toEqual(['query', 'variables']);
      const sent = { ...request, body: body as string, headers: { ...request.headers } };
      expect(badRequest(jobberFake, sent)).toBeNull();
    }
  });

  it('have only the variables they name, and no input in their text', () => {
    const cursor = '"),mutation!$after';
    const all = { first: 7, cursor };
    const variables = (operation: string, input: JsonObject) => {
      const sent = sentFor(operation, input);
      expect(JOBBER_DOCUMENTS.has(sent.query)).toBe(true);
      return sent.variables;
    };
    expect(variables('import_page', { list: 'visits', first: 7 })).toEqual({ first: 7 });
    expect(variables('import_page', { list: 'visits', ...all })).toEqual({
      first: 7,
      after: cursor,
    });
    expect(variables('import_page', { list: 'quotes', ...all, updated_since: SINCE })).toEqual({
      first: 7,
      after: cursor,
      since: SINCE,
    });
    expect(variables('import_rest', { list: 'client_notes', id: '")id', ...all })).toEqual({
      id: '")id',
      first: 7,
      after: cursor,
    });
    expect(variables('import_fields', { object: 'jobs', kind: 'LINK', cursor })).toEqual({
      first: 50,
      after: cursor,
    });
    expect(variables('import_account', {})).toEqual({});
  });
});

describe('import_account', () => {
  withKit();

  it('says which account the sign-in belongs to, and nothing else', async () => {
    expect(await output('import_account')).toEqual({
      id: 'Z2lkOi8vSm9iYmVyL0FjY291bnQvMQ==',
      label: 'Nordkaj Service AB',
    });
    expect(asked()).toEqual({ query: 'query { account { id name } }', variables: {} });
    s.fault = says({ data: { account: { id: 'a1', name: null } } });
    expect(await output('import_account')).toEqual({ id: 'a1', label: null });
  });

  it.each([
    ['no account', { data: { account: null } }],
    ['no id', { data: { account: { name: 'x' } } }],
    ['an empty id', { data: { account: { id: '', name: 'x' } } }],
    ['an id that is a number', { data: { account: { id: 5, name: 'x' } } }],
    ['an id of 501 characters', { data: { account: { id: 'a'.repeat(501), name: 'x' } } }],
    ['an id with a space', { data: { account: { id: 'a b', name: 'x' } } }],
    ['an id with braces', { data: { account: { id: '{{secret:oauthAccessToken}}', name: 'x' } } }],
    ['a name that is a list', { data: { account: { id: 'a', name: ['x'] } } }],
    ['a name of 501 characters', { data: { account: { id: 'a', name: 'x'.repeat(501) } } }],
    ['a name of 3,000,000', { data: { account: { id: 'a', name: 'x'.repeat(3_000_000) } } }],
    ['no data', {}],
    ['data that is a list', { data: [] }],
    ['null', null],
  ])('%s is bad_answer', async (_what, body) => {
    s.fault = says(body);
    expect(await output('import_account')).toEqual({ error: 'bad_answer' });
    expect(await call('current_account')).toMatchObject({ ok: false, code: 'invalid_answer' });
  });

  it('takes an id and a name up to their longest, and a name of any letters', async () => {
    for (const [id, name] of [
      ['a'.repeat(500), 'x'.repeat(500)],
      ['a1', 'Åkes "Rör" & Söner\r\n\u{1F6BF} čćž \u202E'],
      ['a1', ''],
    ] as const) {
      s.fault = says({ data: { account: { id, name } } });
      expect(await output('import_account')).toEqual({ id, label: name });
      expect(await call('current_account')).toMatchObject({ ok: true });
    }
  });
});

describe('answers with another status', () => {
  withKit();

  const good: Record<string, Json> = {
    import_account: { data: { account: { id: 'a', name: 'b' } } },
    import_fields: {
      data: {
        customFieldConfigurations: {
          nodes: [{ id: 'a' }],
          totalCount: 1,
          pageInfo: { hasNextPage: false },
        },
      },
    },
    import_page: {
      data: {
        visits: { nodes: [{ id: 'a' }], totalCount: 1, pageInfo: { hasNextPage: false } },
      },
    },
    import_rest: {
      data: {
        quote: {
          lineItems: { nodes: [{ id: 'a' }], totalCount: 1, pageInfo: { hasNextPage: false } },
        },
      },
    },
  };

  it.each([201, 202, 203, 206, 300, 301, 302, 307, 308])(
    'a readable body with %i is no answer',
    async (status) => {
      for (const [operation, input] of [
        ['import_account', {}],
        ['import_fields', { object: 'jobs', kind: 'TEXT' }],
        ['import_page', { list: 'visits', first: 5 }],
        ['import_rest', { list: 'quote_lines', id: 'a', first: 5 }],
      ] as [string, JsonObject][]) {
        const body = good[operation] as Json;
        s.fault = says(body);
        expect(await output(operation, input), operation).not.toHaveProperty('error');
        s.fault = says(body, status);
        expect(await output(operation, input), operation).toEqual({ error: 'bad_answer' });
      }
      s.fault = says(good.import_account as Json, status);
      expect(await call('current_account')).toMatchObject({ ok: false, code: 'invalid_answer' });
    },
  );
});

describe('import_page', () => {
  withKit();

  it('gives rows, the next place and the sum, page by page to the end', async () => {
    const pages = await whole('import_page', { list: 'clients', first: 50 });
    expect(pages.map((p) => [p.rows.length, p.total])).toEqual([
      [50, 163],
      [50, 163],
      [50, 163],
      [13, 163],
    ]);
    // The end: no `next` at all, and nothing beside the rows and their sum.
    expect(Object.keys(pages[3] ?? {})).toEqual(['rows', 'total']);
    expect(asked().variables).toEqual({ first: 50, after: pages[2]?.next });
    expect(rowsOf(pages)[0]).toMatchObject({
      id: gid('Client', 1),
      emails: [{ address: 'client1@example.com', description: 'Main', primary: true }],
      billingAddress: { street1: 'Hamngatan 1', street2: null },
      customFields: [
        { __typename: 'CustomFieldText', label: 'Gate code', valueText: 'G1' },
        { __typename: 'CustomFieldTrueFalse', label: 'Has alarm', valueTrueFalse: false },
      ],
    });
    expect(ids(rowsOf(pages))).toEqual(Array.from({ length: 163 }, (_, i) => gid('Client', i + 1)));
  });

  it.each([
    ['properties', 'Property', 1, 80],
    ['requests', 'Request', 1, 80],
    ['quotes', 'Quote', 1, 45],
    ['jobs', 'Job', 1, 120],
    ['visits', 'Visit', 1, 80],
    ['invoices', 'Invoice', 1, 80],
    ['users_activated', 'User', 1, 55],
    ['users_deactivated', 'User', 56, 20],
  ])('reads all of %s', async (list, type, from, count) => {
    const pages = await whole('import_page', { list, first: 30 });
    expect(ids(rowsOf(pages))).toEqual(
      Array.from({ length: count }, (_, i) => gid(type, from + i)),
    );
    expect(pages.every((p) => p.total === count)).toBe(true);
  });

  it.each([
    ['clients', SINCE, 14],
    ['requests', '2026-03-03T09:09:59Z', 11],
    ['quotes', '2026-03-04T08:39:59Z', 6],
    ['invoices', '2026-03-05T09:14:59Z', 6],
  ])('reads %s changed after a time, on every page', async (list, updated_since, count) => {
    const pages = await whole('import_page', { list, first: 4, updated_since });
    expect(asked().variables).toEqual({
      first: 4,
      after: pages.at(-2)?.next,
      since: updated_since,
    });
    // With the one that changed a millisecond before the full second after that time.
    expect(rowsOf(pages)).toHaveLength(count);
    expect(pages[0]?.total).toBe(count);
    const times = rowsOf(pages).map((row) => Date.parse(row.updatedAt as string));
    expect(times.every((at) => at > Date.parse(updated_since))).toBe(true);
    expect(pages.length).toBeGreaterThan(1);
  });

  it('reads jobs with the last changed first', async () => {
    const { rows, total } = await page('import_page', {
      list: 'jobs',
      first: 100,
      newest_first: true,
    });
    expect(total).toBe(120);
    const times = rows.slice(1).map((row) => row.updatedAt as string);
    expect(times).toEqual([...times].sort().reverse());
    expect(rows.at(1)?.id).toBe(gid('Job', 120));
  });

  it('gives quotes with their lines and clients with their notes, each list with its sum', async () => {
    const quotes = await page('import_page', { list: 'quote_lines', first: 20 });
    expect([quotes.rows.length, quotes.total]).toEqual([20, 45]);
    const [fifth, twentieth] = [quotes.rows[4], quotes.rows[19]].map((row) =>
      nestedOf(row, 'lineItems'),
    );
    expect([fifth?.nodes.length, fifth?.totalCount]).toEqual([20, 21]);
    expect(fifth?.pageInfo).toMatchObject({ hasNextPage: true, endCursor: expect.any(String) });
    expect([twentieth?.nodes.length, twentieth?.totalCount]).toEqual([20, 47]);
    expect(nestedOf(quotes.rows[0], 'lineItems').nodes[0]).toMatchObject({
      name: 'Pier boards',
      quantity: 12.5,
      totalPrice: 1000,
    });
    const clients = await page('import_page', { list: 'client_notes', first: 5 });
    expect(clients.total).toBe(163);
    expect(
      clients.rows.map((row) => {
        const notes = nestedOf(row, 'notes');
        return [notes.nodes.length, notes.totalCount, notes.pageInfo.hasNextPage];
      }),
    ).toEqual([
      [1, 1, false],
      [10, 10, false],
      [10, 11, true],
      [10, 25, true],
      [0, 0, false],
    ]);
  });

  it('gives bare parents with `ids_only`, from the same place', async () => {
    const some = { list: 'quote_lines', first: 3 };
    const first = await page('import_page', some);
    const bare = await page('import_page', { ...some, ids_only: true, cursor: null });
    expect(bare).toMatchObject({
      rows: [{ id: gid('Quote', 1) }, { id: gid('Quote', 2) }, { id: gid('Quote', 3) }],
      total: 45,
    });
    expect(bare.rows.map((row) => Object.keys(row))).toEqual([['id'], ['id'], ['id']]);
    // A place given for one of the two documents is taken by the other.
    const next = await page('import_page', { ...some, ids_only: true, cursor: first.next ?? '' });
    expect(ids(next.rows)).toEqual([gid('Quote', 4), gid('Quote', 5), gid('Quote', 6)]);
    const clients = await page('import_page', { list: 'client_notes', first: 2, ids_only: true });
    expect(clients.rows).toEqual([{ id: gid('Client', 1) }, { id: gid('Client', 2) }]);
  });

  const list = (more: JsonObject = {}): JsonObject => ({
    nodes: [{ id: 'a' }],
    totalCount: 1,
    pageInfo: { hasNextPage: false, endCursor: null },
    ...more,
  });
  const visits = (more: JsonObject = {}): Json => ({ data: { visits: list(more) } });
  const more = (endCursor: Json): JsonObject => ({ pageInfo: { hasNextPage: true, endCursor } });

  it('ends only where Jobber says so', async () => {
    s.fault = says(visits(more('n=1')));
    const input = { list: 'visits', first: 50 };
    // Fewer rows than asked for, or none, is no end.
    expect(await output('import_page', input)).toEqual({
      rows: [{ id: 'a' }],
      total: 1,
      next: 'n=1',
    });
    s.fault = says(visits({ nodes: [], ...more('n=1') }));
    expect(await output('import_page', input)).toEqual({ rows: [], total: 1, next: 'n=1' });
    s.fault = says(visits(more('a'.repeat(2048))));
    expect(await output('import_page', input)).toMatchObject({ next: 'a'.repeat(2048) });
    // A place beside the end is not one to go on from.
    s.fault = says(visits({ pageInfo: { hasNextPage: false, endCursor: 'n=1' } }));
    expect(await output('import_page', input)).toEqual({ rows: [{ id: 'a' }], total: 1 });
  });

  it.each<[string, Json]>([
    ['no data', {}],
    ['data null', { data: null }],
    ['data that is a text', { data: 'x' }],
    ['no list', { data: {} }],
    ['a list null', { data: { visits: null } }],
    ['a list that is a list', { data: { visits: [] } }],
    ['a list nobody asked for', { data: { products: list() } }],
    ['a list called __proto__', JSON.parse(`{"data":{"__proto__":${JSON.stringify(list())}}}`)],
    ['two lists', { data: { visits: list(), jobs: list() } }],
    ['nodes null', visits({ nodes: null })],
    ['nodes that are an object', visits({ nodes: {} })],
    ['a row null', visits({ nodes: [{ id: 'a' }, null] })],
    ['a row that is a text', visits({ nodes: ['a'] })],
    ['a row that is a list', visits({ nodes: [[]] })],
    ['pageInfo null', visits({ pageInfo: null })],
    ['pageInfo that is a list', visits({ pageInfo: [] })],
    ['no hasNextPage', visits({ pageInfo: { endCursor: 'n' } })],
    ['hasNextPage as a text', visits({ pageInfo: { hasNextPage: 'false', endCursor: null } })],
    ['more, and no place', visits(more(null))],
    ['a place that is empty', visits(more(''))],
    ['a place with a space', visits(more('a b'))],
    ['a place with a line break', visits(more('a\n'))],
    ['a place with braces', visits(more('{{secret:oauthAccessToken}}'))],
    ['a place outside ASCII', visits(more('å'))],
    ['a place of 2,049 characters', visits(more('a'.repeat(2049)))],
    ['a place that is a number', visits(more(5))],
    ['a sum null', visits({ totalCount: null })],
    ['a sum below 0', visits({ totalCount: -1 })],
    ['a sum with parts', visits({ totalCount: 1.5 })],
    ['a sum beyond the safe numbers', visits({ totalCount: 2 ** 53 })],
    ['a sum as a text', visits({ totalCount: '1' })],
    ['a list', []],
    ['null', null],
  ])('%s is bad_answer', async (_what, body) => {
    s.fault = says(body);
    expect(await output('import_page', { list: 'visits', first: 50 })).toEqual({
      error: 'bad_answer',
    });
  });

  it('more than 100 rows in any list are bad_answer, and 100 pass', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));
    const some = (n: number, parent: JsonObject = {}) =>
      list({ nodes: many(n).map((row) => ({ ...row, ...parent })), totalCount: n });
    const asks: [string, JsonObject, (n: number) => Json][] = [
      ['import_page', { list: 'visits', first: 100 }, (n) => ({ visits: some(n) })],
      [
        'import_page',
        { list: 'quote_lines', first: 100 },
        (n) => ({ quote_lines: some(n, { lineItems: list() }) }),
      ],
      [
        'import_page',
        { list: 'quote_lines', first: 1 },
        (n) => ({ quote_lines: some(1, { lineItems: some(n) }) }),
      ],
      [
        'import_page',
        { list: 'client_notes', first: 1 },
        (n) => ({ client_notes: some(1, { notes: some(n) }) }),
      ],
      [
        'import_rest',
        { list: 'client_notes', id: 'a', first: 100 },
        (n) => ({ client: { notes: some(n) } }),
      ],
      [
        'import_fields',
        { object: 'jobs', kind: 'TEXT' },
        (n) => ({ customFieldConfigurations: some(n) }),
      ],
    ];
    for (const [operation, input, data] of asks) {
      const what = `${operation} ${JSON.stringify(input)}`;
      s.fault = says({ data: data(100) });
      expect(await output(operation, input), what).not.toHaveProperty('error');
      for (const n of [101, 5_000]) {
        s.fault = says({ data: data(n) });
        expect(await output(operation, input), what).toEqual({ error: 'bad_answer' });
      }
    }
  });

  it('levels inside a row or an account: a few pass, more are bad_answer', async () => {
    const levels = (n: number): Json => JSON.parse(`${'['.repeat(n)}${']'.repeat(n)}`) as Json;
    const inside =
      (name: string, value: Json): Fault =>
      async (req, real) =>
        faults.edit(jobberFake, { row: (row) => ({ ...row, [name]: value }) })(req, real);
    for (const [list, object] of [
      ['clients', 'clients'],
      ['quote_lines', 'quote_lines'],
      ['client_notes', 'client_notes'],
    ] as const) {
      const sample = jobberFake.objects.find(({ key }) => key === object);
      if (sample === undefined) throw new Error(object);
      const input = { list, first: 2 };
      s.fault = faults.deep(jobberFake, sample);
      expect(await output('import_page', input), list).toEqual({ error: 'bad_answer' });
      s.fault = inside('customFields', levels(20));
      expect((await page('import_page', input)).rows, list).toHaveLength(2);
      s.fault = inside('customFields', levels(65));
      expect(await output('import_page', input), list).toEqual({ error: 'bad_answer' });
    }
    const account = (n: number) => ({ data: { account: { id: 'a', name: 'b', more: levels(n) } } });
    s.fault = says(account(20));
    expect(await output('import_account')).toEqual({ id: 'a', label: 'b' });
    s.fault = says(account(65));
    expect(await output('import_account')).toEqual({ error: 'bad_answer' });
  });

  it('a list inside a parent that is missing or odd is bad_answer', async () => {
    const lines = { list: 'quote_lines', first: 3 };
    const notes = { list: 'client_notes', first: 3 };
    // biome-ignore lint/suspicious/noExplicitAny: an answer is changed as it comes
    const change = (parent: string, list: string, work: (row: any) => void) =>
      changing((body) => work(body.data[parent].nodes[1][list] ? body.data[parent].nodes[1] : {}));
    // biome-ignore lint/suspicious/noExplicitAny: as above
    const odd: ((row: any, list: string) => void)[] = [
      (row, list) => delete row[list],
      (row, list) => (row[list] = null),
      (row, list) => (row[list] = []),
      (row, list) => delete row[list].nodes,
      (row, list) => (row[list].nodes = [null]),
      (row, list) => delete row[list].pageInfo,
      (row, list) => (row[list].pageInfo = { hasNextPage: true, endCursor: null }),
      (row, list) => delete row[list].totalCount,
      (row, list) => (row[list].totalCount = -1),
      (row, list) => (row[list].totalCount = 0.5),
    ];
    for (const work of odd) {
      s.fault = change('quote_lines', 'lineItems', (row) => work(row, 'lineItems'));
      expect(await output('import_page', lines), String(work)).toEqual({ error: 'bad_answer' });
      s.fault = change('client_notes', 'notes', (row) => work(row, 'notes'));
      expect(await output('import_page', notes), String(work)).toEqual({ error: 'bad_answer' });
    }
    s.fault = change('quote_lines', 'lineItems', () => {});
    expect((await page('import_page', lines)).rows).toHaveLength(3);
  });

  it('an answer that cannot be read is bad_answer, and an empty one says that it is', async () => {
    const levels = `{"data":${'['.repeat(10_000)}${']'.repeat(10_000)}}`;
    const broken: Fault[] = [
      faults.notJson(),
      faults.halfText(),
      faults.empty(200),
      () => ({ status: 200, body: levels }),
      () => ({ status: 200, body: Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]) }),
      says(null, 200),
    ];
    for (const [operation, input] of ALL) {
      for (const fault of broken) {
        s.fault = fault;
        expect(await output(operation, input), operation).toEqual({ error: 'bad_answer' });
      }
    }
    for (const status of [204, 304]) {
      s.fault = faults.empty(status);
      for (const [operation, input] of ROWS) {
        expect(await output(operation, input), operation).toEqual({ rows: [], empty: true });
      }
      expect(await output('import_account')).toEqual({ error: 'bad_answer' });
    }
  });
});

describe('import_rest', () => {
  withKit();

  it('goes on in the lines of one quote from where the page of quotes stopped', async () => {
    const quotes = await page('import_page', { list: 'quote_lines', first: 20 });
    const { nodes, pageInfo } = nestedOf(quotes.rows[19], 'lineItems');
    const rest = { list: 'quote_lines', id: gid('Quote', 20), first: 20 };
    const second = await page('import_rest', { ...rest, cursor: pageInfo.endCursor ?? null });
    expect([second.rows.length, second.total]).toEqual([20, 47]);
    expect(asked().variables).toEqual({
      id: gid('Quote', 20),
      first: 20,
      after: pageInfo.endCursor,
    });
    const third = await page('import_rest', { ...rest, cursor: second.next ?? null });
    expect([third.rows.length, third.total, third.next]).toEqual([7, 47, undefined]);
    const all = await whole('import_rest', { ...rest, first: 9 });
    expect(rowsOf(all)).toEqual([...nodes, ...second.rows, ...third.rows]);
    expect(new Set(ids(rowsOf(all))).size).toBe(47);
  });

  it('gives the notes of one client from the first', async () => {
    const pages = await whole('import_rest', {
      list: 'client_notes',
      id: gid('Client', 4),
      first: 10,
    });
    expect(pages.map((p) => [p.rows.length, p.total])).toEqual([
      [10, 25],
      [10, 25],
      [5, 25],
    ]);
    expect(pages[0]?.rows[0]).toEqual({
      id: gid('Note', 23),
      message: 'Note 23: call before you come.',
      createdAt: '2026-02-01T00:23:00Z',
    });
  });

  it('says of a parent that is not there that it is gone', async () => {
    for (const [list, id] of [
      ['quote_lines', gid('Quote', 999)],
      ['client_notes', gid('Client', 999)],
    ] as const) {
      expect(await output('import_rest', { list, id, first: 5 })).toEqual({ rows: [], gone: true });
    }
    world.deleteRow('quotes', gid('Quote', 20));
    const input = { list: 'quote_lines', id: gid('Quote', 20), first: 5 };
    expect(await output('import_rest', input)).toEqual({ rows: [], gone: true });
    // Beside an error it is not gone, only not seen.
    world.hide('Client', 'nulls');
    expect(
      await output('import_rest', { list: 'client_notes', id: gid('Client', 4), first: 5 }),
    ).toEqual({ error: 'not_allowed' });
  });

  it.each<[string, Json]>([
    ['no parent', { data: {} }],
    ['another parent', { data: { job: null } }],
    ['a parent that is a list', { data: { quote: [] } }],
    ['no lines', { data: { quote: { id: 'a' } } }],
    ['lines null', { data: { quote: { id: 'a', lineItems: null } } }],
    [
      'no sum',
      { data: { quote: { id: 'a', lineItems: { nodes: [], pageInfo: { hasNextPage: false } } } } },
    ],
    ['data null', { data: null }],
  ])('%s is bad_answer', async (_what, body) => {
    s.fault = says(body);
    const input = { list: 'quote_lines', id: 'a', first: 5 };
    expect(await output('import_rest', input)).toEqual({ error: 'bad_answer' });
  });
});

describe('import_fields', () => {
  withKit();

  it.each([
    ['clients', 'TEXT', ['Gate code', 'title', 'Twin', 'Twin', 'Color']],
    ['clients', 'NUMERIC', ['Lot size', 'Dogs']],
    ['clients', 'TRUE_FALSE', ['Has alarm']],
    ['clients', 'AREA', ['Yard']],
    ['clients', 'LINK', ['Folder']],
    ['properties', 'TEXT', ['Access']],
    ['quotes', 'NUMERIC', ['Margin']],
    ['jobs', 'TEXT', ['Crew']],
    ['invoices', 'TEXT', ['PO number']],
    ['team', 'TEXT', ['Shirt size']],
    ['team', 'LINK', []],
  ])('reads the definitions of %s, %s', async (object, kind, names) => {
    const got = await output('import_fields', { object, kind });
    // Their sum too, since a definition that goes between two pages hides another (TIMPVJS08).
    expect(Object.keys(got)).toEqual(['rows', 'total']);
    expect(got.total).toBe(names.length);
    expect((got.rows as JsonObject[]).map((row) => row.name)).toEqual(names);
  });

  it('gives unit and options, and a second page by its cursor', async () => {
    const got = await page('import_fields', { object: 'clients', kind: 'DROPDOWN' });
    expect(got.rows).toEqual([
      {
        id: gid('CustomFieldConfiguration', 10),
        name: 'Color',
        unit: null,
        dropdownOptions: ['Red', 'Green', 'Blue'],
      },
    ]);
    for (let n = 0; n < 50; n += 1) world.addField('jobs');
    const first = await page('import_fields', { object: 'jobs', kind: 'TEXT' });
    expect(first.rows).toHaveLength(50);
    const rest = await page('import_fields', {
      object: 'jobs',
      kind: 'TEXT',
      cursor: first.next ?? null,
    });
    expect(rest).toMatchObject({ rows: [{ name: 'Added 50' }] });
    expect(rest.next).toBeUndefined();
  });

  it.each<[string, Json]>([
    ['no list', { data: {} }],
    ['no nodes', { data: { customFieldConfigurations: { pageInfo: { hasNextPage: false } } } }],
    ['no pageInfo', { data: { customFieldConfigurations: { nodes: [], totalCount: 0 } } }],
    [
      'no sum',
      { data: { customFieldConfigurations: { nodes: [], pageInfo: { hasNextPage: false } } } },
    ],
  ])('%s is bad_answer', async (_what, body) => {
    s.fault = says(body);
    const input = { object: 'team', kind: 'TEXT' };
    expect(await output('import_fields', input)).toEqual({ error: 'bad_answer' });
  });
});

// ---------- through the API of a workspace, with Jobber's own sign-in addresses ----------

const app = testApp();
/** A workspace whose one member may make connections. */
interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  userId: string;
  session: TestSession;
}
let ws: Workspace;
let vendor: FakeVendor;
/** What stands between the vendor and the gate for requests that are no sign-in. */
let fault: Fault | null = null;

async function workspace(): Promise<Workspace> {
  const tag = newId().replaceAll('-', '').slice(-12);
  const email = `owner${tag}@example.test`;
  const { tenantId, host, users } = await seedTenant({
    subdomain: `jobber${tag}`,
    plan: `plan${tag}`,
    users: [email],
  });
  const userId = users[email] as string;
  const db = getTenantDb(tenantId);
  const actor = { userId: null, staffId: null, requestId: `req-${tag}` };
  const role = newId();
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
          body: { name: { en: 'Connects' }, grants: { 'config.edit.workflows': true }, rules: {} },
        },
      ],
    },
  });
  await setUserRoles(db, actor, userId, [role]);
  await withConn('migrator', 'platform', async (c) => {
    for (const key of FEATURE_KEYS_ON) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    const on = Object.fromEntries(FEATURE_KEYS_ON.map((key) => [key, true]));
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(on)],
    );
  });
  return { tenantId, host, db, userId, session: await signInAs(email, host) };
}

/** That workspace, and the vendor at the addresses the connector names. */
function withWorkspace(): void {
  beforeAll(async () => {
    ws ??= await workspace();
  }, 120_000);
  beforeEach(async () => {
    world = jobberWorld();
    fault = null;
    vendor = await startFakeVendor({
      host: 'api.getjobber.com',
      clientAuth: 'body',
      redirectUri: oauthRedirectUri() as string,
      tokenUrl: 'https://api.getjobber.com/api/oauth/token',
      other: (req) => {
        const real = async () => world.answer(req, vendor.live.access);
        return fault === null ? real() : fault(req, real);
      },
    });
    vendor.stubClientEnv(jobber);
    setEgressForTests(vendor.gate);
  });
  afterEach(async () => {
    setEgressForTests(null);
    vi.unstubAllEnvs();
    await vendor.close();
  });
}

const actorOf = () => ({ userId: ws.userId, staffId: null, requestId: newId() });
const owner = () => app.as(ws.session, ws.host);
const tokenCalls = () => vendor.requests.filter((r) => r.path === '/api/oauth/token');
const graphqlCalls = () => vendor.requests.filter((r) => r.path === '/api/graphql');

/** A connection signed in as a person does it: start, the browser at Jobber, callback, finish. */
async function signIn(): Promise<{ id: string; authorize: URL }> {
  const id = newId();
  await createConnection(
    ws.db,
    actorOf(),
    { id, key: `j_${id.slice(-10)}`, name: 'Jobber', connector: 'jobber', settings: {} },
    { features: FEATURE_KEYS_ON },
  );
  const started = await owner().call('connections.oauth.start', { connectionId: id });
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  const authorize = new URL((started.data as { url: string }).url);
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? '');
  redirect.search = new URLSearchParams({
    state: authorize.searchParams.get('state') ?? '',
    code: vendor.issueCode(authorize.searchParams.get('code_challenge') ?? ''),
  }).toString();
  const back = await app.as(null, redirect.host).get(`${redirect.pathname}${redirect.search}`);
  const to = new URL(back.headers.get('location') ?? '');
  const done = await owner().get(`${to.pathname}${to.search}`);
  expect(done.headers.get('location')).toBe('/settings/connections?oauth=ok');
  return { id, authorize };
}

/** `connections.test`, as the person presses it. */
const press = async (id: string) => (await owner().call('connections.test', { id })).data;

/** The access token of a connection runs out in 30 seconds. */
const runsOut = (id: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(
      `update tenant.integration_oauth set expires_at = now() + interval '30 seconds'
        where connection_id = $1::uuid`,
      [id],
    );
    await c.query('commit');
  });

describe('current_account', () => {
  withWorkspace();

  it('is the test of a connection: a good answer passes', async () => {
    const { id } = await signIn();
    expect(await press(id)).toMatchObject({ ok: true, status: 200 });
    expect(JSON.parse(graphqlCalls().at(-1)?.body ?? '')).toEqual({
      query: 'query { account { id name } }',
      variables: {},
    });
    expect(await readConnection(ws.db, id)).toMatchObject({ lastTestOk: true });
  });

  it('a hidden, a throttled, a refused and an unreadable one in a 200 do not', async () => {
    const { id } = await signIn();
    const failed = { ok: false, code: 'invalid_answer' };
    const good = { data: { account: { id: 'a', name: 'b' } } };
    const answers: Fault[] = [
      says({ ...good, errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] }),
      says({ errors: [{ message: "Field 'account' doesn't exist on type 'Query'" }] }),
      says({ data: { account: null } }),
      says({}),
      faults.empty(204),
      faults.notJson(),
    ];
    for (const one of answers) {
      fault = one;
      expect(await press(id)).toMatchObject(failed);
      expect(await readConnection(ws.db, id)).toMatchObject({
        lastTestOk: false,
        lastTestCode: 'invalid_answer',
      });
    }
    fault = null;
    world.hide('Account', 'nulls');
    expect(await press(id)).toMatchObject(failed);
    world.hide('Account', 'nothing');
    expect(await press(id)).toMatchObject(failed);
    fault = says({ message: 'Unauthorized' }, 401);
    expect(await press(id)).toMatchObject({ ok: false, status: 401, code: 'http_401' });
  });
});

describe('refuses', () => {
  withKit();

  const clients = { list: 'clients', first: 50 };
  const rest = { list: 'quote_lines', id: 'abc=', first: 20 };
  const team = { object: 'team', kind: 'TEXT' };
  /** Inputs no operation takes in place of a name of a closed set. */
  const HOSTILE: Json[] = [
    'Clients',
    ' clients',
    'clients ',
    'clients(first: 1)',
    'clients { id } } mutation { x',
    'products',
    'account',
    'mutation',
    '{{secret:oauthAccessToken}}',
    '__proto__',
    'constructor',
    'toString',
    'x\r\nx-sent-by: y',
    '',
    7,
    true,
    ['clients'],
    { list: 'clients' },
  ];
  const BAD_CURSORS: Json[] = [
    '',
    'a b',
    ' a',
    'a\n',
    'a\r\nb',
    'a\u0000',
    'a\u007f',
    '{{secret:oauthAccessToken}}',
    'a{',
    'a}',
    'å',
    '\ud800',
    5,
    false,
    ['a'],
    { a: 1 },
  ];
  const TIMES: Json[] = [
    '',
    '2026-03-02',
    '2026-03-02 08:00:00Z',
    '2026-03-02T08:00Z',
    '2026-03-02T08:00:00',
    '2026-03-02T08:00:00+01:00',
    '2026-03-02T08:00:00-00:00',
    '2026-02-30T08:00:00Z',
    '2026-02-29T08:00:00Z',
    '2026-04-31T08:00:00.5Z',
    '2026-13-01T08:00:00Z',
    '2026-03-02T24:00:00Z',
    '2026-03-02T08:60:00Z',
    '2026-03-02T08:00:00.Z',
    '2026-03-02T08:00:00Z\n',
    ' 2026-03-02T08:00:00Z',
    '2026-03-02T08:00:00Z" } }',
    1772438400,
    ['2026-03-02T08:00:00Z'],
  ];
  const with_ = (
    values: readonly (Json | undefined)[],
    rows: readonly [string, JsonObject, string][],
  ): [string, JsonObject, string][] =>
    values.flatMap((bad) =>
      rows.map(([operation, input, name]): [string, JsonObject, string] => [
        operation,
        { ...input, [name]: bad as Json },
        name,
      ]),
    );

  const BAD: [string, JsonObject, string][] = [
    ...with_(
      [...HOSTILE, undefined, null],
      [
        ['import_page', clients, 'list'],
        ['import_rest', rest, 'list'],
        ['import_fields', team, 'object'],
        ['import_fields', team, 'kind'],
      ],
    ),
    ['import_rest', { ...rest, list: 'clients' }, 'list'],
    ['import_page', { ...clients, list: 'users' }, 'list'],
    ['import_fields', { ...team, object: 'visits' }, 'object'],
    ['import_fields', { ...team, object: 'requests' }, 'object'],
    ['import_fields', { ...team, kind: 'text' }, 'kind'],
    // More than 100 would be cut without a word.
    ...with_(
      [undefined, null, 0, -1, 101, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '50', [5], true],
      [
        ['import_page', clients, 'first'],
        ['import_rest', rest, 'first'],
      ],
    ),
    ...with_(
      [...BAD_CURSORS, 'a'.repeat(2049)],
      [
        ['import_page', clients, 'cursor'],
        ['import_rest', rest, 'cursor'],
        ['import_fields', team, 'cursor'],
      ],
    ),
    ...with_([...BAD_CURSORS, undefined, null, 'a'.repeat(501)], [['import_rest', rest, 'id']]),
    ...with_(TIMES, [['import_page', clients, 'updated_since']]),
    ...with_(
      ['true', 1, 0, [], 'yes'],
      [
        ['import_page', { list: 'jobs', first: 5 }, 'newest_first'],
        ['import_page', { list: 'quote_lines', first: 5 }, 'ids_only'],
        ['import_page', { list: 'client_notes', first: 5 }, 'ids_only'],
      ],
    ),
    // What a list has no use for would look as if it had been used.
    ...LISTS.flatMap((list): [string, JsonObject, string][] => {
      const input = { list, first: 5 };
      const since = ['clients', 'requests', 'quotes', 'invoices'].includes(list);
      const bare = ['quote_lines', 'client_notes'].includes(list);
      return [
        ...(since ? [] : with_([SINCE], [['import_page', input, 'updated_since']])),
        ...(list === 'jobs' ? [] : with_([true, false], [['import_page', input, 'newest_first']])),
        ...(bare ? [] : with_([true, false], [['import_page', input, 'ids_only']])),
      ];
    }),
    // No operation takes an address, a header, a text of its own or a size of the lists inside.
    ...[...ALL, ['current_account', {}] as const].flatMap(([operation, input]) =>
      with_(
        ['x'],
        ['url', 'host', 'path', 'query', 'variables', 'headers', 'version', 'after', 'all'].map(
          (name): [string, JsonObject, string] => [operation, input, name],
        ),
      ),
    ),
    ['import_fields', { ...team, first: 5 }, 'first'],
    ['import_rest', { ...rest, ids_only: true }, 'ids_only'],
    ['import_account', { cursor: 'a' }, 'cursor'],
  ];

  it('every bad input with ConnectorInputError, naming the input and not its value', () => {
    expect(BAD.length).toBeGreaterThan(300);
    for (const [operation, input, path] of BAD) {
      const what = `${operation} ${JSON.stringify(input)}`;
      let error: unknown;
      try {
        operationOf(operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      expect((error as ConnectorInputError).path, what).toBe(path);
      expect((error as ConnectorInputError).code, what).toMatch(/^(invalid|unknown)_[a-z]+$/);
    }
  });

  it('it before anything is sent: no request and no call record', async () => {
    for (const [operation, input] of BAD) {
      const what = `${operation} ${JSON.stringify(input)}`;
      expect(await call(operation, input), what).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(s.handed).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  }, 120_000);

  it('not what is good: null as left out, and every edge of a limit', () => {
    const nulls = { cursor: null, updated_since: null, newest_first: null, ids_only: null };
    const good: [string, JsonObject][] = [
      ...LISTS.map((list): [string, JsonObject] => ['import_page', { list, first: 1, ...nulls }]),
      ['import_page', { ...clients, first: 100, cursor: 'a'.repeat(2048) }],
      ['import_page', { ...clients, cursor: '!"#$%&\'()*+,-./09:;<=>?@AZ[\\]^_`az|~' }],
      ['import_page', { ...clients, updated_since: '2024-02-29T23:59:59Z' }],
      ['import_page', { ...clients, updated_since: '2026-03-02T08:00:00.123Z' }],
      ['import_page', { ...clients, updated_since: '2026-03-02T08:00:00+00:00' }],
      ['import_rest', { ...rest, id: 'a'.repeat(500), cursor: null }],
      ['import_account', { list: null }],
      ...ALL,
    ];
    for (const [operation, input] of good) {
      const what = `${operation} ${JSON.stringify(input)}`;
      expect(() => operationOf(operation).build(view, input), what).not.toThrow();
    }
  });
});

describe('errors in a good answer', () => {
  withKit();

  const visits = { list: 'visits', first: 5 };
  const GOOD: JsonObject = {
    visits: { nodes: [{ id: 'a' }], totalCount: 1, pageInfo: { hasNextPage: false } },
  };
  const OBJECT = 'An object of type User was hidden due to permissions';
  const FIELD = 'The field clients on an object of type Query was hidden due to permissions';
  const coded = (code: Json, message = 'x'): JsonObject => ({ message, extensions: { code } });

  it.each<[string, Json, string]>([
    ['the first wording', [{ message: OBJECT }], 'not_allowed'],
    ['the second wording', [{ message: FIELD }], 'not_allowed'],
    ['the wording in capitals', [{ message: OBJECT.toUpperCase() }], 'not_allowed'],
    ['a throttled one', [coded('THROTTLED', 'Throttled')], 'rate_limited'],
    ['a code in small letters', [coded('throttled')], 'rate_limited'],
    ['a sign-in that ran out', [coded('UNAUTHENTICATED')], 'signed_out'],
    ['a fault of the server', [coded('INTERNAL_SERVER_ERROR')], 'unavailable'],
    ['a field that does not exist', [{ message: "Field 'x' doesn't exist" }], 'refused'],
    ['another code', [coded('undefinedField')], 'refused'],
    ['a code that is a number', [coded(5)], 'refused'],
    ['"Throttled" without its code', [{ message: 'Throttled' }], 'refused'],
    ['an error without a message', [{}], 'refused'],
    ['an error that is null', [null], 'refused'],
    ['an error that is a text', [OBJECT], 'refused'],
    // Two at once: the first of the order, wherever it stands.
    ['hidden, then throttled', [{ message: OBJECT }, coded('THROTTLED')], 'rate_limited'],
    ['no field, then signed out', [{ message: 'x' }, coded('UNAUTHENTICATED')], 'signed_out'],
    [
      'server, then signed out',
      [coded('INTERNAL_SERVER_ERROR'), coded('UNAUTHENTICATED')],
      'signed_out',
    ],
    ['hidden, then a fault', [{ message: FIELD }, coded('INTERNAL_SERVER_ERROR')], 'unavailable'],
    ['no field, then hidden', [{ message: 'x' }, { message: OBJECT }], 'not_allowed'],
    ['errors that are no list', { message: OBJECT }, 'bad_answer'],
    ['errors that are a text', 'x', 'bad_answer'],
  ])('%s, beside rows, partial data, null and nothing', async (_what, errors, code) => {
    const partial: JsonObject = { visits: { nodes: [null], totalCount: 1, pageInfo: null } };
    for (const body of [
      { data: GOOD, errors },
      { data: partial, errors },
      { data: null, errors },
      { errors },
    ] as JsonObject[]) {
      s.fault = says(body);
      // The code alone: no row, no wait and nothing of Jobber's text.
      expect(await output('import_page', visits)).toEqual({ error: code });
    }
  });

  it('is so for every operation', async () => {
    s.fault = says({ data: GOOD, errors: [{ message: FIELD }] });
    for (const [operation, input] of ALL) {
      expect(await output(operation, input)).toEqual({ error: 'not_allowed' });
    }
  });

  it('no errors, `null` or an empty list of them are none', async () => {
    for (const errors of [[], null]) {
      s.fault = says({ data: GOOD, errors });
      expect(await output('import_page', visits)).toEqual({ rows: [{ id: 'a' }], total: 1 });
    }
  });

  it('the words of the message in a customer’s own text stop nothing', async () => {
    s.fault = changing((body) => {
      body.data.visits.nodes[0].title = OBJECT;
    });
    expect((await page('import_page', visits)).rows[0]?.title).toBe(OBJECT);
  });

  it('what the made-up Jobber hides is not_allowed, partly or whole', async () => {
    world.hide('User', 'nulls');
    expect(await output('import_page', visits)).toEqual({ error: 'not_allowed' });
    world.hide('Quote', 'nothing');
    const lines = { list: 'quote_lines', first: 5 };
    expect(await output('import_page', lines)).toEqual({ error: 'not_allowed' });
    expect(await output('import_page', { ...lines, ids_only: true })).toEqual({
      error: 'not_allowed',
    });
    // A list nothing is hidden of still comes.
    expect((await page('import_page', { list: 'invoices', first: 5 })).rows).toHaveLength(5);
  });

  it('a place Jobber no longer takes is refused', async () => {
    const first = await page('import_page', visits);
    world.expireCursors();
    const input = { ...visits, cursor: first.next ?? null };
    expect(await output('import_page', input)).toEqual({ error: 'refused' });
  });
});

describe('limits', () => {
  withKit();

  const visits = { list: 'visits', first: 5 };
  const data = { visits: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } } };
  const cost = (
    requestedQueryCost: Json,
    currentlyAvailable: Json,
    restoreRate: Json = 500,
    actualQueryCost: Json = 100,
  ): JsonObject => ({
    cost: {
      requestedQueryCost,
      actualQueryCost,
      throttleStatus: { maximumAvailable: 10_000, currentlyAvailable, restoreRate },
    },
  });

  it.each<[Json, Json, Json, number]>([
    // (3,350 - 1,000) / 500 = 4.7 s. The actual cost, 100, would have fitted.
    [3_350, 1_000, 500, 4_700],
    [4_840, 0, 500, 9_680],
    [101, 100, 500, 2],
    // 100 / 300 s = 333.3 ms, rounded up.
    [200, 100, 300, 334],
    [10_000, 0, 0.001, 86_400_000],
    [10_000, 0, 1e-300, 86_400_000],
  ])('asked %s, left %s, %s a second: a wait of %i ms', async (asked, left, rate, waitMs) => {
    s.fault = says({ data, extensions: cost(asked, left, rate) });
    expect(await output('import_page', visits)).toEqual({ rows: [], total: 0, waitMs });
  });

  it.each<[string, JsonObject | null]>([
    ['as much left as was asked for', cost(100, 100)],
    ['enough for the asked cost, whatever the actual one says', cost(100, 200, 500, 5_000)],
    ['no numbers at all', {}],
    ['no extensions', null],
    ['no requested cost', cost(null, 0)],
    ['no rest', cost(100, null)],
    ['no rate', cost(100, 0, null)],
    ['a rate of 0', cost(100, 0, 0)],
    ['a negative rate', cost(100, 0, -500)],
    ['a negative rest', cost(100, -5)],
    ['a negative cost', cost(-100, -200)],
    ['numbers as texts', cost('100', '0', '500')],
    ['lists', cost([100], [0], [500])],
  ])('%s: no wait', async (_what, extensions) => {
    s.fault = says({ data, extensions });
    expect(await output('import_page', visits)).toEqual({ rows: [], total: 0 });
  });

  it('a number JSON reads as infinite is no wait', async () => {
    const text = JSON.stringify({ data, extensions: cost(3_350, 0) }).replace('3350', '1e999');
    s.fault = () => ({ status: 200, body: text });
    expect(await output('import_page', visits)).toEqual({ rows: [], total: 0 });
  });

  it('the wait stands beside the rows, by the requested cost', async () => {
    // 10 users ask for 10 x 13 = 130 and take 10 x 12 + 1 = 121 of 200: 79 are left, 51 are missing.
    world.pool(200);
    const users = await page('import_page', { list: 'users_activated', first: 10 });
    expect(users.rows).toHaveLength(10);
    expect(users.waitMs).toBe(102);
    world.pool(260);
    const more = await page('import_page', { list: 'users_activated', first: 10 });
    expect(more).not.toHaveProperty('waitMs');
    world.pool(100);
    const lines = { list: 'quote_lines', id: gid('Quote', 20), first: 5 };
    const rest = await page('import_rest', lines);
    expect(rest.rows).toHaveLength(5);
    // Asked for 2 + 5 x 12 = 62, took 2 + 5 x 11 + 1 = 58 of 100: 42 are left, 20 are missing.
    expect(rest.waitMs).toBe(40);
    world.pool(260);
    expect((await page('import_fields', { object: 'team', kind: 'TEXT' })).waitMs).toBe(undefined);
    // 50 definitions ask for 50 x (4 + 1) = 250. The one of the team takes 4 + 1 = 5 of 250, so 5
    // are missing, 10 ms at 500 a second; the five texts of clients take 5 x 4 + 1 = 21, 42 ms.
    world.pool(250);
    expect((await page('import_fields', { object: 'team', kind: 'TEXT' })).waitMs).toBe(10);
    expect((await page('import_fields', { object: 'clients', kind: 'TEXT' })).waitMs).toBe(42);
  });

  it('throttled in a 200: rate_limited, or too_large when the pool can never hold it', async () => {
    world.pool(500);
    const input = { list: 'clients', first: 50 };
    expect(await output('import_page', input)).toEqual({ error: 'rate_limited' });
    // 20 quotes with 20 lines ask for 4,840; the whole pool is 4,839, then 4,840 with less left.
    const lines = { list: 'quote_lines', first: 20 };
    world.pool(4_839, 4_839);
    expect(await output('import_page', lines)).toEqual({ error: 'too_large' });
    world.pool(4_839, 4_840);
    expect(await output('import_page', lines)).toEqual({ error: 'rate_limited' });
    // Without its numbers a throttled answer is one to wait for.
    const errors = [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }];
    s.fault = says({ errors });
    expect(await output('import_page', lines)).toEqual({ error: 'rate_limited' });
  });

  it('429 and 401 are failures with their status', async () => {
    s.fault = faults.status(429);
    expect(await call('import_page', visits)).toMatchObject({
      ok: false,
      code: 'http_429',
      status: 429,
      transient: true,
    });
    const open = await openSource(s.db, s.actor, {
      connectionId: s.connectionId,
      source: nobody,
      features: s.features,
    });
    if (!open.ok) throw new Error(open.code);
    expect(await askSource(open.value, 'account', {})).toEqual({ ok: false, code: 'rate_limited' });
    s.fault = faults.status(401);
    expect(await askSource(open.value, 'account', {})).toEqual({ ok: false, code: 'signed_out' });
  });

  it('an answer of another version, or with a warning, is `old`', async () => {
    const plain = await output('import_page', visits);
    expect(plain).not.toHaveProperty('old');
    world.oldVersion();
    for (const [operation, input] of ROWS) {
      expect(await output(operation, input), operation).toMatchObject({ old: true });
    }
    const old = async (versioning: Json) => {
      s.fault = says({ data, extensions: { versioning } });
      return (await page('import_page', visits)).old;
    };
    expect(await old({ version: '2025-04-16' })).toBe(true);
    expect(await old({ version: '2026-09-25', warning: 'soon' })).toBe(true);
    expect(await old({ version: 20260925 })).toBe(true);
    expect(await old({ version: '2026-09-25' })).toBeUndefined();
    expect(await old({ version: '2026-09-25', warning: null })).toBeUndefined();
    expect(await old({ version: null })).toBeUndefined();
    expect(await old(null)).toBeUndefined();
  });
});

describe('sign-in', () => {
  withWorkspace();

  it('sends PKCE and no scope, and proves the client in the body', async () => {
    const { authorize } = await signIn();
    expect(`${authorize.origin}${authorize.pathname}`).toBe(
      'https://api.getjobber.com/api/oauth/authorize',
    );
    expect([...authorize.searchParams.keys()].sort()).toEqual([
      'client_id',
      'code_challenge',
      'code_challenge_method',
      'redirect_uri',
      'response_type',
      'state',
    ]);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    const [exchange, ...more] = tokenCalls();
    expect(more).toEqual([]);
    expect(exchange?.headers.authorization).toBeUndefined();
    const form = new URLSearchParams(exchange?.body);
    expect(form.get('client_id')).toBe(vendor.clientId);
    expect(form.get('client_secret')).toBe(vendor.clientSecret);
    expect(form.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(form.has('scope')).toBe(false);
  });

  const account = (id: string) =>
    callConnector(ws.db, actorOf(), {
      connectionId: id,
      operation: 'import_account',
      input: {},
      source: 'import',
      features: FEATURE_KEYS_ON,
    });

  it('two calls at once make one refresh, and both use the new token', async () => {
    const { id } = await signIn();
    const [oldAccess] = vendor.live.access;
    const [oldRefresh] = vendor.live.refresh;
    await runsOut(id);
    const before = tokenCalls().length;
    const both = await Promise.all([account(id), account(id)]);
    for (const one of both) {
      expect(one).toMatchObject({ ok: true, output: { label: 'Nordkaj Service AB' } });
    }
    expect(tokenCalls()).toHaveLength(before + 1);
    // Jobber rotates: the old refresh token is dead, and the next refresh uses the new one.
    expect(vendor.live.refresh.has(oldRefresh as string)).toBe(false);
    expect(vendor.live.refresh.size).toBe(1);
    const used = new Set(graphqlCalls().map((r) => r.headers.authorization));
    expect(used.size).toBe(1);
    expect(used.has(`Bearer ${oldAccess}`)).toBe(false);
    await runsOut(id);
    expect(await account(id)).toMatchObject({ ok: true });
    expect(tokenCalls()).toHaveLength(before + 2);
  }, 30_000);

  it('503 at the token address is `unavailable`, and the connection stays signed in', async () => {
    const { id } = await signIn();
    await runsOut(id);
    vendor.mode.error = { status: 503, error: 'temporarily_unavailable' };
    expect(await account(id)).toMatchObject({ ok: false, code: 'http_503', transient: true });
    const open = await openSource(ws.db, actorOf(), {
      connectionId: id,
      source: nobody,
      features: FEATURE_KEYS_ON,
    });
    if (!open.ok) throw new Error(open.code);
    expect(await askSource(open.value, 'account', {})).toEqual({ ok: false, code: 'unavailable' });
    expect(graphqlCalls()).toEqual([]);
    expect(await readOAuthStatus(ws.db, id)).toMatchObject({
      connected: true,
      refreshFailedAt: null,
    });
    vendor.mode.error = null;
    expect(await askSource(open.value, 'account', {})).toMatchObject({ ok: true });
  });
});

describe('secrets', () => {
  withKit();

  it('no token in an answer, an error or a call record, also when Jobber writes it back', async () => {
    const { oauthAccessToken: access, oauthRefreshToken: refresh } = s.planted;
    if (access === undefined || refresh === undefined) throw new Error('not signed in');
    const seen: unknown[] = [];
    const operations: readonly [string, JsonObject][] = [...ALL, ['current_account', {}]];
    const run = async (fault: Fault | null) => {
      s.fault = fault;
      for (const [operation, input] of operations) seen.push(await call(operation, input));
    };
    await run(null);
    await run(faults.echo(jobberFake, [access, refresh]));
    expect(textOf(seen)).toContain('[secret]');
    for (const token of [access, refresh]) {
      await run(faults.edit(jobberFake, { next: token }));
      await run(says({ errors: [{ message: `bad token ${token}`, extensions: { code: token } }] }));
      await run(says({ error: token }, 401));
      await run(says({ error: token }, 500));
      seen.push(await call('import_page', { list: token, first: 5 }));
    }
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(operations.length * 10);
    expect(records.audit?.length).toBeGreaterThan(0);
    for (const [name, token] of Object.entries(s.planted)) {
      expect(foundIn(textOf(seen), formsOf(name, token))).toEqual([]);
      expect(foundIn(textOf(records), formsOf(name, token))).toEqual([]);
      for (const handed of s.handed) {
        expect(foundIn(textOf(handed), formsOf(name, token))).toEqual([]);
      }
    }
    // The access token goes in the one header; the refresh token is not sent at all.
    for (const request of s.requests) {
      expect(request.headers.authorization).toBe(`Bearer ${access}`);
      expect(`${request.url}${request.body}`).not.toContain(access);
      expect(textOf(request)).not.toContain(refresh);
    }
  }, 60_000);

  it('no refresh token of signs that are written another way, in any of those ways', async () => {
    const access = s.planted.oauthAccessToken as string;
    // Of a slash, a plus and a quote each has a form of its own in an address or in JSON.
    const refresh = 'rt/Kq8+w"Zt3/mX+7"Lp/9vB+';
    await storeTokens(s.db, s.actor, {
      connectionId: s.connectionId,
      flow: 'code',
      tokens: {
        accessToken: access,
        refreshToken: refresh,
        expiresAt: new Date(Date.now() + 7_200_000),
        scopes: [],
      },
      kind: 'connect',
    });
    const json = JSON.stringify(refresh).slice(1, -1);
    /** As the letters stand in the JSON text of an answer. */
    const written = {
      'percent-encoded': encodeURIComponent(refresh),
      'percent-encoded as an address': JSON.stringify(encodeURI(refresh)).slice(1, -1),
      'as JSON': json,
      'with \\/': json.replaceAll('/', '\\/'),
      'with \\u': [...refresh]
        .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
        .join(''),
    };
    const seen: unknown[] = [];
    for (const [what, form] of Object.entries(written)) {
      const body = `{"data":{"visits":{"nodes":[{"id":"a","title":"x ${form} y","${form}":1}],"totalCount":1,"pageInfo":{"hasNextPage":false}}}}`;
      expect(() => JSON.parse(body), what).not.toThrow();
      s.fault = () => ({ status: 200, headers: { 'x-echo': encodeURIComponent(refresh) }, body });
      const rows = (await page('import_page', { list: 'visits', first: 5 })).rows;
      expect(rows, what).toEqual([{ id: 'a', title: 'x [secret] y', '[secret]': 1 }]);
      seen.push(rows);
      s.fault = () => ({ status: 200, body: `{"data":{"account":{"id":"a","name":"${form}"}}}` });
      expect(await output('import_account'), what).toEqual({ id: 'a', label: '[secret]' });
      for (const status of [400, 500]) {
        s.fault = () => ({ status, body: `{"error":"${form}"}` });
        seen.push(await call('import_page', { list: 'visits', first: 5 }));
      }
    }
    seen.push(await recordsOf(s));
    const needles = [
      ...formsOf('refresh', refresh),
      ...Object.entries(written).map(([label, value]) => ({ label, value })),
    ];
    expect(foundIn(textOf(seen), needles)).toEqual([]);
  });

  it('a call record holds the address and no text of the query', async () => {
    await call('import_page', { list: 'clients', first: 5, cursor: null });
    const { calls } = await recordsOf(s);
    expect(calls).toHaveLength(1);
    expect(calls?.[0]).toMatchObject({
      method: 'POST',
      host: 'api.getjobber.com',
      path: '/api/graphql',
      status: 200,
      error_code: null,
    });
    expect(textOf(calls)).not.toMatch(/query|totalCount|example\.com/);
  });
});

describe('who can call', () => {
  withKit();

  it('a data source and a scheduled import are refused, whatever the operation', async () => {
    const access = {
      schema: { types: [] },
      policy: effectivePolicy(buildAccessPolicy([], { id: newId() }), { types: [] }),
      features: ['records.csv', ...s.features],
    };
    const row = await readConnection(s.db, s.connectionId);
    for (const [operation, input] of [...ALL, ['current_account', {}] as const]) {
      const rows = { format: 'json' as const, pointer: '/data' };
      for (const source of ['datasource', 'import'] as const) {
        const got = await connectorRows(s.db, s.actor, {
          connectionId: s.connectionId,
          operation,
          input,
          rows,
          columns: [],
          maxRows: 10,
          source,
          features: s.features,
        });
        expect(got).toMatchObject({ ok: false, code: 'operation_not_allowed' });
      }
      const issues = definitionIssues(access, row, {
        connectionId: s.connectionId,
        operation,
        input,
        rows,
        mapping: [],
        typeId: newId(),
      });
      expect(issues).toContainEqual({ path: 'operation', code: 'operation_not_allowed' });
    }
    expect(s.handed).toEqual([]);
  });

  it('nobody while a feature is off', async () => {
    for (const off of ['intake.jobber', 'connectors.oauth', 'connectors.core']) {
      const features = s.features.filter((key) => key !== off);
      for (const [operation, input] of ALL) {
        expect(await call(operation, input, features), off).toMatchObject({
          ok: false,
          code: 'connector_off',
        });
      }
    }
    expect(s.handed).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  });
});
