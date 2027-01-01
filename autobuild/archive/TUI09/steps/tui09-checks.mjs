// Checks of the plan of track TUI09, used by the gates in autobuild/plan.json. No builder edits it.
//
// Logs. `start <step> <kind>...` runs long commands detached, one after the other, a red one too, and
//   writes .tmp/<step>-<kind>.log for each:
//   first line `tree <hash>`, the output, again `tree <hash>`, last line `exit <code> in <n> s`.
//   <hash> is the content of every product file (PRODUCT), so a log proves something only about the
//   code that was there from its first to its last second: an edit during or after the run, by the
//   builder or the reviewer, makes it stale; a file put back to the same content does not.
//   `wait <step> <kind>` waits at most nine minutes and prints the log's last line. No agent waits for
//   a full verify (29 December 2026): the coordinating session does.
//
// Checks (exit 1 with the reason, or one line):
//   static                          typecheck, lint and check side by side; each exit code is said
//   verified <step> [<earlier>]     a full `pnpm verify` of the code as it is now, by the builder
//                                   (`verify`), the reviewer (`review-verify`) or step <earlier>;
//                                   or GitHub's whole run of exactly this code (board order 1031, 29
//                                   December 2026): the report's line `Verify: GitHub run <id> green at
//                                   <sha>`, asked of GitHub: every job of the run passed
//   suite <step> <suite> [built|<earlier step>]
//                                   the browser suite's recorded reading is of the code as it is now;
//                                   `built`: or of the code <step> was committed with (for its review).
//                                   `test:e2e` no longer ends within its 2,400 s here, so its logs
//                                   `e2e-1` to `e2e-3` count too (every test, in GitHub's way of parts),
//                                   of <step> or <earlier step>, and the report says so
//   fresh <step> <suite>...         the recorded readings passed and are of the code as it is now
//   k1 <step>                       K1: 0 leaks, in time, or over its 240 s and 0 leaks run alone
//   floors <step> [<earlier step>]  `minPassed` holds the count that passed (`test:e2e` in parts: no less)
//   seconds <step> <suite> <max> [built|<earlier step>]
//                                   the suite's time, or the report's line `Room: <suite> <n> s, because …`
//   journeys <step> <max> <spec>... runs the specs and measures their wall time, one worker, first test to
//                                   last; the report has the line `Browser seconds: <n>` of the builder's run
//   seeds                           migrates, then `pnpm seed` twice: the second run changes nothing
//   shots                           every picture of SHOTS at both widths, small
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const json = (rel) => JSON.parse(read(rel) || 'null');
const stop = (m) => {
  console.error(`tui09-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};
const git = (a, input) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', input, maxBuffer: 256 << 20 });
  if (r.status !== 0) stop(`git ${a[0]}: ${r.stderr}`);
  return r.stdout;
};
const stepId = (id) => (/^TUI09S\d\d[a-z]?$/.test(id ?? '') ? id : stop('name the step, for example TUI09S07'));
const reportOf = (id, review) => `autobuild/reports/${id}${review ? '.review' : ''}.md`;
const says = (file, line) => read(file).split('\n').includes(line);

/** What a test run depends on. `minPassed` of the acceptance list may be raised after the runs. */
const PRODUCT = [
  'packages', 'apps', 'tools', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'turbo.json', 'tsconfig.base.json', 'vitest.config.ts', 'playwright.config.ts',
  ':(exclude)tools/accept/suites.json',
];

/**
 * Reds that are main's and come from load: ORDERS.md ("Loaded runs are slow today") as the chain
 * session corrected it on 23 December 2026 (docs/DECISIONS.md, "TUI09 plan: known reds"). By file and
 * title, and where the red is a bound of time by its error too: any other failure there is real.
 */
const TIMEOUT = /^(?:(?:TestTimeout)?Error: )?(?:Test|Hook) timed out in \d+ms/;
const KNOWN = [
  { name: /^packages\/runtime\/test\/feed\.test\.ts > the poller: timing > / },
  { name: /^packages\/permissions\/test\/matrix\/scopes\.test\.ts(?: |$)/ },
  { name: /^packages\/server\/test\/inbox\/ai\/kpi\.test\.ts > KINB9\b/ },
  { name: /^packages\/db\/test\/contract\/sql-isolation\.test\.ts(?: |$)/, error: TIMEOUT },
  { name: /^packages\/server\/test\/csv\/csv-reporting\.test\.ts(?: |$)/, error: TIMEOUT },
  // FINDINGS TS9B-16-1; the chain session's answer of 24 December 2026: only as the one red of a run,
  // and green alone at least 2 times of 3.
  {
    name: /^packages\/records\/test\/rollup\/store-answer\.test\.ts > .*memory-separate/,
    error: TIMEOUT,
    onlyRed: true,
    alone: { runs: 3, green: 2 },
  },
  {
    name: /^packages\/ads-wire-tiktok\/test\/harden\/files\.test\.ts > /,
    error: /^AssertionError: expected [\d.]+ to be less than 1000\b/,
  },
];
const KNOWN_E2E = 'e2e/builder-many-roles.spec.ts';
/** Main's floors at 5067f0a71. `before` asks the main this branch holds, which may be newer. */
const BEFORE = { 'test:e2e': 217, 'test:a11y': 34 };
/** The parts `test:e2e` is run in here, as GitHub does (tools/e2e/shard.mjs: together every file). */
const PARTS = [1, 2, 3];

const KINDS = {
  verify: 'pnpm verify',
  'review-verify': 'pnpm verify',
  a11y: 'pnpm accept:run --only test:a11y --strict',
  ...Object.fromEntries(PARTS.map((n) => [`e2e-${n}`, `node tools/e2e/shard.mjs ${n}/${PARTS.length}`])),
  suites: 'pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2,kpi:k6,kpi:k7 --strict',
  k1: 'pnpm accept:run --only kpi:k1 --strict',
  'k1-alone': 'pnpm kpi:k1 --gate',
};

/** The pictures of QU09.23: `<name>-desktop.*` and `<name>-phone.*`. */
const SHOTS = [
  'form-required', 'detail', 'detail-delete', 'timeline', 'timeline-empty', 'timeline-error',
  'timeline-mention', 'timeline-delete', 'deal-latest-activity', 'log-a-call', 'interaction', 'quotes',
  'quotes-empty', 'quote', 'quote-viewer', 'quote-line', 'quote-new', 'print-progress', 'calendar',
  'calendar-agenda', 'calendar-entry',
];

// ---------- the code a run was made with ----------

const digest = (rows) =>
  createHash('sha256').update(rows.sort().join('\n')).digest('hex').slice(0, 16);
function treeNow() {
  const files = git(['ls-files', '-z', '-co', '--exclude-standard', '--', ...PRODUCT]).split('\0');
  const here = [...new Set(files)].filter((f) => f && existsSync(at(f)) && statSync(at(f)).isFile());
  const ids = git(['hash-object', '--stdin-paths'], `${here.join('\n')}\n`).trimEnd().split('\n');
  return digest(here.map((f, i) => `${ids[i]} ${f}`));
}

/** The same digest for a commit. `ls-tree` knows no `:(exclude)`, so that is done here. */
function treeOf(commit) {
  const isOut = (p) => p.startsWith(':(exclude)');
  const out = PRODUCT.filter(isOut).map((p) => p.slice(':(exclude)'.length));
  const listed = git(['ls-tree', '-r', '-z', commit, '--', ...PRODUCT.filter((p) => !isOut(p))]).split('\0');
  const files = listed.map((l) => /^\d+ blob ([0-9a-f]+)\t(.*)$/s.exec(l)).filter((m) => m && !out.includes(m[2]));
  return digest(files.map((m) => `${m[1]} ${m[2]}`));
}

/** The log of one run: its code, output, exit code and time, or null when it did not end. */
function logOf(id, kind) {
  const file = `.tmp/${id}-${kind}.log`;
  const lines = read(file).replace(/\u001b\[[0-9;]*m/g, '').trimEnd().split('\n');
  const end = /^exit (\d+) in (\d+) s$/.exec(lines.at(-1));
  const [first, last] = [lines[0], lines.at(-2)].map((l) => /^tree ([0-9a-f]{16})$/.exec(l ?? '')?.[1]);
  if (!end || !first || !last || lines.length < 4) return null;
  const ended = statSync(at(file)).mtimeMs;
  return {
    file, first, last, code: Number(end[1]), seconds: Number(end[2]),
    text: lines.slice(1, -2).join('\n'), ended, started: ended - Number(end[2]) * 1000,
  };
}
const isOf = (log, tree) => log !== null && log.first === tree && log.last === tree;

// ---------- long runs ----------

function start() {
  const [id, ...kinds] = args;
  stepId(id);
  if (!kinds.length || kinds.some((k) => !KINDS[k])) stop(`kinds: ${Object.keys(KINDS).join(', ')}`);
  mkdirSync(at('.tmp'), { recursive: true });
  // All of them empty from the start, so that no older log is read while an earlier kind runs.
  const logs = kinds.map((k) => at(`.tmp/${id}-${k}.log`));
  for (const log of logs) writeFileSync(log, '');
  const fd = openSync(logs[0], 'a');
  const self = fileURLToPath(import.meta.url);
  const child = spawn(process.execPath, [self, 'inner', id, ...kinds], {
    cwd: root, detached: true, stdio: ['ignore', fd, fd],
  });
  child.unref();
  const verify = kinds.some((k) => k.endsWith('verify'));
  const next = verify ? 'end now, the coordinating session waits with' : 'now';
  return `${kinds.map((k) => KINDS[k]).join('; ')}: detached; ${next}: node autobuild/steps/tui09-checks.mjs wait ${id} ${kinds.at(-1)}`;
}
function inner() {
  const [id, ...kinds] = args;
  for (const kind of kinds) {
    const fd = openSync(at(`.tmp/${id}-${kind}.log`), 'a');
    const say = (line) => writeSync(fd, `${line}\n`);
    say(`tree ${treeNow()}`);
    const t0 = Date.now();
    const r = spawnSync('bash', ['-c', KINDS[kind]], { cwd: root, stdio: ['ignore', fd, fd] });
    const seconds = Math.round((Date.now() - t0) / 1000);
    say(`\ntree ${treeNow()}`);
    say(`exit ${r.status ?? 1} in ${seconds} s`);
    closeSync(fd);
  }
  process.exit(0);
}
async function wait() {
  const [id, kind] = args;
  for (let i = 0; i < 53; i += 1) {
    const log = logOf(stepId(id), kind);
    if (log) return `${log.file}: exit ${log.code} in ${log.seconds} s`;
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return 'still running: wait again';
}

// ---------- verify ----------

/** Every failure vitest lists: `file > describe > test` and the first line of its error. */
function failures(text) {
  const found = new Map();
  let open = [];
  for (const line of text.split('\n')) {
    const name = /^\s*FAIL\s+(?:\|[^|]*\|\s+)?(\S.*)$/.exec(line)?.[1].trim();
    if (name) open.push(name);
    else if (line.trim() && open.length) {
      for (const n of open) found.set(n, [...(found.get(n) ?? []), line.trim()]);
      open = [];
    }
  }
  return [...found].map(([name, errors]) => ({ name, errors }));
}
const isKnown = (f) =>
  KNOWN.some((k) => k.name.test(f.name) && (!k.error || f.errors.every((e) => k.error.test(e))));

/** Why the log is no full green verify (known reds aside), or null; runs known files alone. */
function verifyFault(log, report) {
  const phases = ['pnpm typecheck', 'pnpm lint', 'pnpm check'];
  const missing = phases.filter((p) => !new RegExp(`^verify: ${p} ok in [\\d.]+ s$`, 'm').test(log.text));
  if (missing.length) return `${log.file}: no "verify: ${missing[0]} ok in <n> s"`;
  if (log.code === 0) {
    if (!/^verify: pnpm test ok in [\d.]+ s$/m.test(log.text) || !/^verify: ok in [\d.]+ s$/m.test(log.text))
      return `${log.file} says exit 0 without verify's own "verify: ok in <n> s"`;
    const line = `Verify: exit 0 in ${log.seconds} s`;
    return says(report, line) ? null : `${report} lacks the line "${line}"`;
  }
  if (!/^verify: failed in [\d.]+ s at "pnpm test"$/m.test(log.text))
    return `${log.file}: something besides "pnpm test" failed, or the run was cut off`;
  if (/^\s*Errors\s+\d+ error/m.test(log.text)) return `${log.file}: vitest reports errors outside the tests`;
  const files = Number(/^\s*Test Files\s+(\d+) failed/m.exec(log.text)?.[1] ?? 0);
  const failed = failures(log.text);
  const names = [...new Set(failed.map((f) => f.name.split(/ > | \[/)[0]))];
  if (!files || names.length !== files) return `${log.file}: ${files} failed files, ${names.length} named by FAIL lines`;
  const own = failed.find((f) => !isKnown(f));
  if (own) return `not a known red: ${own.name}: ${own.errors[0]}`;
  const lone = failed.find((f) => KNOWN.some((k) => k.onlyRed && k.name.test(f.name)));
  if (lone && names.length > 1) return `${lone.name} counts as a known red only when it is the one red of the run`;
  const line = `Verify: exit ${log.code} in ${log.seconds} s, known reds only`;
  if (!says(report, line)) return `${report} lacks the line "${line}"`;
  for (const f of names) {
    if (!says(report, `Alone: ${f} exit 0`)) return `${report} lacks the line "Alone: ${f} exit 0"`;
    const alone = failed.map((x) => x.name.startsWith(f) && KNOWN.find((k) => k.name.test(x.name))?.alone).find(Boolean);
    const { runs, green } = alone || { runs: 1, green: 1 };
    let passed = 0;
    let last;
    for (let i = 0; i < runs && passed < green; i += 1) {
      last = spawnSync('pnpm', ['test', f], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20 });
      if (last.status === 0) passed += 1;
    }
    if (passed < green)
      return `${f} is green alone ${passed} of ${runs} times (exit ${last.status}):\n${`${last.stdout}${last.stderr}`.slice(-3000)}`;
  }
  return null;
}
/** Every job a whole run of ci.yml has; `migrate` and `deploy` are main's alone. */
const JOBS = ['static', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`), ...PARTS.map((n) => `browser (${n})`),
  'second-factor', 'verify', 'e2e'];
const ghApi = (path) => {
  const r = spawnSync('gh', ['api', `repos/Abdes77/System_infra/${path}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) stop(`GitHub did not answer for ${path}: ${r.stderr.trim().slice(0, 300)}`);
  return JSON.parse(r.stdout);
};
/** GitHub's whole run named in one of the reports, when it is of the code `now`; null when none is named. */
function onGitHub(reports, now) {
  const named = reports.flatMap((r) => [...read(r).matchAll(/^Verify: GitHub run (\d+) green at ([0-9a-f]{40})$/gm)]);
  const own = named.find((m) => treeOf(m[2]) === now);
  if (!own) return null;
  const [, run, sha] = own;
  const { name, head_sha: head, status, conclusion } = ghApi(`actions/runs/${run}`);
  if (name !== 'ci' || head !== sha) stop(`GitHub run ${run} is "${name}" of ${head}, not ci of ${sha}`);
  if (status !== 'completed' || conclusion !== 'success') stop(`GitHub run ${run}: ${status}, ${conclusion}`);
  const { jobs } = ghApi(`actions/runs/${run}/jobs?per_page=100`);
  const bad = JOBS.filter((j) => jobs.filter((x) => x.name === j).length !== 1 || jobs.find((x) => x.name === j).conclusion !== 'success');
  if (bad.length) stop(`GitHub run ${run}: not green: ${bad.join(', ')}`);
  return `GitHub run ${run} of ${sha} is of the code as it is now: ${JOBS.length} jobs green`;
}
function verified() {
  const [id, earlier] = args;
  const now = treeNow();
  const reports = [stepId(id), ...(earlier ? [stepId(earlier)] : [])].flatMap((s) => [reportOf(s), reportOf(s, true)]);
  const github = onGitHub(reports.filter((r) => existsSync(at(r))), now);
  if (github) return github;
  const runs = [stepId(id), ...(earlier ? [stepId(earlier)] : [])].flatMap((s) => [
    { log: logOf(s, 'verify'), report: reportOf(s) },
    { log: logOf(s, 'review-verify'), report: reportOf(s, true) },
  ]);
  if (!runs.some((r) => r.log)) stop('no finished full verify: it was not started, or it still runs (`wait`)');
  const run = runs.find((r) => isOf(r.log, now));
  if (!run) stop('stale: a product file changed during or after every full verify there is (run it again; a reviewer: review-verify)');
  const fault = verifyFault(run.log, run.report);
  if (fault) stop(fault);
  return `${run.log.file} is of the code as it is now: exit ${run.log.code} in ${run.log.seconds} s${run.log.code ? ', known reds only, each green alone' : ''}`;
}

// ---------- recorded suites ----------

const SUITES = 'docs/acceptance/suites.json';
const entryOf = (id) => json(SUITES)?.find((s) => s.id === id) ?? stop(`${id} has no reading in ${SUITES}`);

/** Null when the reading `at` is of the code as it is now (or, `built`, of the step's commit). */
function staleness(entry, id, built) {
  const inHead = git(['show', `HEAD:${SUITES}`]).includes(`"at": "${entry.at}"`);
  if (!inHead) {
    const now = treeNow();
    const ran = readdirSync(at('.tmp')).filter((f) => f.startsWith(`${id}-`) && f.endsWith('.log'))
      .map((f) => logOf(id, f.slice(id.length + 1, -4)))
      .filter((l) => l && Date.parse(entry.at) >= l.started - 2000 && Date.parse(entry.at) <= l.ended + 2000);
    if (!ran.length) return `no log of ${id} holds the run of ${entry.at}`;
    return ran.some((l) => isOf(l, now)) ? null : 'a product file changed during or after the run';
  }
  const commits = git(['log', '--format=%H %s', `-S"at": "${entry.at}"`, '--', SUITES]).trimEnd().split('\n');
  const [, commit, subject] = /^(\S+) (.*)$/.exec(commits.at(-1)) ?? stop(`no commit brought the reading of ${entry.id}`);
  const changed = git(['diff', '--name-only', commit, '--', ...PRODUCT]).trim().split('\n').filter(Boolean);
  const untracked = git(['ls-files', '-o', '--exclude-standard', '--', ...PRODUCT]).trim().split('\n').filter(Boolean);
  if (!changed.length && !untracked.length) return null;
  if (built && subject.startsWith(`${id}: `)) return null;
  return `product files changed since its commit ${commit.slice(0, 9)}: ${[...changed, ...untracked].slice(0, 5).join(', ')}`;
}

/** 'pass', 'known' (only the known red of ORDERS.md failed) or the reason it is neither. */
function outcome(entry) {
  const c = entry.counts ?? {};
  if (entry.result === 'pass') return 'pass';
  if (entry.id !== 'test:e2e' || entry.timedOut || !(c.failed > 0) || c.flaky || c.skipped || c.didNotRun)
    return `result is ${entry.result}`;
  const red = [...String(entry.tail).matchAll(/^\s+\[[^\]]+\] › (\S+?):\d+:\d+ › /gm)].map((m) => m[1]);
  return red.length === c.failed && red.every((f) => f === KNOWN_E2E) ? 'known' : `red: ${red.join(', ') || 'not named'}`;
}
/** How many tests passed in the main this branch holds: no reading of this track may show fewer. */
function before(name) {
  const base = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: root, encoding: 'utf8' });
  if (base.status !== 0) return BEFORE[name] ?? 0;
  const of = (file) => JSON.parse(git(['show', `${base.stdout.trim()}:${file}`]));
  const floor = of('tools/accept/suites.json').suites.find((s) => s.id === name)?.minPassed ?? 0;
  const passed = of(SUITES).find((s) => s.id === name)?.counts?.passed ?? 0;
  return Math.max(BEFORE[name] ?? 0, floor, passed);
}

/** `test:e2e` in its parts, read from the logs of the first step of `ids` that has one, or null. */
function inParts(ids, built) {
  const id = ids.find((s) => PARTS.some((n) => logOf(s, `e2e-${n}`)));
  if (!id) return null;
  const logs = PARTS.map((n) => logOf(id, `e2e-${n}`));
  if (logs.some((l) => l === null)) stop(`test:e2e: part ${logs.indexOf(null) + 1} of ${PARTS.length} has not ended`);
  const trees = [treeNow()];
  if (built) {
    const own = git(['log', '-200', '--format=%H %s']).split('\n').map((l) => /^(\S+) (.*)$/.exec(l) ?? [])
      .find(([, , subject]) => subject?.startsWith(`${id}: `) && subject !== `${id}: review`);
    if (own) trees.push(treeOf(own[1]));
  }
  if (!trees.some((tree) => logs.every((l) => isOf(l, tree)))) stop('test:e2e: a product file changed during or after its parts');
  const sum = (word) =>
    logs.reduce((n, l) => n + Number(new RegExp(`^\\s+(\\d+) ${word}(?: \\(|$)`, 'm').exec(l.text)?.[1] ?? 0), 0);
  const counts = {
    passed: sum('passed'), failed: sum('failed'), flaky: sum('flaky'), skipped: sum('skipped'), didNotRun: sum('did not run'),
  };
  const { passed, ...bad } = counts;
  const clean = logs.every((l) => l.code === 0 && /^\s+\d+ passed \(/m.test(l.text)) && Object.values(bad).every((n) => n === 0);
  return {
    id: 'test:e2e', result: clean ? 'pass' : 'fail', counts, parts: true,
    seconds: logs.reduce((n, l) => n + l.seconds, 0), tail: logs.map((l) => l.text).join('\n'),
  };
}

/** The reading a check uses: the recorded one when it holds, else for `test:e2e` that of its parts. */
function reading(id, name, third) {
  const built = third === 'built';
  const earlier = third && !built ? [stepId(third)] : [];
  const entry = entryOf(name);
  const old = staleness(entry, stepId(id), built);
  if (name !== 'test:e2e' || (!old && ['pass', 'known'].includes(outcome(entry)))) return { entry, old };
  const parts = inParts([id, ...earlier], built);
  return parts ? { entry: parts, old: null } : { entry, old };
}
const partsLine = ({ passed, failed }) =>
  `Open: pnpm test:e2e not run whole in one go here; in ${PARTS.length} parts ${passed} passed, ${failed} failed`;
const OPEN = `Open: pnpm test:e2e does not exit 0, only ${KNOWN_E2E} fails (known red)`;
function suite() {
  const [id, name, third] = args;
  const { entry, old } = reading(id, name, third);
  if (old) stop(`${name}: ${old}`);
  const how = outcome(entry);
  const { passed = 0, failed = 0 } = entry.counts ?? {};
  if (how !== 'pass' && how !== 'known') stop(`${name}: ${how}`);
  const least = before(name);
  if (!(passed + failed > least)) stop(`${name}: ${passed} passed, more than ${least} expected (this track adds tests)`);
  if (entry.parts && !says(reportOf(id), partsLine(entry.counts))) stop(`${reportOf(id)} lacks the line "${partsLine(entry.counts)}"`);
  if (how === 'pass') return `${name}: ${passed} passed in ${entry.seconds} s${entry.parts ? `, in ${PARTS.length} parts` : ''}`;
  if (!says(reportOf(id), OPEN)) stop(`${reportOf(id)} lacks the line "${OPEN}"`);
  const r = spawnSync('pnpm', ['test:e2e', KNOWN_E2E], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status !== 0) stop(`${KNOWN_E2E} fails alone too:\n${r.stdout.slice(-3000)}`);
  return `${name}: ${passed} passed, only ${KNOWN_E2E} red, green alone; the closing condition stays open`;
}
function fresh() {
  const [id, ...names] = args;
  for (const name of names) {
    const entry = entryOf(name);
    if (entry.result !== 'pass') stop(`${name}: result is ${entry.result}`);
    const old = staleness(entry, stepId(id), false);
    if (old) stop(`${name}: ${old}`);
  }
  return names.join(', ');
}
function k1() {
  const id = stepId(args[0]);
  const entry = entryOf('kpi:k1');
  const reading = json('autobuild/kpi.json')?.K1;
  const old = staleness(entry, id, false);
  if (old) stop(old);
  if (reading?.value !== 0 || reading.pass !== true) stop(`K1 reads ${JSON.stringify(reading?.value)}, 0 leaks expected`);
  if (entry.result === 'pass') return `0 leaks in ${entry.seconds} s`;
  const alone = logOf(id, 'k1-alone');
  if (!entry.timedOut) stop(`kpi:k1 is ${entry.result} and did not end on its time`);
  if (!isOf(alone, treeNow()) || alone.code !== 0 || !/^K1: 0 leaks /m.test(alone.text)) stop('over its time: run it alone (start <step> k1-alone)');
  if (!says(reportOf(id), 'K1: over 240 s, no leak')) stop('the report lacks the line "K1: over 240 s, no leak"');
  return `over 240 s; alone 0 leaks in ${alone.seconds} s`;
}
async function floors() {
  const [id, earlier] = args;
  const { floor } = await import('../../tools/accept/run.mjs');
  const e2e = reading(id, 'test:e2e', earlier).entry;
  const open = e2e.parts || (outcome(e2e) === 'known' && says(reportOf(id), OPEN));
  const bad = floor({ root }).filter((l) => !(open && l.startsWith('test:e2e: ')));
  if (bad.length) stop(bad.join('; '));
  const said = [];
  for (const name of Object.keys(BEFORE)) {
    const { minPassed } = json('tools/accept/suites.json').suites.find((s) => s.id === name);
    if (open && name === 'test:e2e') {
      // `--floor --raise` reads whole runs only, so the number stays main's; fewer may not pass.
      const { passed, failed } = e2e.counts;
      if (passed + failed < minPassed) stop(`${name}: ${passed} passed, at least ${minPassed}`);
      continue;
    }
    const { passed } = entryOf(name).counts;
    if (minPassed !== passed) stop(`${name}: minPassed ${minPassed}, ${passed} passed: node tools/accept/run.mjs --floor --raise`);
    said.push(`${name} ${minPassed}`);
  }
  return `minPassed ${said.join(', ')}`;
}
function seconds() {
  const [id, name, max, third] = args;
  const { entry } = reading(id, name, third);
  const lead = `Room: ${name} ${entry.seconds} s, because `;
  if (entry.seconds <= Number(max)) return `${name} ${entry.seconds} s of ${max}`;
  if (!read(reportOf(stepId(id))).split('\n').some((l) => l.startsWith(lead) && l.length > lead.length + 20))
    stop(`${name} took ${entry.seconds} s, at most ${max}, and the report has no "${lead}…"`);
  return `${name} ${entry.seconds} s, over ${max}, explained`;
}
function journeys() {
  const [id, max, ...specs] = args;
  if (!/^Browser seconds: \d+(\.\d+)?$/m.test(read(reportOf(stepId(id))))) stop('the report lacks the line "Browser seconds: <n>"');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = at(`.tmp/${id}-journeys.json`);
  writeFileSync(out, '');
  const r = spawnSync('pnpm', ['test:e2e', ...specs, '--reporter=list,json'], {
    cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out },
  });
  if (r.status !== 0) stop(`${specs.join(', ')}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-4000)}`);
  const { suites, stats, config } = JSON.parse(readFileSync(out, 'utf8'));
  const all = (s) => [...(s.specs ?? []), ...(s.suites ?? []).flatMap(all)];
  const runs = suites.flatMap(all).flatMap((s) => s.tests).flatMap((x) => x.results);
  if (!runs.length || stats.skipped || stats.flaky || config.workers !== 1) stop('not a full run with one worker');
  const from = Math.min(...runs.map((x) => Date.parse(x.startTime)));
  const wall = (Math.max(...runs.map((x) => Date.parse(x.startTime) + x.duration)) - from) / 1000;
  if (wall > Number(max)) stop(`${wall.toFixed(1)} s, at most ${max}: shorten the journeys, raise nothing`);
  return `${runs.length} tests in ${wall.toFixed(1)} s of ${max}`;
}

// ---------- the rest ----------

async function staticChecks() {
  const ensure = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, encoding: 'utf8' });
  if (ensure.status !== 0) stop(`tools/db/ensure.mjs: ${ensure.stdout}${ensure.stderr}`);
  const results = await Promise.all(
    ['typecheck', 'lint', 'check'].map(
      (name) =>
        new Promise((done) => {
          let out = '';
          const child = spawn('pnpm', [name], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
          for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (out += d));
          child.on('error', (e) => done({ name, code: 127, out: String(e) }));
          child.on('close', (code) => done({ name, code: code ?? 1, out }));
        }),
    ),
  );
  for (const r of results) if (r.code !== 0) console.error(`--- pnpm ${r.name} ---\n${r.out.slice(-6000)}`);
  const said = results.map((r) => `${r.name} exit ${r.code}`).join(', ');
  if (results.some((r) => r.code !== 0)) stop(said);
  return said;
}
function seeds() {
  for (const c of ['db:setup', 'db:migrate']) {
    const r = spawnSync('pnpm', [c], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.status !== 0) stop(`pnpm ${c}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
  }
  const once = () => {
    const r = spawnSync('pnpm', ['seed'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.status !== 0) stop(`pnpm seed: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
    return r.stdout;
  };
  const versions = (out) => [...out.matchAll(/^seed: template (\S+) version (\d+)$/gm)].map((m) => `${m[1]} ${m[2]}`);
  const [one, two] = [once(), once()];
  if (!versions(two).length) stop('pnpm seed names no template version');
  if (versions(one).join() !== versions(two).join()) stop(`the second seed made new template versions: ${versions(two).join(', ')}`);
  const made = [...two.matchAll(/^seed: (.+) \((\d+) (?:records|items) made\)$/gm)];
  if (made.length < 3) stop('pnpm seed does not say how many records it made');
  const more = made.filter((m) => m[2] !== '0');
  if (more.length) stop(`the second seed made records: ${more.map((m) => m[0]).join('; ')}`);
  return `the second run changed nothing (${versions(two).join(', ')})`;
}
function shots() {
  const dir = 'autobuild/reports/TUI09-screens';
  if (!existsSync(at(dir))) stop(`${dir} is missing`);
  const files = readdirSync(at(dir)).filter((f) => /\.(png|jpe?g|webp)$/.test(f));
  const missing = SHOTS.flatMap((n) => [`${n}-desktop`, `${n}-phone`]).filter(
    (n) => !files.some((f) => f.replace(/\.[a-z]+$/, '') === n),
  );
  if (missing.length) stop(`missing: ${missing.join(', ')}`);
  let sum = 0;
  for (const f of files) {
    const { size } = statSync(at(`${dir}/${f}`));
    if (size < 3000) stop(`${f} is nearly empty`);
    if (size > 200_000) stop(`${f} is over 200 kB`);
    sum += size;
  }
  if (sum > 5_000_000) stop('the pictures are over 5 MB together');
  return `${files.length} pictures, ${Math.round(sum / 1000)} kB`;
}

const commands = {
  start, inner, wait, static: staticChecks, verified, suite, fresh, k1, floors, seconds, journeys, seeds, shots,
};
if (!commands[cmd]) stop(`usage: ${Object.keys(commands).filter((c) => c !== 'inner').join(' | ')}`);
console.log(`tui09-checks ${cmd}: ${await commands[cmd]()}`);
