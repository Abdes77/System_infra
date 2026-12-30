export { applyPlan } from './apply.ts';
export { detectColumns } from './detect.ts';
export { loadDictionary } from './dictionary.ts';
export { matchHeaders, normalizeHeader, rankTypes } from './headers.ts';
export { loadOrder, planIssues, planSchema } from './plan.ts';
export type { Profile, ProfileTable } from './profile.ts';
export { profileSchema } from './profile.ts';
export type { ProfileMatch } from './profile-match.ts';
export { matchProfile } from './profile-match.ts';
export { planFromProfile } from './profile-plan.ts';
export type { FieldAnswers, FieldAsk, FieldCannot, FieldProposal } from './propose.ts';
export { newFieldKey, proposeField, proposePlan } from './propose.ts';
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
