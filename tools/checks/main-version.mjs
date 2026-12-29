// A file as `main` has it, for a check that compares this tree with `main`. Git only, never the
// network: `origin/main` is whatever the last fetch left. A root that is not the top folder of a
// repository (a fixture sits inside this one) never reads this repository: its `main/<path>` is
// main's version.
// Both functions give { state: 'present', text }, { state: 'absent' } (main has no such file) or
// { state: 'unknown', why } (it cannot be said: no ref, no common commit, no git).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRepositoryRoot } from './frozen.mjs';

const MAIN = 'refs/remotes/origin/main';
const unknown = (why) => ({ state: 'unknown', why });

function git(root, args) {
  // A partial clone would fetch a missing object: no transport is allowed.
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' };
  // A git hook sets these: git would then read that repository, whatever the root is.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete env[name];
  return spawnSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 28 });
}

/** The file of a root that is no repository, or why this root has none. */
function besideTheTree(root, path) {
  const file = join(root, 'main', path);
  if (existsSync(file)) return { state: 'present', text: readFileSync(file, 'utf8') };
  return unknown(
    git(root, ['--version']).status === 0 ? "the root is not a repository's top folder" : 'no git',
  );
}

function fileAt(root, commit, path) {
  const tree = git(root, ['ls-tree', commit, '--', path]);
  if (tree.status !== 0) return unknown('a git object is missing');
  if (tree.stdout === '') return { state: 'absent' };
  const blob = git(root, ['cat-file', 'blob', tree.stdout.split(/\s+/)[2]]);
  return blob.status === 0
    ? { state: 'present', text: blob.stdout }
    : unknown('a git object is missing');
}

function fromMain(root, path, commitOf) {
  // `.git` is asked for too: with GIT_DIR set, git calls any folder the top of that repository.
  if (!existsSync(join(root, '.git')) || !isRepositoryRoot(root)) return besideTheTree(root, path);
  if (git(root, ['rev-parse', '--verify', '--quiet', `${MAIN}^{commit}`]).status !== 0)
    return unknown('no ref origin/main');
  const commit = commitOf();
  return commit === null
    ? unknown('no common commit with origin/main, as in a shallow clone')
    : fileAt(root, commit, path);
}

/**
 * The file as the `main` that this tree builds on had it: at the merge base of `HEAD` and
 * `origin/main`, which is `origin/main` itself once `HEAD` holds it.
 */
export function mainVersionOf(root, path) {
  return fromMain(root, path, () => {
    const base = git(root, ['merge-base', 'HEAD', MAIN]);
    return base.status === 0 ? base.stdout.trim() : null;
  });
}

/** The file as `origin/main` has it now, also where this tree does not hold that commit yet. */
export function newestMainVersionOf(root, path) {
  return fromMain(root, path, () => MAIN);
}
