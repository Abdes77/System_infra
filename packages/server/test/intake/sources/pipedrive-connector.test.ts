// The connector `pipedrive` through the real gate, against the made-up Pipedrive of
// fakes/pipedrive.ts: what each operation asks for and gives back, every input it refuses, that no
// secret comes out of it and that it does nothing but read. The source that uses it is tested on
// its own (pipedrive.test.ts).
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callConnector } from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import {
  PIPEDRIVE_HOST,
  pipedrive,
  pipedriveOperations,
} from '../../../src/connectors/types/pipedrive.ts';
import type { IntakeSource } from '../../../src/intake/sources/index.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { CUSTOM, LISTS_BY_START, PIPEDRIVE_TOKEN, pipedriveVendor } from './fakes/pipedrive.ts';
import {
  badRequest,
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

const API = `https://${PIPEDRIVE_HOST}`;
const fake: SourceFake = { ...pipedriveVendor, objects: [], notices: [] };

/** The kit starts a connection for a source; this one is never asked anything. */
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const nobody: IntakeSource = {
  key: 'pipedrive',
  feature: 'intake.pipedrive',
  connectors: ['pipedrive'],
  kind: 'crm',
  operations: [],
  params: [],
  pace: { minIntervalMs: 0, pageSize: 500, maxCalls: 1, timeoutMs: 10_000 },
  account: none,
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(nobody, fake);
});
afterEach(() => s.close());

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
  next?: string | number;
  waitMs?: number;
}

/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  return answer.output;
}
const page = async (operation: string, input: JsonObject = {}): Promise<Page> =>
  (await output(operation, input)) as unknown as Page;
const ids = (of: Page): Json[] => of.rows.map((row) => row.id ?? null);

/** The path and the query of the last request, as the vendor got them. */
function asked(): { path: string; query: Record<string, string> } {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return { path: got.path, query: got.query };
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
  const found = pipedrive.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: PIPEDRIVE_HOST, settings: {} };

describe('registered', () => {
  it('with the fixed host, the token as its only secret and the eight operations that read', () => {
    expect(getConnector('pipedrive')).toBe(pipedrive);
    expect(pipedrive.hosts).toEqual({ fixed: ['api.pipedrive.com'] });
    expect(pipedrive.settings).toEqual([]);
    expect(pipedrive.secrets.map((secret) => secret.name)).toEqual(['token']);
    expect(pipedrive.oauth).toBeUndefined();
    expect(pipedrive.operations.map((o) => o.key)).toEqual([
      'import_page',
      'import_page_v1',
      'import_fields',
      'import_pipelines',
      'import_users',
      'import_files',
      'import_account',
      'current_user',
    ]);
    expect(pipedrive.operations.map((o) => o.output)).toEqual(pipedrive.operations.map(() => []));
    expect(pipedrive.test).toMatchObject({ operation: 'current_user', input: {} });
    expect([199, 200, 204, 301, 401].map((status) => pipedrive.test?.ok?.(status))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('its feature is off: known, granted to nobody, and without it nothing is called', async () => {
    const [feature, ...more] = FEATURES.filter((f) => f.key === 'intake.pipedrive');
    expect(more).toEqual([]);
    expect(feature?.description).toMatch(/off unless granted$/);
    expect(pipedrive.feature).toBe('intake.pipedrive');
    const without = s.features.filter((key) => key !== 'intake.pipedrive');
    expect(await call('current_user', {}, without)).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(s.handed).toEqual([]);
  });
});

describe('import_page', () => {
  it('asks for a page of version 2 with the token in its header, and gives rows and cursor', async () => {
    const first = await page('import_page', { list: 'organizations', limit: 3 });
    expect(s.requests[0]).toMatchObject({
      method: 'GET',
      url: '/api/v2/organizations?limit=3',
      body: '',
    });
    expect(s.requests[0]?.headers['x-api-token']).toBe(PIPEDRIVE_TOKEN);
    expect(s.requests[0]?.headers.authorization).toBeUndefined();
    expect(ids(first)).toEqual([101, 102, 103]);
    expect(first.rows[0]).toMatchObject({
      name: 'Nordkaj Varv AB',
      address: { value: 'Kajvägen 3, 451 34 Uddevalla', postal_code: '451 34' },
      update_time: '2026-03-02T10:41:05Z',
      custom_fields: { [CUSTOM.orgSize]: 'Medium' },
    });
    const second = await page('import_page', {
      list: 'organizations',
      limit: 3,
      cursor: first.next as string,
    });
    expect(asked().query).toEqual({ limit: '3', cursor: first.next });
    expect(ids(second)).toEqual([104, 105]);
    // The end: no `next` at all.
    expect(Object.keys(second)).toEqual(['rows']);
  });

  it('reads 1,120 persons in three pages of the vendor’s size, each once', async () => {
    const sizes: number[] = [];
    const seen: Json[] = [];
    let cursor: string | null = null;
    do {
      const got: Page = await page('import_page', { list: 'persons', limit: 500, cursor });
      sizes.push(got.rows.length);
      seen.push(...ids(got));
      cursor = (got.next as string | undefined) ?? null;
    } while (cursor !== null);
    expect(sizes).toEqual([500, 500, 120]);
    expect(seen).toEqual(Array.from({ length: 1120 }, (_, i) => i + 1));
  });

  it.each([
    ['persons', '/api/v2/persons'],
    ['deals', '/api/v2/deals'],
    ['archived_deals', '/api/v2/deals/archived'],
    ['activities', '/api/v2/activities'],
    ['products', '/api/v2/products'],
  ])('reads %s, also since a time that goes with every page', async (list, path) => {
    const updated_since = '2026-03-02T08:00:05Z';
    const first = await page('import_page', { list, limit: 1, updated_since });
    expect(asked()).toEqual({ path, query: { limit: '1', updated_since } });
    expect(first.rows).toHaveLength(1);
    await page('import_page', { list, limit: 1, updated_since, cursor: first.next as string });
    expect(asked()).toEqual({ path, query: { limit: '1', updated_since, cursor: first.next } });
    const later = '2030-01-01T00:00:00Z';
    expect(await page('import_page', { list, limit: 1, updated_since: later })).toEqual({
      rows: [],
    });
  });

  it('finds archived deals only in their own list, and hands custom fields on as they come', async () => {
    const deals = await page('import_page', { list: 'deals', limit: 500 });
    const archived = await page('import_page', { list: 'archived_deals', limit: 500 });
    expect([ids(deals), ids(archived)]).toEqual([
      [201, 202, 203, 204, 205],
      [190, 206],
    ]);
    expect(deals.rows[0]?.custom_fields).toMatchObject({
      [CUSTOM.region]: 31,
      [CUSTOM.services]: [41, 43],
      [CUSTOM.budget]: { value: 125000.5, currency: 'EUR' },
      [CUSTOM.period]: { value: '2026-05-04', until: '2026-05-29' },
    });
  });

  it('reads the lines of up to 100 deals by their ids', async () => {
    const some = { list: 'deal_products', limit: 500, deal_ids: ['201', '206'] };
    expect(ids(await page('import_page', some))).toEqual([601, 602, 603]);
    expect(asked()).toEqual({
      path: '/api/v2/deals/products',
      query: { deal_ids: '201,206', limit: '500' },
    });
    expect(ids(await page('import_page', { ...some, deal_ids: ['206'] }))).toEqual([603]);
    const hundred = Array.from({ length: 100 }, (_, i) => String(900 + i));
    expect(await page('import_page', { ...some, deal_ids: hundred })).toEqual({ rows: [] });
  });

  it('a cursor the vendor no longer takes, and one it never gave, is its 400', async () => {
    const first = await page('import_page', { list: 'persons', limit: 500 });
    s.world.expireCursors();
    for (const cursor of [first.next as string, 'bm90LW1pbmU=']) {
      expect(await call('import_page', { list: 'persons', limit: 500, cursor })).toMatchObject({
        ok: false,
        code: 'http_400',
        status: 400,
      });
    }
  });
});

describe('import_page_v1', () => {
  it('reads leads by start, in a constant order, and counts on where no next start is said', async () => {
    const first = await page('import_page_v1', { list: 'leads', start: 0, limit: 500 });
    expect(asked()).toEqual({
      path: '/api/v1/leads',
      query: { start: '0', limit: '500', sort: 'add_time ASC, id ASC' },
    });
    expect(first.rows).toHaveLength(500);
    expect(first.next).toBe(500);
    const times = first.rows.map((row) => row.add_time as string);
    expect(times).toEqual([...times].sort());
    // The custom fields of deals stand at the top level, in the forms of version 1.
    const lift = first.rows.find((row) => row.title === 'Boat lift for spring');
    expect(lift).toMatchObject({
      [CUSTOM.region]: '32',
      [CUSTOM.services]: '41,42',
      [`${CUSTOM.budget}_currency`]: 'SEK',
      value: { amount: 15000, currency: 'SEK' },
      add_time: '2026-03-02T08:00:05.250Z',
    });
    const last = await page('import_page_v1', { list: 'leads', start: 500, limit: 500 });
    expect(last.rows).toHaveLength(20);
    expect(last.next).toBeUndefined();
    const all = [...first.rows, ...last.rows];
    expect(new Set(all.map((row) => row.id)).size).toBe(520);
    // Two leads made at the same time come in the order of their ids.
    const twins = all.filter((row) => row.add_time === '2026-03-02T08:02:05.250Z');
    expect(twins).toHaveLength(2);
    expect((twins[0]?.id as string) < (twins[1]?.id as string)).toBe(true);
    // The vendor leaves out what became a deal.
    expect(all.some((row) => row.title === 'Became a deal')).toBe(false);
  });

  it('reads archived leads from their own list, and leads and notes since a time', async () => {
    const archived = await page('import_page_v1', { list: 'archived_leads', start: 0, limit: 500 });
    expect(asked()).toEqual({
      path: '/api/v1/leads/archived',
      query: { start: '0', limit: '500', sort: 'add_time ASC, id ASC' },
    });
    expect(archived.rows.map((row) => row.title)).toEqual(['Asked twice', 'No answer']);
    const updated_since = '2026-03-02T18:35:00Z';
    const query = { start: '0', limit: '500', updated_since };
    const leads = await page('import_page_v1', {
      list: 'leads',
      start: 0,
      limit: 500,
      updated_since,
    });
    expect(asked().query).toEqual({ ...query, sort: 'add_time ASC, id ASC' });
    expect(leads.rows.map((row) => row.title).sort()).toEqual([
      'Request 515',
      'Request 516',
      'Request 517',
      'Request 518',
      'Request 519',
      'Request 520',
    ]);
    await page('import_page_v1', { list: 'notes', start: 0, limit: 500, updated_since });
    expect(asked()).toEqual({ path: '/api/v1/notes', query: { ...query, sort: 'id ASC' } });
  });

  it('reads notes in the order of their ids, and takes the next start the vendor says', async () => {
    const first = await page('import_page_v1', { list: 'notes', start: 0, limit: 500 });
    expect(ids(first).slice(0, 3)).toEqual([401, 402, 403]);
    expect(first.next).toBe(500);
    expect(first.rows[0]).toMatchObject({
      content: '<p>Wants an offer<br>before Easter</p>',
      add_time: '2026-03-02 14:41:05',
    });
    const last = await page('import_page_v1', { list: 'notes', start: 500, limit: 500 });
    expect(ids(last)).toEqual([901, 902, 903, 904, 905, 906, 907, 908, 909, 910]);
    expect(last.next).toBeUndefined();
  });

  it.each(LISTS_BY_START)('%s: a row deleted between two pages moves the rest', async (list) => {
    const read = (start: number) =>
      list === 'files'
        ? page('import_files', { start, limit: 2 })
        : page('import_page_v1', { list, start, limit: 1 });
    const [first, next] = [await read(0), await read(1)];
    s.world.deleteRow(list, String(first.rows[0]?.id));
    // What stood at 1 now stands at 0: a read that goes on at 1 would lose it.
    expect((await read(0)).rows[0]?.id).toBe(next.rows[0]?.id);
  });
});

describe('import_fields', () => {
  it.each([
    ['organizations', '/api/v2/organizationFields', 'id', CUSTOM.orgSize],
    ['persons', '/api/v2/personFields', 'id', CUSTOM.personNumber],
    ['deals', '/api/v2/dealFields', 'id', CUSTOM.secondOwner],
    ['products', '/api/v2/productFields', 'id', 'update_time'],
    ['deal_products', '/api/v2/dealProductFields', 'id', 'update_time'],
  ])('reads the fields of %s from version 2', async (object, path, first, last) => {
    const { rows, next } = await page('import_fields', { object });
    expect(asked()).toEqual({ path, query: { limit: '500' } });
    expect([rows[0]?.field_code, rows.at(-1)?.field_code, next]).toEqual([first, last, undefined]);
  });

  it('reads the options of a field, and a second page by its cursor', async () => {
    const { rows } = await page('import_fields', { object: 'deals' });
    expect(rows.find((row) => row.field_code === CUSTOM.region)).toMatchObject({
      field_name: 'Region',
      field_type: 'enum',
      is_custom_field: true,
      options: [
        { id: 31, label: 'North | coast' },
        { id: 32, label: 'Inland' },
      ],
    });
    for (let n = rows.length; n < 501; n += 1) s.world.addField('deals');
    const first = await page('import_fields', { object: 'deals' });
    expect(first.rows).toHaveLength(500);
    const rest = await page('import_fields', { object: 'deals', cursor: first.next as string });
    expect(asked().query).toEqual({ limit: '500', cursor: first.next });
    expect(rest.rows.map((row) => row.field_code)).toEqual([CUSTOM.secondOwner]);
    expect(rest.next).toBeUndefined();
  });

  it.each([
    ['activities', '/api/v1/activityFields', 'subject'],
    ['notes', '/api/v1/noteFields', 'content'],
  ])('reads the fields of %s from version 1, in one answer', async (object, path, second) => {
    const { rows, next } = await page('import_fields', { object });
    expect(asked()).toEqual({ path, query: {} });
    expect(rows[1]).toMatchObject({ key: second, edit_flag: false });
    expect(next).toBeUndefined();
  });

  it('reads the fields of leads by start, and their labels', async () => {
    const all = await page('import_fields', { object: 'leads', start: 0 });
    expect(asked()).toEqual({ path: '/api/v1/leadFields', query: { start: '0', limit: '500' } });
    expect(all.rows.map((row) => row.key).slice(0, 3)).toEqual(['id', 'title', 'value']);
    const rest = await page('import_fields', { object: 'leads', start: 2 });
    expect(rest.rows).toEqual(all.rows.slice(2));
    expect(await page('import_fields', { object: 'lead_labels' })).toEqual({
      rows: [
        { id: 'a1f0c2d4-7be3-11f0-8c5a-3d9e6b20f714', name: 'Hot', color: 'red' },
        { id: 'd7b35e90-7be3-11f0-91c4-a25f08c6e3bd', name: 'Cold | later', color: 'blue' },
      ],
    });
    expect(asked()).toEqual({ path: '/api/v1/leadLabels', query: {} });
  });
});

describe('import_pipelines', () => {
  it('reads the pipelines, and the stages of all or of one', async () => {
    const pipelines = await page('import_pipelines', { list: 'pipelines' });
    expect(asked()).toEqual({ path: '/api/v2/pipelines', query: { limit: '500' } });
    expect(pipelines.rows.map((row) => row.name)).toEqual(['Sales', 'Service']);
    expect(pipelines.next).toBeUndefined();
    expect(ids(await page('import_pipelines', { list: 'stages' }))).toEqual([21, 22, 23, 24, 25]);
    const service = await page('import_pipelines', { list: 'stages', pipeline_id: '2' });
    expect(asked()).toEqual({
      path: '/api/v2/stages',
      query: { limit: '500', pipeline_id: '2' },
    });
    // `Offer sent` stands in both pipelines, under two ids.
    expect(service.rows.map(({ id, name }) => [id, name])).toEqual([
      [24, 'Booked'],
      [25, 'Offer sent'],
    ]);
  });

  it('goes on by cursor', async () => {
    s.fault = faults.edit(fake, { next: 'eyJpZCI6MX0=' });
    const first = await page('import_pipelines', { list: 'stages' });
    expect(first.next).toBe('eyJpZCI6MX0=');
    s.fault = null;
    await call('import_pipelines', { list: 'stages', cursor: first.next as string });
    expect(asked().query).toEqual({ limit: '500', cursor: 'eyJpZCI6MX0=' });
  });
});

describe('import_users', () => {
  it('reads all users in one answer, the inactive one too', async () => {
    const { rows, next } = await page('import_users');
    expect(asked()).toEqual({ path: '/api/v1/users', query: {} });
    expect(rows.map(({ id, active_flag }) => [id, active_flag])).toEqual([
      [11, true],
      [12, true],
      [13, false],
    ]);
    expect(next).toBeUndefined();
  });
});

describe('import_files', () => {
  it('reads names and sizes, at most 100 a page, and no bytes', async () => {
    const first = await page('import_files', { start: 0, limit: 100 });
    expect(asked()).toEqual({
      path: '/api/v1/files',
      query: { start: '0', limit: '100', sort: 'id ASC' },
    });
    expect(first.rows).toHaveLength(100);
    expect(first.rows[0]).toMatchObject({ id: 701, name: 'drawing.pdf', deal_id: 201 });
    expect(first.rows[1]).toMatchObject({ id: 702, name: 'photo.jpg', file_size: 1024 });
    expect(first.next).toBe(100);
    const last = await page('import_files', { start: 100, limit: 100 });
    expect([last.rows.length, last.next]).toEqual([21, undefined]);
  });
});

describe('import_account and current_user (V6)', () => {
  it.each(['import_account', 'current_user'])(
    '%s says which account the token is of, and nothing of the person',
    async (operation) => {
      const account = { company_id: 7001234, company_name: 'Nordic Harbour Works' };
      expect(await output(operation)).toEqual(account);
      expect(asked()).toEqual({ path: '/api/v1/users/me', query: {} });
      s.fault = says({ success: true, data: { id: 11, company_name: ['x'] } });
      expect(await output(operation)).toEqual({ company_id: null, company_name: null });
      for (const data of [null, [], 'x']) {
        s.fault = says({ success: true, data });
        expect(await output(operation)).toEqual({ error: 'bad_answer' });
      }
    },
  );
});

/** One good input of every operation that gives rows. */
const ROWS: readonly [string, JsonObject][] = [
  ['import_page', { list: 'persons', limit: 500 }],
  ['import_page', { list: 'deal_products', limit: 500, deal_ids: ['201'] }],
  ['import_page_v1', { list: 'leads', start: 0, limit: 500 }],
  ['import_page_v1', { list: 'notes', start: 0, limit: 500 }],
  ['import_fields', { object: 'deals' }],
  ['import_fields', { object: 'leads', start: 0 }],
  ['import_fields', { object: 'activities' }],
  ['import_pipelines', { list: 'pipelines' }],
  ['import_users', {}],
  ['import_files', { start: 0, limit: 100 }],
];
const ALL: readonly [string, JsonObject][] = [
  ...ROWS,
  ['import_account', {}],
  ['current_user', {}],
];

describe('answers that cannot be read (V2)', () => {
  const levels = `{"success":true,"data":${'['.repeat(10_000)}${']'.repeat(10_000)}}`;
  const reply =
    (body: string | Uint8Array): Fault =>
    () => ({ status: 200, body });

  it.each(ALL)('%s %j never throws: bad_answer', async (operation, input) => {
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'half a text': faults.halfText(),
      'nothing in a 200': faults.empty(200),
      '10,000 levels': reply(levels),
      'broken UTF-8': reply(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])),
      'a list': says([]),
      'no data': says({ success: true, additional_data: { next_cursor: null } }),
      'no success': says({
        success: false,
        data: [],
        additional_data: { next_cursor: null, more_items_in_collection: false },
      }),
      'rows that are no objects': says({
        success: true,
        data: [1, 'x'],
        additional_data: { next_cursor: null, more_items_in_collection: false },
      }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      const answer = await call(operation, input);
      expect(answer.ok && answer.output, what).toEqual({ error: 'bad_answer' });
    }
  });

  it.each(ROWS)('%s %j: an empty 204 or 304 is no rows', async (operation, input) => {
    for (const status of [204, 304]) {
      s.fault = faults.empty(status);
      expect(await output(operation, input)).toEqual({ rows: [] });
    }
  });

  it('a list that does not say whether it ends is never taken as whole', async () => {
    const data = [{ id: 1 }];
    const persons = { list: 'persons', limit: 500 };
    const odd = { error: 'bad_answer' };
    const ends: Json[] = [null, {}, { next_cursor: 5 }, { next_cursor: '' }];
    for (const additional_data of ends) {
      s.fault = says({ success: true, data, additional_data });
      expect(await output('import_page', persons)).toEqual(odd);
    }
    for (const next of ['a b', 'a\r\nb', '{{secret:token}}', 'x&y=1#', 'a'.repeat(2049)]) {
      s.fault = says({ success: true, data, additional_data: { next_cursor: next } });
      expect(await output('import_page', persons), next).toEqual(odd);
    }
    s.fault = says({ success: true, data });
    expect(await output('import_page', persons)).toEqual(odd);
    const leads = { list: 'leads', start: 0, limit: 500 };
    expect(await output('import_page_v1', leads)).toEqual(odd);
    // Those that come in one answer have no paging values, or ones that say it is all.
    expect(await output('import_users')).toEqual({ rows: data });
    s.fault = says({ success: true, data, additional_data: { more_items_in_collection: true } });
    for (const object of ['activities', 'notes', 'lead_labels']) {
      expect(await output('import_fields', { object })).toEqual(odd);
    }
    expect(await output('import_users')).toEqual(odd);
  });

  it('both forms of the paging values of version 1 are read, for every list', async () => {
    const data = [{ id: 1 }, { id: 2 }];
    const more = { start: 40, limit: 2, more_items_in_collection: true };
    const lists: [string, JsonObject][] = [
      ['import_page_v1', { list: 'leads', start: 40, limit: 2 }],
      ['import_page_v1', { list: 'archived_leads', start: 40, limit: 2 }],
      ['import_page_v1', { list: 'notes', start: 40, limit: 2 }],
      ['import_files', { start: 40, limit: 2 }],
      ['import_fields', { object: 'leads', start: 40 }],
    ];
    const cases: [JsonObject, Json[], Json][] = [
      // More, and where: said, or the start of the answer plus its rows.
      [{ ...more, next_start: 43 }, data, { rows: data, next: 43 }],
      [more, data, { rows: data, next: 42 }],
      [{ ...more, next_start: null }, data, { rows: data, next: 42 }],
      [{ ...more, more_items_in_collection: false }, data, { rows: data }],
      // No rows and no place, a place that does not move on, one that is no number.
      [more, [], { error: 'bad_answer' }],
      [{ ...more, next_start: 40 }, data, { error: 'bad_answer' }],
      [{ ...more, next_start: '43' }, data, { error: 'bad_answer' }],
      [{ ...more, next_start: 42.5 }, data, { error: 'bad_answer' }],
      [{ limit: 2, more_items_in_collection: true }, data, { error: 'bad_answer' }],
      [{ ...more, more_items_in_collection: 'no' }, data, { error: 'bad_answer' }],
    ];
    for (const [operation, input] of lists) {
      for (const [paging, rows, want] of cases) {
        for (const additional_data of [paging, { pagination: paging }]) {
          s.fault = says({ success: true, data: rows, additional_data });
          const what = `${operation} ${JSON.stringify([input, additional_data])}`;
          expect(await output(operation, input), what).toEqual(want);
        }
      }
    }
  });

  it('`null` in place of the rows is none, where the paging values are whole', async () => {
    s.fault = says({
      success: true,
      data: null,
      additional_data: { pagination: { start: 0, limit: 500, more_items_in_collection: false } },
    });
    const notes = { list: 'notes', start: 0, limit: 500 };
    expect(await output('import_page_v1', notes)).toEqual({ rows: [] });
    s.fault = says({ success: true, data: null });
    expect(await output('import_page_v1', notes)).toEqual({ error: 'bad_answer' });
  });
});

describe('rate headers (V11)', () => {
  /** The vendor's own answer with these headers in place of its own. */
  const withHeaders =
    (left: string | null, reset: string | null): Fault =>
    async (_req, real) => {
      const answer = await real();
      if ('hang' in answer) return answer;
      return {
        ...answer,
        headers: {
          'content-type': 'application/json',
          ...(left !== null && { 'x-ratelimit-remaining': left }),
          ...(reset !== null && { 'X-RateLimit-Reset': reset }),
        },
      };
    };
  const pipelines = { list: 'pipelines' };

  it.each(ALL)('%s %j gives its rows and the wait together', async (operation, input) => {
    const plain = await output(operation, input);
    expect(plain).not.toHaveProperty('waitMs');
    s.fault = withHeaders('0', '2');
    expect(await output(operation, input)).toEqual({ ...plain, waitMs: 2_000 });
  });

  it.each([
    ['0', '1', 1_000],
    ['2', '1', 1_000],
    ['1', '0.4', 400],
    ['0', '3600', 3_600_000],
    ['0', '86400', 86_400_000],
    ['0', '999999', 86_400_000],
  ])('%s left and %s s to go: a wait of %i ms, at most a day', async (left, reset, waitMs) => {
    s.fault = withHeaders(left, reset);
    expect((await page('import_pipelines', pipelines)).waitMs).toBe(waitMs);
  });

  it.each([
    ['enough left', '3', '2'],
    ['no time to go', '0', '0'],
    ['no header at all', null, null],
    ['only the rest', '0', null],
    ['only the time', null, '2'],
    ['a rest that is no number', 'few', '2'],
    ['a negative rest', '-1', '2'],
    ['an empty rest', '', '2'],
    ['a time that is no number', '0', 'soon'],
    ['a negative time', '0', '-5'],
    ['a moment instead of a length', '0', '1790000000'],
    ['a date', '0', 'Tue, 22 Dec 2026 10:00:00 GMT'],
    ['an exponent', '0', '1e9'],
  ])('%s: no wait', async (_what, left, reset) => {
    s.fault = withHeaders(left, reset);
    const got = await page('import_pipelines', pipelines);
    expect(got.rows).toHaveLength(2);
    expect(got).not.toHaveProperty('waitMs');
  });
});

describe('the wait of a refusal', () => {
  const refuses =
    (status: number, headers: Record<string, string>): Fault =>
    () => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: '{}' });

  it.each<[string, number, Record<string, string>, number]>([
    ['the time to its reset', 429, { 'x-ratelimit-reset': '1.5' }, 1_500],
    [
      'also with some left',
      429,
      { 'x-ratelimit-remaining': '40', 'x-ratelimit-reset': '9' },
      9_000,
    ],
    ['of a 403, its answer to overuse', 403, { 'x-ratelimit-reset': '60' }, 60_000],
    ['at most a day', 429, { 'x-ratelimit-reset': '999999' }, 86_400_000],
  ])('%s', async (_name, status, headers, waitMs) => {
    s.fault = refuses(status, headers);
    for (const [operation, input] of ALL) {
      const answer = await call(operation, input);
      expect(answer).toMatchObject({ ok: false, code: `http_${status}`, detail: { waitMs } });
    }
  });

  it.each<[string, number, Record<string, string>]>([
    ['none was said', 429, {}],
    ['it is a moment, not a length', 429, { 'x-ratelimit-reset': '1790000000' }],
    ['the refusal is of another kind', 404, { 'x-ratelimit-reset': '2' }],
  ])('there is none when %s', async (_name, status, headers) => {
    s.fault = refuses(status, headers);
    expect(await call('import_users')).not.toHaveProperty('detail');
  });
});

describe('refuses', () => {
  const persons = { list: 'persons', limit: 500 };
  const leads = { list: 'leads', start: 0, limit: 500 };
  const lines = { list: 'deal_products', limit: 500, deal_ids: ['201'] };
  /** Inputs no operation takes in place of a name of a closed set, an id or a cursor. */
  const HOSTILE: Json[] = [
    '../users/me',
    '/api/v1/users',
    'https://foreign.example.com/x',
    '//foreign.example.com',
    'persons?x=1',
    'persons#',
    'persons/1',
    'Persons',
    ' persons',
    '{{secret:token}}',
    'x\r\nx-sent-by: y',
    '__proto__',
    'constructor',
    'toString',
    '',
    7,
    true,
    ['persons'],
    { list: 'persons' },
  ];

  const BAD: [string, JsonObject, string][] = [
    // Closed sets.
    ...HOSTILE.flatMap((bad): [string, JsonObject, string][] => [
      ['import_page', { ...persons, list: bad }, 'list'],
      ['import_page_v1', { ...leads, list: bad }, 'list'],
      ['import_fields', { object: bad }, 'object'],
      ['import_pipelines', { list: bad }, 'list'],
    ]),
    ['import_page', { limit: 500 }, 'list'],
    ['import_page', { list: null, limit: 500 }, 'list'],
    ['import_page', { ...persons, list: 'leads' }, 'list'],
    ['import_page_v1', { start: 0, limit: 500 }, 'list'],
    ['import_page_v1', { ...leads, list: 'persons' }, 'list'],
    ['import_page_v1', { ...leads, list: 'files' }, 'list'],
    ['import_fields', {}, 'object'],
    ['import_fields', { object: 'users' }, 'object'],
    ['import_pipelines', {}, 'list'],
    // Whole numbers, within the vendor's limits.
    ...[undefined, null, 0, -1, 501, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '500', [5]].flatMap(
      (bad): [string, JsonObject, string][] => [
        ['import_page', { ...persons, limit: bad as Json }, 'limit'],
        ['import_page_v1', { ...leads, limit: bad as Json }, 'limit'],
        ['import_files', { start: 0, limit: bad as Json }, 'limit'],
      ],
    ),
    ['import_files', { start: 0, limit: 101 }, 'limit'],
    ...[undefined, null, -1, 0.5, 1_000_000_001, Number.NaN, '0', '0&limit=1', {}].flatMap(
      (bad): [string, JsonObject, string][] => [
        ['import_page_v1', { ...leads, start: bad as Json }, 'start'],
        ['import_files', { start: bad as Json, limit: 100 }, 'start'],
        ['import_fields', { object: 'leads', start: bad as Json }, 'start'],
      ],
    ),
    // Cursors, by length and characters.
    ...[
      '',
      'a b',
      'a\r\nb',
      'a\u0000',
      'a&limit=1',
      'a#b',
      'a?b',
      'a%20b',
      '{{secret:token}}',
      'å',
      'a'.repeat(2049),
      5,
      ['a'],
      { a: 1 },
    ].flatMap((bad): [string, JsonObject, string][] => [
      ['import_page', { ...persons, cursor: bad }, 'cursor'],
      ['import_fields', { object: 'deals', cursor: bad }, 'cursor'],
      ['import_pipelines', { list: 'stages', cursor: bad }, 'cursor'],
    ]),
    // Times: UTC, whole seconds, and a day that exists.
    ...[
      '',
      '2026-03-02',
      '2026-03-02 08:00:00',
      '2026-03-02T08:00:00',
      '2026-03-02T08:00:00.000Z',
      '2026-03-02T08:00:00+01:00',
      '2026-02-30T08:00:00Z',
      '2026-13-01T08:00:00Z',
      '2026-03-02T24:00:00Z',
      '2026-03-02T08:00:00Z&x=1',
      '2026-03-02T08:00:00Z\n',
      1772438400,
      ['2026-03-02T08:00:00Z'],
    ].flatMap((bad): [string, JsonObject, string][] => [
      ['import_page', { ...persons, updated_since: bad }, 'updated_since'],
      ['import_page_v1', { ...leads, updated_since: bad }, 'updated_since'],
    ]),
    // Ids as digits, 1 to 100 of them.
    ...[
      undefined,
      null,
      [],
      '201',
      201,
      [201],
      [''],
      ['0'],
      ['01'],
      ['-1'],
      ['1.5'],
      ['201', '2&x=1'],
      ['201,202'],
      [['201']],
      ['1'.repeat(20)],
      Array.from({ length: 101 }, (_, i) => String(i + 1)),
    ].map((bad): [string, JsonObject, string] => [
      'import_page',
      { ...lines, deal_ids: bad as Json },
      'deal_ids',
    ]),
    ...['', '0', 'x', '1/2', '../1', '1 ', 1, ['1']].map((bad): [string, JsonObject, string] => [
      'import_pipelines',
      { list: 'stages', pipeline_id: bad },
      'pipeline_id',
    ]),
    // What a list has no use for would look as if it had been used.
    ['import_page', { ...lines, updated_since: '2026-03-02T08:00:00Z' }, 'updated_since'],
    ['import_page', { ...persons, deal_ids: ['201'] }, 'deal_ids'],
    [
      'import_page_v1',
      { ...leads, list: 'archived_leads', updated_since: '2026-03-02T08:00:00Z' },
      'updated_since',
    ],
    ['import_page_v1', { ...leads, cursor: 'abc' }, 'cursor'],
    ['import_page_v1', { ...leads, sort: 'update_time DESC' }, 'sort'],
    ['import_files', { start: 0, limit: 100, sort: 'update_time DESC' }, 'sort'],
    ['import_fields', { object: 'deals', start: 0 }, 'start'],
    ['import_fields', { object: 'leads', start: 0, cursor: 'abc' }, 'cursor'],
    ['import_fields', { object: 'activities', start: 0 }, 'start'],
    ['import_fields', { object: 'lead_labels', cursor: 'abc' }, 'cursor'],
    ['import_pipelines', { list: 'pipelines', pipeline_id: '1' }, 'pipeline_id'],
    // No operation takes a place to go to, a method, a header or a body.
    ...ALL.flatMap(([operation, input]) =>
      ['path', 'url', 'host', 'baseUrl', 'method', 'headers', 'body', 'query', 'id'].map(
        (name): [string, JsonObject, string] => [operation, { ...input, [name]: 'x' }, name],
      ),
    ),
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

  it('it before anything is sent: invalid_input, no request and no call record', async () => {
    const seen = new Set<string>();
    for (const [operation, input, path] of BAD) {
      if (seen.has(`${operation} ${path}`)) continue;
      seen.add(`${operation} ${path}`);
      expect(await call(operation, input)).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(seen.size).toBeGreaterThan(80);
    expect(s.handed).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  });

  it('not what is good: null as left out, and every edge of a limit', () => {
    const good: [string, JsonObject][] = [
      ['import_page', { ...persons, cursor: null, updated_since: null, deal_ids: null }],
      ['import_page', { ...persons, limit: 1, cursor: 'a'.repeat(2048) }],
      ['import_page', { ...persons, updated_since: '2024-02-29T23:59:59Z' }],
      ['import_page_v1', { ...leads, start: 1_000_000_000, limit: 1 }],
      ['import_files', { start: 0, limit: 1 }],
      ...ALL,
    ];
    for (const [operation, input] of good) {
      expect(() => operationOf(operation).build(view, input), operation).not.toThrow();
    }
  });
});

describe('secrets', () => {
  it('the token is in no output, code, call record or audit row, also when the vendor echoes it', async () => {
    const seen: unknown[] = [];
    const run = async (fault: Fault | null) => {
      s.fault = fault;
      for (const [operation, input] of ALL) seen.push(await call(operation, input));
    };
    await run(null);
    await run(faults.echo(fake, [PIPEDRIVE_TOKEN]));
    expect(textOf(seen)).toContain('[secret]');
    await run(faults.edit(fake, { next: PIPEDRIVE_TOKEN }));
    await run(says({ success: false, error: `bad token ${PIPEDRIVE_TOKEN}` }, 400));
    await run(says({ error: PIPEDRIVE_TOKEN }, 401));
    await run(says(PIPEDRIVE_TOKEN));
    seen.push(await call('import_page', { list: PIPEDRIVE_TOKEN, limit: 500 }));
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(ALL.length * 6);
    expect(records.audit?.length).toBeGreaterThan(0);
    expect(foundIn(textOf(seen), formsOf('token', PIPEDRIVE_TOKEN))).toEqual([]);
    expect(foundIn(textOf(records), formsOf('token', PIPEDRIVE_TOKEN))).toEqual([]);
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.handed).toHaveLength(ALL.length);
    for (const request of s.handed) {
      expect(request.headers).toEqual({ 'x-api-token': '{{secret:token}}' });
      expect(`${request.url}${request.body}`).not.toMatch(/secret/);
      expect(foundIn(textOf(request), formsOf('token', PIPEDRIVE_TOKEN))).toEqual([]);
    }
    for (const request of s.requests) expect(request.url).not.toContain(PIPEDRIVE_TOKEN);
  });

  it('a token the vendor does not know is its 401', async () => {
    await s.close();
    s = await startSource(nobody, {
      ...fake,
      world: () => {
        const world = fake.world();
        return { ...world, answer: (req) => world.answer(req, new Set(['another token'])) };
      },
    });
    expect(await call('current_user')).toMatchObject({
      ok: false,
      code: 'http_401',
      status: 401,
    });
  });
});

describe('no request but GET', () => {
  it('every operation, from every sample input: a GET to a path that reads, within the limits', () => {
    const inputs: Record<string, readonly JsonObject[]> = { ...fake.inputs, current_user: [{}] };
    expect(Object.keys(inputs).sort()).toEqual(pipedrive.operations.map((o) => o.key).sort());
    let built = 0;
    for (const { key, build } of pipedrive.operations) {
      for (const input of [
        ...(inputs[key] ?? []),
        ...ALL.filter(([k]) => k === key).map(([, i]) => i),
      ]) {
        const request = build(view, input);
        expect(
          badRequest(fake, { ...request, body: '', headers: { ...request.headers } }),
        ).toBeNull();
        expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method).toBe('GET');
        expect(new URL(request.url).origin).toBe(API);
        expect(request.policy).toEqual({ timeoutMs: 10_000, maxResponseBytes: 4_194_304 });
        built += 1;
      }
    }
    expect(built).toBeGreaterThan(20);
  });

  it('the vendor receives nothing else, and would refuse it', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.requests).toHaveLength(ALL.length);
    expect(new Set(s.requests.map((r) => r.method))).toEqual(new Set(['GET']));
    expect(s.badRequests()).toEqual([]);
    const [request] = s.requests;
    if (request === undefined) throw new Error('nothing was sent');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      const answer = await s.world.answer({ ...request, method }, new Set([PIPEDRIVE_TOKEN]));
      expect(answer).toMatchObject({ status: 405 });
    }
  });

  it('the same operations serve another host with another header, and only those change', () => {
    const header = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
    const others = pipedriveOperations({ host: 'nordkaj.pipedrive.com', header });
    expect(others.map((o) => o.key)).toEqual(pipedrive.operations.map((o) => o.key));
    for (const [operation, input] of ALL) {
      const mine = operationOf(operation).build(view, input);
      const other = others.find((o) => o.key === operation)?.build(view, input);
      expect(other).toEqual({
        ...mine,
        url: mine.url.replace(API, 'https://nordkaj.pipedrive.com'),
        headers: header,
      });
    }
  });
});
