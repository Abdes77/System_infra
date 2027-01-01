// The system's writes of many rows (step T15DS08b; docs/design/part-15.md D7; store/documents.ts,
// `writeSystemRows`): the same rows, trail and refusals as one `writeSystemColumns` per row, in a
// number of statements that does not grow with the rows. Below them the place of a service
// (migration 1516). Each case has a tenant of its own.
import { InvalidChangeError, type TenantWriteTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockPeriod } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import {
  ConflictError,
  type FillBudget,
  fillRecordIndex,
  NotFoundError,
  reconcileFieldSettings,
} from '../../src/index.ts';
import {
  insertSystemRows,
  lockDocument,
  readChildren,
  type SystemCtx,
  writeSystemColumns,
  writeSystemRows,
} from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import {
  actor,
  asSystem,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  plantLines,
  type Sent,
  typeByKey,
  untilBlockedBy,
  withServicePlace,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const LAYOUTS = ['legacy', 'split'] as const;
/**
 * Fields of the tenant's own: stored formulas on each type, a unique code and a file on a line. The
 * index also keeps the product and the rate of a line and the code of a tax row.
 */
const OWN = { line: newId(), tax: newId(), invoice: newId(), code: newId(), file: newId() };
const own = (schema: SchemaView): void => {
  const twice = (id: string, of: string): FieldDef => ({
    id,
    key: 'twice',
    type: 'money',
    computed: { formula: `${of} + ${of}` },
  });
  for (const [type, field] of [
    ['invoice_line', 'product'],
    ['invoice_line', 'tax_rate'],
    ['invoice_tax', 'tax_code'],
  ] as const) {
    fieldOf(typeByKey(schema, type), field).indexed = true;
  }
  typeByKey(schema, 'invoice').fields.push(twice(OWN.invoice, 'total'));
  typeByKey(schema, 'invoice_tax').fields.push(twice(OWN.tax, 'tax'));
  typeByKey(schema, 'invoice_line').fields.push(
    twice(OWN.line, 'net_amount'),
    { id: OWN.code, key: 'own_code', type: 'text', unique: true },
    { id: OWN.file, key: 'own_file', type: 'attachment' },
  );
};
/** A tenant with these fields, its unique keys kept from the start. */
async function world(layout?: (typeof LAYOUTS)[number]): Promise<DocumentWorld> {
  const w = await documentWorld(tenants, (schema) => own(withServicePlace(schema)));
  if (layout !== undefined) await setRecordStorage(w.tenant.tenantId, layout);
  await reconcileFieldSettings({ db: w.db, schema: w.schema });
  return w;
}

/** A row of a list with its values by field key. */
interface Row {
  id: string;
  values: Sent;
  expectedVersion?: number;
  commandId?: string;
}
type Opts = Parameters<typeof writeSystemRows>[3];
const FILL = { fillEmpty: true };
const sent = (type: RecordTypeDef, rows: readonly Row[]) =>
  rows.map((r) => ({ ...r, values: byId(type, r.values) }));
/** `writeSystemRows` in a change of its own. */
const batch = (w: DocumentWorld, type: RecordTypeDef, rows: readonly Row[], opts?: Opts) =>
  asSystem(w, (c) => writeSystemRows(c, type.id, sent(type, rows), opts));
/** The same rows by one `writeSystemColumns` each, in one change. */
const singles = (w: DocumentWorld, type: RecordTypeDef, rows: readonly Row[], opts: Opts = {}) =>
  asSystem(w, async (c) => {
    const out: RecordRow[] = [];
    for (const { id, values, expectedVersion } of sent(type, rows)) {
      out.push(await writeSystemColumns(c, type.id, id, values, { ...opts, expectedVersion }));
    }
    return out;
  });
const parentOf = (type: RecordTypeDef) => fieldOf(type, 'invoice').id;

/** What the database holds of a row and of every copy of it. */
async function traces(w: DocumentWorld, type: RecordTypeDef, id: string) {
  const { index } = await recordTablesOf(w.db);
  const kept = await w.everything(type, id);
  const copies = await w.owner(async (c) => ({
    actors: await c.query(
      `select actor_user_id::text as actor, cause, base_version, command_id
         from tenant.record_versions where record_id = $1 order by version`,
      [id],
    ),
    search: await c.query(
      'select type_id::text, tsv::text from tenant.search_index where record_id = $1',
      [id],
    ),
    index: await c.query(
      `select field_id::text as field, v_num, v_date, v_time, v_text, v_id::text from ${index}
        where record_id = $1 order by 1`,
      [id],
    ),
    keys: await c.query(
      `select field_id::text as field, type_id::text from tenant.record_unique_keys
        where record_id = $1 order by 1`,
      [id],
    ),
    files: await c.query(
      `select field_id::text as field, detached_at from tenant.file_objects
        where record_id = $1 order by 1`,
      [id],
    ),
  }));
  return { ...kept, ...copies };
}
const allTraces = async (w: DocumentWorld, type: RecordTypeDef, ids: readonly string[]) => {
  const out = [];
  for (const id of ids) out.push(await traces(w, type, id));
  return out;
};
/** `value` without its times, and with a name in the place of each id of `names`. */
function named(value: unknown, names: Record<string, string>): unknown {
  let text = JSON.stringify(value).replace(/"(created|updated)_at":\s*"[^"]*"/g, '"$1":"-"');
  for (const [id, name] of Object.entries(names)) text = text.replaceAll(id, name);
  return JSON.parse(text);
}

describe('a list and single calls', () => {
  /** Two drafts with the same rows: `a` is written as a list, `b` row by row. */
  async function sameTraces(
    w: DocumentWorld,
    type: RecordTypeDef,
    docs: [a: string, b: string],
    ids: [a: string[], b: string[]],
    values: Sent[],
    opts?: Opts,
  ) {
    const rows = (n: 0 | 1) => values.map((v, i) => ({ id: ids[n][i] as string, values: v }));
    const names = (n: 0 | 1) => ({
      [docs[n]]: 'the document',
      ...Object.fromEntries(ids[n].map((id, i) => [id, `row ${i}`])),
    });
    const strip = (answers: RecordRow[]) =>
      answers.map(({ createdAt: _, updatedAt: __, ...row }) => row);
    const [many, one] = [
      await batch(w, type, rows(0), opts),
      await singles(w, type, rows(1), opts),
    ];
    expect(many.map((r) => r.id)).toEqual(ids[0]);
    expect(named(strip(many), names(0))).toEqual(named(strip(one), names(1)));
    const got = await allTraces(w, type, ids[0]);
    expect(named(got, names(0))).toEqual(named(await allTraces(w, type, ids[1]), names(1)));
    return got;
  }

  it.each(LAYOUTS)('batch same: lines of a draft, in the %s layout', async (layout) => {
    const w = await world(layout);
    const docs: [string, string] = [await w.draft(), await w.draft()];
    const product = await w.newCompany();
    const lines = async (invoice: string) => [
      await w.addLine(invoice, { quantity: 0.125 }),
      await w.addLine(invoice, { discount_percent: 5 }),
      await w.addLine(invoice, { tax_code: 'S12', product }),
      await w.addLine(invoice),
    ];
    const all: [string[], string[]] = [await lines(docs[0]), await lines(docs[1])];
    const first = [
      { net_amount: eur(100), net_base: eur(1_125), tax_rate: 25, posted_tax_code: 'S25' },
      { net_amount: eur(-3), product, tax_code: 'S25', position: 7, discount_percent: undefined },
      { posted_tax_code: 'Quartzworks "ä" \\ é', tax_category: null },
      { net_amount: eur(9_007_199_254_740_991), tax_rate: 0.0001, unit: 'HUR' },
    ].map((v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)));
    const got = await sameTraces(w, w.line, docs, all, first, FILL);
    // The rows really differ, and the copies are there to be compared.
    expect(got[0]?.row).toMatchObject({ net_amount: 100, extra: { [OWN.line]: eur(200) } });
    expect(got[0]?.row).toMatchObject({ quantity: 0.125, supply: 'services', tax_rate: 25 });
    expect(got[1]?.row).toMatchObject({ position: 7, discount_percent: 5, tax_rate: null });
    expect(got[1]?.links).toHaveLength(2);
    expect(got.map((t) => t.index.length)).toEqual([2, 2, 2, 2]);
    expect(JSON.stringify(got[2]?.search)).toContain('quartzworks');
    // Emptied, changed and equal values over what is stored now.
    const second = [
      { net_amount: null, tax_rate: 25 },
      { net_amount: eur(4), posted_tax_code: null },
      { posted_tax_code: null },
      { net_amount: eur(9_007_199_254_740_991), tax_rate: 0.0001 },
    ];
    const after = await sameTraces(w, w.line, docs, all, second);
    expect(after[0]?.row).toMatchObject({ net_amount: null, net_amount_currency: null, extra: {} });
    expect(after.map((t) => t.row?.version)).toEqual([3, 3, 3, 2]);
    // The third list takes the indexed rate away again.
    const two: [string[], string[]] = [all[0].slice(0, 2), all[1].slice(0, 2)];
    const third = await sameTraces(w, w.line, docs, two, [{ tax_rate: null }, { tax_rate: 1 }]);
    expect(third.map((t) => t.index.length)).toEqual([1, 3]);
  });

  it.each(LAYOUTS)('batch same: tax rows, in the %s layout', async (layout) => {
    const w = await world(layout);
    const docs: [string, string] = [await w.draft(), await w.draft()];
    const rows = async (invoice: string) =>
      asSystem(w, (c) =>
        insertSystemRows(
          c,
          w.tax.id,
          [25, 12, 0].map((rate) => ({ values: byId(w.tax, { invoice, rate, tax: eur(rate) }) })),
        ),
      );
    const ids: [string[], string[]] = [await rows(docs[0]), await rows(docs[1])];
    const got = await sameTraces(w, w.tax, docs, ids, [
      { taxable: eur(100), tax: eur(24), tax_code: 'S25' },
      { tax: null, exemption_text: 'Firstword\nSecondword' },
      { taxable_base: eur(7), category: 'Z' },
    ]);
    expect(got[0]?.row).toMatchObject({ tax: 24, rate: 25, extra: { [OWN.tax]: eur(48) } });
    expect(JSON.stringify(got[1]?.search)).toContain('secondword');
  });

  it.each(LAYOUTS)('batch same: one document, in the %s layout', async (layout) => {
    const w = await world(layout);
    const docs: [string, string] = [await w.draft(), await w.draft()];
    const credited = await w.draft();
    const post = {
      status: 'posted',
      posted_at: '2026-03-15T11:00:00+01:00',
      posted_by: actor.userId,
      total: eur(125),
      exchange_rate: 11.25,
      credits: credited,
      buyer_name: 'Buyer AB',
      due_date: '2026-04-14',
    };
    const written = async (id: string, number: string) => {
      const list = [{ id, values: { ...post, number } }];
      const [row] = await (id === docs[0] ? batch : singles)(w, w.invoice, list, FILL);
      return { row, stored: await traces(w, w.invoice, id) };
    };
    // Two words that nothing else has, and that stand in the same place among the search words.
    const [a, b] = [await written(docs[0], 'QX'), await written(docs[1], 'ZX')];
    const names = { [docs[0]]: 'the document', [docs[1]]: 'the document' };
    const words = { QX: 'N', ZX: 'N', qx: 'n', zx: 'n' };
    const plain = ({ row, stored }: typeof a) =>
      named({ row: { ...row, createdAt: '', updatedAt: '' }, stored }, { ...names, ...words });
    expect(plain(a)).toEqual(plain(b));
    expect(a.stored.row).toMatchObject({ status: 'posted', version: 2, due_date: '2026-04-14' });
    expect(a.stored.row?.extra).toEqual({ [OWN.invoice]: eur(250) });
  });

  it('batch same: at the time the caller gives', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 2);
    const now = () => new Date('2026-03-15T10:00:00.123Z');
    const rows = sent(
      w.line,
      ids.map((id) => ({ id, values: { tax_rate: 25 } })),
    );
    const written = await asSystem(w, (c) => writeSystemRows(c, w.line.id, rows), { now });
    for (const row of written) expect(row.updatedAt).toBe('2026-03-15T10:00:00.123Z');
  });

  it('batch same: unique keys and files, a key that a deleted line gave free too', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 3);
    const [a, b, c] = ids as [string, string, string];
    const file = async () => {
      const id = newId();
      await w.owner((conn) =>
        conn.query(
          `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
                  uploaded_by)
           values ($1, $2, 'attachment', 'a.txt', 'text/plain', 3, 'clean', $3)`,
          [w.tenant.tenantId, id, actor.userId],
        ),
      );
      return id;
    };
    const files = [await file(), await file()];
    await batch(
      w,
      w.line,
      [
        { id: a, values: { own_code: 'K1', own_file: [files[0]] } },
        { id: b, values: { own_code: 'K2' } },
        { id: c, values: { own_file: [files[1]] } },
      ],
      FILL,
    );
    const [first, second, third] = await allTraces(w, w.line, [a, b, c]);
    const key = { field: OWN.code, type_id: w.line.id };
    expect([first?.keys, second?.keys, third?.keys]).toEqual([[key], [key], []]);
    const claimed = { field: OWN.file, detached_at: null };
    expect([first?.files, second?.files, third?.files]).toEqual([[claimed], [], [claimed]]);
    // A deleted line gave its key free.
    await w.store.remove(w.line.id, a, { expectedVersion: 2 });
    await batch(w, w.line, [{ id: c, values: { own_code: 'k1' } }], FILL);
    expect((await traces(w, w.line, c)).keys).toEqual([key]);
  });

  it('batch same: a key and a link that were left over are put right for several rows', async () => {
    const w = await world();
    const [holder, a, b] = (await plantLines(w, await w.draft(), 3)) as [string, string, string];
    const [product, old] = [await w.newCompany(), await w.newCompany()];
    const field = fieldOf(w.line, 'product').id;
    await batch(w, w.line, [{ id: holder, values: { own_code: 'K1' } }], FILL);
    // The holder lost its value and `a` has a link without a value: neither is there after a save.
    await w.owner(async (c) => {
      await c.query('update tenant.rt_invoice_line set extra = extra - $2::text where id = $1', [
        holder,
        OWN.code,
      ]);
      await c.query(
        `insert into tenant.record_links
           (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
         values ($1, $2, $3, $4, $5)`,
        [w.tenant.tenantId, w.line.id, a, field, old],
      );
    });
    const rows = [
      { id: a, values: { product, own_code: 'k1' } },
      { id: b, values: { product, own_code: 'K2' } },
    ];
    const got = await batch(w, w.line, rows, FILL);
    expect(got.map((r) => r.version)).toEqual([2, 2]);
    const key = { field: OWN.code, type_id: w.line.id };
    const kept = await allTraces(w, w.line, [holder, a, b]);
    expect(kept.map((t) => t.keys)).toEqual([[], [key], [key]]);
    const links = await w.owner((c) =>
      c.query(
        `select from_record_id::text as id, to_record_id::text as target from tenant.record_links
          where field_id = $1 order by array_position($2::uuid[], from_record_id)`,
        [field, [holder, a, b]],
      ),
    );
    expect(links.map((l) => ({ ...l }))).toEqual([
      { id: a, target: product },
      { id: b, target: product },
    ]);
  });
});

describe('refused lists', () => {
  /** A refusal as its caller sees it. */
  const shape = (error: unknown) => {
    const { name, message, issues, current, rowId } = error as Record<string, unknown>;
    return { name, message, issues, current, rowId };
  };
  const caught = (run: Promise<unknown>): Promise<unknown> =>
    run.then(
      () => {
        throw new Error('nothing was refused');
      },
      (error) => error,
    );
  /** Six lines of a draft, and the values that change every one of them. */
  async function six() {
    const w = await world();
    const invoice = await w.draft();
    const ids = await plantLines(w, invoice, 6);
    const rows = (): Row[] => ids.map((id) => ({ id, values: { net_amount: eur(5) } }));
    return { w, invoice, ids, rows };
  }
  /**
   * The list `rows` is refused as `writeSystemColumns` refuses its row `bad`, with the id of the row.
   * The change goes on after it and is committed, and nothing of the list is stored; only after a
   * statement that the database refused (`failed`) there is no commit.
   */
  async function likeSingle(
    w: DocumentWorld,
    type: RecordTypeDef,
    rows: readonly Row[],
    bad: Row,
    opts?: Opts,
    kept: readonly string[] = rows.map((r) => r.id),
    failed = false,
  ) {
    const before = await allTraces(w, type, kept);
    const alone = shape(await caught(singles(w, type, [bad], opts)));
    let refusal: unknown;
    const change = asSystem(w, async (c) => {
      refusal = await caught(writeSystemRows(c, type.id, sent(type, rows), opts));
      await c.tx.query('select 1');
    });
    await (failed ? expect(change).rejects.toThrow() : change);
    expect(shape(refusal)).toEqual({ ...alone, rowId: bad.id });
    expect(await allTraces(w, type, kept)).toEqual(before);
    return refusal;
  }
  /** `rows` with `row` over the fourth one. */
  const withBad = (rows: Row[], row: Partial<Row>): [Row[], Row] => {
    const bad = { ...(rows[3] as Row), ...row };
    return [rows.map((r, i) => (i === 3 ? bad : r)), bad];
  };

  /** Six lines and a deleted one of the same draft. */
  type WithGone = Awaited<ReturnType<typeof six>> & { gone: string };
  it.each<[string, (s: WithGone) => string]>([
    ['a row that does not exist', () => newId()],
    ['a deleted row', ({ gone }) => gone],
    ['a row of another type', ({ invoice }) => invoice],
    ['no id', () => 'no-id'],
    ['an empty id', () => ''],
  ])('batch refusals: %s', async (_name, idOf) => {
    const lines = await six();
    const { w, invoice, ids, rows } = lines;
    const [gone] = (await plantLines(w, invoice, 1)) as [string];
    await w.store.remove(w.line.id, gone, { expectedVersion: 1 });
    const id = idOf({ ...lines, gone });
    const refusal = await likeSingle(w, w.line, ...withBad(rows(), { id }), {}, ids);
    expect(refusal).toBeInstanceOf(NotFoundError);
  });

  it('batch refusals: another version than the expected one, with the current row', async () => {
    const { w, rows } = await six();
    const refusal = await likeSingle(w, w.line, ...withBad(rows(), { expectedVersion: 2 }));
    expect(refusal).toBeInstanceOf(ConflictError);
    expect(refusal).toMatchObject({ current: { version: 1 } });
  });

  it('batch refusals: a field of a person', async () => {
    const { w, rows } = await six();
    const bad = withBad(rows(), { values: { net_amount: eur(5), tax_code: 'S25' } });
    expect(await likeSingle(w, w.line, ...bad)).toBeInstanceOf(InvalidChangeError);
  });

  it('batch refusals: fillEmpty on a field that has a value', async () => {
    const { w, rows } = await six();
    const bad = withBad(rows(), { values: { net_amount: eur(5), description: 'Mine' } });
    expect(await likeSingle(w, w.line, ...bad, FILL)).toBeInstanceOf(InvalidChangeError);
  });

  it('batch: overDefault writes over the default of a column, on a line of a draft, and over nothing else', async () => {
    const { w, invoice, rows } = await six();
    const over = { overDefault: true };
    const ids = rows().map(({ id }) => id);
    const placed = (place: string) => ids.map((id) => ({ id, values: { service_place: place } }));
    // Without the option it is a field of a person like every other, a filled one with `fillEmpty`.
    for (const opts of [{}, FILL]) {
      const refused = batch(w, w.line, placed('customer'), opts);
      await expect(refused).rejects.toBeInstanceOf(InvalidChangeError);
    }
    const commandId = newId();
    const named = placed('customer').map((row, i) => (i === 0 ? { ...row, commandId } : row));
    await batch(w, w.line, named, over);
    const commands = await w.owner((c) =>
      c.query(
        `select version, command_id::text as command from tenant.record_versions
          where record_id = $1 and version > 1 order by version`,
        [ids[0]],
      ),
    );
    expect(commands).toEqual([{ version: 2, command: commandId }]);
    // Any other value than the default stays, whoever wrote it, and with it the whole list.
    const [fresh] = (await plantLines(w, invoice, 1)) as [string];
    const mixed = [{ id: fresh, values: { service_place: 'customer' } }, ...placed('supplier')];
    await expect(batch(w, w.line, mixed, over)).rejects.toMatchObject({
      name: 'InvalidChangeError',
      rowId: ids[0],
    });
    const versions = await w.owner((c) =>
      c.query('select version, service_place from tenant.rt_invoice_line where id = any($1)', [
        [fresh, ids[0]],
      ]),
    );
    expect(versions).toHaveLength(2);
    expect(versions).toEqual(
      expect.arrayContaining([
        { version: 1, service_place: 'supplier' },
        { version: 2, service_place: 'customer' },
      ]),
    );
    // No other field of a person, and nothing of a posted document.
    const refused = async (values: Sent) => {
      const row = { id: fresh, values };
      await expect(batch(w, w.line, [row], over)).rejects.toBeInstanceOf(InvalidChangeError);
    };
    await refused({ service_place: 'customer', tax_code: 'S25' });
    await refused({ service_place: 'customer', invoice });
    // An empty field beside it is filled only with the option for that.
    await refused({ service_place: 'customer', unit: 'HUR' });
    await w.post(invoice);
    await refused({ service_place: 'customer' });
  });

  it('batch refusals: fillEmpty on the document of a line and on a computed field', async () => {
    const { w, invoice, rows } = await six();
    for (const values of [{ invoice }, { twice: eur(1) }]) {
      const refusal = await likeSingle(w, w.line, ...withBad(rows(), { values }), FILL);
      expect(refusal).toBeInstanceOf(InvalidChangeError);
    }
  });

  it.each<[string, Sent]>([
    ['a number for money', { net_amount: 5 }],
    ['part of a minor unit', { net_amount: { amount: 1.5, currency: 'EUR' } }],
    ['undefined', { net_amount: undefined }],
    ['a text that is too long', { tax_category: 'x'.repeat(501) }],
  ])('batch refusals: a value that does not fit its field, %s', async (_name, values) => {
    const { w, rows } = await six();
    const refusal = await likeSingle(w, w.line, ...withBad(rows(), { values }));
    expect(refusal).toBeInstanceOf(InvalidChangeError);
  });

  it('batch refusals: a value of a field the type does not have', async () => {
    const { w, rows } = await six();
    const unknown = sent(w.line, rows()).map((r, i) => (i === 3 ? { ...r, values: { x: 1 } } : r));
    await expect(asSystem(w, (c) => writeSystemRows(c, w.line.id, unknown))).rejects.toMatchObject({
      name: 'InvalidChangeError',
      rowId: unknown[3]?.id,
    });
  });

  it('batch refusals: a value the column rounds', async () => {
    const { w, rows } = await six();
    const refusal = await likeSingle(
      w,
      w.line,
      ...withBad(rows(), { values: { tax_rate: 0.00001 } }),
    );
    expect(refusal).toBeInstanceOf(InvalidChangeError);
  });

  it('batch refusals: a value a check of the table refuses, wherever it stands', async () => {
    const { w, ids, rows } = await six();
    for (const at of [0, 3, 5]) {
      const list = rows();
      const bad: Row = { ...(list[at] as Row), values: { net_amount: eur(5), unit: 'PCE' } };
      list[at] = bad;
      expect(await likeSingle(w, w.line, list, bad, FILL, ids, true)).toMatchObject({
        issues: [{ path: fieldOf(w.line, 'unit').id, code: 'unknown_option' }],
      });
    }
  });

  it('batch refusals: a number too large for its column, wherever it stands', async () => {
    const { w, ids, rows } = await six();
    for (const at of [0, 3, 5]) {
      const list = rows();
      const bad: Row = { ...(list[at] as Row), values: { net_amount: eur(5), tax_rate: 99_999 } };
      list[at] = bad;
      const refusal = await likeSingle(w, w.line, list, bad, {}, ids, true);
      expect(refusal).toMatchObject({ code: '22003', rowId: bad.id });
    }
  });

  it('batch refusals: a unique value another line has, or two rows of the list', async () => {
    const { w, ids, rows } = await six();
    const other = await w.addLine(await w.draft(), { own_code: 'Taken' });
    const bad = withBad(rows(), { values: { net_amount: eur(5), own_code: 'taken' } });
    const issues = [{ path: OWN.code, code: 'not_unique' }];
    expect(await likeSingle(w, w.line, ...bad, FILL)).toMatchObject({ issues });
    const twice = rows().map((r) => ({ ...r, values: { own_code: 'Same' } }));
    const before = await allTraces(w, w.line, [...ids, other]);
    await expect(batch(w, w.line, twice, FILL)).rejects.toMatchObject({ issues });
    expect(await allTraces(w, w.line, [...ids, other])).toEqual(before);
  });

  it('batch refusals: a file that cannot be claimed', async () => {
    const { w, rows } = await six();
    const bad = withBad(rows(), { values: { net_amount: eur(5), own_file: [newId()] } });
    expect(await likeSingle(w, w.line, ...bad, FILL)).toMatchObject({
      issues: [{ path: OWN.file, code: 'unknown_file' }],
    });
  });

  it('batch refusals: another document for a tax row', async () => {
    const w = await world();
    const [invoice, other] = [await w.draft(), await w.draft()];
    const ids = await asSystem(w, (c) =>
      insertSystemRows(
        c,
        w.tax.id,
        [25, 12, 0].map((rate) => ({ values: byId(w.tax, { invoice, rate }) })),
      ),
    );
    for (const to of [other, null]) {
      const rows: Row[] = ids.map((id) => ({ id, values: { invoice, tax: eur(1) } }));
      const bad: Row = { id: ids[1] as string, values: { invoice: to, tax: eur(1) } };
      rows[1] = bad;
      expect(await likeSingle(w, w.tax, rows, bad)).toBeInstanceOf(InvalidChangeError);
    }
  });

  it('batch refusals: the lines of a posted document, which names no row', async () => {
    const { w, invoice, ids, rows } = await six();
    await w.post(invoice);
    const before = await allTraces(w, w.line, ids);
    const refusal = await caught(batch(w, w.line, rows()));
    const alone = await caught(singles(w, w.line, rows().slice(0, 1)));
    expect(shape(refusal)).toEqual(shape(alone));
    expect(refusal).toMatchObject({ issues: [{ path: 'id', code: 'document_posted' }] });
    expect(refusal).not.toHaveProperty('rowId');
    // A person's field on a posted line is refused before the statement.
    const filled = rows().map((r) => ({ ...r, values: { tax_code: 'S25' } }));
    await expect(batch(w, w.line, filled, FILL)).rejects.toBeInstanceOf(InvalidChangeError);
    expect(await allTraces(w, w.line, ids)).toEqual(before);
  });

  it('batch refusals: the posting of a document into a closed period', async () => {
    const w = await world();
    const invoice = await w.draft();
    await w.owner((c) => lockPeriod(c, w.tenant.tenantId, w.entity, '2026-03-31'));
    const before = await traces(w, w.invoice, invoice);
    const posting = { status: 'posted', number: 'F-1', posted_at: '2026-03-15T10:00:00.000Z' };
    const row = { id: invoice, values: posting };
    await expect(batch(w, w.invoice, [row])).rejects.toMatchObject({
      issues: [{ path: 'id', code: 'period_locked' }],
    });
    expect(await traces(w, w.invoice, invoice)).toEqual(before);
  });

  it('batch refusals: a list that is not of one document, one type and distinct rows', async () => {
    const { w, invoice, ids, rows } = await six();
    const other = await w.draft();
    const [foreign] = (await plantLines(w, other, 1)) as [string];
    const net = { net_amount: eur(5) };
    const before = await allTraces(w, w.line, [...ids, foreign]);
    const many = Array.from({ length: 1_001 }, () => ({ id: newId(), values: net }));
    for (const list of [
      [...rows(), { id: foreign, values: net }],
      [...rows(), { id: ids[0] as string, values: net }],
      many,
    ]) {
      const refusal = await caught(batch(w, w.line, list));
      expect(refusal).toBeInstanceOf(InvalidChangeError);
      expect(refusal).not.toHaveProperty('rowId');
    }
    const drafts = [invoice, other].map((id) => ({ id, values: { total: eur(1) } }));
    await expect(batch(w, w.invoice, drafts)).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(batch(w, w.company, [])).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(asSystem(w, (c) => writeSystemRows(c, newId(), []))).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await allTraces(w, w.line, [...ids, foreign])).toEqual(before);
  });

  it('batch refusals: a second system write that overlaps the list', async () => {
    const { w, ids, rows } = await six();
    const both = await asSystem(w, (c) =>
      Promise.allSettled([
        writeSystemRows(c, w.line.id, sent(w.line, rows())),
        writeSystemRows(c, w.line.id, sent(w.line, rows())),
      ]),
    );
    expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((both[1] as PromiseRejectedResult).reason).toBeInstanceOf(InvalidChangeError);
    expect((await w.everything(w.line, ids[0] as string)).row).toMatchObject({ version: 2 });
  });
});

describe('changed and unchanged rows', () => {
  it('batch mixed: only the changed rows are written, and all come back in the order given', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 5);
    const net = (n: number) => ({ net_amount: eur(n) });
    await batch(w, w.line, [{ id: ids[1] as string, values: net(1) }]);
    const kept = [ids[1], ids[4]] as string[];
    const before = await allTraces(w, w.line, kept);
    const order = [3, 1, 0, 4, 2];
    const rows = order.map((n) => ({
      id: ids[n] as string,
      values: n === 4 ? { net_amount: null } : net(n),
    }));
    const got = await batch(w, w.line, rows);
    expect(got.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(got.map((r) => r.version)).toEqual([2, 2, 2, 1, 2]);
    expect(got.map((r) => r.values[fieldOf(w.line, 'net_amount').id] ?? null)).toEqual([
      eur(3),
      eur(1),
      eur(0),
      null,
      eur(2),
    ]);
    expect(await allTraces(w, w.line, kept)).toEqual(before);
    for (const n of [0, 2, 3]) {
      expect((await w.everything(w.line, ids[n] as string)).history).toHaveLength(1);
    }
  });

  it('batch mixed: nothing changed, or no row at all, writes nothing', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 3);
    const rows = ids.map((id, n) => ({ id, values: { tax_rate: n } }));
    await batch(w, w.line, rows);
    const before = await allTraces(w, w.line, ids);
    const texts: string[] = [];
    const got = await asSystem(w, async (c) => {
      const query = ((text: string, params?: unknown[]) => {
        texts.push(text.trim());
        return c.tx.query(text, params as never);
      }) as TenantWriteTx['query'];
      const { tenantId, storage } = c.tx;
      const seen = { ...c, tx: { tenantId, storage, query } };
      expect(await writeSystemRows(seen, w.line.id, [])).toEqual([]);
      expect(texts).toEqual([]);
      return writeSystemRows(seen, w.line.id, sent(w.line, rows));
    });
    expect(got.map((r) => r.version)).toEqual([2, 2, 2]);
    expect(texts.filter((t) => /^(insert|update|delete|with)/.test(t))).toEqual([]);
    expect(await allTraces(w, w.line, ids)).toEqual(before);
  });

  it('batch mixed: a column that only some rows name stays exactly as it is in the others', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 3);
    // More digits than a number of JavaScript holds, and an old value outside the schema.
    const fine = '0.12345678901234567890123';
    await w.owner(async (c) => {
      await c.query(`select set_config('erp.document_write', 'on', true)`);
      await c.query(
        `update tenant.rt_invoice_line set position = $1::numeric, extra = '{"old": "kept"}'`,
        [fine],
      );
      await c.query(`select set_config('erp.document_write', 'off', true)`);
    });
    const start = { net_amount: eur(7), tax_rate: 12.5, posted_tax_code: 'S12' };
    await batch(
      w,
      w.line,
      ids.map((id) => ({ id, values: start })),
    );
    const expectedVersion = 2;
    await batch(w, w.line, [
      { id: ids[0] as string, values: { net_amount: eur(1) }, expectedVersion },
      { id: ids[1] as string, values: { tax_rate: 25 }, expectedVersion },
      { id: ids[2] as string, values: { posted_tax_code: null }, expectedVersion },
    ]);
    const rows = await w.owner((c) =>
      c.query(
        `select position::text, net_amount::int, net_amount_currency as currency, tax_rate::text,
                posted_tax_code as code, extra ->> 'old' as old
           from tenant.rt_invoice_line order by array_position($1::uuid[], id)`,
        [ids],
      ),
    );
    const kept = {
      position: fine,
      net_amount: 7,
      currency: 'EUR',
      tax_rate: '12.5000',
      code: 'S12',
    };
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { ...kept, net_amount: 1, old: 'kept' },
      { ...kept, tax_rate: '25.0000', old: 'kept' },
      { ...kept, code: null, old: 'kept' },
    ]);
  });
});

describe('two writes at once', () => {
  const on = (w: DocumentWorld, tx: TenantWriteTx): SystemCtx => ({ tx, schema: w.schema, actor });

  it('batch race: two lists on one document in opposite orders, and no value is lost', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 40);
    const list = (order: string[], values: Sent) =>
      sent(
        w.line,
        order.map((id) => ({ id, values })),
      );
    const back = [...ids].reverse();
    const first = await hold(w, (tx) =>
      writeSystemRows(on(w, tx), w.line.id, list(ids, { net_amount: eur(1) })),
    );
    const second = batch(
      w,
      w.line,
      back.map((id) => ({ id, values: { tax_rate: 25 } })),
    );
    await untilBlockedBy(w, first.pid);
    await first.commit();
    const got = await second;
    // The second one saw what the first one wrote.
    expect(new Set(got.map((r) => r.version))).toEqual(new Set([3]));
    for (let round = 2; round < 8; round += 1) {
      await Promise.all([
        asSystem(w, (c) => writeSystemRows(c, w.line.id, list(ids, { net_amount: eur(round) }))),
        asSystem(w, (c) => writeSystemRows(c, w.line.id, list(back, { tax_rate: round }))),
      ]);
    }
    const rows = await w.owner((c) =>
      c.query(
        `select distinct version, net_amount::int as net, tax_rate::int as rate
           from tenant.rt_invoice_line`,
      ),
    );
    expect(rows.map((r) => ({ ...r }))).toEqual([{ version: 15, net: 7, rate: 7 }]);
  });

  it('batch race: a list given backwards passes beside an index fill', async () => {
    // Without an indexed field of the invoice itself, whose fill would wait for the invoice.
    const w = await documentWorld(tenants, (schema) => {
      for (const field of typeByKey(schema, 'invoice').fields) field.indexed = false;
    });
    const invoice = await w.draft();
    // The line the store makes asks for the fill of the index.
    const ids = [...(await plantLines(w, invoice, 30)), await w.addLine(invoice)].reverse();
    const net = (n: number) =>
      sent(
        w.line,
        ids.map((id) => ({ id, values: { net_amount: eur(n) } })),
      );
    const posting = await hold(
      w,
      (tx) => writeSystemRows(on(w, tx), w.line.id, net(1)),
      (tx) => writeSystemRows(on(w, tx), w.line.id, net(2)),
    );
    const all: FillBudget = {
      remainingMs: () => Number.POSITIVE_INFINITY,
      expired: () => false,
    };
    const later = () => new Date(Date.now() + 61_000);
    const filling = fillRecordIndex(w.db, w.schema, all, { now: later });
    await untilBlockedBy(w, posting.pid);
    const both = await Promise.allSettled([posting.commit(), filling]);
    expect(both.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))).toEqual([
      'ok',
      'ok',
    ]);
    expect((await w.everything(w.line, ids[0] as string)).row).toMatchObject({
      net_amount: 2,
      version: 3,
    });
  });
});

describe('two tenants', () => {
  /** What a refusal tells: everything of it but the id the caller sent. */
  const told = async (run: Promise<unknown>, id: string) => {
    const error = (await run.then(
      () => null,
      (e) => e,
    )) as Error;
    expect(error).toBeInstanceOf(NotFoundError);
    const own = Object.fromEntries(
      Object.getOwnPropertyNames(error)
        .filter((k) => k !== 'stack')
        .map((k) => [k, (error as unknown as Sent)[k]]),
    );
    return JSON.parse(JSON.stringify(own).replaceAll(id, 'the id'));
  };

  it('batch tenant: a row of another tenant in the list is a row that does not exist', async () => {
    const [a, b] = [await world(), await world()];
    const mine = await plantLines(a, await a.draft(), 3);
    const [theirs] = (await plantLines(b, await b.draft(), 1)) as [string];
    const before = [await allTraces(a, a.line, mine), await traces(b, b.line, theirs)];
    // Also with the right version and a wrong one: neither is told.
    for (const expectedVersion of [undefined, 1, 7]) {
      const list = (id: string): Row[] => [
        ...mine.map((m) => ({ id: m, values: { net_amount: eur(1) } })),
        { id, values: { net_amount: eur(1) }, expectedVersion },
      ];
      const none = newId();
      expect(await told(batch(a, a.line, list(theirs)), theirs)).toEqual(
        await told(batch(a, a.line, list(none)), none),
      );
    }
    expect([await allTraces(a, a.line, mine), await traces(b, b.line, theirs)]).toEqual(before);
  });

  it("batch tenant: another tenant's rows with the same ids stay as they are", async () => {
    const [a, b] = [await world(), await world()];
    const invoice = await a.draft();
    const ids = await plantLines(a, invoice, 3);
    // The key of a row is its tenant and its id: B has an invoice and lines under A's ids.
    await b.store.create(b.invoice.id, {
      id: invoice,
      values: byId(b.invoice, { legal_entity: b.entity, issue_date: '2026-03-15' }),
    });
    await b.owner((c) =>
      c.query(
        `insert into tenant.rt_invoice_line (tenant_id, id, type_id, invoice_id, description)
         select $1::uuid, id::uuid, $2::uuid, $3::uuid, 'Theirs' from unnest($4::text[]) id`,
        [b.tenant.tenantId, b.line.id, invoice, ids],
      ),
    );
    const product = await a.newCompany();
    const before = [await allTraces(b, b.line, ids), await traces(b, b.invoice, invoice)];
    const values = { net_amount: eur(1), product, own_code: undefined };
    const rows = ids.map((id, n) => ({ id, values: { ...values, own_code: `K${n}` } }));
    const got = await batch(a, a.line, rows, FILL);
    expect(got.map((r) => r.version)).toEqual([2, 2, 2]);
    expect((await traces(a, a.line, ids[0] as string)).links).toHaveLength(1);
    expect([await allTraces(b, b.line, ids), await traces(b, b.invoice, invoice)]).toEqual(before);
  });

  it('batch tenant: a row another tenant holds locked is refused at once, as one that is not there', async () => {
    const [a, b] = [await world(), await world()];
    const mine = await plantLines(a, await a.draft(), 2);
    const invoice = await b.draft();
    const [theirs] = (await plantLines(b, invoice, 1)) as [string];
    const held = await hold(b, async (tx) => {
      const c = { tx, schema: b.schema, actor };
      await lockDocument(c, b.invoice.id, invoice);
      await readChildren(c, b.line.id, parentOf(b.line), invoice);
    });
    try {
      const list = [...mine, theirs].map((id) => ({ id, values: { tax_rate: 25 } }));
      // It would wait for the holder, and the wait would tell that the row exists.
      await expect(batch(a, a.line, list)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      await held.commit();
    }
    expect((await a.everything(a.line, mine[0] as string)).row).toMatchObject({ version: 1 });
    expect((await b.everything(b.line, theirs)).row).toMatchObject({ version: 1, tax_rate: null });
  });
});

describe('the trail of a list', () => {
  it('batch trail: one history row for each changed line, and none for the formulas alone', async () => {
    const w = await world();
    const ids = await plantLines(w, await w.draft(), 3);
    await batch(
      w,
      w.line,
      ids.map((id, n) => ({ id, values: { net_amount: n === 1 ? null : eur(10), tax_rate: 25 } })),
    );
    const net = fieldOf(w.line, 'net_amount').id;
    const rate = fieldOf(w.line, 'tax_rate').id;
    for (const [n, id] of ids.entries()) {
      const { entries } = await w.store.history(w.line.id, id);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        version: 2,
        action: 'update',
        actor: { userId: actor.userId, staff: false, system: false },
      });
      expect(entries[0]).not.toHaveProperty('cause');
      const priced = { [net]: [null, eur(10)], [OWN.line]: [null, eur(20)] };
      expect(entries[0]?.changes).toEqual({ [rate]: [null, 25], ...(n === 1 ? {} : priced) });
    }
  });

  it('batch trail: as many statements for 300 rows as for 10', async () => {
    const w = await world();
    const product = await w.newCompany();
    const count = async (rows: number, bad: boolean): Promise<number> => {
      const ids = await plantLines(w, await w.draft(), rows);
      let statements = 0;
      const change = asSystem(w, async (c) => {
        const query = ((text: string, params?: unknown[]) => {
          statements += 1;
          return c.tx.query(text, params as never);
        }) as TenantWriteTx['query'];
        const { tenantId, storage } = c.tx;
        const list = ids.map((id, n) => ({
          id,
          values: {
            net_amount: eur(n),
            tax_rate: n % 26,
            product,
            own_code: `${rows}-${n}`,
            ...(n % 2 === 0 ? { tax_code: 'S25' } : { posted_tax_code: 'S25' }),
            ...(bad && n === rows - 1 ? { unit: 'PCE' } : {}),
          },
        }));
        return writeSystemRows(
          { ...c, tx: { tenantId, storage, query } },
          w.line.id,
          sent(w.line, list),
          FILL,
        );
      });
      if (bad) await expect(change).rejects.toMatchObject({ rowId: ids[rows - 1] });
      else expect(await change).toHaveLength(rows);
      return statements;
    };
    const ten = await count(10, false);
    expect(await count(300, false)).toBe(ten);
    expect(ten).toBeLessThanOrEqual(25);
    // The search for the refused row of 300: nine halves, never a statement for each row.
    expect(await count(300, true)).toBeLessThanOrEqual(100);
  });

  it('batch trail: the setting is off afterwards, and after a refusal in a savepoint', async () => {
    const w = await world();
    const invoice = await w.draft();
    const ids = await plantLines(w, invoice, 3);
    const posted = await w.draft();
    const fixed = await plantLines(w, posted, 2);
    await w.post(posted);
    const setting = async (c: SystemCtx) => {
      const [row] = await c.tx.query<{ now: string | null }>(
        `select current_setting('erp.document_write', true) as now`,
      );
      return row?.now || 'off';
    };
    const rows = (of: string[], values: Sent) =>
      sent(
        w.line,
        of.map((id) => ({ id, values })),
      );
    await asSystem(w, async (c) => {
      await writeSystemRows(c, w.line.id, rows(ids, { tax_rate: 25 }));
      expect(await setting(c)).toBe('off');
      for (const [run, opts] of [
        [rows(fixed, { tax_rate: 25 }), {}],
        [rows(ids, { unit: 'PCE' }), FILL],
        [rows(ids, { tax_rate: 0.00001 }), {}],
      ] as const) {
        await c.tx.query('savepoint attempt');
        await expect(writeSystemRows(c, w.line.id, run, opts)).rejects.toThrow();
        expect(await setting(c)).toBe('off');
        await c.tx.query('rollback to savepoint attempt');
        expect(await setting(c)).toBe('off');
      }
      // A system column by hand is still refused.
      const byHand = c.tx.query('update tenant.rt_invoice_line set tax_rate = 1 where id = $1', [
        ids[0],
      ]);
      await expect(byHand).rejects.toThrow('DOCUMENT_SYSTEM_COLUMN');
      throw new Error('looked at');
    }).catch((error: Error) => expect(error.message).toBe('looked at'));
  });
});

describe('inserted lists', () => {
  const insert = (w: DocumentWorld, type: RecordTypeDef, rows: readonly Sent[]) =>
    asSystem(w, (c) =>
      insertSystemRows(
        c,
        type.id,
        rows.map((v) => ({ values: byId(type, v) })),
      ),
    );
  /** How much of the tenant's lines there is: rows, history rows and links. */
  const stored = async (w: DocumentWorld) => ({
    ...(
      await w.owner((c) =>
        c.query(
          `select (select count(*)::int from tenant.rt_invoice_line) as lines,
                  (select count(*)::int from tenant.record_versions where type_id = $1) as history,
                  (select count(*)::int from tenant.record_links where from_type_id = $1) as links,
                  (select count(*)::int from tenant.record_unique_keys where type_id = $1) as keys`,
          [w.line.id],
        ),
      )
    )[0],
  });

  it.each(LAYOUTS)('batch insert: the same as single calls, in the %s layout', async (layout) => {
    const w = await world(layout);
    const product = await w.newCompany();
    // The rows of one call are of two documents.
    const docs = [
      [await w.draft(), await w.draft()],
      [await w.draft(), await w.draft()],
    ] as const;
    const lines = (n: 0 | 1): Sent[] => [
      { invoice: docs[n][0], description: 'Quartzworks', net_amount: eur(5), tax_rate: 25 },
      { invoice: docs[n][1], product, supply: null, quantity: 0.125 },
      {
        invoice: docs[n][0],
        own_code: `Code ${n}`,
        net_amount: eur(-7),
        service_place: 'customer',
      },
      { invoice: docs[n][0] },
    ];
    const one: string[] = [];
    for (const line of lines(1)) one.push(...(await insert(w, w.line, [line])));
    const ids = [await insert(w, w.line, lines(0)), one] as const;
    const got = await allTraces(w, w.line, ids[0]);
    const names = (n: 0 | 1) => ({
      [docs[n][0]]: 'the first',
      [docs[n][1]]: 'the second',
      [`Code ${n}`]: 'the code',
      ...Object.fromEntries(ids[n].map((id, i) => [id, `row ${i}`])),
    });
    // The number of the code is a search word of its own.
    const plain = (value: unknown, n: 0 | 1) =>
      JSON.parse(JSON.stringify(named(value, names(n))).replaceAll(`'${n}':`, "'n':"));
    expect(plain(got, 0)).toEqual(plain(await allTraces(w, w.line, one), 1));
    expect(got.map((t) => t.row?.invoice_id)).toEqual([0, 1, 0, 0].map((d) => docs[0][d]));
    expect(got[0]?.row).toMatchObject({ version: 1, extra: { [OWN.line]: eur(10) } });
    expect(got.map((t) => t.links.length)).toEqual([1, 2, 1, 1]);
    expect(got.map((t) => t.index.length)).toEqual([2, 2, 1, 1]);
    expect(got.map((t) => t.keys.length)).toEqual([0, 0, 1, 0]);
    expect(got.map((t) => t.history.length)).toEqual([1, 1, 1, 1]);
    expect(got[1]?.row).toMatchObject({ supply: null, service_place: 'supplier' });
  });

  it('batch insert: a refusal in the middle of the list writes nothing', async () => {
    const w = await world();
    const [invoice, posted] = [await w.draft(), await w.draft()];
    await w.addLine(invoice, { own_code: 'Taken' });
    await w.post(posted);
    const before = await stored(w);
    const lines = (bad: Sent) =>
      [0, 1, 2, 3, 4].map(
        (n): Sent => ({ invoice, description: `L${n}`, ...(n === 2 ? bad : {}) }),
      );
    const issue = (path: string, code: string) => ({ issues: [{ path, code }] });
    const caught = async (run: Promise<unknown>) => {
      const error = (await run.then(
        () => new Error('nothing was refused'),
        (e) => e,
      )) as Error & { issues?: unknown };
      expect(error).not.toHaveProperty('rowId');
      return { name: error.name, message: error.message, issues: error.issues };
    };
    for (const [bad, want, failed] of [
      [{ net_amount: 5 }, { name: 'InvalidChangeError' }],
      [{ tax_rate: 0.00001 }, { name: 'InvalidChangeError' }],
      [{ own_code: 'taken' }, issue(OWN.code, 'not_unique')],
      [{ own_file: [newId()] }, issue(OWN.file, 'unknown_file')],
      [{ unit: 'PCE' }, issue(fieldOf(w.line, 'unit').id, 'unknown_option'), true],
      [{ invoice: posted }, issue('id', 'document_posted'), true],
      [{ invoice: newId() }, issue('id', 'document_parent'), true],
    ] as [Sent, object, boolean?][]) {
      // The change goes on after the refusal; what the database refused fails its commit.
      let refusal: unknown;
      const change = asSystem(w, async (c) => {
        const rows = lines(bad).map((v) => ({ values: byId(w.line, v) }));
        refusal = await caught(insertSystemRows(c, w.line.id, rows));
        await c.tx.query('select 1');
      });
      await (failed ? expect(change).rejects.toThrow() : change);
      expect(refusal).toMatchObject(want);
      expect(refusal).toEqual(await caught(insert(w, w.line, [lines(bad)[2] as Sent])));
      expect(await stored(w), JSON.stringify(bad)).toEqual(before);
    }
  });

  it('batch insert: as many statements for 300 rows as for 10', async () => {
    const w = await world();
    const product = await w.newCompany();
    const count = async (rows: number): Promise<number> => {
      const invoice = await w.draft();
      let statements = 0;
      const ids = await asSystem(w, (c) => {
        const query = ((text: string, params?: unknown[]) => {
          statements += 1;
          return c.tx.query(text, params as never);
        }) as TenantWriteTx['query'];
        const { tenantId, storage } = c.tx;
        const list = Array.from({ length: rows }, (_, n) => ({
          values: byId(w.line, {
            invoice,
            description: `Line ${n}`,
            net_amount: eur(n),
            own_code: `${rows}-${n}`,
            ...(n % 2 === 0 ? { product } : { tax_rate: 25 }),
          }),
        }));
        return insertSystemRows({ ...c, tx: { tenantId, storage, query } }, w.line.id, list);
      });
      expect(new Set(ids).size).toBe(rows);
      return statements;
    };
    const ten = await count(10);
    expect(await count(300)).toBe(ten);
    expect(ten).toBeLessThanOrEqual(25);
  });

  it('batch insert: a draft of 1,000 lines, inside the limit of a request', async () => {
    const w = await world();
    const invoice = await w.draft();
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    const lines = Array.from({ length: 1_000 }, (_, n) => ({
      invoice,
      position: n + 1,
      description: `Line ${n}`,
      quantity: 1,
      unit_price: eur(n),
      net_amount: eur(n),
      tax_code: 'S25',
      tax_rate: 25,
    }));
    const ids = await insert(w, w.line, lines);
    expect(await stored(w)).toEqual({ lines: 1_000, history: 1_000, links: 1_000, keys: 0 });
    const rows = await asSystem(w, (c) => readChildren(c, w.line.id, parentOf(w.line), invoice));
    // By position, which is the order of the list.
    expect(rows.map((r) => r.id)).toEqual(ids);
    expect(rows[999]?.values[OWN.line]).toEqual(eur(1_998));
  });
});

describe('a whole document', () => {
  it('batch size: 1,000 lines with what a posting writes, inside the limit of a request', async () => {
    const w = await world();
    const invoice = await w.draft();
    const ids = await plantLines(w, invoice, 1_000);
    // The limit of an API process; the tests run with a longer one.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    const got = await asSystem(w, async (c) => {
      await lockDocument(c, w.invoice.id, invoice);
      const lines = await readChildren(c, w.line.id, parentOf(w.line), invoice);
      const values = (n: number) => ({
        net_amount: eur(n),
        net_base: eur(n * 11),
        tax_category: 'S',
        tax_rate: 25,
        posted_tax_code: 'S25',
        tax_code: 'S25',
      });
      const rows = lines.map((l, n) => ({ id: l.id, values: values(n) }));
      const written = await writeSystemRows(c, w.line.id, sent(w.line, rows), FILL);
      await writeSystemColumns(
        c,
        w.invoice.id,
        invoice,
        byId(w.invoice, { status: 'posted', number: 'F-1', posted_at: '2026-03-15T10:00:00Z' }),
      );
      return written;
    });
    expect(got.map((r) => r.id)).toEqual(ids);
    expect(got.every((r) => r.version === 2)).toBe(true);
    const [sum] = await w.owner((c) =>
      c.query(
        `select count(*)::int as lines, sum(net_amount)::int as net,
                sum((extra -> $1 ->> 'amount')::int)::int as twice,
                (select count(*)::int from tenant.record_versions v
                  where v.type_id = $2::uuid and v.version = 2) as history
           from tenant.rt_invoice_line where tax_code = 'S25' and posted_tax_code = 'S25'`,
        [OWN.line, w.line.id],
      ),
    );
    expect({ ...sum }).toEqual({ lines: 1_000, net: 499_500, twice: 999_000, history: 1_000 });
  });
});

describe('the place of a service', () => {
  const placeOf = async (w: DocumentWorld, id: string) =>
    (await w.everything(w.line, id)).row?.service_place;

  it('batch service: a person sets it on a draft, and an emptied one is the default', async () => {
    const w = await world();
    const invoice = await w.draft();
    const [chosen, silent, emptied] = [
      await w.addLine(invoice, { service_place: 'customer' }),
      await w.addLine(invoice),
      await w.addLine(invoice, { service_place: null }),
    ];
    expect(await placeOf(w, chosen)).toBe('customer');
    expect(await placeOf(w, silent)).toBe('supplier');
    expect(await placeOf(w, emptied)).toBe('supplier');
    const set = (id: string, place: unknown, expectedVersion: number) =>
      w.store.update(w.line.id, id, {
        values: byId(w.line, { service_place: place }),
        expectedVersion,
      });
    const place = fieldOf(w.line, 'service_place').id;
    expect((await set(silent, 'customer', 1)).values[place]).toBe('customer');
    for (const [n, empty] of [null, ''].entries()) {
      const id = [chosen, silent][n] as string;
      expect((await set(id, empty, n + 1)).values[place]).toBe('supplier');
      const { history } = await w.everything(w.line, id);
      expect(history.at(-1)?.changes).toEqual({ [place]: ['customer', 'supplier'] });
    }
    await expect(set(emptied, 'buyer', 1)).rejects.toMatchObject({
      issues: [{ path: place, code: 'unknown_option' }],
    });
  });

  it('batch service: the system gives it to a new line only, because it is never empty', async () => {
    const w = await world();
    const invoice = await w.draft();
    const values = [{ service_place: 'customer' }, { service_place: null }, {}];
    const ids = await asSystem(w, (c) =>
      insertSystemRows(
        c,
        w.line.id,
        values.map((v) => ({ values: byId(w.line, { invoice, ...v }) })),
      ),
    );
    const places = () => Promise.all(ids.map((id) => placeOf(w, id)));
    expect(await places()).toEqual(['customer', 'supplier', 'supplier']);
    // `fillEmpty` never takes the choice of a person, and the default is a choice as well.
    for (const place of ['customer', 'supplier', null]) {
      for (const opts of [FILL, {}]) {
        const rows = ids.map((id) => ({ id, values: { service_place: place } }));
        await expect(batch(w, w.line, rows, opts)).rejects.toBeInstanceOf(InvalidChangeError);
      }
    }
    // A posting that fills other fields leaves it alone.
    await batch(
      w,
      w.line,
      ids.map((id) => ({ id, values: { tax_code: 'S25', tax_rate: 25 } })),
      FILL,
    );
    expect(await places()).toEqual(['customer', 'supplier', 'supplier']);
  });

  it('batch service: fixed once the document is posted', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice, { service_place: 'customer' });
    await w.post(invoice);
    const before = await traces(w, w.line, line);
    for (const place of ['supplier', null]) {
      const values = { service_place: place };
      await expect(
        w.store.update(w.line.id, line, { values: byId(w.line, values), expectedVersion: 1 }),
      ).rejects.toMatchObject({ issues: [{ code: 'document_posted' }] });
      await expect(batch(w, w.line, [{ id: line, values }], FILL)).rejects.toBeInstanceOf(
        InvalidChangeError,
      );
    }
    expect(await traces(w, w.line, line)).toEqual(before);
  });

  it('batch service: a type without the field gives the default and leaves the column alone', async () => {
    const w = await documentWorld(tenants);
    expect(w.line.fields.some((f) => f.column === 'service_place')).toBe(false);
    const [line, other] = [await w.addLine(await w.draft()), await w.addLine(await w.draft())];
    expect(await placeOf(w, line)).toBe('supplier');
    await w.owner((c) =>
      c.query(`update tenant.rt_invoice_line set service_place = 'customer' where id = $1`, [
        other,
      ]),
    );
    await batch(w, w.line, [{ id: other, values: { tax_rate: 25 } }]);
    expect(await placeOf(w, other)).toBe('customer');
  });
});
