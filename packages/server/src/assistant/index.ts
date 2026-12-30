// The assistant's way to the client API (docs/design/part-46.md 4.1): find the actions a signed-in
// user may use, draw the card that asks and the sentence that says it, and run one as that user.

// What acts on saved records registers itself when it is loaded (`reactions.ts`). Without these
// imports a process that runs no job would answer that nothing reacts.
import '../inbox/sweep.ts';
import '../invoicing/events.ts';
import '../invoicing/jobs.ts';
import '../invoicing/reaction.ts';
import '../jobs/formula-recompute.ts';
import '../jobs/record-jobs.ts';
import '../jobs/totals-check.ts';
import '../jobs/totals-sync.ts';
import '../jobs/webhooks-fanout.ts';
import '../jobs/workflows-trigger.ts';
import '../purchasing/jobs.ts';
import '../purchasing/reaction.ts';
import '../purchasing/recalc.ts';
import '../schedule/calendars/sync.ts';
import '../schedule/sweep.ts';
import '../webhooks/events.ts';
import '../webhooks/payload.ts';
import '../webhooks/reaction.ts';
import './access.ts';
import './api-keys.ts';

export { type ActionCard, cardOf, IDS_SHOWN, statementOf } from './card.ts';
export {
  type DecideInput,
  decide,
  type PlannedChange,
  permitCovers,
  SAVES_PER_DAY,
  SAVES_PER_TURN,
  savesKey,
  takeCovered,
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
  typedParts,
} from './permit.ts';
export { reactsTo, type SaveEvent } from './reactions.ts';
export { resolveName, resolveNames, resolvePerson } from './resolve.ts';
export type { CardRow, CardValue, Grounds } from './rules/index.ts';
export { type ActionResult, type Approval, forModel, type RunDeps, runAction } from './run.ts';
