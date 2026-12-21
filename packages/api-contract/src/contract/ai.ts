// `ai`: the read-only question chat (SPEC R60). `ask`: the server runs the model with three read
// tools over the record store and answers with the final text. With `ai.history` (track T13D,
// docs/design/part-13.md §2.22, §4.3) `converse` answers a question inside a stored conversation
// of the user, with the display tools, as parts.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { answerPartSchema } from '../schemas/ai.ts';

const chat = { feature: 'ai.chat', scope: 'tenant' } as const;
const history = { feature: 'ai.history', scope: 'tenant' } as const;

/** The most messages and characters one call carries. */
export const ASK_MAX_MESSAGES = 40;
export const ASK_MAX_CHARS = 4000;

export const askMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(ASK_MAX_CHARS),
});

export const ai = {
  /**
   * Answers the last (user) message from records the caller may read. `stopped` is `step_limit`
   * when the model used all six steps without a final text (then `answer` is empty). A tenant
   * past its daily limit (`limits.aiRequests`, default 200) gets `VALIDATION` with the issue
   * `{ path: 'aiRequests', code: 'daily_limit' }`.
   */
  ask: procedure({ ...chat, effect: 'spend' })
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
   * `conversation_full`, `daily_limit`; `AI_UNAVAILABLE`. A declined question is stored and
   * answered with `stopped: 'declined'` and no parts.
   */
  converse: procedure({ ...history, effect: 'spend' })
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
};
