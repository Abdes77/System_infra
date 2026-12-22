// Track T13E, acceptance (T13ES08a): K3, K5 and the navigation time of K6 of main and of this
// branch, measured in turn on the machine this runs on. They are times: the readings main commits
// come from another machine (and a container may be moved between two runs), so they say nothing
// about the branch. Both sides are detached worktrees outside the repository with their own
// install; each runs its own `pnpm kpi:k3|k5|k6` on the same erp_perf data set (`pnpm kpi:k3` has
// run first), in alternating order. A run that fails is repeated once and listed under `reruns`
// (owner rule of 18 December 2026); a second failure in a row ends the measurement. Nothing in the repository changes but
// autobuild/reports/T13ES08a.kpi-pairs.json, which t13e-kpi-compare.mjs judges.
//   node autobuild/checks/t13e-kpi-pairs.mjs [--rounds N]     (3 by default, never fewer)
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { median, runOrder } from '../../tools/kpi/k3-compare.mjs';
import { git, mergeBase } from './t13e-lib.mjs';

const at = process.argv.indexOf('--rounds');
const rounds = at > 0 ? Number(process.argv[at + 1]) : 3;
const read = { K3: (v) => v, K5: (v) => v, K6: (v) => v.navP95Ms };
const commit = { base: mergeBase(), branch: git(['rev-parse', 'HEAD']).trim() };
const root = mkdtempSync(join(tmpdir(), 't13e-pairs-'));
const dir = { base: join(root, 'base'), branch: join(root, 'branch') };
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
};
const readings = {};
const reruns = [];
try {
  for (const t of ['base', 'branch']) {
    git(['worktree', 'add', '--detach', '-q', dir[t], commit[t]]);
    run('pnpm', ['install', '--frozen-lockfile'], dir[t]);
  }
  for (const id of Object.keys(read)) {
    readings[id] = { base: [], branch: [] };
    for (const t of runOrder(rounds)) {
      const measure = () => run('pnpm', [`kpi:${id.toLowerCase()}`], dir[t]);
      try {
        measure();
      } catch (e) {
        reruns.push(`${id} ${t}: ${String(e.message).match(/^.*(?:\.spec\.ts|Error).*$/m)?.[0].trim() ?? 'failed'}`);
        console.log(`rerun ${reruns.at(-1)}`);
        measure();
      }
      const kpi = JSON.parse(readFileSync(join(dir[t], 'autobuild/kpi.json'), 'utf8'))[id];
      const v = read[id](kpi.value);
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
  kpis[id] = { base: median(r.base), branch: median(r.branch), base_readings: r.base, branch_readings: r.branch };
}
const out = { machine: readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), date: new Date().toISOString(), commit, rounds, reruns, kpis };
writeFileSync('autobuild/reports/T13ES08a.kpi-pairs.json', `${JSON.stringify(out, null, 2)}\n`);
for (const [id, k] of Object.entries(kpis)) console.log(`${id}: main ${k.base}, branch ${k.branch} (medians of ${rounds})`);
