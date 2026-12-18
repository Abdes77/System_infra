// Track TVSP2, planner's helper (not a builder file; protected in every step).
// node autobuild/checks/tree-id.mjs [<commit>]
// Prints `tree: <hash>`: a git tree hash of the repository's content without `autobuild/` and
// `docs/` (the reports, plans and documents a run does not depend on). Without an argument it is
// the working tree as it is (tracked and untracked, ignored files left out); with a commit, that
// commit's content. The same content gives the same hash whatever was committed, so a run log that
// carries this line (the run scripts append it) can be matched with the tree at gate time.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function treeId(commit = null) {
  const dir = mkdtempSync(join(tmpdir(), 'tvsp2-tree-'));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
  const git = (args) => execFileSync('git', args, { env, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
  try {
    git(['read-tree', commit ?? 'HEAD']);
    if (!commit) git(['add', '-A', '--', '.']);
    git(['rm', '-r', '--cached', '-q', '--ignore-unmatch', '--', 'autobuild', 'docs']);
    return git(['write-tree']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`tree: ${treeId(process.argv[2] || null)}`);
