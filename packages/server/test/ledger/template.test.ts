// The ledger's record types in the CRM template (step T18LS06; docs/design/part-18.md 3.1, 4.2): a
// tenant on the template publishes, `ledgerTypes` finds every type and field, each field is as the
// design has it, every column of the three tables has exactly one field, and a draft entry with two
// lines is made, changed and removed through the record store by a role that may do everything. A
// draft gets no number.
import { join } from 'node:path';
import type { ConfigDoc, LocalizedText } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { ACCOUNT_KINDS, REPORT_LINES } from '@erp/ledger';
import {
  type AccessPolicy,
  applyDeleteRules,
  createRecordStore,
  type FieldDef,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  ReferencedError,
  reconcileFieldSettings,
  type SchemaView,
  type Values,
} from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { isSystemField, schemaIssues } from '@erp/records/model';
import { insertRawRecord } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { type LedgerTypes, requireLedgerTypes } from '../../src/ledger/context.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const seedActor = { userId: null, staffId: null, requestId: 'test.ledger-template' };
const actor = { userId: newId(), staffId: null, requestId: 'test.ledger-template' };
const ALLOW = { allow: true };
/** A role without a limit: every action on every type, no field hidden or read-only. */
const everything: AccessPolicy = {
  types: {},
  all: { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, hidden: [], readonly: [] },
};

let tenant: TestTenant;
let db: TenantDb;
let schema: SchemaView;
let types: LedgerTypes;
let store: RecordStore;
let entity = '';

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: seeded.version }],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  schema = await publishedSchema(tenant.tenantId);
  types = requireLedgerTypes(schema);
  // What the job after a publish does: from here on a unique field is enforced.
  await reconcileFieldSettings({ db, schema });
  store = createRecordStore({ db, schema, policy: everything, actor });
  entity = (await ensureDefaultEntity(db, seedActor, { name: 'Books' })).id;
}, 60_000);
afterAll(async () => {
  if (tenant) await purgeTenant(tenant.tenantId);
});

const typeOf = (key: string): RecordTypeDef => {
  const found = schema.types.find((t) => t.key === key);
  if (!found) throw new Error(`no type ${key}`);
  return found;
};
const fieldOf = (type: string, key: string): FieldDef => {
  const found = typeOf(type).fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${type}.${key}`);
  return found;
};
/** Values by field key as the store takes them. */
const byId = (type: string, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k).id, v])) as Values;
const errorOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );
const issuesOf = async (p: Promise<unknown>) => {
  const e = await errorOf(p);
  if (!(e instanceof ValidationError)) throw e ?? new Error('expected a refusal');
  return e.issues;
};

/** `key type` of each field with its column, and what else it is: the tables of design 3.1. */
const ACCOUNT = [
  'number text number required',
  'name text name required',
  'kind choice kind required',
  'report_line choice report_line required',
  'sru_code text sru_code',
  'tax_code text tax_code',
  'active boolean active',
  'note longText note',
  'pack text pack_id system',
];
const ENTRY = [
  'kind choice kind system',
  'status choice status system',
  'number text number system',
  'legal_entity legalEntity legal_entity_id required',
  'entry_date date entry_date required',
  'description text description required',
  'reference text reference',
  'source text source system',
  'source_id text source_id system',
  'source_ref text source_ref system',
  'reverses reference reverses_id system > ledger_entry',
  'reversed_by reference reversed_by_id system > ledger_entry',
  'currency text currency system',
  'total money total system',
  'posted_at dateTime posted_at system',
  'posted_by user posted_by system',
  'attachments attachment -',
];
const LINE = [
  'entry reference entry_id required indexed > ledger_entry cascade',
  'position number position',
  'account reference account_id required indexed > ledger_account block',
  'description text description',
  'debit money debit',
  'credit money credit',
  'amount_currency money amount_currency',
  'cost_center reference cost_center_id indexed > ledger_cost_center block',
  'project reference project_id indexed > ledger_project block',
  'partner reference partner_id indexed > company block',
  'vat_number text vat_number',
  'tax_code text tax_code',
  'legal_entity legalEntity legal_entity_id system',
  'entry_date date entry_date system',
  'entry_kind text entry_kind system',
  'entry_number text entry_number system',
  'posted boolean posted system',
  'balance money balance system',
  'vat_role choice vat_role system',
];
const DIMENSION = ['name text - required', 'code text - unique', 'active boolean -'];
const DESIGN: Record<string, { table?: string; label: string; fields: string[] }> = {
  ledger_account: { table: 'rt_ledger_account', label: 'name', fields: ACCOUNT },
  ledger_entry: { table: 'rt_ledger_entry', label: 'number', fields: ENTRY },
  ledger_line: { table: 'rt_ledger_line', label: 'description', fields: LINE },
  ledger_cost_center: { label: 'name', fields: DIMENSION },
  ledger_project: { label: 'name', fields: DIMENSION },
};
const described = (type: RecordTypeDef): string[] =>
  type.fields.map((f) =>
    [
      `${f.key} ${f.type} ${f.column ?? '-'}`,
      ...(f.required ? ['required'] : []),
      ...(isSystemField(type, f) ? ['system'] : []),
      ...(f.indexed ? ['indexed'] : []),
      ...(f.unique ? ['unique'] : []),
      ...(f.targetTypeId ? ['>', schema.types.find((t) => t.id === f.targetTypeId)?.key] : []),
      ...(f.onDelete ? [f.onDelete] : []),
    ].join(' '),
  );

describe('the ledger types of the CRM template', () => {
  it('publish, and ledgerTypes finds every type and every field', async () => {
    expect((await getPublished(db))?.version).toBe(1);
    expect(schemaIssues(schema)).toEqual([]);
    const found = [types.account, types.entry, types.line, types.costCenter, types.project];
    for (const one of found) {
      const type = one?.type as RecordTypeDef;
      // `attachments` is the one field no ledger code needs.
      const wanted = type.fields.filter((f) => f.key !== 'attachments').map((f) => [f.key, f.id]);
      expect(one?.f, type.key).toEqual(Object.fromEntries(wanted));
    }
    expect(found.map((one) => one?.type.key)).toEqual([
      'ledger_account',
      'ledger_entry',
      'ledger_line',
      'ledger_cost_center',
      'ledger_project',
    ]);
  });

  it('have the fields of design 3.1: key, type, column, required, system, target, delete rule', () => {
    for (const [key, { table, label, fields }] of Object.entries(DESIGN)) {
      const type = typeOf(key);
      expect([type.storage, type.table], key).toEqual(
        table ? ['table', table] : ['json', undefined],
      );
      expect(type.labelFieldId, key).toBe(fieldOf(key, label).id);
      expect(described(type), key).toEqual(fields);
    }
  });

  it('every column of the catalog has exactly one field', async () => {
    // The ten columns of every record table, and the values of fields without a column.
    const common = [
      ...['tenant_id', 'id', 'type_id', 'owner_id', 'created_at', 'created_by'],
      ...['updated_at', 'updated_by', 'version', 'deleted_at', 'extra'],
    ];
    for (const key of ['ledger_account', 'ledger_entry', 'ledger_line']) {
      const type = typeOf(key);
      const rows = await withConn('migrator', tenant.target, (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = to_regclass('tenant.' || $1::text) and attnum > 0
              and not attisdropped`,
          [type.table],
        ),
      );
      const columns = rows.map((r) => r.name).filter((name) => !common.includes(name));
      expect(columns.length, key).toBeGreaterThan(0);
      const mapped = type.fields.flatMap((f) => {
        if (f.column === undefined) return [];
        return f.type === 'money' ? [f.column, `${f.column}_currency`] : [f.column];
      });
      expect(mapped.sort(), key).toEqual(columns.sort());
    }
  });

  it('the report lines, kinds and other choices are those of the ledger', () => {
    const optionsOf = (type: string, key: string) => {
      const { id } = fieldOf(type, key);
      const body = crm.doc.objects.find((o) => o.id === id)?.body;
      return (body as { options: { id: string; label: LocalizedText }[] }).options;
    };
    const idsOf = (type: string, key: string) => optionsOf(type, key).map((o) => o.id);
    expect(optionsOf('ledger_account', 'report_line')).toEqual(
      REPORT_LINES.map((l) => ({ id: l.key, label: l.label })),
    );
    expect(idsOf('ledger_account', 'kind')).toEqual([...ACCOUNT_KINDS]);
    expect(idsOf('ledger_entry', 'kind')).toEqual([
      'manual',
      'opening',
      'reversal',
      'invoice',
      'credit_note',
      'payment',
      'payment_void',
    ]);
    expect(idsOf('ledger_entry', 'status')).toEqual(['draft', 'posted', 'reversed']);
    expect(idsOf('ledger_line', 'vat_role')).toEqual([
      'sales_base',
      'sales_tax',
      'purchase_base',
      'purchase_tax',
    ]);
  });

  it('no number is counted across the type, and the entry takes its own when it is posted', () => {
    // Two packs may use one account number (design L3); the index of 1800 is the rule.
    expect(fieldOf('ledger_account', 'number')).not.toHaveProperty('unique');
    expect(fieldOf('ledger_account', 'number')).not.toHaveProperty('autoNumber');
    // One series per entity and fiscal year (design D6). `at: 'post'`: a draft has no number, which
    // the cases of a draft below hold.
    expect(fieldOf('ledger_entry', 'number').autoNumber).toEqual({
      pattern: 'JE-{FY}-{seq:6}',
      perFieldId: fieldOf('ledger_entry', 'legal_entity').id,
      dateFieldId: fieldOf('ledger_entry', 'entry_date').id,
      at: 'post',
    });
    const numbered = schema.types
      .filter((t) => t.key.startsWith('ledger_'))
      .flatMap((t) => t.fields.filter((f) => f.autoNumber).map((f) => `${t.key}.${f.key}`));
    expect(numbered).toEqual(['ledger_entry.number']);
  });

  it('their permanent ids are 18001 to 18005 with fields 18n01 and up, each used once', () => {
    const P = '0190f200-0000-7000-8000-0000000';
    Object.keys(DESIGN).forEach((key) => {
      const type = typeOf(key);
      const n = ['account', 'entry', 'line', 'cost_center', 'project'].indexOf(key.slice(7)) + 1;
      expect(type.id, key).toBe(`${P}1800${n}`);
      expect(type.fields.map((f) => f.id)).toEqual(
        type.fields.map((_, i) => `${P}18${n}${String(i + 1).padStart(2, '0')}`),
      );
    });
    const ids = crm.doc.objects.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/** An account of the pack `se`; written without the store, because nothing fills the pack yet. */
const newAccount = async (number: string): Promise<string> =>
  (
    await insertRawRecord(
      db,
      types.account.type.id,
      byId('ledger_account', {
        number,
        name: `Account ${number}`,
        kind: 'asset',
        report_line: 'bs.assets.cash',
        pack: 'se',
      }),
      { schema },
    )
  ).id;
const create = (type: string, values: Record<string, unknown>): Promise<RecordRow> =>
  store.create(typeOf(type).id, { values: byId(type, values) });
const update = (type: string, row: RecordRow, values: Record<string, unknown>) =>
  store.update(typeOf(type).id, row.id, {
    expectedVersion: row.version,
    values: byId(type, values),
  });
const remove = (type: string, id: string, expectedVersion = 1) =>
  store.remove(typeOf(type).id, id, { expectedVersion });
const read = (type: string, id: string) => store.get(typeOf(type).id, id);
const sek = (amount: number) => ({ amount, currency: 'SEK' });

describe('a draft entry through the record store', () => {
  it('is made with two lines, changed and removed, and gets no number', async () => {
    const [bank, cash] = [await newAccount('1930'), await newAccount('1910')];
    const today = new Date().toISOString().slice(0, 10);
    // `number`, `kind` and `status` are the system's: what a caller sends for them is dropped.
    const entry = await create('ledger_entry', {
      legal_entity: entity,
      description: 'Cash to the bank',
      number: 'JE-2026-000001',
      kind: 'invoice',
      status: 'posted',
    });
    const { entry: e } = types;
    expect(entry.values[e.f.status]).toBe('draft');
    expect(entry.values[e.f.kind]).toBe('manual');
    expect(entry.values[e.f.number] ?? null).toBeNull();
    expect([today, new Date().toISOString().slice(0, 10)]).toContain(entry.values[e.f.entry_date]);

    const debit = await create('ledger_line', {
      entry: entry.id,
      position: 1,
      account: bank,
      debit: sek(12500),
      description: 'In',
    });
    const credit = await create('ledger_line', {
      entry: entry.id,
      position: 2,
      account: cash,
      credit: sek(12500),
      entry_number: 'JE-2026-000001',
    });
    const { f } = types.line;
    expect(debit.values[f.debit]).toEqual(sek(12500));
    expect(credit.values[f.credit]).toEqual(sek(12500));
    expect(credit.values[f.posted]).toBe(false);
    expect(credit.values[f.entry_number] ?? null).toBeNull();

    const renamed = await update('ledger_entry', entry, {
      description: 'Cash to the bank, March',
      reference: 'R-7',
    });
    expect(renamed.version).toBe(2);
    expect(renamed.values).toMatchObject(
      byId('ledger_entry', { description: 'Cash to the bank, March', reference: 'R-7' }),
    );
    expect(renamed.values[e.f.number] ?? null).toBeNull();
    const smaller = await update('ledger_line', debit, { debit: sek(9900) });
    expect(smaller.values[f.debit]).toEqual(sek(9900));

    // One line goes by hand, the other with its entry (`cascade`, by the delete rules' job).
    await remove('ledger_line', debit.id, 2);
    expect(await read('ledger_line', debit.id)).toBeNull();
    await remove('ledger_entry', entry.id, 2);
    expect(await read('ledger_entry', entry.id)).toBeNull();
    const done = await applyDeleteRules(
      { db, schema },
      { typeId: e.type.id, recordId: entry.id, limit: 10 },
    );
    expect(done).toEqual({ handled: 1, more: false });
    expect(await read('ledger_line', credit.id)).toBeNull();
  });

  it('an account, a cost centre, a project and a partner stay while a line names them', async () => {
    const account = await newAccount('1940');
    const costCenter = (await create('ledger_cost_center', { name: 'North', code: 'N' })).id;
    const project = (await create('ledger_project', { name: 'Bridge', code: 'N' })).id;
    const partner = (await create('company', { name: 'Acme' })).id;
    const entry = await create('ledger_entry', { legal_entity: entity, description: 'Dimensions' });
    const line = await create('ledger_line', {
      entry: entry.id,
      account,
      debit: sek(100),
      cost_center: costCenter,
      project,
      partner,
    });
    const targets = [
      ['ledger_account', account],
      ['ledger_cost_center', costCenter],
      ['ledger_project', project],
      ['company', partner],
    ] as const;
    for (const [type, id] of targets) {
      expect(await errorOf(remove(type, id)), type).toBeInstanceOf(ReferencedError);
      expect(await read(type, id), type).not.toBeNull();
    }
    await remove('ledger_line', line.id);
    for (const [type, id] of targets) {
      await remove(type, id);
      expect(await read(type, id), type).toBeNull();
    }
  });

  it('keeps the documents of an entry in a field without a column', async () => {
    const file = newId();
    await withConn('migrator', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
         values ($1::uuid, $2::uuid, 'attachment', 'receipt.pdf', 'application/pdf', 10, 'clean',
                 $3::uuid)`,
        [tenant.tenantId, file, actor.userId],
      );
      await c.query('commit');
    });
    const values = { legal_entity: entity, description: 'With a receipt', attachments: [file] };
    const entry = await create('ledger_entry', values);
    const stored = await read('ledger_entry', entry.id);
    expect(stored?.values[fieldOf('ledger_entry', 'attachments').id]).toEqual([file]);
  });
});

describe('the two dimension types', () => {
  it.each(['ledger_cost_center', 'ledger_project'])(
    '%s: a new one is active, its code is used once',
    async (type) => {
      const one = await create(type, { name: 'One', code: 'A1' });
      expect(one.values[fieldOf(type, 'active').id]).toBe(true);
      const off = await update(type, one, { active: false });
      expect(off.values[fieldOf(type, 'active').id]).toBe(false);
      expect(await issuesOf(create(type, { name: 'Two', code: 'A1' }))).toEqual([
        { path: fieldOf(type, 'code').id, code: 'not_unique' },
      ]);
      expect((await create(type, { name: 'Two', code: 'A2' })).version).toBe(1);
    },
  );
});
