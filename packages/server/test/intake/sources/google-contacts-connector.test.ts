// The connector `google_contacts` through the real gate, against the made-up Google Contacts of
// fakes/google-contacts.ts: the exact address each operation asks for and what it gives back, every
// input it refuses, the runner's code of every refusal, that no token comes out of it and that it
// does nothing but read. The source that uses it is tested on its own.
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authorizeUrl, callConnector, newState } from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import { GOOGLE_CONTACTS_HOST, googleContacts } from '../../../src/connectors/types/google.ts';
import type { CallOutcome, IntakeSource } from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  ACCOUNT,
  googleContactsFake as fake,
  GROUP_FIELDS,
  PEOPLE,
  PERSON_FIELDS,
  SOURCES,
} from './fakes/google-contacts.ts';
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

const API = 'https://people.googleapis.com/v1';
const IMPORTS = ['import_page', 'import_groups', 'import_account', 'import_count'];
/** Everybody with a contact source, and the one with a profile only, whom the fake lists too. */
const ALIVE = PEOPLE + 1;

// Typed by hand, as the constants of the fake are.
const FIELDS =
  'addresses%2Cbiographies%2Cbirthdays%2CemailAddresses%2Cevents%2Cmemberships%2Cmetadata%2Cnames%2Cnicknames%2Corganizations%2CphoneNumbers%2Crelations%2Curls%2CuserDefined';
const PAGE_END = `personFields=${FIELDS}&sources=READ_SOURCE_TYPE_CONTACT&requestSyncToken=true&prettyPrint=false`;
const GROUP_END = 'groupFields=groupType%2CmemberCount%2Cmetadata%2Cname&prettyPrint=false';
const COUNT_URL = `${API}/people/me/connections?pageSize=1&personFields=metadata&sources=READ_SOURCE_TYPE_CONTACT&prettyPrint=false`;

/** What the `errors` ask through the runner; no other case asks this source anything. */
let asking: { operation: string; input: JsonObject } | null = null;
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const nobody: IntakeSource = {
  key: 'google_contacts',
  feature: 'intake.google_contacts',
  connectors: ['google_contacts'],
  kind: 'address_book',
  operations: IMPORTS,
  params: [],
  pace: { minIntervalMs: 0, pageSize: 200, maxCalls: 1, timeoutMs: 10_000 },
  async account(ctx) {
    if (asking === null) return none();
    const outcome = await ctx.call(asking.operation, asking.input);
    return outcome.ok ? { ok: true, value: { id: null, label: null } } : outcome;
  },
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  asking = null;
  s = await startSource(nobody, fake);
});
afterEach(() => s.close());

const call = (operation: string, input: JsonObject = {}, features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    // The test of a connection is open to `test` alone, every other operation to the import.
    source: operation.startsWith('import_') ? 'import' : 'test',
    features,
  });

/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  return answer.output;
}

/** What the runner tells a source of a call. */
async function told(operation: string, input: JsonObject): Promise<CallOutcome | undefined> {
  asking = { operation, input };
  await askSource(await s.open(), 'account', {});
  return s.outcomes.at(-1);
}

/** The whole address of the last request, as the vendor got it. */
function asked(): string {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return `https://${got.headers.host}${got.url}`;
}

/** The vendor answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const operationOf = (key: string) => {
  const found = googleContacts.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: GOOGLE_CONTACTS_HOST, settings: {} };

/** One good input of every operation. */
const ALL: readonly [string, JsonObject][] = [
  ['import_page', { size: 200 }],
  ['import_groups', { size: 1000 }],
  ['import_account', {}],
  ['import_count', {}],
  ['check_access', {}],
];
const inputOf = (operation: string): JsonObject =>
  ALL.find(([key]) => key === operation)?.[1] ?? {};

const rowsOf = (got: Record<string, Json>) => got.rows as JsonObject[];
const textIn = (got: Record<string, Json>, name: string): string => {
  const value = got[name];
  if (typeof value !== 'string') throw new Error(`no ${name}`);
  return value;
};

/** A read of everything, page by page: the number of rows and the mark it ends with. */
async function readAll(size: number): Promise<{ rows: number; sync: string }> {
  let rows = 0;
  let page: string | undefined;
  for (;;) {
    const got = await output('import_page', { size, ...(page && { page_token: page }) });
    rows += rowsOf(got).length;
    if (got.next === undefined) return { rows, sync: textIn(got, 'sync') };
    expect(got).not.toHaveProperty('sync');
    page = textIn(got, 'next');
  }
}

const REFUSED_400 = { ok: false, code: 'http_400', status: 400 };

describe('registered', () => {
  it('with three fixed hosts, no settings or secrets, and the five operations that read', () => {
    expect(getConnector('google_contacts')).toBe(googleContacts);
    expect(googleContacts.feature).toBe('intake.google_contacts');
    expect(googleContacts.hosts).toEqual({
      fixed: ['people.googleapis.com', 'accounts.google.com', 'oauth2.googleapis.com'],
    });
    expect(googleContacts.settings).toEqual([]);
    expect(googleContacts.secrets).toEqual([]);
    expect(googleContacts.operations.map((o) => o.key)).toEqual([...IMPORTS, 'check_access']);
    for (const operation of googleContacts.operations) {
      expect(operation.output).toEqual([]);
      for (const unset of ['rows', 'raw', 'readError']) expect(operation).not.toHaveProperty(unset);
    }
    expect(googleContacts.test).toMatchObject({ operation: 'check_access', input: {} });
    const statuses = [199, 200, 204, 301, 400, 401, 403, 404, 429, 500];
    expect(statuses.filter((status) => googleContacts.test?.ok?.(status))).toEqual([200, 204]);
  });

  it('signs in with Google for the one scope that reads the address book', () => {
    expect(googleContacts.oauth).toEqual({
      flow: 'code',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: ['https://www.googleapis.com/auth/contacts.readonly'],
      clientAuth: 'body',
      extraParams: { access_type: 'offline', prompt: 'consent' },
      clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID',
      clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
    });
    const url = new URL(
      authorizeUrl(googleContacts, {
        clientId: 'made-up',
        redirectUri: 'https://app.example.com/api/connections/oauth/callback',
        state: newState(),
        challenge: 'c'.repeat(43),
      }),
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: 'https://www.googleapis.com/auth/contacts.readonly',
      code_challenge_method: 'S256',
    });
    const [feature] = FEATURES.filter((f) => f.key === 'intake.google_contacts');
    expect(feature?.description).toMatch(/off unless granted$/);
  });

  it('the constants are those of the fake', () => {
    expect(decodeURIComponent(FIELDS)).toBe(PERSON_FIELDS);
    expect(GROUP_END).toContain(encodeURIComponent(GROUP_FIELDS));
    expect(PAGE_END).toContain(SOURCES);
  });

  it.each(['intake.google_contacts', 'connectors.oauth'])(
    'without %s nothing is called',
    async (off) => {
      const without = s.features.filter((key) => key !== off);
      expect(without).toHaveLength(s.features.length - 1);
      for (const [operation, input] of ALL) {
        expect(await call(operation, input, without)).toMatchObject({
          ok: false,
          code: 'connector_off',
        });
      }
      expect(s.handed).toEqual([]);
    },
  );
});

describe('import_page', () => {
  it('reads everybody page by page; only the last page has the mark', async () => {
    const first = await output('import_page', { size: 1000 });
    expect(asked()).toBe(`${API}/people/me/connections?pageSize=1000&${PAGE_END}`);
    expect(s.requests[0]).toMatchObject({ method: 'GET', body: '' });
    expect(s.requests[0]?.headers.authorization).toBe(`Bearer ${s.planted.oauthAccessToken}`);
    expect(Object.keys(first).sort()).toEqual(['next', 'rows']);
    expect(rowsOf(first)).toHaveLength(1000);
    expect(rowsOf(first)[0]).toMatchObject({ resourceName: 'people/c5704543401832087553' });

    const next = textIn(first, 'next');
    const last = await output('import_page', { size: 1000, page_token: next });
    expect(asked()).toBe(
      `${API}/people/me/connections?pageSize=1000&pageToken=${next}&${PAGE_END}`,
    );
    expect(Object.keys(last).sort()).toEqual(['rows', 'sync']);
    expect(rowsOf(last)).toHaveLength(ALIVE - 1000);
  });

  it('a read of changes sends the mark with every page', async () => {
    const { rows, sync } = await readAll(500);
    expect(rows).toBe(ALIVE);
    // 501 deletions: more than one page of changes.
    for (let n = 100; n <= 600; n += 1) {
      s.world.deleteRow('contacts', (0x4f2a9c0000000000n + BigInt(n)).toString(16));
    }
    const first = await output('import_page', { size: 500, sync_token: sync });
    expect(asked()).toBe(`${API}/people/me/connections?pageSize=500&syncToken=${sync}&${PAGE_END}`);
    expect(rowsOf(first)).toHaveLength(500);
    const next = textIn(first, 'next');
    const last = await output('import_page', { size: 500, page_token: next, sync_token: sync });
    expect(asked()).toBe(
      `${API}/people/me/connections?pageSize=500&pageToken=${next}&syncToken=${sync}&${PAGE_END}`,
    );
    expect(rowsOf(last)).toHaveLength(1);
    expect(textIn(last, 'sync')).not.toBe(sync);

    // Google's 400: the page token without the mark, or with another size.
    expect(await call('import_page', { size: 500, page_token: next })).toMatchObject(REFUSED_400);
    expect(
      await call('import_page', { size: 499, page_token: next, sync_token: sync }),
    ).toMatchObject(REFUSED_400);
  });

  it('a page token with another size is Google 400, and so is an expired mark', async () => {
    const first = await output('import_page', { size: 1000 });
    const next = textIn(first, 'next');
    expect(await call('import_page', { size: 999, page_token: next })).toMatchObject(REFUSED_400);
    const last = await output('import_page', { size: 1000, page_token: next });
    s.world.expireMarks();
    const input = { size: 1000, sync_token: textIn(last, 'sync') };
    expect(await call('import_page', input)).toMatchObject(REFUSED_400);
    expect(await told('import_page', input)).toEqual({ ok: false, code: 'refused', status: 400 });
  });

  it('gives the objects as they come; a missing list is no rows, an empty token none', async () => {
    const row = { resourceName: 'people/c1', somethingNew: [null, 0, false, ''] };
    s.fault = says({ connections: [row, {}], nextPageToken: 'a+/=_.~:-Z9', nextSyncToken: '' });
    expect(await output('import_page', { size: 1 })).toEqual({
      rows: [row, {}],
      next: 'a+/=_.~:-Z9',
    });
    s.fault = says({ nextSyncToken: 't'.repeat(16_384), nextPageToken: '', totalItems: 3 });
    expect(await output('import_page', { size: 1 })).toEqual({
      rows: [],
      sync: 't'.repeat(16_384),
    });
  });

  it('an address that fits the pattern is only ever the value of a parameter', async () => {
    const address = 'https://foreign.example.com/next?page=2&pageSize=1#top';
    s.fault = says({ nextPageToken: address });
    const got = await output('import_page', { size: 10 });
    s.fault = null;
    await call('import_page', { size: 10, page_token: textIn(got, 'next') });
    expect(asked()).toBe(
      `${API}/people/me/connections?pageSize=10&pageToken=${encodeURIComponent(address)}&${PAGE_END}`,
    );
  });

  it('another shape, or a token that is no token, is bad_answer', async () => {
    const tokens: Json[] = [
      '{{secret:oauthAccessToken}}',
      'a{',
      'a}',
      'a b',
      'a\n',
      'a\u007f',
      'å',
      't'.repeat(16_385),
      5,
      null,
      true,
      ['x'],
    ];
    const odd: Json[] = [
      { connections: null },
      { connections: {} },
      { connections: 'x' },
      { connections: [null] },
      { connections: [{}, []] },
      ...tokens.flatMap((bad): Json[] => [{ nextPageToken: bad }, { nextSyncToken: bad }]),
    ];
    for (const body of odd) {
      s.fault = says(body);
      const got = await output('import_page', { size: 10 });
      expect(got, JSON.stringify(body).slice(0, 80)).toEqual({ error: 'bad_answer' });
    }
    expect(s.requests).toHaveLength(odd.length);
  });
});

describe('import_groups', () => {
  it('asks for the groups, page by page', async () => {
    const all = await output('import_groups', { size: 1000 });
    expect(asked()).toBe(`${API}/contactGroups?pageSize=1000&${GROUP_END}`);
    expect(Object.keys(all)).toEqual(['rows']);
    expect(rowsOf(all).map((g) => g.name)).toEqual([
      'myContacts',
      'starred',
      'Kunder',
      'VIP|Guld',
      'Leverantörer',
    ]);
    const first = await output('import_groups', { size: 2 });
    const next = textIn(first, 'next');
    const second = await output('import_groups', { size: 2, page_token: next });
    expect(asked()).toBe(`${API}/contactGroups?pageSize=2&pageToken=${next}&${GROUP_END}`);
    expect(rowsOf(second).map((g) => g.name)).toEqual(['Kunder', 'VIP|Guld']);
    expect(await call('import_groups', { size: 3, page_token: next })).toMatchObject(REFUSED_400);
  });

  it('a missing list is no rows; other shapes and tokens are bad_answer', async () => {
    s.fault = says({ nextSyncToken: 'a b' });
    // Of the sync token, which is never sent back, only that it is there.
    expect(await output('import_groups', { size: 10 })).toEqual({ rows: [], last: true });
    const odd: Json[] = [
      { contactGroups: {} },
      { contactGroups: [1] },
      { nextPageToken: 'https://foreign.example.com/ ?page=2' },
      { nextPageToken: 7 },
    ];
    for (const body of odd) {
      s.fault = says(body);
      expect(await output('import_groups', { size: 10 }), JSON.stringify(body)).toEqual({
        error: 'bad_answer',
      });
    }
  });
});

describe('import_account', () => {
  it('asks who signed in', async () => {
    expect(await output('import_account')).toEqual({ id: ACCOUNT.id, label: ACCOUNT.label });
    expect(asked()).toBe(`${API}/people/me?personFields=metadata%2Cnames&prettyPrint=false`);
  });

  it('takes the primary name, else the first, else none', async () => {
    const primary = { metadata: { primary: true }, displayName: 'Huvud' };
    const cases: [Json, Json][] = [
      [{ resourceName: 'people/1', names: [{ displayName: 'Ett' }, primary] }, 'Huvud'],
      [
        { resourceName: 'people/1', names: [{ displayName: 'Ett' }, { displayName: 'Två' }] },
        'Ett',
      ],
      [{ resourceName: 'people/1', names: [{}] }, null],
      [{ resourceName: 'people/1', names: [] }, null],
      [{ resourceName: 'people/1' }, null],
    ];
    for (const [body, label] of cases) {
      s.fault = says(body);
      expect(await output('import_account'), JSON.stringify(body)).toEqual({
        id: 'people/1',
        label,
      });
    }
    s.fault = says({});
    expect(await output('import_account')).toEqual({ id: null, label: null });
    const odd: Json[] = [
      { resourceName: 5 },
      { names: {} },
      { names: [null] },
      { names: [{ displayName: 5 }] },
      { names: [{ metadata: 'x' }] },
    ];
    for (const body of odd) {
      s.fault = says(body);
      expect(await output('import_account'), JSON.stringify(body)).toEqual({ error: 'bad_answer' });
    }
  });
});

describe('import_count', () => {
  it('asks for one person and gives the number of all', async () => {
    expect(await output('import_count')).toEqual({ count: ALIVE });
    expect(asked()).toBe(COUNT_URL);
  });

  it('a missing number is 0; anything else than a whole number is bad_answer', async () => {
    s.fault = says({});
    expect(await output('import_count')).toEqual({ count: 0 });
    for (const bad of [-1, 1.5, '3', null, 1e300]) {
      s.fault = says({ totalItems: bad });
      expect(await output('import_count'), String(bad)).toEqual({ error: 'bad_answer' });
    }
  });
});

describe('check_access', () => {
  it('asks what the count asks, and gives nothing', async () => {
    expect(await call('check_access')).toMatchObject({ ok: true, status: 200, output: {} });
    expect(asked()).toBe(COUNT_URL);
  });
});

describe('answers that cannot be read (V2)', () => {
  it.each(ALL)('%s never throws: bad_answer', async (operation, input) => {
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'nothing in a 200': faults.empty(200),
      'null in a 200': says(null),
      'a list': says([]),
      'a text': says('x'),
      '10,000 levels': () => ({
        status: 200,
        body: `{"connections":${'['.repeat(10_000)}${']'.repeat(10_000)}}`,
      }),
      'broken UTF-8': () => ({
        status: 200,
        body: Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]),
      }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      expect(await output(operation, input), what).toEqual({ error: 'bad_answer' });
    }
  });

  it.each([
    ['import_page', { rows: [], empty: true }],
    ['import_groups', { rows: [], empty: true }],
    ['import_account', { id: null, label: null }],
    ['import_count', { count: 0 }],
    ['check_access', {}],
  ])('%s: an empty 204 or 304', async (operation, want) => {
    for (const status of [204, 304]) {
      s.fault = faults.empty(status);
      expect(await output(operation, inputOf(operation))).toEqual(want);
    }
  });
});

describe('refuses', () => {
  const BAD_TOKENS: Json[] = [
    '',
    'a b',
    'a\n',
    'a\t',
    'a\u007f',
    'å',
    'a{',
    'a}',
    '{{secret:oauthAccessToken}}',
    't'.repeat(16_385),
    7,
    true,
    ['x'],
    { token: 'x' },
  ];
  const BAD: [string, JsonObject, string, string][] = [
    ...[undefined, null, 0, -1, 1001, 1.5, Number.NaN, '200', [200]].flatMap(
      (bad): [string, JsonObject, string, string][] => [
        ['import_page', { size: bad as Json }, 'size', 'invalid_number'],
        ['import_groups', { size: bad as Json }, 'size', 'invalid_number'],
      ],
    ),
    ...BAD_TOKENS.flatMap((bad): [string, JsonObject, string, string][] => [
      ['import_page', { size: 1, page_token: bad }, 'page_token', 'invalid_page_token'],
      ['import_page', { size: 1, sync_token: bad }, 'sync_token', 'invalid_sync_token'],
      ['import_groups', { size: 1, page_token: bad }, 'page_token', 'invalid_page_token'],
    ]),
    // No operation takes a place to go to, a mask, a method, a header or a body.
    ...ALL.flatMap(([operation, input]) =>
      [
        'path',
        'url',
        'host',
        'method',
        'headers',
        'body',
        'query',
        'personFields',
        'sources',
        'pageSize',
        'resourceName',
      ].map((name): [string, JsonObject, string, string] => [
        operation,
        { ...input, [name]: 'x' },
        name,
        'unknown_input',
      ]),
    ),
    ['import_groups', { size: 1, sync_token: 'abc' }, 'sync_token', 'unknown_input'],
    ['import_account', { size: 1 }, 'size', 'unknown_input'],
    ['import_count', { page_token: 'abc' }, 'page_token', 'unknown_input'],
    ['check_access', { size: 1 }, 'size', 'unknown_input'],
  ];

  it('every bad input with ConnectorInputError, naming the input and not its value', () => {
    for (const [operation, input, path, code] of BAD) {
      const what = `${operation} ${JSON.stringify(input).slice(0, 80)}`;
      let error: unknown;
      try {
        operationOf(operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      expect([(error as ConnectorInputError).path, (error as ConnectorInputError).code]).toEqual([
        path,
        code,
      ]);
    }
  });

  it('each of them before anything is sent: invalid_input, no request, no call record', async () => {
    for (const [operation, input] of BAD) {
      const answer = await call(operation, input);
      expect(answer, operation).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(s.handed).toEqual([]);
    expect(s.requests).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  }, 60_000);

  it('not what is good: null as left out, and every edge of a limit', () => {
    const good: [string, JsonObject][] = [
      ...ALL,
      ['import_page', { size: 1, page_token: null, sync_token: null, url: null }],
      ['import_page', { size: 1000, page_token: 'a', sync_token: '&pageSize=1#?%41+^"<>\\|' }],
      ['import_groups', { size: 1, page_token: 't'.repeat(16_384) }],
    ];
    for (const [operation, input] of good) {
      expect(() => operationOf(operation).build(view, input), operation).not.toThrow();
    }
    const { url } = operationOf('import_page').build(view, {
      size: 1,
      page_token: null,
      sync_token: null,
    });
    expect(url).toBe(`${API}/people/me/connections?pageSize=1&${PAGE_END}`);
  });
});

describe('errors', () => {
  it.each([
    [400, 'refused'],
    [401, 'signed_out'],
    [403, 'not_allowed'],
    [404, 'not_found'],
    [410, 'refused'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('%i is %s to a source, with its status', async (status, code) => {
    s.fault = faults.status(status);
    for (const operation of IMPORTS) {
      expect(await told(operation, inputOf(operation)), operation).toEqual({
        ok: false,
        code,
        status,
      });
    }
    // The test of a connection is no question of a source.
    expect(await call('check_access')).toMatchObject({ ok: false, code: `http_${status}`, status });
  });

  it('no answer in time is unavailable, more than 4 MiB too_large, no JSON bad_answer', async () => {
    const input = { size: 200 };
    s.fault = faults.hang();
    s.timeoutMs = 300;
    expect(await told('import_page', input)).toEqual({ ok: false, code: 'unavailable' });
    s.timeoutMs = null;
    s.fault = () => ({ status: 200, body: `{}${' '.repeat(4_194_304)}` });
    expect(await told('import_page', input)).toEqual({ ok: false, code: 'too_large' });
    s.fault = faults.notJson();
    expect(await told('import_page', input)).toEqual({
      ok: false,
      code: 'bad_answer',
      status: 200,
    });
    s.fault = null;
    expect(await told('import_page', input)).toMatchObject({ ok: true });
  });
});

describe('secrets', () => {
  it('no token is in an output, code, call record or audit row, also when Google echoes it', async () => {
    const planted = Object.values(s.planted);
    expect(planted).toHaveLength(2);
    const seen: unknown[] = [];
    const run = async (fault: Fault | null) => {
      s.fault = fault;
      for (const [operation, input] of ALL) seen.push(await call(operation, input));
    };
    await run(null);
    await run(faults.echo(fake, planted));
    expect(textOf(seen)).toContain('[secret]');
    for (const token of planted) {
      await run(says({ error: { code: 400, message: `bad token ${token}` } }, 400));
      await run(says({ resourceName: token, connections: [{ etag: token }] }));
      seen.push(await call('import_page', { size: 1, page_token: `${token} ` }));
    }
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(ALL.length * 6);
    expect(records.audit?.length).toBeGreaterThan(0);
    for (const [name, token] of Object.entries(s.planted)) {
      expect(foundIn(textOf(seen), formsOf(name, token))).toEqual([]);
      expect(foundIn(textOf(records), formsOf(name, token))).toEqual([]);
    }
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.handed).toHaveLength(ALL.length);
    for (const request of s.handed) {
      expect(request.headers).toEqual({ authorization: 'Bearer {{secret:oauthAccessToken}}' });
      expect(`${request.url}${request.body}`).not.toMatch(/secret/);
      for (const [name, token] of Object.entries(s.planted)) {
        expect(foundIn(textOf(request), formsOf(name, token))).toEqual([]);
      }
    }
    for (const request of s.requests) {
      expect(request.url).not.toContain(s.planted.oauthAccessToken);
      expect(textOf(request)).not.toContain(s.planted.oauthRefreshToken);
    }
  });
});

describe('no request but GET', () => {
  it('every operation, from every sample input: a GET to one path, within the limits', () => {
    const inputs: Record<string, readonly JsonObject[]> = fake.inputs;
    expect(Object.keys(inputs).sort()).toEqual(googleContacts.operations.map((o) => o.key).sort());
    for (const { key, build } of googleContacts.operations) {
      for (const input of [...(inputs[key] ?? []), inputOf(key)]) {
        const request = build(view, input);
        expect(
          badRequest(fake, { ...request, body: '', headers: { ...request.headers } }),
        ).toBeNull();
        expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method).toBe('GET');
        expect(request.policy).toEqual({ timeoutMs: 10_000, maxResponseBytes: 4_194_304 });
        const url = new URL(request.url);
        expect(url.origin).toBe('https://people.googleapis.com');
        expect(url.searchParams.getAll('prettyPrint')).toEqual(['false']);
      }
    }
  });

  it('Google receives nothing else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.requests).toHaveLength(ALL.length);
    expect(new Set(s.requests.map((r) => r.method))).toEqual(new Set(['GET']));
    expect(new Set(s.requests.map((r) => r.headers.host))).toEqual(
      new Set(['people.googleapis.com']),
    );
    expect(s.badRequests()).toEqual([]);
  });
});
