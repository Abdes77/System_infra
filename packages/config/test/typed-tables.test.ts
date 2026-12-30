// Typed tables in a configuration (docs/design/part-15.md D3; configuration.md §4.2; records.md
// §1.5): only a template brings a record type on a table that must be mapped in full, and a
// tenant's changes to it keep what the module relies on. Judged with `stackIssues`; the last cases
// go through the store that publishing uses.
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  PURCHASE_IDS,
  type PurchaseTypeIds,
  purchaseDoc,
} from '../../records/test/documents/purchase-support.ts';
import {
  type DocObject,
  fieldOf,
  INVOICE_IDS,
  type InvoiceTypeIds,
  invoiceDoc,
  invoiceSchema,
  typeByKey,
} from '../../records/test/documents/support.ts';
import type { ConfigDoc, ConfigLayer, DraftOp } from '../src/index.ts';
import { stackIssues } from '../src/index.ts';
import { applyDraftOps, getPublished, publish } from '../src/server/index.ts';
import {
  publishVersion,
  purgeTenants,
  refusal,
  tenantWith,
  userActor,
} from './contract/helpers.ts';

const TEMPLATE = '0190a5e0-0000-7000-8000-0000000f0a01';
const OTHER = '0190a5e0-0000-7000-8000-0000000f0a02';
const docOf = (objects: unknown[]) => ({ schemaVersion: 2, objects }) as ConfigDoc;
const layer = (objects: unknown[], templateId = TEMPLATE): ConfigLayer => ({
  templateId,
  version: 1,
  doc: docOf(objects),
});
const issuesOf = (layers: ConfigLayer[], tenant: unknown[]) =>
  stackIssues({ layers, doc: docOf(tenant) }).map((i) => `${i.path} ${i.code}`);
/** The same objects as a tenant's own: every key under the tenant's prefix. */
const own = (objects: DocObject[]) => objects.map((o) => ({ ...o, key: `x_${o.key}` }));
const freshIds = (): InvoiceTypeIds => ({
  company: newId(),
  invoice: newId(),
  line: newId(),
  tax: newId(),
});

const schema = invoiceSchema();
const invoice = typeByKey(schema, 'invoice');
const line = typeByKey(schema, 'invoice_line');
const objectOf = (id: string): DocObject => {
  const object = invoiceDoc().find((o) => o.id === id);
  if (!object) throw new Error(`no object ${id}`);
  return object;
};
const base = { layer: TEMPLATE, rev: 1 };
const head = ({ id, kind, key }: DocObject) => ({ id, kind, key, rev: 2, base });
const tombstone = (id: string) => ({ ...head(objectOf(id)), removed: true });
const patch = (id: string, change: Record<string, unknown>) => ({
  ...head(objectOf(id)),
  patch: change,
});
const override = (id: string, body: Record<string, unknown>) => ({
  ...head(objectOf(id)),
  body: { ...objectOf(id).body, ...body },
});
const ownField = (key: string, body: Record<string, unknown>) => ({
  id: newId(),
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: invoice.id, name: { en: key }, order: 900, type: 'text', ...body },
});

describe('a record type on a typed table that must be mapped in full', () => {
  it('typed stack: a template layer brings it', () => {
    expect(issuesOf([layer(invoiceDoc())], [])).toEqual([]);
    expect(issuesOf([layer([], OTHER), layer(invoiceDoc())], [])).toEqual([]);
  });

  it('typed stack: a tenant cannot bring one, however soundly mapped', () => {
    const ids = freshIds();
    const refused = [ids.invoice, ids.line, ids.tax].map((id) => `objects.${id} invalid_storage`);
    expect(issuesOf([], own(invoiceDoc(ids)))).toEqual(refused.sort());
    expect(issuesOf([layer([])], own(invoiceDoc(ids)))).toEqual(refused);
  });

  it('typed stack: nor beside the type of its template, and each object is named once', () => {
    // The tenant's ids are the larger ones, then the smaller ones: `schemaIssues` names either.
    const low: InvoiceTypeIds = {
      company: '0190a5e0-0000-7000-8000-0000000e0100',
      invoice: '0190a5e0-0000-7000-8000-0000000e0200',
      line: '0190a5e0-0000-7000-8000-0000000e0300',
      tax: '0190a5e0-0000-7000-8000-0000000e0400',
    };
    for (const ids of [freshIds(), low]) {
      const got = issuesOf([layer(invoiceDoc())], own(invoiceDoc(ids)));
      for (const id of [ids.invoice, ids.line, ids.tax]) {
        expect(got.filter((i) => i === `objects.${id} invalid_storage`)).toHaveLength(1);
      }
      expect(new Set(got).size).toBe(got.length);
    }
  });

  it('typed stack: nor under the id of a template type that is gone', () => {
    const type = objectOf(invoice.id);
    const whole = [invoice.id, line.id, INVOICE_IDS.tax].map((id) => override(id, {}));
    const fields = invoiceDoc().filter((o) => !whole.some((w) => w.id === o.id));
    // The template no longer has the types; the tenant's overrides would live on by themselves.
    const got = issuesOf([layer(fields)], whole);
    expect(got).toEqual(whole.map((w) => `objects.${w.id} invalid_storage`).sort());
    // While the template has them, the same overrides are sound.
    expect(issuesOf([layer(invoiceDoc())], whole)).toEqual([]);
    // Removed by a layer above the one that brought it.
    const removed = { ...tombstone(type.id), base };
    expect(
      issuesOf(
        [layer(invoiceDoc()), layer([removed], OTHER)],
        [{ ...override(type.id, {}), key: 'x_invoice', base: undefined }],
      ),
    ).toContain(`objects.${type.id} invalid_storage`);
  });

  it('typed stack: two templates cannot both bring one', () => {
    const ids = freshIds();
    const second = invoiceDoc(ids).map((o) => ({ ...o, key: `other_${o.key}` }));
    expect(issuesOf([layer(invoiceDoc()), layer(second, OTHER)], [])).toEqual(
      expect.arrayContaining([
        `objects.${ids.invoice} invalid_storage`,
        `objects.${ids.line} invalid_storage`,
        `objects.${ids.tax} invalid_storage`,
      ]),
    );
  });

  it('typed stack: the purchasing types come with a template, never with a tenant', () => {
    expect(issuesOf([layer(purchaseDoc())], [])).toEqual([]);
    const ids = Object.fromEntries(
      Object.keys(PURCHASE_IDS).map((key) => [key, newId()]),
    ) as unknown as PurchaseTypeIds;
    const refused = [ids.order, ids.orderLine, ids.receipt, ids.receiptLine];
    expect(issuesOf([], own(purchaseDoc(ids)))).toEqual(
      refused.map((id) => `objects.${id} invalid_storage`).sort(),
    );
  });

  it('typed stack: a tenant may use rt_sample, and no table that is not registered', () => {
    const type = (table: string) => ({
      id: newId(),
      kind: 'record_type',
      key: 'x_mine',
      rev: 1,
      body: { name: { en: 'A' }, pluralName: { en: 'A' }, storage: 'table', table },
    });
    expect(issuesOf([], [type('rt_sample')])).toEqual([]);
    for (const table of ['rt_other', 'records', 'legal_entities']) {
      const mine = type(table);
      expect(issuesOf([], [mine]), table).toEqual([`objects.${mine.id} invalid_storage`]);
    }
  });
});

describe('what a tenant changes on the type of its template', () => {
  const template = [layer(invoiceDoc())];

  it('typed stack: it may rename it, add fields and remove none that has a column', () => {
    const renamed = patch(invoice.id, { set: { '/name/en': 'Bill' } });
    expect(issuesOf(template, [renamed, ownField('x_project', {})])).toEqual([]);
    for (const { id, column } of [...invoice.fields, ...line.fields]) {
      const type = invoice.fields.some((f) => f.id === id) ? invoice : line;
      expect(issuesOf(template, [tombstone(id)]), column).toContain(
        `objects.${type.id} invalid_column`,
      );
    }
    const status = fieldOf(invoice, 'status');
    expect(issuesOf(template, [tombstone(status.id)])).toEqual([
      `objects.${invoice.id} invalid_column`,
    ]);
  });

  it('typed stack: a field on a column that is undeclared, taken or of another kind', () => {
    for (const body of [
      { column: 'nothing' },
      { column: 'tenant_id' },
      { column: 'net_total_currency' },
      { column: 'note' },
      { column: 'due_date' },
    ]) {
      const field = ownField('x_more', body);
      expect(issuesOf(template, [field]), body.column).toEqual([
        `objects.${field.id} invalid_column`,
      ]);
    }
  });

  it('typed stack: a system field takes no formula, and no column is moved', () => {
    const number = fieldOf(invoice, 'number');
    const formula = { formula: '"INV-1"' };
    expect(issuesOf(template, [override(number.id, { defaultValue: formula })])).toEqual([
      `objects.${number.id} invalid_column`,
    ]);
    expect(issuesOf(template, [override(number.id, { column: 'note' })])).toEqual(
      expect.arrayContaining([`objects.${number.id} storage_changed`]),
    );
    const stored = ownField('x_customer', { computed: { formula: 'customer.name', stored: true } });
    expect(issuesOf(template, [stored])).toEqual([`objects.${stored.id} invalid_setting`]);
  });

  it.each(['clear', 'block', undefined])(
    'typed stack: the parent field of a line keeps cascade, not %s',
    (onDelete) => {
      const parent = fieldOf(line, 'invoice');
      const change =
        onDelete === undefined ? { unset: ['/onDelete'] } : { set: { '/onDelete': onDelete } };
      const refused = [`objects.${parent.id} invalid_column`];
      expect(issuesOf(template, [patch(parent.id, change)])).toEqual(refused);
      expect(issuesOf(template, [override(parent.id, { onDelete })])).toEqual(refused);
    },
  );
});

describe('publishing', () => {
  afterAll(purgeTenants);

  it('typed stack: the store refuses to publish what stackIssues names', async () => {
    const templateId = newId();
    await publishVersion(templateId, 1, docOf(invoiceDoc()));
    const tax = own(invoiceDoc(freshIds())).find((o) => o.body.table === 'rt_invoice_tax');
    if (!tax) throw new Error('no tax type');
    const { rev: _rev, ...added } = tax;
    const status = fieldOf(invoice, 'status').id;
    const attempts: [DraftOp, string, string][] = [
      [{ op: 'add', object: added } as unknown as DraftOp, tax.id, 'invalid_storage'],
      [{ op: 'remove', id: status }, invoice.id, 'invalid_column'],
    ];
    for (const storage of [1, 2] as const) {
      for (const [op, id, code] of attempts) {
        const { db } = await tenantWith(docOf([]), [{ templateId, version: 1 }], storage);
        const { rev } = await applyDraftOps(db, userActor, { expectedRev: 0, ops: [op] });
        const got = (await refusal(() =>
          publish(db, userActor, { baseVersion: 1, expectedRev: rev }),
        )) as { code: string; issues: unknown[] };
        expect(got.code).toBe('VALIDATION');
        expect(got.issues).toContainEqual({ path: `objects.${id}`, code });
        expect(await getPublished(db)).toMatchObject({ version: 1 });
      }
    }
  });
});
