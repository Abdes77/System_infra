// Track T13C, the owner's rules (17 December 2026) as a command: no own AI harness and no second
// adapter. `ai` and `@ai-sdk/anthropic` stay; `@anthropic-ai/*` is never added; the adapter is
// extended in place (no packages/server/src/adapters/model/ folder); no migration of the T13C
// block (1310-1319). Run with plain node.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const bad = [];
const read = (f) => readFileSync(f, 'utf8');
const server = JSON.parse(read('packages/server/package.json'));
const deps = { ...server.dependencies, ...server.devDependencies };
if (deps.ai !== 'catalog:') bad.push('packages/server/package.json: "ai" must stay ("catalog:")');
if (deps['@ai-sdk/anthropic'] !== 'catalog:')
  bad.push('packages/server/package.json: "@ai-sdk/anthropic" must stay ("catalog:")');
for (const f of ['pnpm-workspace.yaml', 'package.json', ...readdirSync('packages').map((p) => `packages/${p}/package.json`)]) {
  if (existsSync(f) && /@anthropic-ai\//.test(read(f))) bad.push(`${f}: names an @anthropic-ai package (owner: no own harness, reuse the AI SDK)`);
}
if (existsSync('packages/server/src/adapters/model'))
  bad.push('packages/server/src/adapters/model/ exists: extend adapters/model.ts in place, no second adapter or provider layer');
const model = read('packages/server/src/adapters/model.ts');
if (!/from 'ai'/.test(model)) bad.push("adapters/model.ts no longer imports from 'ai' (generateText)");
if (!/generateText/.test(model)) bad.push('adapters/model.ts no longer calls generateText');
const migrations = [];
const walk = (d) => {
  if (!existsSync(d)) return;
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) walk(`${d}/${e.name}`);
    else if (/^131\d[_-]/.test(e.name)) migrations.push(`${d}/${e.name}`);
  }
};
walk('packages/db/migrations');
walk('packages/db/online');
if (migrations.length) bad.push(`no migration or online step in this track: ${migrations.join(', ')}`);
if (bad.length) {
  console.error(`t13c owner rules failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('t13c owner rules ok');
