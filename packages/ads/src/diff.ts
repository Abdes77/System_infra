import type { Change } from './change.ts';
import type { PlanProblem } from './plan.ts';

export interface PlanDiff {
  changes: Change[];
  problems: PlanProblem[];
}
