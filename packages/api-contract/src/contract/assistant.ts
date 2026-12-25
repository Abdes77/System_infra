// `assistant`: the turns with the assistant (docs/design/part-46.md 4.2, track TAS1) and the user's
// own switch of it (section 3, track TAS8).
//
// A turn is one message and its answer; its id is made by the caller, and only its own user reaches
// it. All four procedures answer the turn as it is then (`assistantTurnSchema`). One call works for at
// most half a minute; while the state is `working` the caller calls `continue`, after `retryAfterMs`
// when there is one. All four refuse `VALIDATION` with the issue `{ path: '', code }` for a support
// session (`support_session`) and a preview (`preview`), and `NOT_FOUND`, always the same, for an id
// that is not the caller's.
//
// The settings: always the caller's own row: no input names a user. A support session and a preview are
// refused `FORBIDDEN` on `settingsSet`: nobody switches another person's asking off.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  assistantSendSchema,
  assistantTurnIdSchema,
  assistantTurnSchema,
} from '../schemas/assistant.ts';

const own = { feature: 'assistant.core', scope: 'tenant' } as const;

export const assistantSettingsSchema = z.object({
  /**
   * The assistant asks before it saves something; `true` while the user never set it, and always
   * without the feature `assistant.autosave`: `false` is then refused `FORBIDDEN`.
   */
  askBeforeSaving: z.boolean(),
  /** The assistant speaks its answers; `false` while the user never set it. */
  speakAnswers: z.boolean(),
});

export const assistant = {
  /**
   * Starts a turn and works on it. The same `turnId` again answers the turn that is there, and is
   * neither run nor counted. `working` with `retryAfterMs` also when three turns of the user are being
   * worked on: this one is stored and waits for `continue`. Refusals, before anything is stored or
   * counted: `VALIDATION` with a code of `TURN_REFUSALS`: `feature_off` (no `ai.chat`, `ai.history` or
   * `ai.actions`), `assistant_off` (switched off for everyone), `empty` (`text`),
   * `conversation_closed` and `conversation_full` (`conversationId`); `invalid` at `text` for
   * characters that cannot be stored; `NOT_FOUND` for a turn, conversation or file that is not the
   * caller's; `CONFLICT` `files_not_configured` for files without an object store.
   * `QUOTA_EXCEEDED` as for `ai.ask`. `AI_UNAVAILABLE`: the provider is down; the turn stays
   * `working`.
   */
  send: procedure({ ...own, effect: 'spend', quota: 'ai.tokens_month' })
    .input(assistantSendSchema)
    .output(assistantTurnSchema),
  /**
   * Works on a turn that is `working`; of two at once one does, the other is told how long to wait.
   * When the assistant was switched off meanwhile it ends the turn (`stopped`, `assistant_off`) with
   * what was saved, and is not refused. `QUOTA_EXCEEDED` and `AI_UNAVAILABLE` as for `send`.
   */
  continue: procedure({ ...own, effect: 'spend', quota: 'ai.tokens_month' })
    .input(assistantTurnIdSchema)
    .output(assistantTurnSchema),
  /** The turn as it is; nothing is started. */
  turn: procedure({ ...own, effect: 'read' })
    .input(assistantTurnIdSchema)
    .output(assistantTurnSchema),
  /** Ends the turn now, whoever works on it, and tells what was saved; an ended one stays as it is. */
  cancel: procedure({ ...own, effect: 'change' })
    .input(assistantTurnIdSchema)
    .output(assistantTurnSchema),
  /** The caller's settings; the defaults without a row. */
  settingsGet: procedure({ ...own, effect: 'read' }).output(assistantSettingsSchema),
  /** Changes the members given (at least one), keeps the other; answers the settings after it. */
  settingsSet: procedure({ ...own, effect: 'change' })
    .input(
      z
        .strictObject(assistantSettingsSchema.partial().shape)
        .refine((input) => Object.values(input).some((value) => value !== undefined), {
          message: 'required',
        }),
    )
    .output(assistantSettingsSchema),
};
