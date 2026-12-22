// Token figures per model turn (design 2.19): a turn's tokens are added to the `UsageCounters` of
// the request, which `usage_add` writes once into `platform.usage_daily`. Nothing else stores usage.
import type { ModelTurn } from '../adapters/model.ts';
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
