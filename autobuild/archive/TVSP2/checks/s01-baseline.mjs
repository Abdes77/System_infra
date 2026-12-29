// Track TVSP2, planner's check of the baseline TVSP2S01 writes (not a builder file; protected in
// every step). tools/test/count-baseline.json: at least 950 files and 33,500 tests; `tests` is the
// sum of the files and of each file's names; keys are repository-relative `*.test.ts(x)` paths;
// sources are existing reports under .tmp/tvsp2/; and `commit` (the short HEAD `count.mjs --write`
// recorded) is the plan commit or a later one with the same code: the plan commit is its ancestor
// and nothing outside `autobuild/` differs between them (ab.mjs commits only its own files after
// the plan commit).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { planBase } from './base.mjs';

const b = JSON.parse(readFileSync('tools/test/count-baseline.json', 'utf8'));
const base = planBase();
const f = Object.entries(b.files || {});
const t = f.reduce((s, [, v]) => s + v.tests, 0);
const bad = [];
if (f.length < 950) bad.push(`only ${f.length} files`);
if (t < 33500) bad.push(`only ${t} tests`);
if (t !== b.tests) bad.push(`tests ${b.tests} is not the sum of the files ${t}`);
if (!f.every(([k]) => /^(apps|packages|tools)\/.+\.test\.tsx?$/.test(k))) bad.push('a file key is not a repository-relative test path');
for (const [k, v] of f) {
  const n = Object.values(v.names || {}).reduce((s, x) => s + x[0], 0);
  if (n !== v.tests) {
    bad.push(`${k}: names count ${n} is not tests ${v.tests}`);
    break;
  }
}
if (!Array.isArray(b.sources) || !b.sources.length || !b.sources.every((s) => s.startsWith('.tmp/tvsp2/') && existsSync(s)))
  bad.push('sources must be existing reports under .tmp/tvsp2/');
const commit = typeof b.commit === 'string' && /^[0-9a-f]{7,40}$/.test(b.commit) ? b.commit : null;
if (!commit) bad.push(`no commit (${b.commit})`);
else {
  const anc = spawnSync('git', ['merge-base', '--is-ancestor', base, commit]);
  if (anc.status !== 0) bad.push(`the plan commit ${base.slice(0, 12)} is not an ancestor of the baseline's commit ${commit}`);
  else {
    const diff = spawnSync('git', ['diff', '--quiet', base, commit, '--', '.', ':(exclude)autobuild']);
    if (diff.status !== 0) {
      const names = execFileSync('git', ['diff', '--name-only', base, commit, '--', '.', ':(exclude)autobuild'], { encoding: 'utf8' }).trim();
      bad.push(`the baseline's commit ${commit} differs from the plan commit outside autobuild/: ${names.split('\n').slice(0, 5).join(', ')}`);
    }
  }
}
if (bad.length) {
  console.error(`count-baseline: ${bad.join('; ')}`);
  process.exit(1);
}
console.log(`baseline ok: ${f.length} files, ${t} tests, commit ${commit} (same code as the plan commit ${base.slice(0, 12)})`);
