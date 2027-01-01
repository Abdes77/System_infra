// What a staged row becomes (TIMPSS03; docs/design/part-40-core.md C8, C10 to C14 and 5.4 "prepareRow";
// autobuild/SPEC.md Q40.130 to Q40.132): each value to the cell T06C reads and back through T06C's own
// `readRow`, each code of a value or a row that is not imported, empty cells, the keys of rows, the hash
// and the outcome. Against a real database and record store; the types are of this file alone.
import { createHash } from 'node:crypto';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan, PlanField, PlanObject, Transform } from '@erp/intake';
import { OWN_RECORDS } from '@erp/permissions';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { invoiceSchema } from '../../../records/test/documents/support.ts';
import {
  bytesOfCells,
  contentHash,
  hashOfRow,
  type IntakeRow,
  linkedOf,
  loadRows,
  markDuplicates,
  outcomeOf,
  type PreparedRow,
  prepareRow,
  type RowContext,
  rowContext,
  writeKeys,
} from '../../src/intake/rows.ts';
import {
  fieldKeys,
  IMPORT_MAX_BYTES,
  readHeader,
  readRow,
} from '../../src/procedures/csv-import.ts';
import { seedTenant } from '../../src/testing.ts';
import { countStatements } from '../support/statements.ts';
import { inChange, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// ---------- the workspace ----------

const [FIRM, THING, OTHER] = [newId(), newId(), newId()];
const typeOf = (id: string, key: string, fields: Partial<FieldDef>[]): RecordTypeDef => ({
  id,
  key,
  storage: 'json',
  fields: fields.map((field) => ({ id: newId(), type: 'text', ...field }) as FieldDef),
});
const options = [{ id: 'won' }, { id: 'lost' }, { id: 'open' }];
const schema: SchemaView = {
  types: [
    typeOf(FIRM, 'firm', [
      { key: 'name' },
      { key: 'parent', type: 'reference', targetTypeId: FIRM },
    ]),
    typeOf(THING, 'thing', [
      { key: 'name' },
      { key: 'note', type: 'longText' },
      { key: 'mail', type: 'email' },
      { key: 'web', type: 'url' },
      { key: 'tel', type: 'phone' },
      { key: 'size', type: 'number' },
      { key: 'price', type: 'money' },
      { key: 'day', type: 'date' },
      { key: 'moment', type: 'dateTime' },
      { key: 'paid', type: 'boolean' },
      { key: 'stage', type: 'choice', options },
      { key: 'tags', type: 'multiChoice', options },
      { key: 'firm', type: 'reference', targetTypeId: FIRM },
      { key: 'payer', type: 'reference', targetTypeId: FIRM },
      { key: 'parent', type: 'reference', targetTypeId: THING },
      { key: 'seller', type: 'user' },
      { key: 'vip', type: 'boolean', defaultValue: { formula: 'FALSE' } },
      { key: 'score', type: 'number', defaultValue: { formula: '0' } },
      { key: 'fee', type: 'money', defaultValue: { formula: 'BLANK' } },
    ]),
    typeOf(OTHER, 'other', [{ key: 'name' }]),
  ],
};
const thing = schema.types[1] as RecordTypeDef;
const NAME = schema.types[0]?.fields[0]?.id as string;
const idOf = (key: string) => thing.fields.find((f) => f.key === key)?.id as string;

const yes = { allow: true } as const;
const no = { allow: false } as const;
const ALL: TypePolicy = {
  read: yes,
  create: yes,
  update: yes,
  delete: yes,
  hidden: [],
  readonly: [],
};
const policyWith = (over: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
  types: Object.fromEntries([FIRM, THING, OTHER].map((id) => [id, { ...ALL, ...over[id] }])),
});

interface Home {
  tenantId: string;
  db: TenantDb;
  users: Record<string, string>;
}
let home: Home;
let far: Home;
const SELLER = `seller.${newId()}@example.test`;
const homeOf = async (users: string[]): Promise<Home> => {
  const subdomain = `rows${newId().replaceAll('-', '').slice(-12)}`;
  const seeded = await seedTenant({ subdomain, plan: 'standard', users });
  return { tenantId: seeded.tenantId, db: getTenantDb(seeded.tenantId), users: seeded.users };
};
beforeAll(async () => {
  home = await homeOf([`owner.${newId()}@example.test`, SELLER]);
  far = await homeOf([`far.${newId()}@example.test`]);
}, 120_000);

const storeOf = (policy = policyWith(), at = home, userId = newId()): RecordStore =>
  createRecordStore({
    db: at.db,
    schema,
    policy,
    actor: { userId, staffId: null, requestId: 'rows-test' },
  });

// ---------- plans and staged tables ----------

const TEXT: Transform = { kind: 'text' };
const field = (
  to: string | PlanField['to'],
  from: string | PlanField['from'],
  transform: Transform = TEXT,
  onError: PlanField['onError'] = 'skip_value',
): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: typeof from === 'string' ? { column: from } : from,
  transform,
  onError,
});
const object = (
  source: string,
  target: string | PlanObject['target'],
  fields: PlanField[],
  sourceId: string | null = 'Id',
): PlanObject => ({
  source,
  target: typeof target === 'string' ? { typeKey: target } : target,
  ...(sourceId !== null && { sourceId }),
  match: { by: 'link' },
  fields,
});
const reference = (to: string, column?: string): Transform => ({
  kind: 'reference',
  object: to,
  by: column === undefined ? 'sourceId' : { column },
});
const MONEY: Transform = { kind: 'money', decimal: '.', currency: { fixed: 'SEK' } };

type Cells = (string | null)[];
type Staged = Record<string, { columns: string[]; rows: Cells[]; readIds?: string[] }>;

/** A project with these tables, as a collect leaves them. */
async function stage(
  tables: Staged,
  { at = home, id = newId(), kind = 'files' }: { at?: Home; id?: string; kind?: string } = {},
): Promise<string> {
  await sql(
    at,
    `insert into tenant.intake_projects (tenant_id, id, name, owner_user_id, source_kind)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, $4)`,
    [id, newId(), kind],
  );
  for (const [i, [key, { columns, rows, readIds }]] of Object.entries(tables).entries()) {
    await sql(
      at,
      `insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', 0, '[]', 'ready')`,
      [id, i + 1, key, JSON.stringify(columns)],
    );
    await sql(
      at,
      `insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells, read_id)
       select $1::uuid, $2::uuid, $3::int, r.n, r.cells, ($5::text[])[r.n]
         from jsonb_array_elements($4::jsonb) with ordinality as r(cells, n)`,
      [id, i + 1, JSON.stringify(rows), readIds ?? null],
    );
  }
  return id;
}

/** What the check decided for a row, or the load made of it. */
const decide = (
  projectId: string,
  objectNo: number,
  rowNo: number,
  set: { outcome?: string; reason?: string; result?: string; recordId?: string },
  at = home,
) =>
  sql(
    at,
    `update tenant.intake_rows set outcome = $5, reason = $6, result = $7, record_id = $8::uuid
      where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int and row_no = $4::int`,
    [
      projectId,
      objectNo,
      rowNo,
      set.outcome ?? 'create',
      set.reason ?? null,
      set.result ?? null,
      set.recordId ?? null,
    ],
  );
const link = (
  projectId: string,
  source: string,
  key: string,
  typeId: string,
  recordId: string,
  { at = home, version = 1, hash = null as string | null } = {},
) =>
  sql(
    at,
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, content_hash, run_id)
     values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::uuid, $7::int, $8, $6::uuid)`,
    [projectId, source, key, typeId, recordId, version, hash],
  );

interface Opened {
  ctx: RowContext;
  plan: IntakePlan;
  projectId: string;
}
interface Rights {
  policy?: AccessPolicy;
  options?: RowContext['options'];
  schema?: SchemaView;
  store?: Pick<RecordStore, 'getMany'>;
  members?: RowContext['listMembers'];
}
/** The project prepared with the rights given; its rows have their keys once `keyed` ran. */
async function open(
  projectId: string,
  objects: PlanObject[],
  { policy = policyWith(), options: opts = {}, store, members, ...more }: Rights = {},
): Promise<Opened> {
  const plan: IntakePlan = { version: 1, objects };
  const ctx = await rowContext({
    db: home.db,
    projectId,
    plan,
    options: opts,
    access: { store: store ?? storeOf(policy), schema: more.schema ?? schema, policy },
    ...(members && { members }),
  });
  return { ctx, plan, projectId };
}
/** Both phases of keys for every table, in pages of `limit`; what the pages counted. */
async function keyed({ ctx, plan }: Opened, limit = 1_000) {
  const counts = { identical: 0, marked: 0 };
  for (const o of plan.objects) {
    for (let after: number | null = 0; after !== null; ) {
      const from: number = after;
      const done = await inChange(home, (tx) => writeKeys(tx, ctx, o, { after: from, limit }));
      counts.identical += done.identical;
      after = done.last;
    }
    for (let after: number | null = 0; after !== null; ) {
      const from: number = after;
      const done = await inChange(home, (tx) => markDuplicates(tx, ctx, o, { after: from, limit }));
      counts.marked += done.marked;
      after = done.last;
    }
  }
  return counts;
}
const rowsOf = (projectId: string, objectNo: number) =>
  sql<IntakeRow & { outcome: string | null; reason: string | null }>(
    home,
    `select row_no as "rowNo", source_key as "sourceKey", cells, outcome, reason from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int order by row_no`,
    [projectId, objectNo],
  );
/** The rows of a table of the plan, loaded; `prepare` counts them from 1. */
async function loaded(opened: Opened, source: string) {
  const at = opened.plan.objects.findIndex((o) => o.source === source);
  const o = opened.plan.objects[at] as PlanObject;
  const rows = await rowsOf(opened.projectId, at + 1);
  await loadRows(opened.ctx, o, rows);
  const row = (n: number) => rows[n - 1] as IntakeRow;
  const prepare = (n: number, pass: 1 | 2 = 1, action: 'create' | 'update' = 'create') =>
    prepareRow(opened.ctx, o, row(n), pass, action);
  return {
    rows,
    prepare,
    linked: (n: number) => linkedOf(opened.ctx, o, row(n)),
    hash: (n: number) => hashOfRow(opened.ctx, o, row(n)),
  };
}

/** One table of things: `fields` read its columns, `rows` are its rows. */
async function things(
  columns: string[],
  rows: Cells[],
  fields: PlanField[],
  rights: Rights = {},
): Promise<Awaited<ReturnType<typeof loaded>>> {
  const id = await stage({ Things: { columns: ['Id', ...columns], rows } });
  const opened = await open(id, [object('Things', 'thing', fields)], rights);
  await keyed(opened);
  return loaded(opened, 'Things');
}

/** The values T06C reads of the cells, by the key of the field. */
function readBack({ cells }: PreparedRow, type = thing): Record<string, unknown> {
  const header = Object.keys(cells);
  const { columns, errors } = readHeader(type, ALL, header);
  expect(errors).toEqual([]);
  const row = readRow(
    columns,
    header.map((h) => cells[h] as string),
    fieldKeys(type),
  );
  expect(row.errors).toEqual([]);
  const keys = fieldKeys(type);
  return Object.fromEntries(Object.entries(row.values).map(([id, v]) => [keys.get(id), v]));
}
const codes = ({ issues }: PreparedRow) => issues.map(({ field: f, code }) => `${f} ${code}`);

// ---------- the cells ----------

describe('the cells', () => {
  it('gives every kind of value as the cell T06C reads back as that value', async () => {
    const map = { Won: { optionId: 'won' }, Lost: { optionId: 'lost' } };
    const cases: [key: string, Transform, cell: string, Record<string, string>, value: unknown][] =
      [
        ['name', TEXT, ' Ada ', { name: 'Ada' }, 'Ada'],
        ['name', { kind: 'name_part', part: 'last' }, 'Ada Byron', { name: 'Byron' }, 'Byron'],
        ['name', TEXT, '=1+1', { name: "'=1+1" }, '=1+1'],
        ['name', TEXT, "'=1+1", { name: "''=1+1" }, "'=1+1"],
        ['name', TEXT, '+46 8', { name: "'+46 8" }, '+46 8'],
        ['name', TEXT, '\uff1d1', { name: "'\uff1d1" }, '\uff1d1'],
        ['name', TEXT, "\u200b'=1", { name: "\u200b''=1" }, "\u200b'=1"],
        ['note', TEXT, 'one\n-two;@x', { note: "one\n'-two;'@x" }, 'one\n-two;@x'],
        [
          'mail',
          { kind: 'email' },
          'Ada@Example.test',
          { mail: 'ada@example.test' },
          'ada@example.test',
        ],
        [
          'web',
          { kind: 'url' },
          'example.com/a',
          { web: 'https://example.com/a' },
          'https://example.com/a',
        ],
        ['tel', { kind: 'phone' }, '08-12 34 56', { tel: "'+468123456" }, '+468123456'],
        [
          'size',
          { kind: 'number', decimal: ',', thousands: ' ' },
          '-1 234,50',
          { size: '-1234.5' },
          -1234.5,
        ],
        ['size', { kind: 'number', decimal: '.' }, '0.00000015', { size: '0.00000015' }, 1.5e-7],
        ['size', { kind: 'number', decimal: '.' }, '-0.0000001', { size: '-0.0000001' }, -1e-7],
        ['size', { kind: 'number', decimal: '.' }, '0', { size: '0' }, 0],
        [
          'price',
          MONEY,
          '-10.5',
          { price: '-1050', price_currency: 'SEK' },
          { amount: -1050, currency: 'SEK' },
        ],
        [
          'day',
          { kind: 'date', format: 'dd/MM/yyyy' },
          '24/12/2026',
          { day: '2026-12-24' },
          '2026-12-24',
        ],
        [
          'moment',
          { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: 'Europe/Stockholm' },
          '2026-07-01 12:00',
          { moment: '2026-07-01T10:00:00.000Z' },
          '2026-07-01T10:00:00.000Z',
        ],
        [
          'paid',
          { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] },
          'Ja',
          { paid: 'true' },
          true,
        ],
        [
          'paid',
          { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] },
          'nej',
          { paid: 'false' },
          false,
        ],
        ['stage', { kind: 'choice', map, other: 'error' }, 'Won', { stage: 'won' }, 'won'],
        [
          'tags',
          { kind: 'multiChoice', separator: ',', map, other: 'error' },
          'Lost, Won',
          { tags: 'lost|won' },
          ['lost', 'won'],
        ],
        [
          'seller',
          { kind: 'user', by: 'email' },
          SELLER.toUpperCase(),
          { seller: home.users[SELLER] as string },
          home.users[SELLER],
        ],
      ];
    for (const [key, transform, cell, cells, value] of cases) {
      const { prepare } = await things(['C'], [['1', cell]], [field(key, 'C', transform)], {
        options: { defaultCountry: 'SE' },
      });
      for (const action of ['create', 'update'] as const) {
        const prepared = prepare(1, 1, action);
        expect(prepared, `${key} ${cell}`).toEqual({
          cells,
          leftOut: [],
          issues: [],
          dropped: [],
          clears: [],
        });
        expect(readBack(prepared), `${key} ${cell}`).toEqual({ [key]: value });
      }
    }
    // Every kind of `Transform` but `reference`, which has tests of its own.
    const kinds =
      'boolean choice date dateTime email money multiChoice name_part number phone text url user';
    expect([...new Set(cases.map(([, { kind }]) => kind))].sort()).toEqual(kinds.split(' '));
  });

  it('keeps the currency the plan or the source names, never a converted amount', async () => {
    const of = (currency: { fixed: string } | { column: string }): Transform => ({
      kind: 'money',
      decimal: '.',
      currency,
    });
    const { prepare } = await things(
      ['A', 'Cur'],
      [['1', '10.50', 'JPY']],
      [field('price', 'A', of({ fixed: 'USD' })), field('fee', 'A', of({ column: 'Cur' }))],
      { options: { defaultCurrency: 'SEK' } },
    );
    expect(prepare(1).cells).toEqual({
      price: '1050',
      price_currency: 'USD',
      fee: '11',
      fee_currency: 'JPY',
    });
    expect(readBack(prepare(1))).toEqual({
      price: { amount: 1050, currency: 'USD' },
      fee: { amount: 11, currency: 'JPY' },
    });
  });

  it('names what a value is dropped for, in the plan and in the workspace, and never the value', async () => {
    const map = { Won: { optionId: 'won' }, Gone: { optionId: 'gone' }, New: { newOption: 'New' } };
    const choice: Transform = { kind: 'choice', map, other: 'error' };
    const tags: Transform = { kind: 'multiChoice', separator: ',', map, other: 'error' };
    const user = (by: 'email' | 'sourceId'): Transform => ({ kind: 'user', by });
    const cases: [key: string, Transform, cell: string, code: string][] = [
      ['mail', { kind: 'email' }, 'secret', 'invalid_email'],
      ['size', { kind: 'number', decimal: '.' }, 'secret', 'invalid_number'],
      ['price', MONEY, 'secret', 'invalid_money'],
      ['stage', choice, 'secret', 'unknown_option'],
      ['stage', choice, 'Gone', 'unknown_option'],
      ['stage', choice, 'New', 'needs_option'],
      ['tags', tags, 'Won,Gone', 'unknown_option'],
      ['tags', tags, 'Won,New', 'needs_option'],
      ['seller', user('email'), 'secret@example.test', 'unknown_person'],
      ['seller', user('sourceId'), 'secret', 'unknown_person'],
    ];
    for (const [key, transform, cell, code] of cases) {
      const columns = key === 'price' ? ['price', 'price_currency'] : [key];
      const issues = [{ field: key, column: 'C', code }];
      const lost = await things(['C'], [['1', cell]], [field(key, 'C', transform)]);
      expect(lost.prepare(1), code).toEqual({
        cells: Object.fromEntries(columns.map((column) => [column, ''])),
        leftOut: [],
        issues,
        dropped: columns,
        clears: [],
      });
      const row = await things(['C'], [['1', cell]], [field(key, 'C', transform, 'skip_row')]);
      expect(row.prepare(1), code).toEqual({
        cells: {},
        leftOut: [],
        issues,
        dropped: columns,
        clears: [],
        skip: code,
      });
    }
  });

  it('asks for the members again after an error, rather than know nobody', async () => {
    const id = await stage({ T: { columns: ['Id', 'Who'], rows: [['1', SELLER]] } });
    const members = vi
      .fn<RowContext['listMembers']>()
      .mockRejectedValueOnce(new Error('no answer'))
      .mockResolvedValue([{ userId: 'seller', email: SELLER }]);
    const plan = [object('T', 'thing', [field('seller', 'Who', { kind: 'user', by: 'email' })])];
    const opened = await open(id, plan, { members });
    await keyed(opened);
    await expect(loaded(opened, 'T')).rejects.toThrow('no answer');
    expect((await loaded(opened, 'T')).prepare(1).cells).toEqual({ seller: 'seller' });
    await loaded(opened, 'T');
    expect(members).toHaveBeenCalledTimes(2);
  });

  it('skips a row for the first field that says so, not for a value that is only dropped', async () => {
    const { prepare } = await things(
      ['A', 'B'],
      [['1', 'x', 'y']],
      [
        field('mail', 'A', { kind: 'email' }),
        field('size', 'B', { kind: 'number', decimal: '.' }, 'skip_row'),
        field(
          'day',
          { columns: ['A', 'B'], join: ' ' },
          { kind: 'date', format: 'yyyy' },
          'skip_row',
        ),
      ],
    );
    expect(prepare(1)).toMatchObject({
      skip: 'invalid_number',
      issues: [
        { field: 'mail', column: 'A', code: 'invalid_email' },
        { field: 'size', column: 'B', code: 'invalid_number' },
        // Of a field of several columns none is named.
        { field: 'day', code: 'invalid_date' },
      ],
    });
    expect(prepare(1).issues[2]).not.toHaveProperty('column');
  });

  it('keeps 20 issues and names every dropped column', async () => {
    const many = Array.from({ length: 25 }, (_, i) => `n${String(i).padStart(2, '0')}`);
    const wide: SchemaView = {
      types: [
        typeOf(
          THING,
          'thing',
          many.map((key) => ({ key, type: 'number' as const })),
        ),
      ],
    };
    const { prepare } = await things(
      ['A'],
      [['1', 'x']],
      many.toReversed().map((key) => field(key, 'A', { kind: 'number', decimal: '.' })),
      { schema: wide },
    );
    expect(prepare(1).issues).toHaveLength(20);
    expect(prepare(1).dropped).toEqual(many);
  });

  it('keeps the owner for the link, and leaves out what the workspace lacks or the person may not write', async () => {
    const policy = policyWith({ [THING]: { readonly: [idOf('note')], hidden: [idOf('web')] } });
    const user: Transform = { kind: 'user', by: 'email' };
    const { prepare } = await things(
      ['A', 'Owner'],
      [
        ['1', 'x', 'nobody@example.test'],
        ['2', null, null],
      ],
      [
        field('name', 'A'),
        field({ system: 'ownerId' }, 'Owner', user, 'skip_row'),
        field({ newField: { key: 'x_new', type: 'text', label: 'New' } }, 'A'),
        field('note', 'A'),
        field('web', 'A'),
      ],
      { policy },
    );
    expect(prepare(1)).toEqual({
      cells: { name: 'x' },
      leftOut: [],
      issues: [
        { field: 'ownerId', column: 'Owner', code: 'owner_kept_for_later' },
        { field: 'note', column: 'A', code: 'field_not_writable' },
        { field: 'web', column: 'A', code: 'field_not_writable' },
      ],
      dropped: [],
      clears: [],
    });
    expect(prepare(2).issues).toEqual([]);
  });

  it('skips a row of a type the workspace lacks, or the person may not import', async () => {
    const id = await stage({ T: { columns: ['Id'], rows: [['1']] } });
    const asNew = await open(id, [object('T', { newType: { key: 'x_t', label: 'T' } }, [])]);
    await keyed(asNew);
    expect((await loaded(asNew, 'T')).prepare(1).skip).toBe('needs_new');
    const policy = policyWith({ [OTHER]: { create: no, update: no } });
    const refused = await open(id, [object('T', 'other', [])], { policy });
    expect((await loaded(refused, 'T')).prepare(1).skip).toBe('forbidden');
  });

  it('skips a row no import could hold, counted in bytes', async () => {
    // Two bytes a letter: as many letters as would fit one by one.
    const fits = 'å'.repeat(IMPORT_MAX_BYTES / 2);
    const { prepare } = await things(
      ['A'],
      [
        ['1', fits],
        ['2', `${fits}x`],
      ],
      [field('note', 'A')],
    );
    expect(bytesOfCells(prepare(1))).toBe(IMPORT_MAX_BYTES);
    expect(prepare(1).skip).toBeUndefined();
    expect(prepare(2)).toEqual({
      cells: {},
      leftOut: [],
      issues: [],
      dropped: [],
      clears: [],
      skip: 'row_too_large',
    });
  });
});

// ---------- empty cells (C10) ----------

describe('an empty cell', () => {
  const fields = [
    field('name', 'Name'),
    field('price', 'Price', MONEY),
    field('vip', 'Vip', { kind: 'boolean', trueValues: ['yes'], falseValues: ['no'] }),
    field('score', 'Score', { kind: 'number', decimal: '.' }),
    field('fee', 'Fee', MONEY),
  ];
  const columns = ['Name', 'Price', 'Vip', 'Score', 'Fee'];
  const WITH_DEFAULT = ['fee', 'fee_currency', 'score', 'vip'];
  const EMPTY = { name: '', price: '', price_currency: '' };

  it('of a new record leaves out the column of a field with a default, blank and dropped alike', async () => {
    const { prepare } = await things(
      columns,
      [
        ['1', null, null, null, null, null],
        ['2', ' ', '\t', '  ', ' ', ' '],
        ['3'],
        ['4', '', 'x', 'x', 'x', 'x'],
      ],
      fields,
    );
    for (const n of [1, 2, 3]) {
      const empty = { cells: EMPTY, leftOut: WITH_DEFAULT, issues: [], dropped: [], clears: [] };
      expect(prepare(n), `row ${n}`).toEqual(empty);
    }
    expect(prepare(4)).toMatchObject({
      cells: EMPTY,
      leftOut: WITH_DEFAULT,
      dropped: ['fee', 'fee_currency', 'price', 'price_currency', 'score', 'vip'],
      clears: [],
    });
    expect(codes(prepare(4))).toEqual([
      'price invalid_money',
      'vip invalid_boolean',
      'score invalid_number',
      'fee invalid_money',
    ]);
  });

  it('gives a new record its default, also `false` and 0', async () => {
    const { prepare } = await things(columns, [['1', 'Ada']], fields);
    const store = storeOf();
    const stored = async (cells: Record<string, string>) => {
      const { columns: read } = readHeader(thing, ALL, Object.keys(cells));
      const { values } = readRow(read, Object.values(cells), fieldKeys(thing));
      const { id } = await store.create(THING, { values });
      const found = (await store.getMany(THING, [id]))[0]?.values ?? {};
      return [found[idOf('vip')], found[idOf('score')]];
    };
    const { cells } = prepare(1);
    expect(await stored(cells)).toEqual([false, 0]);
    // The control: the empty column would have taken the default away.
    expect(await stored({ ...cells, vip: '', score: '' })).toEqual([undefined, undefined]);
  });

  it('asks whether the field has a default, not whether that is true', async () => {
    const plain = { ...schema, types: [{ ...thing, fields: [...thing.fields] }] };
    const type = plain.types[0] as RecordTypeDef;
    for (const [key, value] of [
      ['name', ''],
      ['vip', false],
      ['score', 0],
    ] as const) {
      const at = type.fields.findIndex((f) => f.key === key);
      type.fields[at] = { ...(type.fields[at] as FieldDef), defaultValue: value as never };
    }
    const { prepare } = await things(columns, [['1']], fields, { schema: plain });
    expect(prepare(1).leftOut).toEqual(['fee', 'fee_currency', 'name', 'score', 'vip']);
  });

  it('of an update empties the field and says so; a dropped value keeps it', async () => {
    const { prepare } = await things(
      columns,
      [
        ['1', ' ', null, null, '', ''],
        ['2', 'Ada', 'x', 'x', 'x', 'x'],
      ],
      fields,
    );
    const every = { ...EMPTY, vip: '', score: '', fee: '', fee_currency: '' };
    expect(prepare(1, 1, 'update')).toEqual({
      cells: every,
      leftOut: [],
      issues: [],
      dropped: [],
      clears: ['name', 'price', 'vip', 'score', 'fee'],
    });
    expect(readBack(prepare(1, 1, 'update'))).toEqual({
      name: null,
      price: null,
      vip: null,
      score: null,
      fee: null,
    });
    const lost = ['fee', 'fee_currency', 'price', 'price_currency', 'score', 'vip'];
    expect(prepare(2, 1, 'update')).toMatchObject({
      cells: { name: 'Ada' },
      leftOut: lost,
      dropped: lost,
      clears: [],
    });
  });

  it('of an update keeps a field with a default while the link has no hash, and only then', async () => {
    const id = await stage({ Things: { columns: ['Id', ...columns], rows: [['1'], ['2']] } });
    const table = object('Things', 'thing', fields);
    await keyed(await open(id, [table]));
    const store = storeOf();
    for (const [n, hash] of [null, 'of the file before'].entries()) {
      const record = await store.create(THING, { values: {} });
      await link(id, 'Things', `i:${n + 1}`, THING, record.id, { hash });
    }
    const { prepare } = await loaded(await open(id, [table]), 'Things');
    expect(prepare(1, 1, 'update')).toEqual({
      ...{ cells: EMPTY, leftOut: WITH_DEFAULT, issues: [], dropped: [] },
      clears: ['name', 'price'],
    });
    expect(prepare(2, 1, 'update')).toMatchObject({
      leftOut: [],
      clears: ['name', 'price', 'vip', 'score', 'fee'],
    });
  });
});

// ---------- the key of a row (C12) ----------

describe('the key of a row', () => {
  const plain = (sourceId: string | null = 'Id') =>
    object('T', 'other', [field('name', 'Name')], sourceId);

  it('is its id at the source, or the hash of a long one; of a row without one, its content', async () => {
    const id = await stage({
      T: {
        columns: ['Id', 'Name'],
        rows: [
          [' A 1 ', 'a'],
          ['x'.repeat(200), 'b'],
          ['x'.repeat(201), 'c'],
          [' ', 'd'],
          [null, 'd'],
        ],
      },
    });
    const opened = await open(id, [plain()]);
    await keyed(opened);
    const keys = (await rowsOf(id, 1)).map((row) => row.sourceKey);
    expect(keys[0]).toBe('i:A 1');
    expect(keys[1]).toBe(`i:${'x'.repeat(200)}`);
    expect(keys[2]).toMatch(/^s:[0-9a-f]{64}$/);
    expect(keys[3]).toMatch(/^h:[0-9a-f]{64}:1$/);
    // A blank id is no id, but the raw cells of the two rows differ.
    expect(keys[4]).toMatch(/^h:[0-9a-f]{64}:1$/);
    expect(keys[4]).not.toBe(keys[3]);
  });

  it('counts equal rows through all pages, the same at every try, whatever the page', async () => {
    const rows: Cells[] = [
      ['a', 'b'],
      ['c', null],
      ['a', 'b'],
      ['c'],
      ['a', 'b'],
      ['c', ''],
      ['a', 'c'],
      ...Array.from({ length: 12 }, () => ['a', 'b']),
    ];
    const seen: string[][] = [];
    for (const limit of [1, 2, 4, 1_000]) {
      const id = await stage({ T: { columns: ['Id', 'Name'], rows } });
      const opened = await open(id, [plain(null)]);
      expect(await keyed(opened, limit)).toEqual({ identical: 16, marked: 0 });
      seen.push((await rowsOf(id, 1)).map((row) => row.sourceKey));
      // The same pages once more, as after a slice that was cut off.
      expect(await keyed(opened, limit)).toEqual({ identical: 16, marked: 0 });
      expect((await rowsOf(id, 1)).map((row) => row.sourceKey)).toEqual(seen[0]);
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(new Set(seen[0]).size).toBe(rows.length);
    const counts = seen[0]?.map((key) => Number(key.split(':')[2]));
    expect(counts).toEqual([1, 1, 2, 2, 3, 3, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  it('is the id of the vendor for a connected source', async () => {
    const id = await stage(
      { T: { columns: ['Id', 'Name'], rows: [['9', 'a']], readIds: ['i:vendor'] } },
      { kind: 'connector' },
    );
    const opened = await open(id, [plain()]);
    await keyed(opened);
    expect((await rowsOf(id, 1))[0]?.sourceKey).toBe('i:vendor');
  });

  it('keeps the last row of an id, in every page, and skips the others', async () => {
    const rows = ['1', '2', '1', '3', '1', '2'].map((key, i) => [key, `row ${i + 1}`]);
    for (const limit of [1, 2, 1_000]) {
      const id = await stage({ T: { columns: ['Id', 'Name'], rows } });
      const opened = await open(id, [plain()]);
      expect(await keyed(opened, limit)).toEqual({ identical: 0, marked: 3 });
      const { rows: now, prepare } = await loaded(opened, 'T');
      const reasons = now.map((row) => row.reason);
      const lost = 'duplicate_source_id';
      expect(reasons).toEqual([lost, lost, lost, null, null, null]);
      expect(prepare(1)).toMatchObject({ skip: lost, cells: {} });
      expect(prepare(5).cells).toEqual({ name: 'row 5' });
    }
  });

  it('writes the hashes by which references name rows, of the columns they use alone', async () => {
    const id = await stage({
      Firms: {
        columns: ['Id', 'Name', 'Mail'],
        rows: [
          ['1', ' ACME\n  Ab ', 'a'],
          ['2', ' ', 'b'],
        ],
      },
      T: { columns: ['Id', 'Firm'], rows: [['1', 'acme ab']] },
    });
    const opened = await open(id, [
      object('Firms', 'firm', [field('name', 'Name')]),
      object('T', 'thing', [
        field('firm', 'Firm', reference('Firms', 'Name')),
        field('payer', 'Firm', reference('Firms', 'Name')),
      ]),
    ]);
    await keyed(opened);
    const keys = await sql(
      home,
      `select object_no, column_no, key_hash, row_no from tenant.intake_keys
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [id],
    );
    const hash = createHash('sha256').update('acme ab').digest('hex');
    expect(keys).toEqual([{ object_no: 1, column_no: 1, key_hash: hash, row_no: 1 }]);
  });
});

// ---------- references ----------

describe('a reference', () => {
  const FIRMS = object('Firms', 'firm', [field('name', 'Name')]);
  const byId = (onError?: PlanField['onError']) =>
    object('Things', 'thing', [field('firm', 'Firm', reference('Firms'), onError)]);
  const byName = object('Things', 'thing', [field('firm', 'Firm', reference('Firms', 'Name'))]);
  const firmsOf = (rows: Cells[]) => ({ columns: ['Id', 'Name'], rows });
  const thingsOf = (...keys: string[]) => ({
    columns: ['Id', 'Firm'],
    rows: keys.map((key, i) => [`${i + 1}`, key]),
  });
  const firm = async (name: string, at = home) =>
    (
      await storeOf(policyWith(), at).create(FIRM, {
        values: { [NAME]: name },
      })
    ).id;

  it('leads by id or by a column to the record its row will be, or is', async () => {
    const id = await stage({
      Firms: firmsOf([
        ['1', 'Acme Ab'],
        ['2', 'Beta'],
        ['3', 'Gamma'],
      ]),
      Things: thingsOf('1', ' 2 ', '3', '4', 'acme  AB', 'beta'),
    });
    const [planned, written, linked, before] = [
      newId(),
      await firm('Written'),
      await firm('Linked'),
      await firm('Before'),
    ];
    const opened = await open(id, [FIRMS, byId()]);
    await keyed(opened);
    await decide(id, 1, 1, { outcome: 'create', recordId: planned });
    await decide(id, 1, 2, { outcome: 'create', result: 'created', recordId: written });
    // Skipped, since somebody changed it here: it is the same record all the same.
    await decide(id, 1, 3, { outcome: 'skip', reason: 'changed_here' });
    await link(id, 'Firms', 'i:3', FIRM, linked);
    // Only an earlier file had this row.
    await link(id, 'Firms', 'i:4', FIRM, before);
    const { prepare } = await loaded(opened, 'Things');
    const cells = [1, 2, 3, 4].map((n) => prepare(n).cells.firm);
    expect(cells).toEqual([planned, written, linked, before]);
    expect(readBack(prepare(1))).toEqual({ firm: planned });
    expect(codes(prepare(5))).toEqual(['firm reference_not_found']);

    const named = await loaded(await open(id, [FIRMS, byName]), 'Things');
    // Its hashes are written by the context whose plan asks for them.
    expect(codes(named.prepare(5))).toEqual(['firm reference_not_found']);
    const again = await open(id, [FIRMS, byName]);
    await inChange(home, (tx) => writeKeys(tx, again.ctx, FIRMS, { after: 0, limit: 100 }));
    const found = await loaded(again, 'Things');
    expect([5, 6].map((n) => found.prepare(n).cells.firm)).toEqual([planned, written]);
  });

  it('says why there is no record, and the field decides on the row', async () => {
    const [unreadable, deleted, other] = [await firm('Unreadable'), await firm('Deleted'), newId()];
    await storeOf().remove(FIRM, deleted, { expectedVersion: 1 });
    const rows: [key: string, code: string][] = [
      ['nobody', 'reference_not_found'],
      ['skipped', 'reference_not_imported'],
      ['failed', 'reference_not_imported'],
      ['retyped', 'reference_not_imported'],
      ['deleted', 'reference_gone'],
      ['deleted before', 'reference_gone'],
      ['retyped before', 'reference_gone'],
      ['written and deleted', 'reference_gone'],
    ];
    const id = await stage({
      Firms: firmsOf([['skipped'], ['failed'], ['retyped'], ['deleted'], ['written and deleted']]),
      Things: thingsOf(...rows.map(([key]) => key)),
    });
    await keyed(await open(id, [FIRMS, byId()]));
    await decide(id, 1, 1, { outcome: 'skip', reason: 'invalid_email' });
    await decide(id, 1, 2, { outcome: 'create', result: 'skipped', recordId: newId() });
    await decide(id, 1, 3, { outcome: 'skip', reason: 'linked_other_type' });
    await decide(id, 1, 5, { outcome: 'create', result: 'created', recordId: deleted });
    await link(id, 'Firms', 'i:retyped', OTHER, other);
    await link(id, 'Firms', 'i:deleted', FIRM, deleted);
    await link(id, 'Firms', 'i:deleted before', FIRM, deleted);
    await link(id, 'Firms', 'i:retyped before', OTHER, other);
    const lost = await loaded(await open(id, [FIRMS, byId()]), 'Things');
    const row = await loaded(await open(id, [FIRMS, byId('skip_row')]), 'Things');
    for (const [i, [key, code]] of rows.entries()) {
      expect(lost.prepare(i + 1), key).toMatchObject({
        cells: { firm: '' },
        issues: [{ field: 'firm', column: 'Firm', code }],
        dropped: ['firm'],
      });
      // The record keeps what it has.
      expect(lost.prepare(i + 1, 1, 'update'), key).toMatchObject({ cells: {}, leftOut: ['firm'] });
      expect(row.prepare(i + 1), key).toMatchObject({ skip: code, cells: {} });
    }

    // One the person cannot read is told as one that is gone.
    await link(id, 'Firms', 'i:nobody', FIRM, unreadable);
    const own = policyWith({ [FIRM]: { read: { allow: true, when: OWN_RECORDS } } });
    const all = await loaded(await open(id, [FIRMS, byId()]), 'Things');
    expect(all.prepare(1).cells.firm).toBe(unreadable);
    const some = await loaded(await open(id, [FIRMS, byId()], { policy: own }), 'Things');
    expect(codes(some.prepare(1))).toEqual(['firm reference_gone']);
    expect(some.prepare(1)).toEqual(some.prepare(5));
  });

  it('by a column that two rows hold is ambiguous, but a duplicate that is not imported is no row', async () => {
    const id = await stage({
      Firms: firmsOf([
        ['1', 'Twice'],
        ['2', 'Twice'],
        ['3', 'Once'],
        ['3', 'Once'],
      ]),
      Things: thingsOf('Twice', 'Once'),
    });
    const opened = await open(id, [FIRMS, byName]);
    await keyed(opened);
    const kept = newId();
    for (const [rowNo, recordId] of [
      [1, newId()],
      [2, newId()],
      [4, kept],
    ] as const) {
      await decide(id, 1, rowNo, { recordId });
    }
    const { prepare } = await loaded(opened, 'Things');
    expect(codes(prepare(1))).toEqual(['firm ambiguous_reference']);
    expect(prepare(2).cells.firm).toBe(kept);
  });

  it('by an id that several rows hold leads to the last of them, the one that is imported', async () => {
    const id = await stage({
      Firms: firmsOf([
        ['1', 'Old'],
        ['1', 'Older'],
        ['1', 'Kept'],
        ['2', 'Beta'],
      ]),
      Things: thingsOf('1', '2'),
    });
    const opened = await open(id, [FIRMS, byId()]);
    await keyed(opened);
    const [kept, beta] = [newId(), newId()];
    await decide(id, 1, 3, { recordId: kept });
    await decide(id, 1, 4, { recordId: beta });
    const { prepare } = await loaded(opened, 'Things');
    expect([1, 2].map((n) => prepare(n).cells.firm)).toEqual([kept, beta]);
    expect(prepare(1).issues).toEqual([]);
  });

  it('never leaves its project or its workspace, by a key, a column or a link', async () => {
    const both = {
      Firms: firmsOf([['1', 'Acme']]),
      Things: thingsOf('1', 'Acme', '2'),
    };
    // A second project of the person with the very same tables, everything of it in place.
    const near = await stage(both);
    // And one of another workspace, under the id of the project that asks.
    const mine = newId();
    // Its own first firm is another one, so a row number of elsewhere would lead to that.
    await stage({ ...both, Firms: firmsOf([['7', 'Zeta']]) }, { id: mine });
    await stage(both, { at: far, id: mine });
    const [ours, theirs] = [await firm('Near'), await firm('Far', far)];
    const objects = (name: PlanObject) => [FIRMS, name];
    await keyed(await open(near, objects(byName)));
    await keyed(await open(mine, objects(byName)));
    await decide(near, 1, 1, { recordId: ours });
    await decide(mine, 1, 1, { recordId: newId() });
    await decide(mine, 1, 1, { recordId: theirs }, far);
    await sql(
      far,
      `update tenant.intake_rows set source_key = 'i:' || (cells->>0) where tenant_id = $1::uuid`,
    );
    await sql(
      far,
      `insert into tenant.intake_keys (tenant_id, project_id, object_no, column_no, key_hash, row_no)
       values ($1::uuid, $2::uuid, 1, 1, $3, 1)`,
      [mine, createHash('sha256').update('acme').digest('hex')],
    );
    for (const [at, project, record] of [
      [home, near, ours],
      [far, mine, theirs],
    ] as const) {
      await link(project, 'Firms', 'i:2', FIRM, record, { at });
      await link(project, 'Things', 'i:1', THING, record, { at });
    }

    const ids = await loaded(await open(mine, objects(byId())), 'Things');
    const names = await loaded(await open(mine, objects(byName)), 'Things');
    for (const n of [1, 2, 3]) {
      expect(codes(ids.prepare(n)), `by id, row ${n}`).toEqual(['firm reference_not_found']);
      expect(codes(names.prepare(n)), `by name, row ${n}`).toEqual(['firm reference_not_found']);
    }
    expect(ids.linked(1)).toEqual({ link: null, record: null });
    // The control: in its own project each of the three leads to the record.
    const control = await loaded(await open(near, objects(byId())), 'Things');
    expect([1, 3].map((n) => control.prepare(n).cells.firm)).toEqual([ours, ours]);
    const byColumn = await loaded(await open(near, objects(byName)), 'Things');
    expect(byColumn.prepare(2).cells.firm).toBe(ours);
    expect(control.linked(1).link?.recordId).toBe(ours);
  });

  it('that is the id of a record, here or elsewhere, is a key of the source like any other', async () => {
    const [here, there] = [await firm('Here'), await firm('There', far)];
    const id = await stage({
      Firms: firmsOf([[here, there]]),
      Things: {
        columns: ['Id', 'Firm'],
        rows: [
          [here, here],
          [there, there],
        ],
      },
    });
    const opened = await open(id, [FIRMS, byId()]);
    await keyed(opened);
    const planned = newId();
    await decide(id, 1, 1, { recordId: planned });
    const { rows, prepare, linked } = await loaded(opened, 'Things');
    expect(rows.map((row) => row.sourceKey)).toEqual([`i:${here}`, `i:${there}`]);
    expect(prepare(1).cells).toEqual({ firm: planned });
    expect(codes(prepare(2))).toEqual(['firm reference_not_found']);
    expect(linked(1)).toEqual({ link: null, record: null });
    // As a text it stays the text it is.
    const firms = await loaded(opened, 'Firms');
    expect(firms.prepare(1).cells).toEqual({ name: there });
  });

  it('of a line to its document is one like any other', async () => {
    const invoices = invoiceSchema();
    const line = invoices.types.find(({ key }) => key === 'invoice_line') as RecordTypeDef;
    const head = invoices.types.find(({ key }) => key === 'invoice') as RecordTypeDef;
    const parent = line.fields.find(
      (f) => f.type === 'reference' && f.targetTypeId === head.id,
    ) as FieldDef;
    const id = await stage({
      Invoices: { columns: ['Id'], rows: [['F1']] },
      Lines: {
        columns: ['Id', 'Invoice'],
        rows: [
          ['1', 'F1'],
          ['2', 'F2'],
        ],
      },
    });
    const opened = await open(
      id,
      [
        object('Invoices', 'invoice', []),
        object('Lines', 'invoice_line', [field(parent.key, 'Invoice', reference('Invoices'))]),
      ],
      {
        schema: invoices,
        policy: { types: Object.fromEntries(invoices.types.map((t) => [t.id, ALL])) },
        store: { getMany: async () => [] },
      },
    );
    await keyed(opened);
    const draft = newId();
    await decide(id, 1, 1, { recordId: draft });
    const { prepare } = await loaded(opened, 'Lines');
    expect(prepare(1).cells).toEqual({ [parent.key]: draft });
    expect(readBack(prepare(1), line)).toEqual({ [parent.key]: draft });
    expect(codes(prepare(2))).toEqual([`${parent.key} reference_not_found`]);
  });
});

// ---------- pass 2 ----------

describe('a reference to the own table', () => {
  const tree = (onError?: PlanField['onError']) =>
    object('Tree', 'thing', [
      field('name', 'Name'),
      field('parent', 'Up', reference('Tree'), onError),
    ]);
  const planted = async (rows: Cells[]) => {
    const id = await stage({ Tree: { columns: ['Id', 'Name', 'Up'], rows } });
    await keyed(await open(id, [tree()]));
    return id;
  };

  it('is written in pass 2 alone, and nothing else is', async () => {
    const id = await planted([
      ['1', 'Root', ''],
      ['2', 'Leaf', '1'],
      ['3', 'Lost', '9'],
    ]);
    const root = newId();
    await decide(id, 1, 1, { recordId: root });
    const { prepare } = await loaded(await open(id, [tree()]), 'Tree');
    expect(prepare(2)).toMatchObject({ cells: { name: 'Leaf' }, leftOut: [], issues: [] });
    expect(prepare(2, 2)).toMatchObject({ cells: { parent: root }, leftOut: [], issues: [] });
    // A new record has no parent yet, so there is nothing to write; an update takes it away.
    expect(prepare(1, 2)).toMatchObject({ cells: {}, leftOut: ['parent'], clears: [] });
    expect(prepare(1, 2, 'update')).toMatchObject({ cells: { parent: '' }, clears: ['parent'] });
    expect(prepare(3).issues).toEqual([]);
    expect(prepare(3, 2, 'update')).toMatchObject({ cells: {}, dropped: ['parent'], clears: [] });
    expect(codes(prepare(3, 2))).toEqual(['parent reference_not_found']);
    const strict = await loaded(await open(id, [tree('skip_row')]), 'Tree');
    expect(strict.prepare(3, 2).skip).toBe('reference_not_found');
  });

  it('needs the right to update, else the field decides', async () => {
    const id = await planted([
      ['1', 'Root', ''],
      ['2', 'Leaf', '1'],
    ]);
    await decide(id, 1, 1, { recordId: newId() });
    const policy = policyWith({ [THING]: { update: no } });
    const lost = await loaded(await open(id, [tree()], { policy }), 'Tree');
    expect(lost.prepare(2).skip).toBeUndefined();
    for (const action of ['create', 'update'] as const) {
      expect(lost.prepare(2, 2, action)).toEqual({
        cells: {},
        leftOut: ['parent'],
        issues: [{ field: 'parent', column: 'Up', code: 'forbidden' }],
        dropped: ['parent'],
        clears: [],
      });
      // Without a parent there is nothing to refuse.
      expect(lost.prepare(1, 2, action)).toMatchObject({ cells: {}, issues: [], clears: [] });
    }
    const row = await loaded(await open(id, [tree('skip_row')], { policy }), 'Tree');
    expect(row.prepare(2, 2)).toMatchObject({ skip: 'forbidden', cells: {} });
    expect(row.prepare(1, 2).skip).toBeUndefined();
  });

  it('stops at a row without a record id, rather than lose the reference', async () => {
    const id = await planted([
      ['1', 'Root', ''],
      ['2', 'Leaf', '1'],
    ]);
    const { prepare } = await loaded(await open(id, [tree()]), 'Tree');
    expect(() => prepare(2, 2)).toThrow('no record id yet');
  });
});

// ---------- the hash and the outcome (C11) ----------

describe('the hash', () => {
  const tree = object('Tree', 'thing', [
    field('name', 'Name'),
    field('score', 'Score', { kind: 'number', decimal: '.' }),
    field('size', 'Score', { kind: 'number', decimal: '.' }),
    field('parent', 'Up', reference('Tree')),
  ]);
  /** The hash of a leaf with this score below this parent, in a project. */
  const hashIn = async (projectId: string) =>
    (await loaded(await open(projectId, [tree]), 'Tree')).hash(3);
  const planted = async (score: string, up: string, ids: [string, string]) => {
    const rows: Cells[] = [
      ['1', 'A'],
      ['2', 'B'],
      ['3', 'Leaf', score, up],
    ];
    const id = await stage({ Tree: { columns: ['Id', 'Name', 'Score', 'Up'], rows } });
    await keyed(await open(id, [tree]));
    for (const [i, recordId] of ids.entries()) await decide(id, 1, i + 1, { recordId });
    return id;
  };
  const refresh = (projectId: string, score: string | null, up: string) =>
    sql(
      home,
      `update tenant.intake_rows set cells = $3::jsonb
        where tenant_id = $1::uuid and project_id = $2::uuid and row_no = 3`,
      [projectId, JSON.stringify(['3', 'Leaf', score, up])],
    );

  it('changes when only the parent does, and with a value that is valid, empty or dropped', async () => {
    const id = await planted('5', '1', [newId(), newId()]);
    const hashes = [await hashIn(id)];
    expect(await hashIn(id)).toBe(hashes[0]);
    for (const [score, up] of [
      ['5', '2'],
      ['5', ''],
      ['5', '9'],
      ['', '1'],
      ['x', '1'],
    ] as const) {
      await refresh(id, score, up);
      hashes.push(await hashIn(id));
    }
    expect(hashes.every((hash) => /^[0-9a-f]{64}$/.test(hash))).toBe(true);
    expect(new Set(hashes).size).toBe(hashes.length);
    await refresh(id, null, '1');
    expect(await hashIn(id), 'null and the empty text').toBe(hashes[4]);
  });

  it('is of the row as a create, also where an update hands over more', async () => {
    const id = await planted('', '1', [newId(), newId()]);
    const before = await loaded(await open(id, [tree]), 'Tree');
    const hash = before.hash(3);
    expect(before.prepare(3).cells).not.toEqual(before.prepare(3, 1, 'update').cells);
    const record = await storeOf().create(THING, { values: {} });
    await link(id, 'Tree', 'i:3', THING, record.id, { hash });
    const after = await loaded(await open(id, [tree]), 'Tree');
    expect(after.hash(3)).toBe(hash);
    // `contentHash` of the row as a create, in both passes.
    expect(hash).toBe(contentHash(id, after.prepare(3), after.prepare(3, 2)));
    const { link: known, record: found } = after.linked(3);
    const input = {
      link: known,
      record: found,
      hash: after.hash(3),
      onChangedHere: 'skip',
    } as const;
    expect(outcomeOf({ prepared: after.prepare(3, 1, 'update'), ...input })).toEqual({
      outcome: 'unchanged',
    });
  });

  it('holds the project, and no order of the cells', () => {
    const none = { leftOut: [], issues: [], dropped: [], clears: [] };
    const a = { ...none, cells: { a: '1', b: '2' } };
    const b = { ...none, cells: { b: '2', a: '1' } };
    expect(contentHash('p', a, null)).toBe(contentHash('p', b, null));
    expect(contentHash('q', a, null)).not.toBe(contentHash('p', a, null));
    expect(contentHash('p', a, { ...none, cells: {} })).not.toBe(contentHash('p', a, null));
  });
});

describe('the outcome', () => {
  const fine: PreparedRow = { cells: {}, leftOut: [], issues: [], dropped: [], clears: [] };
  const known = { typeId: THING, recordId: newId(), recordVersion: 3, contentHash: 'same' };
  const of = (over: Partial<Parameters<typeof outcomeOf>[0]> = {}) => {
    const base = { prepared: fine, link: known, record: { version: 3 }, hash: 'new' } as const;
    const by = (['skip', 'overwrite'] as const).map((onChangedHere) => {
      const { outcome, reason } = outcomeOf({ ...base, onChangedHere, ...over });
      return reason === undefined ? outcome : `${outcome} ${reason}`;
    });
    return by;
  };

  it('is one of four, and only a record changed here asks what the person chose', () => {
    expect(of({ link: null, record: null })).toEqual(['create', 'create']);
    expect(of()).toEqual(['update', 'update']);
    expect(of({ hash: 'same' })).toEqual(['unchanged', 'unchanged']);
    expect(of({ record: { version: 4 } })).toEqual(['skip changed_here', 'update']);
    // Changed here, but the source says what it said: there is nothing to overwrite with.
    expect(of({ record: { version: 4 }, hash: 'same' })).toEqual(['unchanged', 'unchanged']);
    expect(of({ link: { ...known, contentHash: null } })).toEqual(['update', 'update']);
    expect(of({ record: null })).toEqual(['skip record_gone', 'skip record_gone']);
    expect(of({ record: null, hash: 'same' })).toEqual(['skip record_gone', 'skip record_gone']);
    const refused = { ...fine, skip: 'invalid_email' };
    expect(of({ prepared: refused, link: null })).toEqual(Array(2).fill('skip invalid_email'));
    expect(of({ later: refused })).toEqual(Array(2).fill('skip invalid_email'));
    expect(of({ later: null })).toEqual(['update', 'update']);
  });

  it('knows the record of a link as the person reads it, and refuses a link to another type', async () => {
    const rows = ['1', '2', '3', '4'].map((key) => [key, 'x']);
    const id = await stage({ Things: { columns: ['Id', 'Name'], rows } });
    const plan = [object('Things', 'thing', [field('name', 'Name')])];
    await keyed(await open(id, plan));
    const store = storeOf();
    const [kept, gone] = [
      await store.create(THING, { values: {} }),
      await store.create(THING, { values: {} }),
    ];
    const other = await store.create(OTHER, { values: {} });
    await store.update(THING, kept.id, { expectedVersion: 1, values: { [idOf('name')]: 'here' } });
    await store.remove(THING, gone.id, { expectedVersion: 1 });
    await link(id, 'Things', 'i:1', THING, kept.id);
    await link(id, 'Things', 'i:2', THING, gone.id);
    await link(id, 'Things', 'i:3', OTHER, other.id);
    const { prepare, linked } = await loaded(await open(id, plan), 'Things');
    expect(linked(1)).toMatchObject({
      link: { recordId: kept.id, recordVersion: 1 },
      record: { version: 2 },
    });
    expect(linked(2)).toMatchObject({ link: { recordId: gone.id }, record: null });
    expect(linked(4)).toEqual({ link: null, record: null });
    for (const pass of [1, 2] as const) {
      expect(prepare(3, pass, 'update')).toMatchObject({ skip: 'linked_other_type', cells: {} });
    }
    expect(prepare(1, 1, 'update').skip).toBeUndefined();

    // A role that may create and not read: a linked record is gone for it, a new row is not.
    const policy = policyWith({ [THING]: { read: no } });
    const blind = await loaded(await open(id, plan, { policy }), 'Things');
    expect(blind.linked(1)).toMatchObject({ link: { recordId: kept.id }, record: null });
    expect(blind.prepare(4)).toMatchObject({ cells: { name: 'x' } });
  });
});

// ---------- the work ----------

describe('the statements', () => {
  it('do not grow with the rows, but for the pages of records', async () => {
    const firms = object('Firms', 'firm', [field('name', 'Name')]);
    const all = object('Things', 'thing', [
      field('firm', 'Firm', reference('Firms')),
      field('payer', 'Payer', reference('Firms', 'Name')),
      field('parent', 'Up', reference('Things')),
      field('seller', 'Seller', { kind: 'user', by: 'email' }),
    ]);
    const statements = async (n: number) => {
      const numbers = Array.from({ length: n }, (_, i) => `${i + 1}`);
      const id = await stage({
        Firms: { columns: ['Id', 'Name'], rows: numbers.map((i) => [i, `Firm ${i}`]) },
        Things: {
          columns: ['Id', 'Firm', 'Payer', 'Up', 'Seller'],
          rows: numbers.map((i) => [i, i, `firm ${i}`, '1', SELLER]),
        },
      });
      await keyed(await open(id, [firms, all]));
      // Each firm has a link, so each is a record to ask for; the things are all new.
      await sql(
        home,
        `insert into tenant.intake_links
           (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
         select $1::uuid, $2::uuid, 'Firms', 'i:' || g, $3::uuid, gen_random_uuid(), 1, $3::uuid
           from generate_series(1, $4::int) g`,
        [id, FIRM, n],
      );
      await sql(
        home,
        `update tenant.intake_rows set outcome = 'create', record_id = gen_random_uuid()
          where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 2`,
        [id],
      );
      const { ctx } = await open(id, [firms, all]);
      const rows = await rowsOf(id, 2);
      expect(rows).toHaveLength(n);
      const load = await countStatements(() => loadRows(ctx, all, rows));
      const prepared = await countStatements(async () => {
        for (const row of rows) {
          const first = prepareRow(ctx, all, row, 1, 'create');
          expect(codes(first)).toEqual(['firm reference_gone', 'payer reference_gone']);
          expect(first.cells.seller).toBe(home.users[SELLER]);
          expect(prepareRow(ctx, all, row, 2, 'create').cells.parent).toBeDefined();
        }
      });
      expect(prepared).toBe(0);
      // A second page of the slice asks nobody for the members again.
      const second = await countStatements(() => loadRows(ctx, all, rows));
      return { load, second };
    };
    const page = await countStatements(async () => {
      await storeOf().getMany(FIRM, [newId()]);
    });
    expect(page).toBeGreaterThan(0);
    const [few, many] = [await statements(100), await statements(1_000)];
    // 100 records are one page, 1,000 are five.
    expect(many.load).toBe(few.load + 4 * page);
    expect(many.second).toBe(few.second + 4 * page);
    expect(few.second).toBeLessThan(few.load);
  }, 60_000);

  it('are refused to a row that was not loaded', async () => {
    const id = await stage({ T: { columns: ['Id'], rows: [['1'], ['2']] } });
    const opened = await open(id, [object('T', 'other', [])]);
    await keyed(opened);
    const o = opened.plan.objects[0] as PlanObject;
    const [one, two] = await rowsOf(id, 1);
    await loadRows(opened.ctx, o, [one as IntakeRow]);
    expect(prepareRow(opened.ctx, o, one as IntakeRow, 1, 'create').skip).toBeUndefined();
    expect(() => prepareRow(opened.ctx, o, two as IntakeRow, 1, 'create')).toThrow('loadRows');
  });
});
