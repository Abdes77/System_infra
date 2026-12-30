// The invoice types the tests of the document tables use (docs/design/part-15.md 3.2): a small
// `company` json type and one type on each invoice table, every column mapped. `invoiceSchema`
// gives them as the record store takes them, `invoiceDoc` as the objects of a configuration
// document. Only a template may bring these types (configuration.md §4.2): a test that publishes
// puts `invoiceDoc()` into a template layer, never into the tenant's own document. Below them:
// `documentWorld`, a tenant with a legal entity and these types, and two connections that wait for
// each other (`hold`, `untilBlockedBy`), for the tests of the writes on documents. Last, a posting
// with its number (`numberAt`, `postNumbered`).
import { commitChange, getTenantDb, type TenantWriteTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { inTenant } from '../../../db/test/contract/support.ts';
import { newEntity, OK, postOutcome } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { createRecordStore } from '../../src/index.ts';
import {
  lockDocument,
  type SystemCtx,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
} from '../../src/system.ts';

export interface InvoiceTypeIds {
  company: string;
  invoice: string;
  line: string;
  tax: string;
}
export const INVOICE_IDS: InvoiceTypeIds = {
  company: '0190a5e0-0000-7000-8000-0000000f0100',
  invoice: '0190a5e0-0000-7000-8000-0000000f0200',
  line: '0190a5e0-0000-7000-8000-0000000f0300',
  tax: '0190a5e0-0000-7000-8000-0000000f0400',
};

type Spec = [key: string, type: FieldDef['type'], column: string, more?: Partial<FieldDef>];
const choice = (...ids: string[]): Partial<FieldDef> => ({ options: ids.map((id) => ({ id })) });
const plain = (type: FieldDef['type'], ...columns: string[]): Spec[] =>
  columns.map((c) => [c, type, c]);
const required = { required: true };
const indexed = { indexed: true };

const invoiceFields = (ids: InvoiceTypeIds): Spec[] => [
  ['kind', 'choice', 'kind', choice('invoice', 'credit_note')],
  ['status', 'choice', 'status', choice('draft', 'posted', 'reversed')],
  ['number', 'text', 'number'],
  ['legal_entity', 'legalEntity', 'legal_entity_id', required],
  ['customer', 'reference', 'customer_id', { ...indexed, targetTypeId: ids.company }],
  ['credits', 'reference', 'credits_id', { ...indexed, targetTypeId: ids.invoice }],
  ...plain('date', 'issue_date', 'delivery_date', 'due_date'),
  ...plain('text', 'currency', 'buyer_reference', 'order_reference'),
  ['note', 'longText', 'note'],
  ...plain('text', 'buyer_name', 'buyer_vat_number', 'buyer_registration_number'),
  ...plain('text', 'buyer_country', 'buyer_peppol_id'),
  ['buyer_address', 'longText', 'buyer_address'],
  ['buyer_email', 'email', 'buyer_email'],
  ...plain('text', 'seller_name', 'seller_vat_number', 'seller_registration_number'),
  ...plain('text', 'seller_country', 'seller_peppol_id', 'payment_account', 'payment_reference'),
  ['seller_address', 'longText', 'seller_address'],
  ['exchange_rate', 'number', 'exchange_rate'],
  ...plain('money', 'net_total', 'tax_total', 'total'),
  ...plain('money', 'net_total_base', 'tax_total_base', 'total_base'),
  ...plain('money', 'paid_amount', 'credited_amount', 'open_amount'),
  ['payment_state', 'choice', 'payment_state', choice('open', 'partial', 'paid')],
  ['render_state', 'choice', 'render_state', choice('pending', 'done', 'failed')],
  ['delivery_state', 'choice', 'delivery_state', choice('sending', 'sent', 'delivered', 'failed')],
  ['posted_at', 'dateTime', 'posted_at'],
  ['posted_by', 'user', 'posted_by'],
];

const parentField = (ids: InvoiceTypeIds, more: Partial<FieldDef> = {}): Spec => [
  'invoice',
  'reference',
  'invoice_id',
  { ...indexed, targetTypeId: ids.invoice, onDelete: 'cascade', ...more },
];

const lineFields = (ids: InvoiceTypeIds): Spec[] => [
  parentField(ids, required),
  ['position', 'number', 'position'],
  // The type `product` comes with the invoicing template (T15I).
  ['product', 'reference', 'product_id'],
  ['description', 'text', 'description', required],
  ['quantity', 'number', 'quantity', required],
  ['unit', 'choice', 'unit', choice('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')],
  ['unit_price', 'money', 'unit_price', required],
  ['discount_percent', 'number', 'discount_percent'],
  ['tax_code', 'text', 'tax_code'],
  ['supply', 'choice', 'supply', choice('goods', 'services')],
  ...plain('money', 'net_amount', 'net_base'),
  ['tax_category', 'text', 'tax_category'],
  ['tax_rate', 'number', 'tax_rate'],
  ['posted_tax_code', 'text', 'posted_tax_code'],
];

const taxFields = (ids: InvoiceTypeIds): Spec[] => [
  parentField(ids),
  ...plain('text', 'tax_code', 'category'),
  ['rate', 'number', 'rate'],
  ...plain('money', 'taxable', 'tax', 'taxable_base', 'tax_base'),
  ['exemption_code', 'text', 'exemption_code'],
  ['exemption_text', 'longText', 'exemption_text'],
];

/**
 * The id of the n-th field of a type: the type's id with `8` in the place of the version, so it is
 * never an id of `newId()`, and with the number behind it.
 */
const fieldId = (typeId: string, n: number): string =>
  `${typeId.slice(0, 14)}8${n.toString(16).padStart(3, '0')}${typeId.slice(18)}`;

function tableType(id: string, key: string, table: string, specs: Spec[]): RecordTypeDef {
  const fields = specs.map(
    ([fieldKey, type, column, more], i): FieldDef => ({
      id: fieldId(id, i + 1),
      key: fieldKey,
      type,
      column,
      ...more,
    }),
  );
  return { id, key, storage: 'table', table, fields };
}

/** A sound schema with the three invoice types and `company`. */
export function invoiceSchema(over: Partial<InvoiceTypeIds> = {}): SchemaView {
  const ids = { ...INVOICE_IDS, ...over };
  const invoice = tableType(ids.invoice, 'invoice', 'rt_invoice', invoiceFields(ids));
  return {
    types: [
      {
        id: ids.company,
        key: 'company',
        storage: 'json',
        labelFieldId: fieldId(ids.company, 1),
        fields: [{ id: fieldId(ids.company, 1), key: 'name', type: 'text' }],
      },
      { ...invoice, labelFieldId: fieldOf(invoice, 'number').id },
      tableType(ids.line, 'invoice_line', 'rt_invoice_line', lineFields(ids)),
      tableType(ids.tax, 'invoice_tax', 'rt_invoice_tax', taxFields(ids)),
    ],
  };
}

/**
 * Maps `service_place` on the lines, as a template of a later version does: the column is optional
 * (migration 1516), and `invoiceSchema` is the schema from before it.
 */
export function withServicePlace(schema: SchemaView): SchemaView {
  const line = typeByKey(schema, 'invoice_line');
  line.fields.push({
    id: fieldId(line.id, 0x100),
    key: 'service_place',
    type: 'choice',
    column: 'service_place',
    ...choice('supplier', 'customer'),
  });
  return schema;
}

/** The columns of US sales tax (migration 1540) by the key of their type, all optional. */
const US_TAX: Record<string, Spec[]> = {
  invoice: [
    ...plain('text', 'buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'),
    ['tax_state', 'choice', 'tax_state', choice('none', 'waiting', 'failed')],
    ...plain('text', 'tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'),
  ],
  invoice_line: [['credits_line', 'reference', 'credits_line_id']],
  invoice_tax: [
    ['line', 'reference', 'line_id'],
    [
      'jurisdiction_level',
      'choice',
      'jurisdiction_level',
      choice('country', 'state', 'county', 'city', 'district'),
    ],
    ...plain('text', 'jurisdiction_region', 'jurisdiction_name', 'jurisdiction_code'),
    ...plain('text', 'taxability_reason'),
  ],
};

/** Maps the columns of migration 1540, as a template of a later version does. */
export function withUsTax(schema: SchemaView): SchemaView {
  const line = typeByKey(schema, 'invoice_line').id;
  for (const [key, specs] of Object.entries(US_TAX)) {
    const type = typeByKey(schema, key);
    specs.forEach(([fieldKey, fieldType, column, more], i) => {
      type.fields.push({
        id: fieldId(type.id, 0x200 + i),
        key: fieldKey,
        type: fieldType,
        column,
        ...(fieldType === 'reference' ? { targetTypeId: line } : {}),
        ...more,
      });
    });
  }
  return schema;
}

/** An object of a configuration document, as plain JSON. */
export interface DocObject {
  id: string;
  kind: 'record_type' | 'field';
  key: string;
  rev: number;
  body: Record<string, unknown>;
}

/** The types of `invoiceSchema`, or of `schema`, as the objects of a configuration document. */
export function invoiceDoc(
  ids: Partial<InvoiceTypeIds> = {},
  schema: SchemaView = invoiceSchema(ids),
): DocObject[] {
  const name = (key: string) => ({ en: key.replaceAll('_', ' ') });
  return schema.types.flatMap(({ id, key, fields, ...type }): DocObject[] => [
    {
      id,
      kind: 'record_type',
      key,
      rev: 1,
      body: { name: name(key), pluralName: name(key), ...type },
    },
    ...fields.map(
      ({ id: field, key: fieldKey, options, ...rest }, i): DocObject => ({
        id: field,
        kind: 'field',
        key: fieldKey,
        rev: 1,
        body: {
          typeId: id,
          name: name(fieldKey),
          order: i + 1,
          ...rest,
          ...(options ? { options: options.map((o) => ({ id: o.id, label: name(o.id) })) } : {}),
        },
      }),
    ),
  ]);
}

/** The type with this key; throws when the schema has none. */
export function typeByKey(schema: SchemaView, key: string): RecordTypeDef {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`no type ${key}`);
  return type;
}

/** The field with this key; throws when the type has none. */
export function fieldOf(type: RecordTypeDef, key: string): FieldDef {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key} on ${type.key}`);
  return field;
}

export type Sent = Record<string, unknown>;
/** Values by field key as values by field id. */
export const byId = (type: RecordTypeDef, values: Sent): never =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k).id, v])) as never;

/** Who writes in `documentWorld` and in `asSystem`. */
export const actor = { userId: newId(), staffId: null, requestId: 'test.documents' };
/** The date of the invoices of `documentWorld`. */
export const ISSUED = '2026-03-15';

/**
 * A new tenant, noted in `tenants` for the caller to purge, with a legal entity and the invoice
 * types, `change` applied to their schema; the makers write through the record store as the system.
 */
export async function documentWorld(
  tenants: TestTenant[],
  change: (schema: SchemaView) => void = () => {},
) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  const schema = invoiceSchema();
  change(schema);
  const [company, invoice, line, tax] = ['company', 'invoice', 'invoice_line', 'invoice_tax'].map(
    (k) => typeByKey(schema, k),
  ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef, RecordTypeDef];
  /** As the owner of the tables: a second connection, committed. */
  const owner = <T>(fn: Parameters<typeof inTenant<T>>[3]) =>
    inTenant('admin', tenant.target, tenant.tenantId, fn, true);
  const entity = await owner((c) => newEntity(c, tenant.tenantId));
  const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
  const newCompany = async () => (await store.create(company.id, { values: {} })).id;
  // The first write of a tenant adds its row in `hosting.tenants`, on which every other write waits
  // until it is committed.
  await newCompany();
  return {
    tenant,
    db,
    schema,
    company,
    invoice,
    line,
    tax,
    entity,
    owner,
    store,
    newCompany,
    draft: async (values: Sent = {}) =>
      (
        await store.create(invoice.id, {
          values: byId(invoice, { legal_entity: entity, issue_date: ISSUED, ...values }),
        })
      ).id,
    addLine: async (invoiceId: string, values: Sent = {}) =>
      (
        await store.create(line.id, {
          values: byId(line, {
            invoice: invoiceId,
            description: 'Work',
            quantity: 1,
            unit_price: { amount: 100, currency: 'EUR' },
            ...values,
          }),
        })
      ).id,
    /** Posts a draft as the system does. */
    post: async (id: string): Promise<void> => {
      const got = await owner((c) => postOutcome(c, id));
      if (got !== OK) throw new Error(`the draft was not posted: ${got}`);
    },
    /** What the database holds of a record: the row, its history, its audit rows and its links. */
    everything: (type: RecordTypeDef, id: string) =>
      owner(async (c) => ({
        row: (
          await c.query<{ row: Sent }>(
            `select to_jsonb(r) as row from tenant.${type.table} r where id = $1`,
            [id],
          )
        )[0]?.row,
        history: await c.query(
          `select version, action, changes from tenant.record_versions where record_id = $1
            order by version`,
          [id],
        ),
        audit: await c.query(
          `select count(*)::int as n from (
             select object_id from tenant.audit_log union all
             select object_id from tenant.audit_log_v2) a where object_id = $1::text`,
          [id],
        ),
        links: await c.query(
          `select field_id::text, to_record_id::text from tenant.record_links
            where from_record_id = $1 order by 1`,
          [id],
        ),
      })),
  };
}
export type DocumentWorld = Awaited<ReturnType<typeof documentWorld>>;

/**
 * `count` lines of a draft as a user wrote them, put in with one statement and without their trail:
 * the start of a case about many lines. Answers their ids by position, 1 to `count`.
 */
export async function plantLines(
  w: DocumentWorld,
  invoiceId: string,
  count: number,
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  await w.owner((c) =>
    c.query(
      `insert into tenant.rt_invoice_line (tenant_id, id, type_id, invoice_id, position,
              description, quantity, unit_price, unit_price_currency)
       select $1::uuid, e.id::uuid, $2::uuid, $3::uuid, e.n, 'Work ' || e.n, 1, 100 + e.n, 'EUR'
         from jsonb_array_elements_text($4::jsonb) with ordinality as e(id, n)`,
      [w.tenant.tenantId, w.line.id, invoiceId, JSON.stringify(ids)],
    ),
  );
  return ids;
}

/** A transaction of the system on a connection of its own, held open between two steps. */
export async function hold(
  w: DocumentWorld,
  first: (tx: TenantWriteTx) => Promise<unknown>,
  second: (tx: TenantWriteTx) => Promise<unknown> = async () => {},
) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let ready: (pid: number) => void = () => {};
  const started = new Promise<number>((r) => {
    ready = r;
  });
  const done = commitChange(w.db, {
    actor,
    action: 'test.hold',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await first(tx);
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      ready(Number(me?.pid));
      await gate;
      await second(tx);
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.hold', payload: {} }],
  });
  const pid = await Promise.race([started, done.then(() => Promise.reject(new Error('ended')))]);
  return {
    pid,
    /** Lets the holder go on, and answers when it is committed. */
    commit: () => {
      release();
      return done;
    },
  };
}

/** Waits until a backend of the app's role waits for a lock that backend `pid` holds. */
export async function untilBlockedBy(w: DocumentWorld, pid: number): Promise<void> {
  const until = Date.now() + 4_000;
  while (Date.now() < until) {
    // As the role of the writes: `pg_stat_activity` shows a role its own backends only.
    const [row] = await inTenant('client', w.tenant.target, null, (c) =>
      c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where wait_event_type = 'Lock' and $1::int = any(pg_blocking_pids(pid))`,
        [pid],
      ),
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('nothing ever waited for the holder');
}

/** One change of `w` whose `apply` is `fn`, with what a system write (store/documents.ts) takes. */
export const asSystem = <T>(
  w: DocumentWorld,
  fn: (c: SystemCtx) => Promise<T>,
  over: Partial<SystemCtx> = {},
): Promise<T> =>
  commitChange(w.db, {
    actor,
    action: 'test.system',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => fn({ tx, schema: w.schema, actor, ...over }),
    audit: () => ({}),
    events: () => [{ topic: 'test.system', payload: {} }],
  });

type AutoNumber = NonNullable<FieldDef['autoNumber']>;
/** An `autoNumber` that names the fields it counts by with their keys. */
export type Numbering = Omit<AutoNumber, 'dateFieldId' | 'perFieldId'> & {
  date?: string;
  per?: string;
};
/** A number at posting, by company and fiscal year of the issue date. */
export const BY_FISCAL_YEAR: Numbering = {
  at: 'post',
  pattern: 'INV-{FY}-{seq:6}',
  date: 'issue_date',
  per: 'legal_entity',
};

/** `numbering` as the `autoNumber` of a field of `type`. */
export const autoNumberOf = (
  type: RecordTypeDef,
  { date, per, ...rest }: Numbering,
): AutoNumber => ({
  ...rest,
  ...(date === undefined ? {} : { dateFieldId: fieldOf(type, date).id }),
  ...(per === undefined ? {} : { perFieldId: fieldOf(type, per).id }),
});

/** A change of the schema that numbers the invoices as `numbering` says. */
export const numberAt =
  (numbering: Numbering) =>
  (schema: SchemaView): void => {
    const invoice = typeByKey(schema, 'invoice');
    fieldOf(invoice, 'number').autoNumber = autoNumberOf(invoice, numbering);
  };

/**
 * Posts a draft in one change as a posting does: the document locked, its number taken, the system
 * columns written; answers the number. `before` runs when the number is taken and not written yet;
 * `schema` is the published one of the posting, default the world's.
 */
export const postNumbered = (
  w: DocumentWorld,
  id: string,
  opts: { schema?: SchemaView; before?: (value: string) => unknown } = {},
): Promise<string> =>
  asSystem(
    w,
    async (c) => {
      const row = await lockDocument(c, w.invoice.id, id);
      if (row === null) throw new Error('no such document');
      const taken = await takePostingNumber(c, w.invoice.id, row);
      await opts.before?.(taken.value);
      await writeSystemColumns(c, w.invoice.id, id, {
        ...byId(w.invoice, {
          status: 'posted',
          posted_at: `${ISSUED}T10:00:00.000Z`,
          posted_by: actor.userId,
        }),
        [taken.fieldId]: taken.value,
      });
      return taken.value;
    },
    { schema: opts.schema ?? w.schema },
  );

/** The counters of number patterns the tenant has: scope to next value. */
export const scopesOf = async (w: DocumentWorld): Promise<Record<string, number>> =>
  Object.fromEntries(
    (
      await w.owner((c) =>
        c.query<{ scope: string; next: number }>(
          'select scope, next_value::int as next from tenant.record_counter_scopes',
        ),
      )
    ).map((r) => [r.scope, Number(r.next)]),
  );
