// Model prices in US dollars per million tokens, for the evaluation reports (T13CS06). Input and
// output are decision 023; the cache figures are Anthropic's published rates as the vendor's API
// reference gave them on 3 November 2026 (cache read: $0.20 Opus 5.5 and Fable 5.2, $0.10 Sonnet
// 5.5, 0.1 x input Haiku 5.5; a 5-minute cache write is 1.25 x input). Bedrock prices differ and
// are not in this list.
import type { ModelUsage } from '../adapters/model.ts';

export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = Object.freeze({
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
});

/** The cost in US dollars of a usage on a model; null when the model has no price. */
export function costOf(model: string, usage: ModelUsage): number | null {
  const price = Object.hasOwn(MODEL_PRICES, model) ? MODEL_PRICES[model] : undefined;
  if (!price) return null;
  const plain = usage.input - usage.cacheRead - usage.cacheWrite;
  return (
    (plain * price.input +
      usage.cacheRead * price.cacheRead +
      usage.cacheWrite * price.cacheWrite +
      usage.output * price.output) /
    1_000_000
  );
}
