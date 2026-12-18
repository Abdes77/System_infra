// The settings-only entry `@erp/print/report/settings`: following its relative imports never
// reaches printing code, the writers, `@erp/formula` or `fflate`; every setting has the form label
// of its block; the halves match the definitions of `@erp/print/report`.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportDefs } from '../../src/report/index.ts';
import { reportBlockSettings } from '../../src/report/settings/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../src');
const entry = resolve(src, 'report/settings/index.ts');

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every file reached from `start` through relative imports, and every package specifier. */
function graph(start: string): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of [...text.matchAll(IMPORT), ...text.matchAll(DYNAMIC)]) {
      const spec = m[1] as string;
      if (spec.startsWith('.')) queue.push(resolve(dirname(file), spec));
      else packages.add(spec);
    }
  }
  return {
    files: [...files].map((f) => relative(src, f).replaceAll('\\', '/')).sort(),
    packages: [...packages].sort(),
  };
}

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
  const { files, packages } = graph(entry);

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
