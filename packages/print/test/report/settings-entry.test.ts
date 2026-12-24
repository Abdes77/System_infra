// The settings-only entry `@erp/print/report/settings`: following its relative imports never
// reaches printing code, the writers, `@erp/formula` or `fflate`; every setting has the form label
// of its block; the halves match the definitions of `@erp/print/report`.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportDefs } from '../../src/report/index.ts';
import { reportBlockSettings } from '../../src/report/settings/index.ts';
import { importGraph } from './import-graph.ts';

const here = dirname(fileURLToPath(import.meta.url));

type JsonSchema = {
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

describe('@erp/print/report/settings', () => {
  const { files, packages } = importGraph('report/settings/index.ts');

  it('reaches only settings files', () => {
    for (const name of ['table', 'pivot', 'chart', 'compare', 'list', 'params', 'export']) {
      expect(files).toContain(`report/settings/${name}.ts`);
    }
    expect(files).toContain('report/settings/common.ts');
    for (const f of files) {
      expect(f, f).toMatch(/^(report|blocks)\/settings\//);
      expect(f).not.toMatch(/^(html|svg)\//);
      expect(f).not.toMatch(/(^|\/)(xlsx|walk|email|format|model)\.ts$/);
    }
  });

  it('imports no writer, formula engine or zip package', () => {
    for (const p of packages) {
      expect(p).not.toMatch(/^@erp\/print\/(html|svg|xlsx|email)/);
      expect(p).not.toMatch(/^@erp\/formula/);
      expect(['qrcode-generator', 'fflate']).not.toContain(p);
    }
    expect(packages).toEqual(['@erp/config', 'zod']);
  });

  it('is the export "./report/settings" of the package, beside "./report"', () => {
    const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf8')) as {
      exports: Record<string, string>;
    };
    expect(pkg.exports['./report/settings']).toBe('./src/report/settings/index.ts');
    expect(pkg.exports['./report']).toBe('./src/report/index.ts');
  });

  it('gives every settings property a title and the x-label of its block', () => {
    let checked = 0;
    for (const half of reportBlockSettings) {
      const schema = z.toJSONSchema(half.settings, {
        io: 'input',
        unrepresentable: 'any',
      }) as JsonSchema;
      for (const [key, prop] of properties(schema)) {
        expect(prop['x-label'], `${half.type} ${key}`).toBe(`records:${half.type}.settings.${key}`);
        expect(typeof prop.title, `${half.type} ${key}`).toBe('string');
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('is the settings half of each report definition, version 1', () => {
    expect(reportBlockSettings.map((s) => s.type)).toEqual(reportDefs.map((d) => d.type));
    reportDefs.forEach((def, i) => {
      const half = reportBlockSettings[i];
      expect(def.settings).toBe(half?.settings);
      expect(def.migrate).toBe(half?.migrate);
      expect(def.feature).toBe(half?.feature);
      expect(half?.version).toBe(1);
    });
  });
});
