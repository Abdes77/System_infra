// Track T12F, acceptance (T12FS07): K3, K5 and the navigation time of K6 of main (the merge base) and
// of this branch, measured in turn on the machine this runs on. They are times, so a reading main
// committed from another machine says nothing about the branch (docs/DECISIONS.md, T13E, 22 December
// 2026). Adapted from autobuild/archive/T13E/checks/t13e-kpi-pairs.mjs. Both sides are detached
// worktrees outside the repository with their own install and run their own `pnpm kpi:k3|k5|k6` in
// alternating order; run `pnpm kpi:k3` in the repository first, so that `erp_perf` is seeded. A run that
// fails is repeated once and listed under `reruns`; a second failure in a row ends the measurement.
// Writes only autobuild/reports/T12FS07.kpi-pairs.json. It judges nothing: the medians are reported.
//   node autobuild/steps/t12f-kpi-pairs.mjs [--rounds N]     (3 by default, never fewer)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { median, runOrder } from '../../tools/kpi/k3-compare.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const at = process.argv.indexOf('--rounds');
const rounds = at > 0 ? Number(process.argv[at + 1]) : 3;
const read = { K3: (v) => v, K5: (v) => v, K6: (v) => v.navP95Ms };
const commit = { base: git('merge-base', 'HEAD', 'origin/main'), branch: git('rev-parse', 'HEAD') };
const order = runOrder(rounds);
const root = mkdtempSync(join(tmpdir(), 't12f-pairs-'));
const dir = { base: join(root, 'base'), branch: join(root, 'branch') };
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
  }
};
const readings = {};
const reruns = [];
try {
  for (const t of ['base', 'branch']) {
    git('worktree', 'add', '--detach', '-q', dir[t], commit[t]);
    run('pnpm', ['install', '--frozen-lockfile'], dir[t]);
  }
  for (const id of Object.keys(read)) {
    readings[id] = { base: [], branch: [] };
    for (const t of order) {
      const measure = () => run('pnpm', [`kpi:${id.toLowerCase()}`], dir[t]);
      try {
        measure();
      } catch (e) {
        reruns.push(`${id} ${t}: ${String(e.message).slice(-300)}`);
        console.log(`rerun ${id} ${t}`);
        measure();
      }
      const kpi = JSON.parse(readFileSync(join(dir[t], 'autobuild/kpi.json'), 'utf8'))[id];
      const v = kpi.value === null ? Number.NaN : read[id](kpi.value);
      if (!Number.isFinite(v)) throw new Error(`${id} of ${t}: ${kpi.detail}`);
      readings[id][t].push(v);
      console.log(`${id} ${t} ${v}`);
    }
  }
} finally {
  for (const t of ['base', 'branch']) spawnSync('git', ['worktree', 'remove', '--force', dir[t]]);
  rmSync(root, { recursive: true, force: true });
}
const kpis = {};
for (const [id, r] of Object.entries(readings)) {
  const [base, branch] = [median(r.base), median(r.branch)];
  kpis[id] = { base, branch, ratio: Math.round((branch / base) * 1000) / 1000, readings: r };
  console.log(`${id}: main ${base}, branch ${branch} (medians of ${rounds})`);
}
const out = { date: new Date().toISOString(), commit, rounds, reruns, kpis };
writeFileSync('autobuild/reports/T12FS07.kpi-pairs.json', `${JSON.stringify(out, null, 2)}\n`);
