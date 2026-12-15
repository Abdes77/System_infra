// The entry `@erp/print/blocks`: the fifteen definitions, their feature key, the form metadata of
// every setting, the settings halves and `registerPrintBlocks`.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { printBlockDefs, registerPrintBlocks } from '../../src/blocks/index.ts';
import { printBlockSettings } from '../../src/blocks/settings/index.ts';
import { createPrintRegistry, PrintDefinitionError } from '../../src/walk.ts';

const TYPES = [
  'print.document',
  'print.text',
  'print.field',
  'print.value',
  'print.fields',
  'print.lines',
  'print.totals',
  'print.image',
  'print.barcode',
  'print.columns',
  'print.divider',
  'print.spacer',
  'print.pageBreak',
  'print.pageNumber',
  'email.document',
];

/** `email.document` is the one block of `print.emails`; every other is `print.templates`. */
const featureOf = (type: string) =>
  type === 'email.document' ? 'print.emails' : 'print.templates';

type JsonSchema = {
  type?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  title?: string;
  'x-label'?: string;
};

/** Every property of the schema, nested objects and array items included, by its key path. */
function properties(schema: JsonSchema, prefix = ''): [string, JsonSchema][] {
  const out: [string, JsonSchema][] = [];
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    out.push([`${prefix}${key}`, prop]);
    out.push(...properties(prop, `${prefix}${key}.`));
    if (prop.items) out.push(...properties(prop.items, `${prefix}${key}.`));
  }
  return out;
}

describe('@erp/print/blocks', () => {
  it('holds exactly the fifteen blocks of design 4.2, each version 1 of its feature', () => {
    expect(printBlockDefs.map((d) => d.type)).toEqual(TYPES);
    expect(TYPES).toHaveLength(15);
    for (const def of printBlockDefs) {
      expect(def.feature, def.type).toBe(featureOf(def.type));
      expect(def.version, def.type).toBe(1);
    }
  });

  it('gives every settings property a title and the x-label of its block', () => {
    let checked = 0;
    for (const def of printBlockDefs) {
      const schema = z.toJSONSchema(def.settings, {
        io: 'input',
        unrepresentable: 'any',
      }) as JsonSchema;
      for (const [key, prop] of properties(schema)) {
        expect(prop['x-label'], `${def.type} ${key}`).toBe(`records:${def.type}.settings.${key}`);
        expect(typeof prop.title, `${def.type} ${key}`).toBe('string');
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('builds each definition on its settings half', () => {
    expect(printBlockSettings.map((s) => s.type)).toEqual(TYPES);
    printBlockDefs.forEach((def, i) => {
      const half = printBlockSettings[i];
      expect(def.settings).toBe(half?.settings);
      expect(def.migrate).toBe(half?.migrate);
      expect(def.slots).toEqual(half?.slots);
      expect(half?.feature).toBe(featureOf(def.type));
    });
  });

  it('migrates version 1 by parsing the settings', () => {
    const half = printBlockSettings.find((s) => s.type === 'print.spacer');
    expect(half?.migrate({ mm: 5 }, 1)).toEqual({ mm: 5 });
    expect(() => half?.migrate({ mm: 0 }, 1)).toThrow();
  });

  it('registers every definition once', () => {
    const registry = createPrintRegistry();
    registerPrintBlocks(registry);
    expect(registry.types()).toEqual(TYPES);
    expect(() => registerPrintBlocks(registry)).toThrow(PrintDefinitionError);
  });
});
