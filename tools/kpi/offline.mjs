// `pnpm kpi:offline [--gate]`: the measurements of offline use that need no browser
// (docs/design/part-21.md section 9, KV2, KV4, KV5; SPEC Q21.53, Q21.55 to Q21.57, track T21C).
// One Vitest run (tools/kpi/offline.vitest.config.mjs) runs three harnesses of
// packages/server/test/offline on the test database; each prints one line `KV<n> {json}`:
// - KOF4, check-timing.ts: 50 calls of `offline.check` with 500 items over 10 types. Target: p95 at
//   most 300 ms.
// - KOF2, replay-kv2.ts: 300 changes made without a connection while a colleague changes 30 of the
//   same records, 10 on the same field. Target: 0 lost, 0 applied twice (one audit row per command
//   id), exactly those 10 as conflicts, all sent within 60 s of the reconnect.
// - KOF5, workset-kv5.ts: 2,000 rows of one type downloaded and sealed within 15 s; a colleague's
//   change of one stored within 20 s, the feed's poll period included.
// KOF1, the offline start in a production build, needs a browser and is recorded as not measured.
// The harnesses judge nothing; this command does. Each reading goes to autobuild/kpi.json with a
// row in docs/KPI_LOG.md. A run that failed, printed no usable line or measured something else
// records `value: null, pass: false` and the command exits 1. Otherwise it exits 0; with `--gate`,
// 1 when KOF2, KOF4 or KOF5 misses. KOF1 is never judged. On SIGTERM or SIGINT it stops the
// child's whole process group and records nothing.
import { spawn } from 'node:child_process';
import { exitCode, noReading, readingOf } from './device.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const KOF1_TARGET =
  'network off: last screen (a list of 50 rows) p95 <= 1500 ms (15 runs, production build)';
export const KOF2_TARGET =
  '300 offline changes against 30 of a colleague: 0 lost, 0 applied twice, exactly 10 conflicts, all sent <= 60 s after the reconnect';
export const KOF4_TARGET = 'p95 <= 300 ms for 500 items over 10 types (50 calls)';
export const KOF5_TARGET =
  '2,000 rows downloaded and sealed <= 15 s; a colleague’s change stored <= 20 s with the feed on';
export const KOF2_SENT_MAX_MS = 60_000;
export const KOF4_P95_MAX_MS = 300;
export const KOF5_DOWNLOAD_MAX_MS = 15_000;
export const KOF5_CHANGE_MAX_MS = 20_000;
/** What KOF2 has to be made of. */
export const KOF2_SETUP = {
  creates: 100,
  updates: 150,
  removes: 50,
  colleague: 30,
  sameField: 10,
};
export const KOF4_SETUP = { calls: 50, items: 500, types: 10 };
export const KOF5_SETUP = { rows: 2000, pollMs: 15_000 };

export const COMMAND = ['exec', 'vitest', 'run', '--config', 'tools/kpi/offline.vitest.config.mjs'];

/**
 * The JSON after `marker` at the start of a line, when every one of `fields` is a number in it;
 * else null.
 */
export function parseLine(out, marker, fields) {
  const line = out.split('\n').find((l) => l.startsWith(`${marker} {`));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(marker.length + 1));
    return fields.every((field) => Number.isFinite(r[field])) ? r : null;
  } catch {
    return null;
  }
}

/** Why a result was not measured on `setup`, or null when it was. */
export function refusalOf(r, setup) {
  const wrong = Object.entries(setup).filter(([name, n]) => r[name] !== n);
  return wrong.length > 0
    ? wrong.map(([name, n]) => `${name} ${r[name]}, not ${n}`).join('; ')
    : null;
}

const seconds = (ms) => `${Math.round(ms / 10) / 100} s`;

export function kof2Reading(r) {
  const { lost, twice, conflicts, clashesShown, unsent, sentMs } = r;
  const kept = lost === 0 && twice === 0 && unsent === 0;
  const clashes = conflicts === KOF2_SETUP.sameField && clashesShown === conflicts;
  return {
    value: { lost, twice, conflicts, sentMs },
    target: KOF2_TARGET,
    pass: kept && clashes && sentMs <= KOF2_SENT_MAX_MS,
    detail: `${r.creates} creates, ${r.updates} updates, ${r.removes} removes; ${lost} lost, ${twice} applied twice (${r.auditRows} audit rows), ${conflicts} conflicts (${clashesShown} of the ${r.sameField} same-field changes), ${unsent} unsent, sent ${seconds(sentMs)} after the reconnect (packages/server/test/offline/replay-kv2.ts)`,
  };
}

export function kof4Reading(r) {
  return {
    value: r.p95Ms,
    target: KOF4_TARGET,
    pass: r.p95Ms <= KOF4_P95_MAX_MS,
    detail: `p95 ${r.p95Ms} ms, median ${r.medianMs} ms over ${r.calls} calls; ${r.items} items over ${r.types} types (packages/server/test/offline/check-timing.ts)`,
  };
}

export function kof5Reading(r) {
  // Added up here, so that the poll period is in the verdict whatever the harness prints.
  const changeMs = r.storedMs + r.pollMs;
  return {
    value: { downloadMs: r.downloadMs, changeMs },
    target: KOF5_TARGET,
    pass: r.downloadMs <= KOF5_DOWNLOAD_MAX_MS && changeMs <= KOF5_CHANGE_MAX_MS,
    detail: `${r.rows} rows downloaded and sealed in ${seconds(r.downloadMs)}; a change stored after ${seconds(changeMs)}: the feed's poll period ${seconds(r.pollMs)} and ${r.storedMs} ms, the slowest of ${r.changes} (packages/server/test/offline/workset-kv5.ts)`,
  };
}

/** KOF1 as it is recorded; no verdict reads it. */
export const KOF1_READING = {
  value: null,
  target: KOF1_TARGET,
  pass: false,
  detail: 'not measured (no new browser tests, chain B rule)',
};

const measured = (id, marker, setup, fields, reading, target) => ({
  id,
  target,
  parse: (out) => parseLine(out, marker, [...Object.keys(setup), ...fields]),
  refusal: (r) => refusalOf(r, setup),
  reading,
});

/** The KPIs the run measures, in the order they are recorded. */
export const KPIS = [
  measured(
    'KOF2',
    'KV2',
    KOF2_SETUP,
    ['lost', 'twice', 'auditRows', 'conflicts', 'clashesShown', 'unsent', 'sentMs'],
    kof2Reading,
    KOF2_TARGET,
  ),
  measured('KOF4', 'KV4', KOF4_SETUP, ['p95Ms', 'medianMs'], kof4Reading, KOF4_TARGET),
  measured(
    'KOF5',
    'KV5',
    KOF5_SETUP,
    ['downloadMs', 'changes', 'storedMs'],
    kof5Reading,
    KOF5_TARGET,
  ),
];

/** The readings of a run by KPI id, KOF1 first. */
export function readingsOf(out, status) {
  const read = KPIS.map((kpi) => [kpi.id, readingOf(out, status, kpi)]);
  return Object.fromEntries([['KOF1', KOF1_READING], ...read]);
}

/** What a reading came to, in words. */
export function verdictOf(id, reading) {
  if (id === 'KOF1') return reading.detail;
  const verdict = reading.pass ? 'target met' : 'target missed';
  return reading.value === null ? reading.detail : `${verdict}; ${reading.detail}`;
}

/** The docs/KPI_LOG.md row of a reading. */
export function logLine(date, step, id, reading) {
  const { value } = reading;
  let what = 'none';
  if (value !== null) {
    if (id === 'KOF2') {
      what = `${value.lost} lost; ${value.twice} twice; ${value.conflicts} conflicts; sent in ${seconds(value.sentMs)}`;
    } else if (id === 'KOF4') what = `p95 ${value} ms`;
    else {
      what = `download ${seconds(value.downloadMs)}; change stored ${seconds(value.changeMs)}`;
    }
  }
  return `| ${date} | ${step} | ${id} | ${what} | ${verdictOf(id, reading)} |`;
}

/** The exit code of the command: KOF1 is not judged. */
export function gateOf(readings, argv) {
  return exitCode(
    KPIS.map(({ id, target }) => readings[id] ?? noReading(target, 'not run')),
    argv,
  );
}

// ---- the command ----

let child = null;
let stopping = false;

/** Runs the harnesses in their own process group, shows their output and returns it. */
function run() {
  return new Promise((resolve) => {
    const p = spawn('pnpm', COMMAND, {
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
  console.error(`kpi:offline: stopped by ${signal}; no reading recorded`);
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function main() {
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  const { status, stdout } = await run();
  if (stopping) return;
  const readings = readingsOf(stdout, status);
  const step = process.env.KI_STEP || 'T21CS14a';
  const date = new Date().toISOString().slice(0, 10);
  for (const [id, reading] of Object.entries(readings)) {
    record(id, reading);
    logRow(repoRoot, logLine(date, step, id, reading));
    console.log(`kpi:offline: ${id} ${verdictOf(id, reading)}`);
  }
  process.exit(gateOf(readings, process.argv));
}

if (isMain(import.meta.url)) await main();
