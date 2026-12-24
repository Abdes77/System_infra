// @erp/posts is pure: relative imports only, each naming its file with the `.ts` extension, no clock,
// no chance, no process (test/pure.test.ts). Every public name is here, one clause per file, never as a
// star export. The pretended networks are two entries of their own (`./stand-in`, `./stand-in/contract`):
// they are never handed on here, so no page loads them.
export { checkPost } from './check.ts';
export {
  type AccountFacts,
  type CheckChannel,
  type CheckContext,
  type CheckedAsk,
  type CheckedClaim,
  type FitParts,
  type FitResult,
  type IssuePlace,
  type MediaFacts,
  POST_ISSUE_CODES,
  type PostChannel,
  type PostClaim,
  type PostDoc,
  type PostIssue,
  type PostIssueCode,
  type Shape,
  type ShapeProblem,
  type ShapeWishes,
} from './doc.ts';
export { partsOf, shapesFor } from './files.ts';
export { checkPostKind, POST_KINDS } from './kinds.ts';
export { NO_ACCOUNT_FACTS, NOTHING_PREPARED, OUR_LIMITS } from './limits.ts';
export type { PlanDoc, PlanEntry } from './plan.ts';
export { rulesOf } from './rules/index.ts';
export {
  type AskType,
  type ByForm,
  type ChannelRules,
  type CountWay,
  FIGURE_KEYS,
  type FigureKey,
  type KindIssue,
  type LanguageMap,
  type LinkWay,
  type MediaKind,
  NETWORKS,
  type Network,
  type OnceWay,
  type PartRules,
  type PictureRules,
  type PostAsk,
  type PostChoice,
  type PostForm,
  type PostKind,
  type RuleSource,
  type VideoRules,
} from './rules.ts';
export { slotRoom, slotsBetween } from './slots.ts';
export {
  POST_STATES,
  type PostState,
  TARGET_MOVES,
  TARGET_STATES,
  type TargetMove,
  type TargetState,
} from './states.ts';
export { NEEDS_YES_HOURS, needsYesMark, nextTarget, postState } from './target.ts';
export { countText, fitText, formOf, normalText } from './text.ts';
export type {
  CommentNotice,
  CommentWire,
  FigureRow,
  FoundAccount,
  FoundComment,
  LookAnswer,
  LookPost,
  MediaPart,
  PostWire,
  Prepared,
  PublishAnswer,
  SendMedia,
  SendPlan,
  WireAccount,
  WireAnswer,
  WireError,
  WireErrorClass,
  WirePage,
  WireRequest,
  WireResponse,
  WireSecretName,
  WireWait,
} from './wire.ts';
