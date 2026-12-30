// Numbers taken at posting (step T15DS09; docs/design/part-15.md D8; records.md §3.1, §3.2, §6.8):
// where `autoNumber.at: 'post'` may stand and what it counts by, that neither a create nor the fill
// gives such a number, what `takePostingNumber` answers and refuses, and that a rolled back posting
// gives its number back. The series under 200 postings at once is numbers.test.ts (KD2). Each case
// with a database has a tenant of its own.
import { commitChange, InvalidChangeError, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import * as api from '../../../api-contract/src/schemas/config.ts';
import * as strict from '../../../config/src/format/schema.ts';
import {
  type ConfigDoc,
  effectiveConfig,
  stackIssues,
  toSchemaView,
} from '../../../config/src/index.ts';
import { newEntity } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { fillNumbers, NotFoundError } from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import {
  forCaller,
  insertSystemRows,
  lockDocument,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
} from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import {
  actor,
  asSystem,
  autoNumberOf,
  BY_FISCAL_YEAR,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  ISSUED,
  invoiceDoc,
  invoiceSchema,
  type Numbering,
  numberAt,
  postNumbered,
  scopesOf,
  typeByKey,
  untilBlockedBy,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const world = (numbering: Numbering = BY_FISCAL_YEAR, more: (s: SchemaView) => void = () => {}) =>
  documentWorld(tenants, (schema) => {
    more(schema);
    numberAt(numbering)(schema);
  });
/** What a posting writes beside the number. */
const POSTED = { status: 'posted', posted_at: `${ISSUED}T10:00:00.000Z`, posted_by: actor.userId };
/** The issues of a refusal of the store. */
const refusal = (...issues: [string, string][]) => ({
  name: 'ValidationError',
  issues: issues.map(([path, code]) => ({ path, code })),
});
/** The stored values of a record. */
const valuesOf = async (w: DocumentWorld, type: RecordTypeDef, id: string) =>
  (await w.store.get(type.id, id))?.values ?? {};
/** A second company, whose fiscal year begins in `month`. */
const second = async (w: DocumentWorld, month: number): Promise<string> =>
  w.owner(async (c) => {
    const id = await newEntity(c, w.tenant.tenantId);
    await c.query('update tenant.legal_entities set fiscal_year_start_month = $2 where id = $1', [
      id,
      month,
    ]);
    return id;
  });

describe('posting setting: where a number may be taken at posting', () => {
  /** The issues of the invoice schema with `autoNumber` on the field `key` of the type `typeKey`. */
  function issuesOf(numbering: Numbering, typeKey = 'invoice', key = 'number'): string[] {
    const schema = invoiceSchema();
    schema.types.push(...sampleSchema().types);
    const type = typeByKey(schema, typeKey);
    type.fields.push({ id: OWN, key: 'own', type: 'text' });
    type.fields.push({ id: OWN_ENTITY, key: 'own_entity', type: 'legalEntity', required: true });
    const field = fieldOf(type, key);
    field.autoNumber = autoNumberOf(type, numbering);
    const path = `types.${type.id}.fields.${field.id}`;
    return schemaIssues(schema).map((i) => `${i.path.replace(path, 'field')} ${i.code}`);
  }
  const OWN = newId();
  const OWN_ENTITY = newId();
  const REFUSED = ['field.autoNumber invalid_setting'];

  it.each<[string, Numbering]>([
    ['by company and fiscal year', BY_FISCAL_YEAR],
    ['by company, without a period', { at: 'post', pattern: 'INV-{seq:6}', per: 'legal_entity' }],
    ['by the year alone', { at: 'post', pattern: '{YYYY}-{seq}', date: 'issue_date' }],
    ['without a pattern', { at: 'post', prefix: 'F', digits: 4 }],
    ['with nothing more', { at: 'post' }],
  ])('posting setting: accepted on the number of a document, %s', (_name, numbering) => {
    expect(issuesOf(numbering)).toEqual([]);
  });

  it.each([
    ['a json type', 'company', 'name'],
    ['a table without documents', 'sample_table', 'text'],
    ['a line, a field of a person', 'invoice_line', 'description'],
    ['a line, a system field', 'invoice_line', 'tax_category'],
    ['a system row', 'invoice_tax', 'tax_code'],
    ["a tenant's own field of a document", 'invoice', 'own'],
    ['another system field of a document', 'invoice', 'payment_reference'],
    ["a document's field of a person", 'invoice', 'buyer_reference'],
  ])('posting setting: refused on %s', (_name, type, key) => {
    expect(issuesOf({ at: 'post' }, type, key)).toEqual(REFUSED);
  });

  it.each<[string, Numbering, string]>([
    ['missing, a pattern', { pattern: 'INV-{seq}', per: 'legal_entity' }, 'number'],
    ['missing, no pattern', {}, 'number'],
    ['create', { at: 'create' }, 'number'],
    ['missing, another system field', { prefix: 'P' }, 'payment_reference'],
  ])('posting setting: a system field of a document needs it (%s)', (_name, numbering, key) => {
    expect(issuesOf(numbering, 'invoice', key)).toEqual(REFUSED);
  });

  it('posting setting: `create` says what no `at` says on every other field, another word nothing', () => {
    expect(issuesOf({ at: 'create' }, 'company', 'name')).toEqual([]);
    expect(issuesOf({ at: 'create' }, 'invoice', 'own')).toEqual([]);
    for (const at of ['posting', '', null, true]) {
      const numbering = { at } as unknown as Numbering;
      expect(issuesOf(numbering), String(at)).toEqual(REFUSED);
      expect(issuesOf(numbering, 'company', 'name'), String(at)).toEqual(REFUSED);
    }
  });

  it('posting setting: it counts by the company of the document and no other field', () => {
    for (const per of ['own_entity', 'customer', 'kind']) {
      const numbering: Numbering = { at: 'post', pattern: 'INV-{seq}', per };
      expect(issuesOf(numbering), per).toEqual(REFUSED);
    }
    // Without a pattern the field has no say in the number, and is refused all the same.
    expect(issuesOf({ at: 'post', per: 'own_entity' })).toEqual(REFUSED);
  });

  it('posting setting: it is dated by the date of the document and no other field', () => {
    for (const date of ['due_date', 'delivery_date']) {
      expect(issuesOf({ ...BY_FISCAL_YEAR, date }), date).toEqual(REFUSED);
      expect(issuesOf({ at: 'post', pattern: 'INV-{seq}', date }), date).toEqual(REFUSED);
    }
  });

  it.each(['{FY}', '{FYY}', '{YYYY}', '{YY}', '{MM}'])(
    'posting setting: a pattern with %s names the date',
    (token) => {
      const numbering: Numbering = {
        at: 'post',
        pattern: `INV-${token}-{seq}`,
        per: 'legal_entity',
      };
      expect(issuesOf(numbering)).toEqual(REFUSED);
      expect(issuesOf({ ...numbering, date: 'issue_date' })).toEqual([]);
    },
  );

  /** The invoice types in a template, and a tenant whose document holds `objects`. */
  const TEMPLATE = newId();
  const invoice = typeByKey(invoiceSchema(), 'invoice');
  const number = fieldOf(invoice, 'number');
  const stackOf = (numbering: Numbering | null, objects: unknown[] = []) => {
    const template = invoiceDoc().map((o) =>
      o.id === number.id && numbering !== null
        ? { ...o, body: { ...o.body, autoNumber: autoNumberOf(invoice, numbering) } }
        : o,
    );
    const docOf = (list: unknown[]) => ({ schemaVersion: 2, objects: list }) as ConfigDoc;
    return {
      layers: [{ templateId: TEMPLATE, version: 1, doc: docOf(template) }],
      doc: docOf(objects),
    };
  };
  const patched = (autoNumber: unknown) => ({
    id: number.id,
    kind: 'field',
    key: 'number',
    rev: 2,
    base: { layer: TEMPLATE, rev: 1 },
    patch: { set: { '/autoNumber': autoNumber } },
  });

  it("posting setting: a tenant's patch over the template cannot take it away", () => {
    expect(stackIssues(stackOf(BY_FISCAL_YEAR))).toEqual([]);
    const { at: _at, ...missing } = autoNumberOf(invoice, BY_FISCAL_YEAR);
    const refused = [{ path: `objects.${number.id}`, code: 'invalid_setting' }];
    for (const template of [BY_FISCAL_YEAR, null]) {
      for (const autoNumber of [missing, { ...missing, at: 'create' }, { prefix: 'X' }]) {
        const got = stackIssues(stackOf(template, [patched(autoNumber)]));
        expect(got, JSON.stringify(autoNumber)).toEqual(refused);
      }
    }
    // Another prefix that still counts at posting is the tenant's to choose.
    const own = autoNumberOf(invoice, { ...BY_FISCAL_YEAR, pattern: 'F{FYY}/{seq:4}' });
    const stack = stackOf(BY_FISCAL_YEAR, [patched(own)]);
    expect(stackIssues(stack)).toEqual([]);
    const live = toSchemaView(effectiveConfig(stack));
    expect(fieldOf(typeByKey(live, 'invoice'), 'number').autoNumber).toEqual(own);
  });

  it('posting setting: the body comes back whole through the API form and the stored form', () => {
    const autoNumber = autoNumberOf(invoice, BY_FISCAL_YEAR);
    const object = invoiceDoc().find((o) => o.id === number.id);
    const body = { ...object?.body, autoNumber };
    expect(api.fieldBodySchema.parse(JSON.parse(JSON.stringify(body)))).toEqual(body);
    expect(strict.fieldBodySchema.parse(body)).toEqual(body);
    const wrong = { ...body, autoNumber: { ...autoNumber, at: 'later' } };
    expect(api.fieldBodySchema.safeParse(wrong).success).toBe(false);
    expect(strict.fieldBodySchema.safeParse(wrong).success).toBe(false);
  });
});

describe('posting create: a create gives no number', () => {
  it('posting create: a draft has none, and no counter moves', async () => {
    const w = await world();
    const id = await w.draft();
    expect(await valuesOf(w, w.invoice, id)).not.toHaveProperty(fieldOf(w.invoice, 'number').id);
    expect(await scopesOf(w)).toEqual({});
    const { row, history } = await w.everything(w.invoice, id);
    expect(row).toMatchObject({ status: 'draft', number: null });
    expect(JSON.stringify(history)).not.toContain('INV-');
  });

  it('posting create: a required number does not refuse the draft, nor its next change', async () => {
    const w = await world(BY_FISCAL_YEAR, (s) => {
      fieldOf(typeByKey(s, 'invoice'), 'number').required = true;
    });
    // Without a date too, which the number will need.
    const id = await w.draft({ issue_date: null });
    const values = byId(w.invoice, { issue_date: ISSUED });
    await w.store.update(w.invoice.id, id, { expectedVersion: 1, values });
    expect((await w.everything(w.invoice, id)).row).toMatchObject({ number: null, version: 2 });
    expect(await postNumbered(w, id)).toBe('INV-2026-000001');
  });

  it('posting create: a sent number is dropped, on a create and on an update', async () => {
    const w = await world();
    const id = await w.draft({ number: 'INV-2026-000777' });
    const values = byId(w.invoice, { number: 'INV-2026-000778', note: 'Hello' });
    await w.store.update(w.invoice.id, id, { expectedVersion: 1, values });
    expect((await w.everything(w.invoice, id)).row).toMatchObject({ number: null, note: 'Hello' });
    expect(await scopesOf(w)).toEqual({});
  });
});

describe('posting fill: the job numbers no document', () => {
  const REF = newId();
  const ref: FieldDef = { id: REF, key: 'ref', type: 'text' };
  /** The world whose type `key` has the tenant's own field `ref`, and the schema that numbers it. */
  async function refWorld(key: string, autoNumber: FieldDef['autoNumber'] = { prefix: 'R-' }) {
    const w = await world(BY_FISCAL_YEAR, (s) => {
      typeByKey(s, key).fields.push({ ...ref });
    });
    const schema = structuredClone(w.schema);
    fieldOf(typeByKey(schema, key), 'ref').autoNumber = autoNumber;
    expect(schemaIssues(schema)).toEqual([]);
    return { w, schema, type: typeByKey(schema, key) };
  }
  /** The pages of the fill until `more` is false, as the job runs them. */
  async function drain(w: DocumentWorld, schema: SchemaView, limit: number) {
    const handled: number[] = [];
    for (let pages = 0; pages < 20; pages += 1) {
      const page = await fillNumbers({ db: w.db, schema }, { fieldId: REF, limit });
      handled.push(page.handled);
      if (!page.more) return { handled, unnumbered: page.unnumbered };
    }
    throw new Error('the fill did not end');
  }
  const refs = async (w: DocumentWorld, type: RecordTypeDef, ids: string[]) => {
    const rows = await Promise.all(ids.map((id) => valuesOf(w, type, id)));
    return rows.map((values) => values[REF] ?? null);
  };

  it('posting fill: the number of the drafts is not given, and the job ends at once', async () => {
    const w = await world();
    const ids = [await w.draft(), await w.draft(), await w.draft()];
    const fieldId = fieldOf(w.invoice, 'number').id;
    const done = await fillNumbers({ db: w.db, schema: w.schema }, { fieldId, limit: 1 });
    expect(done).toEqual({ handled: 0, more: false });
    for (const id of ids) {
      expect((await w.everything(w.invoice, id)).row).toMatchObject({ number: null, version: 1 });
    }
    expect(await scopesOf(w)).toEqual({});
  });

  it("posting fill: a tenant's own field is numbered on drafts, a posted invoice stays", async () => {
    // By company and a year of the due date, so that the fill also counts what it cannot number.
    const { id: perFieldId } = fieldOf(typeByKey(invoiceSchema(), 'invoice'), 'legal_entity');
    const { id: dateFieldId } = fieldOf(typeByKey(invoiceSchema(), 'invoice'), 'due_date');
    const pattern = '{FY}-{seq:2}';
    const { w, schema } = await refWorld('invoice', { pattern, perFieldId, dateFieldId });
    const due_date = '2026-04-15';
    // A day no fiscal pattern takes.
    const never = '9999-12-31';
    const posted = [await w.draft({ due_date }), await w.draft({ due_date: never })];
    const drafts = [
      await w.draft({ due_date }),
      await w.draft({ due_date: never }),
      await w.draft({ due_date }),
      await w.draft({ due_date }),
    ];
    for (const id of posted) await w.post(id);
    const before = await Promise.all(posted.map((id) => w.everything(w.invoice, id)));
    // The one draft it cannot number is counted; the posted one is not.
    expect(await drain(w, schema, 1)).toEqual({ handled: [1, 1, 1], unnumbered: 1 });
    expect(await Promise.all(posted.map((id) => w.everything(w.invoice, id)))).toEqual(before);
    expect(await refs(w, w.invoice, drafts)).toEqual(['2026-01', null, '2026-02', '2026-03']);
  });

  it('posting fill: the lines of drafts are numbered, those of a posted invoice stay', async () => {
    const { w, schema } = await refWorld('invoice_line');
    const [posted, draft] = [await w.draft(), await w.draft()];
    const fixed = [await w.addLine(posted), await w.addLine(posted)];
    const open = [await w.addLine(draft), await w.addLine(draft)];
    await w.post(posted);
    expect(await drain(w, schema, 1)).toEqual({ handled: [1, 1], unnumbered: undefined });
    expect(await refs(w, w.line, open)).toEqual(['R-00001', 'R-00002']);
    expect(await refs(w, w.line, fixed)).toEqual([null, null]);
  });

  it('posting fill: so are the tax rows, which only the system makes', async () => {
    const { w, schema } = await refWorld('invoice_tax');
    const [posted, draft] = [await w.draft(), await w.draft()];
    const rowsOf = (invoice: string) =>
      asSystem(w, (c) =>
        insertSystemRows(
          c,
          w.tax.id,
          ['A', 'B'].map((tax_code) => ({ values: byId(w.tax, { invoice, tax_code }) })),
        ),
      );
    const [fixed, open] = [await rowsOf(posted), await rowsOf(draft)];
    await w.post(posted);
    expect(await drain(w, schema, 1)).toEqual({ handled: [1, 1], unnumbered: undefined });
    expect(await refs(w, w.tax, open)).toEqual(['R-00001', 'R-00002']);
    expect(await refs(w, w.tax, fixed)).toEqual([null, null]);
  });

  it.each(['invoice', 'invoice_line'])(
    'posting fill: an %s posted between the page and the write is skipped',
    async (key) => {
      const { w, schema, type } = await refWorld(key);
      const invoices = [await w.draft(), await w.draft()] as [string, string];
      const rows =
        key === 'invoice' ? invoices : await Promise.all(invoices.map((i) => w.addLine(i)));
      // The first is posted before its write begins, and committed.
      let first = true;
      const commit = async <T>(change: Parameters<typeof commitChange<T>>[1]): Promise<T> => {
        if (first) await postNumbered(w, invoices[0]);
        first = false;
        return commitChange(w.db, change);
      };
      const ctx = { db: w.db, schema };
      expect(await fillNumbers({ ...ctx, commit }, { fieldId: REF, limit: 5 })).toEqual({
        handled: 1,
        more: false,
      });
      expect(await refs(w, type, rows)).toEqual([null, 'R-00001']);

      // And one whose posting is under way while the write waits for the document.
      const late = await w.draft();
      const lateRow = key === 'invoice' ? late : await w.addLine(late);
      const posting = await hold(w, async (tx) => {
        const c = { tx, schema: w.schema, actor };
        const taken = await takePostingNumber(
          c,
          w.invoice.id,
          (await lockDocument(c, w.invoice.id, late)) as RecordRow,
        );
        const values = {
          status: 'posted',
          number: taken.value,
          posted_at: `${ISSUED}T10:00:00.000Z`,
        };
        await writeSystemColumns(c, w.invoice.id, late, byId(w.invoice, values));
      });
      const filling = fillNumbers(ctx, { fieldId: REF, limit: 5 });
      await untilBlockedBy(w, posting.pid);
      await posting.commit();
      expect(await filling).toEqual({ handled: 0, more: false });
      expect(await refs(w, type, [lateRow])).toEqual([null]);
      // Neither skipped row took a number: the counter of `ref` gave one.
      const next = await w.owner((c) =>
        c.query<{ n: number }>('select next_value::int as n from tenant.record_counters'),
      );
      expect(next.map((r) => Number(r.n))).toEqual([2]);
    },
  );
});

describe('posting number: what a posting takes', () => {
  it('posting number: each company and each fiscal year counts for itself', async () => {
    const w = await world();
    const other = await second(w, 1);
    const post = async (legal_entity: string, issue_date: string) =>
      postNumbered(w, await w.draft({ legal_entity, issue_date }));
    expect(await post(w.entity, '2026-03-01')).toBe('INV-2026-000001');
    expect(await post(other, '2026-03-01')).toBe('INV-2026-000001');
    expect(await post(w.entity, '2027-01-01')).toBe('INV-2027-000001');
    expect(await post(w.entity, '2026-12-31')).toBe('INV-2026-000002');
    expect(await post(other, '2026-03-02')).toBe('INV-2026-000002');
    expect(await scopesOf(w)).toEqual({
      [`FY2026|${w.entity}`]: 3,
      [`FY2027|${w.entity}`]: 2,
      [`FY2026|${other}`]: 3,
    });
  });

  it("posting number: the document's date decides at the edge of the year, not the day it was made", async () => {
    const w = await world();
    // The year of this company begins in July and is named after the year it ends in.
    const july = await second(w, 7);
    // Made today, so in another fiscal year than every date below.
    const post = async (issue_date: string) =>
      postNumbered(w, await w.draft({ legal_entity: july, issue_date }));
    expect(await post('2019-06-30')).toBe('INV-2019-000001');
    expect(await post('2019-07-01')).toBe('INV-2020-000001');
    expect(await post('2020-06-30')).toBe('INV-2020-000002');
    // A date changed on the draft after it was made counts as it is at the posting.
    const id = await w.draft({ legal_entity: july, issue_date: '2020-01-01' });
    const values = byId(w.invoice, { issue_date: '2018-12-31' });
    await w.store.update(w.invoice.id, id, { expectedVersion: 1, values });
    expect(await postNumbered(w, id)).toBe('INV-2019-000002');
  });

  it('posting number: the stored row counts, not the one the caller read before', async () => {
    const w = await world();
    const id = await w.draft({ issue_date: '2026-05-01' });
    const old = (await w.store.get(w.invoice.id, id)) as RecordRow;
    const values = byId(w.invoice, { issue_date: '2027-05-01' });
    await w.store.update(w.invoice.id, id, { expectedVersion: 1, values });
    const { value } = await asSystem(w, async (c) => {
      const taken = await takePostingNumber(c, w.invoice.id, old);
      await writeSystemColumns(c, w.invoice.id, id, {
        ...byId(w.invoice, POSTED),
        [taken.fieldId]: taken.value,
      });
      return taken;
    });
    expect(value).toBe('INV-2027-000001');
  });

  it('posting number: without a pattern the one counter of the field, with its prefix', async () => {
    const w = await world({ at: 'post', prefix: 'F', digits: 4 });
    const other = await second(w, 1);
    expect(await postNumbered(w, await w.draft())).toBe('F0001');
    // It needs neither a company nor a date of its own.
    expect(await postNumbered(w, await w.draft({ legal_entity: other }))).toBe('F0002');
    expect(await scopesOf(w)).toEqual({});
  });

  it('posting number: a document that has its number takes no second one', async () => {
    const w = await world();
    const id = await w.draft();
    const draft = (await w.store.get(w.invoice.id, id)) as RecordRow;
    await postNumbered(w, id);
    const posted = (await w.store.get(w.invoice.id, id)) as RecordRow;
    for (const row of [posted, draft]) {
      const again = asSystem(w, (c) => takePostingNumber(c, w.invoice.id, row));
      await expect(again).rejects.toBeInstanceOf(InvalidChangeError);
    }
    // Nor within one change: once it is written, and before, when the first one would be lost.
    const open = await w.draft();
    const twice = (write: boolean) =>
      asSystem(w, async (c) => {
        const row = (await lockDocument(c, w.invoice.id, open)) as RecordRow;
        const taken = await takePostingNumber(c, w.invoice.id, row);
        const values = { ...byId(w.invoice, POSTED), [taken.fieldId]: taken.value };
        if (write) await writeSystemColumns(c, w.invoice.id, open, values);
        await takePostingNumber(c, w.invoice.id, row);
      });
    await expect(twice(true)).rejects.toThrow('the invoice has a number already');
    await expect(twice(false)).rejects.toThrow('a number was taken for the invoice in this change');
    // Nor to two calls at once whose change goes on: one has the number, the other is refused.
    const beside = await w.draft();
    const atOnce = await asSystem(w, async (c) => {
      const row = (await lockDocument(c, w.invoice.id, beside)) as RecordRow;
      const take = () => takePostingNumber(c, w.invoice.id, row);
      const answers = await Promise.allSettled([take(), take()]);
      const taken = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
      for (const { fieldId, value } of taken.slice(-1)) {
        const values = { ...byId(w.invoice, POSTED), [fieldId]: value };
        await writeSystemColumns(c, w.invoice.id, beside, values);
      }
      return taken.map((t) => t.value);
    });
    expect(atOnce).toEqual(['INV-2026-000002']);
    expect(await scopesOf(w)).toEqual({ [`FY2026|${w.entity}`]: 3 });
    // Two documents of one change take one each.
    const other = await w.draft();
    const both = await asSystem(w, async (c) => {
      const taken: string[] = [];
      for (const id of [open, other].sort()) {
        const row = (await lockDocument(c, w.invoice.id, id)) as RecordRow;
        const { fieldId, value } = await takePostingNumber(c, w.invoice.id, row);
        const values = { ...byId(w.invoice, POSTED), [fieldId]: value };
        await writeSystemColumns(c, w.invoice.id, id, values);
        taken.push(value);
      }
      return taken;
    });
    expect(both).toEqual(['INV-2026-000003', 'INV-2026-000004']);
  });

  it('posting number: it is written in the call that posts the document, never on a draft', async () => {
    const w = await world();
    const id = await w.draft();
    const number = byId(w.invoice, { number: 'INV-2026-000001' });
    const refused = 'the number is written in the call that posts the document';
    const write = (values: Record<string, never>) =>
      asSystem(w, (c) => writeSystemColumns(c, w.invoice.id, id, values));
    await expect(write(number)).rejects.toThrow(refused);
    await expect(write(byId(w.invoice, { number: 'X', status: 'draft' }))).rejects.toThrow(refused);
    const made = { legal_entity: w.entity, issue_date: ISSUED, number: 'INV-2026-000001' };
    const insert = asSystem(w, (c) =>
      insertSystemRows(c, w.invoice.id, [{ values: byId(w.invoice, made) }]),
    );
    await expect(insert).rejects.toThrow(refused);
    const draft = (await w.store.get(w.invoice.id, id)) as RecordRow;
    expect([draft.version, draft.values[fieldOf(w.invoice, 'number').id] ?? null]).toEqual([
      1,
      null,
    ]);
    // The controls: with the posting, and another system column of the draft.
    await write(byId(w.invoice, { payment_reference: 'RF18' }));
    await write({ ...number, ...byId(w.invoice, POSTED) });
    expect((await w.store.get(w.invoice.id, id))?.version).toBe(3);
  });

  it('posting number: a type without such a field, and a document that is not there', async () => {
    const plain = await documentWorld(tenants);
    const take = (w: DocumentWorld, type: RecordTypeDef, row: Partial<RecordRow>) =>
      asSystem(w, (c) => takePostingNumber(c, type.id, row as RecordRow));
    await expect(take(plain, plain.invoice, { id: await plain.draft() })).rejects.toBeInstanceOf(
      InvalidChangeError,
    );
    const w = await world();
    const line = { id: await w.addLine(await w.draft()) };
    await expect(take(w, w.line, line)).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(take(w, w.company, line)).rejects.toBeInstanceOf(InvalidChangeError);
    const gone = await w.draft();
    await w.store.remove(w.invoice.id, gone, { expectedVersion: 1 });
    // The other tenant's draft, a deleted one, none.
    for (const id of [await plain.draft(), gone, newId(), 'no-id']) {
      await expect(take(w, w.invoice, { id }), id).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(await scopesOf(w)).toEqual({});
  });

  /** An invoice without a company, which the store lets nobody save. */
  async function withoutCompany(w: DocumentWorld, issue_date: string | null = ISSUED) {
    const id = await w.draft({ issue_date });
    await w.owner((c) =>
      c.query('update tenant.rt_invoice set legal_entity_id = null where id = $1', [id]),
    );
    return id;
  }

  it('posting number: a missing company is required at its field, and nothing is taken', async () => {
    for (const pattern of ['INV-{FY}-{seq:6}', '{ENTITY}-{seq}', '{YYYY}-{seq}', 'INV-{seq}']) {
      const w = await world({ ...BY_FISCAL_YEAR, pattern });
      const company = fieldOf(w.invoice, 'legal_entity').id;
      await expect(postNumbered(w, await withoutCompany(w)), pattern).rejects.toMatchObject(
        refusal([company, 'required']),
      );
      expect(await scopesOf(w)).toEqual({});
    }
  });

  it('posting number: a missing date is required at its field when the pattern has a period', async () => {
    const w = await world();
    const date = fieldOf(w.invoice, 'issue_date').id;
    const id = await w.draft({ issue_date: null });
    await expect(postNumbered(w, id)).rejects.toMatchObject(refusal([date, 'required']));
    const company = fieldOf(w.invoice, 'legal_entity').id;
    await expect(postNumbered(w, await withoutCompany(w, null))).rejects.toMatchObject(
      refusal([company, 'required'], [date, 'required']),
    );
    expect(await scopesOf(w)).toEqual({});
    // Without a period no date is read: the posting itself asks for one.
    const free = await world({ at: 'post', pattern: 'INV-{seq:6}', per: 'legal_entity' });
    const { value } = await asSystem(free, async (c) =>
      takePostingNumber(
        c,
        free.invoice.id,
        (await lockDocument(
          c,
          free.invoice.id,
          await free.draft({ issue_date: null }),
        )) as RecordRow,
      ),
    );
    expect(value).toBe('INV-000001');
  });
});

describe('posting rollback and posting taken: a refused posting', () => {
  it('posting rollback: the number comes back, and the next posting gets it', async () => {
    const w = await world();
    expect(await postNumbered(w, await w.draft())).toBe('INV-2026-000001');
    const id = await w.draft();
    const before = await w.everything(w.invoice, id);
    let taken = '';
    const failing = postNumbered(w, id, {
      before: (value) => {
        taken = value;
        throw new Error('no');
      },
    });
    await expect(failing).rejects.toThrow('no');
    expect(taken).toBe('INV-2026-000002');
    expect(await w.everything(w.invoice, id)).toEqual(before);
    expect(await scopesOf(w)).toEqual({ [`FY2026|${w.entity}`]: 2 });
    expect(await postNumbered(w, await w.draft())).toBe('INV-2026-000002');
    expect(await postNumbered(w, id)).toBe('INV-2026-000003');
  });

  it('posting taken: a number an earlier pattern printed is refused at the number', async () => {
    const pattern = 'INV-{seq:6}';
    const w = await world({ at: 'post', pattern, per: 'legal_entity' });
    expect(await postNumbered(w, await w.draft())).toBe('INV-000001');
    // The tenant publishes the same text without the company: a new scope that begins at 1 again.
    const schema = structuredClone(w.schema);
    numberAt({ at: 'post', pattern })(schema);
    expect(schemaIssues(schema)).toEqual([]);
    const id = await w.draft();
    const before = await w.everything(w.invoice, id);
    const refused = await postNumbered(w, id, { schema }).then(
      () => null,
      (error: unknown) => error,
    );
    const number = fieldOf(w.invoice, 'number').id;
    expect(refused).toBeInstanceOf(ValidationError);
    expect(refused).toMatchObject(refusal([number, 'number_taken']));
    expect(await w.everything(w.invoice, id)).toEqual(before);
    expect(await scopesOf(w)).toEqual({ [`|${w.entity}`]: 2 });
    // What the caller shows a person who may not see the number.
    const policy = systemPolicy();
    if (policy.all) policy.all.hidden = [number];
    const ctx = { db: w.db, schema, policy, actor } as unknown as Parameters<typeof forCaller>[0];
    expect(forCaller(ctx, w.invoice, refused as ValidationError)).toMatchObject(
      refusal(['', 'number_taken']),
    );
  });
});
