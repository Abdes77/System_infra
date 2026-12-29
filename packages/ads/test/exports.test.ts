// @vitest-environment node
// The exact list of names `src/index.ts` gives out. A step that adds a name adds it here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as index from '../src/index.ts';

const VALUES: string[] = [
  'CAPABILITIES',
  'changeKey',
  'checkPlan',
  'fundedUntil',
  'guardChanges',
  'itemAfter',
  'landingUrl',
  'largestBudget',
  'largestDaily',
  'largestMovableDaily',
  'objectMarker',
  'parseLanding',
  'planChanges',
  'planHash',
  'planVersionProblems',
  'spendEffect',
  'watchSpend',
  'worstCase',
];

const TYPES: string[] = [
  'AccountOrigin',
  'AdPlan',
  'AdsPlatform',
  'CampaignKind',
  'Capability',
  'Category',
  'Change',
  'ChangeAction',
  'ChangeBasis',
  'ClickIdName',
  'EditRule',
  'Goal',
  'GuardAccount',
  'GuardInput',
  'GuardItem',
  'GuardReason',
  'GuardVerdict',
  'Landing',
  'LiveObject',
  'PlanAd',
  'PlanAdGroup',
  'PlanCampaign',
  'PlanContext',
  'PlanDiff',
  'PlanLeadForm',
  'PlanMedia',
  'PlanPlace',
  'PlanProblem',
  'PlanProblemCode',
  'PlanTargeting',
  'SpendEffect',
  'SpendRule',
  'TextField',
  'WatchVerdict',
  'WorstCase',
];

const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
  '',
);
const EXPORT_FROM = /export\s+(type\s+)?\{([^}]*)\}\s*from\s*'[^']+';/g;

/** Names of the `export { … } from` statements, split into values and types. */
function exportedNames(): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  for (const [, typeOnly, list] of source.matchAll(EXPORT_FROM)) {
    for (const entry of (list as string).split(',')) {
      const words = entry.trim().split(/\s+/);
      const name = words.at(-1);
      if (!name) continue;
      (typeOnly || words[0] === 'type' ? types : values).push(name);
    }
  }
  return { values: values.sort(), types: types.sort() };
}

describe('exports of @erp/ads', () => {
  it('holds nothing but export-from statements', () => {
    expect(source.replace(EXPORT_FROM, '').trim()).toBe('');
  });

  it('gives out exactly the listed values', () => {
    expect(Object.keys(index).sort()).toEqual([...VALUES].sort());
    expect(exportedNames().values).toEqual([...VALUES].sort());
  });

  it('gives out exactly the listed types', () => {
    expect(exportedNames().types).toEqual([...TYPES].sort());
  });
});
