// Track T13E, planner's check helper (plain node; not product code): the merge base of HEAD and
// origin/main, fetched (and deepened) when missing. Every planner check compares with it.
import { execFileSync } from 'node:child_process';

export const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

export function mergeBase() {
  const tryBase = () => {
    try {
      git(['rev-parse', '-q', '--verify', 'origin/main']);
      return git(['merge-base', 'HEAD', 'origin/main']).trim();
    } catch {
      return null;
    }
  };
  let base = tryBase();
  if (!base) {
    try {
      git(['fetch', '-q', 'origin', 'main']);
    } catch {}
    base = tryBase();
  }
  if (!base) {
    try {
      git(['fetch', '-q', '--deepen=500', 'origin', 'main']);
    } catch {}
    base = tryBase();
  }
  if (!base) {
    console.error('origin/main or the merge base with HEAD is missing');
    process.exit(1);
  }
  return base;
}
