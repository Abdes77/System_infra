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
// Its loop has an end time (`CONVERSE_TIME_MS`), so that it answers and stores before a hosted
// function is stopped; an answer cut off by it is stored as `step_limit` (T13DS09a).
//
// `ai.conversationGet` (T13DS04, §2.23, §2.24) shows one stored conversation of the caller. Both it
// and `converse` compare the caller's access digest with the stored one and close the conversation
// for good when it differs; a stored answer whose grounds do not all come back from the caller's
// store is withheld, and `converse` gives the model only what `Get` would show.
//
// With feature `ai.actions` (track T13B, §4.5) the model of `ai.converse` may also propose changes.
// They are stored with the answer and nothing is written until the user confirms one. Every answer
// given out goes through `showParts`, which makes the part of a proposal from its row as it is now.
import { ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { askModel, type ModelTurn, ModelUnavailableError } from '../adapters/model.ts';
import { accessDigest } from '../ai/access.ts';
import { PROPOSALS_PER_ANSWER } from '../ai/actions.ts';
import {
  answerShown,
  appendExchange,
  type ConverseAnswer,
  closeConversation,
  createConversation,
  type Exchange,
  findAsked,
  findConversation,
  groundsWithHistory,
  type HistoryMessage,
  listConversations,
  readHistory,
  readMessages,
  removeConversation,
  visibleMessages,
} from '../ai/conversations.ts';
import type { GroundsReader } from '../ai/grounds.ts';
import { conversationDaysOf, MAX_CONVERSATION_MESSAGES } from '../ai/history.ts';
import { runAsk } from '../ai/loop.ts';
import { type AnswerPart, answerPartsOf } from '../ai/parts.ts';
import { showParts } from '../ai/proposals.ts';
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

/**
 * The time of `ai.converse`'s model loop, counted from the start of the handler. A hosted function
 * is stopped after 30 seconds (`maxDuration`, `tools/build/functions.mjs`); the rest is for the
 * last tool call and the write.
 */
export const CONVERSE_TIME_MS = 24_000;

/** The messages of a conversation the model is given: their texts in `seq` order, none empty. */
const modelHistory = (history: readonly HistoryMessage[]) =>
  history.filter((m) => m.text !== '').map((m) => ({ role: m.role, content: m.text }));

/** A write that failed on a message id already stored (`tenant.ai_messages` is unique on it). */
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** The request's actor with the caller's user id, as the conversation writes take it. */
const actorOf = (ctx: TenantContext) => ({ ...ctx.actor, userId: ctx.user.id });

/** The caller's policy and own record store, which the grounds of stored answers are read with. */
const readerOf = (ctx: TenantContext): GroundsReader => ({ policy: ctx.policy, store: ctx.store });

/** The caller's access digest (§2.23) as this request sees it. */
const digestOf = (ctx: TenantContext) => accessDigest(ctx.config.heldRoleIds, ctx.policy);

/**
 * Whether the conversation is closed for the caller: closed before, or its stored access digest
 * differs from `digest`, which closes it now (`closeConversation`, one `commitChange`). Nothing of
 * its text is shown either way, so a failed close write does not fail the request (a read in the
 * read-only stage included): the next read or question finds the digest different and writes it.
 */
async function closedFor(
  ctx: TenantContext,
  conversation: { id: string; closed: boolean; accessDigest: string },
  digest: string,
): Promise<boolean> {
  if (conversation.closed) return true;
  if (conversation.accessDigest === digest) return false;
  await closeQuietly(ctx, conversation.id, digest);
  return true;
}

/** `closeConversation`, its failure logged with the id only and not thrown. */
async function closeQuietly(ctx: TenantContext, id: string, digest: string): Promise<void> {
  try {
    await closeConversation(ctx.db, actorOf(ctx), id, digest);
  } catch (error) {
    console.error('ai.conversation_close_failed', {
      conversationId: id,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/** Writes the question and its answer: a new conversation, or the next exchange of one. */
function storeExchange(
  ctx: TenantContext,
  conversationId: string | null,
  exchange: Exchange & { accessDigest: string },
): Promise<ConverseAnswer> {
  const actor = actorOf(ctx);
  if (conversationId !== null) return appendExchange(ctx.db, actor, conversationId, exchange);
  return createConversation(ctx.db, actor, exchange);
}

/** An answer as the caller is given it, its proposals made from their rows (`showParts`). */
async function shownAnswer(ctx: TenantContext, answer: ConverseAnswer) {
  const [parts = []] = await showParts(ctx, [answer.message.parts]);
  return { ...answer, message: { ...answer.message, parts } };
}

/**
 * The refusals the other conversation procedures give before anything is read, as `ai.converse`
 * does: no `ai.chat`, a support session, a preview request.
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
    // Before the reads, so that they count too.
    const endsAt = performance.now() + CONVERSE_TIME_MS;
    const ctx = tenantContext(context);
    const refuse = (path: string, code: string) =>
      errors.VALIDATION({ data: { issues: [{ path, code }] } });
    if (!ctx.features.includes('ai.chat')) throw refuse('', 'feature_off');
    if (ctx.session.supportStaffId) throw refuse('', 'support_session');
    if (previewAsked(ctx.headers)) throw refuse('', 'preview');
    const digest = digestOf(ctx);
    const reader = readerOf(ctx);

    // The conversation named must be one of this user in this tenant.
    const conversation =
      input.conversationId === null
        ? null
        : await findConversation(ctx.db, ctx.user.id, input.conversationId);
    if (input.conversationId !== null && !conversation) throw errors.NOT_FOUND();

    // A question already asked (a retry): its stored answer, without the model and uncounted.
    const replay = async () => {
      const asked = await findAsked(ctx.db, ctx.user.id, input.messageId);
      if (!asked) return null;
      if (!asked.mine) throw errors.NOT_FOUND();
      if (input.conversationId !== null && asked.answer.conversationId !== input.conversationId) {
        throw errors.NOT_FOUND();
      }
      // A stored answer, shown again only as `ai.conversationGet` would show it.
      const state = { id: asked.answer.conversationId, ...asked.conversation };
      if (await closedFor(ctx, state, digest)) {
        throw refuse('conversationId', 'conversation_closed');
      }
      if (!(await answerShown(reader, asked))) {
        return {
          ...asked.answer,
          message: { ...asked.answer.message, parts: [] as AnswerPart[] },
        };
      }
      return shownAnswer(ctx, asked.answer);
    };
    const stored = await replay();
    if (stored) return stored;

    // Closed before, or the caller's access changed since it was started: closed, before the model
    // is asked or the request counted.
    if (conversation && (await closedFor(ctx, conversation, digest))) {
      throw refuse('conversationId', 'conversation_closed');
    }
    if (conversation && conversation.messageCount + 2 > MAX_CONVERSATION_MESSAGES) {
      throw refuse('conversationId', 'conversation_full');
    }
    const limit = ctx.limits.aiRequests ?? DEFAULT_DAILY_REQUESTS;
    if (!(await countDaily(ctx.tenant.id, limit))) throw refuse('aiRequests', 'daily_limit');

    // Only what `ai.conversationGet` would show: no withheld answer, nor the question it answered.
    const history = conversation ? await readHistory(reader, ctx.db, conversation.id) : [];
    const proposals = ctx.features.includes('ai.actions')
      ? {
          max: PROPOSALS_PER_ANSWER,
          prior: groundsWithHistory({ grounds: {}, overflow: false }, history),
        }
      : undefined;
    ctx.usage?.add('ai_requests', 1);
    const spent = { tokens: 0 };
    const count = (turn: ModelTurn) => countModelUsage(ctx.usage, 'chat', turn);
    const outcome = await runAsk(
      ctx,
      [...modelHistory(history), { role: 'user', content: input.text }],
      spent,
      askModel,
      count,
      { display: true, endsAt, ...(proposals ? { proposals } : {}) },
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
    const exchange: Exchange & { accessDigest: string } = {
      accessDigest: digest,
      messageId: input.messageId,
      text: input.text,
      answer: {
        parts: answerPartsOf(outcome),
        stopped: outcome.stopped,
        grounds: grounds.grounds,
        groundsOverflow: grounds.overflow,
        model: outcome.model,
        tokens: outcome.tokens,
        proposals: outcome.proposals,
      },
      keepDays: conversationDaysOf(ctx.limits),
    };
    let answered: ConverseAnswer;
    try {
      answered = await storeExchange(ctx, conversation?.id ?? null, exchange);
    } catch (error) {
      // The same question written meanwhile (a retry that ran at the same time): its answer.
      if (isUniqueViolation(error)) {
        const again = await replay();
        if (again) return again;
      }
      if (error instanceof NotFoundError) throw errors.NOT_FOUND();
      if (error instanceof ValidationError) {
        const [issue] = error.issues;
        // The locked row was closed, or its digest is not the caller's: closed for good.
        if (conversation && issue?.code === 'conversation_closed') {
          await closeQuietly(ctx, conversation.id, digest);
        }
        if (issue) throw refuse(issue.path, issue.code);
      }
      throw error;
    }
    return shownAnswer(ctx, answered);
  }),

  conversationGet: impl.ai.conversationGet.handler(async ({ input, context, errors }) => {
    const ctx = tenantContext(context);
    // Before anything is read or closed: a preview's policy may be a draft's or another role's.
    refuseUnlessOwn(ctx, (path, code) => errors.VALIDATION({ data: { issues: [{ path, code }] } }));
    const conversation = await findConversation(ctx.db, ctx.user.id, input.id);
    if (!conversation) throw errors.NOT_FOUND();
    const base = { id: conversation.id, title: conversation.title };
    if (await closedFor(ctx, conversation, digestOf(ctx))) {
      return {
        ...base,
        closed: true,
        closedReason: conversation.closedReason ?? ('access_changed' as const),
        messages: [],
      };
    }
    const messages = await visibleMessages(
      readerOf(ctx),
      await readMessages(ctx.db, conversation.id),
    );
    const parts = await showParts(
      ctx,
      messages.map((m) => m.parts),
    );
    return {
      ...base,
      closed: false,
      closedReason: null,
      messages: messages.map((m, at) => ({ ...m, parts: parts[at] ?? [] })),
    };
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
