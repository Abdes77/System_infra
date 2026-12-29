// The check of TS10BS34a (autobuild/plan.json): what the step did to the time limits of the
// acceptance list keeps the rule "Room in the acceptance time budget" of autobuild/CHAIN.md and board
// order 764:
//   node autobuild/steps/ts10b-room.mjs --since=<time> --report=<file>
// - no suite is gone, new or different from `main`'s but in its `timeout`; no floor, cap or other
//   file of tools/accept changed;
// - a changed limit is at least 1.5 times the slowest run that ever passed (every version of
//   docs/acceptance/suites.json) and has a passing record newer than `--since`;
// - each suite that must pass in TS10BS35 and stood at its limit has a passing record newer than
//   `--since`, or the report says, with the time of a whole run,
//   `Not met on time: <suite> <n> s of <limit> s, whole run exit 0`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const LIST = 'tools/accept/suites.json';
const RECORDS = 'docs/acceptance/suites.json';
const AT_THE_LIMIT = ['test:legacy', 'kpi:k1', 'kpi:k2', 'kpi:k4'];
const CORE_CAP = 12_600;
const EXTRAS_CAP = 16_200;

const option = (key) =>
  process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const since = Date.parse(option('since'));
if (Number.isNaN(since) || !option('report')) {
  console.error('usage: ts10b-room.mjs --since=<time> --report=<file>');
  process.exit(2);
}
const report = readFileSync(option('report'), 'utf8');
const main = git('merge-base', 'HEAD', 'origin/main').trim();
const before = JSON.parse(git('show', `${main}:${LIST}`));
const now = JSON.parse(readFileSync(LIST, 'utf8'));
const records = JSON.parse(readFileSync(RECORDS, 'utf8'));
const bad = [];

const without = (list) => ({ ...list, suites: list.suites.map(({ timeout: _, ...rest }) => rest) });
if (JSON.stringify(without(before)) !== JSON.stringify(without(now))) {
  bad.push(`${LIST} differs from main's in more than its limits`);
}
const others = git('diff', '--name-only', main, '--', 'tools/accept').split('\n').filter(Boolean);
for (const f of others) if (f !== LIST) bad.push(`${f} is not main's`);

const sum = (suites) => suites.reduce((n, s) => n + s.timeout, 0);
const core = sum(now.suites.filter((s) => !s.extras));
if (core > CORE_CAP) bad.push(`the core list has ${core} s of ${CORE_CAP}`);
if (sum(now.suites) > EXTRAS_CAP) bad.push(`the whole list has ${sum(now.suites)} s of ${EXTRAS_CAP}`);

const fresh = (id) => {
  const r = records.find((x) => x.id === id);
  return r !== undefined && Date.parse(r.at) > since && r.result === 'pass' ? r : undefined;
};
const limitBefore = new Map(before.suites.map((s) => [s.id, s.timeout]));
const changed = now.suites.filter((s) => s.timeout !== limitBefore.get(s.id));
if (changed.length > 0) {
  const slowest = new Map();
  const look = (list) => {
    for (const r of list) {
      if (r.result === 'pass') slowest.set(r.id, Math.max(slowest.get(r.id) ?? 0, r.seconds ?? 0));
    }
  };
  look(records);
  for (const commit of git('log', '--format=%H', '--', RECORDS).split('\n').filter(Boolean)) {
    try {
      look(JSON.parse(git('show', `${commit}:${RECORDS}`)));
    } catch {
      // A version that is no list (a merge under way) says nothing.
    }
  }
  for (const s of changed) {
    if (!fresh(s.id)) bad.push(`${s.id}: a new limit and no passing record since the last code`);
    if (!(s.timeout >= 1.5 * (slowest.get(s.id) ?? Infinity))) {
      bad.push(`${s.id}: ${s.timeout} s is under 1.5 times its slowest run, ${slowest.get(s.id)} s`);
    }
  }
}
for (const id of AT_THE_LIMIT) {
  if (fresh(id)) continue;
  const line = new RegExp(`^Not met on time: ${id} \\d+ s of \\d+ s, whole run exit 0$`, 'm');
  if (!line.test(report)) bad.push(`${id}: no passing record and no line "Not met on time: ${id} ..."`);
}

if (bad.length > 0) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`core ${core} s of ${CORE_CAP}; limits changed: ${changed.map((s) => s.id).join(', ') || 'none'}`);
