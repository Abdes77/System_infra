// The model seam of the inbox's AI turn (TINB3S02; QINB.42; docs/design/part-36.md D12). One
// turn is one call of the platform adapter's `runModelSteps`: one AI SDK `generateText` with the
// turn's tools and at most `INBOX_MAX_STEPS` steps. Nothing here loops over model calls (owner,
// 14 December 2026: no own AI harness).
//
// First the stage of the account is asked, as every background caller of a model asks it
// (`stageRefusal` with `effect: 'spend'`): in `restricted` and `shut` the turn throws
// `InboxAiPausedError`, nothing is counted and the model is not asked. The runner of the jobs drops
// their runs for such an account before that; this is for one whose stage changes while a job runs,
// and for every other caller.
//
// Before the model is asked, the tenant's AI allowance is (`refuseAiCall`, the one question of every
// job that asks a model): the tokens of the month (the quota `ai.tokens_month`), then the requests of
// the day, `limits.aiRequests` (default 200) of the platform runtime, on the same counter as `ai.ask`
// (`ai-requests:<tenant id>:<UTC day>`). Past either the turn throws `InboxAiLimitError`, the model is
// not asked and no usage is written. Each turn that reached the model writes one `ai_requests` and its
// tokens as `ai_tokens`, also when the model failed; a step cut off with the job has no known tokens and
// is counted as one `ai_turns_unmetered`.
//
// A turn in a website chat, which anyone may open, is first counted against the website chats' own
// part of that allowance (`WIDGET_AI_SHARE`, the counter `inbox-widget-ai:<tenant id>:<UTC day>`);
// past it the turn ends the same way, and the rest of the allowance stays for everyone else.
//
// The turn goes to the tenant's route (`routeOf` of the runtime's features, as `ai.ask` and the
// knowledge extraction do; T13C's third closing merge): a tenant with `ai.route_eu` is served on
// the eu route or not at all, never on the default route. The reply job passes the route it read
// from the runtime row it checked readiness with (read now, not from the 30 s cache), so the
// check and the turn cannot see two different routes (inbox route review).
//
// `inboxModelTurn` is never called inside a transaction: a model call takes seconds and holds no
// lock. The caller (the reply job) reads what it needs, commits, calls the model, then writes the
// outcome in a new transaction.

import type { ToolSet } from 'ai';
import {
  type AiRoute,
  type ModelStepsResult,
  runModelSteps,
  type StepsMessage,
} from '../../adapters/model.ts';
import { dailyRequestsOf, refuseAiCall, writeAiUsage } from '../../ai/allowance.ts';
import { routeOf } from '../../ai/route.ts';
import { AI_TURNS_UNMETERED, cutOff } from '../../ai/usage.ts';
import { stageRefusal } from '../../middleware/stage.ts';
import { type RuntimeReader, runtimeReader } from '../../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter } from '../../usage.ts';
import type { ChannelKind } from '../channels/contract.ts';
import { WIDGET_AI_SHARE } from '../limits.ts';

/** The most model steps of one turn; the last may not call a tool. */
export const INBOX_MAX_STEPS = 6;

/** What a turn is for; passed to the adapter once it takes a task (T13C's `AI_TASKS`). */
export const INBOX_AI_TASKS = ['inbox.reply', 'inbox.leads'] as const;
export type InboxAiTask = (typeof INBOX_AI_TASKS)[number];

/** The tenant used up its AI requests of the UTC day or its AI tokens of the UTC month; the model was not asked. */
export class InboxAiLimitError extends Error {
  readonly code = 'ai_limit';
  override readonly name = 'InboxAiLimitError';
  constructor(
    readonly tenantId: string,
    readonly limit: number,
    readonly period: 'day' | 'month' = 'day',
  ) {
    super(
      period === 'month'
        ? `inbox ai: the month's limit of ${limit} AI tokens is used up`
        : `inbox ai: the daily limit of ${limit} AI requests is used up`,
    );
  }
}

/** The account does not pay (stage `restricted` or `shut`); the model was not asked and nothing was counted. */
export class InboxAiPausedError extends Error {
  readonly code = 'account_paused';
  override readonly name = 'InboxAiPausedError';
  constructor(readonly tenantId: string) {
    super('inbox ai: the account is read-only or shut');
  }
}

/**
 * The seams of the turn: the runtime the limit is read from (one reader for the module, cached
 * 30 s), the usage writer and the clock. Tests replace them; production keeps the defaults.
 */
export const inboxModelHooks: {
  runtime: RuntimeReader;
  writeUsage: UsageWriter;
  now: () => Date;
} = {
  runtime: runtimeReader(),
  writeUsage: defaultUsageWriter,
  now: () => new Date(),
};

export interface InboxModelTurnInput {
  tenantId: string;
  task: InboxAiTask;
  /** The channel of the conversation the turn answers. */
  channelKind?: ChannelKind;
  system: string;
  messages: StepsMessage[];
  /** The turn's tools (`turnTools`), each with its `execute`. */
  tools: ToolSet;
  signal?: AbortSignal;
  /**
   * The tenant's route as the caller read it from the tenant's runtime row; `routeOf` of the
   * runtime reader's features when absent.
   */
  route?: AiRoute;
  /** Forces the model to call this one tool: the turn is one step (`runModelSteps`). */
  toolChoice?: { tool: string };
  /** The most model steps; `INBOX_MAX_STEPS` when absent. */
  maxSteps?: number;
  /** The most tokens a step may write; the adapter's limit of a run without a task when absent. */
  maxOutputTokens?: number;
}

/** The tenant's limits, its billing state and its route, from the platform runtime. */
async function tenantAi(tenantId: string) {
  const runtime = await inboxModelHooks.runtime.get(tenantId);
  return {
    limits: runtime?.limits ?? {},
    billing: runtime?.billing ?? null,
    route: routeOf(runtime?.features),
  };
}

/** One AI turn of the inbox: counted, limited, at most `maxSteps` (`INBOX_MAX_STEPS`) steps. */
export async function inboxModelTurn(input: InboxModelTurnInput): Promise<ModelStepsResult> {
  const at = inboxModelHooks.now();
  const tenant = await tenantAi(input.tenantId);
  const { limits, billing } = tenant;
  if (billing && stageRefusal({ effect: 'spend' }, billing.stage) !== null) {
    throw new InboxAiPausedError(input.tenantId);
  }
  const route = input.route ?? tenant.route;
  const counters = new UsageCounters();
  const refused = await refuseAiCall({
    tenantId: input.tenantId,
    limits,
    billing,
    at,
    counters,
    ...(input.channelKind === 'widget'
      ? {
          own: {
            key: `inbox-widget-ai:${input.tenantId}`,
            limit: Math.ceil(dailyRequestsOf(limits) * WIDGET_AI_SHARE),
          },
        }
      : {}),
  });
  if (refused) {
    const period = refused.period === 'month' ? 'month' : 'day';
    throw new InboxAiLimitError(input.tenantId, refused.limit, period);
  }
  // `task` goes to the adapter once it takes one (T13C); the call is counted either way.
  counters.add('ai_requests', 1);
  const spent = { tokens: 0 };
  try {
    return await runModelSteps({
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      maxSteps: input.maxSteps ?? INBOX_MAX_STEPS,
      ...(input.toolChoice ? { toolChoice: input.toolChoice } : {}),
      ...(input.maxOutputTokens === undefined ? {} : { maxOutputTokens: input.maxOutputTokens }),
      route,
      spent,
      ...(input.signal ? { abortSignal: input.signal } : {}),
    });
  } catch (error) {
    if (cutOff(error, input.signal)) counters.add(AI_TURNS_UNMETERED, 1);
    throw error;
  } finally {
    if (spent.tokens > 0) counters.add('ai_tokens', spent.tokens);
    await writeAiUsage(inboxModelHooks.writeUsage, input.tenantId, counters, at);
  }
}
