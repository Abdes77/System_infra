// K2, part 15 (docs/design/part-15.md section 5; step T15DS10): no role, no person's write and no
// tenant configuration gets past the rules of documents. Case 1: `finance.periods.lock` and `reopen`
// without `customize` are FORBIDDEN, the three procedures with the feature off NOT_FOUND, for an
// admin too, and a member reads the list. Case 2: through the API, and through the record store
// under the system policy: sent system values change nothing, the tax rows are nobody's to write, a
// posted invoice and its lines stay as they are, and a role that cannot read an invoice never
// learns that it is posted. Case 3: a tenant's draft that adds a type on `rt_invoice`, or takes from
// the template's types what the module relies on, has its issue in `builder.draftGet` and is refused
// by `builder.publish` with nothing written.
//
// Two workspaces, set up once: `on` is pinned to a template with the invoice types (a helper
// publishes it; no shipped template has them) and has `finance.periods`; `bare` has neither. Each
// case makes its own companies, invoices and draft, so the cases pass in any order. The helpers of
// other packages' tests are imported by relative path.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { createRecordStore, type FieldDef, type RecordTypeDef } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import { insertSystemRows, systemPolicy, writeSystemColumns } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asSystem,
  byId,
  type DocumentWorld,
  fieldOf,
  INVOICE_IDS,
  type InvoiceTypeIds,
  invoiceDoc,
  invoiceSchema,
  type Sent,
  typeByKey,
} from '../../../records/test/documents/support.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  type InvoiceMember,
  type InvoiceWorkspace,
  invoiceWorkspace,
} from '../../../server/test/finance/invoice-template.ts';
import { addEntity, inTenant, may } from '../../../server/test/money/numbering-support.ts';

const KEY = 'finance.periods';
const schema = invoiceSchema();
const [invoice, line, tax] = ['invoice', 'invoice_line', 'invoice_tax'].map((k) =>
  typeByKey(schema, k),
) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];

/** Reads the invoices whose note starts with `open` only; may write every one it can read. */
const openOnly = {
  allow: true,
  when: {
    v: 1,
    root: {
      op: 'startsWith',
      left: { field: fieldOf(invoice, 'note').id },
      right: { value: 'open' },
    },
  },
};
const all = Object.fromEntries(schema.types.map((t) => [t.id, may]));
const roles = {
  admin: { customize: true, rules: all },
  seller: { rules: { ...all, [invoice.id]: { ...may, read: openOnly } } },
  /** May write invoices, by its rules, and read none. */
  blind: { rules: { ...all, [invoice.id]: { ...may, read: { allow: false } } } },
  none: {},
};
type Role = keyof typeof roles;

const app = testApp();
let on: InvoiceWorkspace<Role>;
let bare: InvoiceWorkspace<'admin' | 'none'>;
beforeAll(async () => {
  [on, bare] = await Promise.all([
    invoiceWorkspace({ roles, features: [KEY] }),
    invoiceWorkspace({ roles: { admin: { customize: true }, none: {} }, template: false }),
  ]);
}, 120_000);
afterAll(async () => {
  for (const ws of [on, bare]) if (ws) await purgeTenant(ws.tenantId);
}, 60_000);

interface Issue {
  path: string;
  code: string;
}
/** What a caller learns of a call: `ok` or the code of the refusal, with its issues. */
interface Outcome {
  code: string;
  issues?: Issue[];
}
const call = async <T = unknown>(
  ws: InvoiceWorkspace,
  member: InvoiceMember,
  path: string,
  input?: unknown,
) => (await app.as(member.session, ws.host).call(path, input)) as { status: number; data: T };
const learnt = ({ status, data }: { status: number; data: unknown }): Outcome => {
  if (status === 200) return { code: 'ok' };
  const { code, data: more } = data as { code: string; data?: { issues?: Issue[] } };
  return { code, ...(more?.issues ? { issues: more.issues } : {}) };
};
const invalid = (path: string, code: string): Outcome => ({
  code: 'VALIDATION',
  issues: [{ path, code }],
});

/** The rows of these tables of the tenant, as text. */
async function rowsOf(ws: InvoiceWorkspace, tables: readonly string[]) {
  const out: Record<string, string[]> = {};
  for (const table of tables) {
    const rows = await inTenant<{ row: string }>(
      ws,
      `select x::text as row from tenant.${table} x order by 1`,
    );
    out[table] = rows.map((r) => r.row);
  }
  return out;
}

describe('part 15 K2: the period locks', () => {
  const LOCK = { area: 'sales', through: '2026-01-31' };
  const REOPEN = { area: 'sales', through: '2025-06-30', reason: 'k2', expectedVersion: 1 };
  /** A new company whose sales are closed up to the end of 2025; the rows are the tenant's own. */
  async function company(ws: InvoiceWorkspace): Promise<string> {
    const id = await addEntity(ws, `K${newId().slice(-6).toUpperCase()}`);
    await inTenant(
      ws,
      `insert into tenant.period_locks (tenant_id, legal_entity_id, area, locked_through)
       values ($1::uuid, $2::uuid, 'sales', '2025-12-31')`,
      [ws.tenantId, id],
    );
    return id;
  }
  const periods = (ws: InvoiceWorkspace, m: InvoiceMember, path: string, input?: unknown) =>
    call(ws, m, `finance.periods.${path}`, input);

  it.each([
    ['lock', LOCK],
    ['reopen', REOPEN],
  ])('part 15 K2 case 1: finance.periods.%s without customize is FORBIDDEN', async (path, body) => {
    const input = { legalEntityId: await company(on), ...body };
    const tables = ['period_locks', 'audit_log', 'audit_log_v2', 'outbox', 'outbox_v2'];
    const before = await rowsOf(on, tables);
    for (const role of ['seller', 'blind', 'none'] as const) {
      const got = await periods(on, on.members[role], path, input);
      expect([got.status, learnt(got).code], role).toEqual([403, 'FORBIDDEN']);
    }
    expect(await rowsOf(on, tables)).toEqual(before);
    // The control: the same call by a member with `customize` is taken.
    const got = await periods(on, on.members.admin, path, input);
    expect(got).toMatchObject({ status: 200, data: { lockedThrough: body.through, version: 2 } });
  });

  it.each([
    ['list', {}],
    ['lock', LOCK],
    ['reopen', REOPEN],
  ])(
    'part 15 K2 case 1: finance.periods.%s with the feature off is NOT_FOUND, for an admin too',
    async (path, body) => {
      const input = { legalEntityId: await company(bare), ...body };
      const before = await rowsOf(bare, ['period_locks']);
      for (const role of ['admin', 'none'] as const) {
        const got = await periods(bare, bare.members[role], path, input);
        expect([got.status, learnt(got).code], role).toEqual([404, 'NOT_FOUND']);
      }
      expect(await rowsOf(bare, ['period_locks'])).toEqual(before);
    },
  );

  it('part 15 K2 case 1: a member without customize reads the list', async () => {
    const legalEntityId = await company(on);
    for (const role of ['seller', 'none'] as const) {
      const got = await periods(on, on.members[role], 'list', { legalEntityId });
      expect(got, role).toMatchObject({
        status: 200,
        data: { locks: [{ legalEntityId, area: 'sales', lockedThrough: '2025-12-31' }] },
      });
      expect((await periods(on, on.members[role], 'list')).status, role).toBe(200);
    }
  });
});

describe('part 15 K2: the writes on documents', () => {
  /** What `asSystem` needs of the workspace. */
  const world = () => ({ db: on.db, schema }) as unknown as DocumentWorld;
  const eur = (amount: number) => ({ amount, currency: 'EUR' });

  /** The three writes of a caller, answered alike whether they go through the API or the store. */
  interface Writer {
    create(type: RecordTypeDef, values: Sent): Promise<Outcome & { id?: string }>;
    update(type: RecordTypeDef, id: string, version: number, values: Sent): Promise<Outcome>;
    remove(type: RecordTypeDef, id: string, version: number): Promise<Outcome>;
  }
  const through = (role: Role): Writer => {
    const send = (path: string, input: object) =>
      call<{ id?: string }>(on, on.members[role], `records.${path}`, input);
    return {
      create: async (type, values) => {
        const got = await send('create', { typeId: type.id, values: byId(type, values) });
        return { ...learnt(got), ...(got.status === 200 ? { id: got.data.id } : {}) };
      },
      update: async (type, id, expectedVersion, values) =>
        learnt(
          await send('update', {
            typeId: type.id,
            id,
            expectedVersion,
            values: byId(type, values),
          }),
        ),
      remove: async (type, id, expectedVersion) =>
        learnt(await send('remove', { typeId: type.id, id, expectedVersion })),
    };
  };
  const asTheSystem = (): Writer => {
    const actor = { userId: null, staffId: null, requestId: 'k2-part-15' };
    const db = getTenantDb(on.tenantId);
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const outcome = async (p: Promise<{ id: string } | undefined>) => {
      try {
        const row = await p;
        return { code: 'ok', ...(row ? { id: row.id } : {}) };
      } catch (error) {
        const { code, issues } = error as Outcome;
        if (typeof code !== 'string') throw error;
        return { code, ...(issues ? { issues } : {}) };
      }
    };
    return {
      create: (type, values) => outcome(store.create(type.id, { values: byId(type, values) })),
      update: async (type, id, expectedVersion, values) => {
        const sent = { expectedVersion, values: byId(type, values) };
        const { code, issues } = await outcome(store.update(type.id, id, sent));
        return { code, ...(issues ? { issues } : {}) };
      },
      remove: async (type, id, expectedVersion) => {
        const gone = store.remove(type.id, id, { expectedVersion }).then(() => undefined);
        return outcome(gone);
      },
    };
  };
  const WRITERS: [string, () => Writer][] = [
    ['through the API as an admin', () => through('admin')],
    ['under the system policy', asTheSystem],
  ];

  const made = async (got: Promise<Outcome & { id?: string }>): Promise<string> => {
    const { id, ...rest } = await got;
    if (!id) throw new Error(`not created: ${JSON.stringify(rest)}`);
    return id;
  };
  const LINE = { description: 'Work', quantity: 1, unit_price: eur(100) };
  /** A draft with a line and a tax row, on a company of its own; `open: false`: hidden from `seller`. */
  async function draft(opts: { open?: boolean } = {}) {
    const entity = await addEntity(on, `D${newId().slice(-6).toUpperCase()}`);
    const admin = through('admin');
    const id = await made(
      admin.create(invoice, {
        legal_entity: entity,
        issue_date: '2026-03-15',
        note: opts.open === false ? 'closed' : 'open',
      }),
    );
    const lineId = await made(admin.create(line, { ...LINE, invoice: id }));
    const [taxId] = await asSystem(world(), (c) =>
      insertSystemRows(c, tax.id, [{ values: byId(tax, { invoice: id, tax_code: 'S25' }) }]),
    );
    return { id, lineId, taxId: String(taxId) };
  }
  const post = (id: string) =>
    asSystem(world(), (c) =>
      writeSystemColumns(
        c,
        invoice.id,
        id,
        byId(invoice, {
          status: 'posted',
          number: `F-${newId()}`,
          posted_at: '2026-03-15T10:00:00.000Z',
          posted_by: on.members.admin.userId,
        }),
      ),
    );
  /** The stored row, every column of it. */
  const rowOf = async (type: RecordTypeDef, id: string): Promise<Record<string, unknown>> => {
    const [found] = await inTenant<{ row: Record<string, unknown> }>(
      on,
      `select to_jsonb(r) as row from tenant.${type.table} r where id = $1::uuid`,
      [id],
    );
    if (!found) throw new Error(`no row ${id} in ${type.table}`);
    return found.row;
  };
  const versionOf = async (type: RecordTypeDef, id: string) =>
    Number((await rowOf(type, id)).version);

  /** A sound value of the field that no new row has. */
  function forged(field: FieldDef, otherInvoice: string): unknown {
    // The last option is never the default of a column.
    if (field.type === 'choice') return field.options?.at(-1)?.id;
    if (field.type === 'reference') return otherInvoice;
    if (field.type === 'user') return on.members.seller.userId;
    if (field.type === 'money') return eur(4_711);
    if (field.type === 'number') return 7;
    if (field.type === 'dateTime') return '2026-01-02T03:04:05.000Z';
    if (field.type === 'text' || field.type === 'longText') return 'forged';
    throw new Error(`no value for a field of type ${field.type}: add one here`);
  }
  const systemValues = (type: RecordTypeDef, otherInvoice: string): Sent =>
    Object.fromEntries(
      type.fields
        .filter((f) => isSystemField(type, f))
        .map((f) => [f.key, forged(f, otherInvoice)]),
    );
  /** The columns in which two rows differ. */
  const differing = (before: Record<string, unknown>, after: Record<string, unknown>) =>
    Object.keys(after)
      .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .sort();

  it.each(WRITERS)(
    'part 15 K2 case 2: records.update with a value for every system field of an invoice and its line changes none, %s',
    async (_, writer) => {
      const other = await draft();
      const { id, lineId } = await draft();
      // The counts are those of the system columns of design 3.2, so no field is missed here.
      const sent: [RecordTypeDef, string, Sent, number, [string, string]][] = [
        [invoice, id, systemValues(invoice, other.id), 27, ['note', 'open now']],
        [line, lineId, systemValues(line, other.id), 5, ['description', 'More work']],
      ];
      for (const [type, rowId, values, count, [key, text]] of sent) {
        expect(Object.keys(values), type.key).toHaveLength(count);
        const before = await rowOf(type, rowId);
        // Any save writes who made it and when; these columns tell nothing of a sent value.
        const trail = ['updated_at', 'updated_by', 'version'];
        const written = async () =>
          differing(before, await rowOf(type, rowId)).filter((c) => !trail.includes(c));
        expect(await writer().update(type, rowId, 1, values)).toEqual({ code: 'ok' });
        expect(await written()).toEqual([]);
        // Beside a field of a person only that field is written.
        const mixed = await writer().update(type, rowId, 2, { ...values, [key]: text });
        expect(mixed).toEqual({ code: 'ok' });
        expect(await written()).toEqual([key]);
        expect((await rowOf(type, rowId))[key]).toBe(text);
      }
    },
  );

  it.each(WRITERS)(
    'part 15 K2 case 2: records.create and records.update on the tax type are FORBIDDEN, %s',
    async (_, writer) => {
      const { id, taxId } = await draft();
      const before = await rowsOf(on, ['rt_invoice_tax']);
      const FORBIDDEN = { code: 'FORBIDDEN' };
      expect(await writer().create(tax, { invoice: id, tax_code: 'S0' })).toEqual(FORBIDDEN);
      expect(await writer().create(tax, {})).toEqual(FORBIDDEN);
      expect(await writer().update(tax, taxId, 1, { tax_code: 'S0' })).toEqual(FORBIDDEN);
      expect(await writer().update(tax, taxId, 1, {})).toEqual(FORBIDDEN);
      expect(await writer().remove(tax, taxId, 1)).toEqual(FORBIDDEN);
      expect(await rowsOf(on, ['rt_invoice_tax'])).toEqual(before);
    },
  );

  it.each(WRITERS)(
    'part 15 K2 case 2: records.update and records.remove of a posted invoice are document_posted, %s',
    async (_, writer) => {
      const { id } = await draft();
      // The control: as a draft the same caller writes it.
      expect(await writer().update(invoice, id, 1, { note: 'open still' })).toEqual({ code: 'ok' });
      await post(id);
      const version = await versionOf(invoice, id);
      const before = await rowOf(invoice, id);
      const note = fieldOf(invoice, 'note').id;
      const status = fieldOf(invoice, 'status').id;
      expect(await writer().update(invoice, id, version, { note: 'open again' })).toEqual(
        invalid(note, 'document_posted'),
      );
      // Nor back to a draft, by the value of a system field.
      expect(await writer().update(invoice, id, version, { status: 'draft' })).toEqual(
        invalid(status, 'document_posted'),
      );
      expect(await writer().remove(invoice, id, version)).toEqual(invalid('id', 'document_posted'));
      expect(await rowOf(invoice, id)).toEqual(before);
    },
  );

  it.each(WRITERS)(
    'part 15 K2 case 2: records.update and records.remove of a line of a posted invoice are document_posted, %s',
    async (_, writer) => {
      const [{ id, lineId }, free] = [await draft(), await draft()];
      // The control: as a line of a draft the same caller writes it.
      expect(await writer().update(line, lineId, 1, { quantity: 2 })).toEqual({ code: 'ok' });
      await post(id);
      const before = await rowsOf(on, ['rt_invoice_line']);
      const parent = fieldOf(line, 'invoice').id;
      const posted = (path: string) => invalid(path, 'document_posted');
      expect(await writer().update(line, lineId, 2, { quantity: 3 })).toEqual(
        posted(fieldOf(line, 'quantity').id),
      );
      expect(await writer().remove(line, lineId, 2)).toEqual(posted('id'));
      // A line neither leaves the posted invoice nor comes to it.
      expect(await writer().update(line, lineId, 2, { invoice: free.id })).toEqual(posted(parent));
      expect(await writer().update(line, free.lineId, 1, { invoice: id })).toEqual(posted(parent));
      expect(await writer().create(line, { invoice: id, ...LINE })).toEqual(posted(parent));
      expect(await rowsOf(on, ['rt_invoice_line'])).toEqual(before);
    },
  );

  it.each(['seller', 'blind'] as const)(
    'part 15 K2 case 2: the role %s, which cannot read the invoice, gets NOT_FOUND and never document_posted',
    async (role) => {
      const [posted, still] = [await draft({ open: false }), await draft({ open: false })];
      await post(posted.id);
      const before = await rowsOf(on, ['rt_invoice']);
      for (const id of [posted.id, still.id, newId()]) {
        const version = id === posted.id ? 2 : 1;
        const NOT_FOUND = { code: 'NOT_FOUND' };
        expect(await through(role).update(invoice, id, version, { note: 'open' })).toEqual(
          NOT_FOUND,
        );
        expect(await through(role).update(invoice, id, version, {})).toEqual(NOT_FOUND);
        expect(await through(role).remove(invoice, id, version)).toEqual(NOT_FOUND);
      }
      expect(await rowsOf(on, ['rt_invoice'])).toEqual(before);
    },
  );

  it.each(['seller', 'blind'] as const)(
    'part 15 K2 case 2: a line of the role %s on an invoice it cannot read is document_parent, posted or not',
    async (role) => {
      const [posted, still] = [await draft({ open: false }), await draft({ open: false })];
      await post(posted.id);
      const before = await rowsOf(on, ['rt_invoice_line']);
      const parent = fieldOf(line, 'invoice').id;
      const refused = invalid(parent, 'document_parent');
      // To an invoice it cannot read, an unknown one among them.
      for (const id of [posted.id, still.id, newId()]) {
        expect(await through(role).create(line, { invoice: id, ...LINE })).toEqual(refused);
        expect(await through(role).update(line, still.lineId, 1, { invoice: id })).toEqual(refused);
      }
      // And a line that is on one, which the role may read by itself.
      for (const { lineId } of [posted, still]) {
        expect(await through(role).update(line, lineId, 1, { quantity: 9 })).toEqual(refused);
        expect(await through(role).remove(line, lineId, 1)).toEqual(refused);
      }
      expect(await rowsOf(on, ['rt_invoice_line'])).toEqual(before);
    },
  );

  it('part 15 K2 case 2: the same role writes an invoice it can read, and is told when that one is posted', async () => {
    const { id, lineId } = await draft();
    const seller = through('seller');
    expect(await seller.update(invoice, id, 1, { note: 'open too' })).toEqual({ code: 'ok' });
    expect(await seller.create(line, { invoice: id, ...LINE })).toMatchObject({ code: 'ok' });
    expect(await seller.update(line, lineId, 1, { quantity: 2 })).toEqual({ code: 'ok' });
    await post(id);
    expect(await seller.remove(invoice, id, await versionOf(invoice, id))).toEqual(
      invalid('id', 'document_posted'),
    );
    expect(await seller.remove(line, lineId, 2)).toEqual(invalid('id', 'document_posted'));
  });
});

describe("part 15 K2: a tenant's configuration", () => {
  interface Draft {
    open: boolean;
    baseVersion: number;
    rev: number;
    issues: Issue[];
  }
  const admin = (ws: InvoiceWorkspace) => ws.members.admin as InvoiceMember;
  const draftOf = async (ws: InvoiceWorkspace): Promise<Draft> => {
    const got = await call<{ draft: Draft }>(ws, admin(ws), 'builder.draftGet');
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    return got.data.draft;
  };
  /** What a publish writes; a refused one leaves the draft as it is too. */
  const WRITTEN = [
    'config_versions',
    'config_state',
    'config_object_revs',
    'config_draft_entries',
    'audit_log',
    'audit_log_v2',
    'outbox',
    'outbox_v2',
  ];

  /** Applies `ops` to an empty draft, reads its issues and tries to publish it. */
  async function attempt(ws: InvoiceWorkspace, ops: object[]): Promise<string[]> {
    const open = await draftOf(ws);
    if (open.open) await call(ws, admin(ws), 'builder.draftDiscard', { expectedRev: open.rev });
    const { rev: expectedRev } = await draftOf(ws);
    const applied = await call(ws, admin(ws), 'builder.draftApply', { expectedRev, ops });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);

    const { baseVersion, rev, issues } = await draftOf(ws);
    const before = await rowsOf(ws, WRITTEN);
    const publish = { baseVersion, expectedRev: rev };
    const refused = await call(ws, admin(ws), 'builder.publish', publish);
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(learnt(refused)).toEqual({ code: 'VALIDATION', issues });
    expect(await rowsOf(ws, WRITTEN)).toEqual(before);
    return issues.map((i) => `${i.path} ${i.code}`).sort();
  }

  /**
   * A soundly mapped type on `rt_invoice` of the tenant's own. Its ids are smaller than those of
   * the template: of two types on one table the schema rule names the one with the larger id, so
   * what names this one is the rule that only a template brings such a type.
   */
  const OWN: InvoiceTypeIds = {
    company: '0190a5e0-0000-7000-8000-0000000e1100',
    invoice: '0190a5e0-0000-7000-8000-0000000e1200',
    line: '0190a5e0-0000-7000-8000-0000000e1300',
    tax: '0190a5e0-0000-7000-8000-0000000e1400',
  };
  /** The operations that add the objects of these types to a tenant's draft. */
  const adding = (ids: InvoiceTypeIds, ...types: string[]) =>
    invoiceDoc(ids)
      .filter((o) => types.includes(o.id) || types.includes(String(o.body.typeId)))
      .map(({ id, kind, key, body }) => ({
        op: 'add',
        object: { id, kind, key: `x_${key}`, body },
      }));
  const bodyOf = (id: string) => invoiceDoc().find((o) => o.id === id)?.body ?? {};

  it("part 15 K2 case 3: a type of the tenant's own on rt_invoice beside the template's is invalid_storage", async () => {
    const ops = adding({ ...OWN, company: INVOICE_IDS.company }, OWN.invoice);
    // Others follow: the template's type is the second one on the table now.
    expect(await attempt(on, ops)).toContain(`objects.${OWN.invoice} invalid_storage`);
  });

  it('part 15 K2 case 3: the same type in a tenant without the template is invalid_storage', async () => {
    const ops = adding(OWN, OWN.company, OWN.invoice);
    // The one issue: every column is soundly mapped.
    expect(await attempt(bare, ops)).toEqual([`objects.${OWN.invoice} invalid_storage`]);
  });

  it.each(['nothing', 'tenant_id', 'net_total_currency'])(
    "part 15 K2 case 3: a field on the template's type mapped to the undeclared column %s is invalid_column",
    async (column) => {
      const id = newId();
      const body = { typeId: invoice.id, name: { en: 'Mine' }, order: 900, type: 'text', column };
      const ops = [{ op: 'add', object: { id, kind: 'field', key: 'x_mine', body } }];
      expect(await attempt(on, ops)).toEqual([`objects.${id} invalid_column`]);
    },
  );

  it("part 15 K2 case 3: a field of the template's type moved to an undeclared column is invalid_column", async () => {
    const { id } = fieldOf(invoice, 'note');
    const ops = [{ op: 'update', id, body: { ...bodyOf(id), column: 'nothing' } }];
    expect(await attempt(on, ops)).toContain(`objects.${id} invalid_column`);
  });

  it("part 15 K2 case 3: the template's type without its status field is invalid_column", async () => {
    const ops = [{ op: 'remove', id: fieldOf(invoice, 'status').id }];
    expect(await attempt(on, ops)).toEqual([`objects.${invoice.id} invalid_column`]);
  });

  it('part 15 K2 case 3: the parent field of a line without cascade is invalid_column', async () => {
    const { id } = fieldOf(line, 'invoice');
    const { onDelete, ...body } = bodyOf(id);
    expect(onDelete).toBe('cascade');
    expect(await attempt(on, [{ op: 'update', id, body }])).toEqual([
      `objects.${id} invalid_column`,
    ]);
    const cleared = [{ op: 'update', id, body: { ...body, onDelete: 'clear', required: false } }];
    expect(await attempt(on, cleared)).toEqual([`objects.${id} invalid_column`]);
  });
});
