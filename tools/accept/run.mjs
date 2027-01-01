// `pnpm accept:run [--extras] [--only <id>[,<id>...]] [--strict]` runs the suites of
// tools/accept/suites.json one after another, each with its own time limit, and writes
// docs/acceptance/suites.json (an array of
// { id, command, result: "pass" | "fail" | "missed" | "not built" | "skipped", exitCode, seconds,
//   at, kpi?, counts?, notBuilt?, needs?, timedOut?, tail }).
//   - A suite that names a KPI gets its result from the exit code and the reading: `missed` is a
//     KPI that was measured and misses its target. A browser suite (`minPassed`) passes only with
//     its full count of tests (`counts` is Playwright's summary).
//   - `--only` runs the named suites (also extras suites) in list order and merges their entries
//     into the existing file: the same id is replaced in place, a new one appended.
//   - `--strict` exits 1 when a suite of the run is fail, missed or not built; without it the
//     command exits 0 whenever it reached the end of the list.
//   - `--floor [--raise]` runs nothing: it checks the recorded browser suites against `minPassed`
//     and, with `--raise`, raises `minPassed` to the count that passed (never lowers it).
// `--check [--extras]` fails unless that file has an entry with an allowed result for every suite
// and the time limits add up to at most MAX_TOTAL_SECONDS.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isBuilt, isMain, kpiVerdict, readKpi, repoRoot, writeReading } from '../kpi/lib.mjs';

export const MAX_TOTAL_SECONDS = 12600;
export const MAX_EXTRAS_TOTAL_SECONDS = 16200;
export const RESULTS = ['pass', 'fail', 'missed', 'not built', 'skipped'];
export const SUITES_FILE = 'tools/accept/suites.json';
export const OUT_FILE = 'docs/acceptance/suites.json';

export function loadList(root = repoRoot, file = SUITES_FILE) {
  return JSON.parse(readFileSync(join(root, file), 'utf8'));
}

const selected = (list, extras) => list.suites.filter((s) => extras || !s.extras);

export function totalSeconds(list, extras) {
  return selected(list, extras).reduce((sum, s) => sum + s.timeout, 0);
}

// Playwright's summary lines ("96 passed (5.3m)", "1 failed", "2 flaky", "3 skipped",
// "4 did not run"), added up over the whole output of the command.
export function parseCounts(output) {
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0, didNotRun: 0 };
  const keys = {
    passed: 'passed',
    failed: 'failed',
    flaky: 'flaky',
    skipped: 'skipped',
    'did not run': 'didNotRun',
  };
  // Colour codes (FORCE_COLOR) would hide a line from the pattern.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI escape sequences
  const text = String(output).replace(/\u001b\[[0-9;]*m/g, '');
  for (const m of text.matchAll(/^\s*(\d+) (passed|failed|flaky|skipped|did not run)\b/gm))
    counts[keys[m[2]]] += Number(m[1]);
  return counts;
}

// The result of a suite that ran: { result, note? }; `note` is a last line for the tail.
export function resultOf({ exitCode, kpi, reading, minPassed, counts }) {
  if (exitCode !== 0) return { result: 'fail' };
  if (kpi) {
    const verdict = kpiVerdict(reading);
    if (verdict === 'none') return { result: 'fail', note: `no reading for ${kpi} was recorded` };
    return { result: verdict };
  }
  if (minPassed !== undefined) {
    const problems = floorProblems({ minPassed, counts });
    if (problems.length > 0)
      return { result: 'fail', note: `not a full run: ${problems.join('; ')}` };
  }
  return { result: 'pass' };
}

// What keeps a browser suite below its floor: too few passed tests, or a test that did not pass.
function floorProblems({ minPassed, counts }) {
  const c = counts ?? {};
  const problems = [];
  if (!((c.passed ?? 0) >= minPassed))
    problems.push(`${c.passed ?? 0} passed, at least ${minPassed} required`);
  for (const [key, label] of [
    ['failed', 'failed'],
    ['skipped', 'skipped'],
    ['flaky', 'flaky'],
    ['didNotRun', 'did not run'],
  ])
    if (c[key] > 0) problems.push(`${c[key]} ${label}`);
  return problems;
}

// The command's script or file is missing: `pnpm <script>` not in package.json, or `node <file>`
// that does not exist.
export function scriptMissing(command, root) {
  const words = command.trim().split(/\s+/);
  if (words[0] === 'pnpm') {
    const name = words[1];
    if (['install', 'exec', 'dlx'].includes(name)) return false;
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return !(name in (pkg.scripts ?? {}));
  }
  if (words[0] === 'node' && words[1] && !words[1].startsWith('-')) {
    return !existsSync(join(root, words[1]));
  }
  return false;
}

const lastLines = (text, n = 20) => text.replace(/\s+$/, '').split('\n').slice(-n).join('\n');

// Runs one command in its own process group; the group is killed at the time limit: SIGTERM, and
// SIGKILL `graceMs` later. `signal` (an AbortSignal) ends it the same way before that.
export function runCommand(
  command,
  { cwd, timeout, env = process.env, graceMs = 5000, signal: stop },
) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = '';
    let timedOut = false;
    const child = spawn('bash', ['-c', command], {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const take = (d) => {
      out = (out + d).slice(-200_000);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {}
    };
    let killing;
    const end = () => {
      kill('SIGTERM');
      killing ??= setTimeout(() => kill('SIGKILL'), graceMs).unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      end();
    }, timeout * 1000);
    stop?.addEventListener('abort', end, { once: true });
    const done = (code, spawnError) => {
      clearTimeout(timer);
      clearTimeout(killing);
      stop?.removeEventListener('abort', end);
      kill('SIGKILL');
      if (spawnError) out += `\n${spawnError}`;
      if (timedOut) out += `\ntimed out after ${timeout} s`;
      resolve({
        exitCode: timedOut ? null : (code ?? 1),
        seconds: Math.round((Date.now() - started) / 100) / 10,
        timedOut,
        tail: lastLines(out),
        output: out,
      });
    };
    child.on('error', (e) => done(1, String(e)));
    child.on('close', (code) => done(code));
  });
}

// A KPI reading that is still null gets notBuilt: "<step id>".
function markUnmeasured(root, kpiSteps) {
  const readings = readKpi(root);
  for (const [id, step] of Object.entries(kpiSteps)) {
    const r = readings[id];
    if (r && r.value !== null && r.value !== undefined) continue;
    if (r && typeof r.notBuilt === 'string') continue;
    writeReading(
      id,
      {
        value: null,
        pass: false,
        detail: `step ${step} is not built or did not measure`,
        notBuilt: step,
        target: r?.target,
      },
      root,
    );
  }
}

// True when `stepId` is the step the run has in progress (`current.id` of autobuild/state.json):
// its gate checks the suites the step itself adds, before the step is marked done. A suite of a
// step that is neither done nor in progress stays not built.
export function atGate(stepId, root = repoRoot) {
  try {
    const state = JSON.parse(readFileSync(join(root, 'autobuild', 'state.json'), 'utf8'));
    return typeof stepId === 'string' && stepId !== '' && state?.current?.id === stepId;
  } catch {
    return false;
  }
}

// The ids of `only` that no suite of the list has.
export function unknownSuites(list, only) {
  return only.filter((id) => !list.suites.some((s) => s.id === id));
}

const readEntries = (file) => {
  try {
    const entries = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
};

export async function runAll({
  root = repoRoot,
  extras = false,
  install = true,
  list,
  out = OUT_FILE,
  only,
} = {}) {
  list ??= loadList(root);
  if (only) {
    const unknown = unknownSuites(list, only);
    if (unknown.length > 0) throw new Error(`unknown suite ${unknown.join(', ')}`);
  }
  if (
    install &&
    existsSync(join(root, 'package.json')) &&
    !existsSync(join(root, 'node_modules'))
  ) {
    spawnSync('pnpm', ['install', '--frozen-lockfile'], {
      cwd: root,
      stdio: 'inherit',
    });
  }
  const outFile = join(root, out);
  mkdirSync(dirname(outFile), { recursive: true });
  const results = [];
  // With `only` the entries of the other suites stay as they are (byte for byte after the JSON
  // round trip); an entry of this run replaces the one with its id or is appended.
  const before = only && existsSync(outFile) ? readEntries(outFile) : [];
  const save = () => {
    const merged = only
      ? [
          ...before.map((e) => results.find((r) => r.id === e?.id) ?? e),
          ...results.filter((r) => !before.some((e) => e?.id === r.id)),
        ]
      : results;
    writeFileSync(outFile, `${JSON.stringify(merged, null, 2)}\n`);
  };
  const suites = only ? list.suites.filter((s) => only.includes(s.id)) : selected(list, extras);
  for (const suite of suites) {
    const base = { id: suite.id, command: suite.command };
    const at = () => new Date().toISOString();
    let entry;
    if (
      !(isBuilt(suite.step, root) || atGate(suite.step, root)) ||
      scriptMissing(suite.command, root)
    ) {
      entry = {
        ...base,
        result: 'not built',
        exitCode: null,
        seconds: 0,
        at: at(),
        ...(suite.kpi ? { kpi: suite.kpi } : {}),
        notBuilt: suite.step,
        tail: '',
      };
    } else {
      const missing = (suite.needs ?? []).filter((v) => !process.env[v]);
      if (missing.length > 0) {
        entry = {
          ...base,
          result: 'skipped',
          exitCode: null,
          seconds: 0,
          at: at(),
          ...(suite.kpi ? { kpi: suite.kpi } : {}),
          needs: suite.needs,
          tail: `skipped: ${missing.join(', ')} not set`,
        };
      } else {
        const r = await runCommand(suite.command, {
          cwd: root,
          timeout: suite.timeout,
        });
        const counts = suite.minPassed !== undefined ? parseCounts(r.output) : undefined;
        const { result, note } = resultOf({
          exitCode: r.exitCode,
          kpi: suite.kpi,
          reading: suite.kpi ? readKpi(root)[suite.kpi] : undefined,
          minPassed: suite.minPassed,
          counts,
        });
        entry = {
          ...base,
          result,
          exitCode: r.exitCode,
          seconds: r.seconds,
          at: at(),
          ...(suite.kpi ? { kpi: suite.kpi } : {}),
          ...(counts ? { counts } : {}),
          ...(r.timedOut ? { timedOut: true } : {}),
          tail: note ? `${r.tail}\n${note}` : r.tail,
        };
      }
    }
    results.push(entry);
    save();
    if (suite.kpi)
      markUnmeasured(root, {
        [suite.kpi]: list.kpiSteps?.[suite.kpi] ?? suite.step,
      });
  }
  if (!only) markUnmeasured(root, list.kpiSteps ?? {});
  save();
  return results;
}

// The ids of the suites of this run that did not pass and were not skipped.
export function notPassed(results) {
  return results.filter((r) => ['fail', 'missed', 'not built'].includes(r.result)).map((r) => r.id);
}

// `--floor`: every suite with `minPassed` needs an entry that passed with at least that many
// tests and none failed, skipped, flaky or not run. Returns { id, line } per suite that does not
// (ids hold colons, so callers take the id from here, not from the line).
function floorFailures({ root, list, out }) {
  const file = join(root, out);
  const entries = existsSync(file) ? readEntries(file) : [];
  const failures = [];
  for (const s of list.suites) {
    if (s.minPassed === undefined) continue;
    const e = entries.find((x) => x?.id === s.id);
    let line;
    if (!e) line = `${s.id}: no entry in ${out}`;
    else if (e.result !== 'pass') line = `${s.id}: result is ${e.result}, not pass`;
    else {
      const problems = floorProblems({
        minPassed: s.minPassed,
        counts: e.counts,
      });
      if (problems.length > 0) line = `${s.id}: ${problems.join('; ')}`;
    }
    if (line) failures.push({ id: s.id, line });
  }
  return failures;
}

// Returns one line per browser suite that does not meet its floor.
export function floor({ root = repoRoot, list, out = OUT_FILE } = {}) {
  list ??= loadList(root);
  return floorFailures({ root, list, out }).map((f) => f.line);
}

// `--floor --raise`: sets `minPassed` of each browser suite whose entry meets its floor to the
// count that passed, when that is larger. Only that number changes in the file. Returns the
// changes as { id, from, to }.
export function raiseFloor({ root = repoRoot, list, out = OUT_FILE, file = SUITES_FILE } = {}) {
  list ??= loadList(root, file);
  const failing = new Set(floorFailures({ root, list, out }).map((f) => f.id));
  const entries = readEntries(join(root, out));
  const path = join(root, file);
  let text = readFileSync(path, 'utf8');
  const changes = [];
  for (const s of list.suites) {
    if (s.minPassed === undefined || failing.has(s.id)) continue;
    const passed = entries.find((x) => x?.id === s.id)?.counts?.passed;
    if (!(passed > s.minPassed)) continue;
    const id = JSON.stringify(s.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`("id":\\s*${id}[^{}]*?"minPassed":\\s*)\\d+`);
    if (!re.test(text)) continue;
    text = text.replace(re, `$1${passed}`);
    changes.push({ id: s.id, from: s.minPassed, to: passed });
  }
  if (changes.length > 0) writeFileSync(path, text);
  return changes;
}

export function check({ root = repoRoot, extras = false, list, out = OUT_FILE } = {}) {
  list ??= loadList(root);
  const errors = [];
  const total = totalSeconds(list, extras);
  const max = extras ? MAX_EXTRAS_TOTAL_SECONDS : MAX_TOTAL_SECONDS;
  if (total > max) errors.push(`time limits add up to ${total} s, more than ${max} s`);
  const file = join(root, out);
  if (!existsSync(file)) return [...errors, `${out} is missing`];
  let entries;
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [...errors, `${out} is not valid JSON`];
  }
  if (!Array.isArray(entries)) return [...errors, `${out} is not an array`];
  for (const s of selected(list, extras)) {
    const e = entries.find((x) => x?.id === s.id);
    if (!e) errors.push(`no entry for suite ${s.id}`);
    else if (!RESULTS.includes(e.result))
      errors.push(`suite ${s.id} has result ${JSON.stringify(e.result)}`);
  }
  return errors;
}

// The command line; returns the exit code.
export async function main(
  args,
  { root = repoRoot, install = true, log = console.log, error = console.error } = {},
) {
  const extras = args.includes('--extras');
  if (args.includes('--check')) {
    const errors = check({ root, extras });
    if (errors.length > 0) {
      error(`accept: check failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
      return 1;
    }
    log('accept: suites.json ok');
    return 0;
  }
  if (args.includes('--floor')) {
    const lines = floor({ root });
    // A passing suite is raised even when another one failed; a failing one is left alone.
    const raised = args.includes('--raise') ? raiseFloor({ root }) : [];
    for (const c of raised) log(`accept: raised ${c.id}: ${c.from} -> ${c.to}`);
    if (lines.length > 0) {
      error(`accept: floor failed:\n${lines.map((l) => `  ${l}`).join('\n')}`);
      return 1;
    }
    log('accept: floor ok');
    return 0;
  }
  let only;
  const at = args.indexOf('--only');
  if (at >= 0) {
    only = (args[at + 1] ?? '').split(',').filter(Boolean);
    const unknown = unknownSuites(loadList(root), only);
    for (const id of unknown) error(`accept: unknown suite ${id}`);
    if (unknown.length > 0 || only.length === 0) {
      if (only.length === 0) error('accept: --only needs suite ids');
      return 1;
    }
  }
  const results = await runAll({ root, extras, install, only });
  for (const r of results) log(`${r.result.padEnd(9)} ${String(r.seconds).padStart(7)} s  ${r.id}`);
  const bad = notPassed(results);
  if (args.includes('--strict') && bad.length > 0) {
    error(`accept: not passed: ${bad.join(',')}`);
    return 1;
  }
  return 0;
}

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
