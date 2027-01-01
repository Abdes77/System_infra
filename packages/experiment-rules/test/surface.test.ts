// @vitest-environment node
// The public surface of @erp/experiment-rules: exactly the types and values listed here, each named in an export
// clause of `src/index.ts`. Other tracks are written against these names.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as experimentRules from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'ENGINE_LIMITS',
  'applyRefusal',
  'checkFacts',
  'chooseVersion',
  'engineLimitsHold',
  'forecast',
  'heldTo',
  'leadOf',
  'leftToStaff',
  'mayFinish',
  'limitsComplete',
  'missingCodes',
  'modeInForce',
  'nextMove',
  'recheckEffect',
  'refusalsToJudge',
  'splitIsBroken',
  'touchEffect',
  'valueFaults',
  'verdictOf',
  'verdictOfRates',
  'withEngineValues',
];

const TYPES = [
  'FactValue',
  'Facts',
  'ForecastInput',
  'GoalRules',
  'GuardAnswer',
  'GuardInput',
  'Key',
  'Lead',
  'LimitAnswer',
  'LimitSpec',
  'Mode',
  'Move',
  'MoveInput',
  'Origin',
  'StaffLimits',
  'StageTotals',
  'Total',
  'Verdict',
  'VerdictInput',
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

describe('the public surface of @erp/experiment-rules', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly the listed values and types', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual([...VALUES].sort());
    expect(types).toEqual([...TYPES].sort());
  });

  it('has exactly the listed values at run time', () => {
    expect(Object.keys(experimentRules).sort()).toEqual([...VALUES].sort());
  });

  it('holds nothing but named export clauses', () => {
    expect(besideClauses(source)).toBe('');
  });

  it('refuses any other export form', () => {
    for (const other of [
      "export * from './x.ts';",
      "export * as x from './x.ts';",
      'export const a = 1;',
      'export interface A {}',
      'export default 1;',
    ]) {
      expect(besideClauses(`export { b } from './b.ts';\n${other}`)).toBe(other);
    }
  });

  it('has one "." entry, one dependency and "sideEffects": false', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('@erp/experiment-rules');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.dependencies).toEqual({ '@erp/ads-signals': 'workspace:*' });
  });
});
