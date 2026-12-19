// `ai.ask` (feature `ai.chat`, SPEC R60): a question about the tenant's records, answered by a model
// that can only read. The tool loop (`runAsk`, its three read tools and its system prompt) lives in
// `../ai/loop.ts` (T13DS02) and is re-exported here; `ai.ask` runs it without the display tools.
//
// Every call counts one `ai_requests` and every turn's token figures (`countModelUsage`) in the
// usage of the request; a tenant past `limits.aiRequests` calls per UTC day (default 200) is
// refused before the model is asked. The day's count lives in the shared `auth.verification`
// counters, so every instance of the server sees it.
import { askModel, type ModelTurn, ModelUnavailableError } from '../adapters/model.ts';
import { runAsk } from '../ai/loop.ts';
import { countModelUsage } from '../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** The loop moved to `../ai/loop.ts`; these names stay importable from here. */
export {
  type AskOutcome,
  LIST_LIMIT,
  MAX_CALLS_PER_STEP,
  MAX_STEPS,
  runAsk,
  SYSTEM_PROMPT,
  TOOLS,
} from '../ai/loop.ts';
/** The daily limit and its counter live in `../ai-limit.ts`, shared with the inbox's AI turn. */
export { countDaily, DEFAULT_DAILY_REQUESTS };

export const ai = {
  ask: impl.ai.ask.handler(async ({ input, context, errors }) => {
    const ctx = tenantContext(context);
    if (input.messages[input.messages.length - 1]?.role !== 'user') {
      throw errors.VALIDATION({ data: { issues: [{ path: 'messages', code: 'last_not_user' }] } });
    }
    const limit = ctx.limits.aiRequests ?? DEFAULT_DAILY_REQUESTS;
    if (!(await countDaily(ctx.tenant.id, limit))) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } });
    }
    // The call is counted whether the model answered or failed; each turn's tokens are counted as
    // the turn returns, so a question that fails half-way keeps the turns it made.
    ctx.usage?.add('ai_requests', 1);
    const spent = { tokens: 0 };
    const count = (turn: ModelTurn) => countModelUsage(ctx.usage, 'chat', turn);
    const outcome = await runAsk(ctx, input.messages, spent, askModel, count).catch(
      (error: unknown) => {
        if (error instanceof ModelUnavailableError) {
          // A declined first ask whose fallback failed returned no turn: its usage is only here,
          // and it is counted like a turn's, so the token metrics stay consistent.
          countModelUsage(ctx.usage, 'chat', error);
          throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
        }
        throw error;
      },
    );
    if (outcome.stopped === 'declined') {
      throw errors.AI_DECLINED({ data: { model: outcome.model } });
    }
    return { answer: outcome.answer, stopped: outcome.stopped, steps: outcome.steps };
  }),
};
