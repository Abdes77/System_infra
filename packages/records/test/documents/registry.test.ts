// The registry of typed tables (docs/design/part-15.md D3; records.md §1.5, §3.2): what
// `schemaIssues` refuses of a type on a typed table, the helpers that read the registry, and the
// status of a document. The registry against the real tables is triggers.test.ts.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type ConfigDoc, stackIssues } from '../../../config/src/index.ts';
import { insertSql, inTenant } from '../../../db/test/contract/support.ts';
import {
  closedInvoice,
  draftInvoice,
  must,
  newEntity,
} from '../../../db/test/documents/support.ts';
import { anyPostedDocuments, countPostedDocuments, documentStatus } from '../../src/index.ts';
import {
  columnKindOf,
  documentTypeOf,
  FIELD_TYPE_KEYS,
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  fieldOfColumn,
  isSystemField,
  type RecordTypeDef,
  type SchemaView,
  schemaIssues,
  TYPED_TABLES,
  typedTable,
} from '../../src/model/index.ts';
import { withDefaults } from '../../src/model/typed-tables.ts';
import { sampleSchema } from '../../src/testing.ts';
import { closedMove, draftMove, STOCK_IDS, stockSchema } from './stock-support.ts';
import {
  fieldOf,
  INVOICE_IDS,
  invoiceDoc,
  invoiceSchema,
  typeByKey,
  withServicePlace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const issuesOf = (schema: SchemaView) => schemaIssues(schema).map((i) => `${i.path} ${i.code}`);
/** The issues of the invoice schema after `change`. */
function after(change: (schema: SchemaView) => void): string[] {
  const schema = invoiceSchema();
  change(schema);
  return issuesOf(schema);
}
const at = (type: { id: string }, field?: { id: string }) =>
  field ? `types.${type.id}.fields.${field.id}` : `types.${type.id}`;
const TABLE_KEYS = ['invoice', 'invoice_line', 'invoice_tax'];
/** The same type under a new id and key, its fields under new ids. */
const twin = (type: RecordTypeDef, id: string, key: string): RecordTypeDef => ({
  ...type,
  id,
  key,
  labelFieldId: undefined,
  fields: type.fields.map((f) => ({ ...f, id: newId() })),
});

describe('schemaIssues of a type on a typed table', () => {
  it('registry rule: the invoice schema and the sample schema are sound', () => {
    expect(issuesOf(invoiceSchema())).toEqual([]);
    const ids = { company: newId(), invoice: newId(), line: newId(), tax: newId() };
    expect(issuesOf(invoiceSchema(ids))).toEqual([]);
    expect(issuesOf(sampleSchema())).toEqual([]);
  });

  it.each(['deals', 'records', 'rt_other', 'constructor', 'Bad-Name', '', undefined])(
    'registry rule: a type on the table %s is invalid_storage, once',
    (table) => {
      const type = {
        id: newId(),
        key: 'other',
        storage: 'table',
        ...(table === undefined ? {} : { table }),
        fields: [{ id: newId(), key: 'a', type: 'text', column: 'a' }],
      } as RecordTypeDef;
      expect(issuesOf({ types: [type] })).toEqual([`${at(type)} invalid_storage`]);
    },
  );

  it('registry rule: of several types on one table only the smallest id stays', () => {
    const [json, table] = sampleSchema().types as [RecordTypeDef, RecordTypeDef];
    const low = twin(table, '0190a5e0-0000-7000-8000-000000000001', 'low');
    const high = twin(table, newId(), 'high');
    const refused = [`${at(table)} invalid_storage`, `${at(high)} invalid_storage`].sort();
    for (const types of [
      [json, table, high, low],
      [low, json, high, table],
    ]) {
      expect(issuesOf({ types }).sort()).toEqual(refused);
    }
  });

  it.each(['nothing', 'constructor', 'net_total_currency', 'tenant_id', 'deleted_at', 'extra'])(
    'registry rule: a field on the column %s is invalid_column',
    (column) => {
      const field: FieldDef = { id: newId(), key: 'x_more', type: 'text', column };
      expect(after((s) => typeByKey(s, 'invoice').fields.push(field))).toEqual([
        `${at({ id: INVOICE_IDS.invoice }, field)} invalid_column`,
      ]);
    },
  );

  it('registry rule: a field of another kind than its column is invalid_column', () => {
    // Every field type on every column of the sample table.
    const [json, table] = sampleSchema().types as [RecordTypeDef, RecordTypeDef];
    for (const [column, { kind }] of Object.entries(typedTable('rt_sample')?.columns ?? {})) {
      for (const type of FIELD_TYPE_KEYS) {
        const info = FIELD_TYPES[type];
        const field: FieldDef = {
          id: newId(),
          key: 'a',
          type,
          column,
          ...(type === 'choice' || type === 'multiChoice' ? { options: [{ id: 'a' }] } : {}),
          ...(type === 'multiReference' ? { targetTypeId: json.id } : {}),
        };
        const alone = { ...table, labelFieldId: undefined, fields: [field] };
        expect(issuesOf({ types: [json, alone] }), `${type} on ${column}`).toEqual(
          info.kind === kind ? [] : [`${at(table, field)} invalid_column`],
        );
      }
    }
  });

  it.each(TABLE_KEYS)('registry rule: each column of %s must be mapped', (key) => {
    const { fields, table = '' } = typeByKey(invoiceSchema(), key);
    const columns = Object.values(typedTable(table)?.columns ?? {});
    expect(fields).toHaveLength(columns.filter((c) => c.optional !== true).length);
    for (const { column } of fields) {
      const got = after((s) => {
        const type = typeByKey(s, key);
        type.labelFieldId = undefined;
        type.fields = type.fields.filter((f) => f.column !== column);
      });
      expect(got, column).toEqual([`types.${typeByKey(invoiceSchema(), key).id} invalid_column`]);
    }
  });

  it('registry rule: service_place may be left out, and is a field of a person when mapped', () => {
    const schema = withServicePlace(invoiceSchema());
    expect(issuesOf(schema)).toEqual([]);
    const line = typeByKey(schema, 'invoice_line');
    const place = fieldOf(line, 'service_place');
    expect(isSystemField(line, place)).toBe(false);
    place.type = 'date';
    place.options = undefined;
    expect(issuesOf(schema)).toEqual([`${at(line, place)} invalid_column`]);
  });

  it('registry rule: several unmapped columns are one issue at the type', () => {
    const got = after((s) => {
      typeByKey(s, 'invoice_line').fields = [];
    });
    expect(got).toEqual([`types.${INVOICE_IDS.line} invalid_column`]);
  });

  it('registry rule: a field without its column maps nothing', () => {
    const got = after((s) => {
      fieldOf(typeByKey(s, 'invoice'), 'status').column = undefined;
    });
    expect(got).toEqual([`types.${INVOICE_IDS.invoice} invalid_column`]);
  });

  it('registry rule: a column marked optional need not be mapped, but keeps its kind', async () => {
    const TABLE = 'rt_later';
    vi.resetModules();
    vi.doMock('../../src/model/typed-tables/sample.ts', () => ({
      SAMPLE_TABLES: [
        {
          table: TABLE,
          mapAll: true,
          columns: { first: { kind: 'text' }, later: { kind: 'date', optional: true } },
        },
      ],
    }));
    try {
      const fresh = await import('../../src/model/schema.ts');
      const id = newId();
      const field = (column: string, type: FieldTypeKey): FieldDef => ({
        id: newId(),
        key: column,
        type,
        column,
      });
      const issues = (...fields: FieldDef[]) =>
        fresh
          .schemaIssues({ types: [{ id, key: 'a', storage: 'table', table: TABLE, fields }] })
          .map((i) => `${i.path} ${i.code}`);
      const first = field('first', 'text');
      const wrong = field('later', 'text');
      expect(issues(first)).toEqual([]);
      expect(issues(first, field('later', 'date'))).toEqual([]);
      expect(issues(first, wrong)).toEqual([`types.${id}.fields.${wrong.id} invalid_column`]);
      expect(issues(field('later', 'date'))).toEqual([`types.${id} invalid_column`]);
    } finally {
      vi.doUnmock('../../src/model/typed-tables/sample.ts');
      vi.resetModules();
    }
  });

  it.each([
    ['invoice_line', 'clear', { onDelete: 'clear' }],
    ['invoice_line', 'block', { onDelete: 'block' }],
    ['invoice_line', 'no onDelete', { onDelete: undefined }],
    ['invoice_line', 'another target', { targetTypeId: INVOICE_IDS.company }],
    ['invoice_line', 'no target', { targetTypeId: undefined }],
    ['invoice_line', 'its own type as target', { targetTypeId: INVOICE_IDS.line }],
    [
      'invoice_line',
      'a user in it',
      { type: 'user', targetTypeId: undefined, onDelete: undefined },
    ],
    ['invoice_tax', 'clear', { onDelete: 'clear' }],
    ['invoice_tax', 'no onDelete', { onDelete: undefined }],
    ['invoice_tax', 'another target', { targetTypeId: INVOICE_IDS.company }],
  ] as [string, string, Partial<FieldDef>][])(
    'registry rule: the parent field of %s with %s is invalid_column',
    (key, _what, over) => {
      const type = typeByKey(invoiceSchema(), key);
      const field = fieldOf(type, 'invoice');
      expect(after((s) => Object.assign(fieldOf(typeByKey(s, key), 'invoice'), over))).toEqual([
        `${at(type, field)} invalid_column`,
      ]);
    },
  );

  it('registry rule: a line type without a type on the parent table is refused', () => {
    const line = typeByKey(invoiceSchema(), 'invoice_line');
    const field = fieldOf(line, 'invoice');
    const got = after((s) => {
      s.types = s.types.filter((t) => t.key === 'invoice_line');
    });
    expect(got.sort()).toEqual([
      `${at(line, field)} invalid_column`,
      `${at(line, field)} invalid_target`,
    ]);
  });

  it.each([
    ['computed', { computed: { formula: '1 + 1' } }],
    ['defaultValue', { defaultValue: { formula: '1' } }],
  ] as [string, Partial<FieldDef>][])(
    'registry rule: a system field with %s is invalid_column, a user field is not',
    (_member, over) => {
      const type = typeByKey(invoiceSchema(), 'invoice_line');
      for (const [key, refused] of [
        ['tax_rate', true],
        ['discount_percent', false],
      ] as const) {
        const got = after((s) => Object.assign(fieldOf(typeByKey(s, 'invoice_line'), key), over));
        expect(got, key).toEqual(refused ? [`${at(type, fieldOf(type, key))} invalid_column`] : []);
      }
    },
  );

  it('registry rule: a field without a column is stored in extra and is sound', () => {
    const got = after((s) => {
      for (const key of TABLE_KEYS) {
        typeByKey(s, key).fields.push(
          { id: newId(), key: 'x_project', type: 'text' },
          { id: newId(), key: 'x_double', type: 'number', computed: { formula: '2 * 2' } },
          { id: newId(), key: 'x_day', type: 'date', defaultValue: { formula: 'TODAY()' } },
        );
      }
    });
    expect(got).toEqual([]);
  });

  it('registry rule: a column used twice and a column on a json type stay invalid_column', () => {
    const twice: FieldDef = { id: newId(), key: 'x_note', type: 'longText', column: 'note' };
    const json: FieldDef = { id: newId(), key: 'x_text', type: 'text', column: 'c_text' };
    const got = after((s) => {
      typeByKey(s, 'invoice').fields.push(twice);
      typeByKey(s, 'company').fields.push(json);
    });
    expect(got).toEqual([
      `${at({ id: INVOICE_IDS.company }, json)} invalid_column`,
      `${at({ id: INVOICE_IDS.invoice }, twice)} invalid_column`,
    ]);
  });
});

describe('a type on each stock table', () => {
  const KEYS = ['stock_move', 'stock_move_line', 'stock_entry', 'stock_balance', 'stock_reorder'];

  it('registry stock: the five types are sound, beside the invoice types too', () => {
    expect(issuesOf(stockSchema())).toEqual([]);
    expect(issuesOf({ types: [...invoiceSchema().types, ...stockSchema().types] })).toEqual([]);
  });

  it.each(KEYS)('registry stock: each column of %s must be mapped', (key) => {
    const { id, fields, table = '' } = typeByKey(stockSchema(), key);
    expect(fields.map((f) => f.column).sort()).toEqual(
      Object.keys(typedTable(table)?.columns ?? {}).sort(),
    );
    for (const { column } of fields) {
      const schema = stockSchema();
      const type = typeByKey(schema, key);
      type.labelFieldId = undefined;
      type.fields = type.fields.filter((f) => f.column !== column);
      expect(issuesOf(schema), column).toEqual([`types.${id} invalid_column`]);
    }
  });

  it('registry stock: a line type names the move type and is deleted with it', () => {
    for (const over of [
      { onDelete: 'block' },
      { targetTypeId: STOCK_IDS.product },
    ] satisfies Partial<FieldDef>[]) {
      const schema = stockSchema();
      const line = typeByKey(schema, 'stock_move_line');
      const field = Object.assign(fieldOf(line, 'move'), over);
      expect(issuesOf(schema)).toEqual([`${at(line, field)} invalid_column`]);
    }
  });

  it('registry stock: a template layer brings them, a layer of the tenant is refused', () => {
    const doc = (objects: unknown[]) => ({ schemaVersion: 2, objects }) as ConfigDoc;
    const layer = {
      templateId: '0190a5e0-0000-7000-8000-0000001f0a01',
      version: 1,
      doc: doc(invoiceDoc({}, stockSchema())),
    };
    expect(stackIssues({ layers: [layer], doc: doc([]) })).toEqual([]);
    const ids = {
      ...{ product: newId(), move: newId(), line: newId() },
      ...{ entry: newId(), balance: newId(), reorder: newId() },
    };
    const own = invoiceDoc({}, stockSchema(ids)).map((o) => ({ ...o, key: `x_${o.key}` }));
    const refused = [ids.move, ids.line, ids.entry, ids.balance, ids.reorder];
    expect(
      stackIssues({ layers: [], doc: doc(own) })
        .map((i) => `${i.path} ${i.code}`)
        .sort(),
    ).toEqual(refused.map((id) => `objects.${id} invalid_storage`).sort());
  });
});

describe('the helpers of the registry', () => {
  it('registry helpers: typedTable finds the declared tables, each once and frozen', () => {
    const names = TYPED_TABLES.map((t) => t.table);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual([
      'rt_invoice',
      'rt_invoice_line',
      'rt_invoice_tax',
      'rt_sample',
      'rt_stock_balance',
      'rt_stock_entry',
      'rt_stock_move',
      'rt_stock_move_line',
      'rt_stock_reorder',
    ]);
    for (const name of names) {
      const table = typedTable(name);
      expect(name).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
      expect(table).toBe(TYPED_TABLES.find((t) => t.table === name));
      for (const part of [table, table?.columns, ...Object.values(table?.columns ?? {})]) {
        expect(Object.isFrozen(part)).toBe(true);
      }
    }
    expect(Object.isFrozen(TYPED_TABLES)).toBe(true);
    for (const name of ['rt_other', 'constructor', '__proto__', '']) {
      expect(typedTable(name)).toBeNull();
    }
    expect(typedTable('rt_sample')).not.toHaveProperty('mapAll');
    expect(typedTable('rt_invoice')).toMatchObject({
      mapAll: true,
      document: { area: 'sales', dateColumn: 'issue_date', entityColumn: 'legal_entity_id' },
    });
    expect(typedTable('rt_invoice_tax')).toMatchObject({
      rows: 'system',
      parent: { table: 'rt_invoice', column: 'invoice_id' },
    });
  });

  it('registry helpers: the entries of the stock tables', () => {
    const { columns: _move, ...move } = typedTable('rt_stock_move') ?? { columns: {} };
    expect(move).toEqual({
      table: 'rt_stock_move',
      mapAll: true,
      document: { area: 'inventory', dateColumn: 'move_date', entityColumn: 'legal_entity_id' },
    });
    const { columns: _line, ...line } = typedTable('rt_stock_move_line') ?? { columns: {} };
    expect(line).toEqual({
      table: 'rt_stock_move_line',
      mapAll: true,
      parent: { table: 'rt_stock_move', column: 'move_id' },
    });
    const { columns: _entry, ...entry } = typedTable('rt_stock_entry') ?? { columns: {} };
    expect(entry).toEqual({
      ...{ table: 'rt_stock_entry', mapAll: true },
      ...{ rows: 'system', history: false, keys: [] },
    });
    const { columns: _balance, ...balance } = typedTable('rt_stock_balance') ?? { columns: {} };
    expect(balance).toEqual({
      ...{ table: 'rt_stock_balance', mapAll: true },
      ...{ rows: 'system', keys: [['warehouse_id', 'product_id']] },
    });
    const { columns: _reorder, ...reorder } = typedTable('rt_stock_reorder') ?? { columns: {} };
    expect(reorder).toEqual({ table: 'rt_stock_reorder', mapAll: true });
  });

  it('registry helpers: the system fields of the stock types', () => {
    const schema = stockSchema();
    const free = (key: string) => {
      const type = typeByKey(schema, key);
      return type.fields.filter((f) => !isSystemField(type, f)).map((f) => f.key);
    };
    expect(free('stock_move')).toEqual([
      ...['kind', 'warehouse', 'to_warehouse', 'move_date', 'reason', 'reference', 'note'],
      'currency',
    ]);
    expect(free('stock_move_line')).toEqual([
      ...['move', 'position', 'product', 'quantity', 'counted_quantity', 'unit_cost', 'note'],
    ]);
    // The ledger and the balances: every field is the system's.
    expect(free('stock_entry')).toEqual([]);
    expect(free('stock_balance')).toEqual([]);
    const reorder = typeByKey(schema, 'stock_reorder');
    expect(free('stock_reorder')).toEqual(reorder.fields.map((f) => f.key));
  });

  it('registry helpers: columnKindOf is the kind of records.md §2.1', () => {
    for (const type of FIELD_TYPE_KEYS) expect(columnKindOf(type)).toBe(FIELD_TYPES[type].kind);
    for (const type of ['nothing', 'constructor']) {
      expect(columnKindOf(type as FieldTypeKey)).toBeNull();
    }
  });

  it('registry helpers: isSystemField is true for system and operational columns only', () => {
    const schema = invoiceSchema();
    const system = (key: string) => {
      const type = typeByKey(schema, key);
      return type.fields.filter((f) => isSystemField(type, f)).map((f) => f.key);
    };
    expect(system('invoice')).toEqual(expect.arrayContaining(['kind', 'number', 'paid_amount']));
    expect(system('invoice')).not.toContain('due_date');
    expect(system('invoice_line')).toEqual([
      ...['net_amount', 'net_base', 'tax_category', 'tax_rate', 'posted_tax_code'],
    ]);
    expect(system('invoice_tax')).toEqual(
      typeByKey(schema, 'invoice_tax').fields.map((f) => f.key),
    );
    expect(system('company')).toEqual([]);
    const invoice = typeByKey(schema, 'invoice');
    expect(isSystemField(invoice, { id: newId(), key: 'status', type: 'text' })).toBe(false);
    const sample = typeByKey(sampleSchema(), 'sample_table');
    expect(sample.fields.filter((f) => isSystemField(sample, f))).toEqual([]);
  });

  it('registry helpers: documentTypeOf finds the type on a table', () => {
    const schema = invoiceSchema();
    expect(documentTypeOf(schema, 'rt_invoice')?.id).toBe(INVOICE_IDS.invoice);
    expect(documentTypeOf(schema, 'rt_invoice_line')?.id).toBe(INVOICE_IDS.line);
    expect(documentTypeOf(schema, 'rt_sample')).toBeNull();
    const low = '0190a5e0-0000-7000-8000-000000000001';
    schema.types.push(twin(typeByKey(schema, 'invoice'), low, 'low'));
    expect(documentTypeOf(schema, 'rt_invoice')?.id).toBe(low);
  });

  it('registry helpers: withDefaults gives a cleared value of a never empty column its default', () => {
    const line = typeByKey(withServicePlace(invoiceSchema()), 'invoice_line');
    const [place, supply] = [fieldOf(line, 'service_place').id, fieldOf(line, 'supply').id];
    const sent = { [place]: null, [supply]: null };
    expect(withDefaults(line, sent)).toEqual({ [place]: 'supplier', [supply]: null });
    expect(sent[place]).toBeNull();
    expect(withDefaults(line, { [place]: 'customer' })).toEqual({ [place]: 'customer' });
    expect(withDefaults(line, {})).toEqual({});
  });

  it('registry helpers: fieldOfColumn finds the field of a column', () => {
    const schema = invoiceSchema();
    const invoice = typeByKey(schema, 'invoice');
    expect(fieldOfColumn(invoice, 'legal_entity_id')?.key).toBe('legal_entity');
    expect(fieldOfColumn(invoice, 'invoice_id')).toBeNull();
    expect(fieldOfColumn(typeByKey(schema, 'company'), 'name')).toBeNull();
  });
});

describe('documentStatus', () => {
  const made: string[] = [];
  afterAll(async () => {
    for (const id of made.splice(0)) await purgeTenant(id);
  });
  interface Row {
    id: string;
    typeId: string;
  }
  interface World {
    tenant: TestTenant;
    draft: Row;
    posted: Row;
    reversed: Row;
    deleted: Row;
    line: Row;
    sample: Row;
  }
  const typeOfRow = `select type_id::text as t from tenant.`;
  /** A tenant of its own with an invoice in each state and a row on two other tables. */
  async function world(): Promise<World> {
    const tenant = await createTestTenant();
    made.push(tenant.tenantId);
    const t = tenant.tenantId;
    return inTenant(
      'client',
      tenant.target,
      t,
      async (c) => {
        const entity = await newEntity(c, t);
        const row = async (table: string, id: string): Promise<Row> => {
          const [r] = await c.query<{ t: string }>(`${typeOfRow}${table} where id = $1::uuid`, [
            id,
          ]);
          return { id, typeId: String(r?.t) };
        };
        const deleted = await draftInvoice(c, t, entity);
        await must(c, 'update tenant.rt_invoice set deleted_at = now() where id = $1::uuid', [
          deleted,
        ]);
        const posted = await closedInvoice(c, t, entity);
        const reversed = await closedInvoice(c, t, entity, 'reversed');
        const sample = { tenant_id: t, id: newId(), type_id: newId() };
        const { text, params } = insertSql('rt_sample', sample);
        await c.query(text, params);
        return {
          tenant,
          draft: await row('rt_invoice', await draftInvoice(c, t, entity)),
          posted: await row('rt_invoice', posted.invoice),
          reversed: await row('rt_invoice', reversed.invoice),
          deleted: await row('rt_invoice', deleted),
          line: await row('rt_invoice_line', posted.line),
          sample: { id: sample.id, typeId: sample.type_id },
        };
      },
      true,
    );
  }
  const statusOf = (w: World, typeId: string, id: string) =>
    getTenantDb(w.tenant.tenantId).read((tx) => documentStatus(tx, typeId, id));

  it('registry status: the status of a draft, a posted and a reversed document', async () => {
    const w = await world();
    for (const state of ['draft', 'posted', 'reversed'] as const) {
      expect(await statusOf(w, w[state].typeId, w[state].id)).toBe(state);
    }
  });

  it('registry status: the status of a stock move', async () => {
    const w = await world();
    const t = w.tenant.tenantId;
    const typeId = newId();
    const moves = await inTenant(
      'client',
      w.tenant.target,
      t,
      async (c) => {
        const entity = await newEntity(c, t);
        return {
          draft: await draftMove(c, t, { type_id: typeId }),
          posted: (await closedMove(c, t, entity, 'posted', { type_id: typeId })).move,
          reversed: (await closedMove(c, t, entity, 'reversed', { type_id: typeId })).move,
        };
      },
      true,
    );
    for (const state of ['draft', 'posted', 'reversed'] as const) {
      expect(await statusOf(w, typeId, moves[state])).toBe(state);
      expect(await statusOf(w, w.posted.typeId, moves[state])).toBeNull();
    }
  });

  it('registry status: null for an unknown, a deleted and a malformed id and another type', async () => {
    const w = await world();
    const { id, typeId } = w.posted;
    const none: [string, string, string][] = [
      ['an unknown id', typeId, newId()],
      ['a deleted one', w.deleted.typeId, w.deleted.id],
      ['a malformed id', typeId, 'x'],
      ['an empty id', typeId, ''],
      ['an id with a wrong digit', typeId, `${id.slice(0, -1)}G`],
      ['a malformed type', `' or true --`, id],
      ['another type', newId(), id],
      ['the type of another invoice', w.draft.typeId, id],
      ['a line', w.line.typeId, w.line.id],
      ['a type on another table', w.sample.typeId, w.sample.id],
    ];
    for (const [what, type, document] of none) {
      expect(await statusOf(w, type, document), what).toBeNull();
    }
  });

  it("registry status: null for another tenant's document", async () => {
    const [a, b] = [await world(), await world()];
    for (const state of ['draft', 'posted', 'reversed'] as const) {
      expect(await statusOf(a, b[state].typeId, b[state].id)).toBeNull();
      expect(await statusOf(b, b[state].typeId, b[state].id)).toBe(state);
    }
  });

  describe('countPostedDocuments and anyPostedDocuments', () => {
    it('registry count: whether there is one asks the same tables, and takes only a clear answer', async () => {
      const texts: string[] = [];
      const answering = (rows: unknown[]) => ({
        tenantId: newId(),
        query: async (text: string) => {
          texts.push(text);
          return rows;
        },
      });
      expect(await anyPostedDocuments(answering([{ found: true }]) as never)).toBe(true);
      expect(await anyPostedDocuments(answering([{ found: false }]) as never)).toBe(false);
      const asked = [...(texts[0] ?? '').matchAll(/from tenant\."(\w+)" where tenant_id = \$1/g)];
      const tables = TYPED_TABLES.filter((t) => t.document).map((t) => t.table);
      expect(asked.map((m) => m[1])).toEqual(tables);
      for (const rows of [[], [{ found: null }], [{ found: 0 }]]) {
        await expect(anyPostedDocuments(answering(rows) as never)).rejects.toThrow('no answer');
      }
    });

    it('registry count: asks every document table of the registry and adds them up', async () => {
      const texts: string[] = [];
      const query = async (text: string) => {
        texts.push(text);
        return [{ n: '12' }];
      };
      expect(await countPostedDocuments({ tenantId: newId(), query } as never)).toBe(12);
      expect(texts).toHaveLength(1);
      const asked = [...(texts[0] ?? '').matchAll(/from tenant\."(\w+)" where tenant_id = \$1/g)];
      const tables = TYPED_TABLES.filter((t) => t.document).map((t) => t.table);
      expect(asked.map((m) => m[1])).toEqual(tables);
    });

    /** The count as the app and as the staff role see it; both must agree. */
    const countOf = async (tenant: TestTenant): Promise<number> => {
      const counts = [];
      for (const role of ['client', 'admin'] as const) {
        const db = getTenantDb(tenant.tenantId, role);
        const count = await db.read(countPostedDocuments);
        expect(await db.read(anyPostedDocuments)).toBe(count > 0);
        counts.push(count);
      }
      expect(counts[0]).toBe(counts[1]);
      return counts[0] as number;
    };

    it('registry count: none in a tenant without documents or with drafts only', async () => {
      const tenant = await createTestTenant();
      made.push(tenant.tenantId);
      expect(await countOf(tenant)).toBe(0);
      await inTenant(
        'client',
        tenant.target,
        tenant.tenantId,
        async (c) => draftInvoice(c, tenant.tenantId, await newEntity(c, tenant.tenantId)),
        true,
      );
      expect(await countOf(tenant)).toBe(0);
    });

    it("registry count: posted and reversed ones of every type, never another tenant's", async () => {
      const [a, b] = [await world(), await world()];
      // Each invoice of `world` has a type of its own, as a tenant's own type on the table has.
      expect(a.posted.typeId).not.toBe(a.reversed.typeId);
      expect(await countOf(a.tenant)).toBe(2);
      const { tenantId, target } = b.tenant;
      await inTenant(
        'client',
        target,
        tenantId,
        async (c) => closedInvoice(c, tenantId, await newEntity(c, tenantId)),
        true,
      );
      expect(await countOf(b.tenant)).toBe(3);
      expect(await countOf(a.tenant)).toBe(2);
    });
  });
});
