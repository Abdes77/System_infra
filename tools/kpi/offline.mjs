// `pnpm kpi:offline [--gate]`: the offline targets that need no browser (docs/design/part-21.md
// section 9, KV1 to KV5; autobuild/SPEC.md Q21.52 to Q21.57; track T21C, whose readings are named
// KOF1 to KOF5). One Vitest run (tools/kpi/offline.vitest.config.mjs) of three harnesses in
// packages/server/test/offline on the test database, one after another; each prints one line
// `KV<n> {json}`:
// - KOF2, exactly once (replay-kv2.ts): 300 changes made offline while a colleague changes 30 of the
//   same records, 10 in the same field. Value: seconds from the reconnect until all were sent.
//   Target: at most 60 s, 0 lost, 0 applied twice, exactly the 10 same-field conflicts.
// - KOF4, `offline.check` (check-timing.ts): 50 timed calls with 500 items over 10 types. Value: the
//   p95. Target: at most 300 ms.
// - KOF5, the working sets (workset-kv5.ts): 2,000 rows downloaded and sealed (the value, in seconds;
//   at most 15 s), and a colleague's change stored: the slowest of 10 plus the feed's poll period of
//   an active user (at most 20 s).
// - KOF1, the offline start in a production build, needs a browser: recorded as not measured and
//   never judged. KOF3 is proven by `pnpm test:pwa` and the offline suites, not here.
// Writes each reading to autobuild/kpi.json and a row of docs/KPI_LOG.md. A harness that prints no
// usable line records `value: null` for its KPI, and the command exits 1; so it does when the run
// itself failed. With `--gate` it exits 1 on a miss too. On SIGTERM or SIGINT it stops the run's
// whole process group and records nothing.
import { spawn } from 'node:child_process';
import { exitCode, noReading, readingOf } from './device.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const COMMAND = ['exec', 'vitest', 'run', '--config', 'tools/kpi/offline.vitest.config.mjs'];

export const KOF2_SENT_MAX_MS = 60_000;
export const KOF4_P95_MAX_MS = 300;
export const KOF5_DOWNLOAD_MAX_MS = 15_000;
export const KOF5_STORED_MAX_MS = 20_000;

/** What each result must have measured: the numbers of the target, by the name in the result. */
const KOF2_SIZE = { creates: 100, updates: 150, removes: 50, colleague: 30, sameField: 10 };
const KOF4_SIZE = { calls: 50, items: 500, types: 10 };
const KOF5_SIZE = { rows: 2000, changes: 10, periodMs: 15_000, cut: 0 };

export const KOF1_READING = {
  value: null,
  target:
    'network off: the last screen (a list of 50 rows) p95 <= 1500 ms (15 runs, production build)',
  pass: false,
  detail: 'not measured (no new browser tests, chain B rule)',
};

/** The JSON of the line that begins with `marker`, or null without one or without its numbers. */
export function parseLine(out, marker, numbers) {
  const line = out.split('\n').find((l) => l.startsWith(`${marker} {`));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(marker.length + 1));
    return numbers.every((name) => Number.isFinite(r[name])) ? r : null;
  } catch {
    return null;
  }
}

/** Why a result does not measure what the target says, or null when it does. */
function sizeRefusal(r, size) {
  for (const [name, wanted] of Object.entries(size)) {
    if (r[name] !== wanted) return `${name} is ${r[name]}, not ${wanted}`;
  }
  return null;
}

const seconds = (ms) => Math.round(ms / 10) / 100;

const kpi = (id, marker, target, size, numbers, judge) => ({
  id,
  target,
  parse: (out) => parseLine(out, marker, [...Object.keys(size), ...numbers]),
  refusal: (r) => sizeRefusal(r, size),
  reading: (r) => ({ target, ...judge(r) }),
});

export const KPIS = [
  kpi(
    'KOF2',
    'KV2',
    '300 changes made offline, a colleague changes 30 of the same records (10 in the same field): 0 lost, 0 applied twice, exactly 10 conflicts, all sent <= 60 s after the reconnect',
    KOF2_SIZE,
    [
      'sentMs',
      'unsent',
      'applied',
      'lost',
      'twice',
      'extra',
      'conflicts',
      'clashes',
      'overwritten',
    ],
    (r) => ({
      value: seconds(r.sentMs),
      pass:
        r.sentMs <= KOF2_SENT_MAX_MS &&
        r.unsent === 0 &&
        r.applied === 290 &&
        r.lost === 0 &&
        r.twice === 0 &&
        r.extra === 0 &&
        r.conflicts === 10 &&
        r.clashes === 10 &&
        r.overwritten === 0,
      detail: `${seconds(r.sentMs)} s until all were sent (${r.unsent} left), ${r.applied} commands with exactly one audit row, ${r.lost} lost, ${r.twice} applied twice, ${r.extra} other audit rows, ${r.conflicts} conflicts (${r.clashes} of the 10 same-field ones), ${r.overwritten} of the colleague's 30 changes overwritten (packages/server/test/offline/replay-kv2.ts)`,
    }),
  ),
  kpi(
    'KOF4',
    'KV4',
    'offline.check p95 <= 300 ms for 500 items over 10 types (50 calls)',
    KOF4_SIZE,
    ['p95Ms', 'medianMs'],
    (r) => ({
      value: r.p95Ms,
      pass: r.p95Ms <= KOF4_P95_MAX_MS,
      detail: `p95 ${r.p95Ms} ms, median ${r.medianMs} ms over ${r.calls} calls; ${r.items} items over ${r.types} types, every id confirmed (packages/server/test/offline/check-timing.ts)`,
    }),
  ),
  kpi(
    'KOF5',
    'KV5',
    "2,000 rows of one type downloaded and sealed <= 15 s; a colleague's change of a working-set row stored <= 20 s with the feed on",
    KOF5_SIZE,
    ['downloadMs', 'storedMs'],
    (r) => {
      const storedMs = r.storedMs + r.periodMs;
      return {
        value: seconds(r.downloadMs),
        pass: r.downloadMs <= KOF5_DOWNLOAD_MAX_MS && storedMs <= KOF5_STORED_MAX_MS,
        detail: `${r.rows} rows downloaded and sealed in ${seconds(r.downloadMs)} s; a colleague's change stored within ${seconds(storedMs)} s (the slowest of ${r.changes}: ${seconds(r.storedMs)} s from its commit, plus the poll period of ${seconds(r.periodMs)} s) (packages/server/test/offline/workset-kv5.ts)`,
      };
    },
  ),
];

/**
 * The readings of KOF2, KOF4 and KOF5 from the output of the one run. A harness prints its line only
 * when it got to its end, so the line counts although another harness failed the run.
 */
export function readingsOf(out, status) {
  return KPIS.map((k) => {
    const reading =
      status !== 0 && !k.parse(out)
        ? noReading(k.target, `the run failed (exit ${status})`)
        : readingOf(out, 0, k);
    return { id: k.id, reading };
  });
}

const verdictOf = (reading) =>
  reading.value === null ? 'no reading' : reading.pass ? 'target met' : 'target missed';

/** The docs/KPI_LOG.md row of a reading. */
export function logLine(date, step, id, reading) {
  const row = (what, note) => `| ${date} | ${step} | ${id} | ${what} | ${note} |`;
  if (id === 'KOF1') return row('none', reading.detail);
  const { value } = reading;
  const what = {
    KOF2: `all sent in ${value} s`,
    KOF4: `p95 ${value} ms`,
    KOF5: `2,000 rows in ${value} s`,
  }[id];
  return row(value === null ? 'none' : what, `${verdictOf(reading)}; ${reading.detail}`);
}

/** The exit code: KOF1 is not among `readings`, so it is never judged. */
export function exitCodeOf(readings, status, argv) {
  if (status !== 0) return 1;
  return exitCode(
    readings.map((r) => r.reading),
    argv,
  );
}

// ---- the command (the process handling is that of device.mjs) ----

let child = null;
let stopping = false;

/** Runs `pnpm <args>` in its own process group, shows its output and returns it. */
function run(args) {
  return new Promise((resolve) => {
    child = spawn('pnpm', args, {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    child.on('error', () => {});
    child.on('close', (status) => {
      child = null;
      resolve({ status, stdout });
    });
  });
}

async function stop(signal) {
  if (stopping) return;
  stopping = true;
  const running = child;
  if (running?.pid) {
    const exited = new Promise((resolve) => running.once('close', resolve));
    const kill = (how) => {
      try {
        process.kill(-running.pid, how);
      } catch {}
    };
    kill('SIGTERM');
    const timer = setTimeout(() => kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timer);
  }
  console.error(`kpi:offline: stopped by ${signal}; no reading recorded`);
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function main() {
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  const step = process.env.KI_STEP || 'T21CS14a';
  const date = new Date().toISOString().slice(0, 10);
  const { status, stdout } = await run(COMMAND);
  if (stopping) return;
  const judged = readingsOf(stdout, status);
  for (const { id, reading } of [{ id: 'KOF1', reading: KOF1_READING }, ...judged]) {
    record(id, reading);
    logRow(repoRoot, logLine(date, step, id, reading));
    const verdict = id === 'KOF1' ? 'not judged' : verdictOf(reading);
    console.log(`kpi:offline: ${id} ${verdict}; ${reading.detail}`);
  }
  process.exit(exitCodeOf(judged, status, process.argv));
}

if (isMain(import.meta.url)) await main();
