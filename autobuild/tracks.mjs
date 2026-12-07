#!/usr/bin/env node
// Prints where every track of the unattended build is (autobuild/CHAIN.md). Reads
// autobuild/tracks.json and, for each track that has a branch on the remote, the run's plan and
// state as pushed. Changes nothing. Run from the repository root: node autobuild/tracks.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
const { tracks, max_running: max } = JSON.parse(
  readFileSync(join(root, 'autobuild', 'tracks.json'), 'utf8'),
);
git('fetch', '--quiet', '--prune', 'origin');
const merged = new Set(tracks.filter((t) => t.state === 'merged').map((t) => t.id));
const show = (branch, file) => {
  const text = git('show', `origin/${branch}:${file}`);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
let running = 0;
for (const t of tracks) {
  let detail = '';
  if (git('rev-parse', '--verify', '--quiet', `origin/${t.branch}`) !== null) {
    const plan = show(t.branch, 'autobuild/plan.json');
    const state = show(t.branch, 'autobuild/state.json');
    const last = git('log', '-1', '--format=%cr', `origin/${t.branch}`);
    if (plan && state) {
      const steps = Object.values(state.steps ?? {});
      const count = (s) => steps.filter((x) => x.status === s).length;
      detail = `${count('done')}/${plan.steps.length} steps done, ${count('blocked')} blocked, run ${state.status}`;
    } else if (plan) detail = `planned (${plan.steps.length} steps), not started`;
    else detail = 'no plan on the branch (planning, or closed and archived)';
    detail += `; last commit ${last}`;
  }
  if (t.state === 'running' || t.state === 'ready') running += 1;
  const open = t.needs.filter((n) => !merged.has(n));
  const can = t.state === 'waiting' || t.state === 'prepared' ? (open.length ? `needs ${open.join(', ')}` : 'CAN START') : '';
  console.log(
    [t.id.padEnd(5), t.state.padEnd(9), (t.pr ? `PR ${t.pr}` : '').padEnd(7), can.padEnd(22), detail].join(' '),
  );
}
console.log(`running or ready: ${running} of ${max} allowed`);
