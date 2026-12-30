// `ai`: the read-only question chat (SPEC R60). `ask`: the server runs the model with three read
// tools over the record store and answers with the final text. With `ai.history` (track T13D,
// docs/design/part-13.md §2.22, §4.3) `converse` answers a question inside a stored conversation
// of the user, with the display tools, as parts. With `ai.actions` (track T13B, §4.5)
// `actionConfirm` and `actionDismiss` decide a change that an answer of `converse` proposed.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { answerPartSchema } from '../schemas/ai.ts';

const chat = { feature: 'ai.chat', scope: 'tenant' } as const;
const history = { feature: 'ai.history', scope: 'tenant' } as const;
const actions = { feature: 'ai.actions', scope: 'tenant' } as const;

/** The most messages and characters one call carries. */
export const ASK_MAX_MESSAGES = 40;
export const ASK_MAX_CHARS = 4000;
/** The most conversations one page of `conversationList` carries. */
export const CONVERSATION_LIST_MAX = 50;

export const askMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(ASK_MAX_CHARS),
});

export const ai = {
  /**
   * Answers the last (user) message from records the caller may read. `stopped` is `step_limit`
   * when the model used all six steps without a final text, the time of the call is used or the
   * question needs more data than the model takes (then `answer` is empty). A tenant
   * past its daily limit (`limits.aiRequests`, default 200) gets `VALIDATION` with the issue
   * `{ path: 'aiRequests', code: 'daily_limit' }`. A tenant whose AI tokens of the month reached
   * its quota `ai.tokens_month` gets `QUOTA_EXCEEDED` (when limits are enforced).
   */
  ask: procedure({ ...chat, effect: 'spend', quota: 'ai.tokens_month' })
    .input(z.object({ messages: z.array(askMessageSchema).min(1).max(ASK_MAX_MESSAGES) }))
    .output(
      z.object({
        answer: z.string(),
        stopped: z.enum(['done', 'step_limit']),
        steps: z.number().int(),
      }),
    ),

  /**
   * Answers a question inside a stored conversation of the caller (`conversationId: null` starts
   * one; `title` is the first question, at most 120 characters). The model is paid as for `ask`
   * (the daily limit and the usage counts), so the effect is `spend`. A `messageId` the caller
   * already asked answers the stored answer again without asking the model. Refusals: `NOT_FOUND`
   * (no conversation, or message, of this user with that id); `VALIDATION` with the codes
   * `feature_off` (no `ai.chat`), `support_session`, `preview`, `conversation_closed`,
   * `conversation_full`, `daily_limit`; `AI_UNAVAILABLE`; `QUOTA_EXCEEDED` as for `ask`. A declined question is stored and
   * answered with `stopped: 'declined'` and no parts. A question without a final text after six
   * model turns, when the time of the call is used or when it needs more data than the model takes,
   * is stored and answered with
   * `stopped: 'step_limit'` and no parts.
   */
  converse: procedure({ ...history, effect: 'spend', quota: 'ai.tokens_month' })
    .input(
      z.object({
        conversationId: z.uuid().nullable(),
        messageId: z.uuid(),
        text: z.string().min(1).max(ASK_MAX_CHARS),
      }),
    )
    .output(
      z.object({
        conversationId: z.uuid(),
        title: z.string(),
        message: z.object({
          seq: z.number().int(),
          parts: z.array(answerPartSchema),
          stopped: z.enum(['done', 'step_limit', 'declined']),
          createdAt: z.string(),
        }),
      }),
    ),
  /**
   * The caller's own stored conversations, newest first by `updatedAt`, page by page (`limit`
   * 1 to 50, default 20; `nextCursor` is null on the last page). `closed` is as stored: a
   * conversation whose access changed is closed at `conversationGet` and `converse`. Refusals:
   * `VALIDATION` `invalid_cursor` (a cursor this procedure did not give), `feature_off`,
   * `support_session`, `preview`.
   */
  conversationList: procedure({ ...history, effect: 'read' })
    .input(
      z.object({
        cursor: z.string().min(1).max(512).optional(),
        limit: z.number().int().min(1).max(CONVERSATION_LIST_MAX).optional(),
      }),
    )
    .output(
      z.object({
        items: z.array(
          z.object({ id: z.uuid(), title: z.string(), updatedAt: z.string(), closed: z.boolean() }),
        ),
        nextCursor: z.string().nullable(),
      }),
    ),

  /**
   * One of the caller's stored conversations with its messages in `seq` order. When the caller's
   * access digest (roles and effective policy) differs from the one stored with it, the
   * conversation is closed for good: `closed: true`, `closedReason: 'access_changed'` and no
   * messages. An answer whose records do not all come back from the caller's store (or that drew
   * on more than 200) is `withheld`, with no parts; questions are returned as stored, `stopped`
   * null. The one exception is what the assistant (a turn, `assistant.send`) saved: its proposals
   * that are `confirmed`, `running` or `unknown` are parts of a withheld answer too, each with
   * `proposalId`, `action`, `state`, `expiresAt` and, only while the caller may read them, `typeId`
   * and the `recordId` of a confirmed one; never a value, a name or an open proposal. A closed
   * conversation has only such answers in `messages`, with `withheld: true`. Refusals: `NOT_FOUND`
   * (another user's conversation or an unknown id); `VALIDATION` as for `conversationList`, before
   * anything is read or closed.
   */
  conversationGet: procedure({ ...history, effect: 'read' })
    .input(z.object({ id: z.uuid() }))
    .output(
      z.object({
        id: z.uuid(),
        title: z.string(),
        closed: z.boolean(),
        closedReason: z.enum(['access_changed']).nullable(),
        messages: z.array(
          z.object({
            seq: z.number().int(),
            role: z.enum(['user', 'assistant']),
            parts: z.array(answerPartSchema),
            stopped: z.enum(['done', 'step_limit', 'declined']).nullable(),
            withheld: z.boolean(),
            createdAt: z.string(),
          }),
        ),
      }),
    ),

  /**
   * Deletes one of the caller's conversations with its messages. `NOT_FOUND` for another user's
   * conversation or an unknown id; `VALIDATION` as for `conversationList`.
   */
  conversationRemove: procedure({ ...history, effect: 'change' })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ ok: z.literal(true) })),

  /**
   * Performs the caller's proposal once, with the caller's own rights, exactly as it was shown.
   * Sent again (also after its hour) it answers the same and performs nothing more. `typeId`,
   * `recordId` and `version`: the record it wrote; `runId`: the run it started; only `state` for a
   * proposal of the kind `action`, whatever it was, and when the conversation is no longer open to
   * the caller. `cardHash`: the one of the proposal's card as the person saw it. A proposal with a
   * card is not confirmed without it. Refusals:
   * - `NOT_FOUND`: no proposal of this user with that id (another user's, an unknown one);
   * - `VALIDATION` with the issue `{ path: 'proposalId', code }`: `feature_off` (no `ai.chat` or
   *   `ai.history`), `support_session`, `preview`, `conversation_closed` (the caller's access
   *   changed), `answer_withheld` (a record the answer drew on is out of reach), `not_open`
   *   (dismissed, or failed before; of an `action` also when nobody can say any more whether it was
   *   done), `expired` (after 60 minutes, or its card cannot be shown to the caller any more);
   * - the same issue for a proposal with a card, which stays as it is: `card_changed` (`cardHash` is
   *   missing or is not the one of the card now: read the answer again for the new card and hash),
   *   `confirm_first` (a proposal it depends on is not confirmed yet), `assistant_off` (the platform
   *   has stopped the assistant, or its saves, for everyone), `feature_off` (the workspace no longer
   *   has `assistant.core`), `running` (another call is saving it);
   * - `TENANT_READ_ONLY`: the workspace is read-only until its overdue payment is made;
   * - `QUOTA_EXCEEDED` `{ key, used, limit }`: no room for a new record; the proposal stays open.
   * Refused by the record store, after which the proposal has failed and is `not_open`:
   * - `FORBIDDEN`: the caller may not make the change, or the record or its type is gone;
   * - `CONFLICT` `{ current, fields? }`: someone else changed the record meanwhile;
   * - `VALIDATION` with the store's issues: a value is not, or no longer, valid (an issue at a
   *   field hidden from the caller is told as `{ path: 'values', code: 'invalid' }`).
   * Refused by the start of a workflow, after which the proposal has failed too:
   * - `FORBIDDEN`: the caller may not start it, or it, its record or its feature is gone or off;
   * - `VALIDATION` `{ path: 'proposalId', code: 'limit_runs' }`: the month's runs are used up;
   * - `CONFLICT` `{ reason: 'command_used' }`: another person used the command id.
   * Refused by the procedure of an `action`, after which the proposal has failed, or is `unknown` when
   * it had been begun before:
   * - `FORBIDDEN`, `QUOTA_EXCEEDED` and `TENANT_READ_ONLY` as above, `VALIDATION` with the issues of
   *   the procedure;
   * - `VALIDATION` `{ path: 'proposalId', code }`: `conflict` (someone else changed what it changes),
   *   `quota` (no seat left), `invalid` (refused for any other reason).
   */
  actionConfirm: procedure({ ...actions, effect: 'change' })
    .input(z.object({ proposalId: z.uuid(), cardHash: z.string().max(64).optional() }))
    .output(
      z.object({
        state: z.literal('confirmed'),
        typeId: z.uuid().optional(),
        recordId: z.uuid().optional(),
        version: z.number().int().optional(),
        runId: z.uuid().optional(),
      }),
    ),

  /**
   * Turns the caller's proposal down; one that is dismissed already answers the same. Refusals:
   * `NOT_FOUND`, `TENANT_READ_ONLY` and `VALIDATION` with the issue at `proposalId` as for
   * `actionConfirm`; `not_open` also for one that is confirmed or whose Confirm was pressed. It is
   * answered while the platform has stopped the assistant too.
   */
  actionDismiss: procedure({ ...actions, effect: 'change' })
    .input(z.object({ proposalId: z.uuid() }))
    .output(z.object({ state: z.literal('dismissed') })),
};
