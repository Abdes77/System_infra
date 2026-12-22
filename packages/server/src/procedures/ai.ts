// `ai.ask` (feature `ai.chat`, SPEC R60): a question about the tenant's records, answered by a model
// that can only read. The tool loop (`runAsk`, its three read tools and its system prompt) lives in
// `../ai/loop.ts` (T13DS02) and is re-exported here; `ai.ask` runs it without the display tools.
//
// Every call counts one `ai_requests` and every turn's token figures (`countModelUsage`) in the
// usage of the request; a tenant past `limits.aiRequests` calls per UTC day (default 200) is
// refused before the model is asked. The day's count lives in the shared `auth.verification`
// counters, so every instance of the server sees it.
//
// `ai.converse` (feature `ai.history`, track T13D, docs/design/part-13.md §2.22 to §2.26, §4.3):
// the same loop with the display tools, inside a conversation the user's questions and answers are
// stored in (`../ai/conversations.ts`). It is counted and limited as `ai.ask`. The checks and the
// history are read before the model is asked, the question and its answer written after it in
// one `commitChange`, so no transaction is open while the model runs. A support session or a
// preview never stores (refused); a message id already asked is answered from what is stored.
import { ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { askModel, type ModelTurn, ModelUnavailableError } from '../adapters/model.ts';
import { accessDigest } from '../ai/access.ts';
import {
  appendExchange,
  type ConverseAnswer,
  createConversation,
  type Exchange,
  findAsked,
  findConversation,
  groundsWithHistory,
  type HistoryMessage,
  listConversations,
  readHistory,
  removeConversation,
} from '../ai/conversations.ts';
import { conversationDaysOf, MAX_CONVERSATION_MESSAGES } from '../ai/history.ts';
import { runAsk } from '../ai/loop.ts';
import { answerPartsOf } from '../ai/parts.ts';
import { countModelUsage } from '../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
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

/** The messages of a conversation the model is given: their texts in `seq` order, none empty. */
const modelHistory = (history: readonly HistoryMessage[]) =>
  history.filter((m) => m.text !== '').map((m) => ({ role: m.role, content: m.text }));

/** A write that failed on a message id already stored (`tenant.ai_messages` is unique on it). */
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** Writes the question and its answer: a new conversation, or the next exchange of one. */
function storeExchange(
  ctx: TenantContext,
  conversationId: string | null,
  exchange: Exchange,
): Promise<ConverseAnswer> {
  const actor = { ...ctx.actor, userId: ctx.user.id };
  if (conversationId !== null) return appendExchange(ctx.db, actor, conversationId, exchange);
  return createConversation(ctx.db, actor, {
    ...exchange,
    accessDigest: accessDigest(ctx.config.heldRoleIds, ctx.policy),
  });
}

/**
 * The refusals both conversation procedures give before anything is read, as `ai.converse` does:
 * no `ai.chat`, a support session, a preview request.
 */
function refuseUnlessOwn(ctx: TenantContext, refuse: (path: string, code: string) => Error): void {
  if (!ctx.features.includes('ai.chat')) throw refuse('', 'feature_off');
  if (ctx.session.supportStaffId) throw refuse('', 'support_session');
  if (previewAsked(ctx.headers)) throw refuse('', 'preview');
}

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

  converse: impl.ai.converse.handler(async ({ input, context, errors }) => {
    const ctx = tenantContext(context);
    const refuse = (path: string, code: string) =>
      errors.VALIDATION({ data: { issues: [{ path, code }] } });
    if (!ctx.features.includes('ai.chat')) throw refuse('', 'feature_off');
    if (ctx.session.supportStaffId) throw refuse('', 'support_session');
    if (previewAsked(ctx.headers)) throw refuse('', 'preview');

    // The conversation named must be one of this user in this tenant.
    const conversation =
      input.conversationId === null
        ? null
        : await findConversation(ctx.db, ctx.user.id, input.conversationId);
    if (input.conversationId !== null && !conversation) throw errors.NOT_FOUND();

    // A question already asked (a retry): its stored answer, without the model and uncounted.
    const replay = async (): Promise<ConverseAnswer | null> => {
      const asked = await findAsked(ctx.db, ctx.user.id, input.messageId);
      if (!asked) return null;
      if (!asked.mine) throw errors.NOT_FOUND();
      if (input.conversationId !== null && asked.answer.conversationId !== input.conversationId) {
        throw errors.NOT_FOUND();
      }
      return asked.answer;
    };
    const stored = await replay();
    if (stored) return stored;

    if (conversation?.closed) throw refuse('conversationId', 'conversation_closed');
    if (conversation && conversation.messageCount + 2 > MAX_CONVERSATION_MESSAGES) {
      throw refuse('conversationId', 'conversation_full');
    }
    const limit = ctx.limits.aiRequests ?? DEFAULT_DAILY_REQUESTS;
    if (!(await countDaily(ctx.tenant.id, limit))) throw refuse('aiRequests', 'daily_limit');

    const history = conversation ? await readHistory(ctx.db, conversation.id) : [];
    ctx.usage?.add('ai_requests', 1);
    const spent = { tokens: 0 };
    const count = (turn: ModelTurn) => countModelUsage(ctx.usage, 'chat', turn);
    const outcome = await runAsk(
      ctx,
      [...modelHistory(history), { role: 'user', content: input.text }],
      spent,
      askModel,
      count,
      { display: true },
    ).catch((error: unknown) => {
      if (error instanceof ModelUnavailableError) {
        countModelUsage(ctx.usage, 'chat', error);
        throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
      }
      throw error;
    });

    const grounds = groundsWithHistory(
      { grounds: outcome.grounds, overflow: outcome.groundsOverflow },
      history,
    );
    const exchange: Exchange = {
      messageId: input.messageId,
      text: input.text,
      answer: {
        parts: answerPartsOf(outcome),
        stopped: outcome.stopped,
        grounds: grounds.grounds,
        groundsOverflow: grounds.overflow,
        model: outcome.model,
        tokens: outcome.tokens,
      },
      keepDays: conversationDaysOf(ctx.limits),
    };
    try {
      return await storeExchange(ctx, conversation?.id ?? null, exchange);
    } catch (error) {
      // The same question written meanwhile (a retry that ran at the same time): its answer.
      if (isUniqueViolation(error)) {
        const again = await replay();
        if (again) return again;
      }
      if (error instanceof NotFoundError) throw errors.NOT_FOUND();
      if (error instanceof ValidationError) {
        const [issue] = error.issues;
        if (issue) throw refuse(issue.path, issue.code);
      }
      throw error;
    }
  }),
  conversationList: impl.ai.conversationList.handler(async ({ input, context, errors }) => {
    const ctx = tenantContext(context);
    const refuse = (path: string, code: string) =>
      errors.VALIDATION({ data: { issues: [{ path, code }] } });
    refuseUnlessOwn(ctx, refuse);
    return listConversations(ctx.db, ctx.user.id, input, () => refuse('cursor', 'invalid_cursor'));
  }),

  conversationRemove: impl.ai.conversationRemove.handler(async ({ input, context, errors }) => {
    const ctx = tenantContext(context);
    refuseUnlessOwn(ctx, (path, code) => errors.VALIDATION({ data: { issues: [{ path, code }] } }));
    try {
      await removeConversation(ctx.db, { ...ctx.actor, userId: ctx.user.id }, input.id);
    } catch (error) {
      if (error instanceof NotFoundError) throw errors.NOT_FOUND();
      throw error;
    }
    return { ok: true as const };
  }),
};
