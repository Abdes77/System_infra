// The assistant's way to the client API (docs/design/part-46.md 4.1): find the actions a signed-in
// user may use, draw the card that asks and the sentence that says it, and run one as that user.
export { type ActionCard, cardOf, IDS_SHOWN, statementOf } from './card.ts';
export {
  type DecideInput,
  decide,
  type PlannedChange,
  permitCovers,
  SAVES_PER_DAY,
  SAVES_PER_TURN,
  savesKey,
} from './decide.ts';
export { type FoundAction, findActions } from './find.ts';
export { type AssistantMode, assistantMode } from './mode.ts';
export {
  type NameResult,
  namesIn,
  PermitAnswer,
  type PermitOptions,
  type PermitSchema,
  type PermitWords,
  readPermit,
} from './permit.ts';
export { resolveName, resolveNames, resolvePerson } from './resolve.ts';
export type { CardRow, CardValue, Grounds } from './rules/index.ts';
export { type ActionResult, type Approval, forModel, type RunDeps, runAction } from './run.ts';
