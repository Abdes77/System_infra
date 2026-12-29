// The CSV import on the document tables (step T15DS11; docs/design/part-15.md D4, D5; records.md
// §6.8 to §6.10): the dry run answers as the import does. A value of a system field is left out,
// not judged, and a required one is not asked for; the rows only the system makes are refused; a
// document that is not a draft, and a line without a draft its writer can read, have the code the
// real import gives. Every file is run both ways and the two reports are compared.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RecordTypeDef } from '@erp/records';
import { writeSystemColumns } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asSystem,
  byId,
  type DocumentWorld,
  fieldOf,
  invoiceSchema,
  type Sent,
  typeByKey,
} from '../../../records/test/documents/support.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { writeRow } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import {
  INVOICE_TEMPLATE_ID,
  type InvoiceWorkspace,
  invoiceWorkspace,
} from '../finance/invoice-template.ts';
import { addEntity, inTenant, may } from '../money/numbering-support.ts';

const schema = invoiceSchema();
const [invoice, line, tax] = ['invoice', 'invoice_line', 'invoice_tax'].map((key) =>
  typeByKey(schema, key),
) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];

/** A change of the tenant on a field of the template. */
const patched = (type: RecordTypeDef, key: string, patch: object) =>
  ({
    id: fieldOf(type, key).id,
    kind: 'field',
    key,
    rev: 1,
    base: { layer: INVOICE_TEMPLATE_ID, rev: 1 },
    patch,
  }) as unknown as ConfigObject;

const rules = Object.fromEntries(schema.types.map((t) => [t.id, may]));
const roles = {
  admin: { customize: true, rules },
  /** May write lines, and reads no invoice. */
  blind: { rules: { ...rules, [invoice.id]: { ...may, read: { allow: false } } } },
};
type Role = keyof typeof roles;

const app = testApp();
let ws: InvoiceWorkspace<Role>;
let entity: string;
beforeAll(async () => {
  ws = await invoiceWorkspace({
    roles,
    features: ['records.csv'],
    // A required system field, and a line type that leaves its document open.
    objects: [
      patched(invoice, 'status', { set: { '/required': true } }),
      patched(line, 'invoice', { set: { '/required': false } }),
    ],
  });
  entity = await addEntity(ws, 'HEAD', { isDefault: true });
}, 120_000);
afterAll(async () => {
  if (ws) await purgeTenant(ws.tenantId);
}, 60_000);

const call = async <T>(role: Role, path: string, input: unknown) =>
  (await app.as(ws.members[role].session, ws.host).call(path, input)) as {
    status: number;
    data: T;
  };
const create = async (type: RecordTypeDef, values: Sent): Promise<string> => {
  const input = { typeId: type.id, values: byId(type, values) };
  const { status, data } = await call<{ id: string }>('admin', 'records.create', input);
  expect(status, JSON.stringify(data)).toBe(200);
  return data.id;
};
const draft = () => create(invoice, { legal_entity: entity, issue_date: '2026-03-15' });
const lineOf = (id: string) =>
  create(line, { invoice: id, description: 'Work', quantity: 1, unit_price: EUR });
const EUR = { amount: 100, currency: 'EUR' };
async function posted(): Promise<{ id: string; lineId: string }> {
  const id = await draft();
  const lineId = await lineOf(id);
  const values = { status: 'posted', number: `F-${id}`, posted_at: '2026-03-15T10:00:00.000Z' };
  await asSystem({ db: ws.db, schema } as unknown as DocumentWorld, (c) =>
    writeSystemColumns(c, invoice.id, id, byId(invoice, values)),
  );
  return { id, lineId };
}

interface Report {
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
const stored = () =>
  inTenant(
    ws,
    [invoice, line, tax]
      .map((t) => `select id::text as id, version from tenant.${t.table}`)
      .join(' union all '),
  );
/**
 * What the file comes to, the same in the dry run, which writes nothing, and in the import: the
 * counts, and each error as `row field code`.
 */
async function both(
  type: RecordTypeDef,
  mode: 'create' | 'upsert',
  rows: string[],
  role: Role = 'admin',
) {
  const input = { typeId: type.id, mode, csv: rows.join('\r\n') };
  const run = async (dryRun: boolean) => {
    const { status, data } = await call<Report>(role, 'records.importCsv', { ...input, dryRun });
    expect(status, JSON.stringify(data)).toBe(200);
    const { created, updated, errors } = data;
    return { created, updated, errors: errors.map((e) => `${e.row} ${e.field} ${e.message}`) };
  };
  const before = await stored();
  const dry = await run(true);
  expect(await stored()).toEqual(before);
  expect(await run(false)).toEqual(dry);
  return dry;
}

describe('a dry run on the document tables', () => {
  it('leaves a system value out and asks for no system field, as the import does', async () => {
    // `status` is required and not sent; no option of `kind` has this name.
    const rows = ['legal_entity,note,kind,exchange_rate', 'HEAD,first,nonsense,7', 'HEAD,second,,'];
    expect(await both(invoice, 'create', rows)).toEqual({ created: 2, updated: 0, errors: [] });
    const [id, number] = [await draft(), fieldOf(invoice, 'number').key];
    const update = [`id,${number},status,kind`, `${id},F-9,posted,nonsense`];
    expect(await both(invoice, 'upsert', update)).toEqual({ created: 0, updated: 1, errors: [] });
    const [row] = await inTenant(
      ws,
      'select number, status, kind from tenant.rt_invoice where id = $1::uuid',
      [id],
    );
    expect(row).toEqual({ number: null, status: 'draft', kind: 'invoice' });
    // The fields of a person are judged as ever.
    const wrong = ['legal_entity,buyer_email,kind', 'HEAD,no address,nonsense'];
    expect((await both(invoice, 'create', wrong)).errors).toEqual(['2 buyer_email invalid_format']);
  });

  it('refuses the rows only the system makes', async () => {
    const id = await draft();
    const none = { created: 0, updated: 0, errors: ['2 null forbidden'] };
    expect(await both(tax, 'create', ['invoice,tax_code', `${id},S25`])).toEqual(none);
    expect(await both(tax, 'create', ['tax_code', 'S25'])).toEqual(none);
    expect(await both(tax, 'upsert', ['id,tax_code', `${newId()},S25`])).toEqual(none);
  });

  it('refuses a posted document before it judges the values of the row', async () => {
    const { id } = await posted();
    const open = await draft();
    const rows = ['id,note,buyer_email', `${id},late,no address`, `${open},in time,a@example.test`];
    expect(await both(invoice, 'upsert', rows)).toEqual({
      created: 0,
      updated: 1,
      errors: ['2 note document_posted'],
    });
  });

  it('refuses a line without a draft its writer can read, and one of a posted document', async () => {
    const [fixed, open] = [await posted(), await draft()];
    const head = 'invoice,description,quantity,unit_price,unit_price_currency';
    const added = [open, fixed.id, newId(), '', open].map((id) => `${id},Work,1,5,EUR`);
    expect(await both(line, 'create', [head, ...added])).toEqual({
      created: 2,
      updated: 0,
      errors: [
        '3 invoice document_posted',
        '4 invoice document_parent',
        '5 invoice document_parent',
      ],
    });
    // A bad value of the row comes first, as in the store.
    const bad = [head, `${fixed.id},,1,5,EUR`];
    expect((await both(line, 'create', bad)).errors).toEqual(['2 description required']);

    const [mine, other] = [await lineOf(open), await lineOf(open)];
    const moves = [
      [fixed.lineId, open],
      [mine, fixed.id],
      [mine, newId()],
      [mine, ''],
      [other, await draft()],
      // Both documents are looked for before the state of one is told.
      [fixed.lineId, newId()],
    ].map((cells) => cells.join(','));
    expect(await both(line, 'upsert', ['id,invoice', ...moves])).toEqual({
      created: 0,
      updated: 1,
      errors: [
        '2 invoice document_posted',
        '3 invoice document_posted',
        '4 invoice document_parent',
        '5 invoice document_parent',
        '7 invoice document_parent',
      ],
    });
    // Who reads no invoice is told nothing of its state.
    for (const id of [open, fixed.id, newId()]) {
      const got = await both(line, 'create', [head, `${id},Work,1,5,EUR`], 'blind');
      expect(got.errors).toEqual(['2 invoice document_parent']);
    }
    const theirs = ['id,description', `${mine},changed`];
    expect((await both(line, 'upsert', theirs, 'blind')).errors).toEqual([
      '2 invoice document_parent',
    ]);
  });

  it('leaves a matched line alone when only a system value or an empty default differs', async () => {
    const { id, lineId } = await posted();
    const who = await recipientAccess(ws.db, ws.tenantId, ws.members.admin.userId, 'test.csv.line');
    const type = who?.access.schema.types.find((t) => t.id === line.id);
    if (!who || !type) throw new Error('no member or no type');
    const match = fieldOf(type, 'invoice');
    const row = (values: Sent) => ({
      id: undefined,
      values: byId(type, { invoice: id, ...values }),
    });
    const write = (values: Sent) => writeRow(who.store, type, 'upsert', row(values), { match });
    // `service_place` is never empty: the store puts `supplier` in the place of no value.
    const same = { description: 'Work', service_place: null, tax_rate: 99, net_amount: EUR };
    expect(await write(same)).toBe('unchanged');
    expect((await who.store.get(line.id, lineId))?.version).toBe(1);
    // The control: a value of a person that differs is written, and refused on a posted document.
    await expect(write({ description: 'Other' })).rejects.toMatchObject({
      issues: [{ path: match.id, code: 'document_posted' }],
    });
  });
});
