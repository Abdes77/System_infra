// `STAGES` is complete; `nextStep` and `stageMost` are not built: TSI0S06 writes their bodies.
import type { FigureDef, NextStep, StageFacts, StageRule } from './contract.ts';
import { notBuilt } from './not-built.ts';

export function nextStep(facts: StageFacts): NextStep {
  return notBuilt('TSI0S06');
}

/** The most units of stage 1, 360 for a grade (closed earlier by pairs); null: the trial cannot begin. Not used for tenants as units. */
export function stageMost(
  early: FigureDef,
  before: { mean: number; notZero: number },
): number | null {
  return notBuilt('TSI0S06');
}

const rules: StageRule[] = [
  { stage: 1, share: 0.05, most: 'early', hours: 24, tenantHours: 168 },
  { stage: 2, share: 0.15, most: 500, hours: 72, tenantHours: 72 },
  { stage: 3, share: 0.5, most: null, hours: 168, tenantHours: 168 },
  { stage: 4, share: 0.9, most: null, hours: 336, tenantHours: 336 },
];

/** Section 5.5. */
export const STAGES: readonly StageRule[] = Object.freeze(rules.map((rule) => Object.freeze(rule)));
