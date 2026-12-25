// @erp/records/rollup-plan: the contract of stored totals and the pure code that decides when
// they may answer (docs/design/part-32.md, 4.2). Browser-safe: no `@erp/db`, no Node built-in,
// nothing of the store or of SQL.
export * from './constants.ts';
export {
  constrainedFields,
  fieldTypeIn,
  holds,
  intersect,
  mayBeStored,
  storedTypeIn,
  type TypeOfField,
  toConstraints,
} from './constraints.ts';
export {
  defHash,
  definitionAllowed,
  type MatchInput,
  type MatchResult,
  matchRollup,
  type RollupDefinition,
} from './match.ts';
export { type PlanInput, type PlanResult, planRollups, scopeFieldsOf } from './plan.ts';
export type {
  Advice,
  Constraints,
  ExistingRollup,
  FieldConstraint,
  GroupKey,
  PlannedRollup,
  PlanRole,
  RangeBound,
  RollupDef,
  RollupPlan,
  SetValue,
  TotalsShape,
} from './types.ts';
