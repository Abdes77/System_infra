// `pnpm kpi:device [--gate]`: the speed targets of the device copy (docs/design/part-13.md
// section 9; SPEC Q13.18, track T13A).
// - KI2, `device.open` with a full index: packages/server/test/device/open-timing.ts on the test
//   database (Vitest, tools/kpi/ki2.vitest.config.mjs): 50 timed calls with 1,000 ids over 10
//   types. Target: p95 at most 250 ms.
// - KI1, the warm start: e2e/perf/warm-start.spec.ts against a production build of the client app
//   (playwright.perf.config.ts, which resets `erp_e2e` and starts the stack): 15 warm and 15 cold
//   starts of a list page of 50 rows, from navigation start to the first row painted. Target: warm
//   p95 at most 1,000 ms and warm median at most 60 % of the cold median. The spec never judges
//   the targets (it also runs in `pnpm test:perf`); this command does.
// Runs KI2, then KI1. Each writes its reading to autobuild/kpi.json (KI1's value is the warm p95)
// and a row of docs/KPI_LOG.md. A run that prints no usable result line records `value: null,
// pass: false` (so does a run that fails), and the command exits 1. Otherwise it exits 0 once both are measured; with
// `--gate`, 1 when either misses its target. On SIGTERM or SIGINT it stops the running child's
// whole process group (the stack of the browser test included) and records nothing.
import { spawn } from 'node:child_process';
import { logRow } from './k3.mjs';
import { gateExit, isMain, record, repoRoot } from './lib.mjs';

export const KI1_TARGET =
  'warm p95 <= 1000 ms and warm median <= 60% of cold median (15 runs each, a list page of 50 rows, production build)';
export const KI2_TARGET = 'p95 <= 250 ms for 1,000 ids over 10 types (50 calls)';
export const KI1_WARM_P95_MAX_MS = 1000;
export const KI1_RATIO_MAX = 0.6;
export const KI2_P95_MAX_MS = 250;
export const KI1_ROWS = 50;
export const KI1_RUNS = 15;
export const KI2_CALLS = 50;
export const KI2_IDS = 1000;
export const KI2_TYPES = 10;

export const KI2_COMMAND = ['exec', 'vitest', 'run', '--config', 'tools/kpi/ki2.vitest.config.mjs'];
export const KI1_COMMAND = [
  'exec',
  'playwright',
  'test',
  '--config',
  'playwright.perf.config.ts',
  'e2e/perf/warm-start.spec.ts',
  '--trace',
  'off',
];

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** The JSON after `marker` on the first line that holds it, or null. */
function resultLine(out, marker) {
  const line = out.split('\n').find((l) => l.includes(`${marker} `));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(line.indexOf(`${marker} `) + marker.length + 1));
    return r && typeof r === 'object' ? r : null;
  } catch {
    return null;
  }
}

const runsOk = (s) => s && finite(s.runs) && finite(s.medianMs) && finite(s.p95Ms);

/** The spec's `KI1_RESULT {json}`, or null when there is none or it lacks a number. */
export function parseKi1(out) {
  const r = resultLine(out, 'KI1_RESULT');
  return r && finite(r.rows) && runsOk(r.cold) && runsOk(r.warm) ? r : null;
}

/** The harness's `KI2_RESULT {json}`, or null when there is none or it lacks a number. */
export function parseKi2(out) {
  const r = resultLine(out, 'KI2_RESULT');
  return r &&
    finite(r.calls) &&
    finite(r.ids) &&
    finite(r.types) &&
    finite(r.p95Ms) &&
    finite(r.medianMs)
    ? r
    : null;
}

/** Why a KI1 result does not measure what the target says, or null when it does. */
export function ki1Refusal(r) {
  if (r.rows !== KI1_ROWS) return `the page showed ${r.rows} rows, not ${KI1_ROWS}`;
  for (const name of ['warm', 'cold']) {
    if (r[name].runs < KI1_RUNS) return `${r[name].runs} ${name} runs, fewer than ${KI1_RUNS}`;
  }
  if (!(r.cold.medianMs > 0)) return 'the cold median is not above 0 ms';
  return null;
}

/** Why a KI2 result does not measure what the target says, or null when it does. */
export function ki2Refusal(r) {
  if (r.calls < KI2_CALLS) return `${r.calls} calls, fewer than ${KI2_CALLS}`;
  if (r.ids !== KI2_IDS) return `an index of ${r.ids} ids, not ${KI2_IDS}`;
  if (r.types !== KI2_TYPES) return `${r.types} types, not ${KI2_TYPES}`;
  return null;
}

const round = (n, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** The KI1 reading: the warm p95; the ratio of the medians is part of the verdict. */
export function ki1Reading(r) {
  // Judged on the exact ratio; the rounded one is only shown (0.604 is a miss, not 0.6).
  const exact = r.warm.medianMs / r.cold.medianMs;
  const ratio = round(exact);
  const pass = r.warm.p95Ms <= KI1_WARM_P95_MAX_MS && exact <= KI1_RATIO_MAX;
  return {
    value: r.warm.p95Ms,
    target: KI1_TARGET,
    pass,
    detail: `warm p95 ${r.warm.p95Ms} ms, warm median ${r.warm.medianMs} ms, cold median ${r.cold.medianMs} ms, warm/cold median ${ratio} (at most ${KI1_RATIO_MAX}); cold p95 ${r.cold.p95Ms} ms; ${r.warm.runs} warm and ${r.cold.runs} cold runs, ${r.rows} rows, production build (e2e/perf/warm-start.spec.ts)`,
  };
}

/** The KI2 reading: the p95 of the timed calls. */
export function ki2Reading(r) {
  return {
    value: r.p95Ms,
    target: KI2_TARGET,
    pass: r.p95Ms <= KI2_P95_MAX_MS,
    detail: `p95 ${r.p95Ms} ms, median ${r.medianMs} ms over ${r.calls} calls; ${r.ids} ids over ${r.types} types, every id confirmed (packages/server/test/device/open-timing.ts)`,
  };
}

/** The reading of a run that gave no usable result. */
export function noReading(target, why) {
  return { value: null, target, pass: false, detail: `no reading: ${why}` };
}

/** The docs/KPI_LOG.md row of a reading. */
export function logLine(date, step, id, reading) {
  const verdict =
    reading.value === null ? 'no reading' : reading.pass ? 'target met' : 'target missed';
  const what =
    reading.value === null
      ? 'none'
      : id === 'KI1'
        ? `warm p95 ${reading.value} ms`
        : `p95 ${reading.value} ms`;
  return `| ${date} | ${step} | ${id} | ${what} | ${verdict}; ${reading.detail} |`;
}

/**
 * The reading of one KPI from its run: none when the run failed or printed no usable result
 * line; a result that does not measure the target is refused; else it is judged.
 */
export function readingOf(out, status, { parse, refusal, reading, target }) {
  if (status !== 0) return noReading(target, `the run failed (exit ${status})`);
  const r = parse(out);
  if (!r) return noReading(target, 'no result line');
  const refused = refusal(r);
  if (refused) return noReading(target, refused);
  return reading(r);
}

/** The exit code of the command for the recorded readings. */
export function exitCode(readings, argv) {
  if (readings.some((r) => r.value === null)) return 1;
  return readings.some((r) => gateExit(r, argv) !== 0) ? 1 : 0;
}

// ---- the command ----

let child = null;
let stopping = false;

/** Runs `pnpm <args>` in its own process group, shows its output and returns it. */
function run(args) {
  return new Promise((resolve) => {
    const p = spawn('pnpm', args, {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    child = p;
    let stdout = '';
    p.stdout.on('data', (chunk) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    p.on('error', () => {});
    p.on('close', (status) => {
      if (child === p) child = null;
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
    try {
      process.kill(-running.pid, 'SIGTERM');
    } catch {}
    const timer = setTimeout(() => {
      try {
        process.kill(-running.pid, 'SIGKILL');
      } catch {}
    }, 5000);
    await exited;
    clearTimeout(timer);
  }
  console.error(`kpi:device: stopped by ${signal}; no reading recorded`);
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function main() {
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  const step = process.env.KI_STEP || 'T13AS10';
  const date = new Date().toISOString().slice(0, 10);
  const kpis = [
    {
      id: 'KI2',
      command: KI2_COMMAND,
      parse: parseKi2,
      refusal: ki2Refusal,
      reading: ki2Reading,
      target: KI2_TARGET,
    },
    {
      id: 'KI1',
      command: KI1_COMMAND,
      parse: parseKi1,
      refusal: ki1Refusal,
      reading: ki1Reading,
      target: KI1_TARGET,
    },
  ];
  const readings = [];
  for (const kpi of kpis) {
    const { status, stdout } = await run(kpi.command);
    if (stopping) return;
    const reading = readingOf(stdout, status, kpi);
    record(kpi.id, reading);
    logRow(repoRoot, logLine(date, step, kpi.id, reading));
    const verdict =
      reading.value === null ? 'no reading' : reading.pass ? 'target met' : 'target missed';
    console.log(`kpi:device: ${kpi.id} ${verdict}; ${reading.detail}`);
    readings.push(reading);
  }
  process.exit(exitCode(readings, process.argv));
}

if (isMain(import.meta.url)) await main();
