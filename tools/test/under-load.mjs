#!/usr/bin/env node
// One test, run again and again while the phases of `pnpm verify` load the machine (track TVSP,
// KVSP3). The load is typecheck, lint, check and the whole vitest suite side by side, each in its
// own process group and started again when it ends; the target runs one after another, each in a
// fresh vitest process with vitest's own timeout (no timeout option is ever passed).
//
//   node tools/test/under-load.mjs --runs <n> --file <test file> --name <test name> [--limit-ms <ms>]
//
// `--limit-ms` is only for a test that declares its own timeout; its value is that timeout, never
// a value above it. Without it the limit is vitest's default of 5,000 ms.
//
// A run counts only when vitest exits 0 and its JSON report has exactly one test whose full name
// contains <name>, that test passed in under the limit (5,000 ms), and no other test ran. Prints each run,
// then `under-load: <file> "<name>": <passed>/<n> passed, max <ms> ms, median <ms> ms`; exits 1
// unless every run counted. Every load process is stopped with its whole tree at the end, on a
// failure and on SIGINT/SIGTERM. Load output goes to .tmp/tvsp/load-<phase>.log, nothing to
// .tmp/verify/.
import { execFileSync, spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Vitest's default test timeout; a run at or over it does not count. */
export const LIMIT_MS = 5000;

/** The phases of `pnpm verify` that load the machine, as TVSPS03 runs them side by side. */
export const LOAD_PHASES = [
  { name: 'typecheck', args: ['typecheck', '--force'] },
  { name: 'lint', args: ['lint'] },
  { name: 'check', args: ['check'] },
  { name: 'vitest', args: ['exec', 'vitest', 'run', '--reporter=dot'] },
];

/** `name` as a regular expression that matches exactly that text (vitest's `-t` is a pattern). */
export function escapeRegex(name) {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const RAN = new Set(['passed', 'failed']);

/**
 * The verdict on one target run: `{ counted, reason, duration, endTime }`. `report` is vitest's
 * JSON report (or null when none was written), `exitCode` the exit code of the run.
 */
export function judge(report, name, exitCode, limitMs = LIMIT_MS) {
  const fail = (reason, extra = {}) => ({
    counted: false,
    reason,
    duration: null,
    endTime: null,
    ...extra,
  });
  if (!report || !Array.isArray(report.testResults)) return fail('no JSON report');
  const tests = report.testResults.flatMap((file) =>
    (file.assertionResults ?? []).map((test) => ({ test, file })),
  );
  const fullName = (t) => t.fullName ?? [...(t.ancestorTitles ?? []), t.title].join(' ');
  const matches = tests.filter(({ test }) => fullName(test).includes(name));
  if (matches.length === 0) return fail(`no test named "${name}"`);
  if (matches.length > 1) return fail(`${matches.length} tests named "${name}"`);
  const [{ test, file }] = matches;
  const duration = typeof test.duration === 'number' ? test.duration : null;
  const endTime = typeof file.endTime === 'number' ? file.endTime : null;
  const others = tests.filter((t) => t.test !== test && RAN.has(t.test.status));
  if (others.length > 0) {
    return fail(`another test ran: "${fullName(others[0].test)}"`, {
      duration,
      endTime,
    });
  }
  if (test.status !== 'passed') return fail(`the test is ${test.status}`, { duration, endTime });
  if (duration === null) return fail('the test has no duration');
  if (duration >= limitMs) {
    return fail(`the test took ${Math.round(duration)} ms, ${limitMs} or more`, {
      duration,
      endTime,
    });
  }
  if (exitCode !== 0) return fail(`vitest exited ${exitCode}`, { duration, endTime });
  return { counted: true, reason: 'passed', duration, endTime };
}

/** `under-load: …` with the max and median of the test durations that were measured. */
export function summary(file, name, verdicts) {
  const durations = verdicts
    .map((v) => v.duration)
    .filter((d) => typeof d === 'number')
    .sort((a, b) => a - b);
  const passed = verdicts.filter((v) => v.counted).length;
  const ms = (x) => (x === undefined ? 'n/a' : String(Math.round(x)));
  const mid = durations.length / 2;
  const median =
    durations.length === 0
      ? undefined
      : durations.length % 2
        ? durations[Math.floor(mid)]
        : (durations[mid - 1] + durations[mid]) / 2;
  return `under-load: ${file} "${name}": ${passed}/${verdicts.length} passed, max ${ms(durations.at(-1))} ms, median ${ms(median)} ms`;
}

/** `--runs`, `--file`, `--name` and `--limit-ms`; throws on anything missing or unknown. */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!['--runs', '--file', '--name', '--limit-ms'].includes(key) || value === undefined) {
      throw new Error(`under-load: unknown or incomplete argument ${key}`);
    }
    out[key.slice(2)] = value;
  }
  const runs = Number(out.runs);
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error('under-load: --runs must be a whole number from 1');
  if (!out.file || !out.name) throw new Error('under-load: --file and --name are required');
  let limitMs = LIMIT_MS;
  if ('limit-ms' in out) {
    limitMs = /^[0-9]+$/.test(out['limit-ms']) ? Number(out['limit-ms']) : NaN;
    if (!Number.isSafeInteger(limitMs) || limitMs < 1)
      throw new Error('under-load: --limit-ms must be a whole number above 0');
  }
  return { runs, file: out.file, name: out.name, limitMs };
}

// ---------- the load ----------

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const logDir = join(root, '.tmp', 'tvsp');

/** Every process below `pid` (from `ps`), deepest last. */
function descendants(pid) {
  let table;
  try {
    table = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' });
  } catch {
    return [];
  }
  const children = new Map();
  for (const line of table.split('\n')) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (!child) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(child);
  }
  const out = [];
  const queue = [pid];
  while (queue.length) {
    for (const child of children.get(queue.shift()) ?? []) {
      out.push(child);
      queue.push(child);
    }
  }
  return out;
}

const signal = (pid, sig) => {
  try {
    process.kill(pid, sig);
  } catch {
    // already gone
  }
};

/** The process group and every process below its leader, also those that left the group. */
function killTree(pid, sig) {
  const below = descendants(pid);
  signal(-pid, sig);
  for (const p of below) signal(p, sig);
}

class Load {
  constructor() {
    this.stopping = false;
    this.running = new Map(); // phase name -> child
    this.target = null; // the target run in progress, stopped with the load
    this.vitestLog = join(logDir, 'load-vitest.log');
  }

  start() {
    mkdirSync(logDir, { recursive: true });
    for (const phase of LOAD_PHASES) this.launch(phase, true);
  }

  launch(phase, first) {
    if (this.stopping) return;
    const log = join(logDir, `load-${phase.name}.log`);
    // The vitest log is started fresh once, so that its first results are this run's.
    const fd = openSync(log, first ? 'w' : 'a');
    const child = spawn('pnpm', phase.args, {
      cwd: root,
      detached: true, // its own process group
      stdio: ['ignore', fd, fd],
    });
    closeSync(fd);
    this.running.set(phase.name, child);
    child.on('exit', () => {
      this.running.delete(phase.name);
      if (!this.stopping) this.launch(phase, false);
    });
  }

  /** Resolves once the vitest phase printed its first test result (a dot). */
  async firstResults(maxMs = 20 * 60_000) {
    const until = Date.now() + maxMs;
    while (Date.now() < until && !this.stopping) {
      if (
        existsSync(this.vitestLog) &&
        /[·×]|Test Files/.test(readFileSync(this.vitestLog, 'utf8'))
      ) {
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(
      `under-load: no vitest result in ${this.vitestLog} after ${maxMs / 60_000} minutes`,
    );
  }

  /** Stops every load process with its whole tree; waits until they are gone. */
  async stop() {
    this.stopping = true;
    const pids = [...this.running.values(), this.target].map((c) => c?.pid).filter(Boolean);
    for (const pid of pids) killTree(pid, 'SIGTERM');
    const until = Date.now() + 10_000;
    while (Date.now() < until && pids.some((pid) => alive(-pid))) {
      await new Promise((r) => setTimeout(r, 200));
    }
    for (const pid of pids) killTree(pid, 'SIGKILL');
  }

  /** Synchronous last resort on exit. */
  stopNow() {
    this.stopping = true;
    for (const child of [...this.running.values(), this.target]) {
      if (child?.pid) killTree(child.pid, 'SIGKILL');
    }
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ---------- the target runs ----------

function runTarget(load, file, name, outFile) {
  return new Promise((done) => {
    rmSync(outFile, { force: true });
    const started = Date.now();
    const child = spawn(
      'pnpm',
      [
        'exec',
        'vitest',
        'run',
        file,
        '-t',
        escapeRegex(name),
        '--reporter=json',
        `--outputFile.json=${outFile}`,
      ],
      {
        cwd: root,
        detached: true, // its own process group, so that a stop takes its workers too
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    load.target = child;
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-4000);
    });
    child.on('exit', (code) => {
      if (load.target === child) load.target = null;
      const wall = Date.now() - started;
      let report = null;
      try {
        report = JSON.parse(readFileSync(outFile, 'utf8'));
      } catch {
        report = null;
      }
      done({ started, wall, code: code ?? 1, report, stderr });
    });
  });
}

async function main() {
  const { runs, file, name, limitMs } = parseArgs(process.argv.slice(2));
  const load = new Load();
  const scratch = mkdtempSync(join(tmpdir(), 'under-load-'));
  let finished = false;
  const finish = async (code) => {
    if (finished) return;
    finished = true;
    await load.stop();
    rmSync(scratch, { recursive: true, force: true });
    process.exit(code);
  };
  process.on('SIGINT', () => void finish(130));
  process.on('SIGTERM', () => void finish(143));
  process.on('exit', () => load.stopNow());

  try {
    load.start();
    console.log(
      `under-load: load started (${LOAD_PHASES.map((p) => p.name).join(', ')}); limit ${limitMs} ms; waiting for vitest's first results`,
    );
    await load.firstResults();
    const verdicts = [];
    for (let i = 1; i <= runs && !finished; i++) {
      const outFile = join(scratch, `run-${i}.json`);
      const run = await runTarget(load, file, name, outFile);
      if (finished) break; // stopped by a signal: no verdict on a killed run
      const verdict = judge(run.report, name, run.code, limitMs);
      verdicts.push(verdict);
      const setup =
        verdict.endTime !== null && verdict.duration !== null
          ? `${Math.round(verdict.endTime - verdict.duration - run.started)} ms`
          : 'n/a';
      const test = verdict.duration !== null ? `${Math.round(verdict.duration)} ms` : 'n/a';
      console.log(
        `run ${i}/${runs}: wall ${run.wall} ms, setup ${setup}, test ${test}, ${verdict.counted ? 'counted' : `NOT COUNTED (${verdict.reason})`}`,
      );
      if (!verdict.counted && !run.report && run.stderr) console.log(run.stderr.trim());
    }
    if (finished) return;
    console.log(summary(file, name, verdicts));
    await finish(verdicts.every((v) => v.counted) ? 0 : 1);
  } catch (error) {
    if (finished) return;
    console.error(error instanceof Error ? error.message : String(error));
    await finish(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
