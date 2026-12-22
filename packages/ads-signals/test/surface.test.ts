// @vitest-environment node
// The public surface of @erp/ads-signals (spec Q41.202): exactly these 10 values and 11 types, each
// named in an export clause of `src/index.ts`, no other export form, one `"."` entry, no dependency
// and `"sideEffects": false`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as adsSignals from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'DEFAULTS',
  'anomaly',
  'compareRates',
  'fatigue',
  'pacing',
  'rates',
  'smoothedRate',
  'splitBudget',
  'totals',
  'waste',
];

const TYPES = [
  'DayPoint',
  'Metric',
  'Pacing',
  'PacingInput',
  'Rates',
  'Series',
  'SplitItem',
  'Totals',
  'Trial',
  'Verdict',
  'WasteInput',
];

/** `source` without its comments. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

const CLAUSE = /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*'[^']*'\s*;/g;

/** The names in the export clauses of `source`; a `type` before the clause or the name makes a type. */
function exportedNames(source: string): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  for (const [, type, names = ''] of withoutComments(source).matchAll(CLAUSE)) {
    for (const entry of names.split(',').map((name) => name.trim())) {
      if (entry === '') continue;
      const name = entry.replace(/^type\s+/, '').replace(/^.*\sas\s+/, '');
      (type || entry.startsWith('type ') ? types : values).push(name);
    }
  }
  return { values: values.sort(), types: types.sort() };
}

/** What is left of `source` without comments and `export { … } from` clauses. */
const besideClauses = (source: string): string =>
  withoutComments(source).replace(CLAUSE, '').trim();

describe('the public surface of @erp/ads-signals', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly the 10 values and the 11 types', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual(VALUES);
    expect(types).toEqual(TYPES);
    expect(values).toHaveLength(10);
    expect(types).toHaveLength(11);
  });

  it('has exactly the 10 values at run time', () => {
    expect(Object.keys(adsSignals).sort()).toEqual(VALUES);
  });

  it('holds nothing but named export clauses', () => {
    expect(besideClauses(source)).toBe('');
  });

  it('the reader tells the forms apart', () => {
    expect(exportedNames("export { a, type B, c as d } from './x.ts';")).toEqual({
      values: ['a', 'd'],
      types: ['B'],
    });
    expect(exportedNames("export type { E, F } from './x.ts';").types).toEqual(['E', 'F']);
    expect(exportedNames("// export { hidden } from './x.ts';").values).toEqual([]);
    for (const other of [
      "export * from './x.ts';",
      "export * as x from './x.ts';",
      'export const a = 1;',
      'export function a() {}',
      'export type A = string;',
      'export interface A {}',
      'export default 1;',
      "import './x.ts';",
    ]) {
      expect(besideClauses(`export { b } from './b.ts';\n${other}`)).toBe(other);
    }
  });

  it('has one "." entry, no dependency and "sideEffects": false', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('@erp/ads-signals');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg).not.toHaveProperty('dependencies');
  });
});
