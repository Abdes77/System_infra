// Track T13C, check of T13CS01: askModel extended in place (design part 13, 4.2; Q13.21 to
// Q13.23). Run with `pnpm exec tsx autobuild/checks/t13c-s01.mjs`. Needs no database.
import { readFileSync } from 'node:fs';
const { z } = await import('../../packages/server/node_modules/zod/index.js');
import { bad, finish, message, ok, setEnv, stubFetch, thrown } from './t13c-lib.mjs';

for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES'])
  setEnv(name, undefined);
for (const name of Object.keys(process.env)) if (name.startsWith('AI_BEDROCK_')) setEnv(name, undefined);

const model = await import('../../packages/server/src/adapters/model.ts');
const tasks = await import('../../packages/server/src/ai/tasks.ts');

for (const name of ['askModel', 'askText', 'setMockFixtures', 'ModelUnavailableError'])
  ok(typeof model[name] === 'function', `adapters/model.ts does not export ${name}`);
ok(JSON.stringify(tasks.AI_TASKS) === '["chat"]', `AI_TASKS is ${JSON.stringify(tasks.AI_TASKS)}`);
const chat = tasks.AI_TASK_SETTINGS?.chat ?? {};
ok(
  chat.model === 'default' && chat.effort === 'high' && chat.maxOutputTokens === 1024,
  `AI_TASK_SETTINGS.chat is ${JSON.stringify(chat)}`,
);
const plain = tasks.taskSettings('chat');
ok(plain.model === 'default' && plain.effort === 'high' && plain.maxOutputTokens === 1024, 'taskSettings(chat) without overrides');

// Overrides: merged per task; a malformed value names the variable.
setEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"medium"}}');
const over = tasks.taskSettings('chat');
ok(over.effort === 'medium' && over.model === 'default' && over.maxOutputTokens === 1024, `override merge gave ${JSON.stringify(over)}`);
ok(tasks.aiTaskOverridesProblem() === null, 'aiTaskOverridesProblem() is not null for a valid value');
for (const raw of ['{oops', '{"chat":{"effort":"extreme"}}', '{"nosuchtask":{"effort":"low"}}', '[]']) {
  setEnv('AI_TASK_OVERRIDES', raw);
  const e = await thrown(() => tasks.taskSettings('chat'));
  ok(e && /AI_TASK_OVERRIDES/.test(String(e.message)), `taskSettings with AI_TASK_OVERRIDES=${raw} must throw naming the variable`);
  const p = tasks.aiTaskOverridesProblem();
  ok(typeof p === 'string' && /AI_TASK_OVERRIDES/.test(p), `aiTaskOverridesProblem() for ${raw} is ${JSON.stringify(p)}`);
}
setEnv('AI_TASK_OVERRIDES', undefined);
ok(
  readFileSync('packages/server/src/domain.ts', 'utf8').includes('ai-task-overrides-invalid'),
  'settingsRefusal in packages/server/src/domain.ts has no reason ai-task-overrides-invalid',
);

// The stand-in.
const tools = {
  describe_schema: { description: 'Schema', inputSchema: z.object({}) },
  totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) },
};
const ask = (content, extra = {}) =>
  model.askModel({ task: 'chat', system: 's', messages: [{ role: 'user', content }], tools, ...extra });
let t = await ask('How many?');
ok(t.model === 'mock' && t.stop === 'tool_use' && t.toolCalls.length === 1, `default stand-in turn: ${JSON.stringify({ model: t.model, stop: t.stop })}`);
ok(t.usage && t.tokens === t.usage.input + t.usage.output && t.tokens > 0, 'stand-in: tokens must equal usage.input + usage.output and be > 0');
ok(t.usage?.cacheRead === 0 && t.usage?.cacheWrite === 0, 'stand-in: cacheRead and cacheWrite are 0');
t = await ask('How many?', { route: 'eu' });
ok(t.model === 'mock-eu', `stand-in on route eu answers as ${t.model}`);
model.setMockFixtures([
  { match: 'decline me', steps: [{ refusal: true }] },
  { match: 'say hi', steps: [{ text: 'hi' }] },
]);
t = await ask('Decline me please');
ok(t.stop === 'refusal' && t.toolCalls.length === 0, `a refusal step gives stop ${t.stop}`);
t = await ask('Say hi');
ok(t.stop === 'end' && t.text === 'hi', `a text step gives stop ${t.stop} and text ${JSON.stringify(t.text)}`);
const text = await model.askText({ task: 'chat', system: 's', user: 'Say hi' });
ok(text.text === 'hi' && text.model === 'mock' && text.stop === 'end' && text.tokens > 0, `askText on the stand-in: ${JSON.stringify(text)}`);
ok(text.usage && text.tokens === text.usage.input + text.usage.output, 'askText must return usage, with tokens = usage.input + usage.output');
model.setMockFixtures([]);

// Live mode is on when ANTHROPIC_API_KEY or any AI_BEDROCK_* variable is set: a Bedrock-only
// deployment never answers from the stand-in, and its default route is not configured.
setEnv('AI_BEDROCK_REGION', 'eu-central-1');
{
  const none = stubFetch([]);
  const e = await thrown(() => ask('Hi'));
  ok(e instanceof model.ModelUnavailableError && e.reason === 'route' && none.length === 0, 'with only an AI_BEDROCK_* variable set, the default route must be ModelUnavailableError("route") with no request');
}
setEnv('AI_BEDROCK_REGION', undefined);

// The live path against a stubbed Anthropic API.
setEnv('ANTHROPIC_API_KEY', 'sk-check');
setEnv('AI_MODEL', '');
const noModel = await thrown(() => ask('Hi'));
ok(noModel && /AI_MODEL/.test(String(noModel.message)), 'a key without AI_MODEL must throw naming AI_MODEL');
setEnv('AI_MODEL', 'model-under-test');
const seen = stubFetch([
  (body) =>
    message({
      model: body.model,
      stop: 'tool_use',
      content: [
        { type: 'text', text: 'Let me count.' },
        { type: 'tool_use', id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } },
      ],
      usage: { input_tokens: 30, output_tokens: 12, cache_read_input_tokens: 20, cache_creation_input_tokens: 5 },
    }),
  (body) => message({ model: body.model, stop: 'refusal', content: [] }),
  (body) => message({ model: body.model, stop: 'max_tokens', content: [{ type: 'text', text: 'cut' }] }),
  (body) => message({ model: body.model, stop: 'end_turn', content: [{ type: 'text', text: 'done' }] }),
]);
t = await ask('How many?');
const body = seen[0]?.body ?? {};
ok(body.model === 'model-under-test', `request model ${body.model}`);
ok(body.max_tokens === 1024, `request max_tokens ${body.max_tokens} (the task's maxOutputTokens)`);
ok(body.output_config?.effort === 'high', `request output_config ${JSON.stringify(body.output_config)} (the task's effort)`);
ok(JSON.stringify(body.system ?? '').includes('cache_control'), 'the system text is not marked for prompt caching');
ok(Array.isArray(body.tools) && JSON.stringify(body.tools.at(-1)).includes('cache_control'), 'the last tool is not marked for prompt caching');
ok(t.stop === 'tool_use' && t.toolCalls[0]?.name === 'totals' && t.text === 'Let me count.', 'tool_use answer not read back');
ok(
  t.usage?.input === 55 && t.usage?.output === 12 && t.usage?.cacheRead === 20 && t.usage?.cacheWrite === 5 && t.tokens === 67,
  `usage ${JSON.stringify(t.usage)} tokens ${t.tokens}: input counts cache reads and writes (30 + 20 + 5), tokens = input + output`,
);
ok(t.model === 'model-under-test', `model ${t.model}`);
t = await ask('Again');
ok(t.stop === 'refusal', `stop_reason refusal gives stop ${t.stop}`);
t = await ask('Again');
ok(t.stop === 'max_tokens', `stop_reason max_tokens gives stop ${t.stop}`);
const live = await model.askText({ task: 'chat', system: 's', user: 'Hi', maxOutputTokens: 200 });
const textBody = seen[3]?.body ?? {};
ok(live.text === 'done' && live.stop === 'end' && live.model === 'model-under-test', `askText live: ${JSON.stringify(live)}`);
ok(textBody.max_tokens === 200 && !(textBody.tools?.length > 0), 'askText sends its maxOutputTokens and no tools');
const before = seen.length;
const eu = await thrown(() => ask('Hi', { route: 'eu' }));
ok(eu instanceof model.ModelUnavailableError && eu.reason === 'route', 'route eu without its settings must throw ModelUnavailableError("route")');
ok(seen.length === before, 'route eu without its settings must not send any request');

if (bad.length === 0) console.log(`requests seen: ${seen.length}`);
finish('T13CS01');
