export { applyPlan } from './apply.ts';
export { detectColumns } from './detect.ts';
export { loadDictionary } from './dictionary.ts';
export { matchHeaders, normalizeHeader, rankTypes } from './headers.ts';
export { loadOrder, planIssues, planSchema } from './plan.ts';
export { proposePlan } from './propose.ts';
export { signatureHash, tableSignature } from './signature.ts';
export { assertTable, type Cell, type SourceBundle, type SourceTable } from './table.ts';
export type {
  AppliedRow,
  ColumnKind,
  ColumnMatch,
  ColumnProfile,
  Dictionary,
  IntakePlan,
  IntakeValue,
  OpenItem,
  OptionRef,
  PlanField,
  PlanIssue,
  PlanIssueCode,
  PlanObject,
  ProposeHints,
  RowIssue,
  TargetField,
  TargetType,
  Transform,
} from './types.ts';
