// The generic seed against the CRM template (T10DS03): quotes, quote lines and interactions get
// their required values and references, and every type is seeded after the types it requires.
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type ConfigDoc,
  effectiveConfig,
  parseConfigDoc,
  toSchemaView,
} from '../../packages/config/src/index.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { seedOrder, valueFor } from './index.mjs';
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
