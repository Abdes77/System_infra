// The source `pipedrive` against the made-up Pipedrive of fakes/pipedrive.ts: every case of the kit
// (KIMP20 to KIMP22), then object by object what its rows and fields become. The cells a read must give
// are written out by hand, here and in the fake.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defineIntakeSource,
  getIntakeSource,
  intakeSources,
  joinFields,
  type ReadState,
  SOURCE_LIMITS,
  type SourceField,
} from '../../../src/intake/sources/index.ts';
import { askSource, type SourceQuestions } from '../../../src/intake/sources/run.ts';
import { CUSTOM, pipedriveFake } from './fakes/pipedrive.ts';
import {
  type Drive,
  type Fault,
  faults,
  prepareKit,
  type StartedSource,
  sourceCases,
  startSource,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('pipedrive');
if (found === undefined) throw new Error('the source pipedrive is not registered');
const pipedrive = found;

sourceCases(pipedrive, pipedriveFake);

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(pipedrive, pipedriveFake);
});
afterEach(() => s.close());

// ---------- small ways to ask ----------

const V1 = '/api/v1';
const V2 = '/api/v2';
const MOMENT = '2026-03-02T';

const fakeOf = (object: string) => {
  const one = pipedriveFake.objects.find((o) => o.key === object);
  if (one === undefined) throw new Error(`the fake has no ${object}`);
  return one;
};
/** The hand-written row of an object that names every column. */
function wholeRow(object: string) {
  const { rows, columns } = fakeOf(object);
  const row = rows.find(({ cells = {} }) => Object.keys(cells).length === columns.length);
  if (row?.cells === undefined) throw new Error(`no row of ${object} is written out whole`);
  return { id: row.id, cells: row.cells };
}
const cellsIn = (d: Pick<Drive, 'rows'>, id: string) =>
  Object.fromEntries(d.rows.get(id)?.cells ?? []);

/** A complete read of an object. */
async function read(object: string, options: Parameters<StartedSource['drive']>[1] = {}) {
  const d = await s.drive(object, options);
  expect(d.end.state).toBe('done');
  return d;
}
/** The requests for rows since `from`, as path and query. */
const asked = (from = 0): Record<string, string>[] =>
  s.requests
    .slice(from)
    .filter(({ path }) => !path.endsWith('Fields') && !path.endsWith('leadLabels'))
    .map(({ path, query }) => ({ path, ...query }));

/** Changes the rows of the answers to `path`. */
const rowsAt =
  (path: string, row: (row: JsonObject) => JsonObject): Fault =>
  (req, real) =>
    req.path === path ? faults.edit(pipedriveFake, { row })(req, real) : real();
/** The vendor answers these rows for `path`, and says that the list ends, or goes on at `next`. */
const listAt =
  (path: string, data: Json[], next: string | null = null): Fault =>
  async (req, real) => {
    if (req.path !== path) return real();
    const paging = path.startsWith(V2)
      ? { next_cursor: next }
      : { more_items_in_collection: false };
    const body = JSON.stringify({ success: true, data, additional_data: paging });
    return { status: 200, headers: { 'content-type': 'application/json' }, body };
  };

const field = async (object: string, key: string): Promise<SourceField | undefined> =>
  (await s.fields(object)).find((one) => one.key === key);

async function ask<K extends 'objects' | 'fields' | 'pipelines' | 'users' | 'files'>(
  what: K,
  cursor: string | null = null,
  object?: string,
) {
  const q = { cursor, params: {}, ...(object !== undefined && { object }) };
  return askSource(await s.open(), what, q as SourceQuestions[K]['query']);
}

/** A state from which a read goes on with this size. */
const sized = (size: number): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
});

/** One page of an object, by itself. */
async function page(
  object: string,
  q: { cursor?: string | null; size?: number; since?: { at: string } } = {},
) {
  const fields = await s.fields(object);
  return s.page(await s.open(), { object, fields, ...q });
}

// ---------- the objects ----------

describe('registered', () => {
  it('with its key, behind its own feature, with operations that only read', () => {
    expect(intakeSources()).toContain(pipedrive);
    expect(pipedrive).toMatchObject({
      key: 'pipedrive',
      feature: 'intake.pipedrive',
      connectors: ['pipedrive'],
      kind: 'crm',
      params: [],
      pace: { pageSize: 500, maxCalls: 1, timeoutMs: 10_000 },
    });
    expect(pipedrive.feature).toBe(`intake.${pipedrive.key}`);
    expect(pipedrive.operations.length).toBeGreaterThan(0);
    for (const operation of pipedrive.operations) expect(operation).toMatch(/^import_/);
    expect(pipedrive).not.toHaveProperty('file');
    // 20 requests in 2 seconds is the least a plan allows, and others use the same token.
    expect(pipedrive.pace.minIntervalMs).toBeGreaterThan(100);
  });

  it('and no other source can take its connector (V11)', () => {
    expect(() => defineIntakeSource({ ...pipedrive, key: 'other' })).toThrow(/of the source/);
  });

  it('names its eight objects without a call', async () => {
    const from = s.handed.length;
    const objects = await ask('objects');
    expect(objects.ok && objects.value.items.map((o) => [o.key, o.changes])).toEqual([
      ['organizations', 'since'],
      ['persons', 'since'],
      ['deals', 'since'],
      ['leads', 'since'],
      ['activities', 'since'],
      ['notes', 'since'],
      ['products', 'since'],
      ['deal_products', 'full'],
    ]);
    expect(await ask('objects', '1')).toEqual({ ok: false, code: 'cursor_expired' });
    expect(s.handed).toHaveLength(from);
  });

  it('says whose account it reads, and null for what the vendor leaves out (V6)', async () => {
    const account = async () => askSource(await s.open(), 'account', {});
    expect(await account()).toEqual({
      ok: true,
      value: { id: '7001234', label: 'Nordic Harbour Works' },
    });
    const answer =
      (data: JsonObject): Fault =>
      () => ({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ success: true, data }),
      });
    s.fault = answer({ id: 11, company_name: 'Only a name' });
    expect(await account()).toEqual({ ok: true, value: { id: null, label: 'Only a name' } });
    s.fault = answer({ id: 11, company_id: 5, company_name: null });
    expect(await account()).toEqual({ ok: true, value: { id: '5', label: null } });
  });
});

describe('organizations', () => {
  it('gives a whole row, an address in parts, and names the deleted one', async () => {
    const d = await read('organizations');
    const { id, cells } = wholeRow('organizations');
    expect(cellsIn(d, id)).toEqual(cells);
    expect([...d.rows.keys()]).toEqual(['101', '102', '103', '104']);
    expect(d.deleted).toEqual(['105']);
    expect(asked()).toEqual([{ path: `${V2}/organizations`, limit: '500' }]);
  });

  it('asks for changes by the second, never later than the time given', async () => {
    const from = s.requests.length;
    const d = await read('organizations', { since: { at: `${MOMENT}10:43:05.900Z` } });
    expect([...d.rows.keys()]).toEqual(['103', '104']);
    expect(asked(from)).toEqual([
      { path: `${V2}/organizations`, limit: '500', updated_since: `${MOMENT}10:43:05Z` },
    ]);
    // An offset is written as UTC.
    await read('organizations', { since: { at: `${MOMENT}11:43:05+01:00` } });
    expect(asked().at(-1)?.updated_since).toBe(`${MOMENT}10:43:05Z`);
  });

  it('refuses a time it cannot read without a call', async () => {
    const fields = await s.fields('organizations');
    const from = s.handed.length;
    const q = { object: 'organizations', fields, since: { at: 'yesterday' } };
    expect(await s.page(await s.open(), q)).toEqual({ ok: false, code: 'refused' });
    expect(s.handed).toHaveLength(from);
  });
});

describe('persons', () => {
  it('gives a whole row: the primary e-mail and phone, and beside each the whole list', async () => {
    const d = await read('persons');
    const { id, cells } = wholeRow('persons');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(d.rows.size).toBe(1_120);
    expect(d.pages).toBe(3);
    const pages = asked();
    expect(pages.map(({ limit }) => limit)).toEqual(['500', '500', '500']);
    expect(pages[0]).not.toHaveProperty('cursor');
    expect(new Set(pages.slice(1).map((one) => one.cursor)).size).toBe(2);
  });

  it.each<[string, Json, string | null]>([
    ['none is primary: the first', [{ value: 'a@x.test' }, { value: 'b@x.test' }], 'a@x.test'],
    ['the primary one is empty', [{ value: '', primary: true }, { value: 'b@x.test' }], 'b@x.test'],
    ['an empty list', [], null],
    ['no list', null, null],
    ['a plain text', 'c@x.test', 'c@x.test'],
  ])('e-mails, %s', async (_name, emails, want) => {
    s.fault = rowsAt(`${V2}/persons`, (row) => ({ ...row, emails }));
    const first = await page('persons', { size: 1 });
    if (!first.ok) throw new Error(first.code);
    const { columns, rows } = first.value.page.table;
    expect(rows[0]?.[columns.indexOf('emails')]).toBe(want);
    const all = Array.isArray(emails) && emails.length > 0 ? JSON.stringify(emails) : null;
    expect(rows[0]?.[columns.indexOf('emails_all')]).toBe(want === 'c@x.test' ? want : all);
  });

  it('a label that is the key of a standard field gets the second name', async () => {
    const fields = await s.fields('persons');
    expect(fields.find((f) => f.key === 'name')).toMatchObject({ column: 'name', custom: false });
    expect(fields.find((f) => f.key === CUSTOM.personNumber)).toEqual({
      key: CUSTOM.personNumber,
      column: 'name_2',
      label: 'name',
      custom: true,
      type: 'text',
    });
  });

  it('takes the names of version 1 for the lists of the rows', async () => {
    const old: Record<string, string> = { emails: 'email', phones: 'phone' };
    s.fault = rowsAt(`${V2}/personFields`, (row) => ({
      ...row,
      field_code: old[row.field_code as string] ?? (row.field_code as string),
    }));
    const d = await read('persons', { since: { at: `${MOMENT}08:31:05Z` } });
    expect(cellsIn(d, '1')).toMatchObject({
      emails: 'alva@example.com',
      phones: '+46 31 555 01 01',
    });
  });

  it.each(['im', 'ims'])('reads the messengers where the rows call them `%s`', async (name) => {
    const ims = [{ value: 'alva.chat', primary: true, label: 'work' }];
    const fields = listAt(`${V2}/personFields`, [
      { field_code: 'id', field_name: 'ID', field_type: 'int' },
      { field_code: 'im', field_name: 'Messenger', field_type: 'varchar' },
    ]);
    const rows = rowsAt(`${V2}/persons`, (row) => ({ ...row, [name]: ims }));
    s.fault = (req, real) => (req.path === `${V2}/persons` ? rows : fields)(req, real);
    const d = await read('persons', { since: { at: `${MOMENT}08:31:05Z` } });
    expect(cellsIn(d, '1')).toEqual({
      id: '1',
      ims: 'alva.chat',
      ims_all: '[{"value":"alva.chat","primary":true,"label":"work"}]',
    });
  });
});

describe('labels', () => {
  it.each([
    ['organizations', 'organizationFields', '101', 'Customer'],
    ['persons', 'personFields', '1', 'Hot|Paper/mail'],
    ['deals', 'dealFields', '201', 'Urgent'],
  ])(
    'of %s come by name, also when the fields call them `label`',
    async (object, list, id, want) => {
      s.fault = rowsAt(`${V2}/${list}`, (row) =>
        row.field_code === 'label_ids' ? { ...row, field_code: 'label' } : row,
      );
      expect(cellsIn(await read(object), id)).toMatchObject({ label_ids: want });
    },
  );
});

describe('deals', () => {
  it('gives a whole row, with every type of custom field', async () => {
    const d = await read('deals');
    const { id, cells } = wholeRow('deals');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(d.rows.size).toBe(7);
  });

  it('describes its fields: types, options and what they refer to', async () => {
    const fields = Object.fromEntries((await s.fields('deals')).map((f) => [f.column, f]));
    const types = Object.fromEntries(Object.entries(fields).map(([column, f]) => [column, f.type]));
    expect(types).toMatchObject({
      id: 'number',
      title: 'text',
      value: 'money',
      value_currency: 'currency',
      currency: 'currency',
      status: 'choice',
      pipeline_id: 'reference',
      stage_id: 'reference',
      person_id: 'reference',
      org_id: 'reference',
      owner_id: 'user',
      expected_close_date: 'date',
      won_time: 'dateTime',
      label_ids: 'multiChoice',
      update_time: 'dateTime',
      is_archived: 'boolean',
      Region: 'choice',
      Services: 'multiChoice',
      Budget: 'money',
      Budget_currency: 'currency',
      Site: 'text',
      Period: 'date',
      Period_until: 'date',
      'Second owner': 'user',
    });
    expect(fields.person_id?.refersTo).toBe('persons');
    expect(fields.org_id?.refersTo).toBe('organizations');
    // Pipelines and stages are no objects.
    expect(fields.stage_id).not.toHaveProperty('refersTo');
    expect(fields.Region).toEqual({
      key: CUSTOM.region,
      column: 'Region',
      label: 'Region',
      custom: true,
      type: 'choice',
      options: [
        { value: '31', label: 'North / coast' },
        { value: '32', label: 'Inland' },
      ],
    });
    expect(fields.Budget_currency?.key).toBe(`${CUSTOM.budget}_currency`);
  });

  it('a type nobody named is `other`, its value as JSON text', async () => {
    s.fault = (req, real) =>
      req.path === `${V2}/dealFields`
        ? faults.edit(pipedriveFake, {
            row: (row) =>
              row.field_code === CUSTOM.reference ? { ...row, field_type: 'mystery' } : row,
          })(req, real)
        : faults.edit(pipedriveFake, {
            row: (row) => ({ ...row, custom_fields: { [CUSTOM.reference]: { a: [1, 'x'] } } }),
          })(req, real);
    expect(await field('deals', CUSTOM.reference)).toMatchObject({ type: 'other' });
    expect(cellsIn(await read('deals'), '201')).toMatchObject({ Reference: '{"a":[1,"x"]}' });
  });

  it('an object in a form nobody described is kept whole', async () => {
    s.fault = rowsAt(`${V2}/deals`, (row) => ({
      ...row,
      custom_fields: { [CUSTOM.budget]: { cents: 5 }, [CUSTOM.secondOwner]: { id: 12, name: 'N' } },
      expected_close_date: 'soon',
    }));
    expect(cellsIn(await read('deals'), '201')).toMatchObject({
      Budget: '{"cents":5}',
      'Second owner': '12',
      expected_close_date: 'soon',
    });
  });

  it('standard fields come first over all pages of a list, and what is over 500 is counted (V8, V11)', async () => {
    const before = await s.fields('deals');
    // Each stands before all others in the vendor's list.
    for (let n = 0; n < 510; n += 1) s.world.addField('deals');
    const from = s.requests.length;
    const pages = await s.all('fields', 'deals');
    // The list is two pages long, and read once for each kind.
    expect(s.requests.length - from).toBe(4);
    const { fields, notices } = joinFields(pages);
    expect(fields).toHaveLength(SOURCE_LIMITS.fields);
    const standard = before.filter((f) => !f.custom);
    expect(new Set(fields.slice(0, standard.length).map((f) => f.column))).toEqual(
      new Set(standard.map((f) => f.column)),
    );
    expect(fields[0]?.key).toBe('id');
    expect(notices).toEqual([
      { code: 'too_many_fields', count: before.length + 510 - SOURCE_LIMITS.fields },
    ]);
    const d = await read('deals', { fields });
    expect(cellsIn(d, '201')).toMatchObject({ id: '201', is_archived: 'false', Added: 'new' });
  });

  it('a page of fields with more columns than a page may have is cut and counted (V8, V11)', async () => {
    const wide = Array.from({ length: 200 }, (_, n) => ({
      field_code: n.toString(16).padStart(40, '0'),
      field_name: `Place ${n}`,
      field_type: 'address',
      is_custom_field: true,
    }));
    s.fault = listAt(`${V2}/dealFields`, wide);
    const pages = await s.all('fields', 'deals');
    // The id and the archive column, and eleven columns for each address.
    const all = 2 + 200 * 11;
    expect(pages[0]?.items).toHaveLength(1_000);
    expect(pages[0]?.notices).toEqual([
      { code: 'too_many_fields', object: 'deals', count: all - 1_000 },
    ]);
    const { fields, notices } = joinFields(pages);
    expect(notices.reduce((sum, n) => sum + n.count, 0)).toBe(all - fields.length);
  });

  it('a field the vendor sends only when asked is left out and counted (V8)', async () => {
    s.fault = rowsAt(`${V2}/dealFields`, (row) => ({
      ...row,
      is_optional_response_field: ['lost_reason', CUSTOM.reference].includes(
        row.field_code as string,
      ),
    }));
    const [only] = await s.all('fields', 'deals');
    const columns = only?.items.map((f) => f.column);
    expect(columns).not.toContain('lost_reason');
    expect(columns).not.toContain('Reference');
    expect(only?.notices).toEqual([{ code: 'fields_not_sent', object: 'deals', count: 2 }]);
  });
});

describe('leads', () => {
  it('gives a whole row: labels by name, and the custom fields of deals in the flat form', async () => {
    const d = await read('leads');
    const { id, cells } = wholeRow('leads');
    expect(cellsIn(d, id)).toEqual(cells);
    // The vendor leaves out the one that became a deal.
    expect(d.rows.size).toBe(520 + 512);
    expect([...d.rows.values()].some((r) => r.cells.get('title') === 'Became a deal')).toBe(false);
  });

  it('asks for its fields one list at a time: its own, the labels, the custom ones of deals', async () => {
    const pages = await s.all('fields', 'leads');
    expect(s.requests.map((req) => req.path)).toEqual([
      `${V1}/leadFields`,
      `${V1}/leadLabels`,
      `${V2}/dealFields`,
    ]);
    expect(pages[1]?.items).toEqual([
      {
        key: 'label_ids',
        column: 'label_ids',
        label: 'Labels',
        custom: false,
        type: 'multiChoice',
        options: [
          { value: 'a1f0c2d4-7be3-11f0-8c5a-3d9e6b20f714', label: 'Hot' },
          { value: 'd7b35e90-7be3-11f0-91c4-a25f08c6e3bd', label: 'Cold / later' },
        ],
      },
      {
        key: 'is_archived',
        column: 'is_archived',
        label: 'is_archived',
        custom: false,
        type: 'boolean',
      },
    ]);
    expect(pages[2]?.items.every((f) => f.custom)).toBe(true);
  });

  it.each([
    ['under its key', (custom: JsonObject) => custom],
    ['in custom_fields', (custom: JsonObject) => ({ custom_fields: custom })],
  ])('reads a custom field that is an object %s', async (_name, form) => {
    s.fault = rowsAt(`${V1}/leads`, (row) => ({
      id: row.id ?? null,
      update_time: row.update_time ?? null,
      ...form({
        [CUSTOM.budget]: { value: 7, currency: 'NOK' },
        [CUSTOM.services]: [43],
        [CUSTOM.period]: { value: '2026-07-01', until: '2026-07-02' },
      }),
    }));
    const d = await read('leads', { since: { at: `${MOMENT}18:39:05Z` } });
    const [id = ''] = d.rows.keys();
    expect(cellsIn(d, id)).toMatchObject({
      Budget: '7',
      Budget_currency: 'NOK',
      Services: 'Transport',
      Period: '2026-07-01',
      Period_until: '2026-07-02',
    });
  });
});

describe('activities', () => {
  it('gives a whole row, a yes or no by the label of its option, and the lead', async () => {
    const d = await read('activities');
    const { id, cells } = wholeRow('activities');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(cellsIn(d, '302')).toMatchObject({ type: 'Lunch', done: 'Done' });
    expect(cellsIn(d, '303')).toMatchObject({ lead_id: '9e3779b1-6c1e-11f1-9d2b-000000000001' });
    expect(asked()).toEqual([{ path: `${V2}/activities`, limit: '500' }]);
  });

  it('calls the fields of version 1 as the rows of version 2 do', async () => {
    const old = (key: string, field_type: string) => ({
      key,
      name: `The ${key}`,
      field_type,
      edit_flag: false,
    });
    s.fault = listAt(`${V1}/activityFields`, [
      old('id', 'int'),
      old('user_id', 'user'),
      old('assigned_to_user_id', 'user'),
      old('created_by_user_id', 'user'),
      old('busy_flag', 'boolean'),
      old('location', 'address'),
      old('location_locality', 'varchar'),
    ]);
    const columns = (await s.fields('activities')).map((f) => f.column);
    expect(columns.filter((c) => !c.startsWith('location_'))).toEqual([
      'id',
      'owner_id',
      'creator_user_id',
      'busy',
      'location',
      'deal_id',
      'lead_id',
      'person_id',
      'org_id',
    ]);
    expect(columns.filter((c) => c === 'location_locality')).toHaveLength(1);
    expect(cellsIn(await read('activities'), '301')).toMatchObject({
      owner_id: '11',
      creator_user_id: '11',
      busy: 'false',
      location: 'Kajvägen 3, 451 34 Uddevalla',
      location_locality: 'Uddevalla',
      deal_id: '201',
    });
  });
});

describe('notes', () => {
  it('gives a whole row, its time read as UTC, and what the note hangs on', async () => {
    const d = await read('notes');
    const { id, cells } = wholeRow('notes');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(d.rows.get('401')?.changedAt).toBe('2026-03-02T14:56:05.000Z');
    expect(d.rows.size).toBe(510);
    // Text is text: the bar parts nothing here.
    expect(cellsIn(d, '402')).toMatchObject({ content: 'Gate code 4 | 7' });
    const sort = 'id ASC';
    expect(asked()).toEqual([
      { path: `${V1}/notes`, start: '0', limit: '500', sort },
      // One row early, and never more than the vendor's largest page.
      { path: `${V1}/notes`, start: '499', limit: '500', sort },
    ]);
  });

  it('a note that is not active is deleted', async () => {
    s.fault = rowsAt(`${V1}/notes`, (row) => ({ ...row, active_flag: row.id !== 402 }));
    const d = await read('notes');
    expect(d.deleted).toEqual(['402']);
    expect(d.rows.has('402')).toBe(false);
    expect(d.rows.size).toBe(509);
  });
});

describe('products', () => {
  it('gives a whole row, its prices as JSON text', async () => {
    const d = await read('products');
    const { id, cells } = wholeRow('products');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(cellsIn(d, '502')).toMatchObject({ name: 'Rope, 10 m', prices: null });
  });
});

describe('deal_products', () => {
  it('gives a whole row, the currency of the line beside each of its amounts', async () => {
    const d = await read('deal_products');
    const { id, cells } = wholeRow('deal_products');
    expect(cellsIn(d, id)).toEqual(cells);
    expect(await field('deal_products', 'deal_id')).toMatchObject({ refersTo: 'deals' });
  });

  it('takes turns: deals, then the lines of those deals, archived ones too', async () => {
    const d = await read('deal_products', { since: { at: `${MOMENT}23:00:00Z` } });
    expect(d.raw.map((p) => p.ids)).toEqual([[], ['601', '602'], [], ['603']]);
    const lines = `${V2}/deals/products`;
    expect(asked()).toEqual([
      { path: `${V2}/deals`, limit: '100' },
      { path: lines, limit: '500', deal_ids: '201,202,203,204,205' },
      { path: `${V2}/deals/archived`, limit: '100' },
      { path: lines, limit: '500', deal_ids: '190,206' },
    ]);
  });

  it.each([1, 2])('at %i a page every deal and every line comes once', async (size) => {
    const d = await read('deal_products', { state: sized(size), maxPages: 40 });
    expect(d.log.map(({ id }) => id)).toEqual(['601', '602', '603']);
    const lists = asked().filter(({ path }) => path !== `${V2}/deals/products`);
    expect(new Set(lists.map(({ limit }) => limit))).toEqual(new Set([String(size)]));
    const deals = asked()
      .flatMap((one) => one.deal_ids?.split(',') ?? [])
      .filter((id, i, all) => all.indexOf(id) === i);
    expect(deals).toEqual(['201', '202', '203', '204', '205', '190', '206']);
  });

  it('a page of deals without a live one is followed too', async () => {
    s.fault = rowsAt(`${V2}/deals`, (row) => ({ ...row, is_deleted: true }));
    const d = await read('deal_products');
    expect(d.raw.map((p) => p.ids)).toEqual([[], [], ['603']]);
    expect(d.deleted).toEqual([]);
  });

  it('an id that is no number never goes into a request', async () => {
    s.fault = rowsAt(`${V2}/deals`, (row) => ({ ...row, id: '201,206/../x' }));
    const d = await s.drive('deal_products');
    expect(d.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(asked()).toHaveLength(1);
  });

  it('a list of deals that repeats its cursor ends the read, although lines come in between', async () => {
    s.fault = listAt(`${V2}/deals`, [{ id: 201 }], 'same');
    const d = await s.drive('deal_products', { maxPages: 10 });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(d.log.map(({ id }) => id)).toEqual(['601', '602']);
  });

  it('403 between two pages of the same lines is rate_limited', async () => {
    const d = await read('deal_products', {
      state: sized(1),
      maxPages: 40,
      afterPage: ({ log, pages }) => {
        // The second line of the first deal is still to come.
        if (log.length === 1 && pages === 2) s.once = { fault: faults.status(403) };
      },
    });
    expect(d.refusals.map(({ code }) => code)).toEqual(['rate_limited']);
    expect(d.log.map(({ id }) => id)).toEqual(['601', '602', '603']);
  });

  it('403: not_allowed for the first lines, rate_limited once lines have come', async () => {
    const linesRefused: Fault = (req, real) =>
      req.path === `${V2}/deals/products` ? faults.status(403)(req, real) : real();
    s.fault = linesRefused;
    const never = await s.drive('deal_products');
    expect(never.end).toMatchObject({ state: 'stopped', code: 'not_allowed' });
    s.fault = null;
    const d = await s.drive('deal_products', {
      afterPage: ({ pages }) => {
        if (pages === 3) s.once = { fault: linesRefused };
      },
    });
    expect(d.refusals.map(({ code }) => code)).toEqual(['rate_limited']);
    expect(d.log.map(({ id }) => id)).toEqual(['601', '602', '603']);
  });
});

describe('archived', () => {
  it('deals and leads are read from their own lists after the others, and a column says which', async () => {
    const deals = await read('deals');
    expect(cellsIn(deals, '205').is_archived).toBe('false');
    expect(cellsIn(deals, '206').is_archived).toBe('true');
    expect(asked().map(({ path }) => path)).toEqual([`${V2}/deals`, `${V2}/deals/archived`]);
    const from = s.requests.length;
    const leads = await read('leads');
    expect(
      [...leads.rows.values()].filter((r) => r.cells.get('is_archived') === 'true'),
    ).toHaveLength(512);
    expect(asked(from).map(({ path, start }) => [path, start])).toEqual([
      [`${V1}/leads`, '0'],
      [`${V1}/leads`, '499'],
      [`${V1}/leads/archived`, '0'],
      [`${V1}/leads/archived`, '499'],
    ]);
  });

  it('the list decides, not what a row says of itself', async () => {
    s.fault = rowsAt(`${V2}/deals/archived`, ({ is_archived: _, ...row }) => row);
    expect(cellsIn(await read('deals'), '206').is_archived).toBe('true');
  });

  it('the vendor’s own field of that name does not come twice', async () => {
    const own = { field_name: 'Archive', field_code: 'is_archived', field_type: 'boolean' };
    s.fault = listAt(`${V2}/dealFields`, [
      { field_name: 'ID', field_code: 'id', field_type: 'int' },
      own,
    ]);
    expect((await s.fields('deals')).map((f) => f.column)).toEqual(['id', 'is_archived']);
  });

  it('since a time: deals by the vendor’s filter, archived leads by the source', async () => {
    const since = { at: `${MOMENT}18:39:05Z` };
    await read('deals', { since });
    expect(asked().every((one) => 'updated_since' in one)).toBe(true);
    const from = s.requests.length;
    const d = await read('leads', { since });
    expect([...d.rows.values()].map((r) => r.cells.get('title')).sort()).toEqual([
      'Asked twice',
      'No answer',
      'Request 519',
      'Request 520',
    ]);
    const queries = asked(from);
    expect(queries.map((one) => 'updated_since' in one)).toEqual([true, false, false]);
  });

  it('an archived lead without a readable time is kept', async () => {
    s.fault = rowsAt(`${V1}/leads/archived`, (row) =>
      row.title === 'Old request 1001' ? { ...row, update_time: null, add_time: 'then' } : row,
    );
    const d = await read('leads', { since: { at: `${MOMENT}18:39:05Z` } });
    expect([...d.rows.values()].map((r) => r.cells.get('title'))).toContain('Old request 1001');
  });

  it('403 on the first page of the archived list is not_allowed, though the other list worked', async () => {
    s.fault = (req, real) =>
      req.path.endsWith('/archived') ? faults.status(403)(req, real) : real();
    for (const object of ['deals', 'leads']) {
      const d = await s.drive(object);
      expect(d.end).toMatchObject({ state: 'stopped', code: 'not_allowed' });
    }
  });
});

// ---------- the other lists ----------

describe('pipelines', () => {
  it('first an empty page, then one pipeline a page with its stages in order', async () => {
    const pages = await s.all('pipelines');
    expect(pages.map((p) => p.items)).toEqual([
      [],
      ...(pipedriveFake.pipelines ?? []).map((p) => [p]),
    ]);
    expect(asked()).toEqual([
      { path: `${V2}/pipelines`, limit: '500' },
      { path: `${V2}/stages`, limit: '500', pipeline_id: '1' },
      { path: `${V2}/stages`, limit: '500', pipeline_id: '2' },
    ]);
  });

  it('orders stages by their place, not by their id, and leaves out and counts deleted ones', async () => {
    const places: Record<number, number> = { 21: 2, 22: 0, 23: 1 };
    s.fault = rowsAt(`${V2}/stages`, (row) => ({
      ...row,
      order_nr: places[row.id as number] ?? (row.order_nr as number),
      is_deleted: row.id === 25,
    }));
    const pages = await s.all('pipelines');
    const stages = pages.flatMap((p) => p.items.map((one) => one.stages.map(({ id }) => id)));
    expect(stages).toEqual([['22', '23', '21'], ['24']]);
    expect(pages.flatMap((p) => p.notices ?? [])).toEqual([{ code: 'deleted_stages', count: 1 }]);
    s.fault = rowsAt(`${V2}/pipelines`, (row) => ({ ...row, is_deleted: row.id === 1 }));
    const [first, ...rest] = await s.all('pipelines');
    expect(first?.notices).toEqual([{ code: 'deleted_pipelines', count: 1 }]);
    expect(rest.flatMap((p) => p.items.map(({ id }) => id))).toEqual(['2']);
  });

  it('a list of pipelines of more than one page is read to its end', async () => {
    let lists = 0;
    s.fault = (req, real) => {
      if (req.path !== `${V2}/pipelines`) return real();
      lists += 1;
      const second = req.query.cursor === 'more';
      const only = second ? 2 : 1;
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          success: true,
          data: [{ id: only, name: `No. ${only}` }],
          additional_data: { next_cursor: second ? null : 'more' },
        }),
      };
    };
    const pages = await s.all('pipelines');
    expect(pages.map((p) => p.items.map(({ label }) => label))).toEqual([
      [],
      ['No. 1'],
      [],
      ['No. 2'],
    ]);
    expect(lists).toBe(2);
  });

  it('never gives a pipeline with only some of its stages, or in an order it had to guess', async () => {
    s.fault = (req, real) =>
      req.path === `${V2}/stages`
        ? faults.edit(pipedriveFake, { next: 'more' })(req, real)
        : real();
    expect(await s.tryAll('pipelines')).toEqual({ ok: false, code: 'too_large' });
    s.fault = rowsAt(`${V2}/stages`, ({ order_nr: _, ...row }) => row);
    expect(await s.tryAll('pipelines')).toEqual({ ok: false, code: 'bad_answer' });
  });
});

describe('users', () => {
  it('gives those who left too, as not active', async () => {
    const [only, ...more] = await s.all('users');
    expect(more).toEqual([]);
    expect(only?.items).toEqual(pipedriveFake.users);
    s.fault = rowsAt(`${V1}/users`, (row) => ({
      ...row,
      is_deleted: row.id === 12,
      role_id: null,
    }));
    const [now] = await s.all('users');
    expect(now?.items.map(({ active, role }) => [active, role])).toEqual([
      [true, null],
      [false, null],
      [false, null],
    ]);
  });

  it('more than a page may hold are cut by id, and one who goes meanwhile hides no other', async () => {
    let users = Array.from({ length: 1_500 }, (_, n) => ({ id: 1_500 - n, name: `U${n}` }));
    s.fault = (req, real) => listAt(`${V1}/users`, users)(req, real);
    const pages = await s.tryAll('users', undefined, () => {
      users = users.filter(({ id }) => id !== 3);
    });
    if (!pages.ok) throw new Error(pages.code);
    expect(pages.value.map((p) => p.items.length)).toEqual([1_000, 500]);
    const ids = pages.value.flatMap((p) => p.items.map(({ id }) => Number(id)));
    expect(ids).toEqual(Array.from({ length: 1_500 }, (_, n) => n + 1));
  });
});

describe('files', () => {
  it('names, sizes and the record they hang on, a hundred at a time, one row early', async () => {
    const pages = await s.all('files');
    expect(pages.flatMap((p) => p.items)).toEqual(pipedriveFake.files);
    expect(asked()).toEqual([
      { path: `${V1}/files`, start: '0', limit: '100', sort: 'id ASC' },
      { path: `${V1}/files`, start: '99', limit: '100', sort: 'id ASC' },
    ]);
    expect(pages[0]).not.toHaveProperty('notices');
  });

  it('a file without a record is left out and counted; one with several hangs on the work (V8)', async () => {
    const links = { deal_id: null, person_id: null, org_id: null };
    const changed: Record<number, JsonObject> = {
      701: links,
      702: { ...links, project_id: 4 },
      703: { deal_id: 201, person_id: 1, org_id: 101 },
      704: { ...links, org_id: 101, person_id: 2 },
      705: { ...links, activity_id: 301, file_size: null, name: null },
    };
    s.fault = rowsAt(`${V1}/files`, (row) => ({ ...row, ...changed[row.id as number] }));
    const [first] = await s.all('files');
    expect(first?.notices).toEqual([{ code: 'files_without_record', count: 2 }]);
    expect(first?.items.slice(0, 3)).toEqual([
      { id: '703', name: 'scan-703.pdf', size: 2_048, object: 'deals', recordId: '201' },
      { id: '704', name: 'scan-704.pdf', size: 3_072, object: 'persons', recordId: '2' },
      { id: '705', name: '705_scan-705.pdf', size: null, object: 'activities', recordId: '301' },
    ]);
  });

  it('403 is not_allowed on the first page and rate_limited after it', async () => {
    const [first] = await s.all('files');
    s.fault = faults.status(403);
    expect(await ask('files')).toEqual({ ok: false, code: 'not_allowed' });
    expect(await ask('files', first?.cursor)).toEqual({ ok: false, code: 'rate_limited' });
  });
});

// ---------- how lists are read ----------

describe('lists read by offset (V9)', () => {
  /** What is left of a list, so that it can be read row by row. */
  function keep(object: string, ids: readonly string[]) {
    for (const { id } of fakeOf(object).rows) {
      if (!ids.includes(id)) s.world.deleteRow(object, id);
    }
  }
  const NOTES = fakeOf('notes').rows.map(({ id }) => id);
  const LEADS = fakeOf('leads').rows.map(({ id }) => id);
  /** Four leads, and three archived ones after them. */
  const FEW_LEADS = [...LEADS.slice(0, 4), ...LEADS.slice(520, 523)];

  it.each([
    ['notes', NOTES.slice(0, 6)],
    ['leads', FEW_LEADS],
  ])('%s: too_large goes down to size 1, which still moves on', async (object, ids) => {
    keep(object, ids);
    const fields = await s.fields(object);
    const from = s.requests.length;
    // Three rows are too many: a page of one row and the early one is all that passes.
    s.fault = faults.tooLargeOver(pipedriveFake, 2);
    const d = await read(object, { fields });
    expect(d.log.map(({ id }) => id).sort()).toEqual([...ids].sort());
    expect(d.end.read.size).toBe(1);
    const queries = asked(from);
    expect(queries.slice(0, 9).map(({ limit }) => limit)).toEqual([
      ...['500', '250', '125', '62', '31', '15', '7', '3', '1'],
    ]);
    const path = queries[0]?.path;
    const starts = queries.filter((one) => one.path === path).slice(9);
    expect(starts.map(({ start, limit }) => [start, limit])).toEqual(
      starts.map((_, n) => [String(n), '2']),
    );
    expect(starts.length).toBeGreaterThan(2);
  });

  it.each([
    ['notes', NOTES.slice(0, 5)],
    ['leads', FEW_LEADS],
  ])('%s: a tail that goes with the last row read is cursor_expired', async (object, ids) => {
    keep(object, ids);
    const cut = await s.drive(object, {
      state: sized(2),
      afterPage: ({ pages, log }) => {
        if (pages !== 1) return;
        // The second row and all behind it: the vendor has no row where the last one was.
        const last = log.at(-1)?.id ?? '';
        const tail = ids.filter((id) => id === last || !log.some((row) => row.id === id));
        for (const id of tail) s.world.deleteRow(object, id);
      },
    });
    expect(cut.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
    expect(cut.pages).toBe(1);
  });

  it('a tail nobody has read yet may go: the read ends whole', async () => {
    const d = await read('notes', {
      afterPage: ({ pages }) => {
        if (pages === 1) for (const id of NOTES.slice(500)) s.world.deleteRow('notes', id);
      },
    });
    expect(d.pages).toBe(2);
    expect(d.log).toHaveLength(500);
  });

  it('files: a tail that goes with the last row read is cursor_expired', async () => {
    const files = (pipedriveFake.files ?? []).map(({ id }) => id);
    const answer = await s.tryAll('files', undefined, () => {
      for (const id of files.slice(99)) s.world.deleteRow('files', id);
    });
    expect(answer).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it('more that is announced without a row, or without moving on, is bad_answer', async () => {
    const fields = await s.fields('notes');
    s.fault = faults.edit(pipedriveFake, { next: '500', noRows: true });
    const open = await s.open();
    const nothing = await s.page(open, { object: 'notes', fields });
    expect(nothing).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = null;
    const first = await s.goodPage(open, { object: 'notes', fields });
    s.fault = faults.edit(pipedriveFake, { next: '500' });
    const same = await s.page(open, { object: 'notes', fields, cursor: first.page.cursor });
    expect(same).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('the fields of leads over two pages, checked the same way', async () => {
    const base = { name: 'X', field_type: 'varchar', edit_flag: false };
    const defs = Array.from({ length: 700 }, (_, n) => ({ ...base, key: `f${n}` }));
    s.fault = (req: RecordedRequest, real) => {
      if (req.path !== `${V1}/leadFields`) return real();
      const start = Number(req.query.start);
      const data = defs.slice(start, start + 500);
      const more = start + data.length < defs.length;
      const additional_data = { start, limit: 500, more_items_in_collection: more };
      const body = JSON.stringify({ success: true, data, additional_data });
      return { status: 200, headers: { 'content-type': 'application/json' }, body };
    };
    const pages = await s.all('fields', 'leads');
    const keys = pages.flatMap((p) => p.items.map((f) => f.key)).filter((k) => /^f\d+$/.test(k));
    expect(keys).toEqual(defs.map(({ key }) => key));
    const moved = await s.tryAll('fields', 'leads', () => defs.splice(0, 1));
    expect(moved).toEqual({ ok: false, code: 'cursor_expired' });
  });
});

describe('cursors', () => {
  it('a used cursor the vendor refuses with 400 is cursor_expired, a first page is not (V1)', async () => {
    const first = await page('persons');
    if (!first.ok) throw new Error(first.code);
    s.world.expireCursors();
    const { cursor } = first.value.page;
    expect(await page('persons', { cursor })).toEqual({ ok: false, code: 'cursor_expired' });
    const fields = await s.fields('persons');
    s.fault = faults.status(400);
    const open = await s.open();
    const anew = await s.page(open, { object: 'persons', fields });
    expect(anew).toEqual({ ok: false, code: 'refused' });
  });

  it.each(['persons', 'notes', 'leads'])(
    '%s: 403 in the middle is rate_limited, waits, and the read is whole',
    async (object) => {
      const d = await read(object, {
        afterPage: ({ pages }) => {
          if (pages === 1) s.once = { fault: faults.status(403) };
        },
      });
      expect(d.refusals.map(({ code }) => code)).toEqual(['rate_limited']);
      expect(d.rows.size).toBe(fakeOf(object).rows.length);
    },
  );

  const ROWS: [string, Json][] = [
    ['persons', null],
    ['persons', 1],
    ['persons', []],
    ['persons', {}],
    ['persons', { part: '../../admin' }],
    ['persons', { part: 'deals' }],
    ['persons', { part: 'constructor' }],
    ['persons', { part: 'persons', at: 'https://foreign.example.test/x?y=1' }],
    ['persons', { part: 'persons', at: 'x\r\nx-sent-by: attacker' }],
    ['persons', { part: 'persons', at: '{{secret:token}}' }],
    ['persons', { part: 'persons', at: 'x'.repeat(2_049) }],
    ['persons', { part: 'persons', at: 'abc=', path: '/api/v1/users' }],
    ['persons', { part: 'persons', start: 5, last: '5' }],
    ['deals', { part: 'deal_products' }],
    ['leads', { part: 'notes' }],
    ['leads', { part: 'leads', start: 5 }],
    ['leads', { part: 'leads', last: 'x' }],
    ['leads', { part: 'leads', start: 0, last: 'x' }],
    ['leads', { part: 'leads', start: -1, last: 'x' }],
    ['leads', { part: 'leads', start: 1.5, last: 'x' }],
    ['leads', { part: 'leads', start: '5', last: 'x' }],
    ['leads', { part: 'leads', start: 5, last: '' }],
    ['notes', { part: 'notes', start: 1_000_000_001, last: 'x' }],
    ['deal_products', { part: 'deals', ids: [] }],
    ['deal_products', { part: 'deals', ids: ['201/../../admin'] }],
    ['deal_products', { part: 'deals', ids: [201] }],
    ['deal_products', { part: 'deals', ids: Array.from({ length: 101 }, () => '201') }],
    ['deal_products', { part: 'deals', line: 'abc=' }],
    ['deal_products', { part: 'deal_products', ids: ['201'] }],
  ];
  it('of rows: whatever was not written here is cursor_expired, before any request', async () => {
    const saved = new Map<string, SourceField[]>();
    for (const [object] of ROWS) saved.set(object, saved.get(object) ?? (await s.fields(object)));
    const open = await s.open();
    const from = s.handed.length;
    for (const [object, place] of ROWS) {
      const cursor = JSON.stringify(place);
      const answer = await s.page(open, { object, fields: saved.get(object) ?? [], cursor });
      expect([object, cursor, answer]).toEqual([
        object,
        cursor,
        { ok: false, code: 'cursor_expired' },
      ]);
    }
    expect(s.handed).toHaveLength(from);
  });

  it('of the other lists too', async () => {
    const tried: [Parameters<typeof ask>[0], Json, string?][] = [
      ['fields', { part: 'standard' }, 'deals'],
      ['fields', { part: 'labels' }, 'deals'],
      ['fields', { part: 'standard', at: '../x y' }, 'deals'],
      ['fields', { part: 'standard', at: 'abc=' }, 'leads'],
      ['fields', { part: 'labels', object: 'users' }, 'leads'],
      ['pipelines', {}],
      ['pipelines', { gave: false }],
      ['pipelines', { gave: false, left: [] }],
      ['pipelines', { gave: false, left: [['1/../../users', 'x']] }],
      ['pipelines', { gave: false, left: [['1']] }],
      ['users', { after: '1' }],
      ['users', { start: 1 }],
      ['files', { start: 5 }],
      ['files', { start: 0, last: 'x' }],
      ['files', { start: 5, last: 'x', path: '/files/1/download' }],
    ];
    const from = s.handed.length;
    for (const [what, place, object] of tried) {
      const cursor = JSON.stringify(place);
      const answer = await ask(what, cursor, object);
      expect([what, cursor, answer]).toEqual([what, cursor, { ok: false, code: 'cursor_expired' }]);
    }
    expect(s.handed).toHaveLength(from);
  });

  it('an object that is not in the list is not_found, whatever its name', async () => {
    for (const object of ['users', 'archived_deals', 'constructor', '__proto__', 'Deals', '']) {
      expect(await ask('fields', null, object)).toEqual({ ok: false, code: 'not_found' });
      const answer = await s.page(await s.open(), { object, fields: [] });
      expect(answer).toEqual({ ok: false, code: 'not_found' });
    }
    expect(s.handed).toEqual([]);
  });
});

describe('rate headers (V11)', () => {
  const little: Fault = async (_req, real) => {
    const answer = await real();
    if ('hang' in answer) return answer;
    return {
      ...answer,
      headers: { ...answer.headers, 'x-ratelimit-remaining': '1', 'x-ratelimit-reset': '7' },
    };
  };

  it.each(pipedriveFake.objects.map(({ key }) => key))(
    '%s: the page has its rows and the wait beside them',
    async (object) => {
      const plain = await page(object);
      s.fault = little;
      const slow = await page(object);
      if (!plain.ok || !slow.ok) throw new Error('no page');
      expect(plain.value.page).not.toHaveProperty('waitMs');
      expect(slow.value.page).toEqual({ ...plain.value.page, waitMs: 7_000 });
    },
  );

  it('the read waits that long between two pages, and is whole', async () => {
    const fields = await s.fields('persons');
    s.fault = little;
    const times: number[] = [];
    const d = await read('persons', {
      fields,
      afterPage: () => {
        times.push(s.clock.now().getTime());
      },
    });
    expect(d.rows.size).toBe(1_120);
    expect(d.refusals).toEqual([]);
    const gaps = times.slice(1).map((at, i) => at - (times[i] ?? at));
    expect(gaps).toHaveLength(2);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(7_000);
  });
});
