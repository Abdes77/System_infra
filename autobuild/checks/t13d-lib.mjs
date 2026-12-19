// Track T13D, the planner's check helpers. Plain node, not product code; builders never edit
// anything under autobuild/checks/.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** The commit the track started from (origin/main merged in, before the first step). */
export const BASE = 'ae64ae2a0d78f4996d9c99106c92933b93686567';

export const bad = [];
export const ok = (cond, message) => {
  if (!cond) bad.push(message);
};
export const read = (f) => readFileSync(f, 'utf8');
export const has = (f) => existsSync(f);
export const git = (args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();

/** The file at the track's start, or null when it did not exist then. */
export function atBase(path) {
  try {
    return execFileSync('git', ['show', `${BASE}:${path}`], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/** Paths under `paths` changed since the track's start: committed, staged, unstaged or untracked. */
export function changedSince(paths) {
  const committed = git(['diff', '--name-only', `${BASE}..HEAD`, '--', ...paths]);
  const local = git(['status', '--porcelain', '-uall', '--', ...paths])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(3).replace(/^.* -> /, ''));
  return [...new Set([...committed.split('\n').filter(Boolean), ...local])].sort();
}

/** Paths under `paths` added since the track's start (committed or untracked). */
export function addedSince(paths) {
  const committed = git(['diff', '--name-only', '--diff-filter=A', `${BASE}..HEAD`, '--', ...paths]);
  const local = git(['status', '--porcelain', '-uall', '--', ...paths])
    .split('\n')
    .filter((l) => l.startsWith('??') || l.startsWith('A '))
    .map((l) => l.slice(3));
  return [...new Set([...committed.split('\n').filter(Boolean), ...local])].sort();
}

/** The text under the first heading matching `re`, up to the next heading of that level or higher. */
export function section(file, re) {
  if (!has(file)) {
    bad.push(`${file} is missing`);
    return '';
  }
  const lines = read(file).split('\n');
  const at = lines.findIndex((l) => re.test(l));
  if (at < 0) {
    bad.push(`${file}: no heading matching ${re}`);
    return '';
  }
  const level = lines[at].match(/^#+/)?.[0].length ?? 2;
  const end = lines.findIndex((l, i) => i > at && new RegExp(`^#{1,${level}} `).test(l));
  return lines.slice(at + 1, end < 0 ? undefined : end).join('\n');
}

export function needs(where, text, words) {
  for (const w of words) if (!text.includes(w)) bad.push(`${where} does not mention ${w}`);
}

export function finish(name) {
  if (bad.length) {
    console.error(`${name} failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${name} ok`);
}
