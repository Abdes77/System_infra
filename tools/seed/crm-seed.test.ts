// The generic seed against the CRM template (T10DS03): quotes, quote lines and interactions get
// their required values and references, and every type is seeded after the types it requires.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  effectiveConfig,
  parseConfigDoc,
  toSchemaView,
} from '../../packages/config/src/index.ts';
import {
  currencyDigits,
  evalOnRecords,
  plansOf,
} from '../../packages/records/src/formula/server.ts';
import type { RecordRow, RecordStore } from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { seededTypes, seedOrder, valueFor } from './index.mjs';
import { readTemplate, templatesDir } from './templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const layer = { templateId: crm.id, version: 1, doc: parseConfigDoc(crm.doc) };
const schema = toSchemaView(
  effectiveConfig({
    layers: [layer],
    doc: { schemaVersion: layer.doc.schemaVersion, objects: [] },
  }),
);
const typeOf = (key: string) => {
  const t = schema.types.find((x) => x.key === key);
  if (!t) throw new Error(`crm has no record type ${key}`);
  return t;
};
const POOL_ID = (typeId: string) => `pool-${typeId}`;
const created = new Map<string, string[]>(schema.types.map((t) => [t.id, [POOL_ID(t.id)]]));
const ctx = { created, ownerId: 'user-1', labelFieldId: '' };

describe('seed order of the CRM schema', () => {
  const order = seedOrder(schema.types).map((t) => t.key);
  it('keeps every type of the template once', () => {
    expect([...order].sort()).toEqual(schema.types.map((t) => t.key).sort());
    expect(new Set(order).size).toBe(order.length);
  });
  it('puts quote after deal, company, contact and quote_line after quote', () => {
    const at = (k: string) => order.indexOf(k);
    for (const k of ['deal', 'company', 'contact']) expect(at('quote')).toBeGreaterThan(at(k));
    expect(at('quote_line')).toBeGreaterThan(at('quote'));
  });
});

describe('the record types the seed fills', () => {
  it('are all of the CRM but the invoice, its lines and its tax rows', () => {
    const seeded = seededTypes(schema.types).map((t: { key: string }) => t.key);
    const left = schema.types.map((t) => t.key).filter((k) => !seeded.includes(k));
    expect(left.sort()).toEqual(['invoice', 'invoice_line', 'invoice_tax']);
    expect(seeded).toHaveLength(schema.types.length - 3);
  });
  it('keep a type on a table that holds no document', () => {
    const [quote] = schema.types.filter((t) => t.key === 'quote');
    const onTable = (table: string) => ({ ...quote, storage: 'table', table });
    const types = ['rt_sample', 'rt_invoice', 'rt_invoice_line', 'rt_invoice_tax'].map(onTable);
    expect(seededTypes(types).map((t: { table: string }) => t.table)).toEqual(['rt_sample']);
  });
});

describe('seed values of the CRM quote, quote line and interaction', () => {
  for (const key of ['quote', 'quote_line', 'interaction']) {
    it(`${key}: every required field gets a value and references point into the pool`, () => {
      const type = typeOf(key);
      const required = type.fields.filter((f) => f.required);
      if (key !== 'quote') expect(required.length).toBeGreaterThan(0);
      for (const field of type.fields) {
        const value = valueFor(field as never, type as never, 0, {
          ...ctx,
          labelFieldId: type.labelFieldId ?? '',
        });
        if (field.required) expect(value, `${key}.${field.key}`).not.toBeNull();
        if (field.type === 'reference' && value !== null) {
          expect(value).toBe(POOL_ID((field as { targetTypeId: string }).targetTypeId));
        }
      }
    });
  }

  it('names the required fields of the three types', () => {
    const req = (k: string) =>
      typeOf(k)
        .fields.filter((f) => f.required)
        .map((f) => f.key);
    expect(req('quote_line')).toEqual(
      expect.arrayContaining(['quote', 'product', 'quantity', 'unit_price']),
    );
    expect(req('interaction')).toEqual(expect.arrayContaining(['subject', 'happened_at']));
  });
});

describe('the rules of the CRM record types', () => {
  const plans = plansOf(schema);
  const ruled = schema.types.filter((t) => (plans.types.get(t.id)?.rules.length ?? 0) > 0);
  // The rules read the record itself only: a rule that reads another record fails here.
  const noReads = new Proxy({} as RecordStore, {
    get: (_, name) => () => Promise.reject(new Error(`the rule reads records: ${String(name)}`)),
  });
  const base = {
    now: new Date('2030-01-01T00:00:00Z'),
    today: '2030-01-01',
    timeZone: 'UTC',
    userId: null,
    currencyDigits,
  };

  it('has the country rule of the company among them', () => {
    expect(ruled.map((t) => t.key)).toContain('company');
  });

  // `pnpm seed` saves through the record store, which refuses a record that breaks a rule, and
  // every browser suite starts from the seed.
  it.each(ruled.map((t) => [t.key]))('%s: the ten seeded records pass each rule', async (key) => {
    const type = typeOf(key);
    const rows = Array.from({ length: 10 }, (_, i) => ({
      id: `row-${i}`,
      typeId: type.id,
      values: Object.fromEntries(
        type.fields.map((f) => [
          f.id,
          valueFor(f as never, type as never, i, { ...ctx, labelFieldId: type.labelFieldId ?? '' }),
        ]),
      ),
    })) as unknown as RecordRow[];
    for (const rule of plans.types.get(type.id)?.rules ?? []) {
      const results = await evalOnRecords(noReads, type.id, rows, rule.plan, base, {
        schema,
        policy: systemPolicy(),
      });
      expect(results.map((r) => r.value)).toEqual(rows.map(() => true));
    }
  });
});
