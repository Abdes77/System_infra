// The public names of `@erp/workflow` are the list of design 4.2a (step T08BS07): nothing is
// added by accident and nothing is dropped. The entry holds explicit named lists, never `export *`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.ts';

const source = readFileSync(join(import.meta.dirname, '..', 'src', 'index.ts'), 'utf8');

const TYPES = [
  'LocalizedText',
  'Formula',
  'Template',
  'AuthorText',
  'Trigger',
  'Recipients',
  'Step',
  'WorkflowBody',
  'StepTypeDef',
  'WorkflowIssue',
  'FormulaChecker',
  'ExpectType',
  'ScopeEntry',
  'WorkflowEventDef',
  'WorkflowEventInput',
];
const VALUES = [
  'WORKFLOW_LIMITS',
  'workflowBodySchema',
  'workflowInputSchema',
  'defineStepType',
  'stepTypes',
  'treeIssues',
  'scopeAt',
  'parseTemplate',
  'workflowIssues',
  'workflowRefs',
  'nextStep',
  'nextRunAt',
  'canonicalJson',
  'simulate',
  'workflowFeatureUnits',
  'AI_STEP_LIMITS',
  'aiStepOutputSchema',
  'WORKFLOW_EVENTS',
];

/** The names of the `export { … }` (values) and `export type { … }` (types) lists of the entry. */
function listed(): { values: string[]; types: string[] } {
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const values: string[] = [];
  const types: string[] = [];
  for (const m of code.matchAll(/export\s+(type\s+)?\{([^}]*)\}/g)) {
    const names = (m[2] as string)
      .split(',')
      .map((n) => n.trim())
      .filter((n) => n !== '')
      .map((n) => n.replace(/^type\s+/, ''));
    (m[1] ? types : values).push(...names);
  }
  return { values, types };
}

describe('the entry of @erp/workflow', () => {
  it('exports the 33 names of design 4.2a, 2.33 and part 41', () => {
    const { values, types } = listed();
    expect(VALUES).toHaveLength(18);
    expect(TYPES).toHaveLength(15);
    expect([...values, ...types].sort()).toEqual([...VALUES, ...TYPES].sort());
    expect(types.sort()).toEqual([...TYPES].sort());
    expect(values.sort()).toEqual([...VALUES].sort());
  });

  it('has no export * and no other form of export', () => {
    expect(source).not.toMatch(/export\s*\*/);
    const code = source.replace(/\/\/.*$/gm, '');
    expect(code.match(/\bexport\b/g)?.length).toBe(
      [...code.matchAll(/export\s+(type\s+)?\{[^}]*\}\s+from/g)].length,
    );
  });

  it('has the 18 values at run time and nothing else', () => {
    expect(Object.keys(entry).sort()).toEqual([...VALUES].sort());
  });
});
