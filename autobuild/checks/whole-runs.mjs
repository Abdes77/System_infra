// Which steps still owe their whole run (TAS12). Order 1031 of the board: a step's whole run may be
// GitHub's, every job green on the commit that closed the step, and the next step is built meanwhile.
//
//   whole-runs.mjs owed <step>  the gate of a review without a local run: every step closed before must
//                               have its run; <step> itself is named as owed
//   whole-runs.mjs all          before the acceptance and the end: no step owes a run
//
// GitHub is asked each time; nothing is taken from a note. A red, cancelled or missing job is no run.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const [mode, step] = process.argv.slice(2);
if (!['owed', 'all'].includes(mode) || (mode === 'owed' && !step)) {
  console.error('usage: whole-runs.mjs owed <step> | all');
  process.exit(2);
}
const RUNS = '.tmp/tas12/runs';
const REPO = 'Abdes77/System_infra';
// The jobs that prove a pull request. `migrate` and `deploy` run on main only.
const WANTED = ['verify', 'e2e'];
const MAIN_ONLY = ['migrate', 'deploy'];
const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

const state = JSON.parse(readFileSync('autobuild/state.json', 'utf8'));
const { steps } = JSON.parse(readFileSync('autobuild/plan.json', 'utf8'));
const code = steps.filter((s) => s.kind !== 'accept' && s.kind !== 'docs').map((s) => s.id);
const done = code.filter((id) => state.steps[id]?.status === 'done' && id !== step);

/** A local run that ended with 0 under the step's own name, as the gate of its review took it. */
function local(id) {
  let names = [];
  try {
    names = readdirSync(RUNS).filter((n) => n.startsWith(`verify-${id}-`) && n.endsWith('.log'));
  } catch {}
  const report = readFileSync(`autobuild/reports/${id}.md`, 'utf8');
  return names.some((n) => {
    const run = n.slice(0, -4);
    const last = readFileSync(`${RUNS}/${n}`, 'utf8').trimEnd().split('\n').at(-1);
    return last.startsWith(`VERIFY-END ${run} exit 0 `) && report.includes(`(${run})`);
  });
}
/** The latest commit whose subject begins with the step: it closed it. */
const closing = (id) => sh('git', 'log', '-1', '--format=%H', `--grep=^${id}[: ]`);

function github(id) {
  const sha = closing(id);
  if (!sha) return `${id}: no commit`;
  const checks = JSON.parse(sh('gh', 'api', `repos/${REPO}/commits/${sha}/check-runs?per_page=100`));
  const latest = new Map();
  for (const c of checks.check_runs) {
    const old = latest.get(c.name);
    if (!old || old.id < c.id) latest.set(c.name, c);
  }
  const bad = [...latest.values()].filter(
    (c) => c.conclusion !== 'success' && !(MAIN_ONLY.includes(c.name) && c.conclusion === 'skipped'),
  );
  const missing = WANTED.filter((n) => latest.get(n)?.conclusion !== 'success');
  if (bad.length === 0 && missing.length === 0) return null;
  const why = [...bad.map((c) => `${c.name} ${c.conclusion ?? c.status}`), ...missing.map((n) => `${n} not green`)];
  return `${id}: ${sha.slice(0, 10)}: ${[...new Set(why)].join(', ')}`;
}

// Two small steps of one package share the later one's whole run (order 1031, point 2).
const SHARED = { TAS12S01a: 'TAS12S01b' };
const owing = done
  .filter((id) => !local(id) && SHARED[id] !== step && !(SHARED[id] && done.includes(SHARED[id]) && local(SHARED[id])))
  .map(github)
  .filter(Boolean);
const open = mode === 'all' ? code.filter((id) => state.steps[id]?.status !== 'done') : [];
if (owing.length || open.length) {
  for (const line of owing) console.error(`owes its whole run: ${line}`);
  for (const id of open) console.error(`not closed: ${id}`);
  process.exit(1);
}
console.log(mode === 'all' ? 'every step has its whole run' : `every step before has its whole run; ${step} owes its own`);
