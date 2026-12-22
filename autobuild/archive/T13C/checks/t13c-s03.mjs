// Track T13C, check of T13CS03: token figures and prices (design part 13, 2.19, 4.2; Q13.26,
// Q13.27). Run with `pnpm exec tsx autobuild/checks/t13c-s03.mjs`. No database.
import { readFileSync } from 'node:fs';
import { bad, finish, ok } from './t13c-lib.mjs';

const { MODEL_PRICES, costOf } = await import('../../packages/server/src/ai/prices.ts');
const { countModelUsage } = await import('../../packages/server/src/ai/usage.ts');
const { UsageCounters } = await import('../../packages/server/src/usage.ts');

const want = {
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-fable-5-2': [8, 40, 0.2, 10],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
};
for (const [id, [input, output, cacheRead, cacheWrite]] of Object.entries(want)) {
  const p = MODEL_PRICES[id];
  ok(
    p && p.input === input && p.output === output && p.cacheRead === cacheRead && p.cacheWrite === cacheWrite,
    `MODEL_PRICES['${id}'] is ${JSON.stringify(p)}, expected { input: ${input}, output: ${output}, cacheRead: ${cacheRead}, cacheWrite: ${cacheWrite} } (US dollars per million tokens)`,
  );
}
const close = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-9;
// 1,000,000 input of which 200,000 cache reads and 100,000 cache writes; 100,000 output.
const usage = { input: 1_000_000, output: 100_000, cacheRead: 200_000, cacheWrite: 100_000 };
// Opus 5.5: 700,000 x 4 + 200,000 x 0.2 + 100,000 x 5 + 100,000 x 20, per million.
ok(close(costOf('claude-opus-5-5', usage), 2.8 + 0.04 + 0.5 + 2), `costOf(opus) is ${costOf('claude-opus-5-5', usage)}, expected 5.34`);
ok(close(costOf('claude-haiku-5-5', { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }), 0.0001), 'costOf(haiku, 1000 input) is not 0.0001');
ok(costOf('mock', usage) === null && costOf('no-such-model', usage) === null, 'costOf of a model without a price must be null');

const counters = new UsageCounters();
countModelUsage(counters, 'chat', {
  text: '',
  toolCalls: [],
  tokens: 67,
  usage: { input: 55, output: 12, cacheRead: 20, cacheWrite: 5 },
  model: 'claude-opus-5-5',
  stop: 'end',
});
countModelUsage(counters, 'chat', {
  text: '',
  toolCalls: [],
  tokens: 10,
  usage: { input: 8, output: 2, cacheRead: 0, cacheWrite: 0 },
  model: 'claude-opus-5-5',
  stop: 'end',
});
const items = Object.fromEntries(counters.items('t', new Date('2026-12-17T00:00:00Z')).map((i) => [i.metric, i.value]));
const expected = {
  ai_tokens: 77,
  ai_input_tokens: 63,
  ai_output_tokens: 14,
  ai_cache_read_tokens: 20,
  ai_cache_write_tokens: 5,
  'ai_tokens.chat': 77,
};
ok(JSON.stringify(Object.keys(items).sort()) === JSON.stringify(Object.keys(expected).sort()), `metrics ${JSON.stringify(items)}`);
for (const [metric, value] of Object.entries(expected)) ok(items[metric] === value, `${metric} is ${items[metric]}, expected ${value}`);
const zero = new UsageCounters();
countModelUsage(zero, 'chat', { text: '', toolCalls: [], tokens: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, model: 'mock', stop: 'end' });
ok(zero.items('t', new Date()).length === 0, 'a turn of zero tokens must add no metric');
const procedure = readFileSync('packages/server/src/procedures/ai.ts', 'utf8');
ok(procedure.includes('countModelUsage'), 'procedures/ai.ts does not count through countModelUsage');

finish('T13CS03');
