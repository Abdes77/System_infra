// `ai`: the read-only question chat (SPEC R60). One procedure: the server runs the model with three
// read tools over the record store and answers with the final text.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const chat = { feature: 'ai.chat', scope: 'tenant' } as const;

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
};
