// Track T13D, the owner's rules as a command (run with plain node from the repository root):
// - no new browser test and no new screen: e2e/ and the Playwright configurations unchanged; the
//   chat block's screen files unchanged and no answer-part components (UI_DEFERRED.md, rule 16);
// - no own AI harness: `ai` and `@ai-sdk/anthropic` stay, no @anthropic-ai package, no second
//   adapter; the loop in ai/loop.ts calls the model only through askModel of adapters/model.ts;
// - migrations of this track only in the block 1320 to 1329, tenant, additive files.
import { readdirSync, statSync } from 'node:fs';
import { addedSince, atBase, bad, changedSince, finish, has, ok, read } from './t13d-lib.mjs';

// No browser test, no screen.
const e2e = changedSince([
  'e2e',
  'playwright.config.ts',
  'playwright.perf.config.ts',
  'playwright.pwa.config.ts',
]);
ok(e2e.length === 0, `browser tests or their configuration changed (none allowed): ${e2e.join(', ')}`);
const screens = changedSince([
  'packages/blocks/src/blocks/chat/Component.tsx',
  'packages/blocks/src/blocks/chat/definition.ts',
  'packages/blocks/src/blocks/chat/settings.ts',
  'packages/blocks/src/blocks/chat/parts',
]);
ok(screens.length === 0, `the chat block's screen changed or answer-part components were added (deferred to UI_DEFERRED.md): ${screens.join(', ')}`);

// No own harness.
const server = JSON.parse(read('packages/server/package.json'));
const deps = { ...server.dependencies, ...server.devDependencies };
ok(Boolean(deps.ai), 'packages/server/package.json: "ai" must stay');
ok(Boolean(deps['@ai-sdk/anthropic']), 'packages/server/package.json: "@ai-sdk/anthropic" must stay');
const manifests = ['package.json', 'pnpm-workspace.yaml'];
for (const dir of ['packages', 'apps']) {
  for (const p of readdirSync(dir)) manifests.push(`${dir}/${p}/package.json`);
}
for (const f of manifests) {
  if (has(f) && /@anthropic-ai\//.test(read(f))) bad.push(`${f} names an @anthropic-ai package (owner: reuse the AI SDK)`);
}
ok(!has('packages/server/src/adapters/model'), 'packages/server/src/adapters/model/ exists: no second adapter');
ok(/generateText/.test(read('packages/server/src/adapters/model.ts')), 'adapters/model.ts no longer calls generateText');
// Every file of packages/server/src/ai/ and procedures/ai.ts reaches the model only through
// askModel: no SDK call, no provider package, no network call of its own. A file that is exactly
// main's (another track's, merged in) is not this track's work and is left to main's own checks.
const aiFiles = [
  ...readdirSync('packages/server/src/ai', { recursive: true })
    .map(String)
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .map((f) => `packages/server/src/ai/${f}`),
  'packages/server/src/procedures/ai.ts',
].filter((f) => has(f) && statSync(f).isFile());
for (const f of aiFiles) {
  const text = read(f);
  if (text === atBase(f)) continue;
  for (const banned of ['generateText(', 'streamText(', 'runModelSteps(', 'fetch(', '@ai-sdk/', "from 'ai'", "from 'ai/", '@anthropic-ai/']) {
    ok(!text.includes(banned), `${f} uses ${banned}: the model is called only through askModel of adapters/model.ts`);
  }
}
// No new screen: no .tsx file added under the browser packages and apps since the track's start.
const appSrc = readdirSync('apps').map((a) => `apps/${a}/src`).filter(has);
const newTsx = addedSince(['packages/blocks/src', 'packages/runtime/src', ...appSrc]).filter((f) => f.endsWith('.tsx'));
ok(newTsx.length === 0, `new .tsx files (no new screen until the owner's mockups): ${newTsx.join(', ')}`);
if (has('packages/server/src/ai/loop.ts')) {
  const loop = read('packages/server/src/ai/loop.ts');
  ok(/import[^;]*\baskModel\b[^;]*from '\.\.\/adapters\/model\.ts'/s.test(loop), "ai/loop.ts must import askModel from '../adapters/model.ts' (the tests mock that path)");
  ok(/export (async )?function runAsk\b/.test(loop), 'ai/loop.ts must export runAsk');
  const procedures = read('packages/server/src/procedures/ai.ts');
  ok(!/function runAsk\b/.test(procedures), 'procedures/ai.ts still defines runAsk; it moves to ai/loop.ts and is re-exported');
  ok(/\brunAsk\b/.test(procedures) && /\bTOOLS\b/.test(procedures) && /\bSYSTEM_PROMPT\b/.test(procedures), 'procedures/ai.ts must re-export runAsk, TOOLS and SYSTEM_PROMPT');
}

// Migrations: only 1320 to 1329, tenant, new files; no online step.
const changedMigrations = changedSince(['packages/db/migrations', 'packages/db/online']);
const added = new Set(addedSince(['packages/db/migrations', 'packages/db/online']));
for (const f of changedMigrations) {
  const name = f.split('/').pop() ?? '';
  ok(added.has(f), `${f}: an existing migration changed (migrations are additive files)`);
  ok(f.startsWith('packages/db/migrations/tenant/') && /^132\d_[a-z0-9_]+\.sql$/.test(name), `${f}: this track adds tenant migrations 1320 to 1329 only, and no online step`);
}

finish('t13d owner rules');
