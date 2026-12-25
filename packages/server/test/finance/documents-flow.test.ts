// The whole flow of a document (docs/design/part-15.md section 5; step T15DS11), on the database
// and with the server's own functions: a tenant on a template with the invoice types, drafts made
// by a member, the posting, its files, the period locks, the reversal, the deletions, and a line
// write, two postings and a locking at once. `post` below is the order in which every posting of a
// document works; parts 16 to 18 copy it.
//
// One workspace for all cases. Each case makes its own company, customer and documents, so the
// cases pass alone and in any order.
import type { ConfigObject } from '@erp/config';
import {
  type Actor,
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  type Json,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  ConflictError,
  createRecordStore,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { lockEntityCurrency } from '@erp/records/entities';
import {
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { testIndexTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  autoNumberOf,
  BY_FISCAL_YEAR,
  byId,
  fieldOf,
  invoiceSchema,
  type Sent,
  typeByKey,
} from '../../../records/test/documents/support.ts';
import { assertPeriodOpen, lockPeriod, reopenPeriod } from '../../src/finance/periods.ts';
import {
  DocumentRenderConflict,
  documentRenders,
  renderDownloadAllowed,
  storeDocumentFile,
} from '../../src/finance/renders.ts';
import { registerServerJobs } from '../../src/index.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { addEntity, inTenant, may } from '../money/numbering-support.ts';
import {
  INVOICE_TEMPLATE_ID,
  type InvoiceWorkspace,
  invoiceWorkspace,
} from './invoice-template.ts';

// ---------- the workspace ----------

const [company, invoice, line, tax] = ['company', 'invoice', 'invoice_line', 'invoice_tax'].map(
  (key) => typeByKey(invoiceSchema(), key),
) as [RecordTypeDef, RecordTypeDef, RecordTypeDef, RecordTypeDef];
/** The id of a field of the template, by key. */
const f = (type: RecordTypeDef, key: string): string => fieldOf(type, key).id;

/** The tenant's own fields: a stored formula over the total, and the customer's sum of its invoices. */
const TWICE = newId();
const INVOICED = newId();
const computed = (id: string, typeId: string, key: string, body: object) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order: 90, type: 'money', computed: body },
  }) as ConfigObject;
/** The tenant numbers its invoices by company and fiscal year, at posting. */
const NUMBERED = {
  id: f(invoice, 'number'),
  kind: 'field',
  key: 'number',
  rev: 1,
  base: { layer: INVOICE_TEMPLATE_ID, rev: 1 },
  patch: { set: { '/autoNumber': autoNumberOf(invoice, BY_FISCAL_YEAR) } },
} as unknown as ConfigObject;

const rules = Object.fromEntries([company, invoice, line, tax].map((t) => [t.id, may]));
const roles = {
  admin: { customize: true, rules },
  /** Never sees the total of an invoice. */
  clerk: {
    rules: { ...rules, [invoice.id]: { ...may, fields: { [f(invoice, 'total')]: 'hidden' } } },
  },
};
type Role = keyof typeof roles;

const app = testApp();
let ws: InvoiceWorkspace<Role>;
/** The published schema, as the server reads it. */
let schema: SchemaView;
/** Runs what is queued, the events of earlier cases too; answers the runs, and none has failed. */
async function runJobs(): Promise<string[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 5_000 });
  expect(ran.filter((r) => !['done', 'skipped', 'again'].includes(r.outcome))).toEqual([]);
  return ran.map((r) => r.job);
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await invoiceWorkspace({
    roles,
    features: ['records.csv', 'records.search', 'records.history'],
    objects: [
      NUMBERED,
      computed(TWICE, invoice.id, 'x_twice', { formula: 'total + total' }),
      computed(INVOICED, company.id, 'x_invoiced', { formula: 'SUM(invoice.total)', stored: true }),
    ],
  });
  schema = await defaultSchemaOf(ws.tenantId);
  await runJobs();
}, 180_000);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  if (ws) await purgeTenant(ws.tenantId);
}, 120_000);

// ---------- a member's calls ----------

interface Answer {
  code: string;
  issues?: { path: string; code: string }[];
}
const call = async <T>(role: Role, path: string, input: unknown): Promise<T> => {
  const got = await app.as(ws.members[role].session, ws.host).call(path, input);
  if (got.status !== 200) throw Object.assign(new Error(path), { refused: got.data });
  return got.data as T;
};
/** What a caller learns of a call that is refused. */
const refusalOf = (run: Promise<unknown>): Promise<Answer> =>
  run.then(
    () => ({ code: 'ok' }),
    (error: { refused?: { code: string; data?: { issues?: Answer['issues'] } } }) => {
      if (!error.refused) throw error;
      const { code, data } = error.refused;
      return { code, ...(data?.issues ? { issues: data.issues } : {}) };
    },
  );
const invalid = (path: string, code: string): Answer => ({
  code: 'VALIDATION',
  issues: [{ path, code }],
});

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const create = async (type: RecordTypeDef, values: Sent): Promise<RecordRow> =>
  call('admin', 'records.create', { typeId: type.id, values: byId(type, values) });
const update = (type: RecordTypeDef, row: RecordRow, values: Sent): Promise<RecordRow> =>
  call('admin', 'records.update', {
    typeId: type.id,
    id: row.id,
    expectedVersion: row.version,
    values: byId(type, values),
  });
const remove = (type: RecordTypeDef, row: RecordRow): Promise<unknown> =>
  call('admin', 'records.remove', { typeId: type.id, id: row.id, expectedVersion: row.version });
const get = async (type: RecordTypeDef, id: string): Promise<RecordRow> => {
  const row = await call<RecordRow | null>('admin', 'records.get', { typeId: type.id, id });
  if (!row) throw new Error(`no ${type.key} ${id}`);
  return row;
};
/** The values of a row by field key. */
const read = (type: RecordTypeDef, row: RecordRow): Sent =>
  Object.fromEntries(type.fields.map((field) => [field.key, row.values[field.id] ?? null]));

// ---------- the draft ----------

/** The rates of the tenant's tax codes, in percent. */
const RATES: Record<string, number> = { S25: 25, S12: 12 };
const DEFAULT_CODE = 'S25';
const DAY = '2026-05-15';
/** The last day of a period, and the one before it. */
const MAY = '2026-05-31';
const APRIL = '2026-04-30';

interface Draft {
  entity: string;
  customer: RecordRow;
  row: RecordRow;
  lines: RecordRow[];
}
/** A company whose fiscal year begins in April. */
const newCompany = () =>
  addEntity(ws, `F${newId().slice(-6).toUpperCase()}`, { month: 4, zone: 'Europe/Stockholm' });

/**
 * A draft of a member with a line for each of `codes`, `null` for a line without a tax code, and
 * the tax rows of the lines that have one, as the system prices a draft.
 */
async function newDraft(
  opts: { entity?: string; codes?: (string | null)[]; values?: Sent } = {},
): Promise<Draft> {
  const entity = opts.entity ?? (await newCompany());
  const name = `Buyer ${newId().slice(-8)}`;
  const customer = await create(company, { name });
  const row = await create(invoice, {
    legal_entity: entity,
    customer: customer.id,
    issue_date: DAY,
    ...opts.values,
  });
  const lines: RecordRow[] = [];
  for (const [i, code] of (opts.codes ?? ['S25', 'S12', null]).entries()) {
    const values = { invoice: row.id, position: i + 1, description: `Work ${i + 1}`, quantity: 2 };
    lines.push(
      await create(line, {
        ...values,
        unit_price: eur(1_000 * (i + 1)),
        ...(code === null ? {} : { tax_code: code }),
      }),
    );
  }
  await commitChange(ws.db, {
    actor: system,
    action: 'test.invoice.price',
    object: { kind: 'record', id: row.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c = { tx, schema, actor: system };
      await lockDocument(c, invoice.id, row.id);
      const priced = (await childrenOf(c, line, row.id)).map((l) => priceOf(l, null));
      await replaceTaxRows(c, row.id, priced);
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.invoice.priced', payload: { id: row.id } }],
  });
  return { entity, customer, row, lines };
}

// ---------- the posting ----------

const system: Actor = { userId: null, staffId: null, requestId: 'test.finance.flow' };

const childrenOf = (c: SystemCtx, type: RecordTypeDef, id: string) =>
  readChildren(c, type.id, f(type, 'invoice'), id);

/** A line with its amount and its tax code, `fallback` for one that has none. */
function priceOf(row: RecordRow, fallback: string | null) {
  const { quantity, unit_price, tax_code } = read(line, row) as {
    quantity: number;
    unit_price: { amount: number };
    tax_code: string | null;
  };
  const code = tax_code ?? fallback;
  return { row, net: quantity * unit_price.amount, code, filled: tax_code === null };
}
type Priced = ReturnType<typeof priceOf>;

const sum = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);
const taxOf = (net: number, code: string) => Math.round((net * (RATES[code] ?? 0)) / 100);

/** Writes the tax rows of the document, one for each tax code; answers their tax. */
async function replaceTaxRows(c: SystemCtx, id: string, lines: Priced[]): Promise<number> {
  const codes = [...new Set(lines.flatMap((l) => l.code ?? []))].sort();
  const rows = codes.map((code) => {
    const taxable = sum(lines.filter((l) => l.code === code).map((l) => l.net));
    const amount = taxOf(taxable, code);
    const values = { tax_code: code, category: 'S', rate: RATES[code], taxable: eur(taxable) };
    return { key: code, amount, values: byId(tax, { ...values, tax: eur(amount) }) };
  });
  await replaceSystemRows(c, tax.id, f(tax, 'invoice'), id, rows, (row) =>
    String(read(tax, row).tax_code),
  );
  return sum(rows.map((r) => r.amount));
}

/** The command was carried out before: the change stops, and nothing was written yet. */
class Replayed extends Error {}

/** The `record.*` events of the rows of one type that differ between two reads. */
function eventsOf(typeId: string, before: RecordRow[], after: RecordRow[]) {
  const event = (topic: string, { id }: RecordRow, version: number) => ({
    topic,
    payload: { typeId, id, version } as Json,
  });
  const was = new Map(before.map((row) => [row.id, row.version]));
  const is = new Set(after.map((row) => row.id));
  return [
    ...after
      .filter((row) => was.get(row.id) !== row.version)
      .map((row) => event(was.has(row.id) ? 'record.updated' : 'record.created', row, row.version)),
    ...before
      .filter((row) => !is.has(row.id))
      .map((row) => event('record.deleted', row, row.version + 1)),
  ];
}

/** The posting of the draft `id`, once for each `commandId`: one change, in the order every posting has. */
async function post(id: string, commandId: string = newId()): Promise<void> {
  const actor: Actor = { ...system, userId: ws.members.admin.userId };
  const action = 'test.invoice.post';
  const object = { kind: 'record', id };
  // Other records are read before the change; a check in it says whether the draft still names them.
  const store = createRecordStore({ db: ws.db, schema, policy: systemPolicy(), actor });
  const named = (await store.get(invoice.id, id))?.values[f(invoice, 'customer')];
  const buyer = typeof named === 'string' ? await store.get(company.id, named) : null;
  const change: Change<{ before: RecordRow; row: RecordRow; events: ReturnType<typeof eventsOf> }> =
    {
      actor,
      action,
      object,
      // 1. The command, before anything else: the same one again stops here.
      authorize: async (tx) => {
        const claim = await claimCommand(tx, { commandId, actor, action, object });
        if (claim.replay) throw new Replayed();
      },
      validate: async () => {},
      apply: async (tx) => {
        const c: SystemCtx = { tx, schema, actor };
        // 2. The document, then 3. its lines and tax rows: locked, and read as they are stored.
        const document = await lockDocument(c, invoice.id, id);
        if (!document) throw new Error('no such invoice');
        const lines = await childrenOf(c, line, id);
        const taxes = await childrenOf(c, tax, id);
        // 4. The checks, on what was read under the locks.
        if (document.status !== 'draft') {
          throw new ValidationError([{ path: 'id', code: 'document_posted' }]);
        }
        if (lines.length === 0) throw new ValidationError([{ path: 'id', code: 'no_lines' }]);
        const { legal_entity, issue_date, customer, currency, due_date } = read(invoice, document);
        const [entity, day] = [String(legal_entity), String(issue_date)];
        if (customer !== (buyer?.id ?? null)) throw new ConflictError(document);
        // 5. The period, which holds the company's row until the end, and 6. the company's currency.
        await assertPeriodOpen(tx, entity, 'sales', day, f(invoice, 'issue_date'));
        await lockEntityCurrency(tx, entity);
        // 7. The number, last of all locks: the next posting of the series waits from here on.
        const number = await takePostingNumber(c, invoice.id, document);
        // 8. The system writes: the lines, the tax rows, and the header, which posts the document.
        const priced = lines.map((l) => priceOf(l, DEFAULT_CODE));
        await writeSystemRows(
          c,
          line.id,
          priced.map(({ row, net, code, filled }) => ({
            id: row.id,
            expectedVersion: row.version,
            values: byId(line, {
              net_amount: eur(net),
              tax_rate: RATES[code as string],
              tax_category: 'S',
              posted_tax_code: code,
              ...(filled ? { tax_code: code } : {}),
            }),
          })),
          { fillEmpty: true },
        );
        const taxTotal = await replaceTaxRows(c, id, priced);
        const netTotal = sum(priced.map((l) => l.net));
        const row = await writeSystemColumns(
          c,
          invoice.id,
          id,
          {
            ...byId(invoice, {
              buyer_name: buyer ? read(company, buyer).name : 'Unknown',
              buyer_country: 'SE',
              ...(due_date === null ? { due_date: '2026-06-14' } : {}),
              ...(currency === null ? { currency: 'EUR' } : {}),
              net_total: eur(netTotal),
              tax_total: eur(taxTotal),
              total: eur(netTotal + taxTotal),
              open_amount: eur(netTotal + taxTotal),
              status: 'posted',
              posted_at: `${DAY}T10:00:00.000Z`,
              posted_by: actor.userId,
            }),
            [number.fieldId]: number.value,
          },
          { expectedVersion: document.version, fillEmpty: true },
        );
        const events = [
          ...eventsOf(line.id, lines, await childrenOf(c, line, id)),
          ...eventsOf(tax.id, taxes, await childrenOf(c, tax, id)),
          ...eventsOf(invoice.id, [document], [row]),
        ];
        // 9. What the command wrote, for the same one sent again.
        await completeCommand(tx, commandId, { typeId: invoice.id, id, version: row.version });
        return { before: document, row, events };
      },
      // As a save of the record is audited, so that hidden fields are cut for a reader of the log.
      audit: ({ before, row }) => ({
        typeId: invoice.id,
        version: row.version,
        changes: Object.fromEntries(
          Object.entries(row.values)
            .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before.values[key]))
            .map(([key, value]) => [key, [before.values[key] ?? null, value]]),
        ) as Json,
      }),
      events: ({ events }) => events,
    };
  await commitChange(ws.db, change).catch((error: unknown) => {
    if (!(error instanceof Replayed)) throw error;
  });
}

// ---------- what the database holds ----------

/** Every row of these tables of the tenant, as text. */
async function rowsOf(tables: readonly string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const table of tables) {
    const rows = await inTenant<{ row: string }>(ws, `select x::text as row from ${table} x`);
    out[table] = rows.map((r) => r.row).sort();
  }
  return out;
}
const DOCUMENTS = ['tenant.rt_invoice', 'tenant.rt_invoice_line', 'tenant.rt_invoice_tax'];
/** What follows the rows of a document. */
const COPIES = ['tenant.record_versions', 'tenant.record_links', 'tenant.search_index'];
/** Everything a posting writes, beside the outbox and the log. */
const POSTING = [
  ...[...DOCUMENTS, ...COPIES, testIndexTable(), 'tenant.command_log', 'tenant.legal_entities'],
  ...['tenant.record_counter_scopes', 'tenant.record_counters'],
];
/** The tables of the log and of the outbox, whatever the tenant writes to. */
const trail = (columns: string, table: string, where: string) =>
  `select ${columns} from tenant.${table} where ${where}
   union all select ${columns} from tenant.${table}_v2 where ${where}`;
const auditOf = (id: string) =>
  inTenant<{ action: string; detail: { version: number; changes: Record<string, unknown[]> } }>(
    ws,
    trail('action, detail', 'audit_log', 'object_id = $1::text'),
    [id],
  );
/** The `record.*` events about these records: topic, id and version. */
const eventsAbout = async (ids: string[]): Promise<string[]> =>
  (
    await inTenant<{ event: string }>(
      ws,
      trail(
        `topic || ' ' || (payload ->> 'id') || ' ' || (payload ->> 'version') as event`,
        'outbox',
        `topic like 'record.%' and payload ->> 'id' = any($1::text[])`,
      ),
      [ids],
    )
  ).map((r) => r.event);
const taxRowsOf = (id: string) =>
  inTenant<{ id: string; code: string; taxable: number; tax: number; version: number }>(
    ws,
    `select id::text as id, tax_code as code, taxable::int as taxable, tax::int as tax, version
       from tenant.rt_invoice_tax where invoice_id = $1::uuid and deleted_at is null order by 2`,
    [id],
  );
const numberOf = async (id: string) => read(invoice, await get(invoice, id)).number;
const stateOf = async (id: string) => read(invoice, await get(invoice, id)).status;

/** The locks of a company, moved by the server's own functions at a fixed time. */
const periods = () => ({
  db: ws.db,
  actor: { ...system, userId: ws.members.admin.userId },
  now: () => new Date('2026-12-01T12:00:00Z'),
});
const lock = (entity: string, through = MAY) =>
  lockPeriod(periods(), { legalEntityId: entity, area: 'sales', through });

const issuesOf = (error: unknown) => ({
  name: (error as Error).name,
  issues: (error as { issues?: unknown }).issues,
});
const refused = (run: Promise<unknown>) =>
  run.then(
    () => 'nothing was refused',
    (error: unknown) => issuesOf(error),
  );
const issue = (path: string, code: string) => ({
  name: 'ValidationError',
  issues: [{ path, code }],
});

describe('from the draft to the posted document', () => {
  it('flow posting: the document, its copies and its trail are right in every place', async () => {
    const d = await newDraft();
    const id = d.row.id;
    const taxes = await taxRowsOf(id);
    expect(taxes.map((t) => [t.code, t.taxable, t.tax])).toEqual([
      ['S12', 4_000, 480],
      ['S25', 2_000, 500],
    ]);
    await runJobs();
    expect((await get(company, d.customer.id)).values[INVOICED] ?? null).toBeNull();

    const commandId = newId();
    await post(id, commandId);

    // The header: the system columns, the fields the posting filled, the stored formula, one version.
    const row = await get(invoice, id);
    const buyer = read(company, d.customer).name as string;
    expect(read(invoice, row)).toMatchObject({
      status: 'posted',
      number: 'INV-2027-000001',
      posted_by: ws.members.admin.userId,
      buyer_name: buyer,
      due_date: '2026-06-14',
      currency: 'EUR',
      net_total: eur(12_000),
      tax_total: eur(2_480),
      total: eur(14_480),
    });
    expect(row.version).toBe(2);
    expect(row.values[TWICE]).toEqual(eur(28_960));

    // The lines: each its amounts, and the third one the tax code it had none of.
    const lines = await Promise.all(d.lines.map((l) => get(line, l.id)));
    const seen = ['net_amount', 'tax_code', 'posted_tax_code', 'tax_rate'];
    expect(lines.map((l) => [l.version, ...seen.map((key) => read(line, l)[key])])).toEqual([
      [2, eur(2_000), 'S25', 'S25', 25],
      [2, eur(4_000), 'S12', 'S12', 12],
      [2, eur(6_000), 'S25', 'S25', 25],
    ]);
    // The tax rows: the one that changed is written again, the equal one is not touched.
    const after = await taxRowsOf(id);
    expect(after).toEqual([taxes[0], { ...taxes[1], taxable: 8_000, tax: 2_000, version: 2 }]);

    // One history row for each, with what the posting filled beside the system columns.
    const history = async (type: RecordTypeDef, record: string) =>
      (
        await call<{ entries: { version: number; changes: Record<string, unknown[]> }[] }>(
          'admin',
          'records.history',
          { typeId: type.id, id: record },
        )
      ).entries;
    const [posting, ...older] = await history(invoice, id);
    expect(older.map((e) => e.version)).toEqual([1]);
    expect(posting?.changes).toMatchObject({
      [f(invoice, 'status')]: ['draft', 'posted'],
      [f(invoice, 'number')]: [null, 'INV-2027-000001'],
      [f(invoice, 'buyer_name')]: [null, buyer],
      [f(invoice, 'due_date')]: [null, '2026-06-14'],
      [TWICE]: [null, eur(28_960)],
    });
    const [third, ...rest] = await history(line, (d.lines[2] as RecordRow).id);
    expect(rest).toHaveLength(1);
    expect(third?.changes).toMatchObject({
      [f(line, 'tax_code')]: [null, 'S25'],
      [f(line, 'net_amount')]: [null, eur(6_000)],
    });
    const [first] = await history(line, (d.lines[0] as RecordRow).id);
    expect(first?.changes).toHaveProperty(f(line, 'net_amount'));
    expect(first?.changes).not.toHaveProperty(f(line, 'tax_code'));

    // The log: one row, in the form of a record write.
    const audited = (await auditOf(id)).filter((a) => a.action === 'test.invoice.post');
    expect(audited).toHaveLength(1);
    expect(audited[0]?.detail).toMatchObject({
      typeId: invoice.id,
      version: 2,
      changes: { [f(invoice, 'total')]: [null, eur(14_480)] },
    });

    // One event for each row the posting wrote, and none for the tax row it left alone.
    const ids = [id, ...d.lines.map((l) => l.id), ...after.map((t) => t.id)];
    const events = (await eventsAbout(ids)).filter((e) => e.startsWith('record.updated'));
    const written = [id, ...d.lines.map((l) => l.id), after[1]?.id];
    expect(events.sort()).toEqual(written.map((x) => `record.updated ${x} 2`).sort());

    // The command and the currency of the company.
    expect(
      await inTenant(ws, 'select result from tenant.command_log where command_id = $1::uuid', [
        commandId,
      ]),
    ).toEqual([{ result: { typeId: invoice.id, id, version: 2 } }]);
    expect(
      await inTenant(
        ws,
        `select currency_locked_at is not null as locked from tenant.legal_entities
          where id = $1::uuid`,
        [d.entity],
      ),
    ).toEqual([{ locked: true }]);

    // The places that show it: the search, the record index, a list, a total and the export.
    const found = await call<{ rows: RecordRow[] }>('admin', 'records.search', {
      query: buyer,
      typeIds: [invoice.id],
    });
    expect(found.rows.map((r) => r.id)).toEqual([id]);
    expect(
      await inTenant(
        ws,
        `select v_id::text as value from ${testIndexTable()} where record_id = $1::uuid`,
        [id],
      ),
    ).toEqual([{ value: d.customer.id }]);
    const where = (key: string, value: string) => ({
      op: 'eq',
      left: { field: f(invoice, key) },
      right: { value },
    });
    const posted = [where('customer', d.customer.id), where('status', 'posted')];
    const filter = { v: 1, root: { op: 'and', args: posted } };
    const list = await call<{ rows: RecordRow[] }>('admin', 'records.list', {
      typeId: invoice.id,
      filter,
    });
    expect(list.rows.map((r) => r.id)).toEqual([id]);
    const totals = await call<unknown>('admin', 'records.totals', {
      typeId: invoice.id,
      filter,
      measures: [{ fn: 'sum', field: f(invoice, 'total') }],
    });
    expect(JSON.stringify(totals)).toContain('14480');
    const { csv } = await call<{ csv: string }>('admin', 'records.exportCsv', {
      typeId: invoice.id,
      filter,
    });
    expect(csv.split('\r\n').filter((l) => l.includes('INV-2027-000001,'))).toHaveLength(1);
    expect(csv).toContain('14480,EUR');

    // The stored rollup of the customer follows the events.
    await runJobs();
    expect((await get(company, d.customer.id)).values[INVOICED]).toEqual(eur(14_480));
  }, 120_000);

  it('flow posting: a document of many lines, written in one call', async () => {
    const codes = Array.from({ length: 40 }, (_, i) => [null, 'S25', 'S12'][i % 3] as string);
    const d = await newDraft({ codes });
    await post(d.row.id);
    const net = sum(codes.map((_, i) => 2_000 * (i + 1)));
    expect(read(invoice, await get(invoice, d.row.id))).toMatchObject({
      status: 'posted',
      net_total: eur(net),
    });
    const lines = await inTenant<{ version: number; code: string; chosen: string; same: boolean }>(
      ws,
      `select version, posted_tax_code as code, tax_code as chosen,
              net_amount = quantity * unit_price as same
         from tenant.rt_invoice_line where invoice_id = $1::uuid order by position`,
      [d.row.id],
    );
    expect(lines).toEqual(
      codes.map((c) => ({ version: 2, code: c ?? 'S25', chosen: c ?? 'S25', same: true })),
    );
    const events = await eventsAbout(d.lines.map((l) => l.id));
    expect(events.filter((e) => e.startsWith('record.updated'))).toHaveLength(40);
  }, 120_000);

  it('flow repeat: the same command posts once, one after another and at once', async () => {
    const d = await newDraft();
    const commandId = newId();
    await Promise.all([post(d.row.id, commandId), post(d.row.id, commandId)]);
    const before = await rowsOf(POSTING);
    await post(d.row.id, commandId);
    expect(await rowsOf(POSTING)).toEqual(before);
    expect(await numberOf(d.row.id)).toBe('INV-2027-000001');
    expect((await get(invoice, d.row.id)).version).toBe(2);
    const audited = (await auditOf(d.row.id)).filter((a) => a.action === 'test.invoice.post');
    expect(audited).toHaveLength(1);
    // Another command finds it posted; the same id for another document is refused.
    expect(await refused(post(d.row.id))).toEqual(issue('id', 'document_posted'));
    const other = await newDraft({ entity: d.entity });
    expect(await refused(post(other.row.id, commandId))).toEqual(issue('commandId', 'key_reused'));
    // Nothing of these took a number.
    await post(other.row.id);
    expect(await numberOf(other.row.id)).toBe('INV-2027-000002');
  }, 60_000);
});

describe('the period of a document', () => {
  it('flow period: a locked month refuses with nothing written; reopened, the draft posts', async () => {
    const d = await newDraft();
    await lock(d.entity);
    const before = await rowsOf([...POSTING, 'tenant.audit_log', 'tenant.audit_log_v2']);
    const closed = issue(f(invoice, 'issue_date'), 'period_locked');
    expect(await refused(post(d.row.id))).toEqual(closed);
    expect(await rowsOf([...POSTING, 'tenant.audit_log', 'tenant.audit_log_v2'])).toEqual(before);
    // The month after it is open all the while.
    const june = await newDraft({ entity: d.entity, values: { issue_date: '2026-06-01' } });
    await post(june.row.id);
    expect(await numberOf(june.row.id)).toBe('INV-2027-000001');

    await reopenPeriod(periods(), {
      legalEntityId: d.entity,
      area: 'sales',
      through: APRIL,
      reason: 'a late invoice',
      expectedVersion: 1,
    });
    await post(d.row.id);
    expect(await stateOf(d.row.id)).toBe('posted');
    expect(await numberOf(d.row.id)).toBe('INV-2027-000002');
  }, 60_000);

  it('flow period: the table refuses a posting that did not ask, and its number comes back', async () => {
    const d = await newDraft();
    await lock(d.entity);
    const before = await rowsOf(POSTING);
    let taken = '';
    const unasked = commitChange(ws.db, {
      actor: system,
      action: 'test.invoice.post',
      object: { kind: 'record', id: d.row.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const c = { tx, schema, actor: system };
        const document = (await lockDocument(c, invoice.id, d.row.id)) as RecordRow;
        const number = await takePostingNumber(c, invoice.id, document);
        taken = number.value;
        await writeSystemColumns(c, invoice.id, d.row.id, {
          ...byId(invoice, { status: 'posted', posted_at: `${DAY}T10:00:00.000Z` }),
          [number.fieldId]: number.value,
        });
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.invoice.posted', payload: {} }],
    });
    expect(await refused(unasked)).toEqual(issue('id', 'period_locked'));
    expect(taken).toBe('INV-2027-000001');
    expect(await rowsOf(POSTING)).toEqual(before);
    const through = { through: APRIL, reason: 'a late invoice', expectedVersion: 1 };
    await reopenPeriod(periods(), { legalEntityId: d.entity, area: 'sales', ...through });
    await post(d.row.id);
    expect(await numberOf(d.row.id)).toBe(taken);
  }, 60_000);
});

describe('a posted document stays as it is', () => {
  /** A posted document and a draft beside it, of one company. */
  async function postedAndDraft() {
    const d = await newDraft();
    await post(d.row.id);
    const row = await get(invoice, d.row.id);
    const lines = await Promise.all(d.lines.map((l) => get(line, l.id)));
    return { ...d, row, lines, open: await newDraft({ entity: d.entity }) };
  }
  type Import = { failed: number; created: number; updated: number; errors: { message: string }[] };
  /** An import of one row in each of its three forms: a dry run, in the request, as a job. */
  async function imports(type: RecordTypeDef, mode: 'create' | 'upsert', csv: string) {
    const input = { typeId: type.id, mode, csv };
    const outcomes: unknown[] = [];
    const report = ({ failed, created, updated, errors }: Import) => ({
      ...{ failed, created, updated },
      codes: errors.map((e) => e.message),
    });
    for (const dryRun of [true, false]) {
      const got = await call<Import>('admin', 'records.importCsv', { ...input, dryRun });
      outcomes.push(report(got));
    }
    const { importId } = await call<{ importId: string }>('admin', 'records.importStart', input);
    await runJobs();
    outcomes.push(report(await call<Import>('admin', 'records.importStatus', { importId })));
    return outcomes;
  }
  const thrice = (code: string) =>
    Array.from({ length: 3 }, () => ({ failed: 1, created: 0, updated: 0, codes: [code] }));
  /** Runs `attempts` and expects the documents and their copies unchanged. */
  async function unchanged(attempts: () => Promise<void>): Promise<void> {
    const before = await rowsOf([...DOCUMENTS, ...COPIES, testIndexTable()]);
    await attempts();
    expect(await rowsOf([...DOCUMENTS, ...COPIES, testIndexTable()])).toEqual(before);
  }

  it('flow fixed: the document, by an update, a deletion and every form of an import', async () => {
    const { row } = await postedAndDraft();
    await unchanged(async () => {
      for (const values of [
        { note: 'changed' },
        { issue_date: '2027-01-01', customer: null },
        { status: 'draft' },
        { total: eur(1), paid_amount: eur(1) },
      ]) {
        const [first] = Object.keys(values) as [string];
        const got = await refusalOf(update(invoice, row, values));
        expect(got, first).toEqual(invalid(f(invoice, first), 'document_posted'));
      }
      expect(await refusalOf(update(invoice, row, {}))).toEqual(invalid('id', 'document_posted'));
      expect(await refusalOf(remove(invoice, row))).toEqual(invalid('id', 'document_posted'));
      const csv = `id,note\r\n${row.id},changed\r\n`;
      expect(await imports(invoice, 'upsert', csv)).toEqual(thrice('document_posted'));
      const gone = await imports(invoice, 'create', `id,note,legal_entity\r\n${row.id},x,\r\n`);
      expect(gone.map((g) => (g as Import).created)).toEqual([0, 0, 0]);
    });
  }, 120_000);

  it('flow fixed: its lines, by every write, a move in or out and every form of an import', async () => {
    const { row, lines, open } = await postedAndDraft();
    const [own, free] = [lines[0] as RecordRow, open.lines[0] as RecordRow];
    const values = { description: 'Late', quantity: 1, unit_price: eur(1) };
    await unchanged(async () => {
      const added = create(line, { invoice: row.id, ...values });
      expect(await refusalOf(added)).toEqual(invalid(f(line, 'invoice'), 'document_posted'));
      const attempts: [RecordRow, Sent, string][] = [
        [own, { description: 'changed' }, 'description'],
        [own, { quantity: 9 }, 'quantity'],
        [own, { net_amount: eur(1) }, 'net_amount'],
        [own, { invoice: open.row.id }, 'invoice'],
        [free, { invoice: row.id }, 'invoice'],
      ];
      for (const [of, sent, key] of attempts) {
        const got = await refusalOf(update(line, of, sent));
        expect(got, key).toEqual(invalid(f(line, key), 'document_posted'));
      }
      expect(await refusalOf(remove(line, own))).toEqual(invalid('id', 'document_posted'));
      const head = 'invoice,description,quantity,unit_price,unit_price_currency';
      const late = `${head}\r\n${row.id},Late,1,1,EUR\r\n`;
      expect(await imports(line, 'create', late)).toEqual(thrice('document_posted'));
      for (const csv of [
        `id,description\r\n${own.id},changed\r\n`,
        `id,invoice\r\n${own.id},${open.row.id}\r\n`,
        `id,invoice\r\n${free.id},${row.id}\r\n`,
      ]) {
        expect(await imports(line, 'upsert', csv), csv).toEqual(thrice('document_posted'));
      }
    });
  }, 120_000);

  it('flow fixed: its tax rows, which no person ever writes', async () => {
    const { row, open } = await postedAndDraft();
    await unchanged(async () => {
      for (const id of [row.id, open.row.id]) {
        const [first] = await taxRowsOf(id);
        const at = { id: first?.id, version: first?.version } as unknown as RecordRow;
        const forbidden = { code: 'FORBIDDEN' };
        expect(await refusalOf(create(tax, { invoice: id, tax_code: 'S25' }))).toEqual(forbidden);
        expect(await refusalOf(update(tax, at, { tax: eur(1) }))).toEqual(forbidden);
        expect(await refusalOf(remove(tax, at))).toEqual(forbidden);
        for (const [mode, csv] of [
          ['create', `invoice,tax_code\r\n${id},S25\r\n`],
          ['upsert', `id,tax_code\r\n${first?.id},S99\r\n`],
        ] as const) {
          expect(await imports(tax, mode, csv), mode).toEqual(thrice('forbidden'));
        }
      }
    });
  }, 120_000);

  it('flow fixed: its number, and nobody gives one to a draft', async () => {
    const { row, open } = await postedAndDraft();
    await unchanged(async () => {
      for (const number of ['INV-2027-000009', null]) {
        const got = await refusalOf(update(invoice, row, { number }));
        expect(got).toEqual(invalid(f(invoice, 'number'), 'document_posted'));
      }
      const csv = `id,number\r\n${row.id},INV-2027-000009\r\n`;
      expect(await imports(invoice, 'upsert', csv)).toEqual(thrice('document_posted'));
    });
    // On a draft a sent number is dropped, and the series goes on where it was.
    const sent = await update(invoice, open.row, { number: 'INV-2027-000009', note: 'sent' });
    expect(read(invoice, sent)).toMatchObject({ number: null, note: 'sent' });
    await post(open.row.id);
    expect(await numberOf(open.row.id)).toBe('INV-2027-000002');
  }, 120_000);
});

describe('the files, the reversal and the deletions', () => {
  const pdf = (id: string, usedFieldIds: string[] = []) => ({
    typeId: invoice.id,
    documentId: id,
    kind: 'pdf',
    contentType: 'application/pdf',
    fileName: 'Invoice.pdf',
    bytes: bytesOf(`%PDF ${id}`),
    usedFieldIds,
  });

  it('flow file: a draft gets none, a posted document one of a kind', async () => {
    useLocalStore();
    const d = await newDraft();
    const id = d.row.id;
    const store = () => storeDocumentFile(ws.db, system, pdf(id));
    expect(await refused(store())).toEqual(issue('documentId', 'not_posted'));
    await post(id);
    const before = await rowsOf(DOCUMENTS);
    const render = await store();
    await expect(store()).rejects.toBeInstanceOf(DocumentRenderConflict);
    expect(await documentRenders(ws.db, id)).toEqual([render]);
    expect(await rowsOf(DOCUMENTS)).toEqual(before);
  }, 60_000);

  it('flow file: who may not see a field the file shows does not get it', async () => {
    useLocalStore();
    const d = await newDraft();
    await post(d.row.id);
    const total = await storeDocumentFile(ws.db, system, pdf(d.row.id, [f(invoice, 'total')]));
    const plain = await storeDocumentFile(ws.db, system, {
      ...pdf(d.row.id, [f(invoice, 'number')]),
      kind: 'summary',
    });
    const allowed = async (role: Role, render: typeof total) => {
      const { userId } = ws.members[role];
      const who = await recipientAccess(ws.db, ws.tenantId, userId, 'test.finance.flow');
      if (!who) throw new Error('no member');
      const type = who.access.schema.types.find((t) => t.id === invoice.id) as RecordTypeDef;
      const policy = who.access.policy.types[type.id];
      return renderDownloadAllowed(who.store, type, policy, d.row.id, render);
    };
    expect([await allowed('admin', total), await allowed('admin', plain)]).toEqual([true, true]);
    expect([await allowed('clerk', total), await allowed('clerk', plain)]).toEqual([false, true]);
  }, 60_000);

  it('flow reverse: a posted document is reversed by the system, and never goes back', async () => {
    const d = await newDraft();
    const id = d.row.id;
    /** A system write of `values` on the header, with its event. */
    const write = (values: Sent) =>
      commitChange(ws.db, {
        actor: system,
        action: 'test.invoice.reverse',
        object: { kind: 'record', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const c = { tx, schema, actor: system };
          await lockDocument(c, invoice.id, id);
          return writeSystemColumns(c, invoice.id, id, byId(invoice, values));
        },
        audit: (row) => ({ typeId: invoice.id, version: row.version, changes: {} }),
        events: (row) => [
          { topic: 'record.updated', payload: { typeId: invoice.id, id, version: row.version } },
        ],
      });
    await expect(write({ status: 'reversed' })).rejects.toThrow('DOCUMENT_TRANSITION');
    await post(id);
    await write({ status: 'reversed', credited_amount: eur(14_480), open_amount: eur(0) });
    const row = await get(invoice, id);
    expect(read(invoice, row)).toMatchObject({
      status: 'reversed',
      number: 'INV-2027-000001',
      total: eur(14_480),
      open_amount: eur(0),
    });
    const before = await rowsOf([...DOCUMENTS, ...COPIES]);
    for (const status of ['posted', 'draft']) {
      await expect(write({ status }), status).rejects.toThrow('DOCUMENT_TRANSITION');
    }
    expect(await refusalOf(update(invoice, row, { note: 'x' }))).toEqual(
      invalid(f(invoice, 'note'), 'document_posted'),
    );
    expect(await refused(post(id))).toEqual(issue('id', 'document_posted'));
    expect(await rowsOf([...DOCUMENTS, ...COPIES])).toEqual(before);
  }, 60_000);

  it('flow delete: the customer goes; a posted invoice keeps it, a draft is cleared', async () => {
    const d = await newDraft();
    await post(d.row.id);
    const draft = await newDraft({ entity: d.entity, values: { customer: d.customer.id } });
    await runJobs();
    const customer = await get(company, d.customer.id);
    const posted = await get(invoice, d.row.id);
    await remove(company, customer);
    expect(await runJobs()).toContain('records.links.apply');
    expect(await get(invoice, d.row.id)).toEqual(posted);
    expect(read(invoice, posted).customer).toBe(d.customer.id);
    expect(read(invoice, await get(invoice, draft.row.id)).customer).toBeNull();
    // The job has ended: nothing of it is left to run.
    expect(await runJobs()).not.toContain('records.links.apply');
  }, 60_000);

  it('flow delete: a draft goes with its lines and its tax rows, and no number is missing', async () => {
    const d = await newDraft();
    const kept = await newDraft({ entity: d.entity });
    await remove(invoice, d.row);
    await runJobs();
    const live = async (id: string) =>
      (
        await inTenant<{ n: number }>(
          ws,
          DOCUMENTS.slice(1)
            .map(
              (t) => `select count(*)::int as n from ${t}
                          where invoice_id = $1::uuid and deleted_at is null`,
            )
            .join(' union all '),
          [id],
        )
      ).map((r) => r.n);
    expect([await live(d.row.id), await live(kept.row.id)]).toEqual([
      [0, 0],
      [3, 2],
    ]);
    await post(kept.row.id);
    expect(await numberOf(kept.row.id)).toBe('INV-2027-000001');
  }, 60_000);
});

describe('all at once', () => {
  /** A pause of up to 40 ms, so that the rounds meet at different statements. */
  const pause = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 40));

  it('flow race: a line write, two postings and a locking, never a deadlock', async () => {
    const PASSED = 'nothing was refused';
    /** Ends a round at once: the one named here is answered before the others begin. */
    const ends: (string | null)[] = ['posting', 'locking', 'writing', ...Array(17).fill(null)];
    for (const first of ends) {
      // A company of its own, so its first postings lock its currency too.
      const entity = await newCompany();
      const [a, b] = [await newDraft({ entity }), await newDraft({ entity })];
      const [own] = a.lines as [RecordRow];
      const states = async () => [await stateOf(a.row.id), await stateOf(b.row.id)];
      let answered: Promise<unknown> = Promise.resolve();
      const start = <T>(name: string, run: () => Promise<T>): Promise<T> => {
        if (name === first) {
          const begun = run();
          answered = begun;
          return begun;
        }
        return Promise.resolve().then(async () => {
          await (first === null ? pause() : answered);
          return run();
        });
      };
      const [written, one, two, atLock] = await Promise.all([
        start('writing', () => refusalOf(update(line, own, { description: 'late' }))),
        start('posting', () => refused(post(a.row.id))),
        start('second', () => refused(post(b.row.id))),
        start('locking', async () => {
          await lock(entity);
          return states();
        }),
      ]);
      // Each caller got its write or the refusal of the rule, never a fault of the database.
      const closed = issue(f(invoice, 'issue_date'), 'period_locked');
      const late = invalid(f(line, 'description'), 'document_posted');
      for (const got of [one, two]) expect([PASSED, closed]).toContainEqual(got);
      expect([{ code: 'ok' }, late]).toContainEqual(written);
      if (first === 'posting') expect([one, written]).toEqual([PASSED, late]);
      if (first === 'locking') expect([one, two]).toEqual([closed, closed]);
      if (first === 'writing') expect(written).toEqual({ code: 'ok' });
      // The locking waited for the postings before it, and every later one was refused.
      expect(await states()).toEqual(atLock);
      expect(atLock).toEqual([one, two].map((got) => (got === PASSED ? 'posted' : 'draft')));
      // The posting saw the write before it, and no write came after it.
      const row = await get(line, own.id);
      const [wrote, posted] = [written.code === 'ok', one === PASSED];
      expect(row.version).toBe(1 + Number(wrote) + Number(posted));
      expect(read(line, row)).toMatchObject({
        description: wrote ? 'late' : 'Work 1',
        posted_tax_code: posted ? 'S25' : null,
      });
    }
  }, 180_000);
});
