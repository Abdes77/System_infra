// Gate checks of track T09A's acceptance step (T09AS15a). Read-only; run from the repository root.
//   node autobuild/steps/t09a-checks.mjs suites   tools/accept/suites.json against the file where the
//     branch left main: every old suite is there with the same command and flags and the same limit,
//     only an extras entry may have a lower one (at least 20 s); the two new suites are core entries;
//     the caps hold.
//   node autobuild/steps/t09a-checks.mjs donors   prints the ids of the lowered entries, by comma
//   node autobuild/steps/t09a-checks.mjs limits   each lowered or new entry ran in the last 12 hours
//     and its limit is at least 1.5 times the seconds in docs/acceptance/suites.json
//   node autobuild/steps/t09a-checks.mjs kpis     K3, K5 and K7 of autobuild/kpi.json, read in the last
//     12 hours, are at target and not worse than main's (the margins of T09DS05); K3 without a ready
//     record index counts as not measured
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 }).toString();
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const NEW = ['api-keys:safety', 'api-keys:latency'];
const CORE_CAP = 12600;
const ALL_CAP = 16200;
const problems = [];

const base = git('merge-base', 'HEAD', 'origin/main').trim();
const was = JSON.parse(git('show', `${base}:tools/accept/suites.json`)).suites;
const now = json('tools/accept/suites.json').suites;
const byId = new Map(now.map((s) => [s.id, s]));
const lowered = was.filter((s) => byId.has(s.id) && byId.get(s.id).timeout < s.timeout);

const withoutLimit = ({ timeout: _timeout, ...rest }) => JSON.stringify(rest);
const readings = () => new Map(json('docs/acceptance/suites.json').map((r) => [r.id, r]));
const isFresh = (r) => r !== undefined && Date.now() - Date.parse(r.at) < 12 * 3_600_000;

function suites() {
  for (const old of was) {
    const s = byId.get(old.id);
    if (!s) problems.push(`${old.id}: dropped`);
    else if (withoutLimit(s) !== withoutLimit(old)) problems.push(`${old.id}: changed`);
    else if (s.timeout > old.timeout) problems.push(`${old.id}: limit raised`);
    else if (s.timeout < old.timeout && s.extras !== true)
      problems.push(`${old.id}: a core limit was lowered`);
    else if (s.timeout < old.timeout && s.timeout < 20) problems.push(`${old.id}: under 20 s`);
  }
  for (const id of NEW) {
    const s = byId.get(id);
    if (!s || s.extras === true || s.step !== 'T09AS15a')
      problems.push(`${id}: no core entry of step T09AS15a`);
  }
  const extra = now.filter((s) => !was.some((o) => o.id === s.id) && !NEW.includes(s.id));
  for (const s of extra) problems.push(`${s.id}: an entry this step does not name`);
  const sum = (list) => list.reduce((n, s) => n + s.timeout, 0);
  const core = sum(now.filter((s) => !s.extras));
  const all = sum(now);
  console.log(`core ${core} of ${CORE_CAP} s, all ${all} of ${ALL_CAP} s`);
  console.log(`lowered: ${lowered.map((s) => s.id).join(', ') || 'none'}`);
  if (core > CORE_CAP || all > ALL_CAP) problems.push('over a cap');
}

function limits() {
  const runs = readings();
  for (const id of [...lowered.map((s) => s.id), ...NEW]) {
    const run = runs.get(id);
    const limit = byId.get(id)?.timeout;
    console.log(`${id}: ${run?.seconds} s of ${limit} s`);
    if (!isFresh(run)) problems.push(`${id}: no reading of the last 12 hours`);
    else if (!(limit >= 1.5 * run.seconds)) problems.push(`${id}: limit under 1.5 times its time`);
  }
}

function kpis() {
  const mine = json('autobuild/kpi.json');
  const main = JSON.parse(git('show', 'origin/main:autobuild/kpi.json'));
  const runs = readings();
  const measured = (k) => {
    const r = runs.get(`kpi:${k.toLowerCase()}`);
    return isFresh(r) && ['pass', 'missed'].includes(r.result);
  };
  const compare = (k, worst) => {
    const [n, m] = [mine[k], main[k]];
    console.log(`${k}: ${n?.value} (main ${m?.value})`);
    if (n?.pass !== true) problems.push(`${k}: target missed`);
    else if (typeof m?.value === 'number' && !worst(n.value, m.value))
      problems.push(`${k}: worse than main`);
  };
  for (const k of ['K5', 'K7']) if (!measured(k)) problems.push(`${k}: no fresh reading`);
  compare('K5', (n, m) => n <= Math.max(m * 1.5, m + 2));
  compare('K7', (n, m) => n >= m);
  const k3 = mine.K3;
  if (!measured('K3') || typeof k3?.value !== 'number' || /not measured/.test(String(k3.detail)))
    console.log('K3: not measured (no fresh reading with a ready record index)');
  else compare('K3', (n, m) => n <= Math.max(m * 1.25, m + 20));
}

const command = process.argv[2];
if (command === 'donors') console.log(lowered.map((s) => s.id).join(','));
else if (command === 'suites') suites();
else if (command === 'limits') limits();
else if (command === 'kpis') kpis();
else problems.push('usage: t09a-checks.mjs suites|donors|limits|kpis');
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
