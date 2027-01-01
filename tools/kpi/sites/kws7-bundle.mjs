// The second half of KWS7 (./kws7.mjs): the client app at the merge base with `origin/main`, now, and
// now without the feature keys this track registered (./kws7-texts.mjs says why), all built the same
// way (./kws7-build.mjs) with one and the same build id, so that what differs is this track. Each is
// built in a folder of the machine's temporary files with an install of its own: an export of the
// commit, and a copy of this tree as it stands, where the keys are taken out. So neither the checkout
// nor its list of worktrees is touched. What the base gave is kept under `.tmp` by the commit and by
// what built it, so it is built once.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { addedKeys, KEYS_FILE, withoutKeys } from './kws7-texts.mjs';
import { runOn } from './load-processes.mjs';

/** Stands in the bundle of all, in the form tools/build/build-id.mjs asks for. */
const BUILD_ID = '20260101T000000Z-0000000';
/** What decides the form of an answer; another one makes the kept answers worthless. */
const BUILDERS = ['kws7-build.mjs', 'kws7-texts.mjs'];

const git = (root, ...args) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 2 ** 28,
  });

async function build(defer, { root, env, tree, out }) {
  const args = [join(root, 'tools/kpi/sites/kws7-build.mjs'), JSON.stringify({ tree, out })];
  await runOn(defer, { root: tree, env, args, tsx: false });
  return JSON.parse(readFileSync(out, 'utf8'));
}

/** A folder with what stands in `commit`, or without one in this tree, ready to be built. */
async function treeOf(defer, { root, env, commit }) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'kws7-tree-')));
  defer(() => rmSync(folder, { recursive: true, force: true }));
  const tree = join(folder, 'tree');
  const file = join(folder, 'tree.tar');
  mkdirSync(tree);
  const run = (program, args, cwd) => runOn(defer, { root: cwd, env, program, args, tsx: false });
  if (commit) await run('git', ['archive', '--format=tar', '-o', file, commit], root);
  else {
    // What is committed, changed and new, without what git ignores or somebody deleted.
    const all = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
    const there = all.split('\0').filter((name) => name !== '' && existsSync(join(root, name)));
    const list = join(folder, 'files');
    writeFileSync(list, there.join('\0'));
    await run('tar', ['-cf', file, '--null', '--no-recursion', '-T', list], root);
  }
  await run('tar', ['-xf', file, '-C', tree], folder);
  const install = ['install', '--frozen-lockfile'];
  try {
    await run('pnpm', [...install, '--offline'], tree);
  } catch {
    // The machine has not kept every package of that commit.
    await run('pnpm', install, tree);
  }
  // Else it would build the packages of this tree.
  const linked = realpathSync(join(tree, 'apps/client/node_modules/@erp/ui'));
  if (!linked.startsWith(tree + sep)) throw new Error(`the unpacked tree reads ${linked}`);
  return tree;
}

/**
 * Gives `{ commit, keys, base, now, without }`: the keys the track registered, and the three builds
 * as ./kws7-build.mjs writes them. `env` leads to the measurement's own database, which no build asks.
 */
export async function buildAll(defer, { root, env }) {
  const { PATH, HOME, CLIENT_PLATFORM_DATABASE_URL: url } = env;
  const own = { PATH, HOME, PLATFORM_DATABASE_URL: url, BUILD_ID };
  const commit = git(root, 'merge-base', 'HEAD', 'origin/main').trim();
  const kept = join(root, '.tmp', 'kws7-bundle');
  mkdirSync(kept, { recursive: true });
  const built = createHash('sha256');
  for (const name of BUILDERS) built.update(readFileSync(join(import.meta.dirname, name)));
  const file = join(kept, `${commit}-${built.digest('hex').slice(0, 12)}.json`);
  let base;
  if (existsSync(file)) base = JSON.parse(readFileSync(file, 'utf8'));
  else {
    const tree = await treeOf(defer, { root, env: own, commit });
    base = await build(defer, { root, env: own, tree, out: file });
  }

  const keys = addedKeys(git(root, 'diff', '--no-ext-diff', '--no-color', commit, '--', KEYS_FILE));
  const tree = await treeOf(defer, { root, env: own });
  const now = await build(defer, { root, env: own, tree, out: join(kept, 'now.json') });
  const list = join(tree, KEYS_FILE);
  writeFileSync(list, withoutKeys(readFileSync(list, 'utf8'), keys));
  const without = await build(defer, {
    root,
    env: own,
    tree,
    out: join(kept, 'without-keys.json'),
  });
  return { commit, keys, base, now, without };
}
