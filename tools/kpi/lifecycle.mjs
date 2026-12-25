// `pnpm kpi:lifecycle [--gate] [--only KL3|KL4|KL5] [--full] [--kl4-records <n>]`: the KPIs of the
// tenant lifecycle
// (docs/design/part-11.md section 9; track T11F, Q11.89).
//
// KL3, a deletion beside other work: seeds a tenant of 100,000 records of the K3 type into
// `erp_perf` (`--full`: 500,000; `pnpm perf:seed --tenant`), closes it and deletes it through its
// `delete` operation in ticks of 20 s, while the K3 list page is read on the 2,000,000-record K3
// tenant without pause. Target: that list's p95 at most 300 ms during the deletion, no transaction
// of the deletion over 2 s. The duration is recorded, scaled linearly to 500,000 records.
// KL4, an export: the K3 tenant (`--kl4-records <n>`: a seeded tenant of n records) through its
// `export` operation, each slice with 15 s in a process of its own. Target: no slice over 15 s, the
// manifest's counts equal the database's (and the lines in the file), at most 256 MB of memory per
// slice above what its process held when it began. The duration and the file's size are recorded.
// KL5, the archive under load: runs `pnpm rehearse:archive` and reads its `KL5_RESULT`.
//
// KL3 and KL4 are measured by tools/perf/lifecycle-run.ts. KL5 runs first, on its own database:
// its target is the longest single wait, and the writes KL3 leaves behind (autovacuum, checkpoints)
// would otherwise be measured with it.
//
// Needs the K3 data set: when `node tools/kpi/k3-ready.mjs` fails it prints `not measured: run pnpm
// kpi:k3 first`, records nothing and exits 1. `erp_perf` is left as K3 found it: what this command
// writes is removed at the end, on SIGINT and SIGTERM, and (after a kill) at the next start.
// Each reading goes to autobuild/kpi.json and a row of docs/KPI_LOG.md (step tag `KL_STEP`, else
// the current step, else `manual`). A measurement that broke records nothing for its KPI, the others
// still run, and the command exits 1; with `--gate` it also exits 1 when a target is missed. `--only`
// measures and records that one KPI, and `--gate` then judges it alone. The readings are written as
// `T11F-KL3`, `T11F-KL4` and `T11F-KL5` (`RECORD_IDS`): the plain KL1 to KL5 are those of
// `pnpm kpi:limits` (track T06C).
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { psql } from '../db/lib.mjs';
import { KL5, KL5_TARGET, kl5Row, kl5Verdict } from '../rehearse/lib.mjs';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

/** The `reason` of the operations the harness creates: the cleanup finds them by it. */
export const OPERATION_REASON = 'kpi:lifecycle';
/** The tenants the command seeds, and removes. */
export const DELETE_TENANT = 'perf-kl-delete';
export const EXPORT_TENANT = 'perf-kl-export';

export const KL3 = { records: 100_000, fullRecords: 500_000, listP95Ms: 300, transactionMs: 2000 };
export const KL3_TARGET =
  'K3 list p95 <= 300 ms while a tenant is deleted; no deletion transaction over 2 s';
/**
 * Reads of each list page during the deletion below which there is no reading: with fewer than 20
 * a p95 is only the longest read. 100,000 records are deleted in a few seconds, about 40 reads.
 */
export const KL3_MIN_RUNS = 20;
export const KL4 = { records: 2_000_000, budgetMs: 20_000, sliceMs: 15_000, peakMb: 256 };
export const KL4_TARGET =
  "no slice over 15 s; manifest counts equal the database's; peak memory of a slice <= 256 MB";

export const NOT_READY = 'not measured: run pnpm kpi:k3 first';

/** The id each KPI is recorded under, in the order they are measured. */
export const RECORD_IDS = { KL5: 'T11F-KL5', KL3: 'T11F-KL3', KL4: 'T11F-KL4' };

/** The options of the command; throws on one it does not know. */
export function parseArgs(argv = process.argv.slice(2)) {
  const args = { gate: false, full: false, only: null, kl4Records: null };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].split('=');
    if (argv[i] === '--gate') args.gate = true;
    else if (argv[i] === '--full') args.full = true;
    else if (name === '--only') {
      const id = inline ?? argv[++i] ?? '';
      if (!Object.hasOwn(RECORD_IDS, id)) throw new Error('--only takes one of KL3, KL4, KL5');
      args.only = id;
    } else if (name === '--kl4-records') {
      const text = inline ?? argv[++i] ?? '';
      const n = /^[1-9]\d*$/.test(text) ? Number(text) : 0;
      if (n < 1 || n > KL4.records) {
        throw new Error(`--kl4-records takes a whole number from 1 to ${KL4.records}`);
      }
      args.kl4Records = n;
    } else throw new Error(`unknown option ${argv[i]}`);
  }
  return args;
}

/** The JSON of the line that starts with `marker` and a space, or null. */
export function resultOf(output, marker) {
  const line = String(output)
    .split('\n')
    .find((l) => l.startsWith(`${marker} `));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(marker.length + 1));
    return r && typeof r === 'object' && !Array.isArray(r) ? r : null;
  } catch {
    return null;
  }
}

const finite = (...xs) => xs.every((x) => typeof x === 'number' && Number.isFinite(x));
const count = (n) => Number(n).toLocaleString('en-US');
const seconds = (ms) => Math.round(ms / 100) / 10;
const listOf = (list) =>
  Object.entries(list)
    .map(([name, l]) => `${name} p95 ${l.p95Ms} ms, max ${l.maxMs} ms (${l.runs} reads)`)
    .join('; ');

/** Why a KL3 result cannot be recorded, or null when it can. */
export function kl3Refusal(r, { records }) {
  if (!r) return 'the harness printed no KL3_RESULT line';
  if (r.records !== records) return `the deleted tenant held ${r.records} records, not ${records}`;
  const pages = Object.entries(r.list ?? {});
  if (pages.length !== 2) return `${pages.length} list pages were read, not 2`;
  for (const [name, l] of pages) {
    if (!finite(l?.p95Ms, l?.maxMs)) return `${name} has no p95`;
    if (!(l.runs >= KL3_MIN_RUNS)) {
      return `${name} was read ${l.runs} times during the deletion, fewer than ${KL3_MIN_RUNS}`;
    }
  }
  if (!finite(r.listP95Ms, r.maxTransactionMs, r.durationMs)) return 'a time is missing';
  // 1,000 rows a batch, records and their entries: fewer means the clock missed some.
  const batches = Math.ceil(records / 1000) * (1 + r.indexedFields);
  if (!(r.batches?.count >= batches)) {
    return `${r.batches?.count} deletion batches were timed, fewer than ${batches}`;
  }
  const { deleted } = r;
  if (
    deleted?.records !== records ||
    deleted.entries !== records * r.indexedFields ||
    deleted.left !== 0
  ) {
    return `the deletion is not whole: ${JSON.stringify(deleted)}`;
  }
  return null;
}

/** The KL3 reading: the value is the larger p95 of the two list pages during the deletion. */
export function kl3Reading(r) {
  const pass = r.listP95Ms <= KL3.listP95Ms && r.maxTransactionMs <= KL3.transactionMs;
  const scaled =
    r.records === KL3.fullRecords
      ? ''
      : `, ${seconds((r.durationMs * KL3.fullRecords) / r.records)} s scaled linearly to ${count(KL3.fullRecords)}`;
  const phases = Object.entries(r.phases)
    .map(([name, p]) => `${name} ${p.maxMs} ms`)
    .join(', ');
  const detail =
    `list p95 ${r.listP95Ms} ms on the K3 tenant while ${count(r.records)} records and ` +
    `${count(r.deleted.entries)} index entries were deleted (${listOf(r.list)}; alone before: ` +
    `${listOf(r.alone)}); longest deletion transaction ${r.maxTransactionMs} ms of ` +
    `${r.transactions} (${r.batches.count} batches, p95 ${r.batches.p95Ms} ms, max ` +
    `${r.batches.maxMs} ms; longest per phase: ${phases}); deleted in ${seconds(r.durationMs)} s` +
    `${scaled}, ${r.ticks} tick(s) of 20 s one after the other`;
  return { value: r.listP95Ms, target: KL3_TARGET, pass, detail };
}

/** Why a KL4 result cannot be recorded, or null when it can. */
export function kl4Refusal(r, { records }) {
  if (!r) return 'the harness printed no KL4_RESULT line';
  if (r.records !== records) return `the export holds ${r.records} records, not ${records}`;
  if (r.budgetMs !== KL4.budgetMs) return `the ticks had ${r.budgetMs} ms, not ${KL4.budgetMs}`;
  if (!(r.slices >= 1) || r.sliceMs?.length !== r.slices || r.peakMb?.length !== r.slices) {
    return 'a slice has no reading';
  }
  if (!finite(...r.sliceMs, ...r.peakMb, r.maxSliceMs, r.maxPeakMb, r.durationMs)) {
    return 'a number is missing';
  }
  if (!(r.maxPeakMb > 0)) return 'no memory was measured';
  if (!(r.bytes > 0)) return 'the file has no size';
  if (!Array.isArray(r.differences)) return 'the counts were not compared';
  return null;
}

/** The KL4 reading: the value is the longest slice in seconds. */
export function kl4Reading(r) {
  const pass =
    r.maxSliceMs <= KL4.sliceMs && r.maxPeakMb <= KL4.peakMb && r.differences.length === 0;
  const counts =
    r.differences.length === 0
      ? `the manifest's counts of ${r.tables} tables equal the database's and the lines in the file`
      : `${r.differences.length} table(s) differ: ${r.differences.slice(0, 5).join('; ')}`;
  const detail =
    `longest of ${r.slices} slices ${seconds(r.maxSliceMs)} s; ${counts}; peak memory of a slice ` +
    `${r.maxPeakMb} MB above the at most ${r.startMb} MB its process began with (each slice in a ` +
    `process of its own); ${count(r.records)} records (${r.snapshot}) in ${seconds(r.durationMs)} s of slices, ` +
    `${Math.round(r.bytes / 1024 / 1024)} MB`;
  return { value: seconds(r.maxSliceMs), target: KL4_TARGET, pass, detail };
}

/** Why a KL5 result cannot be recorded, or null when it can. */
export function kl5Refusal(r, status = 0) {
  if (!r) return 'the rehearsal printed no KL5_RESULT line';
  if (!finite(r.requests, r.failed, r.saveMaxMsDuringDrop, r.archiveMs, r.dropMs)) {
    return 'a number is missing';
  }
  if (r.requests < KL5.minRequests) {
    return `the rehearsal made ${r.requests} requests, fewer than ${KL5.minRequests}`;
  }
  if (status !== 0 && kl5Verdict(r).pass) {
    return `the rehearsal exited ${status} although its result meets the target`;
  }
  return null;
}

/** The KL5 reading: the value is the longest save during the drop; `pass` is `kl5Verdict`'s. */
export function kl5Reading(r) {
  const verdict = kl5Verdict(r);
  const detail =
    `${r.failed} failed of ${r.requests} requests; longest save during the drop ` +
    `${r.saveMaxMsDuringDrop} ms (${r.savesDuringDrop} saves); ${r.tenants} tenants, ${r.rows} rows ` +
    `in ${r.files} files, mismatched ${r.mismatched}; archive ${r.archiveMs} ms, drop ${r.dropMs} ms` +
    (verdict.pass ? '' : `; missed: ${verdict.reasons.join('; ')}`);
  return { value: r.saveMaxMsDuringDrop, target: KL5_TARGET, pass: verdict.pass, detail, verdict };
}

/** The docs/KPI_LOG.md row of a KL3 or KL4 reading. */
export function lifecycleRow(date, tag, id, reading) {
  const detail = reading.detail.replaceAll('|', '/');
  return `| ${date} | ${tag} | ${id} | ${detail} | ${reading.pass ? 'target met' : 'target missed'}; pnpm kpi:lifecycle |`;
}

/** 1 when a measurement broke, or (with `--gate`) when a target is missed; else 0. */
export function exitCodeOf(outcomes, gate) {
  if (outcomes.some((o) => o === 'broken')) return 1;
  return gate && outcomes.some((o) => o !== 'pass') ? 1 : 0;
}

const APP = 'erp-kpi-lifecycle';
const TENANTS = `(select id from platform.tenants
                   where subdomain in ('${DELETE_TENANT}', '${EXPORT_TENANT}'))`;
const OPERATIONS = `(select id from platform.tenant_operations where reason = '${OPERATION_REASON}')`;

/**
 * Removes everything this command writes into `erp_perf`, as the database superuser: its own
 * connections first (a run that was killed), then the seeded tenants with their rows, and what the
 * operations leave (certificate, retained files' rows, staff audit row, the operations).
 */
export const CLEANUP_SQL = `
  select pg_terminate_backend(pid) from pg_stat_activity
   where datname = 'erp_perf' and application_name = '${APP}' and pid <> pg_backend_pid();
  select tenant_fn.purge_tenant(t.id) from platform.tenants t where t.id in ${TENANTS};
  delete from platform.tenants where id in ${TENANTS};
  delete from platform.staff_audit
   where action = 'lifecycle.delete'
     and detail ->> 'operationId' in (select id::text from ${OPERATIONS} o);
  delete from platform.retained_archives
   where source = 'deletion' and tenant_id in
     (select tenant_id from platform.deletion_certificates where operation_id in ${OPERATIONS});
  delete from platform.deletion_certificates where operation_id in ${OPERATIONS};
  delete from platform.tenant_operations where reason = '${OPERATION_REASON}';`;

// ---- the command ----

/** The files of the operations: the export, retained files; removed with the rows. */
const FILES = join(repoRoot, '.tmp', 'kpi-lifecycle');
const HOOKS = './tools/perf/lifecycle-hooks.mjs';

let child = null;
let stopping = false;

const erpPerfExists = () =>
  psql('select datname from pg_database').split('\n').includes('erp_perf');

function cleanup() {
  if (erpPerfExists()) psql(CLEANUP_SQL, { db: 'erp_perf' });
  rmSync(FILES, { recursive: true, force: true });
}

/** What the seed and the harness get: a name for their connections, and folders for the files. */
const OWN_ENV = {
  PGAPPNAME: APP,
  OPS_DIR: join(FILES, 'ops'),
  FILES_DIR: join(FILES, 'files'),
};

/** Runs a command in its own process group, its output shown and kept. */
function run(cmd, args, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, ...env },
    });
    child = p;
    let output = '';
    p.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    p.on('error', () => {});
    p.on('close', (status) => {
      if (child === p) child = null;
      resolve({ status: status ?? 1, output });
    });
  });
}

const harness = (...args) =>
  run(
    process.execPath,
    ['--import', 'tsx', '--import', HOOKS, 'tools/perf/lifecycle-run.ts', ...args],
    OWN_ENV,
  );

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
  try {
    cleanup();
    console.error(`kpi:lifecycle: stopped by ${signal}; what it wrote is removed`);
  } catch (e) {
    console.error(`kpi:lifecycle: stopped by ${signal}; the cleanup failed: ${e.message}`);
  }
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function seed(subdomain, records) {
  const args = ['perf:seed', '--tenant', subdomain, '--records', String(records)];
  const { status } = await run('pnpm', args, OWN_ENV);
  if (status !== 0) throw new Error(`\`pnpm ${args.join(' ')}\` failed (${status})`);
}

/** The result of a harness mode, or a throw with why there is no reading. */
async function measured(args, marker, refusal) {
  const { status, output } = await harness(...args);
  const why = status === 0 ? refusal(resultOf(output, marker)) : `the harness failed (${status})`;
  if (why) throw new Error(why);
  return resultOf(output, marker);
}

const k3Ready = () =>
  spawnSync(process.execPath, ['tools/kpi/k3-ready.mjs'], { cwd: repoRoot, stdio: 'inherit' })
    .status === 0;

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (e) {
    console.error(`kpi:lifecycle: ${e.message}`);
    process.exit(2);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(signal));
  const began = Date.now();
  const date = new Date().toISOString().slice(0, 10);
  const tag = stepTag(repoRoot, { K3_STEP: process.env.KL_STEP });

  // The cleanup names the tables of the newest migrations (they are additive).
  if (erpPerfExists()) {
    const { status } = await run('pnpm', ['db:migrate', '--target', 'perf']);
    if (status !== 0) {
      console.error(`kpi:lifecycle: \`pnpm db:migrate --target perf\` failed (${status})`);
      process.exit(1);
    }
    cleanup();
  }
  if (!k3Ready()) {
    console.log(NOT_READY);
    process.exit(1);
  }

  const parts = {
    async KL5() {
      const { status, output } = await run('pnpm', ['rehearse:archive']);
      const r = resultOf(output, 'KL5_RESULT');
      const why = kl5Refusal(r, status);
      if (why) throw new Error(why);
      const reading = kl5Reading(r);
      return { reading, row: kl5Row(date, tag, r, reading.verdict) };
    },
    async KL3() {
      const records = args.full ? KL3.fullRecords : KL3.records;
      await seed(DELETE_TENANT, records);
      const r = await measured(['kl3', DELETE_TENANT], 'KL3_RESULT', (x) =>
        kl3Refusal(x, { records }),
      );
      const reading = kl3Reading(r);
      return { reading, row: lifecycleRow(date, tag, RECORD_IDS.KL3, reading) };
    },
    async KL4() {
      const own = args.kl4Records !== null;
      if (own) await seed(EXPORT_TENANT, args.kl4Records);
      const r = await measured(['kl4', ...(own ? [EXPORT_TENANT] : [])], 'KL4_RESULT', (x) =>
        kl4Refusal(x, { records: args.kl4Records ?? KL4.records }),
      );
      const reading = kl4Reading(r);
      return { reading, row: lifecycleRow(date, tag, RECORD_IDS.KL4, reading) };
    },
  };
  const outcomes = [];
  for (const id of args.only ? [args.only] : Object.keys(RECORD_IDS)) {
    const from = Date.now();
    try {
      const { reading, row } = await parts[id]();
      if (stopping) return;
      const { value, target, pass, detail } = reading;
      const { verdict } = record(RECORD_IDS[id], { value, target, pass, detail });
      logRow(repoRoot, row);
      console.log(`${RECORD_IDS[id]}: ${detail}; target ${pass ? 'met' : 'missed'}`);
      outcomes.push(verdict);
    } catch (e) {
      if (stopping) return;
      console.error(`kpi:lifecycle: ${id}: ${e.message}; no reading recorded`);
      outcomes.push('broken');
    }
    console.log(`kpi:lifecycle: ${id} took ${Math.round((Date.now() - from) / 1000)} s`);
  }
  try {
    cleanup();
    if (!k3Ready()) throw new Error('the K3 data set is no longer ready');
  } catch (e) {
    console.error(`kpi:lifecycle: erp_perf is not as K3 left it: ${e.message}`);
    outcomes.push('broken');
  }
  console.log(`kpi:lifecycle: all took ${Math.round((Date.now() - began) / 1000)} s`);
  process.exit(exitCodeOf(outcomes, args.gate));
}

if (isMain(import.meta.url)) await main();
