// Track T13C, check of the documents (T13CS10, Q13.34). Plain node. Each document gets its added
// section; the words each must hold are the facts a reader acts on.
import { readFileSync } from 'node:fs';

const bad = [];
const read = (f) => readFileSync(f, 'utf8');
/** The text under the first heading line matching `re`, up to the next heading of that level. */
function section(file, re) {
  const lines = read(file).split('\n');
  const at = lines.findIndex((l) => re.test(l));
  if (at < 0) {
    bad.push(`${file}: no heading matching ${re}`);
    return '';
  }
  const level = lines[at].match(/^#+/)?.[0].length ?? 2;
  const end = lines.findIndex((l, i) => i > at && new RegExp(`^#{1,${level}} `).test(l));
  return lines.slice(at + 1, end < 0 ? undefined : end).join('\n');
}
function needs(file, text, words) {
  for (const w of words) if (!text.includes(w)) bad.push(`${file}: the T13C text does not mention ${w}`);
}

needs('docs/ARCHITECTURE.md', section('docs/ARCHITECTURE.md', /^#+ .*\(track T13C\)\s*$/), [
  'adapters/model.ts', 'askModel', 'askText', 'generateText', '@ai-sdk/amazon-bedrock', 'ai.route_eu',
  'AI_TASK_SETTINGS', 'AI_TASK_OVERRIDES', 'AI_FALLBACK_MODEL', 'AI_DECLINED', 'AI_UNAVAILABLE',
  'ai_input_tokens', 'ai_cache_read_tokens', 'ai_tokens.chat', 'costOf', 'ai-eval', 'kpi:ai', 'ai-tasks',
]);
needs('docs/HOWTO.md', section('docs/HOWTO.md', /^## Add an AI task\s*$/), ['AI_TASKS', 'AI_TASK_SETTINGS', 'cases/', "'default'"]);
needs('docs/HOWTO.md', section('docs/HOWTO.md', /^## Run the AI evaluation\s*$/), ['pnpm ai:eval', '--live', '--models', '--efforts', '--repeat', 'docs/ai-eval/', 'pnpm kpi:ai']);
needs('docs/HOWTO.md', section('docs/HOWTO.md', /^## Use a cheaper model for an AI task\s*$/), ['evidence', 'docs/ai-eval/', 'ai-tasks', 'three', 'AI_TASK_OVERRIDES']);
needs('docs/RUNBOOK.md', section('docs/RUNBOOK.md', /^#+ .*\(track T13C\)\s*$/), [
  'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES', 'ai-task-overrides-invalid', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID', 'AI_BEDROCK_SECRET_ACCESS_KEY', 'AI_BEDROCK_FALLBACK_MODEL', 'ai.route_eu', 'AI_UNAVAILABLE',
]);
const todo = read('docs/HUMAN_TODO.md');
for (const w of ['pnpm ai:eval --task chat --live --models default --efforts high,medium --repeat 3', 'eu-central-1', 'bedrock:InvokeModel'])
  if (!todo.includes(w)) bad.push(`docs/HUMAN_TODO.md lacks ${w}`);
const env = read('.env.example');
for (const v of ['AI_TASK_OVERRIDES', 'AI_FALLBACK_MODEL', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL', 'AI_BEDROCK_ACCESS_KEY_ID', 'AI_BEDROCK_SECRET_ACCESS_KEY', 'AI_BEDROCK_FALLBACK_MODEL']) {
  const m = env.match(new RegExp(`(^#.*\\n)+${v}=`, 'm'));
  if (!m) bad.push(`.env.example: ${v} has no comment line above it`);
}
const decisions = read('docs/DECISIONS.md').split(/^## Final build, track T13C\s*$/m)[1]?.split(/^## /m)[0] ?? '';
if (!decisions) bad.push('docs/DECISIONS.md: no section "## Final build, track T13C"');
for (const w of [
  'reuse existing askModel and the AI SDK instead of port to @anthropic-ai/sdk',
  '@ai-sdk/amazon-bedrock',
  'reuse existing UsageCounters',
  'reuse existing vitest',
  'AI_BEDROCK_FALLBACK_MODEL',
])
  if (!decisions.includes(w)) bad.push(`docs/DECISIONS.md, T13C section: no line with "${w}"`);
const report = section('docs/BUILD_REPORT.md', /^#+ .*\(track T13C\)\s*$/);
needs('docs/BUILD_REPORT.md', report, ['KX1', 'KX2', 'KX3', 'K1', 'K2', 'not verified']);

if (bad.length) {
  console.error(`T13C documents check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('T13C documents check ok');
