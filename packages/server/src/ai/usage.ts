// Token figures per model turn (design 2.19): a turn's tokens are added to the `UsageCounters` of
// the request, which `usage_add` writes once into `platform.usage_daily`. Nothing else stores usage.
import { type ModelTurn, ModelUnavailableError, usageBefore } from '../adapters/model.ts';
import type { UsageCounters } from '../usage.ts';
import type { AiTask } from './tasks.ts';

/** Adds one turn's figures to the counters; a metric whose value is 0 is not added. */
export function countModelUsage(
  counters: UsageCounters | undefined,
  task: AiTask,
  turn: Pick<ModelTurn, 'tokens' | 'usage'>,
): void {
  if (!counters) return;
  const figures: [string, number][] = [
    ['ai_tokens', turn.tokens],
    ['ai_input_tokens', turn.usage.input],
    ['ai_output_tokens', turn.usage.output],
    ['ai_cache_read_tokens', turn.usage.cacheRead],
    ['ai_cache_write_tokens', turn.usage.cacheWrite],
    [`ai_tokens.${task}`, turn.tokens],
  ];
  for (const [metric, value] of figures) if (value !== 0) counters.add(metric, value);
}

/**
 * Asks that were cut off while the model worked: what they cost is not known. A turn of the assistant
 * writes an estimate of it beside this count (`countCut` of `../assistant/turns/call.ts`).
 */
export const AI_TURNS_UNMETERED = 'ai_turns_unmetered';

/**
 * Counts an ask that failed: the tokens known to be spent before the failure (`usageBefore`) and,
 * when it was cut off (its time or its caller ended), one `ai_turns_unmetered`. The provider reports
 * the tokens of a turn only at its end, so those of a cut-off turn are never written here, neither as
 * 0 nor as an estimate: this count says how many turns the token figures lack.
 */
export function countFailedAsk(
  counters: UsageCounters | undefined,
  task: AiTask,
  error: unknown,
  signal?: AbortSignal,
): void {
  const usage = usageBefore(error);
  if (usage) countModelUsage(counters, task, { usage, tokens: usage.input + usage.output });
  if (cutOff(error, signal)) counters?.add(AI_TURNS_UNMETERED, 1);
}

/**
 * Whether an ask ended by its time or its caller's signal, not by an answer of the provider. A job
 * may abort with an error of its own, so its `signal` is asked too when given.
 */
export function cutOff(error: unknown, signal?: AbortSignal): boolean {
  if (error instanceof ModelUnavailableError) return false;
  if (signal?.aborted) return true;
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}
