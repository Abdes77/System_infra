// @vitest-environment node
// The public surface of @erp/automations (design part 44, section 7.1): exactly these 17 values and
// 26 types, each named in an export clause of `src/index.ts`, no other export form, one `"."` entry,
// no dependency and `"sideEffects": false`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as automations from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'STAGES',
  'burstLeast',
  'checkContent',
  'choose',
  'defineAutomation',
  'differences',
  'drawOpen',
  'harm',
  'harmOfTenants',
  'mayAct',
  'nextStep',
  'shouldReturn',
  'splitByChance',
  'splitLeast',
  'stageMost',
  'tenantOrder',
  'tenantsOnNew',
];

const TYPES = [
  'Act',
  'ActAnswer',
  'AutomationDef',
  'AutomationState',
  'Choice',
  'ChooseInput',
  'Content',
  'ContentProblem',
  'FigureDef',
  'FigureFacts',
  'FigureStage',
  'LimitDef',
  'NextStep',
  'PartDef',
  'PartValue',
  'ReturnCause',
  'ReturnFacts',
  'SplitCount',
  'StaffLimits',
  'StageFacts',
  'StageRule',
  'StageTotals',
  'TenantFigure',
  'Total',
  'VersionRow',
  'VersionState',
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

describe('the public surface of @erp/automations', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly the 17 values and the 26 types', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual(VALUES);
    expect(types).toEqual(TYPES);
    expect(values).toHaveLength(17);
    expect(types).toHaveLength(26);
  });

  it('has exactly the 17 values at run time', () => {
    expect(Object.keys(automations).sort()).toEqual(VALUES);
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
    expect(pkg.name).toBe('@erp/automations');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg).not.toHaveProperty('dependencies');
  });

  it('has the four stages of section 5.5 frozen', () => {
    expect(
      automations.STAGES.map((s) => [s.stage, s.share, s.most, s.hours, s.tenantHours]),
    ).toEqual([
      [1, 0.05, 'early', 24, 168],
      [2, 0.15, 500, 72, 72],
      [3, 0.5, null, 168, 168],
      [4, 0.9, null, 336, 336],
    ]);
    expect(Object.isFrozen(automations.STAGES)).toBe(true);
    expect(automations.STAGES.every((s) => Object.isFrozen(s))).toBe(true);
  });
});
