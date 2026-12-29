// The generic seed against the CRM template (T10DS03): quotes, quote lines and interactions get
// their required values and references, and every type is seeded after the types it requires. The
// types acme's inbox demo makes (TUI17S17a) get no generic record, every other type its ten. Types on a
// registered typed table are not filled (T18LS06).
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type ConfigDoc,
  effectiveConfig,
  parseConfigDoc,
  toSchemaView,
} from '../../packages/config/src/index.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { typedTable } from '../../packages/records/src/model/index.ts';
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

const ALLOW = { allow: true };
const OPEN = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, hidden: [], readonly: [] };
/** The keys of the types the seed fills for a user with the policy, sorted. */
const seededKeys = (policy: unknown, types: unknown[] = schema.types): string[] =>
  seededTypes(types as never, policy as never)
    .map((t: { key: string }) => t.key)
    .sort();

describe('the types the generic seed fills', () => {
  const json = schema.types.filter((t) => t.storage === 'json').map((t) => t.key);

  it('every type but those on a registered typed table, for a user who may do everything', () => {
    const left = schema.types.filter((t) => t.storage === 'table');
    expect(left.map((t) => t.key).sort()).toEqual([
      'ledger_account',
      'ledger_entry',
      'ledger_line',
    ]);
    for (const t of left) expect(typedTable(t.table ?? ''), t.key).not.toBeNull();
    expect(seededKeys({ types: {}, all: OPEN })).toEqual([...json].sort());
  });

  it('decides by the registry, not by the key of the type', () => {
    const renamed = schema.types.map((t) => ({ ...t, key: `other_${t.key}` }));
    expect(seededKeys({ types: {}, all: OPEN }, renamed)).toEqual(
      json.map((key) => `other_${key}`).sort(),
    );
    const plain = { id: 'a', key: 'ledger_entry', storage: 'json', fields: [] };
    expect(seededKeys({ types: {}, all: OPEN }, [plain])).toEqual(['ledger_entry']);
  });

  it('for the template admin: every type of before the ledger, none that no role reaches yet', () => {
    const admin = layer.doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
    if (admin?.kind !== 'role') throw new Error('crm has no role admin');
    const rules = admin.body.rules as Record<string, unknown>;
    const reached = schema.types.filter((t) => Object.hasOwn(rules, t.id)).map((t) => t.key);
    expect(reached).toEqual(
      expect.arrayContaining([
        ...['company', 'contact', 'deal', 'inbox_conversation', 'inbox_message', 'interaction'],
        ...['lead', 'note', 'quote', 'quote_line', 'schedule_booking', 'task'],
      ]),
    );
    expect(seededKeys({ types: rules })).toEqual(
      reached.filter((key) => json.includes(key)).sort(),
    );
  });

  it('leaves out a type the user may read and not create, or create and not read', () => {
    const deal = typeOf('deal').id;
    const no = { allow: false };
    expect(seededKeys({ types: { [deal]: OPEN } })).toEqual(['deal']);
    expect(seededKeys({ types: { [deal]: { ...OPEN, create: no } } })).toEqual([]);
    expect(seededKeys({ types: { [deal]: { ...OPEN, read: no } } })).toEqual([]);
  });
});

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
