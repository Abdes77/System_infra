// The system's own writes on documents (step T15DS08; docs/design/part-15.md D7, 4.4;
// store/documents.ts): the document and all its lines locked in one order, system columns and rows
// written with the trail of a save, the stored formulas right on the posted row, and the setting of
// the guards on only around the writing statements. Each case has a tenant of its own.
import {
  commitChange,
  InvalidChangeError,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { codeOf, lockPeriod } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { ConflictError, type FillBudget, fillRecordIndex, NotFoundError } from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import {
  insertSystemRows,
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  writeSystemColumns,
} from '../../src/system.ts';
import { testIndexTable } from '../../src/testing.ts';
import {
  actor,
  asSystem,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  ISSUED,
  type Sent,
  typeByKey,
  untilBlockedBy,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const world = (change?: (schema: SchemaView) => void) => documentWorld(tenants, change);
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const POSTED_AT = '2026-03-15T10:00:00.000Z';
/** What a posting writes on the header, by field key. */
const posting = (more: Sent = {}): Sent => ({
  status: 'posted',
  number: `F-${newId()}`,
  posted_at: POSTED_AT,
  posted_by: actor.userId,
  total: eur(125),
  ...more,
});
/** `writeSystemColumns` in a change of its own, with values by field key. */
const write = (
  w: DocumentWorld,
  type: RecordTypeDef,
  id: string,
  values: Sent,
  opts?: Parameters<typeof writeSystemColumns>[4],
) => asSystem(w, (c) => writeSystemColumns(c, type.id, id, byId(type, values), opts));
/** The values of a row by field key. */
const byKey = (type: RecordTypeDef, row: RecordRow): Sent =>
  Object.fromEntries(
    type.fields.filter((f) => f.id in row.values).map((f) => [f.key, row.values[f.id]]),
  );
const rowOf = async (w: DocumentWorld, type: RecordTypeDef, id: string): Promise<Sent> =>
  (await w.everything(type, id)).row as Sent;
/** The issues of a refusal of the store. */
const refusal = (...issues: [string, string][]) => ({
  name: 'ValidationError',
  issues: issues.map(([path, code]) => ({ path, code })),
});
const parentOf = (w: DocumentWorld, type = w.line) => fieldOf(type, 'invoice').id;

/** `run` is refused with `InvalidChangeError` and leaves the row `id` of `type` as it is. */
async function invalid(
  w: DocumentWorld,
  type: RecordTypeDef,
  id: string,
  run: () => Promise<unknown>,
) {
  const before = await w.everything(type, id);
  await expect(run()).rejects.toBeInstanceOf(InvalidChangeError);
  expect(await w.everything(type, id)).toEqual(before);
}

describe('the locks', () => {
  it('system lock: the document with its values and its status, a posted one too', async () => {
    const w = await world();
    const id = await w.draft({ note: 'As agreed' });
    const lock = () => asSystem(w, (c) => lockDocument(c, w.invoice.id, id));
    const draft = await lock();
    expect(draft).toMatchObject({ id, typeId: w.invoice.id, version: 1, status: 'draft' });
    expect(byKey(w.invoice, draft as RecordRow)).toMatchObject({
      note: 'As agreed',
      issue_date: ISSUED,
      legal_entity: w.entity,
      status: 'draft',
    });
    await w.post(id);
    expect(await lock()).toMatchObject({ id, status: 'posted' });
  });

  it("system lock: null for another tenant's id, a deleted row and no id at all", async () => {
    const [w, other] = [await world(), await world()];
    const [foreign, gone] = [await other.draft(), await w.draft()];
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    for (const id of [foreign, gone, newId(), 'no-id']) {
      expect(await asSystem(w, (c) => lockDocument(c, w.invoice.id, id)), id).toBeNull();
    }
    // Only a document table has documents; a type of another schema is not known.
    const line = await w.addLine(await w.draft());
    for (const [type, error] of [
      [w.line.id, InvalidChangeError],
      [w.company.id, InvalidChangeError],
      [newId(), NotFoundError],
    ] as const) {
      const locked = asSystem(w, (c) => lockDocument(c, type, line));
      await expect(locked).rejects.toBeInstanceOf(error);
    }
  });

  it('system lock: a second change waits until the first one ended', async () => {
    const w = await world();
    const id = await w.draft();
    const first = await hold(w, (tx) =>
      lockDocument({ tx, schema: w.schema, actor }, w.invoice.id, id),
    );
    let answered = false;
    const second = asSystem(w, (c) => lockDocument(c, w.invoice.id, id)).then((row) => {
      answered = true;
      return row;
    });
    await untilBlockedBy(w, first.pid);
    expect(answered).toBe(false);
    await first.commit();
    expect(await second).toMatchObject({ id, status: 'draft' });
  });

  it('system lock: a posting that writes its lines backwards passes beside an index fill', async () => {
    // Without an indexed field of the invoice itself, whose fill would wait for the invoice.
    const w = await world((schema) => {
      for (const field of typeByKey(schema, 'invoice').fields) field.indexed = false;
    });
    const invoice = await w.draft();
    const lines = [await w.addLine(invoice), await w.addLine(invoice)].sort();
    const net = (tx: TenantWriteTx, n: number) =>
      writeSystemColumns(
        { tx, schema: w.schema, actor },
        w.line.id,
        lines[n] as string,
        byId(w.line, { net_amount: eur(100) }),
      );
    const posting = await hold(
      w,
      async (tx) => {
        const c = { tx, schema: w.schema, actor };
        await lockDocument(c, w.invoice.id, invoice);
        await readChildren(c, w.line.id, parentOf(w), invoice);
        await net(tx, 1);
      },
      (tx) => net(tx, 0),
    );
    // The fill locks the lines in id order, without their document.
    const all: FillBudget = {
      remainingMs: () => Number.POSITIVE_INFINITY,
      expired: () => false,
    };
    const later = () => new Date(Date.now() + 61_000);
    const filling = fillRecordIndex(w.db, w.schema, all, { now: later });
    await untilBlockedBy(w, posting.pid);
    const both = await Promise.allSettled([posting.commit(), filling]);
    // Either side of a deadlock (40P01) would be a rejection here.
    expect(both.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))).toEqual([
      'ok',
      'ok',
    ]);
    for (const id of lines) {
      expect(await rowOf(w, w.line, id)).toMatchObject({ net_amount: 100, version: 2 });
    }
  });
});

describe('the lines of a document', () => {
  const read = (w: DocumentWorld, invoice: string, limit?: number, type = w.line) =>
    asSystem(w, (c) => readChildren(c, type.id, parentOf(w, type), invoice, limit));

  it('system children: by position, the ones without one last, then by id', async () => {
    const w = await world();
    const [invoice, other] = [await w.draft(), await w.draft()];
    const add = (position?: number) =>
      w.addLine(invoice, position === undefined ? {} : { position });
    const late = [await add(), await add()].sort();
    const [ten, two] = [await add(10), await add(2)];
    const same = [await add(5), await add(5)].sort();
    const gone = await add(1);
    await w.store.remove(w.line.id, gone, { expectedVersion: 1 });
    await w.addLine(other, { position: 1 });
    const rows = await read(w, invoice);
    expect(rows.map((r) => r.id)).toEqual([two, ...same, ten, ...late]);
    expect(byKey(w.line, rows[0] as RecordRow)).toMatchObject({
      invoice,
      position: 2,
      unit_price: eur(100),
      supply: 'services',
    });
  });

  it('system children: more rows than the limit are an error, never a part of them', async () => {
    const w = await world();
    const invoice = await w.draft();
    for (let n = 0; n < 3; n += 1) await w.addLine(invoice);
    expect(await read(w, invoice, 3)).toHaveLength(3);
    await expect(read(w, invoice, 2)).rejects.toBeInstanceOf(InvalidChangeError);
    for (const limit of [0, 1_001, 1.5, Number.NaN]) {
      await expect(read(w, invoice, limit), String(limit)).rejects.toBeInstanceOf(
        InvalidChangeError,
      );
    }
    // The default is the most: 1,000 rows come, one more does not.
    await asSystem(w, (c) =>
      insertSystemRows(
        c,
        w.line.id,
        Array.from({ length: 997 }, () => ({ values: byId(w.line, { invoice }) })),
      ),
    );
    expect(await read(w, invoice)).toHaveLength(1_000);
    await w.addLine(invoice);
    await expect(read(w, invoice)).rejects.toBeInstanceOf(InvalidChangeError);
  });

  it('system children: only the lines of this tenant, by the field that names the document', async () => {
    const [w, other] = [await world(), await world()];
    const foreign = await other.draft();
    await other.addLine(foreign);
    expect(await read(w, foreign)).toEqual([]);
    expect(await read(w, newId(), undefined, w.tax)).toEqual([]);
    const invoice = await w.draft();
    for (const [type, field] of [
      [w.line, fieldOf(w.line, 'product').id],
      [w.line, 'invoice'],
      [w.tax, parentOf(w)],
      [w.invoice, fieldOf(w.invoice, 'credits').id],
    ] as const) {
      const asked = asSystem(w, (c) => readChildren(c, type.id, field, invoice));
      await expect(asked, field).rejects.toBeInstanceOf(InvalidChangeError);
    }
  });
});

describe('system columns', () => {
  it('system write: the columns of a draft and of its line, one version and one history row', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    const row = await write(w, w.invoice, invoice, {
      kind: 'credit_note',
      seller_name: 'Studio',
      exchange_rate: 11.25,
      total: eur(125),
    });
    expect(row).toMatchObject({ id: invoice, version: 2, updatedBy: actor.userId });
    expect(byKey(w.invoice, row)).toMatchObject({ seller_name: 'Studio', total: eur(125) });
    const { row: stored, history } = await w.everything(w.invoice, invoice);
    expect(stored).toMatchObject({
      kind: 'credit_note',
      exchange_rate: 11.25,
      total: 125,
      total_currency: 'EUR',
      status: 'draft',
      version: 2,
    });
    expect(history.slice(1)).toEqual([
      {
        version: 2,
        action: 'update',
        changes: byId(w.invoice, {
          kind: ['invoice', 'credit_note'],
          seller_name: [null, 'Studio'],
          exchange_rate: [null, 11.25],
          total: [null, eur(125)],
        }),
      },
    ]);
    const net = await write(w, w.line, line, { net_amount: eur(100), tax_rate: 25 });
    expect(net.version).toBe(2);
    expect(await rowOf(w, w.line, line)).toMatchObject({ net_amount: 100, tax_rate: 25 });
    // A null empties the column, both parts of an amount.
    await write(w, w.line, line, { net_amount: null });
    expect(await rowOf(w, w.line, line)).toMatchObject({
      net_amount: null,
      net_amount_currency: null,
      version: 3,
    });
  });

  it('system write: a field of a person is refused, in the call that posts too', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    await invalid(w, w.invoice, invoice, () => write(w, w.invoice, invoice, { note: 'x' }));
    await invalid(w, w.invoice, invoice, () =>
      write(w, w.invoice, invoice, posting({ due_date: '2026-04-14' })),
    );
    await invalid(w, w.line, line, () => write(w, w.line, line, { tax_code: 'S25' }));
  });

  it('system write: fillEmpty fills the header in the version and history row of the posting', async () => {
    const w = await world();
    const invoice = await w.draft();
    const filled = { buyer_name: 'Buyer AB', due_date: '2026-04-14', currency: 'EUR' };
    const row = await write(w, w.invoice, invoice, posting(filled), { fillEmpty: true });
    expect(row.version).toBe(2);
    const { row: stored, history } = await w.everything(w.invoice, invoice);
    expect(stored).toMatchObject({ ...filled, status: 'posted', version: 2 });
    expect(history).toHaveLength(2);
    expect(history[1]?.changes).toMatchObject(
      byId(w.invoice, {
        status: ['draft', 'posted'],
        buyer_name: [null, 'Buyer AB'],
        due_date: [null, '2026-04-14'],
        currency: [null, 'EUR'],
      }),
    );
  });

  it('system write: fillEmpty fills the empty tax code of a line, never one that is set', async () => {
    const w = await world();
    const invoice = await w.draft();
    const [empty, set] = [
      await w.addLine(invoice),
      await w.addLine(invoice, { tax_code: 'EXEMPT' }),
    ];
    const values = { tax_code: 'S25', tax_rate: 25, posted_tax_code: 'S25' };
    const row = await write(w, w.line, empty, values, { fillEmpty: true });
    expect(row.version).toBe(2);
    const { row: stored, history } = await w.everything(w.line, empty);
    expect(stored).toMatchObject(values);
    expect(history).toHaveLength(2);
    await invalid(w, w.line, set, () => write(w, w.line, set, values, { fillEmpty: true }));
    // The line follows its own state, not that of the call: a filled one is not filled again.
    await invalid(w, w.line, empty, () =>
      write(w, w.line, empty, { tax_code: 'S25' }, { fillEmpty: true }),
    );
  });

  it('system write: fillEmpty refuses what has a value and what the number was taken for', async () => {
    const [NUMBERED, DOUBLE, OWN] = [newId(), newId(), newId()];
    const w = await world((schema) => {
      typeByKey(schema, 'invoice').fields.push(
        { id: NUMBERED, key: 'own_number', type: 'text', autoNumber: {} },
        { id: DOUBLE, key: 'double', type: 'money', computed: { formula: 'total + total' } },
        { id: OWN, key: 'own', type: 'text' },
      );
    });
    const fill = { fillEmpty: true };
    const invoice = await w.draft({ note: 'Mine' });
    // The columns are emptied behind the store: `fillEmpty` must not depend on the value.
    const bare = await w.draft();
    await w.owner((c) =>
      c.query(
        `update tenant.rt_invoice set issue_date = null, legal_entity_id = null, extra = $2::jsonb
          where id = $1`,
        [bare, JSON.stringify({ [OWN]: '' })],
      ),
    );
    const line = await w.addLine(invoice);
    for (const values of [{ note: 'Other' }, { note: 'Mine' }, { note: null }]) {
      await invalid(w, w.invoice, invoice, () => write(w, w.invoice, invoice, values, fill));
    }
    for (const values of [
      { issue_date: ISSUED },
      { legal_entity: w.entity },
      { own_number: 'N-1' },
      { double: eur(2) },
    ]) {
      await invalid(w, w.invoice, bare, () => write(w, w.invoice, bare, values, fill));
    }
    await invalid(w, w.line, line, () =>
      write(w, w.line, line, { invoice: bare, tax_rate: 25 }, fill),
    );
    // A field of the tenant itself, in `extra`; an empty text is no value.
    await write(w, w.invoice, bare, { own: 'Filled' }, fill);
    expect((await rowOf(w, w.invoice, bare)).extra).toEqual({ [OWN]: 'Filled' });
  });

  it('system write: fillEmpty needs a draft, or a line of one', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    await w.post(invoice);
    const fill = { fillEmpty: true };
    await invalid(w, w.invoice, invoice, () =>
      write(w, w.invoice, invoice, { buyer_name: 'x', payment_state: 'paid' }, fill),
    );
    await invalid(w, w.line, line, () => write(w, w.line, line, { tax_code: 'S25' }, fill));
  });

  it('system write: a posted row takes its operational columns and no other', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    await w.post(invoice);
    const paid = { paid_amount: eur(125), open_amount: eur(0), payment_state: 'paid' };
    expect((await write(w, w.invoice, invoice, paid)).version).toBe(2);
    const reversed = await write(w, w.invoice, invoice, { status: 'reversed' });
    expect(byKey(w.invoice, reversed)).toMatchObject({ ...paid, status: 'reversed' });
    const before = [await w.everything(w.invoice, invoice), await w.everything(w.line, line)];
    const posted = refusal(['id', 'document_posted']);
    for (const values of [{ total: eur(1) }, { number: 'F-2' }, { seller_name: 'x' }]) {
      await expect(write(w, w.invoice, invoice, values)).rejects.toMatchObject(posted);
    }
    await expect(write(w, w.line, line, { net_amount: eur(1) })).rejects.toMatchObject(posted);
    expect([await w.everything(w.invoice, invoice), await w.everything(w.line, line)]).toEqual(
      before,
    );
  });

  it('system write: a status goes from draft to posted to reversed only', async () => {
    const w = await world();
    const [draft, invoice] = [await w.draft(), await w.draft()];
    await w.post(invoice);
    const outcome = (id: string, status: string) =>
      write(w, w.invoice, id, { status }).then(() => 'ok', codeOf);
    // No refusal of the store: only a fault of the calling code asks for one of these.
    expect(await outcome(draft, 'reversed')).toBe('DOCUMENT_TRANSITION');
    expect(await outcome(draft, 'posted')).toBe('DOCUMENT_TRANSITION');
    expect(await outcome(invoice, 'draft')).toBe('DOCUMENT_TRANSITION');
    expect(await outcome(invoice, 'reversed')).toBe('ok');
    expect(await outcome(invoice, 'posted')).toBe('DOCUMENT_TRANSITION');
  });

  it('system write: a value the table refuses is the answer of the store', async () => {
    const w = await world();
    const [first, second] = [await w.draft(), await w.draft()];
    await write(w, w.invoice, first, posting({ number: 'F-1' }));
    const before = await w.everything(w.invoice, second);
    const number = fieldOf(w.invoice, 'number').id;
    await expect(write(w, w.invoice, second, posting({ number: 'F-1' }))).rejects.toMatchObject(
      refusal([number, 'number_taken']),
    );
    const currency = fieldOf(w.invoice, 'currency').id;
    await expect(
      write(w, w.invoice, second, { currency: 'eur' }, { fillEmpty: true }),
    ).rejects.toMatchObject(refusal([currency, 'invalid_format']));
    expect(await w.everything(w.invoice, second)).toEqual(before);
  });

  it('system write: a closed period of the company refuses the posting', async () => {
    const w = await world();
    const invoice = await w.draft();
    await w.owner((c) => lockPeriod(c, w.tenant.tenantId, w.entity, '2026-03-31'));
    const before = await w.everything(w.invoice, invoice);
    await expect(write(w, w.invoice, invoice, posting())).rejects.toMatchObject(
      refusal(['id', 'period_locked']),
    );
    expect(await w.everything(w.invoice, invoice)).toEqual(before);
    // The draft itself may still be priced.
    expect((await write(w, w.invoice, invoice, { total: eur(1) })).version).toBe(2);
  });

  it('system write: nothing changed writes nothing', async () => {
    const w = await world();
    const invoice = await w.draft();
    const values = { total: eur(125), exchange_rate: 1.5, posted_at: '2026-03-15T11:00:00+01:00' };
    await write(w, w.invoice, invoice, values);
    const before = await w.everything(w.invoice, invoice);
    const again = await write(w, w.invoice, invoice, { ...values, seller_name: null });
    expect(again.version).toBe(2);
    expect(byKey(w.invoice, again)).toMatchObject({ posted_at: POSTED_AT });
    expect((await write(w, w.invoice, invoice, {})).version).toBe(2);
    expect(await w.everything(w.invoice, invoice)).toEqual(before);
  });

  it('system write: the expected version, and a row that is not there', async () => {
    const [w, other] = [await world(), await world()];
    const invoice = await w.draft();
    const total = { total: eur(1) };
    await write(w, w.invoice, invoice, total, { expectedVersion: 1 });
    const before = await w.everything(w.invoice, invoice);
    for (const expectedVersion of [1, 3]) {
      const late = write(w, w.invoice, invoice, { total: eur(2) }, { expectedVersion });
      await expect(late).rejects.toBeInstanceOf(ConflictError);
      await expect(late).rejects.toMatchObject({ current: { id: invoice, version: 2 } });
    }
    expect(await w.everything(w.invoice, invoice)).toEqual(before);
    const [foreign, gone] = [await other.draft(), await w.draft()];
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    const line = await w.addLine(invoice);
    // An id of another tenant, a deleted row, a row of another table, no id at all.
    for (const id of [foreign, gone, line, newId(), 'no-id']) {
      await expect(write(w, w.invoice, id, total), id).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(await rowOf(other, other.invoice, foreign)).toMatchObject({ total: null, version: 1 });
  });

  it('system write: a tax row stays with its document', async () => {
    const w = await world();
    const [invoice, other] = [await w.draft(), await w.draft()];
    await replaceTax(w, invoice, [S25]);
    const tax = (await taxRows(w, invoice))[0]?.id as string;
    for (const to of [other, null]) {
      await invalid(w, w.tax, tax, () => write(w, w.tax, tax, { invoice: to, rate: 12 }));
    }
    expect((await write(w, w.tax, tax, { invoice, rate: 12 })).version).toBe(2);
  });

  it('system write: a key or a value that does not fit the type is refused', async () => {
    const w = await world();
    const invoice = await w.draft();
    const send = (values: Sent, type = w.invoice) =>
      asSystem(w, (c) => writeSystemColumns(c, type.id, invoice, values as never));
    const id = (key: string) => fieldOf(w.invoice, key).id;
    for (const values of [
      { total: eur(1) },
      { [newId()]: 1 },
      { [fieldOf(w.line, 'net_amount').id]: eur(1) },
      { [id('total')]: 125 },
      { [id('total')]: { amount: 1.5, currency: 'EUR' } },
      { [id('total')]: undefined },
      { [id('posted_at')]: 'yesterday' },
      { [id('posted_by')]: 'nobody' },
      { [id('status')]: 1 },
      { [id('seller_name')]: 'x'.repeat(501) },
      // The column holds twelve decimals: the formulas would have seen another rate.
      { [id('exchange_rate')]: 1.12345678901234 },
    ]) {
      await invalid(w, w.invoice, invoice, () => send(values));
    }
    // A type on no table of documents has no system columns.
    await expect(send({}, w.company)).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(
      asSystem(w, (c) => writeSystemColumns(c, newId(), invoice, {})),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('system write: fields are found by their column, whatever the tenant made of them', async () => {
    const own = newId();
    const w = await world((schema) => {
      const invoice = typeByKey(schema, 'invoice');
      // The tenant removed the options of the state and mapped the note with a field of its own.
      fieldOf(invoice, 'status').options = [{ id: 'other' }];
      const note = fieldOf(invoice, 'note');
      invoice.fields = invoice.fields.filter((f) => f !== note);
      invoice.fields.push({ ...note, id: own, key: 'remark' });
    });
    const invoice = await w.draft();
    await write(w, w.invoice, invoice, posting({ remark: 'Own' }), { fillEmpty: true });
    expect(await rowOf(w, w.invoice, invoice)).toMatchObject({ status: 'posted', note: 'Own' });
  });
});

const TWICE = { invoice: newId(), line: newId(), tax: newId() };
const UNPOSTED = newId();
const LIVE = { open: newId(), state: newId(), changed: newId() };
/** Formulas a tenant added: some stored with the row, some computed when read. */
const formulas = (schema: SchemaView): void => {
  const made = (id: string, key: string, type: FieldDef['type'], formula: string): FieldDef => ({
    id,
    key,
    type,
    computed: { formula },
  });
  typeByKey(schema, 'invoice').fields.push(
    made(TWICE.invoice, 'twice', 'money', 'total + total'),
    made(UNPOSTED, 'unposted', 'boolean', 'ISBLANK(posted_at)'),
    made(LIVE.open, 'open_twice', 'money', 'open_amount + open_amount'),
    made(LIVE.state, 'state', 'boolean', 'status = "posted"'),
    made(LIVE.changed, 'changed', 'dateTime', 'updated_at'),
  );
  typeByKey(schema, 'invoice_line').fields.push(
    made(TWICE.line, 'twice', 'money', 'net_amount + net_amount'),
  );
  typeByKey(schema, 'invoice_tax').fields.push(made(TWICE.tax, 'twice', 'money', 'tax + tax'));
};

describe('stored formulas', () => {
  it('system formulas: over the total and the time of posting, right on the posted row', async () => {
    const w = await world(formulas);
    expect(schemaIssues(w.schema)).toEqual([]);
    const invoice = await w.draft();
    expect((await rowOf(w, w.invoice, invoice)).extra).toEqual({ [UNPOSTED]: true });
    const row = await write(w, w.invoice, invoice, posting());
    const now = { [TWICE.invoice]: eur(250), [UNPOSTED]: false };
    expect(row.values).toMatchObject(now);
    const { row: stored, history } = await w.everything(w.invoice, invoice);
    expect(stored).toMatchObject({ status: 'posted', extra: now, version: 2 });
    expect(history).toHaveLength(2);
    expect(history[1]?.changes).toMatchObject({
      [TWICE.invoice]: [null, eur(250)],
      [UNPOSTED]: [true, false],
    });
    // A payment leaves them alone: the posted row is not computed again.
    await write(w, w.invoice, invoice, { payment_state: 'partial' });
    const after = await w.everything(w.invoice, invoice);
    expect(after.row?.extra).toEqual(stored?.extra);
    expect(after.history[2]?.changes).toEqual(
      byId(w.invoice, { payment_state: [null, 'partial'] }),
    );
  });

  it('system formulas: over the net amount of a line, right before the document is posted', async () => {
    const w = await world(formulas);
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    await write(w, w.line, line, { net_amount: eur(100) });
    await w.post(invoice);
    const { row, history } = await w.everything(w.line, line);
    expect(row?.extra).toEqual({ [TWICE.line]: eur(200) });
    expect(history[1]).toMatchObject({
      version: 2,
      changes: { [TWICE.line]: [null, eur(200)] },
    });
  });

  it('system formulas: an inserted and a replaced row have theirs', async () => {
    const w = await world(formulas);
    const [invoice] = await asSystem(w, (c) =>
      insertSystemRows(c, w.invoice.id, [{ values: byId(w.invoice, { total: eur(10) }) }]),
    );
    const extra = { [TWICE.invoice]: eur(20), [UNPOSTED]: true };
    const made = await w.everything(w.invoice, invoice as string);
    expect(made.row?.extra).toEqual(extra);
    expect(made.history).toEqual([
      expect.objectContaining({
        action: 'create',
        changes: expect.objectContaining({
          [TWICE.invoice]: [null, eur(20)],
          [UNPOSTED]: [null, true],
        }),
      }),
    ]);
    for (const tax of [25, 30]) {
      await replaceTax(w, invoice as string, [{ rate: 25, tax: eur(tax) }]);
      const [row] = await taxRows(w, invoice as string);
      const { row: stored, history } = await w.everything(w.tax, row?.id as string);
      expect(stored?.extra).toEqual({ [TWICE.tax]: eur(tax * 2) });
      expect(history.at(-1)?.changes).toMatchObject({
        [TWICE.tax]: [tax === 25 ? null : eur(50), eur(tax * 2)],
      });
    }
  });

  it('system formulas: one added after the posting leaves the posted rows as they are', async () => {
    const w = await world();
    const [invoice, draft] = [await w.draft(), await w.draft()];
    await write(w, w.invoice, invoice, posting());
    const schema = structuredClone(w.schema);
    formulas(schema);
    const pay = (id: string) =>
      asSystem(
        w,
        (c) =>
          writeSystemColumns(c, w.invoice.id, id, byId(w.invoice, { payment_state: 'partial' })),
        { schema },
      );
    // A value in `extra` would be refused by the guard, and the payment with it.
    await pay(invoice);
    expect(await rowOf(w, w.invoice, invoice)).toMatchObject({
      payment_state: 'partial',
      extra: {},
    });
    await pay(draft);
    expect((await rowOf(w, w.invoice, draft)).extra).toEqual({ [UNPOSTED]: true });
  });

  it('system formulas: over what still changes, computed when read, never stored', async () => {
    const w = await world(formulas);
    const invoice = await w.draft();
    const live = async () => {
      const got = await w.store.computed(w.invoice.id, [invoice], Object.values(LIVE));
      const row = await w.store.get(w.invoice.id, invoice);
      const stored = (await rowOf(w, w.invoice, invoice)).extra as Sent;
      for (const id of Object.values(LIVE)) expect(stored).not.toHaveProperty(id);
      expect(got[invoice]?.[LIVE.changed]?.value).toBe(row?.updatedAt);
      return [LIVE.open, LIVE.state].map((id) => got[invoice]?.[id]?.value ?? null);
    };
    expect(await live()).toEqual([null, false]);
    await write(w, w.invoice, invoice, posting({ open_amount: eur(125) }));
    expect(await live()).toEqual([eur(250), true]);
    await write(w, w.invoice, invoice, { open_amount: eur(25), payment_state: 'partial' });
    expect(await live()).toEqual([eur(50), true]);
    await write(w, w.invoice, invoice, { status: 'reversed' });
    expect(await live()).toEqual([eur(50), false]);
  });
});

describe('system inserts', () => {
  it('system insert: drafts and lines of one, ids in the order of the rows', async () => {
    const w = await world();
    const credited = await w.draft();
    const [note, plain] = (await asSystem(w, (c) =>
      insertSystemRows(c, w.invoice.id, [
        {
          values: byId(w.invoice, {
            kind: 'credit_note',
            credits: credited,
            legal_entity: w.entity,
            issue_date: ISSUED,
          }),
        },
        { values: byId(w.invoice, { note: 'Second' }) },
      ]),
    )) as [string, string];
    expect(await rowOf(w, w.invoice, note)).toMatchObject({
      kind: 'credit_note',
      credits_id: credited,
      status: 'draft',
      owner_id: actor.userId,
      created_by: actor.userId,
      updated_by: actor.userId,
      version: 1,
    });
    // A column only the other row names is what the table makes of it.
    expect(await rowOf(w, w.invoice, plain)).toMatchObject({ kind: 'invoice', note: 'Second' });
    const values = [
      { invoice: plain, description: 'B', supply: null },
      { invoice: note, description: 'A', net_amount: eur(5) },
    ];
    const ids = await asSystem(w, (c) =>
      insertSystemRows(
        c,
        w.line.id,
        values.map((v) => ({ values: byId(w.line, v) })),
      ),
    );
    expect(await rowOf(w, w.line, ids[0] as string)).toMatchObject({
      invoice_id: plain,
      description: 'B',
      supply: null,
    });
    const { row, history } = await w.everything(w.line, ids[1] as string);
    expect(row).toMatchObject({ invoice_id: note, net_amount: 5, supply: 'services' });
    expect(history).toEqual([
      {
        version: 1,
        action: 'create',
        changes: byId(w.line, {
          invoice: [null, note],
          description: [null, 'A'],
          net_amount: [null, eur(5)],
          supply: [null, 'services'],
        }),
      },
    ]);
    expect(await asSystem(w, (c) => insertSystemRows(c, w.line.id, []))).toEqual([]);
  });

  it('system insert: rows of the system, and more of them than one statement takes', async () => {
    const w = await world();
    const invoice = await w.draft();
    const ids = await asSystem(w, (c) =>
      insertSystemRows(
        c,
        w.tax.id,
        Array.from({ length: 501 }, (_, rate) => ({ values: byId(w.tax, { invoice, rate }) })),
      ),
    );
    expect(new Set(ids).size).toBe(501);
    for (const rate of [0, 499, 500]) {
      const { row, history } = await w.everything(w.tax, ids[rate] as string);
      expect(row).toMatchObject({ invoice_id: invoice, rate });
      expect(history).toHaveLength(1);
    }
  });

  it('system insert: refused whole when one row does not fit', async () => {
    const [w, other] = [await world(), await world()];
    const [draft, posted, foreign] = [await w.draft(), await w.draft(), await other.draft()];
    const gone = await w.draft();
    await w.post(posted);
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    const insert = (type: RecordTypeDef, ...rows: Sent[]) =>
      asSystem(w, (c) =>
        insertSystemRows(
          c,
          type.id,
          rows.map((v) => ({ values: byId(type, v) })),
        ),
      );
    const fine = { invoice: draft, description: 'Fine' };
    const posts = refusal(['id', 'document_posted']);
    await expect(insert(w.line, fine, { invoice: posted })).rejects.toMatchObject(posts);
    await expect(insert(w.tax, { invoice: posted })).rejects.toMatchObject(posts);
    const parent = refusal(['id', 'document_parent']);
    for (const invoice of [foreign, newId(), null]) {
      await expect(insert(w.line, fine, { invoice })).rejects.toMatchObject(parent);
    }
    await expect(insert(w.line, fine, {})).rejects.toMatchObject(parent);
    // The guard alone takes a deleted draft for a document.
    for (const type of [w.line, w.tax]) {
      await expect(insert(type, { invoice: gone })).rejects.toMatchObject(parent);
    }
    for (const bad of [
      () => insert(w.invoice, { status: 'posted' }),
      () => insert(w.line, fine, { ...fine, quantity: 'many' }),
      () => insert(w.line, { ...fine, tax_rate: 0.00001 }),
      () => insert(w.company, { name: 'x' }),
    ]) {
      await expect(bad()).rejects.toBeInstanceOf(InvalidChangeError);
    }
    expect(await taxRows(w, draft, w.line)).toEqual([]);
  });
});

/** The rows of a document as the system reads them. */
const taxRows = (w: DocumentWorld, invoice: string, type = w.tax) =>
  asSystem(w, (c) => readChildren(c, type.id, parentOf(w, type), invoice));
const keyOf = (w: DocumentWorld) => (row: RecordRow) =>
  ['tax_code', 'category', 'rate'].map((k) => row.values[fieldOf(w.tax, k).id] ?? '').join(':');
/** `replaceSystemRows` of the tax rows in a change of its own; the key is of the row's own values. */
function replaceTax(
  w: DocumentWorld,
  invoice: string,
  rows: Sent[],
  over: Partial<SystemCtx> = {},
) {
  const keyed = rows.map((v) => ({
    key: [v.tax_code ?? '', v.category ?? '', v.rate ?? ''].join(':'),
    values: byId(w.tax, v) as Record<string, never>,
  }));
  return asSystem(
    w,
    (c) => replaceSystemRows(c, w.tax.id, parentOf(w, w.tax), invoice, keyed, keyOf(w)),
    over,
  );
}
const S25 = { tax_code: 'S25', category: 'S', rate: 25, taxable: eur(100), tax: eur(25) };
const S12 = { tax_code: 'S12', category: 'S', rate: 12, taxable: eur(50), tax: eur(6) };
const AE = { tax_code: 'AE', category: 'AE', rate: 0, taxable: eur(9), exemption_code: 'VATEX' };

describe('replaced system rows', () => {
  it('system replace: a row goes, one changes, one comes and one is not touched', async () => {
    const w = await world();
    const [invoice, other] = [await w.draft(), await w.draft()];
    await replaceTax(w, other, [S25]);
    expect(await replaceTax(w, invoice, [S25, S12, AE])).toEqual({ changed: true });
    const id = async (code: string) =>
      (await taxRows(w, invoice)).find((r) => r.values[fieldOf(w.tax, 'tax_code').id] === code)
        ?.id as string;
    const [kept, gone, changed] = [await id('S25'), await id('S12'), await id('AE')];
    const before = await w.everything(w.tax, kept);
    // The reason is left out: a row says all of itself.
    const { exemption_code: _, ...bare } = AE;
    const Z = { tax_code: 'Z', category: 'Z', rate: 0, taxable: eur(1) };
    expect(await replaceTax(w, invoice, [Z, bare, S25])).toEqual({ changed: true });
    expect(await w.everything(w.tax, kept)).toEqual(before);
    const removed = await w.everything(w.tax, gone);
    expect(removed.row?.deleted_at).not.toBeNull();
    expect(removed.row).toMatchObject({ version: 2, updated_by: actor.userId });
    expect(removed.history[1]).toEqual({ version: 2, action: 'delete', changes: {} });
    expect(removed.links).toEqual([]);
    const { row, history } = await w.everything(w.tax, changed);
    expect(row).toMatchObject({ exemption_code: null, taxable: 9, version: 2 });
    expect(history[1]?.changes).toEqual(byId(w.tax, { exemption_code: ['VATEX', null] }));
    const rows = await taxRows(w, invoice);
    expect(rows).toHaveLength(3);
    expect(await rowOf(w, w.tax, await id('Z'))).toMatchObject({ invoice_id: invoice, version: 1 });
    // The rows of the other document are as they were.
    expect(await taxRows(w, other)).toHaveLength(1);
  });

  it('system replace: the same rows again write nothing, on a posted document too', async () => {
    const w = await world();
    const invoice = await w.draft();
    expect(await replaceTax(w, invoice, [])).toEqual({ changed: false });
    await replaceTax(w, invoice, [S25, AE]);
    const all = async () =>
      Promise.all((await taxRows(w, invoice)).map((r) => w.everything(w.tax, r.id)));
    const before = await all();
    expect(await replaceTax(w, invoice, [AE, S25])).toEqual({ changed: false });
    await w.post(invoice);
    expect(await replaceTax(w, invoice, [S25, AE])).toEqual({ changed: false });
    const posted = refusal(['id', 'document_posted']);
    for (const rows of [[S25], [S25, AE, S12], [{ ...S25, tax: eur(24) }, AE]]) {
      await expect(replaceTax(w, invoice, rows)).rejects.toMatchObject(posted);
    }
    expect(await all()).toEqual(before);
  });

  it('system replace: two equal keys, a key that is read back as another one', async () => {
    const w = await world();
    const invoice = await w.draft();
    await replaceTax(w, invoice, [S25]);
    const [row] = await taxRows(w, invoice);
    const call = (rows: { key: string; values: Sent }[], type = w.tax, field = parentOf(w, type)) =>
      asSystem(w, (c) => replaceSystemRows(c, type.id, field, invoice, rows as never, keyOf(w)));
    const values = byId(w.tax, S25);
    const key = 'S25:S:25';
    for (const run of [
      () =>
        call([
          { key, values },
          { key, values },
        ]),
      () => call([{ key: 'mine', values }]),
      () => call([{ key, values: { [newId()]: 1 } }]),
      () => call([{ key, values: byId(w.tax, { ...S25, invoice: newId() }) }]),
      () => call([{ key, values }], w.tax, fieldOf(w.tax, 'rate').id),
      // The lines are a person's: nothing replaces them.
      () => call([], w.line),
      () => call([], w.invoice, fieldOf(w.invoice, 'credits').id),
    ]) {
      await invalid(w, w.tax, row?.id as string, run);
    }
    expect(await taxRows(w, invoice)).toHaveLength(1);
  });

  it('system replace: the document of this tenant only', async () => {
    const [w, other] = [await world(), await world()];
    const [foreign, gone] = [await other.draft(), await w.draft()];
    await replaceTax(other, foreign, [S25]);
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    for (const id of [foreign, gone, newId(), 'no-id']) {
      await expect(replaceTax(w, id, []), id).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(await taxRows(other, foreign)).toHaveLength(1);
  });

  it('system replace: the document is locked first, so a second change waits', async () => {
    const w = await world();
    const invoice = await w.draft();
    await replaceTax(w, invoice, [S25]);
    const first = await hold(w, (tx) =>
      lockDocument({ tx, schema: w.schema, actor }, w.invoice.id, invoice),
    );
    const second = replaceTax(w, invoice, [S25]);
    await untilBlockedBy(w, first.pid);
    await first.commit();
    expect(await second).toEqual({ changed: false });
  });
});

describe('the trail', () => {
  /** What the copies of a record hold: search words, index entries, links. */
  const copies = (w: DocumentWorld, id: string) =>
    w.owner(async (c) => ({
      search: (
        await c.query<{ words: string }>(
          'select tsv::text as words from tenant.search_index where record_id = $1',
          [id],
        )
      ).map((r) => r.words),
      index: await c.query(
        `select field_id::text as field, v_id::text as value from ${testIndexTable()}
          where record_id = $1 order by 1`,
        [id],
      ),
      links: await c.query(
        `select field_id::text as field, to_record_id::text as value from tenant.record_links
          where from_record_id = $1 order by 1`,
        [id],
      ),
    }));

  it('system trail: history, search, index and links follow a write of columns', async () => {
    const w = await world();
    const [invoice, credited] = [await w.draft(), await w.draft()];
    const credits = { field: fieldOf(w.invoice, 'credits').id, value: credited };
    await commitChange(w.db, {
      actor,
      action: 'record.update',
      object: { kind: 'record', id: invoice },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        writeSystemColumns(
          { tx, schema: w.schema, actor },
          w.invoice.id,
          invoice,
          byId(w.invoice, { credits: credited, seller_name: 'Quartzworks' }),
        ),
      audit: (row) => ({ typeId: w.invoice.id, version: row.version, changes: {} }),
      events: (row) => [
        {
          topic: 'record.updated',
          payload: { typeId: w.invoice.id, id: invoice, version: row.version },
        },
      ],
    });
    const got = await copies(w, invoice);
    expect(got.search).toEqual([expect.stringContaining('quartzworks')]);
    expect(got.index).toEqual([credits]);
    expect(got.links).toEqual([credits]);
    // The history names the actor, and the audit row of the same change the request.
    const { entries } = await w.store.history(w.invoice.id, invoice);
    expect(entries[0]).toMatchObject({
      version: 2,
      action: 'update',
      actor: { userId: actor.userId, staff: false, system: false },
    });
    expect(entries[0]).not.toHaveProperty('cause');
    const audited = await w.owner((c) =>
      c.query(
        `select request_id, actor_user_id::text as actor from (
           select request_id, actor_user_id, object_id, action from tenant.audit_log union all
           select request_id, actor_user_id, object_id, action from tenant.audit_log_v2) a
          where object_id = $1::text and action = 'record.update'`,
        [invoice],
      ),
    );
    expect(audited).toEqual([{ request_id: actor.requestId, actor: actor.userId }]);
    // An emptied reference leaves no link and no entry.
    await write(w, w.invoice, invoice, { credits: null });
    expect(await copies(w, invoice)).toMatchObject({ index: [], links: [] });
  });

  it('system trail: the same for inserted, replaced and deleted rows', async () => {
    const w = await world();
    const invoice = await w.draft();
    const [line] = (await asSystem(w, (c) =>
      insertSystemRows(c, w.line.id, [
        { values: byId(w.line, { invoice, description: 'Quartzworks' }) },
      ]),
    )) as [string];
    const parent = (type: RecordTypeDef) => [{ field: parentOf(w, type), value: invoice }];
    expect(await copies(w, line)).toEqual({
      search: [expect.stringContaining('quartzworks')],
      index: parent(w.line),
      links: parent(w.line),
    });
    await replaceTax(w, invoice, [{ ...S25, exemption_text: 'Firstword' }]);
    const tax = (await taxRows(w, invoice))[0]?.id as string;
    expect(await copies(w, tax)).toEqual({
      search: [expect.stringContaining('firstword')],
      index: parent(w.tax),
      links: parent(w.tax),
    });
    await replaceTax(w, invoice, [{ ...S25, exemption_text: 'Secondword' }]);
    expect((await copies(w, tax)).search).toEqual([expect.stringContaining('secondword')]);
    await replaceTax(w, invoice, []);
    expect(await copies(w, tax)).toEqual({ search: [], index: [], links: [] });
    const actors = await w.owner((c) =>
      c.query(
        `select action, actor_user_id::text as actor from tenant.record_versions
          where record_id = $1 order by version`,
        [tax],
      ),
    );
    expect(actors).toEqual(
      ['create', 'update', 'delete'].map((action) => ({ action, actor: actor.userId })),
    );
  });

  it('system trail: all of it is rolled back with the change', async () => {
    const w = await world();
    const [invoice, credited] = [await w.draft(), await w.draft()];
    await replaceTax(w, invoice, [S25]);
    const tax = (await taxRows(w, invoice))[0]?.id as string;
    const state = async () => [
      await w.everything(w.invoice, invoice),
      await w.everything(w.tax, tax),
      await copies(w, invoice),
      await copies(w, tax),
    ];
    const before = await state();
    let made: string[] = [];
    const failed = asSystem(w, async (c) => {
      const values = byId(w.invoice, { credits: credited, seller_name: 'Quartzworks' });
      await writeSystemColumns(c, w.invoice.id, invoice, values);
      made = await insertSystemRows(c, w.line.id, [{ values: byId(w.line, { invoice }) }]);
      await replaceSystemRows(c, w.tax.id, parentOf(w, w.tax), invoice, [], keyOf(w));
      throw new Error('the posting failed');
    });
    await expect(failed).rejects.toThrow('the posting failed');
    expect(await state()).toEqual(before);
    expect(await w.everything(w.line, made[0] as string)).toMatchObject({
      row: undefined,
      history: [],
    });
  });
});

describe('the setting of the guards', () => {
  const setting = async (tx: TenantWriteTx) =>
    (
      await tx.query<{ now: string | null }>(
        `select current_setting('erp.document_write', true) as now`,
      )
    )[0]?.now || 'off';
  /** What a statement of a person that sets a system column answers, in a savepoint of `tx`. */
  async function byHand(tx: TenantWriteTx, invoice: string): Promise<string> {
    await tx.query('savepoint by_hand');
    try {
      await tx.query('update tenant.rt_invoice set seller_name = $2 where id = $1::uuid', [
        invoice,
        'By hand',
      ]);
      return 'ok';
    } catch (e) {
      return codeOf(e);
    } finally {
      await tx.query('rollback to savepoint by_hand');
    }
  }
  const END = new Error('looked at');
  /** Runs `look` in a change that is always rolled back: a refused statement ends it anyway. */
  const looking = (w: DocumentWorld, look: (c: SystemCtx) => Promise<void>) =>
    expect(
      asSystem(w, async (c) => {
        await look(c);
        throw END;
      }),
    ).rejects.toBe(END);

  it('system setting: off after each function, and the next write by hand is refused', async () => {
    const w = await world();
    const invoice = await w.draft();
    await replaceTax(w, invoice, [S25]);
    await looking(w, async (c) => {
      const total = byId(w.invoice, { total: eur(1) });
      const row = { values: byId(w.line, { invoice }) };
      for (const [name, run] of Object.entries({
        lock: () => lockDocument(c, w.invoice.id, invoice),
        children: () => readChildren(c, w.line.id, parentOf(w), invoice),
        write: () => writeSystemColumns(c, w.invoice.id, invoice, total),
        unchanged: () => writeSystemColumns(c, w.invoice.id, invoice, total),
        insert: () => insertSystemRows(c, w.line.id, [row]),
        replace: () => replaceSystemRows(c, w.tax.id, parentOf(w, w.tax), invoice, [], keyOf(w)),
      })) {
        await run();
        expect(await setting(c.tx), name).toBe('off');
        expect(await byHand(c.tx, invoice), name).toBe('DOCUMENT_SYSTEM_COLUMN');
      }
    });
  });

  it('system setting: off after a refusal in a savepoint and after an error of the driver', async () => {
    const w = await world();
    const [invoice, posted] = [await w.draft(), await w.draft()];
    await w.post(posted);
    const values = byId(w.invoice, { total: eur(1) });
    await looking(w, async (c) => {
      for (const run of [
        () => writeSystemColumns(c, w.invoice.id, posted, values),
        () => insertSystemRows(c, w.line.id, [{ values: byId(w.line, { invoice: posted }) }]),
        () =>
          replaceSystemRows(
            c,
            w.tax.id,
            parentOf(w, w.tax),
            posted,
            [{ key: 'S25:S:25', values: byId(w.tax, S25) }],
            keyOf(w),
          ),
      ]) {
        await c.tx.query('savepoint attempt');
        await expect(run()).rejects.toBeInstanceOf(ValidationError);
        await c.tx.query('rollback to savepoint attempt');
        expect(await setting(c.tx)).toBe('off');
        expect(await byHand(c.tx, invoice)).toBe('DOCUMENT_SYSTEM_COLUMN');
      }
      // The statement never reached the database: the transaction lives, without a savepoint.
      const lost = new Error('not sent');
      const query = (async (text: string, params?: unknown[]) => {
        if (/^update/.test(text)) throw lost;
        return c.tx.query(text, params as never);
      }) as TenantWriteTx['query'];
      const { tenantId, storage } = c.tx;
      const broken = { ...c, tx: { tenantId, storage, query } };
      await expect(writeSystemColumns(broken, w.invoice.id, invoice, values)).rejects.toBe(lost);
      expect(await setting(c.tx)).toBe('off');
      expect(await byHand(c.tx, invoice)).toBe('DOCUMENT_SYSTEM_COLUMN');
    });
  });

  it('system setting: a second system write that overlaps the first one is refused', async () => {
    const w = await world();
    const [first, second] = [await w.draft(), await w.draft()];
    const values = byId(w.invoice, { total: eur(1) });
    await looking(w, async (c) => {
      const both = await Promise.allSettled(
        [first, second].map((id) => writeSystemColumns(c, w.invoice.id, id, values)),
      );
      expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
      expect((both[1] as PromiseRejectedResult).reason).toBeInstanceOf(InvalidChangeError);
      expect(await setting(c.tx)).toBe('off');
      // One after the other they pass, after a refused one too.
      expect(await writeSystemColumns(c, w.invoice.id, second, values)).toMatchObject({
        version: 2,
      });
    });
  });
});
