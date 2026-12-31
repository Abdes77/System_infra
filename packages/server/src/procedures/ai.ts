// `ai.ask` (feature `ai.chat`, SPEC R60): a question about the tenant's records, answered by a model
// that can only read. The tool loop (`runAsk`, its three read tools and its system prompt) lives in
// `../ai/loop.ts` (T13DS02) and is re-exported here; `ai.ask` runs it without the display tools.
//
// `ai.ask` too ends in `CONVERSE_TIME_MS`: a hosted function stopped at its own limit would answer
// nothing and write no usage. A failure of the model is answered by `modelFailure` in both.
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
// store is withheld, and `converse` gives the model only what `Get` would show. Of a withheld or closed
// answer that the assistant gave (a turn, track TAS1) only that something was saved is told
// (`savedParts`).
//
// With feature `ai.actions` (track T13B, §4.5) the model of `ai.converse` may also propose changes.
// They are stored with the answer and nothing is written until the user confirms one. Every answer
// given out goes through `showParts`, which makes the part of a proposal from its row as it is now.
// `ai.actionConfirm` and `ai.actionDismiss` (T13BS03B) call `confirmProposal` and `dismissProposal` of
// `../ai/actions.ts`, which hold every check; the handlers only map a refusal (`refusalError`).
import { limitOr } from '@erp/config';
import { ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { askModel, type ModelTurn, ModelUnavailableError } from '../adapters/model.ts';
import {
  confirmProposal,
  dismissProposal,
  PROPOSALS_PER_ANSWER,
  ProposalRefusal,
} from '../ai/actions.ts';
import {
  actorOf,
  appendExchange,
  type ConverseAnswer,
  closedFor,
  closeQuietly,
  createConversation,
  digestOf,
  type Exchange,
  findAsked,
  findConversation,
  groundsWithHistory,
  type HistoryMessage,
  isUniqueViolation,
  listConversations,
  readerOf,
  readHistory,
  readMessages,
  removeConversation,
  visibleMessages,
} from '../ai/conversations.ts';
import { conversationDaysOf, MAX_CONVERSATION_MESSAGES } from '../ai/history.ts';
import { runAsk } from '../ai/loop.ts';
import { type AnswerPart, answerPartsOf } from '../ai/parts.ts';
import { partsNow, savedParts, showParts } from '../ai/shown.ts';
import { countFailedAsk, countModelUsage } from '../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

// The page of the chat, for every member; first in the user menu.
registerShellEntries({
  key: 'chat',
  place: 'user',
  labelKey: 'shell:chat.menu',
  opens: { route: '/chat' },
  feature: 'ai.chat',
  order: 5,
});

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
 * The time of the model loop of `ai.converse` and `ai.ask`, counted from the start of the handler. A hosted function
 * is stopped after 30 seconds (`maxDuration`, `tools/build/functions.mjs`); the rest is for the
 * last tool call and the write.
 */
export const CONVERSE_TIME_MS = 24_000;

type AiErrors = Parameters<Parameters<typeof impl.ai.ask.handler>[0]>[0]['errors'];

/**
 * The answer to a failed model turn: `AI_UNAVAILABLE` when the provider is overloaded, out of reach or
 * not configured. Any other error is returned as it is: a request the provider refuses for another
 * reason than its size (a wrong key, a malformed request) is an error of the server, reported and
 * answered 500. What the turn is known to have spent is counted, and the usage stage writes it with
 * the turns before.
 */
function modelFailure(ctx: TenantContext, errors: AiErrors, error: unknown): unknown {
  countFailedAsk(ctx.usage, 'chat', error);
  if (!(error instanceof ModelUnavailableError)) return error;
  return errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
}

/** The messages of a conversation the model is given: their texts in `seq` order, none empty. */
const modelHistory = (history: readonly HistoryMessage[]) =>
  history.filter((m) => m.text !== '').map((m) => ({ role: m.role, content: m.text }));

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

type ActionErrors = Parameters<Parameters<typeof impl.ai.actionConfirm.handler>[0]>[0]['errors'];

/**
 * The contract's error for a refused confirm or dismiss. What the record store refused is told as
 * `mapped` of `./records.ts` tells it, but a record or type that is gone is `FORBIDDEN`: `NOT_FOUND`
 * is only for a proposal that is not the caller's. The start of a workflow with a command id that
 * another person used is the `CONFLICT` of `workflows.start`. Any other refusal is an issue at
 * `proposalId` that holds its code only: of a changed card the client reads the answer again.
 */
function refusalError(errors: ActionErrors, { code, data, from }: ProposalRefusal): Error {
  if (code === 'not_found') return from === 'action' ? errors.FORBIDDEN() : errors.NOT_FOUND();
  if (code === 'forbidden') return errors.FORBIDDEN();
  if (code === 'read_only') return errors.TENANT_READ_ONLY();
  if (code === 'command_used') return errors.CONFLICT({ data: { reason: code } });
  if (data && 'issues' in data) return errors.VALIDATION({ data });
  if (data && 'current' in data) return errors.CONFLICT({ data });
  if (data) return errors.QUOTA_EXCEEDED({ data });
  return errors.VALIDATION({ data: { issues: [{ path: 'proposalId', code }] } });
}

/** Runs a confirm or a dismiss and raises the contract's error for what it refused. */
async function decide<T>(errors: ActionErrors, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw error instanceof ProposalRefusal ? refusalError(errors, error) : error;
  }
}

export const ai = {
  ask: impl.ai.ask.handler(async ({ input, context, errors }) => {
    const endsAt = performance.now() + CONVERSE_TIME_MS;
    const ctx = tenantContext(context);
    if (input.messages[input.messages.length - 1]?.role !== 'user') {
      throw errors.VALIDATION({ data: { issues: [{ path: 'messages', code: 'last_not_user' }] } });
    }
    const limit = limitOr(ctx.limits.aiRequests, DEFAULT_DAILY_REQUESTS);
    if (!(await countDaily(ctx.tenant.id, limit))) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } });
    }
    // The call is counted whether the model answered or failed; each turn's tokens are counted as
    // the turn returns, so a question that fails half-way keeps the turns it made.
    ctx.usage?.add('ai_requests', 1);
    const spent = { tokens: 0 };
    const count = (turn: ModelTurn) => countModelUsage(ctx.usage, 'chat', turn);
    const outcome = await runAsk(ctx, input.messages, spent, askModel, count, {
      endsAt,
      onEnded: (error) => countFailedAsk(ctx.usage, 'chat', error),
    }).catch((error: unknown) => {
      throw modelFailure(ctx, errors, error);
    });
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
      const { closed, parts } = await partsNow(ctx, asked);
      if (closed) throw refuse('conversationId', 'conversation_closed');
      return { ...asked.answer, message: { ...asked.answer.message, parts } };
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
    const limit = limitOr(ctx.limits.aiRequests, DEFAULT_DAILY_REQUESTS);
    if (!(await countDaily(ctx.tenant.id, limit))) throw refuse('aiRequests', 'daily_limit');

    // Only what `ai.conversationGet` would show: no withheld answer, nor the question it answered.
    const history = conversation ? await readHistory(reader, ctx.db, conversation.id) : [];
    const proposals = ctx.features.includes('ai.actions')
      ? {
          max: PROPOSALS_PER_ANSWER,
          workflows: ctx.features.includes('workflows.core'),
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
      {
        display: true,
        endsAt,
        onEnded: (error) => countFailedAsk(ctx.usage, 'chat', error),
        ...(proposals ? { proposals } : {}),
      },
    ).catch((error: unknown) => {
      throw modelFailure(ctx, errors, error);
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
    const closed = await closedFor(ctx, conversation, digestOf(ctx));
    const stored = await readMessages(ctx.db, conversation.id);
    if (closed) {
      const saved = await savedParts(
        ctx,
        stored.map((m) => m.parts),
      );
      return {
        ...base,
        closed,
        closedReason: conversation.closedReason ?? ('access_changed' as const),
        // Only an answer has a proposal: no question is given.
        messages: stored.flatMap(({ seq, role, stopped, createdAt }, at) => {
          const parts = saved[at] ?? [];
          return parts.length > 0 ? [{ seq, role, parts, stopped, withheld: true, createdAt }] : [];
        }),
      };
    }
    const messages = await visibleMessages(readerOf(ctx), stored);
    const parts = await showParts(
      ctx,
      messages.map((m) => m.parts),
    );
    const saved = await savedParts(
      ctx,
      messages.map((m, at) => (m.withheld ? (stored[at]?.parts ?? []) : [])),
    );
    return {
      ...base,
      closed,
      closedReason: null,
      messages: messages.map((m, at) => ({
        ...m,
        parts: (m.withheld ? saved[at] : parts[at]) ?? [],
      })),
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

  actionConfirm: impl.ai.actionConfirm.handler(({ input, context, errors }) =>
    decide(errors, async () => ({
      state: 'confirmed' as const,
      ...(await confirmProposal(tenantContext(context), input.proposalId, {
        decidedBy: 'user',
        cardHash: input.cardHash,
      })),
    })),
  ),

  actionDismiss: impl.ai.actionDismiss.handler(({ input, context, errors }) =>
    decide(errors, async () => {
      await dismissProposal(tenantContext(context), input.proposalId);
      return { state: 'dismissed' as const };
    }),
  ),
};
