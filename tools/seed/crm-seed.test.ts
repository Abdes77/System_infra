// The generic seed against the CRM template (T10DS03): quotes, quote lines and interactions get
// their required values and references, and every type is seeded after the types it requires. The
// types acme's inbox demo makes (TUI17S17a) get no generic record, every other type its ten.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type ConfigDoc,
  effectiveConfig,
  parseConfigDoc,
  toSchemaView,
} from '../../packages/config/src/index.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import {
  currencyDigits,
  evalOnRecords,
  plansOf,
} from '../../packages/records/src/formula/server.ts';
import type { RecordRow, RecordStore } from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { INBOX_DEMO_TYPES } from './inbox-demo.mjs';
import { fillRecords, seededTypes, seedOrder, valueFor } from './index.mjs';
import { readTemplate, templatesDir } from './templates.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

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

describe('generic records beside the inbox demo', () => {
  type Row = { id: string; values: Record<string, unknown> };
  /** A record store of the two calls `fillRecords` makes, with one record of each demo type. */
  function memoryStore() {
    const rows = new Map<string, Row[]>(
      INBOX_DEMO_TYPES.map((key) => [typeOf(key).id, [{ id: `demo-${key}`, values: {} }]]),
    );
    const of = (typeId: string) => rows.get(typeId) ?? [];
    return {
      of,
      list: async ({ typeId }: { typeId: string }) => ({ rows: [...of(typeId)] }),
      create: async (typeId: string, { values }: { values: Record<string, unknown> }) => {
        const row = { id: `${typeId}-${of(typeId).length}`, values };
        rows.set(typeId, [...of(typeId), row]);
        return row;
      },
    };
  }
  const visit = {
    id: 'type-visit',
    key: 'x_visit',
    labelFieldId: 'f-name',
    fields: [
      {
        id: 'f-lead',
        key: 'x_lead',
        type: 'reference',
        required: true,
        targetTypeId: typeOf('lead').id,
      },
    ],
  };
  const options = { ownerId: 'user-1', perType: 10, only: undefined, leaveOut: INBOX_DEMO_TYPES };

  it('leaves the four demo types as they are and gives every other type its ten', async () => {
    const store = memoryStore();
    const types = [visit, ...schema.types];
    const made = await fillRecords(store, types, options);
    for (const type of types) {
      expect(store.of(type.id), type.key).toHaveLength(
        INBOX_DEMO_TYPES.includes(type.key) ? 1 : 10,
      );
    }
    expect(made).toBe((types.length - INBOX_DEMO_TYPES.length) * 10);
    expect(await fillRecords(store, types, options)).toBe(0);
  });

  it('finds a record of a left out type for a required reference to it', async () => {
    const store = memoryStore();
    await fillRecords(store, [visit, ...schema.types], options);
    for (const row of store.of(visit.id)) expect(row.values['f-lead']).toBe('demo-lead');
  });
});

// The workspace of the browser tests of the workflows (TUI04S10): the seed makes it as every CRM
// workspace, and only the start of the browser suite gives it the keys (KU4, `tui04-checks keys`).
describe('the workspace flows', () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');
  // Written so that `tui04-checks keys`, which looks for a key in this folder, finds none.
  const KEYS = [
    ...['core', 'schedule', 'incoming', 'approvals', 'connectors', 'ai'].map(
      (key) => `workflows.${key}`,
    ),
    'connectors.core',
    'connectors.http',
  ];

  it('is made on the usual plan, without a first step of its own', () => {
    expect(read('index.mjs')).toContain("await seedCrmTenant('flows', []);");
  });

  it('gets no key of the workflows from a seed: the one a seed names is of `fjord`', () => {
    const seeds = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.mjs'));
    expect(seeds).toContain('index.mjs');
    // The workspace of the AI chat (TUI16S02) has the key of its button workflow, and only there.
    const index = read('index.mjs');
    const core = KEYS[0];
    const ofFjord = `export const FJORD_FEATURES = ['ai.history', 'ai.actions', '${core}'];`;
    expect(index.split(ofFjord)).toHaveLength(2);
    for (const file of seeds) {
      expect(read(file).replace(ofFjord, ''), file).not.toMatch(/['"`]workflows\.[\w$]/);
    }
    // The list and its function are used for `fjord` alone, with the id its own seed answered.
    const code = index.replace(/^\s*(\/\/|\/?\*).*$/gm, '');
    expect(code.match(/FJORD_FEATURES/g)).toHaveLength(3); // the list, the function, the log line
    expect(code.match(/switchOnFjordFeatures/g)).toHaveLength(2); // the function and its one call
    expect(code).toMatch(
      /const \{ tenantId, ownerId \} = await seedCrmTenant\('fjord', \[\]\);\n.*\n\s*try \{\n\s*if \(await switchOnFjordFeatures\(sql, tenantId\)\)/,
    );
  });

  it('gets its keys from the start of the browser suite, after the seed', () => {
    const reset = read('../e2e/reset.mjs');
    const given = /workspaceFeatures\('flows', \[([^\]]*)\]\)/.exec(reset);
    expect([...(given?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual(KEYS);
    expect(given?.index).toBeGreaterThan(reset.indexOf("run('pnpm', ['seed'"));
  });
});
