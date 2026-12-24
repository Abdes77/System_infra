// Track TVSP2, planner's check from TVSP2S06c on (not a builder file; protected in every step).
// The layout TVSP2S06 chose stays as TVSP2S06 committed it (its last `TVSP2S06…: `
// commit, a rescue step's included; TVSP2S06c and TVSP2S06d are steps of their own that must keep the
// layout too, so their commits never count as it):
// - in vitest.config.ts the part from the first `export class SlowFirstSequencer` or
//   `export function workersFor` to the end of the file (the sequencer, the worker count, the
//   pool and the projects; the isolation lists and the detector above it may still change);
// - tools/verify.mjs, tools/verify-run.mjs, tools/db/global-setup.mjs, tools/db/lib.mjs whole.
// A merge of main after it (23 December 2026) moves the reference to the merge commit, and only as far
// as main itself moved these files. For each such merge, in order:
// - the branch it merged into still had the layout of the reference before it;
// - what the merge commit holds is what git makes of the two sides without anybody's hand
//   (`git merge-tree`), or, where the two sides conflicted in the layout, exactly the text named in
//   RESOLVED (by its hash; the resolution is in autobuild/reports/TVSP2-merge-main.md and reviewed there).
// So a change of the layout hidden in a merge fails, as does one made after it.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** The conflicts in these files, by the main merged (its commit) and the file: sha256 of the resolution. */
const RESOLVED = {
  d156b873fd84499d6c27f1d1a0eda8c3990012b0: {
    // main's three migrations at the same time, after this track's hold on the test databases
    'tools/db/global-setup.mjs': '1a7b5c28aeeb15b757e92ac6593c9ae6a6b97038b194569533fb590c4d3fad7e',
    // main's `asPostgres`, called by `psql` with this track's `settings`
    'tools/db/lib.mjs': '1f90e01f68b938b8ad3a7f04d0bc503810710c5935e1e624cd14356cc61081e1',
  },
  cc46312274927f44842287db244f3037f140ed7f: {
    // main's rebuild of a grown test database in place of this track's compaction and its hold; of
    // this track only the delete of old rows (`deleteOldRows`) is left
    'tools/db/global-setup.mjs': '5d41070c9399d72b647518e7f353a58757c7af41588d44c8b52cfa5e4829ca96',
    // main's file as it is
    'tools/db/lib.mjs': '109efc385ae3c348a9f42a8c023a198bc84a841f3a895798debce9af8e0b0de4',
  },
};
const FILES = ['tools/verify.mjs', 'tools/verify-run.mjs', 'tools/db/global-setup.mjs', 'tools/db/lib.mjs'];
const CONFIG = 'vitest.config.ts';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const s06 = git(['log', '--no-merges', '--format=%H %s', '--grep=^TVSP2S06[a-z]*: '])
  .split('\n')
  .filter((l) => /^\S+ TVSP2S06[a-z]*: /.test(l) && !/^\S+ TVSP2S06[cd]: /.test(l))[0]
  ?.split(' ')[0];
if (!s06) {
  console.error('layout-frozen: no commit "TVSP2S06…: " yet; this check runs from TVSP2S06c on');
  process.exit(1);
}
const MARK = /^export (class SlowFirstSequencer|function workersFor)\b/m;
/** What of a file is the layout, from its text (null: no such file). */
const layoutOf = (f, text) => {
  if (f !== CONFIG || text === null) return text;
  const m = MARK.exec(text);
  return m ? text.slice(m.index) : null;
};
const at = (tree, f) => {
  const r = spawnSync('git', ['show', `${tree}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return r.status === 0 ? r.stdout : null;
};
const here = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return null;
  }
};
const short = (rev) => rev.slice(0, 12);
const bad = [];

// The merges of main since TVSP2S06, oldest first: `<merge> <branch> <main>`.
const merges = git([
  'log', '--first-parent', '--merges', '--reverse', '--extended-regexp', '--format=%H %P',
  "--grep=^Merge (remote-tracking branch 'origin/main'|branch 'main'|origin/main)", `${s06}..HEAD`,
])
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split(' '));

let reference = s06;
for (const [merge, branch, main] of merges) {
  const r = spawnSync('git', ['merge-tree', '--write-tree', '--name-only', branch, main], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0 && r.status !== 1) {
    bad.push(`git merge-tree ${short(branch)} ${short(main)} failed: ${r.stderr}`);
    break;
  }
  const [tree, ...rest] = r.stdout.split('\n');
  const conflicted = new Set(rest.slice(0, rest.indexOf('')));
  for (const f of [CONFIG, ...FILES]) {
    if (layoutOf(f, at(branch, f)) !== layoutOf(f, at(reference, f)))
      bad.push(`${f} at ${short(branch)}, before the merge ${short(merge)}, differs from ${short(reference)}`);
    const merged = at(merge, f);
    const byGit = layoutOf(f, at(tree, f));
    if (!conflicted.has(f) || (byGit !== null && !/^<{7} /m.test(byGit))) {
      if (layoutOf(f, merged) !== byGit)
        bad.push(`${f}: the merge ${short(merge)} holds more than main's own change of it`);
    } else {
      const named = RESOLVED[main]?.[f];
      if (!named) bad.push(`${f}: a conflict in the merge ${short(merge)} that RESOLVED does not name`);
      else if (merged === null || createHash('sha256').update(merged).digest('hex') !== named)
        bad.push(`${f}: the merge ${short(merge)} does not hold the resolution RESOLVED names`);
    }
  }
  reference = merge;
}
for (const f of [CONFIG, ...FILES]) {
  const now = layoutOf(f, here(f));
  if (f === CONFIG && now === null) bad.push(`${f}: no "export class SlowFirstSequencer" or "export function workersFor"`);
  else if (now !== layoutOf(f, at(reference, f)))
    bad.push(`${f}${f === CONFIG ? ': the sequencer, workers, pool or projects part' : ''} differs from ${short(reference)}`);
}
if (bad.length) {
  console.error(`layout-frozen check failed against ${short(s06)}${merges.length ? ` and ${merges.length} merge(s) of main` : ''}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `layout-frozen ok: the layout of TVSP2S06 (${short(s06)})${merges.length ? `, with main's own changes up to ${merges.map((m) => short(m[2])).at(-1)} (merge ${short(reference)})` : ''}`,
);
