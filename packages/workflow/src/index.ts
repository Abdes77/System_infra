// @erp/workflow: the workflow format (docs/design/part-08.md 4.2a). Browser-safe; imports no
// workspace package. Explicit named exports only.

export { canonicalJson } from './canonical.ts';
export { workflowIssues } from './issues.ts';
export { WORKFLOW_LIMITS } from './limits.ts';
export type { StepOutcome } from './next.ts';
export { nextStep } from './next.ts';
export { workflowFeatureUnits, workflowRefs } from './refs.ts';
export { defineStepType, stepTypes } from './registry.ts';
export { nextRunAt } from './schedule.ts';
export { workflowBodySchema } from './schema.ts';
export { scopeAt } from './scope.ts';
export type { SimulatedOutcome, Simulation } from './simulate.ts';
export { simulate } from './simulate.ts';
export { parseTemplate } from './template.ts';
export { treeIssues } from './tree.ts';
export type {
  AuthorText,
  ExpectType,
  Formula,
  FormulaChecker,
  LocalizedText,
  Recipients,
  ScopeEntry,
  Step,
  StepTypeDef,
  Template,
  Trigger,
  WorkflowBody,
  WorkflowIssue,
} from './types.ts';
