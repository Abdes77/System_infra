// The writes no person makes, on document and line tables (step T15DS07; docs/design/part-15.md
// D4, D5; records.md §6.15): the delete rules after a record was deleted (`applyDeleteRules`) and
// the recalculation of stored formulas (`recalcComputed`, `writeComputed`). A posted document and
// its lines stay as they are, every draft is reached, the job ends, and a document is locked before
// its lines. Each case has a tenant of its own.
import {
  type Change,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { documentWrite } from '../../../db/test/documents/support.ts';
import {
  applyDeleteRules,
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  recalcComputed,
  reconcileComputed,
  type SchemaView,
  writeComputed,
} from '../../src/index.ts';
import { rowColumns } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import {
  drainRules,
  byId as linkValues,
  ruleSchema,
  STORAGES,
  type Storage,
  typeIn,
} from '../links/delete-rules-fixture.ts';
import {
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  type Sent,
  typeByKey,
  untilBlockedBy,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const actor = { userId: null, staffId: null, requestId: 'test.background' };
/** Fields of the tenant itself, kept in `extra`. */
const PARTNER = newId();
const PACK = newId();
const DOUBLE = { invoice: newId(), line: newId() };
const HOURS = newId();

/** The invoice types with a product on the lines and one `cascade` reference on both types. */
const rules = (schema: SchemaView): void => {
  const [company, invoice, line] = ['company', 'invoice', 'invoice_line'].map((k) =>
    typeByKey(schema, k),
  ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];
  fieldOf(line, 'product').targetTypeId = company.id;
  const owner = { type: 'reference', targetTypeId: company.id, onDelete: 'cascade' } as const;
  invoice.fields.push({ id: PARTNER, key: 'partner', ...owner });
  invoice.fields.push({ id: HOURS, key: 'hours', type: 'number' });
  line.fields.push({ id: PACK, key: 'pack', ...owner });
};
/** `rules` with a stored formula on the invoice (`hours`) and on the line (`quantity`). */
const formulas =
  (times: number) =>
  (schema: SchemaView): void => {
    rules(schema);
    const made = (id: string, input: string): FieldDef => ({
      id,
      key: 'double',
      type: 'number',
      computed: { formula: `${input} * ${times}` },
    });
    typeByKey(schema, 'invoice').fields.push(made(DOUBLE.invoice, 'hours'));
    typeByKey(schema, 'invoice_line').fields.push(made(DOUBLE.line, 'quantity'));
  };
/** The schema of `w` after a publish. */
const published = (w: DocumentWorld, change: (schema: SchemaView) => void): SchemaView => {
  const schema: SchemaView = structuredClone(w.schema);
  for (const type of schema.types) {
    type.fields = type.fields.filter((f) => ![PARTNER, HOURS, PACK].includes(f.id) && !f.computed);
  }
  change(schema);
  return schema;
};

const world = (change: (schema: SchemaView) => void = rules) => documentWorld(tenants, change);
const removeCompany = (w: DocumentWorld, id: string) =>
  w.store.remove(w.company.id, id, { expectedVersion: 1 });
/** The delete rules after company `id` was deleted, called as the job does until `more` is false. */
const drain = (w: DocumentWorld, id: string, options: Parameters<typeof drainRules>[3] = {}) =>
  drainRules(w.db, w.schema, { typeId: w.company.id, id }, options);
/** The columns, the `extra` and the state of a row, as far as a rule changes them. */
const rowOf = async (w: DocumentWorld, type: RecordTypeDef, id: string): Promise<Sent> =>
  (await w.everything(type, id)).row as Sent;

/** One change of the system around `fn`. */
const inChange = <T>(w: DocumentWorld, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(w.db, {
    actor,
    action: 'test.background',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.background', payload: {} }],
  });

/** The slices of the recalculation of a type until `more` is false; answers how many ran. */
async function recalc(w: DocumentWorld, schema: SchemaView, typeId: string, limit = 500) {
  for (let slices = 1; slices <= 20; slices += 1) {
    if (!(await recalcComputed({ db: w.db, schema }, { typeId, limit })).more) return slices;
  }
  throw new Error('the recalculation did not end');
}
const statesOf = (w: DocumentWorld) =>
  w.owner((c) =>
    c.query<{ id: string; state: string; done: number }>(
      'select field_id::text as id, state, done::int as done from tenant.computed_fields',
    ),
  );

describe('a posted document and its lines stay as they are', () => {
  /** Deletes `gone` and expects every record of `kept` unchanged and one call with `more` false. */
  async function rulesKeep(w: DocumentWorld, gone: string, kept: [RecordTypeDef, string][]) {
    const before = await Promise.all(kept.map(([type, id]) => w.everything(type, id)));
    for (const b of before) expect(b.links.length).toBeGreaterThan(0);
    await removeCompany(w, gone);
    const done = await drain(w, gone);
    expect(await Promise.all(kept.map(([type, id]) => w.everything(type, id)))).toEqual(before);
    const again = { typeId: w.company.id, recordId: gone, limit: 200 };
    expect(await applyDeleteRules({ db: w.db, schema: w.schema }, again)).toEqual({
      handled: 0,
      more: false,
    });
    return done;
  }

  it('background posted: clear empties the field of the draft and of its line only', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const [posted, reversed, draft] = [
      await w.draft({ customer: gone }),
      await w.draft({ customer: gone }),
      await w.draft({ customer: gone }),
    ];
    const fixed = await w.addLine(posted, { product: gone });
    const free = await w.addLine(draft, { product: gone });
    await w.post(posted);
    await w.post(reversed);
    await w.owner(async (c) => {
      await documentWrite(c, true);
      await c.query(`update tenant.rt_invoice set status = 'reversed' where id = $1`, [reversed]);
    });
    const { handled } = await rulesKeep(w, gone, [
      [w.invoice, posted],
      [w.invoice, reversed],
      [w.line, fixed],
    ]);
    expect(handled).toBe(2);
    expect(await rowOf(w, w.invoice, posted)).toMatchObject({ customer_id: gone });
    expect(await rowOf(w, w.line, fixed)).toMatchObject({ product_id: gone });
    expect(await rowOf(w, w.invoice, draft)).toMatchObject({ customer_id: null, version: 2 });
    expect(await rowOf(w, w.line, free)).toMatchObject({ product_id: null, version: 2 });
    const { links, history } = await w.everything(w.line, free);
    expect(links).toEqual([{ field_id: fieldOf(w.line, 'invoice').id, to_record_id: draft }]);
    expect(history.at(-1)).toMatchObject({
      action: 'update',
      changes: { [fieldOf(w.line, 'product').id]: [gone, null] },
    });
  });

  it('background posted: prune takes the stale link row of the draft and of its line only', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const [posted, draft] = [await w.draft(), await w.draft()];
    const [fixed, free] = [await w.addLine(posted), await w.addLine(draft)];
    const stale = async (type: RecordTypeDef, key: string, id: string) =>
      w.owner((c) =>
        c.query(
          `insert into tenant.record_links
             (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
           values ($1, $2, $3, $4, $5)`,
          [w.tenant.tenantId, type.id, id, fieldOf(type, key).id, gone],
        ),
      );
    for (const id of [posted, draft]) await stale(w.invoice, 'customer', id);
    for (const id of [fixed, free]) await stale(w.line, 'product', id);
    await w.post(posted);
    const { topics } = await rulesKeep(w, gone, [
      [w.invoice, posted],
      [w.line, fixed],
    ]);
    expect(topics).toEqual(['records.link.pruned', 'records.link.pruned']);
    expect((await w.everything(w.invoice, draft)).links).toEqual([]);
    expect((await w.everything(w.line, free)).links).toHaveLength(1);
    expect(await rowOf(w, w.line, free)).toMatchObject({ version: 1 });
  });

  it('background posted: cascade deletes the draft with its lines, and a line of a draft', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const [posted, draft, other] = [
      await w.draft({ partner: gone }),
      await w.draft({ partner: gone }),
      await w.draft(),
    ];
    const fixed = await w.addLine(posted, { pack: gone });
    const child = await w.addLine(draft);
    const [free, stays] = [await w.addLine(other, { pack: gone }), await w.addLine(other)];
    await w.post(posted);
    const { deleted } = await rulesKeep(w, gone, [
      [w.invoice, posted],
      [w.line, fixed],
    ]);
    // The line of the deleted draft goes with it: its document is still a draft.
    expect([...deleted].sort()).toEqual([draft, child, free].sort());
    for (const [type, id] of [
      [w.invoice, draft],
      [w.line, child],
      [w.line, free],
    ] as const) {
      expect((await rowOf(w, type, id)).deleted_at, id).not.toBeNull();
    }
    expect(await rowOf(w, w.line, stays)).toMatchObject({ deleted_at: null, version: 1 });
  });

  it('background posted: a stored formula is written on the draft and on its line only', async () => {
    const w = await world(formulas(2));
    const [posted, draft] = [await w.draft({ hours: 3 }), await w.draft({ hours: 4 })];
    const [fixed, free] = [await w.addLine(posted), await w.addLine(draft)];
    await w.post(posted);
    for (const [type, field, kept, written] of [
      [w.invoice, DOUBLE.invoice, posted, draft],
      [w.line, DOUBLE.line, fixed, free],
    ] as const) {
      const before = await w.everything(type, kept);
      expect(before.row?.extra).toHaveProperty(field);
      const changes = [kept, written].map((id) => ({ id, values: { [field]: 99 } }));
      expect(await inChange(w, (tx) => writeComputed(tx, type, changes))).toEqual([written]);
      expect(await w.everything(type, kept)).toEqual(before);
      expect(await rowOf(w, type, written)).toMatchObject({ extra: { [field]: 99 }, version: 1 });
      // Only posted rows: nothing is written and nothing is answered.
      const alone = changes.slice(0, 1);
      expect(await inChange(w, (tx) => writeComputed(tx, type, alone))).toEqual([]);
    }
  });

  it('background posted: a new and a changed formula reach the drafts, and the field is ready', async () => {
    const w = await world();
    // Two posted invoices around a draft, so pages of 2 hold both kinds, and one draft at the end.
    const invoices: string[] = [];
    for (const hours of [1, 2, 3, 4]) invoices.push(await w.draft({ hours }));
    const lines: string[] = [];
    for (const id of invoices) lines.push(await w.addLine(id, { quantity: 5 }));
    const fixed = [0, 2];
    for (const n of fixed) await w.post(invoices[n] as string);
    const kept = fixed.flatMap((n): [RecordTypeDef, string][] => [
      [w.invoice, invoices[n] as string],
      [w.line, lines[n] as string],
    ]);
    const before = await Promise.all(kept.map(([type, id]) => w.everything(type, id)));
    for (const times of [2, 3]) {
      const schema = published(w, formulas(times));
      await reconcileComputed({ db: w.db, schema });
      for (const type of [w.invoice, w.line]) expect(await recalc(w, schema, type.id, 2)).toBe(2);
      const states = await statesOf(w);
      expect(states.map((s) => s.id).sort()).toEqual(Object.values(DOUBLE).sort());
      for (const s of states) expect(s).toMatchObject({ state: 'ready', done: 4 });
      expect(await Promise.all(kept.map(([type, id]) => w.everything(type, id)))).toEqual(before);
      for (const n of [1, 3]) {
        const [invoice, line] = [invoices[n] as string, lines[n] as string];
        expect((await rowOf(w, w.invoice, invoice)).extra).toEqual({
          [HOURS]: n + 1,
          [DOUBLE.invoice]: (n + 1) * times,
        });
        expect((await rowOf(w, w.line, line)).extra).toEqual({ [DOUBLE.line]: 5 * times });
      }
    }
  });

  it('background posted: a draft credit note loses the deleted draft it named', async () => {
    const w = await world();
    const gone = await w.draft();
    const [posted, draft] = [await w.draft(), await w.draft()];
    // `credits` is a system field: the system writes it, with its link row.
    const credits = fieldOf(w.invoice, 'credits').id;
    await w.owner(async (c) => {
      await documentWrite(c, true);
      for (const id of [posted, draft]) {
        await c.query('update tenant.rt_invoice set credits_id = $2 where id = $1', [id, gone]);
        await c.query(
          `insert into tenant.record_links
             (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
           values ($1, $2, $3, $4, $5)`,
          [w.tenant.tenantId, w.invoice.id, id, credits, gone],
        );
      }
    });
    await w.post(posted);
    const before = await w.everything(w.invoice, posted);
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    const { calls } = await drainRules(w.db, w.schema, { typeId: w.invoice.id, id: gone });
    expect(calls).toBe(1);
    expect(await w.everything(w.invoice, posted)).toEqual(before);
    expect(await rowOf(w, w.invoice, draft)).toMatchObject({ credits_id: null, version: 2 });
  });

  it('background posted: a protected line of a deleted draft stays, and the job ends', async () => {
    const w = await world((schema) => {
      rules(schema);
      const guard = { type: 'reference', onDelete: 'block' } as const;
      const target = typeByKey(schema, 'invoice_line').id;
      typeByKey(schema, 'company').fields.push({
        id: PARTNER.replace(/^.{8}/, 'feedbeef'),
        key: 'guard',
        targetTypeId: target,
        ...guard,
      });
    });
    const draft = await w.draft();
    const lines = [await w.addLine(draft), await w.addLine(draft), await w.addLine(draft)];
    // The first two are protected, and fill the page of 2.
    for (const id of lines.slice(0, 2)) {
      await w.store.create(w.company.id, { values: byId(w.company, { guard: id }) });
    }
    await w.store.remove(w.invoice.id, draft, { expectedVersion: 1 });
    const start = { typeId: w.invoice.id, id: draft };
    const { calls, deleted } = await drainRules(w.db, w.schema, start, { limit: 2 });
    expect(deleted).toEqual([lines[2]]);
    expect(calls).toBeLessThanOrEqual(4);
    // The table refuses a line without a document, so the field keeps the deleted draft.
    for (const id of lines.slice(0, 2)) {
      expect(await rowOf(w, w.line, id)).toMatchObject({
        invoice_id: draft,
        deleted_at: null,
        version: 1,
      });
      expect((await w.everything(w.line, id)).links).toEqual([]);
    }
  });
});

describe('a page never fills with rows that stay', () => {
  it('background page: protected lines of a deleted draft lose a stale link row of another field too', async () => {
    const earlier = newId();
    const w = await world((schema) => {
      const [company, invoice, line] = ['company', 'invoice', 'invoice_line'].map((k) =>
        typeByKey(schema, k),
      ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];
      const reference = { type: 'reference', onDelete: 'block' } as const;
      company.fields.push({ id: newId(), key: 'guard', targetTypeId: line.id, ...reference });
      line.fields.push({
        id: earlier,
        key: 'earlier',
        type: 'reference',
        targetTypeId: invoice.id,
      });
    });
    const draft = await w.draft();
    const lines = [await w.addLine(draft), await w.addLine(draft)];
    const free = await w.addLine(await w.draft(), { earlier: draft });
    for (const id of lines) {
      expect(id < free).toBe(true);
      await w.store.create(w.company.id, { values: byId(w.company, { guard: id }) });
      await w.owner((c) =>
        c.query(
          `insert into tenant.record_links
             (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
           values ($1, $2, $3, $4, $5)`,
          [w.tenant.tenantId, w.line.id, id, earlier, draft],
        ),
      );
    }
    await w.store.remove(w.invoice.id, draft, { expectedVersion: 1 });
    // The two protected lines fill the page; the line of the other draft stands behind them.
    const start = { typeId: w.invoice.id, id: draft };
    expect(await drainRules(w.db, w.schema, start, { limit: 2 })).toMatchObject({ calls: 2 });
    for (const id of lines) {
      expect(await rowOf(w, w.line, id)).toMatchObject({ invoice_id: draft, version: 1 });
      expect((await w.everything(w.line, id)).links).toEqual([]);
    }
    expect(await rowOf(w, w.line, free)).toMatchObject({ extra: {}, version: 2 });
  });

  it('background page: a draft behind five posted invoices is reached', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const posted: string[] = [];
    for (let n = 0; n < 5; n += 1) posted.push(await w.draft({ customer: gone }));
    const draft = await w.draft({ customer: gone });
    for (const id of posted) {
      expect(id < draft).toBe(true);
      await w.post(id);
    }
    await removeCompany(w, gone);
    expect(await drain(w, gone, { limit: 2 })).toMatchObject({ calls: 1, handled: 1 });
    expect(await rowOf(w, w.invoice, draft)).toMatchObject({ customer_id: null, version: 2 });
    for (const id of posted) {
      expect(await rowOf(w, w.invoice, id)).toMatchObject({ customer_id: gone, version: 1 });
    }
  });

  it('background page: so is the line of a draft behind five lines of posted invoices', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const [one, two, draft] = [await w.draft(), await w.draft(), await w.draft()];
    const fixed: string[] = [];
    for (const id of [one, two, one, two, one]) {
      fixed.push(await w.addLine(id, { product: gone }));
    }
    const free: string[] = [];
    for (let n = 0; n < 3; n += 1) free.push(await w.addLine(draft, { product: gone }));
    for (const id of fixed) expect(id < (free[0] as string)).toBe(true);
    await w.post(one);
    await w.post(two);
    await removeCompany(w, gone);
    expect(await drain(w, gone, { limit: 2 })).toMatchObject({ calls: 2, handled: 3 });
    for (const id of free) {
      expect(await rowOf(w, w.line, id)).toMatchObject({ product_id: null, version: 2 });
    }
    for (const id of fixed) {
      expect(await rowOf(w, w.line, id)).toMatchObject({ product_id: gone, version: 1 });
    }
  });
});

describe('a document posted between the page and the write', () => {
  /** An invoice and its line that name `gone`, posted right before the first write of the rules. */
  async function race(values: Sent, line: Sent, refusal?: unknown) {
    const w = await world();
    const gone = await w.newCompany();
    const named = (v: Sent) => Object.fromEntries(Object.keys(v).map((k) => [k, gone]));
    const invoice = await w.draft(named(values));
    const child = await w.addLine(invoice, named(line));
    await removeCompany(w, gone);
    let kept: unknown;
    const state = async () => [
      await w.everything(w.invoice, invoice),
      await w.everything(w.line, child),
    ];
    let writes = 0;
    const done = await drain(w, gone, {
      before: async () => {
        writes += 1;
        if (kept !== undefined) return;
        await w.post(invoice);
        kept = await state();
        if (refusal !== undefined) throw refusal;
      },
    });
    expect(writes).toBe(1);
    expect(done).toMatchObject({ calls: 1, handled: 1, topics: [] });
    expect(kept).toBeDefined();
    expect(await state()).toEqual(kept);
  }

  it('background race: the invoice is left as it is (clear, cascade)', async () => {
    await race({ customer: true }, {});
    await race({ partner: true }, {});
  });

  it('background race: so is its line (clear, cascade)', async () => {
    await race({}, { product: true });
    await race({}, { pack: true });
  });

  it('background race: a refusal of the guards is the same answer', async () => {
    const refusal = Object.assign(new Error('DOCUMENT_POSTED'), { code: 'P0001' });
    await race({ customer: true }, {}, refusal);
    await race({}, { product: true }, refusal);
  });

  it('background race: a refusal of a draft is an error, never a page that comes back', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const draft = await w.draft({ customer: gone });
    await removeCompany(w, gone);
    const refusal = Object.assign(new Error('DOCUMENT_SYSTEM_COLUMN'), { code: 'P0001' });
    let writes = 0;
    const refused = drain(w, gone, {
      before: async () => {
        writes += 1;
        throw refusal;
      },
    });
    await expect(refused).rejects.toBe(refusal);
    expect(writes).toBe(3);
    expect(await rowOf(w, w.invoice, draft)).toMatchObject({ customer_id: gone, version: 1 });
  });
});

describe('the document is locked before its lines', () => {
  /** A posting holds an invoice; `write` wants its line and waits; then the posting goes on. */
  async function duringPosting(
    w: DocumentWorld,
    invoice: string,
    line: string,
    write: () => Promise<unknown>,
  ) {
    const posting = await hold(
      w,
      (tx) => tx.query('select 1 from tenant.rt_invoice where id = $1::uuid for update', [invoice]),
      async (tx) => {
        await documentWrite(tx, true);
        await tx.query(
          `update tenant.rt_invoice_line set net_amount = 100, net_amount_currency = 'EUR'
            where id = $1::uuid`,
          [line],
        );
        await tx.query(
          `update tenant.rt_invoice set status = 'posted', number = 'F-1', posted_at = now()
            where id = $1::uuid`,
          [invoice],
        );
      },
    );
    // Either side of a deadlock (40P01) would be a rejection here.
    const writing = write();
    await untilBlockedBy(w, posting.pid);
    const both = await Promise.allSettled([posting.commit(), writing]);
    const answers = both.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'));
    expect(answers).toEqual(['ok', 'ok']);
    expect(await rowOf(w, w.invoice, invoice)).toMatchObject({ status: 'posted' });
  }

  it('background locks: the deletion of a product beside a posting', async () => {
    const w = await world();
    const gone = await w.newCompany();
    const [invoice, draft] = [await w.draft(), await w.draft()];
    const line = await w.addLine(invoice, { product: gone });
    const free = await w.addLine(draft, { product: gone });
    await removeCompany(w, gone);
    await duringPosting(w, invoice, line, () => drain(w, gone));
    const kept = { product_id: gone, net_amount: 100, version: 1 };
    expect(await rowOf(w, w.line, line)).toMatchObject(kept);
    expect(await rowOf(w, w.line, free)).toMatchObject({ product_id: null, version: 2 });
  });

  it('background locks: a recalculation beside a posting', async () => {
    const w = await world();
    const [invoice, draft] = [await w.draft(), await w.draft()];
    const [line, free] = [await w.addLine(invoice), await w.addLine(draft)];
    const schema = published(w, formulas(2));
    await reconcileComputed({ db: w.db, schema });
    await duringPosting(w, invoice, line, () => recalc(w, schema, w.line.id));
    expect(await rowOf(w, w.line, line)).toMatchObject({ extra: {}, net_amount: 100 });
    expect((await rowOf(w, w.line, free)).extra).toEqual({ [DOUBLE.line]: 2 });
    expect((await statesOf(w)).find((s) => s.id === DOUBLE.line)).toMatchObject({ state: 'ready' });
  });

  it('background locks: writeComputed beside a posting', async () => {
    const w = await world(formulas(2));
    const invoice = await w.draft();
    const line = await w.addLine(invoice);
    const changes = [{ id: line, values: { [DOUBLE.line]: 99 } }];
    let changed: string[] | undefined;
    await duringPosting(w, invoice, line, async () => {
      changed = await inChange(w, (tx) => writeComputed(tx, w.line, changes));
    });
    expect(changed).toEqual([]);
    expect(await rowOf(w, w.line, line)).toMatchObject({ extra: { [DOUBLE.line]: 2 } });
  });
});

const FOUND = (table: string) =>
  `select l.from_record_id::text as id from tenant.record_links l join ${table} r on r.tenant_id = l.tenant_id and r.id = l.from_record_id where l.tenant_id = $1::uuid and l.to_record_id = $2::uuid and l.from_type_id = $3::uuid and l.field_id in (select jsonb_array_elements_text($4::jsonb)::uuid) and r.type_id = $3::uuid and r.deleted_at is null group by l.from_record_id order by l.from_record_id limit $5::int`;
const LIVE =
  'select <columns> from T r where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null';
/**
 * What the delete rules (one `clear`, one `cascade`) and the recalculation of one new formula send
 * for a sample type, as recorded from the store before this step (commit 78e8cd6c9): how many
 * statements, and the texts of those that find, read and lock the records. `T` is the type's table.
 */
const BEFORE = {
  rules: [LIVE, `${LIVE} for update of r`, LIVE, `${LIVE} for update of r`],
  recalc: [
    'select <columns> from T r where r.type_id = $1::uuid and r.deleted_at is null and ($2::uuid is null or r.id > $2::uuid) order by r.id limit $3::int for update of r',
    'select <columns> from T r where r.type_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is null order by r.id for update of r',
  ],
  // `recalc`: 10, and the one with which `writeComputed` switches off the stored totals that name a
  // changed field (`switchOffRollupsOf`, merged from main on 25 December 2026).
  counts: { rules: 23, recalc: 11 },
};

describe.each(STORAGES)('every other type, %s storage', (storage) => {
  it('background others: the rules and the recalculation send the statements they sent before', async () => {
    // The numbers were counted on the shared record table, with the writes of its index entries.
    const tenant = await createTestTenant({ placement: 'shared' });
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    const plain = ruleSchema();
    const target = typeIn(plain, 'json');
    const store = createRecordStore({ db, schema: plain, policy: systemPolicy(), actor });
    const add = async (of: RecordTypeDef, values: Sent) =>
      (await store.create(of.id, { values: linkValues(of, values) })).id;
    const gone = await add(target, { text: 'gone' });
    await add(typeIn(plain, storage), { number: 1, reference: gone });
    await add(typeIn(plain, storage), { number: 2, owner: gone });
    await store.remove(target.id, gone, { expectedVersion: 1 });
    const schema = structuredClone(plain);
    const type = typeIn(schema, storage);
    type.fields.push({
      id: newId(),
      key: 'twice',
      type: 'number',
      computed: { formula: 'number * 2' },
    });

    const texts: string[] = [];
    const watched = <T extends TenantReadTx>(tx: T): T => ({
      ...tx,
      query: (async (text: string, params?: unknown[]) => {
        texts.push(text);
        return tx.query(text, params as never);
      }) as T['query'],
    });
    const seen: TenantDb = { ...db, read: (fn) => db.read((tx) => fn(watched(tx))) };
    const commit = <T>(change: Change<T>): Promise<T> =>
      commitChange(db, { ...change, apply: (tx) => change.apply(watched(tx)) });
    const { records } = await recordTablesOf(db);
    const table = (of: Storage) => (of === 'json' ? records : 'tenant."rt_sample"');
    const sent = async (run: () => Promise<unknown>) => {
      texts.length = 0;
      await run();
      const all = [...texts];
      const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
      const columns = flat(await db.read(async () => rowColumns(type)));
      const own = all
        .map((t) => flat(t).replace(columns, '<columns>'))
        .filter((t) => /^select (<columns>|l\.from_record_id)/.test(t));
      return { n: all.length, own };
    };
    const ctx = { db: seen, schema: plain, commit };
    const rulesSent = await sent(() =>
      applyDeleteRules(ctx, { typeId: target.id, recordId: gone, limit: 200 }),
    );
    await reconcileComputed({ db, schema });
    const recalcSent = await sent(() =>
      recalcComputed({ ...ctx, schema }, { typeId: type.id, limit: 200 }),
    );
    const here = (t: string) => t.replace(' T r ', ` ${table(storage)} r `);
    expect(rulesSent.own).toEqual([
      ...STORAGES.map((of) => FOUND(table(of))),
      ...BEFORE.rules.map(here),
    ]);
    expect(recalcSent.own).toEqual(BEFORE.recalc.map(here));
    expect({ rules: rulesSent.n, recalc: recalcSent.n }).toEqual(BEFORE.counts);
  });
});
