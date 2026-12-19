// `pnpm kpi:logs [--gate]`: the KPIs of the dated audit log (docs/design/part-11.md section 9;
// track T11A).
//
// KL1, the switch under load: runs `pnpm rehearse:logs` (tools/rehearse/upgrade.mjs `--logs`) and
// reads its line `KL1_RESULT {...}`: 0 failed of at least 5,000 requests, 0 audit rows lost or
// doubled, 0 events lost, `mismatched` 0 (`kl1Verdict` of tools/rehearse/lib.mjs).
// KL2, the time of a save: then runs tools/perf/logs-saves.ts on the database the rehearsal left,
// which times 200 saves on `legacy` and 200 on `v2`, interleaved save by save after a warm-up, and
// prints `KL2_RESULT {...}`: the p95 on `v2` may be at most 10 % above the p95 on `legacy`. Saves
// are interleaved one by one (`BLOCK` 1), not in blocks: with blocks of 10 a passing stall of the
// machine fell on the saves of one flag and moved its p95 by 20 % (docs/DECISIONS.md T11AS10).
//
// Each reading goes to autobuild/kpi.json and a row of docs/KPI_LOG.md (step tag `KL_STEP`, else
// the current step, else `manual`). Exits 0 once both are measured; with `--gate`, 1 when a target
// is missed. Exits 1 and records nothing for a KPI whose measurement broke: a rehearsal that
// printed no result, or fewer than 5,000 requests, or exited 1 although its result met the
// target; a save harness that printed no result or timed fewer saves than asked (KL1 is still
// recorded then, as it was measured).
import { spawn } from 'node:child_process';
import { KL1, KL1_TARGET, kl1Row, kl1Verdict } from '../rehearse/lib.mjs';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export { KL1_TARGET };
export const KL2_MAX_PERCENT = 10;
export const KL2_TARGET = 'p95 of a save on v2 at most 10 % above legacy (200 saves each)';
/**
 * The KL2 harness (tools/perf/logs-saves.ts): records made, untimed saves per flag, timed saves per
 * flag, saves per block (1: the flags alternate save by save).
 */
export const RECORDS = 200;
export const WARMUP = 20;
export const RUNS = 200;
export const BLOCK = 1;
const FLAGS = ['legacy', 'v2'];

/**
 * The flags of KL2's timed blocks in order: `runs / block` blocks per flag, in pairs whose order
 * alternates (legacy then v2, v2 then legacy, ...), so a drift or a stall weighs on both flags
 * alike.
 */
export function blockOrder(runs = RUNS, block = BLOCK) {
  const pairs = Math.ceil(runs / block);
  const out = [];
  for (let i = 0; i < pairs; i++) out.push(...(i % 2 === 0 ? FLAGS : [...FLAGS].reverse()));
  return out;
}

/** The JSON of the line that starts with `marker` and a space, or null. */
function lineOf(output, marker) {
  const line = String(output)
    .split('\n')
    .find((l) => l.startsWith(`${marker} `));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(marker.length + 1));
  } catch {
    return null;
  }
}

const isCount = (n) => Number.isInteger(n) && n >= 0;

/** The rehearsal's `KL1_RESULT`, or null when there is none or it lacks a count. */
export function parseKl1(output) {
  const r = lineOf(output, 'KL1_RESULT');
  if (!r || typeof r !== 'object') return null;
  const ok =
    isCount(r.requests) &&
    isCount(r.failed) &&
    isCount(r.audit?.lost) &&
    isCount(r.audit?.doubled) &&
    isCount(r.events?.lost) &&
    typeof r.tenants === 'object' &&
    r.tenants !== null;
  return ok ? r : null;
}

/** Why a KL1 result cannot be recorded, or null when it can. */
export function kl1Refusal(r, status = 0) {
  if (!r) return 'the rehearsal printed no KL1_RESULT line';
  if (r.requests < KL1.minRequests) {
    return `the rehearsal made ${r.requests} requests, fewer than ${KL1.minRequests}`;
  }
  if (status !== 0 && kl1Verdict(r).pass) {
    return `the rehearsal exited ${status} although its result meets the target`;
  }
  return null;
}

/**
 * The KL1 reading: the value is the count of problems (failed requests, audit rows lost and
 * doubled, events lost, `mismatched`); `pass` is `kl1Verdict`'s.
 */
export function kl1Reading(r) {
  const verdict = kl1Verdict(r);
  const value =
    r.failed +
    r.audit.lost +
    r.audit.doubled +
    r.events.lost +
    (isCount(r.mismatched) ? r.mismatched : 0);
  const detail =
    `${r.failed} failed of ${r.requests} requests (${r.duringSwitch} while the switch ran); ` +
    `audit rows: ${r.audit.lost} lost, ${r.audit.doubled} doubled (${r.audit.before} kept before the switch, ` +
    `${r.audit.found} rows of the load's ${r.audit.written} saves); events: ${r.events.lost} lost, ` +
    `${r.events.twice} run twice of ${r.events.events}; mismatched ${r.mismatched}; ` +
    `copied ${r.copied}, deleted ${r.deleted}; flag ${r.flag}` +
    (verdict.pass ? '' : `; missed: ${verdict.reasons.join('; ')}`);
  return { value, target: KL1_TARGET, pass: verdict.pass, detail, verdict };
}

/** The harness's `KL2_RESULT`, or null when there is none or it is not one. */
export function parseKl2(output) {
  const r = lineOf(output, 'KL2_RESULT');
  if (!r || typeof r !== 'object') return null;
  return FLAGS.every((f) => r[f] && typeof r[f] === 'object') ? r : null;
}

/** Why a KL2 result cannot be recorded, or null when it can. */
export function kl2Refusal(r) {
  if (!r) return 'the save harness printed no KL2_RESULT line';
  for (const f of FLAGS) {
    const x = r[f];
    if (x.runs !== RUNS) return `${x.runs} timed saves on ${f}, not ${RUNS}`;
    if (!(Number.isFinite(x.p95) && x.p95 > 0)) return `no p95 on ${f}`;
    if (!Number.isFinite(x.p50)) return `no p50 on ${f}`;
  }
  return null;
}

/** The KL2 reading: the value is how much the p95 on `v2` is above `legacy`, in percent (one decimal). */
export function kl2Reading(r) {
  const value = Math.round((r.v2.p95 / r.legacy.p95 - 1) * 1000) / 10;
  const pass = value <= KL2_MAX_PERCENT;
  const detail =
    `p95 v2 ${r.v2.p95} ms against legacy ${r.legacy.p95} ms (${value > 0 ? '+' : ''}${value} %); ` +
    `p50 v2 ${r.v2.p50} ms, legacy ${r.legacy.p50} ms; ${r.v2.runs} saves each, ` +
    `${(r.block ?? BLOCK) === 1 ? 'interleaved save by save' : `in alternating blocks of ${r.block}`} ` +
    `after ${r.warmup ?? WARMUP} untimed, on one database`;
  return { value, target: KL2_TARGET, pass, detail };
}

/** The docs/KPI_LOG.md row of a KL2 reading. */
export function kl2Row(date, tag, reading, note = '') {
  return `| ${date} | ${tag} | KL2 | ${reading.detail} | ${reading.pass ? 'target met' : 'target missed'}${note ? `; ${note}` : ''}; pnpm kpi:logs |`;
}

// ---- the command ----

let child = null;

/** Runs a command, passing its output through, and resolves to `{ status, output }`. */
function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: repoRoot, stdio: ['ignore', 'pipe', 'inherit'] });
    child = p;
    let output = '';
    p.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    p.on('error', () => {});
    p.on('close', (code) => {
      child = null;
      resolve({ status: code ?? 1, output });
    });
  });
}

async function main() {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      child?.kill(signal);
      console.error(`kpi:logs: stopped by ${signal}; no reading recorded`);
      process.exit(1);
    });
  }
  const date = new Date().toISOString().slice(0, 10);
  const tag = stepTag(repoRoot, { K3_STEP: process.env.KL_STEP });

  const rehearsal = await run('pnpm', ['rehearse:logs']);
  const r1 = parseKl1(rehearsal.output);
  const why1 = kl1Refusal(r1, rehearsal.status);
  if (why1) {
    console.error(`kpi:logs: KL1: ${why1}; no reading recorded`);
    process.exit(1);
  }
  const reading1 = kl1Reading(r1);
  const { exitCode: exit1 } = record('KL1', reading1);
  logRow(repoRoot, kl1Row(date, tag, r1, reading1.verdict));
  console.log(`KL1: ${reading1.detail}; target ${reading1.pass ? 'met' : 'missed'}`);

  const saves = await run('pnpm', ['exec', 'tsx', 'tools/perf/logs-saves.ts']);
  const r2 = saves.status === 0 ? parseKl2(saves.output) : null;
  const why2 = saves.status === 0 ? kl2Refusal(r2) : `the save harness exited ${saves.status}`;
  if (why2) {
    console.error(`kpi:logs: KL2: ${why2}; no reading recorded`);
    process.exit(1);
  }
  const reading2 = kl2Reading(r2);
  const { exitCode: exit2 } = record('KL2', reading2);
  logRow(repoRoot, kl2Row(date, tag, reading2, process.env.KL_NOTE ?? ''));
  console.log(`KL2: ${reading2.detail}; target ${reading2.pass ? 'met' : 'missed'}`);
  process.exit(Math.max(exit1, exit2));
}

if (isMain(import.meta.url)) await main();
