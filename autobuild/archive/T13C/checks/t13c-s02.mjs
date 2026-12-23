// Track T13C, check of T13CS02: refusals, the two errors, provider failures, the chat block's
// mapping and the shared grant helper (design part 13, 2.17, 4.2; Q13.24, Q13.25 errors). Run with
// `pnpm exec tsx autobuild/checks/t13c-s02.mjs`. No database. The EU route is T13CS08's check.
import { existsSync, readFileSync } from 'node:fs';
import { bad, finish, message, ok, setEnv, stubFetch, thrown } from './t13c-lib.mjs';

const { z } = await import('../../packages/server/node_modules/zod/index.js');
const clear = () => {
  for (const name of Object.keys(process.env))
    if (/^(ANTHROPIC_API_KEY|AI_MODEL|AI_FALLBACK_MODEL|AI_TASK_OVERRIDES|AI_BEDROCK_|AWS_)/.test(name))
      setEnv(name, undefined);
};
clear();

const model = await import('../../packages/server/src/adapters/model.ts');
const { ERRORS, ERROR_CODES } = await import('../../packages/api-contract/src/errors.ts');
const { errorKey } = await import('../../packages/blocks/src/blocks/chat/conversation.ts');

// Contract and the chat block's catalog keys.
ok(ERROR_CODES.includes('AI_DECLINED') && ERROR_CODES.includes('AI_UNAVAILABLE'), 'ERROR_CODES lacks AI_DECLINED or AI_UNAVAILABLE');
ok(ERRORS.AI_DECLINED?.status === 422 && ERRORS.AI_DECLINED.data?.safeParse({ model: 'm' }).success === true, 'AI_DECLINED is not 422 with data { model }');
ok(ERRORS.AI_UNAVAILABLE?.status === 503, 'AI_UNAVAILABLE is not 503');
const unavailable = ERRORS.AI_UNAVAILABLE?.data;
ok(
  unavailable?.safeParse({ reason: 'route' }).success === true &&
    unavailable?.safeParse({ reason: 'provider' }).success === true &&
    unavailable?.safeParse({ reason: 'other' }).success === false,
  'AI_UNAVAILABLE data is not { reason: "route" | "provider" }',
);
ok(errorKey('AI_DECLINED') === 'error.declined' && errorKey('AI_UNAVAILABLE') === 'error.unavailable', 'errorKey does not map the two codes');
ok(errorKey('DAILY_LIMIT') === 'error.dailyLimit' && errorKey(undefined) === 'error.failed', 'errorKey lost an existing mapping');
for (const file of ['packages/i18n/locales/en.json', 'packages/i18n/locales/ar-XB.json']) {
  const e = JSON.parse(readFileSync(file, 'utf8')).records?.chat?.error ?? {};
  ok(typeof e.declined === 'string' && e.declined && typeof e.unavailable === 'string' && e.unavailable, `${file}: records.chat.error.declined or .unavailable missing`);
}
const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')).records.chat.error;
ok(/declined/i.test(en.declined ?? '') && /not available/i.test(en.unavailable ?? ''), 'the English texts do not say declined / not available');
const procedure = readFileSync('packages/server/src/procedures/ai.ts', 'utf8');
for (const word of ['AI_DECLINED', 'AI_UNAVAILABLE', 'ModelUnavailableError'])
  ok(procedure.includes(word), `procedures/ai.ts does not use ${word}`);

// The shared grant helper (one copy, imported by the AI tests and the evaluation world).
const support = 'packages/server/test/ai/support.ts';
ok(existsSync(support) && /export\s+(async\s+)?function\s+grant\b|export\s+const\s+grant\b/.test(readFileSync(support, 'utf8')), `${support} does not export grant`);
if (existsSync('packages/server/test/ai/ai.test.ts'))
  ok(!/async function grant\s*\(/.test(readFileSync('packages/server/test/ai/ai.test.ts', 'utf8')), 'ai.test.ts still defines its own grant (import it from support.ts)');

// The stand-in: refusals and the fallback (default route).
const tools = { totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) } };
const ask = (content, extra = {}) =>
  model.askModel({ task: 'chat', system: 's', messages: [{ role: 'user', content }], tools, ...extra });
model.setMockFixtures([
  { match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] },
  { match: 'always', steps: [{ refusal: true }] },
]);
let t = await ask('Refuse first only');
ok(t.stop === 'refusal' && t.model === 'mock', `no AI_FALLBACK_MODEL: ${t.stop} by ${t.model}`);
setEnv('AI_FALLBACK_MODEL', 'fallback-model');
t = await ask('Refuse first only');
ok(t.stop === 'end' && t.text === 'ok' && t.model === 'mock-fallback', `fallback answers: ${t.stop} by ${t.model}`);
t = await ask('Refuse always');
ok(t.stop === 'refusal' && t.model === 'mock-fallback', `fallback also declines: ${t.stop} by ${t.model}`);
t = await ask('Refuse first only', { route: 'eu' });
ok(t.stop === 'refusal' && t.model === 'mock-eu', `stand-in on eu with only AI_FALLBACK_MODEL: ${t.stop} by ${t.model} (AI_FALLBACK_MODEL never serves the eu route)`);
model.setMockFixtures([]);
clear();

// Live, default route: the fallback, and provider failures.
setEnv('ANTHROPIC_API_KEY', 'sk-check');
setEnv('AI_MODEL', 'primary-model');
let seen = stubFetch([(b) => message({ model: b.model, stop: 'refusal', content: [] })]);
t = await ask('Hi');
ok(seen.length === 1 && t.stop === 'refusal' && t.model === 'primary-model', 'without AI_FALLBACK_MODEL a refusal is not asked again');
setEnv('AI_FALLBACK_MODEL', 'fallback-model');
seen = stubFetch([
  (b) => message({ model: b.model, stop: 'refusal', content: [], usage: { input_tokens: 30, output_tokens: 0 } }),
  (b) => message({ model: b.model, stop: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 40, output_tokens: 5 } }),
]);
t = await ask('Hi');
ok(seen.length === 2 && seen[1].body.model === 'fallback-model', 'a refusal is not asked again once with AI_FALLBACK_MODEL');
ok(t.stop === 'end' && t.text === 'ok' && t.model === 'fallback-model', `fallback turn: ${t.stop} by ${t.model}`);
ok(t.tokens === 75 && t.usage.input === 70 && t.usage.output === 5, `the turn's usage must add both calls: ${JSON.stringify(t.usage)} tokens ${t.tokens}`);
seen = stubFetch([
  (b) => message({ model: b.model, stop: 'refusal', content: [] }),
  (b) => message({ model: b.model, stop: 'refusal', content: [] }),
]);
t = await ask('Hi');
ok(seen.length === 2 && t.stop === 'refusal' && t.model === 'fallback-model', 'when the fallback declines too, stop is refusal and model names the fallback');
const text = await (async () => {
  stubFetch([
    (b) => message({ model: b.model, stop: 'refusal', content: [] }),
    (b) => message({ model: b.model, stop: 'end_turn', content: [{ type: 'text', text: 'fb text' }] }),
  ]);
  return model.askText({ task: 'chat', system: 's', user: 'Hi' });
})();
ok(text.text === 'fb text' && text.model === 'fallback-model', 'askText does not use the fallback');
// `retry-after-ms: 0` keeps the SDK's retries from waiting.
const overloaded = () =>
  new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), {
    status: 529,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '0' },
  });
stubFetch(Array.from({ length: 6 }, () => overloaded));
let e = await thrown(() => ask('Hi'));
ok(e instanceof model.ModelUnavailableError && e.reason === 'provider', `an overloaded provider gives ${e?.constructor?.name} ${e?.reason}`);
stubFetch(Array.from({ length: 6 }, () => () => {
  throw new TypeError('fetch failed');
}));
e = await thrown(() => ask('Hi'));
ok(e instanceof model.ModelUnavailableError && e.reason === 'provider', `a network failure gives ${e?.constructor?.name} ${e?.reason}`);
ok(!String(e?.message ?? '').includes('sk-check'), 'the error message holds the API key');
clear();

finish('T13CS02');
