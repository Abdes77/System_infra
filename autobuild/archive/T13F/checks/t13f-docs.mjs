// Track T13F, planner's check of the documents (T13FS05; Q13.88). Run with
// `node autobuild/checks/t13f-docs.mjs`. Against the merge base with origin/main (fetched when
// missing): docs/ARCHITECTURE.md, docs/HOWTO.md, docs/THREAT_MODEL.md and docs/DECISIONS.md lost
// no line (added lines only), and their added lines name what Q13.88 asks for. Not product code;
// builders never edit it.
import { execFileSync } from 'node:child_process';

const bad = [];
const ok = (cond, message) => {
  if (!cond) bad.push(message);
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

let base = '';
for (let attempt = 0; attempt < 2 && !base; attempt++) {
  try {
    base = git('merge-base', 'HEAD', 'origin/main').trim();
  } catch {
    try {
      git('fetch', '-q', '--deepen=500', 'origin', 'main');
    } catch {}
  }
}
if (!base) {
  console.error('t13f-docs: origin/main or the merge base is missing');
  process.exit(1);
}

const want = {
  'docs/ARCHITECTURE.md': ['workflows.ai', 'workflow.step', 'askText', 'steps/ai.ts', 'ai_invalid_output', 'QUOTA_SITES'],
  'docs/HOWTO.md': ['steps/ai.ts', 'defineStepRunner', 'cases/workflow-step/', '--task workflow.step'],
  'docs/THREAT_MODEL.md': ['workflows.ai', 'principal'],
  'docs/DECISIONS.md': ['T13FS01', 'T13FS02a', 'T13FS02b', 'T13FS03'],
};
for (const [file, words] of Object.entries(want)) {
  const diff = git('diff', '--unified=0', base, '--', file);
  const lines = diff.split('\n');
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
  ok(removed.length === 0, `${file}: ${removed.length} line(s) removed or changed; only added lines are allowed`);
  ok(added.length > 0, `${file}: no line added`);
  for (const w of words) ok(added.includes(w), `${file}: no added line names "${w}"`);
}

if (bad.length) {
  console.error(`t13f-docs: ${bad.length} problem(s)`);
  for (const m of bad) console.error(`- ${m}`);
  process.exit(1);
}
console.log('t13f-docs: ok');
