// Track TVSP2, planner's check helper (copied from autobuild/archive/TVSP/checks/base.mjs and
// adapted): prints the commit the track's checks compare against: the plan commit
// (`autobuild: plan for erp-final-TVSP2 (…)`); else the parent of the first step commit
// (`TVSP2S01: …`), i.e. the tree as planned; else HEAD (no step committed yet, so HEAD is the
// planned tree and the working tree holds only the running step's changes).
import { execFileSync } from 'node:child_process';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const first = (args) => git(args).split('\n').filter(Boolean)[0];
export function planBase() {
  // "erp-final-TVSP2 (" so that TVSP's own plan commit ("erp-final-TVSP (") never matches.
  const plan = first(['log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TVSP2 (']);
  if (plan) return plan;
  const step = first(['log', '--reverse', '--format=%H', '--grep=^TVSP2S[0-9][0-9]*[a-z]*: ']);
  return step ? first(['rev-parse', `${step}^`]) : first(['rev-parse', 'HEAD']);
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

if (import.meta.url === `file://${process.argv[1]}`) console.log(planBase());
