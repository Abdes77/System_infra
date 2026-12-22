// Track T13E, the owner's rules for this track (planner's check; plain node; not product code).
// Run from the repository root. Compares the working tree with `git merge-base HEAD origin/main`:
//   - no browser test is added or changed (e2e/ is unchanged; owner, 10 December 2026);
//   - no new screen: no file under packages/builder/src/assist/ and no new .tsx file under any
//     packages/*/src or apps/*/src (owner, 9 December 2026; Q13.57 and Q13.62 are deferred);
//   - a migration or online step, if one was truly needed, is numbered 1340 to 1349;
//   - no own AI harness and no second adapter: no @anthropic-ai/* dependency in any package.json,
//     and packages/server/src/ai/builder-help.ts (once it exists) runs its model steps through
//     the adapter's runModelSteps and never calls generateText itself (owner, 14 December 2026);
//   - nothing named staff in packages/server/src/ai-limit.ts (the staff limit lives in server-admin);
//   - the deferred screens keep their row in autobuild/UI_DEFERRED.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, mergeBase } from './t13e-lib.mjs';

const base = mergeBase();
const lines = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean);
/** Paths changed against the merge base (committed or not) and untracked paths, under `paths`. */
function changed(paths, filter = 'ACDMRT') {
  const committed = lines(git(['diff', '--name-only', `--diff-filter=${filter}`, base, '--', ...paths]));
  const untracked = lines(git(['ls-files', '--others', '--exclude-standard', '--', ...paths]));
  return [...new Set([...committed, ...untracked])];
}

const bad = [];
const e2e = changed(['e2e']);
if (e2e.length) bad.push(`e2e/ changed (no browser test may be added or changed): ${e2e.join(', ')}`);

const assist = changed(['packages/builder/src/assist']);
if (assist.length) bad.push(`a screen was built under packages/builder/src/assist (deferred, Q13.57): ${assist.join(', ')}`);
const added = changed(['packages', 'apps'], 'A').filter((p) => /^(packages|apps)\/[^/]+\/src\/.*\.tsx$/.test(p));
if (added.length) bad.push(`new .tsx files (no new screens until the owner's mockups): ${added.join(', ')}`);

for (const m of changed(['packages/db/migrations', 'packages/db/online'], 'A')) {
  const name = m.split('/').pop() ?? '';
  if (!/^134\d[_-]/.test(name)) bad.push(`${m}: a migration or online step of T13E is numbered 1340 to 1349`);
}

const manifests = ['package.json'];
for (const dir of ['packages', 'apps']) {
  if (!existsSync(dir)) continue;
  for (const d of readdirSync(dir)) {
    const f = join(dir, d, 'package.json');
    if (existsSync(f)) manifests.push(f);
  }
}
for (const f of manifests) {
  if (/"@anthropic-ai\//.test(readFileSync(f, 'utf8'))) bad.push(`${f}: names an @anthropic-ai/* package (the adapter stays on ai and @ai-sdk/anthropic)`);
}

const help = 'packages/server/src/ai/builder-help.ts';
if (existsSync(help)) {
  const src = readFileSync(help, 'utf8');
  if (!/\brunModelSteps\b/.test(src)) bad.push(`${help}: does not run its model steps through runModelSteps of adapters/model.ts`);
  if (/\bgenerateText\s*\(|\bstreamText\s*\(/.test(src)) bad.push(`${help}: calls the AI SDK directly instead of through the adapter`);
}
const limit = 'packages/server/src/ai-limit.ts';
if (existsSync(limit) && /staff/i.test(readFileSync(limit, 'utf8').replace(/^\s*\/\/.*$/gm, ''))) {
  bad.push(`${limit}: names staff in code (the staff limit and key live in packages/server-admin)`);
}

if (!/^\| T13E \|/m.test(readFileSync('autobuild/UI_DEFERRED.md', 'utf8'))) bad.push('autobuild/UI_DEFERRED.md lost its T13E row');

if (bad.length) {
  console.error(`T13E owner check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`T13E owner check ok (against the merge base ${base.slice(0, 10)})`);
