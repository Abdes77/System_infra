// The connector `microsoft_contacts` through the real gate, against the made-up Outlook contacts of
// fakes/microsoft.ts: what each operation asks for and gives back, every input it refuses, how a
// link is cut to its token, the sign-in with its refresh, that no secret comes out of it and that
// it does nothing but read. Nothing here calls Microsoft. The source is tested on its own.
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressRequest, EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  authorizeUrl,
  type ConnectorCallSource,
  callConnector,
  challengeOf,
  newState,
  newVerifier,
  oauthClient,
  storeTokens,
  tokenRequest,
} from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import {
  MICROSOFT_GRAPH_HOST,
  microsoftContacts,
  PEOPLE_SELECT,
} from '../../../src/connectors/types/microsoft.ts';
import type { CallOutcome, IntakeSource } from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  BIN_ID,
  CHANGE_DELETED,
  DEFAULT_ID,
  GROUP_IDS,
  HAND_IDS,
  HOME_ID,
  KUNDER_ID,
  LEVERANTORER_ID,
  type MicrosoftWorld,
  type MicrosoftWorldOptions,
  microsoftFake,
  microsoftWorld,
  NEW_IDS,
  NORR_ID,
  PEOPLE_SELECT_SENT,
  PRIVAT_ID,
  ROOT_ID,
} from './fakes/microsoft.ts';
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

const API = 'https://graph.microsoft.com/v1.0';
const AUTHORIZE = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const IMMUTABLE = 'IdType="ImmutableId"';
const BAD = { error: 'bad_answer' };
const EMPTY = { rows: [], empty: true };
const PERSON = HAND_IDS[1] as string;
const FOLDER_SELECT = '%24select=id%2CparentFolderId';
const PEOPLE_QUERY = `%24select=${PEOPLE_SELECT_SENT.replaceAll(',', '%2C')}`;
const part = encodeURIComponent;
/** A value in a query as `URLSearchParams` writes it. */
const queryValue = (of: string) => new URLSearchParams([['', of]]).toString().slice(1);

const IMPORTS = [
  'import_home',
  'import_page',
  'import_person',
  'import_folders',
  'import_folder',
  'import_groups',
  'import_group',
  'import_account',
];

/** What the source below asks next, and what its `ctx.call` answered. */
let asks: [string, JsonObject] = ['import_account', {}];
let said: CallOutcome | null = null;
const none = async () => ({ ok: false as const, code: 'not_found' as const });
/** A source that asks one thing, so that a failure is seen as a source sees it. */
const probe: IntakeSource = {
  key: 'microsoft_contacts',
  feature: 'intake.microsoft_contacts',
  connectors: ['microsoft_contacts'],
  kind: 'address_book',
  operations: IMPORTS,
  params: [],
  pace: { minIntervalMs: 0, pageSize: 100, maxCalls: 1, timeoutMs: 4_000 },
  async account(ctx) {
    said = await ctx.call(...asks);
    return said.ok ? { ok: true, value: { id: null, label: null } } : said;
  },
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(probe, microsoftFake);
});
afterEach(() => s.close());

const world = () => s.world as MicrosoftWorld;
/** Another mailbox for this test. */
async function mailbox(options: MicrosoftWorldOptions): Promise<void> {
  await s.close();
  s = await startSource(probe, { ...microsoftFake, world: () => microsoftWorld(options) });
}

const call = (operation: string, input: JsonObject = {}, features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    // The test of a connection is open to `test` alone, every other operation to the import.
    source: operation.startsWith('import_') ? 'import' : 'test',
    features,
  });

/** What a source gets for this call. */
async function outcome(operation: string, input: JsonObject = {}): Promise<CallOutcome> {
  const opened = await s.tryOpen();
  if (!opened.ok) throw new Error(`openSource answers ${opened.code}`);
  asks = [operation, input];
  said = null;
  const answer = await askSource(opened.value, 'account', {});
  // The runner refreshes the token before it asks the source.
  return said ?? (answer as CallOutcome);
}

/** The output of a call that must work; none may hold a placeholder of the gate. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  expect(textOf(answer.output)).not.toContain('{{');
  return answer.output;
}

interface Page {
  rows: JsonObject[];
  next?: string | number;
  delta?: string;
  empty?: true;
}
const page = async (operation: string, input: JsonObject = {}): Promise<Page> =>
  (await output(operation, input)) as unknown as Page;
const ids = (of: Page): Json[] => of.rows.map((row) => row.id ?? null);

/** The last request as the vendor got it: the whole address and what the headers say. */
function asked(): { url: string; prefer: string | undefined } {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  expect(got.method).toBe('GET');
  expect(got.body).toBe('');
  expect(got.headers.authorization).toBe(`Bearer ${s.planted.oauthAccessToken}`);
  return { url: `https://${got.headers.host}${got.url}`, prefer: got.headers.prefer };
}
const to = (address: string, size?: number) => ({
  url: `${API}${address}`,
  prefer: size === undefined ? IMMUTABLE : `${IMMUTABLE}, odata.maxpagesize=${size}`,
});

/** The vendor answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** What an empty 204 and an empty 304 give. */
async function whenEmpty(operation: string, input: JsonObject = {}): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const status of [204, 304]) {
    s.fault = faults.empty(status);
    out.push(await output(operation, input));
  }
  expect(s.requests).toHaveLength(2);
  return out;
}

const operationOf = (key: string) => {
  const found = microsoftContacts.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: MICROSOFT_GRAPH_HOST, settings: {} };

/** Good inputs of every operation. */
const LISTS: readonly [string, JsonObject][] = [
  ['import_home', {}],
  ['import_page', { size: 100 }],
  ['import_page', { size: 100, folder: KUNDER_ID }],
  ['import_folders', {}],
  ['import_folders', { folder: KUNDER_ID }],
  ['import_groups', {}],
];
const SINGLE: readonly [string, JsonObject][] = [
  ['import_person', { person: PERSON }],
  ['import_folder', { folder: KUNDER_ID }],
  ['import_group', { group: GROUP_IDS.vip }],
  ['import_account', {}],
  ['current_user', {}],
];
const ALL = [...LISTS, ...SINGLE];

describe('registered', () => {
  it('with two fixed hosts, no settings, no pasted secret and nine operations that read', () => {
    expect(getConnector('microsoft_contacts')).toBe(microsoftContacts);
    expect(microsoftContacts.hosts).toEqual({
      fixed: ['graph.microsoft.com', 'login.microsoftonline.com'],
    });
    expect(microsoftContacts.settings).toEqual([]);
    expect(microsoftContacts.secrets).toEqual([]);
    expect(microsoftContacts.operations.map((o) => o.key)).toEqual([...IMPORTS, 'current_user']);
    for (const operation of microsoftContacts.operations) {
      expect(operation.output, operation.key).toEqual([]);
      // Without `rows`, data sources and scheduled imports refuse the operation.
      for (const member of ['rows', 'readError', 'raw']) {
        expect(operation, operation.key).not.toHaveProperty(member);
      }
    }
    expect(microsoftContacts.test).toMatchObject({ operation: 'current_user', input: {} });
    const counts = [199, 200, 204, 302, 401].map((status) => microsoftContacts.test?.ok?.(status));
    expect(counts).toEqual([false, true, false, false, false]);
  });

  it('signs in with these addresses, scopes and variables, and revokes nowhere', () => {
    expect(microsoftContacts.oauth).toEqual({
      flow: 'code',
      authorizeUrl: AUTHORIZE,
      tokenUrl: TOKEN_URL,
      scopes: ['Contacts.Read', 'User.Read', 'offline_access'],
      clientIdEnv: 'OAUTH_MICROSOFT_CLIENT_ID',
      clientSecretEnv: 'OAUTH_MICROSOFT_CLIENT_SECRET',
      extraParams: { prompt: 'select_account' },
      clientAuth: 'body',
    });
  });

  it('asks for the 37 members of a person by one constant text', () => {
    expect(PEOPLE_SELECT).toBe(PEOPLE_SELECT_SENT);
    expect(new Set(PEOPLE_SELECT.split(',')).size).toBe(37);
  });

  // The gap that TIMPVH closed: no step of a workflow reads the address book of a colleague, nor
  // the name and the addresses of the account.
  it('no caller but the import reads, and none but the test asks for the account', async () => {
    const from = (operation: string, input: JsonObject, source: ConnectorCallSource) =>
      callConnector(s.db, s.actor, {
        connectionId: s.connectionId,
        operation,
        input,
        source,
        features: s.features,
      });
    const all = [
      'test',
      'workflow',
      'schedule',
      'datasource',
      'import',
      'script',
      'inbox',
    ] as const;
    for (const [operation, input] of ALL) {
      const listed = operation === 'current_user' ? 'test' : 'import';
      const { sources } = microsoftContacts.operations.find((o) => o.key === operation) ?? {};
      expect(sources, operation).toEqual([listed]);
      const before = s.requests.length;
      for (const source of all.filter((one) => one !== listed)) {
        const got = await from(operation, input, source);
        expect(got, `${operation} ${source}`).toMatchObject({ ok: false, code: 'invalid_input' });
      }
      expect(s.requests).toHaveLength(before);
      expect(await from(operation, input, listed), operation).toMatchObject({ ok: true });
      expect(s.requests).toHaveLength(before + 1);
    }
  });

  it('its feature is off: known, granted to nobody, and without it nothing is called', async () => {
    const [feature, ...more] = FEATURES.filter((f) => f.key === 'intake.microsoft_contacts');
    expect(more).toEqual([]);
    expect(feature?.description).toMatch(/never writing; off unless granted$/);
    expect(microsoftContacts.feature).toBe('intake.microsoft_contacts');
    for (const off of ['intake.microsoft_contacts', 'connectors.oauth', 'connectors.core']) {
      const without = s.features.filter((key) => key !== off);
      expect(without).toHaveLength(s.features.length - 1);
      expect(await call('current_user', {}, without), off).toMatchObject({
        ok: false,
        code: 'connector_off',
      });
    }
    expect(s.requests).toEqual([]);
  });
});

describe('import_home', () => {
  const HOME = `/me/contacts?${FOLDER_SELECT}&%24top=1`;

  it('asks for one person of the default folder, and keeps the next link to itself', async () => {
    expect(await output('import_home')).toEqual({
      rows: [{ id: DEFAULT_ID(1), parentFolderId: HOME_ID }],
    });
    expect(asked()).toEqual(to(HOME));
    world().emptyDefault();
    // No people is not an empty answer.
    expect(await output('import_home')).toEqual({ rows: [] });
  });

  it('a next link that is not Microsoft’s is bad_answer', async () => {
    const value = [{ id: 'a' }];
    for (const link of ['https://foreign.example.com/v1.0/me/contacts?$skip=1', '', 7, null]) {
      s.fault = says({ value, '@odata.nextLink': link });
      expect(await output('import_home'), String(link)).toEqual(BAD);
    }
  });

  it('an empty 204 and an empty 304 are no rows, and say so', async () => {
    expect(await whenEmpty('import_home')).toEqual([EMPTY, EMPTY]);
  });
});

describe('import_page', () => {
  it('reads the default folder page by page, then what changed since its end', async () => {
    const first = await page('import_page', { size: 100 });
    expect(asked()).toEqual(to(`/me/contacts/delta?${PEOPLE_QUERY}`, 100));
    expect(Object.keys(first).sort()).toEqual(['next', 'rows']);
    expect(Object.keys(first.rows[0] ?? {})).toEqual(PEOPLE_SELECT.split(','));
    const sizes = [first.rows.length];
    const seen = ids(first);
    let last = first;
    while (last.next !== undefined) {
      const skip_token = last.next as string;
      last = await page('import_page', { size: 100, skip_token });
      // The token alone, on our own address, with both preferences again.
      expect(asked()).toEqual(to(`/me/contacts/delta?%24skiptoken=${queryValue(skip_token)}`, 100));
      sizes.push(last.rows.length);
      seen.push(...ids(last));
    }
    expect(sizes).toEqual([100, 100, 100, 20]);
    expect(new Set(seen).size).toBe(320);
    expect(seen).toContain(PERSON);
    expect(Object.keys(last).sort()).toEqual(['delta', 'rows']);

    world().change('contacts');
    const delta_token = last.delta as string;
    const changed = await page('import_page', { size: 1_000, delta_token });
    expect(asked()).toEqual(
      to(`/me/contacts/delta?%24deltatoken=${queryValue(delta_token)}`, 1_000),
    );
    // A removed one comes as the vendor writes it.
    expect(ids(changed)).toEqual([HAND_IDS[3], NEW_IDS.home, CHANGE_DELETED[0]]);
    expect(changed.rows[2]).toEqual({ id: CHANGE_DELETED[0], '@removed': { reason: 'deleted' } });
    expect(changed.delta).not.toBe(delta_token);
    const { delta } = changed;
    expect(await page('import_page', { size: 1, delta_token: delta as string })).toMatchObject({
      rows: [],
    });
  });

  it('reads another folder at its own address, with its id encoded', async () => {
    const at = `/me/contactFolders/${part(KUNDER_ID)}/contacts/delta`;
    expect(at).toContain('%3D');
    const first = await page('import_page', { folder: KUNDER_ID, size: 44 });
    expect(asked()).toEqual(to(`${at}?${PEOPLE_QUERY}`, 44));
    expect(first.rows).toHaveLength(44);
    const skip_token = first.next as string;
    const last = await page('import_page', { folder: KUNDER_ID, size: 44, skip_token });
    expect(asked()).toEqual(to(`${at}?%24skiptoken=${queryValue(skip_token)}`, 44));
    expect(last.rows).toHaveLength(1);
    const delta_token = last.delta as string;
    await page('import_page', { folder: KUNDER_ID, size: 44, delta_token });
    expect(asked()).toEqual(to(`${at}?%24deltatoken=${queryValue(delta_token)}`, 44));
  });

  it('an empty 204 and an empty 304 are no rows, and say so; an empty `value` does not', async () => {
    expect(await whenEmpty('import_page', { size: 100 })).toEqual([EMPTY, EMPTY]);
    s.fault = says({ value: [], '@odata.deltaLink': `${API}/me/x?$deltatoken=abc` });
    expect(await output('import_page', { size: 100 })).toEqual({ rows: [], delta: 'abc' });
  });
});

describe('import_person', () => {
  it('reads one person by id, in whatever folder', async () => {
    const { person } = (await output('import_person', { person: PERSON })) as {
      person: JsonObject;
    };
    expect(asked()).toEqual(to(`/me/contacts/${part(PERSON)}?${PEOPLE_QUERY}`));
    expect(person).toMatchObject({
      id: PERSON,
      parentFolderId: HOME_ID,
      companyName: 'Nordkaj Varv AB',
      birthday: '1980-05-17T11:59:00Z',
    });
    world().binPerson(PERSON);
    expect(await output('import_person', { person: PERSON })).toMatchObject({
      person: { parentFolderId: BIN_ID },
    });
    world().deleteRow('contacts', PERSON);
    expect(await outcome('import_person', { person: PERSON })).toEqual({
      ok: false,
      code: 'not_found',
      status: 404,
    });
  });

  it('an empty 204 and an empty 304 are bad_answer', async () => {
    expect(await whenEmpty('import_person', { person: PERSON })).toEqual([BAD, BAD]);
  });
});

describe('import_folders', () => {
  const TOP = `/me/contactFolders?${FOLDER_SELECT}&%24top=100`;

  it('reads the top folders and those below one', async () => {
    expect(await output('import_folders')).toEqual({
      rows: [HOME_ID, KUNDER_ID, LEVERANTORER_ID].map((id) => ({ id, parentFolderId: ROOT_ID })),
    });
    expect(asked()).toEqual(to(TOP));
    expect(await output('import_folders', { folder: KUNDER_ID })).toEqual({
      rows: [{ id: NORR_ID, parentFolderId: KUNDER_ID }],
    });
    expect(asked()).toEqual(
      to(`/me/contactFolders/${part(KUNDER_ID)}/childFolders?${FOLDER_SELECT}&%24top=100`),
    );
    expect(ids(await page('import_folders', { folder: HOME_ID }))).toEqual([PRIVAT_ID]);
  });

  it('goes on by a number, also below a folder', async () => {
    const made = world().addFolders(100, KUNDER_ID);
    const first = await page('import_folders', { folder: KUNDER_ID });
    expect([first.rows.length, first.next]).toEqual([100, 100]);
    const rest = await page('import_folders', { folder: KUNDER_ID, skip: 100 });
    expect(asked().url).toBe(
      `${API}/me/contactFolders/${part(KUNDER_ID)}/childFolders?${FOLDER_SELECT}&%24top=100&%24skip=100`,
    );
    expect(ids(rest)).toEqual(made.slice(-1));
    expect(rest).not.toHaveProperty('next');
  });

  it('goes on by a token', async () => {
    await mailbox({ lists: 'token' });
    const made = world().addFolders(100);
    const first = await page('import_folders');
    expect(first.next).toEqual(expect.stringMatching(/\+/));
    const rest = await page('import_folders', { skip_token: first.next as string });
    expect(asked()).toEqual(to(`${TOP}&%24skiptoken=${queryValue(first.next as string)}`));
    expect(ids(rest)).toEqual(made.slice(-3));
    expect(rest).not.toHaveProperty('next');
  });

  it('an empty 204 and an empty 304 are no rows, and say so', async () => {
    expect(await whenEmpty('import_folders', { skip: 100 })).toEqual([EMPTY, EMPTY]);
  });
});

describe('import_folder', () => {
  it('reads the name of one folder', async () => {
    expect(await output('import_folder', { folder: KUNDER_ID })).toEqual({
      folder: {
        '@odata.context': expect.any(String),
        id: KUNDER_ID,
        displayName: 'Kunder',
        parentFolderId: ROOT_ID,
      },
    });
    expect(asked()).toEqual(
      to(`/me/contactFolders/${part(KUNDER_ID)}?%24select=id%2CdisplayName%2CparentFolderId`),
    );
  });

  it('an empty 204 and an empty 304 are bad_answer', async () => {
    expect(await whenEmpty('import_folder', { folder: KUNDER_ID })).toEqual([BAD, BAD]);
  });
});

describe('import_groups', () => {
  const TOP = '/me/distributionLists?%24select=id&%24top=100';

  it('reads the ids of the groups, and goes on by a number', async () => {
    const all = Object.values(GROUP_IDS);
    expect(await output('import_groups')).toEqual({ rows: all.map((id) => ({ id })) });
    expect(asked()).toEqual(to(TOP));
    const made = world().addGroups(98);
    expect((await page('import_groups')).next).toBe(100);
    expect(ids(await page('import_groups', { skip: 100 }))).toEqual(made.slice(-1));
    expect(asked()).toEqual(to(`${TOP}&%24skip=100`));
  });

  it('goes on by a token', async () => {
    await mailbox({ lists: 'token' });
    const made = world().addGroups(98);
    const skip_token = (await page('import_groups')).next as string;
    expect(ids(await page('import_groups', { skip_token }))).toEqual(made.slice(-1));
    expect(asked()).toEqual(to(`${TOP}&%24skiptoken=${queryValue(skip_token)}`));
  });

  it('an empty 204 and an empty 304 are no rows, and say so', async () => {
    expect(await whenEmpty('import_groups')).toEqual([EMPTY, EMPTY]);
  });
});

describe('import_group', () => {
  it('reads one group with its members', async () => {
    expect(await output('import_group', { group: GROUP_IDS.vip })).toEqual({
      group: {
        '@odata.context': expect.any(String),
        id: GROUP_IDS.vip,
        displayName: 'VIP|Guld',
        notes: null,
        categories: [],
        createdDateTime: '2025-12-01T12:00:00Z',
        lastModifiedDateTime: '2026-01-15T12:00:00Z',
        members: [
          { type: 'contact', displayName: 'Tove Aspvik', memberId: HAND_IDS[2], id: 'm-5' },
        ],
      },
    });
    expect(asked()).toEqual(to(`/me/distributionLists/${part(GROUP_IDS.vip)}?%24expand=members`));
  });

  it('an empty 204 and an empty 304 are bad_answer', async () => {
    expect(await whenEmpty('import_group', { group: GROUP_IDS.vip })).toEqual([BAD, BAD]);
  });
});

for (const operation of ['import_account', 'current_user']) {
  describe(operation, () => {
    it('says whose address book it is, and nothing else of the person', async () => {
      expect(await output(operation)).toEqual({
        id: '7c0f5a1e-2b7d-4a53-9d58-0c6f1b2e9a41',
        displayName: 'Tuva Nyberg',
        mail: 'tuva.nyberg@example.com',
        userPrincipalName: 'tuva.nyberg@example.com',
      });
      expect(asked()).toEqual(to('/me?%24select=id%2CdisplayName%2Cmail%2CuserPrincipalName'));
      s.fault = says({ id: 7, displayName: ['x'], mail: null, jobTitle: 'Chef' });
      expect(await output(operation)).toEqual({
        id: null,
        displayName: null,
        mail: null,
        userPrincipalName: null,
      });
    });

    it('an empty 204 and an empty 304 are bad_answer', async () => {
      expect(await whenEmpty(operation)).toEqual([BAD, BAD]);
    });
  });
}

describe('links', () => {
  const NEXT = '@odata.nextLink';
  const DELTA = '@odata.deltaLink';
  const AT = `${API}/me/contactFolders('x')/contacts/delta`;
  const rows = [{ id: 'a' }];
  const pageOf = (links: JsonObject) => {
    s.fault = says({ value: rows, ...links });
    return output('import_page', { size: 100 });
  };
  const listOf = (link: Json, operation = 'import_folders') => {
    s.fault = says({ value: rows, [NEXT]: link });
    return output(operation);
  };

  it('both links of the fake are cut to a token the fake takes back', async () => {
    const first = await page('import_page', { folder: KUNDER_ID, size: 30 });
    const last = await page('import_page', {
      folder: KUNDER_ID,
      size: 30,
      skip_token: first.next as string,
    });
    for (const token of [first.next, last.delta]) {
      expect(token).toMatch(/^[!-~]{300}$/);
      expect(token).toMatch(/\+\/=/);
      expect(token).not.toMatch(/%|graph\.microsoft/);
    }
    const again = { folder: KUNDER_ID, size: 30, delta_token: last.delta as string };
    expect(await page('import_page', again)).toMatchObject({ rows: [] });
  });

  it.each([
    ['%2B stands for a plus', 'a%2Bb%2Fc%3D', 'a+b/c='],
    ['a plus as it is stays a plus', 'a+b/c=', 'a+b/c='],
    ['one encoding is taken off, not two', 'a%252Bb', 'a%2Bb'],
    ['8,192 characters', 'a'.repeat(8_192), 'a'.repeat(8_192)],
  ])('%s, and goes out again encoded', async (_what, written, token) => {
    expect(await pageOf({ [NEXT]: `${AT}?$skiptoken=${written}` })).toEqual({ rows, next: token });
    expect(await pageOf({ [DELTA]: `${AT}?$deltatoken=${written}` })).toEqual({
      rows,
      delta: token,
    });
    expect(await listOf(`${AT}?$skiptoken=${written}`)).toEqual({ rows, next: token });
    // The fake refuses a token it never gave; what counts is what was asked.
    s.fault = null;
    await call('import_page', { size: 100, skip_token: token });
    expect(asked().url).toBe(`${API}/me/contacts/delta?%24skiptoken=${queryValue(token)}`);
    expect(new URL(asked().url).searchParams.get('$skiptoken')).toBe(token);
  });

  it('the name is found encoded, in upper case and among others; the rest of the path is free', async () => {
    for (const query of [
      '%24skiptoken=abc',
      '$SkipToken=abc',
      '%24SKIPTOKEN=abc',
      '$select=id%2Cx&$skiptoken=abc&$top=5',
      '$skiptoken=abc#$skiptoken=def',
    ]) {
      expect(await pageOf({ [NEXT]: `${AT}?${query}` }), query).toEqual({ rows, next: 'abc' });
    }
    expect(await pageOf({ [DELTA]: `${API}/users('x')/y?$DeltaToken=abc` })).toEqual({
      rows,
      delta: 'abc',
    });
    expect(await pageOf({ [NEXT]: `HTTPS://GRAPH.microsoft.com/v1.0/x?$skiptoken=abc` })).toEqual({
      rows,
      next: 'abc',
    });
  });

  it('a list goes on by a number or by a token', async () => {
    for (const operation of ['import_folders', 'import_groups']) {
      expect(await listOf(`${AT}?$top=100&$skip=100`, operation)).toEqual({ rows, next: 100 });
      expect(await listOf(`${AT}?%24SKIP=1000000`, operation)).toEqual({ rows, next: 1_000_000 });
      // Digits in a token stay text.
      expect(await listOf(`${AT}?$skiptoken=100`, operation)).toEqual({ rows, next: '100' });
      for (const skip of ['', '-1', '1.5', '1e3', '1000001', '99999999', 'x', '+5', '%2B5', '5 ']) {
        expect(await listOf(`${AT}?$skip=${skip}`, operation), skip).toEqual(BAD);
      }
      expect(await listOf(`${AT}?$deltatoken=abc`, operation)).toEqual(BAD);
      expect(await listOf(`${AT}?$skip=5&$skiptoken=abc`, operation)).toEqual(BAD);
    }
  });

  /** `T` is the name of the token this link is to hold. */
  const FOREIGN: [string, string][] = [
    ['another host', "https://foreign.example.com/v1.0/me('x')?T=abc"],
    ['a host below', 'https://x.graph.microsoft.com/v1.0/me?T=abc'],
    ['a host that begins the same', 'https://graph.microsoft.com.example.com/v1.0/me?T=abc'],
    ['the sign-in host', 'https://login.microsoftonline.com/v1.0/me?T=abc'],
    ['a final dot', 'https://graph.microsoft.com./v1.0/me?T=abc'],
    ['http', 'http://graph.microsoft.com/v1.0/me?T=abc'],
    ['another scheme', 'ftp://graph.microsoft.com/v1.0/me?T=abc'],
    ['no scheme', '//graph.microsoft.com/v1.0/me?T=abc'],
    ['a path only', '/v1.0/me/contacts/delta?T=abc'],
    ['a port', 'https://graph.microsoft.com:8443/v1.0/me?T=abc'],
    ['port 443', 'https://graph.microsoft.com:443/v1.0/me?T=abc'],
    ['a user', 'https://someone@graph.microsoft.com/v1.0/me?T=abc'],
    ['a user and a password', 'https://a:b@graph.microsoft.com/v1.0/me?T=abc'],
    ['an empty user', 'https://@graph.microsoft.com/v1.0/me?T=abc'],
    ['our host as the user', 'https://graph.microsoft.com@foreign.example.com/v1.0/me?T=abc'],
    ['a backslash', 'https://graph.microsoft.com\\v1.0/me?T=abc'],
    ['another version', 'https://graph.microsoft.com/beta/me?T=abc'],
    ['no version', 'https://graph.microsoft.com/me?T=abc'],
    ['the version alone', 'https://graph.microsoft.com/v1.0?T=abc'],
    ['a longer version', 'https://graph.microsoft.com/v1.00/me?T=abc'],
    ['a way out of the version', 'https://graph.microsoft.com/v1.0/../beta/me?T=abc'],
    ['an encoded way out', 'https://graph.microsoft.com/v1.0/%2e%2e/beta/me?T=abc'],
    ['no query', `${AT}`],
    ['no token', `${AT}?$select=id`],
    ['another name', `${AT}?token=abc&T2=abc`],
    ['the token after the mark of a fragment', `${AT}#?T=abc`],
    ['two tokens', `${AT}?T=abc&T=def`],
    ['the same token twice', `${AT}?T=abc&T=abc`],
    ['both kinds of token', `${AT}?$skiptoken=abc&$deltatoken=abc`],
    ['an empty token', `${AT}?T=`],
    ['a token without a value', `${AT}?T`],
    ['8,193 characters', `${AT}?T=${'a'.repeat(8_193)}`],
    ['a space', `${AT}?T=a%20b`],
    ['a line break', `${AT}?T=a%0D%0Ab`],
    ['a tab as it is', `${AT}?T=a\tb`],
    ['a letter outside ASCII', `${AT}?T=%C3%A5`],
    ['half an encoding', `${AT}?T=a%2`],
    ['bytes that are no text', `${AT}?T=%FF`],
    ['a placeholder', `${AT}?T=%7B%7Bsecret:oauthAccessToken%7D%7D`],
    ['a placeholder as it is', `${AT}?T={{secret:oauthAccessToken}}`],
    ...['"', '<', '>', '\\', '^', '`', '{', '}'].map((sign): [string, string] => [
      `the sign ${sign}`,
      `${AT}?T=a${part(sign)}b`,
    ]),
    ['no address', 'abc'],
    ['nothing', ''],
  ];

  it.each(FOREIGN)('%s is bad_answer', async (_what, link) => {
    expect(await pageOf({ [NEXT]: link.replaceAll('T=', '$skiptoken=') })).toEqual(BAD);
    expect(await pageOf({ [DELTA]: link.replaceAll('T=', '$deltatoken=') })).toEqual(BAD);
    for (const operation of ['import_folders', 'import_groups', 'import_home']) {
      expect(await listOf(link.replaceAll('T=', '$skiptoken='), operation)).toEqual(BAD);
    }
  });

  it('a link is read up to 16,384 characters', async () => {
    const long = (length: number) => `${AT}?$skiptoken=abc&x=`.padEnd(length, 'x');
    expect(await pageOf({ [NEXT]: long(16_384) })).toEqual({ rows, next: 'abc' });
    expect(await pageOf({ [NEXT]: long(16_385) })).toEqual(BAD);
  });

  it('a page has one link, of its own kind', async () => {
    const next = `${AT}?$skiptoken=abc`;
    const delta = `${AT}?$deltatoken=abc`;
    expect(await pageOf({ [NEXT]: next })).toEqual({ rows, next: 'abc' });
    for (const links of [
      {},
      { [NEXT]: next, [DELTA]: delta },
      { [NEXT]: null, [DELTA]: delta },
      { [NEXT]: next, [DELTA]: null },
      { [NEXT]: delta },
      { [DELTA]: next },
      { [NEXT]: `${AT}?$skip=100` },
      { [NEXT]: null },
      { [NEXT]: 7 },
      { [NEXT]: [next] },
      { [DELTA]: `${AT}?$deltatoken=` },
    ] as JsonObject[]) {
      expect(await pageOf(links), JSON.stringify(links)).toEqual(BAD);
    }
  });

  it('no link is followed: every request goes to an address of ours', async () => {
    await pageOf({ [NEXT]: 'https://foreign.example.com/v1.0/me?$skiptoken=abc' });
    const { next } = (await pageOf({ [NEXT]: `${API}/users/other/z?$skiptoken=abc` })) as {
      next: string;
    };
    s.fault = null;
    await call('import_page', { size: 100, skip_token: next });
    expect(s.requests).toHaveLength(3);
    for (const request of s.handed) {
      expect(request.url.split('?')[0]).toBe(`${API}/me/contacts/delta`);
    }
  });
});

describe('refuses', () => {
  type Case = [operation: string, input: JsonObject, code: string, path: string];
  const BAD_IDS: Json[] = [
    '',
    'a/b',
    '../me',
    'a%2Fb',
    'a.b',
    'a?b',
    'a#b',
    "a')",
    'a b',
    'a\n',
    'a\r\nx-sent-by: y',
    'å',
    'https://foreign.example.com/x',
    '{{secret:oauthAccessToken}}',
    'a'.repeat(501),
    7,
    true,
    ['a'],
    { a: 1 },
  ];
  const BAD_TOKENS: Json[] = [
    '',
    'a b',
    'a\n',
    'a\r\nb',
    'a\u0000',
    'a\u007f',
    'å',
    '{{secret:oauthAccessToken}}',
    ...['"', '<', '>', '\\', '^', '`', '{', '}'].map((sign) => `a${sign}b`),
    'a'.repeat(8_193),
    7,
    ['a'],
    { a: 1 },
  ];
  const [person, folder, group] = [PERSON, KUNDER_ID, GROUP_IDS.vip];
  const size = 100;
  const CASES: Case[] = [
    ...BAD_IDS.flatMap((bad): Case[] => [
      ['import_person', { person: bad }, 'invalid_id', 'person'],
      ['import_folder', { folder: bad }, 'invalid_id', 'folder'],
      ['import_group', { group: bad }, 'invalid_id', 'group'],
      ['import_page', { size, folder: bad }, 'invalid_id', 'folder'],
      ['import_folders', { folder: bad }, 'invalid_id', 'folder'],
    ]),
    ['import_person', {}, 'invalid_id', 'person'],
    ['import_person', { person: null }, 'invalid_id', 'person'],
    ['import_folder', {}, 'invalid_id', 'folder'],
    ['import_group', {}, 'invalid_id', 'group'],
    ...BAD_TOKENS.flatMap((bad): Case[] => [
      ['import_page', { size, skip_token: bad }, 'invalid_token', 'skip_token'],
      ['import_page', { size, delta_token: bad }, 'invalid_token', 'delta_token'],
      ['import_folders', { skip_token: bad }, 'invalid_token', 'skip_token'],
      ['import_groups', { skip_token: bad }, 'invalid_token', 'skip_token'],
    ]),
    ...[undefined, null, 0, -1, 1_001, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '100', [1]].map(
      (bad): Case => ['import_page', { size: bad as Json }, 'invalid_number', 'size'],
    ),
    ...[-1, 0.5, 1_000_001, Number.NaN, '100', '1&$top=1', {}].flatMap((bad): Case[] => [
      ['import_folders', { skip: bad }, 'invalid_number', 'skip'],
      ['import_groups', { skip: bad }, 'invalid_number', 'skip'],
    ]),
    // Two places at once, whatever they hold.
    ['import_page', { size, skip_token: 'a', delta_token: 'b' }, 'two_places', 'delta_token'],
    ['import_folders', { skip: 0, skip_token: 'a' }, 'two_places', 'skip_token'],
    ['import_groups', { skip: 100, skip_token: 'a' }, 'two_places', 'skip_token'],
    // What an operation has no use for would look as if it had been used.
    ['import_page', { size, skip: 100 }, 'unknown_input', 'skip'],
    ['import_folders', { size }, 'unknown_input', 'size'],
    ['import_folders', { delta_token: 'a' }, 'unknown_input', 'delta_token'],
    ['import_groups', { folder }, 'unknown_input', 'folder'],
    ['import_person', { person, folder }, 'unknown_input', 'folder'],
    ['import_folder', { folder, group }, 'unknown_input', 'group'],
    ['import_home', { folder }, 'unknown_input', 'folder'],
    // No operation takes a place to go to, a method, a header or a query of its own.
    ...ALL.flatMap(([operation, input]) =>
      ['url', 'path', 'host', 'method', 'headers', 'body', '$filter', '$select', 'toString'].map(
        (name): Case => [operation, { ...input, [name]: 'x' }, 'unknown_input', name],
      ),
    ),
  ];

  it('every bad input with ConnectorInputError, naming the input and not its value', () => {
    expect(CASES.length).toBeGreaterThan(250);
    for (const [operation, input, code, path] of CASES) {
      const what = `${operation} ${JSON.stringify(input)}`;
      let error: unknown;
      try {
        operationOf(operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      const { code: gotCode, path: gotPath, message } = error as ConnectorInputError;
      expect([gotCode, gotPath], what).toEqual([code, path]);
      expect(message).toBe(`connector input refused: ${code} at ${path}`);
    }
  });

  it('each before anything is sent: no request and no call record', async () => {
    for (const [operation, input] of CASES) {
      expect(await call(operation, input), `${operation} ${JSON.stringify(input)}`).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(s.requests).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  }, 60_000);

  it('not what is good: null as left out, and every edge of a limit', () => {
    const long = 'a'.repeat(8_192);
    const good: [string, JsonObject][] = [
      ['import_page', { size: 1, folder: null, skip_token: null, delta_token: null }],
      ['import_page', { size: 1_000, folder: 'A'.repeat(500), skip_token: long }],
      ['import_page', { size, skip_token: null, delta_token: long }],
      ['import_page', { size, delta_token: "!#$%&'()*+,-./09:;=?@AZ[]_az|~" }],
      ['import_folders', { skip: 0, skip_token: null }],
      ['import_groups', { skip: 1_000_000 }],
      ['import_person', { person: 'Az09_-=' }],
      ['import_home', { folder: null }],
      ...ALL,
    ];
    for (const [operation, input] of good) {
      expect(() => operationOf(operation).build(view, input), operation).not.toThrow();
    }
  });
});

describe('errors', () => {
  it.each([
    [400, 'refused'],
    [401, 'signed_out'],
    [403, 'not_allowed'],
    [404, 'not_found'],
    [409, 'refused'],
    [410, 'refused'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [504, 'unavailable'],
    [509, 'unavailable'],
  ])('status %i is %s for every operation, with its status', async (status, code) => {
    const text = 'The tenant said no';
    s.fault = says({ error: { code: 'ErrorAccessDenied', message: text } }, status);
    for (const [operation, input] of ALL) {
      if (operation === 'current_user') continue;
      expect(await outcome(operation, input), operation).toEqual({ ok: false, code, status });
    }
    const raw = await call('current_user');
    expect(raw).toMatchObject({ ok: false, code: `http_${status}`, status });
    expect(raw).not.toHaveProperty('detail');
    expect(textOf(raw)).not.toContain(text);
  });

  it('a token of the vendor that ran out keeps the status the source reads', async () => {
    const first = await page('import_page', { size: 200 });
    const skip_token = first.next as string;
    const last = await page('import_page', { size: 200, skip_token });
    world().expireCursors();
    world().expireMarks();
    expect(await outcome('import_page', { size: 200, skip_token })).toEqual({
      ok: false,
      code: 'refused',
      status: 400,
    });
    const count = s.requests.length;
    // The address of the 410 is not followed.
    const delta_token = last.delta as string;
    expect(await outcome('import_page', { size: 200, delta_token })).toEqual({
      ok: false,
      code: 'refused',
      status: 410,
    });
    expect(s.requests).toHaveLength(count + 1);
  });

  it('an answer that never comes is unavailable, one over 4 MiB too_large', async () => {
    s.fault = faults.hang();
    s.timeoutMs = 200;
    expect(await outcome('import_page', { size: 100 })).toEqual({ ok: false, code: 'unavailable' });
    s.timeoutMs = null;
    s.fault = () => ({ status: 200, body: ' '.repeat(4_194_305) });
    expect(await outcome('import_page', { size: 100 })).toEqual({ ok: false, code: 'too_large' });
  });

  it.each(ALL)('%s %j: an answer that cannot be read is bad_answer', async (operation, input) => {
    const reply =
      (body: string | Uint8Array): Fault =>
      () => ({ status: 200, body });
    const list = LISTS.some(([key]) => key === operation);
    const end = { '@odata.deltaLink': `${API}/me/x?$deltatoken=abc` };
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'half a text': faults.halfText(),
      'nothing in a 200': faults.empty(200),
      '10,000 levels': reply(`{"value":${'['.repeat(10_000)}${']'.repeat(10_000)}}`),
      'broken UTF-8': reply(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])),
      // Not an empty answer: a body that says so.
      'the word null': says(null),
      'a list': says([]),
      'a text': says('x'),
      ...(list && {
        'no rows': says(end),
        'rows that are null': says({ value: null, ...end }),
        'rows that are an object': says({ value: {}, ...end }),
        'rows that are no objects': says({ value: [{ id: 'a' }, 'x'], ...end }),
        'a row that is null': says({ value: [null], ...end }),
        'a row that is a list': says({ value: [[]], ...end }),
      }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      expect(await output(operation, input), what).toEqual(BAD);
    }
  });
});

/** Text of Microsoft's sign-in page service, which no result may show. */
const VENDOR_TEXT = 'AADSTS50076: Due to a configuration change you must use a second factor.';

describe('sign-in', () => {
  /** What was asked of the token address, and what it answered. */
  let posts: { form: URLSearchParams; headers: EgressRequest['headers']; answer: JsonObject }[];
  /** Changes the answer of the token address. */
  let change: (res: EgressResponse) => EgressResponse;

  // The fake answers token requests at `/token` only, so the real address is checked here first.
  beforeEach(() => {
    posts = [];
    change = (res) => res;
    const gate = egress();
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      async request(req, policy) {
        if (req.method === 'GET') return gate.request(req, policy);
        expect(req.url).toBe(TOKEN_URL);
        expect(policy).toMatchObject({ hosts: ['login.microsoftonline.com'], maxRedirects: 0 });
        const url = 'https://login.microsoftonline.com/token';
        const res = change(await gate.request({ ...req, url }, policy));
        const answer = JSON.parse(Buffer.from(res.body).toString('utf8')) as JsonObject;
        const form = new URLSearchParams(String(req.body));
        posts.push({ form, headers: req.headers, answer });
        return res;
      },
    });
  });

  /** The token held runs out in 30 s; without `refreshToken` the stored one stays. */
  async function runsOut(accessToken: string, refreshToken?: string): Promise<void> {
    await storeTokens(s.db, s.actor, {
      connectionId: s.connectionId,
      flow: 'code',
      tokens: {
        accessToken,
        ...(refreshToken !== undefined && { refreshToken }),
        expiresAt: new Date(Date.now() + 30_000),
        scopes: ['Contacts.Read', 'User.Read', 'offline_access'],
      },
      kind: refreshToken === undefined ? 'refresh' : 'connect',
    });
  }
  const bearers = () =>
    s.requests.filter((r) => r.method === 'GET').map((r) => r.headers.authorization);

  it('the browser goes to Microsoft’s address with the scopes and the choice of account', () => {
    const client = oauthClient(microsoftContacts);
    if (client === null) throw new Error('no client');
    const verifier = newVerifier();
    const redirectUri = 'https://app.example.com/api/connections/oauth/callback';
    const state = newState();
    const challenge = challengeOf(verifier);
    const url = new URL(
      authorizeUrl(microsoftContacts, { clientId: client.id, redirectUri, state, challenge }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(AUTHORIZE);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: client.id,
      redirect_uri: redirectUri,
      scope: 'Contacts.Read User.Read offline_access',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    const grant = { type: 'authorization_code' as const, code: 'c', verifier, redirectUri };
    const { request } = tokenRequest(microsoftContacts, client, grant);
    expect(request.url).toBe(TOKEN_URL);
    expect(request.headers).not.toHaveProperty('authorization');
    expect(new URLSearchParams(String(request.body)).get('client_secret')).toBe(client.secret);
  });

  it('a good token is used as it is', async () => {
    expect(await outcome('import_home')).toMatchObject({ ok: true });
    expect(posts).toEqual([]);
  });

  it('each refresh stores the newest refresh token, which the next one uses', async () => {
    const { oauthAccessToken = '', oauthRefreshToken = '' } = s.planted;
    await runsOut(oauthAccessToken, oauthRefreshToken);
    expect(await call('current_user')).toMatchObject({ ok: true });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.headers).not.toHaveProperty('authorization');
    expect(Object.fromEntries(posts[0]?.form ?? [])).toEqual({
      grant_type: 'refresh_token',
      refresh_token: oauthRefreshToken,
      client_id: process.env.OAUTH_MICROSOFT_CLIENT_ID,
      client_secret: process.env.OAUTH_MICROSOFT_CLIENT_SECRET,
    });
    const second = posts[0]?.answer as { access_token: string; refresh_token: string };
    expect(second.refresh_token).not.toBe(oauthRefreshToken);

    // The fake has forgotten the first refresh token: only the newest one works.
    await runsOut(second.access_token);
    expect(await outcome('import_account')).toMatchObject({ ok: true });
    expect(posts).toHaveLength(2);
    expect(posts[1]?.form.get('refresh_token')).toBe(second.refresh_token);
    const third = posts[1]?.answer as { access_token: string };
    expect(bearers()).toEqual([`Bearer ${second.access_token}`, `Bearer ${third.access_token}`]);
  });

  it('a refresh token the vendor no longer takes is signed_out, and is not tried again', async () => {
    const dead = `rt-withdrawn-${'x'.repeat(32)}`;
    await runsOut(s.planted.oauthAccessToken ?? '', dead);
    const answer = await call('current_user');
    expect(answer).toMatchObject({ ok: false, code: 'oauth_refresh_failed', transient: false });
    expect(posts.map((post) => post.answer)).toEqual([{ error: 'invalid_grant' }]);
    expect(await outcome('import_page', { size: 100 })).toEqual({ ok: false, code: 'signed_out' });
    expect(posts).toHaveLength(1);
    expect(bearers()).toEqual([]);
    expect(foundIn(textOf(answer), formsOf('refresh token', dead))).toEqual([]);
  });

  it.each(['invalid_grant', 'interaction_required'])(
    '%s ends in signed_out, with no token and no text of the vendor',
    async (error) => {
      const { oauthAccessToken = '', oauthRefreshToken = '' } = s.planted;
      const body: JsonObject = {
        error,
        error_description: `${VENDOR_TEXT} ${oauthRefreshToken} ${oauthAccessToken}`,
        error_codes: [50_076],
        suberror: 'basic_action',
        claims: '{"access_token":{"capolids":{"essential":true}}}',
      };
      change = (res) => ({ ...res, status: 400, body: Buffer.from(JSON.stringify(body)) });
      await runsOut(oauthAccessToken, oauthRefreshToken);
      const seen: unknown = [
        await outcome('import_page', { size: 100 }),
        await call('import_home'),
      ];
      expect(seen).toEqual([
        { ok: false, code: 'signed_out' },
        { ok: false, code: 'oauth_refresh_failed', ms: expect.any(Number), transient: false },
      ]);
      expect(posts).toHaveLength(1);
      expect(bearers()).toEqual([]);
      const text = `${textOf(seen)}${textOf(await recordsOf(s))}`;
      for (const [name, value] of Object.entries(s.planted)) {
        expect(foundIn(text, formsOf(name, value))).toEqual([]);
      }
      expect(text).not.toMatch(/AADSTS|second factor|basic_action|capolids/);
      expect(textOf(seen)).not.toContain(error);
    },
  );
});

describe('secrets', () => {
  it('no token is in an output, code, call record or audit row, also when the vendor echoes it', async () => {
    const planted = Object.entries(s.planted);
    expect(planted.map(([name]) => name)).toEqual(['oauthAccessToken', 'oauthRefreshToken']);
    const values = planted.map(([, value]) => value);
    const seen: unknown[] = [];
    const run = async (fault: Fault | null) => {
      s.fault = fault;
      for (const [operation, input] of ALL) seen.push(await call(operation, input));
    };
    await run(null);
    // In every text of every answer; the refresh token in the escapes of JSON, which only the
    // cleaning of the parsed answer finds.
    const [access = '', refresh = ''] = values;
    const hex = (letter: string) => letter.charCodeAt(0).toString(16).padStart(4, '0');
    const escapes = [...refresh].map((letter) => `\\u${hex(letter)}`).join('');
    const echo: Fault = async (_req, real) => {
      const reply = await real();
      if ('hang' in reply) return reply;
      const text = JSON.stringify(
        JSON.parse(String(reply.body), (key, value: Json) =>
          typeof value === 'string' && !key.startsWith('@')
            ? `${value} ${access} ${encodeURIComponent(access)} ${refresh} @@`
            : value,
        ),
      );
      return { ...reply, body: text.replaceAll('@@', escapes) };
    };
    s.fault = echo;
    for (const [operation, input] of ALL) {
      const answer = await call(operation, input);
      seen.push(answer);
      // The echo came as far as the data of this very operation, and was cleaned there.
      const marks = textOf(answer.ok ? answer.output : null).split('[secret]').length - 1;
      expect(marks, operation).toBeGreaterThanOrEqual(4);
    }
    for (const value of values) {
      await run(faults.edit(microsoftFake, { next: value }));
      await run(says({ error: { code: 'x', message: `bad token ${value}` } }, 400));
      await run(says({ error: value }, 401));
      await run(says(value));
      seen.push(await call('import_person', { person: `${value}.` }));
    }
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(ALL.length * 10);
    expect(records.audit?.length).toBeGreaterThan(0);
    for (const [name, value] of planted) {
      expect(foundIn(textOf(seen), formsOf(name, value))).toEqual([]);
      expect(foundIn(textOf(records), formsOf(name, value))).toEqual([]);
    }
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    s.handed.length = 0;
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.handed).toHaveLength(ALL.length);
    s.handed.forEach((request, i) => {
      const sized = ALL[i]?.[0] === 'import_page';
      expect(request.headers).toEqual({
        authorization: 'Bearer {{secret:oauthAccessToken}}',
        prefer: sized ? `${IMMUTABLE}, odata.maxpagesize=100` : IMMUTABLE,
      });
      expect(`${request.url}${request.body}`).not.toMatch(/secret/);
    });
    for (const request of s.requests) {
      for (const value of Object.values(s.planted)) expect(request.url).not.toContain(value);
    }
  });

  it('a token the vendor does not know is signed_out', async () => {
    await s.close();
    s = await startSource(probe, {
      ...microsoftFake,
      world: () => {
        const mine = microsoftWorld();
        return { ...mine, answer: (req) => mine.answer(req, new Set(['another token'])) };
      },
    });
    expect(await outcome('import_home')).toEqual({ ok: false, code: 'signed_out', status: 401 });
  });
});

describe('no request but GET', () => {
  it('every operation, from every sample input: a GET to a path that reads, within the limits', () => {
    const { inputs } = microsoftFake;
    expect(Object.keys(inputs).sort()).toEqual(
      microsoftContacts.operations.map((o) => o.key).sort(),
    );
    let built = 0;
    for (const { key, build } of microsoftContacts.operations) {
      const more = ALL.filter(([k]) => k === key).map(([, input]) => input);
      for (const input of [...(inputs[key] ?? []), ...more]) {
        const request = build(view, input);
        const sent = { ...request, body: '', headers: { ...request.headers } };
        expect(badRequest(microsoftFake, sent)).toBeNull();
        expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method).toBe('GET');
        expect(request.url.startsWith(`${API}/me`)).toBe(true);
        expect(request.policy).toEqual({ timeoutMs: 4_000, maxResponseBytes: 4_194_304 });
        built += 1;
      }
    }
    expect(built).toBeGreaterThan(20);
  });

  it('the vendor receives nothing else, and would refuse it', async () => {
    for (const [operation, input] of ALL) expect(await output(operation, input)).toBeTruthy();
    expect(s.requests).toHaveLength(ALL.length);
    expect(new Set(s.requests.map((r) => r.method))).toEqual(new Set(['GET']));
    expect(s.badRequests()).toEqual([]);
    const [request] = s.requests;
    if (request === undefined) throw new Error('nothing was sent');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      const tokens = new Set(Object.values(s.planted));
      expect(await s.world.answer({ ...request, method }, tokens)).toMatchObject({ status: 405 });
    }
  });
});
