// Track T13C, check of T13CS08: the EU route as the `route` option of askModel (design part 13,
// 2.18, 4.2; Q13.25), a data-location rule. Run with `pnpm exec tsx autobuild/checks/t13c-s08.mjs`.
// No database. It plants every AWS_* variable the Bedrock provider would otherwise read and
// asserts they change nothing: the URL, the signature and the region come from AI_BEDROCK_*.
import { readFileSync } from 'node:fs';
import { bad, finish, message, ok, setEnv, stubFetch, thrown } from './t13c-lib.mjs';

const { z } = await import('../../packages/server/node_modules/zod/index.js');
const clear = () => {
  for (const name of Object.keys(process.env))
    if (/^(ANTHROPIC_API_KEY|AI_MODEL|AI_FALLBACK_MODEL|AI_TASK_OVERRIDES|AI_BEDROCK_|AWS_)/.test(name))
      setEnv(name, undefined);
};
clear();

const model = await import('../../packages/server/src/adapters/model.ts');
const { routeOf } = await import('../../packages/server/src/ai/route.ts');
const { FEATURES } = await import('../../packages/config/src/features.ts');

ok(FEATURES.some((f) => f.key === 'ai.route_eu'), 'FEATURES has no ai.route_eu');
ok(routeOf(['ai.chat', 'ai.route_eu']) === 'eu' && routeOf(['ai.chat']) === 'default' && routeOf([]) === 'default', 'routeOf does not map ai.route_eu to eu and nothing else to default');
ok(readFileSync('packages/server/src/procedures/ai.ts', 'utf8').includes('routeOf'), 'procedures/ai.ts does not choose the route with routeOf');
// The key never reaches a test plan: excluded where the helpers build plans.
for (const file of ['packages/server/src/testing.ts', 'packages/server/test/billing/support.ts'])
  ok(/!==\s*'ai\.route_eu'/.test(readFileSync(file, 'utf8')), `${file} does not exclude ai.route_eu from its plan`);
ok(/ai\.route_eu/.test(readFileSync('packages/server/test/ai/support.ts', 'utf8')), 'the grant helper (packages/server/test/ai/support.ts) does not set ai.route_eu');

const tools = { totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) } };
const ask = (content, extra = {}) =>
  model.askModel({ task: 'chat', system: 's', messages: [{ role: 'user', content }], tools, ...extra });

// Stand-in: both routes, the eu fallback only with AI_BEDROCK_FALLBACK_MODEL.
model.setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
let t = await ask('Hi', { route: 'eu' });
ok(t.model === 'mock-eu', `stand-in on eu answers as ${t.model}`);
setEnv('AI_FALLBACK_MODEL', 'fallback-model');
t = await ask('Refuse first only', { route: 'eu' });
ok(t.stop === 'refusal' && t.model === 'mock-eu', `stand-in eu with only AI_FALLBACK_MODEL: ${t.stop} by ${t.model}`);
// AI_BEDROCK_FALLBACK_MODEL alone does not turn live mode on (only the four route settings do).
setEnv('AI_BEDROCK_FALLBACK_MODEL', 'eu-fallback-model');
t = await ask('Refuse first only', { route: 'eu' });
ok(t.stop === 'end' && t.text === 'ok' && t.model === 'mock-eu-fallback', `stand-in fallback on eu: ${t.stop} by ${t.model}`);
model.setMockFixtures([]);
clear();

// Live: the AWS_* variables the provider would read are planted and must change nothing.
const plant = () => {
  setEnv('AWS_REGION', 'us-east-1');
  setEnv('AWS_ACCESS_KEY_ID', 'AKIDWRONGDEFAULT');
  setEnv('AWS_SECRET_ACCESS_KEY', 'wrong');
  setEnv('AWS_SESSION_TOKEN', 'session-wrong');
  setEnv('AWS_BEARER_TOKEN_BEDROCK', 'bearer-wrong');
  setEnv('AWS_ENDPOINT_URL', 'https://endpoint-wrong.example');
  setEnv('AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'https://runtime-wrong.example');
};
const configure = (over = {}) => {
  const v = {
    AI_BEDROCK_REGION: 'eu-central-1',
    AI_BEDROCK_MODEL: 'eu.anthropic.claude-opus-5-5',
    AI_BEDROCK_ACCESS_KEY_ID: 'AKIDCHECKEU',
    AI_BEDROCK_SECRET_ACCESS_KEY: 'secret-check',
    ...over,
  };
  for (const [k, x] of Object.entries(v)) setEnv(k, x);
};
const server = JSON.parse(readFileSync('packages/server/package.json', 'utf8'));
const installed = server.dependencies?.['@ai-sdk/amazon-bedrock'] === 'catalog:';

plant();
setEnv('ANTHROPIC_API_KEY', 'sk-check');
setEnv('AI_MODEL', 'primary-model');
for (const missing of ['AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL', 'AI_BEDROCK_ACCESS_KEY_ID', 'AI_BEDROCK_SECRET_ACCESS_KEY']) {
  configure({ [missing]: undefined });
  const seen = stubFetch([]);
  const e = await thrown(() => ask('Hi', { route: 'eu' }));
  ok(e instanceof model.ModelUnavailableError && e.reason === 'route' && seen.length === 0, `eu without ${missing} must be ModelUnavailableError("route") with no request`);
}
for (const [over, why] of [
  [{ AI_BEDROCK_REGION: 'us-east-1' }, 'a region outside the EU'],
  [{ AI_BEDROCK_MODEL: 'global.anthropic.claude-opus-5-5' }, 'a global inference profile'],
  [{ AI_BEDROCK_MODEL: 'us.anthropic.claude-opus-5-5' }, 'a US inference profile'],
  [{ AI_BEDROCK_MODEL: 'apac.anthropic.claude-opus-5-5' }, 'an APAC inference profile'],
]) {
  configure(over);
  const seen = stubFetch([]);
  const e = await thrown(() => ask('Hi', { route: 'eu' }));
  ok(e instanceof model.ModelUnavailableError && e.reason === 'route' && seen.length === 0, `eu with ${why} must be ModelUnavailableError("route") with no request`);
}
configure();

if (!installed) {
  // The owner's fallback: the package could not be installed, so the eu route stays "not
  // configured" and docs/HUMAN_TODO.md says so.
  ok(readFileSync('docs/HUMAN_TODO.md', 'utf8').includes('@ai-sdk/amazon-bedrock'), '@ai-sdk/amazon-bedrock is not installed and docs/HUMAN_TODO.md has no line saying so');
  const seen = stubFetch([]);
  const e = await thrown(() => ask('Hi', { route: 'eu' }));
  ok(e instanceof model.ModelUnavailableError && e.reason === 'route' && seen.length === 0, 'without @ai-sdk/amazon-bedrock the eu route must be ModelUnavailableError("route") with no request');
} else {
  setEnv('AI_FALLBACK_MODEL', 'fallback-model');
  let seen = stubFetch([
    () => message({ model: 'eu.anthropic.claude-opus-5-5', stop: 'end_turn', content: [{ type: 'text', text: 'eu ok' }] }),
    () => message({ model: 'eu.anthropic.claude-opus-5-5', stop: 'refusal', content: [] }),
  ]);
  t = await ask('Hi', { route: 'eu' });
  const first = seen[0] ?? { url: '', body: {}, headers: {} };
  ok(first.url === 'https://bedrock-runtime.eu-central-1.amazonaws.com/model/eu.anthropic.claude-opus-5-5/invoke', `eu request went to ${first.url}`);
  const auth = String(first.headers.authorization ?? '');
  ok(auth.startsWith('AWS4-HMAC-SHA256') && auth.includes('Credential=AKIDCHECKEU/') && auth.includes('/eu-central-1/bedrock/'), `eu request is not SigV4-signed with AI_BEDROCK_ACCESS_KEY_ID in eu-central-1: ${auth.slice(0, 80)}`);
  ok(!first.headers['x-amz-security-token'] && !JSON.stringify(first.headers).includes('wrong'), 'an AWS_* variable reached the eu request');
  ok(first.body.output_config?.effort === 'high' && first.body.max_tokens === 1024, 'eu request lacks the task effort or output limit');
  ok(JSON.stringify(first.body.system ?? '').includes('cache_control'), 'eu request: the system text is not marked for caching');
  ok(t.text === 'eu ok' && t.stop === 'end' && t.model === 'eu.anthropic.claude-opus-5-5', `eu turn: ${JSON.stringify({ text: t.text, stop: t.stop, model: t.model })}`);
  t = await ask('Hi', { route: 'eu' });
  ok(seen.length === 2 && t.stop === 'refusal', 'eu refusal without AI_BEDROCK_FALLBACK_MODEL must not be asked again (AI_FALLBACK_MODEL belongs to the default route)');
  setEnv('AI_BEDROCK_FALLBACK_MODEL', 'eu.anthropic.claude-fallback');
  seen = stubFetch([
    () => message({ model: 'eu.anthropic.claude-opus-5-5', stop: 'refusal', content: [] }),
    () => message({ model: 'eu.anthropic.claude-fallback', stop: 'end_turn', content: [{ type: 'text', text: 'fb' }] }),
  ]);
  t = await ask('Hi', { route: 'eu' });
  ok(seen.length === 2 && seen[1].url === 'https://bedrock-runtime.eu-central-1.amazonaws.com/model/eu.anthropic.claude-fallback/invoke', 'the eu fallback must stay on Bedrock with AI_BEDROCK_FALLBACK_MODEL');
  ok(t.model === 'eu.anthropic.claude-fallback' && t.stop === 'end', `eu fallback turn: ${t.stop} by ${t.model}`);
  // A Bedrock-only deployment: no Anthropic key; eu works, the default route is not configured.
  setEnv('ANTHROPIC_API_KEY', undefined);
  seen = stubFetch([() => message({ model: 'eu.anthropic.claude-opus-5-5', stop: 'end_turn', content: [{ type: 'text', text: 'eu only' }] })]);
  t = await ask('Hi', { route: 'eu' });
  ok(t.text === 'eu only' && seen.length === 1, 'with only the Bedrock settings the eu route must answer live');
  seen = stubFetch([]);
  const e = await thrown(() => ask('Hi'));
  ok(e instanceof model.ModelUnavailableError && e.reason === 'route' && seen.length === 0, 'with only the Bedrock settings the default route must be ModelUnavailableError("route") with no request');
  const overloaded = () =>
    new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after-ms': '0' } });
  seen = stubFetch(Array.from({ length: 6 }, () => overloaded));
  const p = await thrown(() => ask('Hi', { route: 'eu' }));
  ok(p instanceof model.ModelUnavailableError && p.reason === 'provider', `a throttled Bedrock gives ${p?.constructor?.name} ${p?.reason}`);
  ok(seen.every((s) => s.url.startsWith('https://bedrock-runtime.eu-central-1.amazonaws.com/')), 'a failing eu call went elsewhere');
}
clear();

finish('T13CS08');
