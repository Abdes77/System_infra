// The model seam of the inbox's AI turn (TINB3S02; QINB.42; docs/design/part-36.md D12). One
// turn is one call of the platform adapter's `runModelSteps`: one AI SDK `generateText` with the
// turn's tools and at most `INBOX_MAX_STEPS` steps. Nothing here loops over model calls (owner,
// 14 December 2026: no own AI harness).
//
// Before the model is asked, the turn is counted against the tenant's daily AI allowance:
// `limits.aiRequests` (default 200) of the platform runtime, on the same counter as `ai.ask`
// (`countDaily`, `ai-requests:<tenant id>:<UTC day>`). Past it the turn throws `InboxAiLimitError`
// and the model is not asked. Each turn that reached the model writes one `ai_requests` and its
// tokens as `ai_tokens`, also when the model failed.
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
import { routeOf } from '../../ai/route.ts';
import { countDaily, countDailyKey, DEFAULT_DAILY_REQUESTS } from '../../ai-limit.ts';
import { type RuntimeReader, runtimeReader } from '../../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter, writeUsage } from '../../usage.ts';
import type { ChannelKind } from '../channels/contract.ts';
import { WIDGET_AI_SHARE } from '../limits.ts';

/** The most model steps of one turn; the last may not call a tool. */
export const INBOX_MAX_STEPS = 6;

/** What a turn is for; passed to the adapter once it takes a task (T13C's `AI_TASKS`). */
export const INBOX_AI_TASKS = ['inbox.reply', 'inbox.leads'] as const;
export type InboxAiTask = (typeof INBOX_AI_TASKS)[number];

/** The tenant used up its AI requests of the UTC day; the model was not asked. */
export class InboxAiLimitError extends Error {
  readonly code = 'ai_limit';
  override readonly name = 'InboxAiLimitError';
  constructor(
    readonly tenantId: string,
    readonly limit: number,
  ) {
    super(`inbox ai: the daily limit of ${limit} AI requests is used up`);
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

/** The tenant's daily AI allowance and its route, from the platform runtime. */
async function tenantAi(tenantId: string) {
  const runtime = await inboxModelHooks.runtime.get(tenantId);
  return {
    limit: runtime?.limits.aiRequests ?? DEFAULT_DAILY_REQUESTS,
    route: routeOf(runtime?.features),
  };
}

/** One AI turn of the inbox: counted, limited, at most `maxSteps` (`INBOX_MAX_STEPS`) steps. */
export async function inboxModelTurn(input: InboxModelTurnInput): Promise<ModelStepsResult> {
  const at = inboxModelHooks.now();
  const tenant = await tenantAi(input.tenantId);
  const { limit } = tenant;
  const route = input.route ?? tenant.route;
  const chats = Math.ceil(limit * WIDGET_AI_SHARE);
  if (
    input.channelKind === 'widget' &&
    !(await countDailyKey(`inbox-widget-ai:${input.tenantId}`, chats, at))
  ) {
    throw new InboxAiLimitError(input.tenantId, chats);
  }
  if (!(await countDaily(input.tenantId, limit, at))) {
    throw new InboxAiLimitError(input.tenantId, limit);
  }
  // `task` goes to the adapter once it takes one (T13C); the call is counted either way.
  const counters = new UsageCounters();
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
  } finally {
    if (spent.tokens > 0) counters.add('ai_tokens', spent.tokens);
    await writeUsage(inboxModelHooks.writeUsage, input.tenantId, counters, at);
  }
}
