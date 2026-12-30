// Track TVSP2, planner's check helper. Prints the commit the track's checks compare against: the
// last `main` merged into this branch, so only the track's own changes are judged (replanned on
// 22 December 2026; before it was the plan commit, and every change of main counted as the
// track's). It is the merge base of HEAD and origin/main. When origin/main has moved but is not
// merged, the merge base stays where it was; after the next merge of main it moves with it. A commit
// titled as a merge of main whose second parent is not on origin/main is refused.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0;

/**
 * The merges of main into this branch, oldest first (`range`: only those of it): `{ merge, branch, main }`,
 * the commit and its two parents. The title alone proves nothing: what was merged must be a commit of
 * main, an ancestor of origin/main. So a local ref origin/main older than the last merge must be fetched.
 */
export function mainMerges(range = 'HEAD') {
  return git([
    'log', '--first-parent', '--merges', '--reverse', '--extended-regexp', '--format=%H %P',
    "--grep=^Merge (remote-tracking branch 'origin/main'|branch 'main'|origin/main)", range,
  ])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split(' '))
    .map(([merge, branch, main, ...more]) => {
      if (!main || more.length || !isAncestor(main, 'origin/main'))
        throw new Error(`base: ${merge.slice(0, 12)} is titled as a merge of main, but what it merged is not on origin/main`);
      return { merge, branch, main };
    });
}

/** The last merge commit of main into this branch: `{ merge, main }` (its second parent), or null. */
export const lastMainMerge = () => mainMerges().at(-1) ?? null;

let base = null;
/** The last merged main (the name is kept from the plan this replaces). */
export function planBase() {
  if (base) return base;
  const r = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8' });
  const byRef = r.status === 0 ? r.stdout.trim() : null;
  const merged = lastMainMerge()?.main ?? null;
  if (byRef && merged) base = isAncestor(byRef, merged) ? merged : byRef;
  else base = byRef ?? merged;
  if (!base) throw new Error('base: neither origin/main nor a merge of main was found');
  return base;
}

/**
 * Paths changed since `rev` (committed or in the working tree) plus untracked files, by pathspec;
 * an entry starting with `!` excludes those paths from the whole listing.
 */
export function changedSince(rev, pathspecs) {
  const spec = pathspecs.map((p) => (p.startsWith('!') ? `:(top,glob,exclude)${p.slice(1)}` : `:(top,glob)${p}`));
  return [
    ...new Set(
      [
        ...git(['diff', '--name-only', rev, '--', ...spec]).split('\n'),
        ...git(['ls-files', '--others', '--exclude-standard', '--', ...spec]).split('\n'),
      ].filter(Boolean),
    ),
  ].sort();
}

/** The commits of a step (`<step>: …`, its build and its review), newest first; never a merge. */
export const stepCommits = (step) =>
  git(['log', '--no-merges', '--format=%H', `--grep=^${step}: `]).split('\n').filter(Boolean);

/** Where a step stands in autobuild/state.json: `before`, `open` (the running step) or `done`. */
export function stepPhase(step) {
  const s = existsSync('autobuild/state.json') ? JSON.parse(readFileSync('autobuild/state.json', 'utf8')) : null;
  if (!s) return stepCommits(step).length ? 'done' : 'before';
  if (s.steps?.[step]?.status === 'done') return 'done';
  return s.current?.id === step ? 'open' : 'before';
}

/**
 * The files a step changed itself: those of its own commits and, unless it is done, the working
 * tree against HEAD. A merge of main between its build and its review is not counted.
 */
export function stepChanged(step) {
  const files = new Set();
  for (const c of stepCommits(step))
    for (const f of git(['show', '--name-only', '--format=', c]).split('\n').filter(Boolean)) files.add(f);
  if (stepPhase(step) !== 'done') for (const f of changedSince('HEAD', ['**'])) files.add(f);
  return [...files].filter((f) => !f.startsWith('autobuild/') && !f.startsWith('.tmp/')).sort();
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(planBase());
