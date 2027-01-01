// The entry of the set-up functions for track TIMPC (docs/design/part-40-settings.md 4.2): what is
// exported here is what other folders may use.
export { fitsField, roomIn, type WantedField, type WantedOption, wantedField } from './fields.ts';
export { proposeSetup, reviseSetup } from './match.ts';
export { labelKey, type WishKeys, wishKeys } from './names.ts';
export { setupOps } from './ops.ts';
export { parseTemplateHints } from './template.ts';
export type {
  SetupItem,
  SetupNote,
  SetupOps,
  SetupProblem,
  SetupProblemCode,
  StageHint,
  TemplateHints,
  TypeHints,
  Wishes,
  WishField,
  WishOption,
  WishType,
} from './types.ts';
