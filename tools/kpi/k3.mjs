// K3: speed at volume. Seeds database `erp_perf` when needed (in the old tables), always migrates
// it and runs the online steps, whose `0250_records_split` moves a fresh or reset data set to the
// split tables, then times a filtered, sorted list page and grouped totals through the record
// store in the split layout (tools/perf/k3-run.ts). Writes autobuild/kpi.json and a row of
// docs/KPI_LOG.md, and exits 0 whether or not the target is met; with `--gate` it exits 1 when
// the target is missed.
// KS2: when this run's online step moved the big tenant (its line `records-split: tenant <id>:
// <rows> rows in <ms> ms, longest lock <ms> ms, ...`), a KS2 row of docs/KPI_LOG.md records the
// split (target: at most 20 minutes, longest exclusive lock at most 500 ms).
// The owner's rule of 9 December 2026: without a ready record index in the split layout the
// harness says `not measured: <reason>`; K3 is then written as value null, pass false, detail
// `not measured: <reason>`, the log row says the same and the command exits 1.
// Every run leaves a trace: when it cannot measure (a failed seed, migration or online step, no
// result line, an unreadable result) it appends a "no reading: <reason>" row to docs/KPI_LOG.md
// and exits 1, recording no reading. The step tag is `K3_STEP`, else the current step id of
// autobuild/state.json, else `manual`.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { psql } from '../db/lib.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const LIST_P95_MAX_MS = 300;
export const TOTAL_MAX_MS = 1000;
/** KS2: the split of the big tenant at most 20 minutes, its longest exclusive lock 500 ms. */
export const SPLIT_MAX_MS = 20 * 60 * 1000;
export const SPLIT_LOCK_MAX_MS = 500;
/** How long `pnpm db:online --target perf` may take: a first split of 2,200,000 records. */
export const ONLINE_TIMEOUT_MS = 90 * 60 * 1000;
/** The id of the marker row of the K3 data set (`MARKER_ID` of tools/perf/model.ts). */
export const MARKER_ID = 'k3-volume-v2';
/** The harness's line for a refused measurement (`NOT_MEASURED_LINE` of tools/perf/k3-run.ts). */
export const NOT_MEASURED_LINE = 'K3_NOT_MEASURED ';

const SPLIT_LINE =
  /^records-split: tenant ([0-9a-f-]{36}): (\d+) rows in (\d+) ms, longest lock (\d+) ms\b/;

/** The tenant lines of the online step's output: one per tenant this run moved. */
export function splitLines(output) {
  const lines = [];
  for (const line of String(output).split('\n')) {
    const m = SPLIT_LINE.exec(line.trim());
    if (m)
      lines.push({ tenantId: m[1], rows: Number(m[2]), ms: Number(m[3]), lockMs: Number(m[4]) });
  }
  return lines;
}

/**
 * The KS2 row of a `db:online` output, or null when the output has no line for the big tenant
 * (no split happened in this run).
 */
export function ks2Row(date, tag, output, bigTenantId) {
  const lines = splitLines(output);
  const big = lines.find((l) => l.tenantId === bigTenantId);
  if (!big) return null;
  const min = (big.ms / 60_000).toFixed(1);
  const met = big.ms <= SPLIT_MAX_MS && big.lockMs <= SPLIT_LOCK_MAX_MS;
  return `| ${date} | ${tag} | KS2 | split of ${big.rows} records in ${min} min; longest lock ${big.lockMs} ms | ${met ? 'target met' : 'target missed'}; ${lines.length} tenants moved |`;
}

/** The log row of a run whose harness refused the measurement by the owner's rule. */
export function notMeasuredRow(date, tag, reason) {
  return `| ${date} | ${tag} | K3 | ${oneLine(reason)} | |`;
}

const oneLine = (text) => String(text).replace(/\s+/g, ' ').replaceAll('|', '/').trim();

/**
 * Records K3 as not measured: `value: null`, `pass: false`, `detail: 'not measured: <reason>'`
 * in autobuild/kpi.json and the same words in a row of docs/KPI_LOG.md. Returns the exit code, 1.
 */
export function recordNotMeasured(root, date, tag, reason, argv = process.argv) {
  const text = oneLine(reason);
  const detail = text.startsWith('not measured:') ? text : `not measured: ${text}`;
  record('K3', { value: null, pass: false, detail }, argv, root);
  logRow(root, notMeasuredRow(date, tag, detail));
  return 1;
}

/**
 * What the harness said: `{ kind: 'notMeasured', reason }` for its refusal by the owner's rule,
 * `{ kind: 'result', result }` for a readable K3_RESULT in the split layout with a ready index,
 * else `{ kind: 'noReading', reason }`. A result that does not itself show the split layout and
 * a ready index is not measured either, and so is any run with `RECORD_INDEX=off`.
 */
export function readHarness(stdout, status, env = process.env) {
  const lines = String(stdout).split('\n');
  const refused = lines.find((l) => l.startsWith(NOT_MEASURED_LINE));
  if (refused) return { kind: 'notMeasured', reason: refused.slice(NOT_MEASURED_LINE.length) };
  if (env.RECORD_INDEX === 'off') {
    return {
      kind: 'notMeasured',
      reason: 'not measured: RECORD_INDEX=off: the record index is switched off',
    };
  }
  const line = lines.find((l) => l.startsWith('K3_RESULT '));
  if (status !== 0 || !line) {
    return {
      kind: 'noReading',
      reason:
        status !== 0
          ? `\`pnpm exec tsx tools/perf/k3-run.ts\` failed (${status})`
          : 'the harness printed no K3_RESULT line (it refused the measurement)',
    };
  }
  let r;
  try {
    r = JSON.parse(line.slice('K3_RESULT '.length));
    if (![r.listP95Ms, r.totalMs, r.records, r.pageSize].every(Number.isFinite)) {
      throw new Error('a number is missing');
    }
  } catch (e) {
    return { kind: 'noReading', reason: `the K3_RESULT line cannot be read (${e.message})` };
  }
  const idx = r.index ?? {};
  const ready =
    r.layout === 'split' &&
    [idx.fields, idx.readyFields, idx.entries, idx.needed].every(Number.isFinite) &&
    idx.fields > 0 &&
    idx.readyFields >= idx.fields &&
    idx.entries >= idx.needed;
  if (!ready) {
    return {
      kind: 'notMeasured',
      reason: 'not measured: the result does not show a ready record index in the split layout',
    };
  }
  return { kind: 'result', result: r };
}

/** The big tenant of the seeded data set, read from its marker row in `erp_perf`. */
function bigTenantId() {
  const id = psql(`select state->>'bigTenantId' from perf_seed.marker where id = '${MARKER_ID}'`, {
    db: 'erp_perf',
  }).trim();
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

/** Runs a command with its output shown and kept; resolves to its status and output. */
function runKept(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: repoRoot, stdio: ['inherit', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      process.stdout.write(chunk);
    });
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ status: null, error: e.message, out });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, error: signal ? `stopped by ${signal}` : undefined, out });
    });
  });
}

// The step tag of a log row: `K3_STEP` when set, else `current.id` of autobuild/state.json, else
// `manual` (no file, an unreadable file or no current step).
export function stepTag(root, env = process.env) {
  if (env.K3_STEP) return env.K3_STEP;
  try {
    const id = JSON.parse(readFileSync(join(root, 'autobuild', 'state.json'), 'utf8'))?.current?.id;
    if (typeof id === 'string' && id !== '') return id;
  } catch {
    // no state file, or not readable: the run was started by hand
  }
  return 'manual';
}

// The log row of a run that ended without a reading.
export function noReadingRow(date, tag, reason) {
  const text = String(reason).replace(/\s+/g, ' ').replaceAll('|', '/').trim();
  return `| ${date} | ${tag} | K3 | no reading: ${text} | |`;
}

const today = () => new Date().toISOString().slice(0, 10);

// Appends the "no reading" row and exits 1.
function noReading(reason) {
  console.error(`k3: no reading recorded: ${reason}`);
  logRow(repoRoot, noReadingRow(today(), stepTag(repoRoot), reason));
  process.exit(1);
}

function step(cmd, args, capture = false) {
  const r = spawnSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    noReading(`\`${cmd} ${args.join(' ')}\` failed (${r.status ?? r.error?.message})`);
  }
  return r.stdout ?? '';
}

export function logRow(root, row) {
  const file = join(root, 'docs', 'KPI_LOG.md');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (text === '') {
    writeFileSync(
      file,
      '| Date | Step | KPI | Reading | Note |\n| --- | --- | --- | --- | --- |\n',
    );
  } else if (!text.endsWith('\n')) {
    appendFileSync(file, '\n');
  }
  appendFileSync(file, `${row}\n`);
}

// The log row of the report-only scoped reading; no K3 entry of autobuild/kpi.json goes with it.
export function scopedRow(date, tag, r) {
  const sizes = r.sizes
    .map((s) => `${s.unitIds} ids: list p95 ${s.listP95Ms} ms, policy build ${s.policyBuildMs} ms`)
    .join('; ');
  const plan = Object.entries(r.plan)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  return `| ${date} | ${tag} | K3 scoped | list p95 ${r.listP95Ms} ms | report only; ${r.visible} of ${r.records} records visible, ${r.unitIds} unit ids; plan ${plan || 'none'}; unit field index ${r.unitFieldIndexReady ? 'ready' : 'not ready'} (read conditions are never index candidates); ${sizes} |`;
}

// The `--scoped` run: the seed, migrations and online steps as for K3, then the scoped harness
// (tools/perf/k3-scoped.ts) instead of k3-run.ts. Appends one `K3 scoped` row to docs/KPI_LOG.md
// and writes nothing into autobuild/kpi.json. `exec` runs a command (exiting through `fail` when
// it fails) and returns its standard output; `fail` records "no reading" and ends the run.
export function runScoped({ root, exec, fail, date, tag }) {
  exec('pnpm', ['perf:seed']);
  exec('pnpm', ['db:migrate', '--target', 'perf']);
  exec('pnpm', ['db:online', '--target', 'perf']);
  const out = exec('pnpm', ['exec', 'tsx', 'tools/perf/k3-scoped.ts'], true);
  const line = out.split('\n').find((l) => l.startsWith('K3_SCOPED_RESULT '));
  if (!line) return fail('the scoped harness printed no K3_SCOPED_RESULT line (not measured)');
  let r;
  try {
    r = JSON.parse(line.slice('K3_SCOPED_RESULT '.length));
    if (
      ![r.listP95Ms, r.visible, r.unitIds, r.records].every(Number.isFinite) ||
      !Array.isArray(r.sizes) ||
      r.sizes.length === 0 ||
      !r.sizes.every((s) => [s?.unitIds, s?.listP95Ms, s?.policyBuildMs].every(Number.isFinite)) ||
      typeof r.plan !== 'object' ||
      r.plan === null ||
      typeof r.unitFieldIndexReady !== 'boolean'
    ) {
      throw new Error('a number is missing');
    }
  } catch (e) {
    return fail(`the K3_SCOPED_RESULT line cannot be read (${e.message})`);
  }
  logRow(root, scopedRow(date, tag, r));
  return r;
}

if (isMain(import.meta.url) && process.argv.includes('--scoped')) {
  const r = runScoped({
    root: repoRoot,
    exec: step,
    fail: noReading,
    date: today(),
    tag: stepTag(repoRoot),
  });
  console.log(`K3 scoped (report only): list p95 ${r.listP95Ms} ms, ${r.visible} visible records`);
} else if (isMain(import.meta.url)) {
  step('pnpm', ['perf:seed']);
  step('pnpm', ['db:migrate', '--target', 'perf']);
  const online = await runKept('pnpm', ['db:online', '--target', 'perf'], ONLINE_TIMEOUT_MS);
  // The split is logged even when a later part fails: it happened in this run.
  const big = bigTenantId();
  const ks2 = big ? ks2Row(today(), stepTag(repoRoot), online.out, big) : null;
  if (ks2) {
    logRow(repoRoot, ks2);
    console.log(`KS2: ${ks2}`);
  }
  if (online.status !== 0) {
    noReading(`\`pnpm db:online --target perf\` failed (${online.status ?? online.error})`);
  }
  const harness = spawnSync('pnpm', ['exec', 'tsx', 'tools/perf/k3-run.ts'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(harness.stdout ?? '');
  const said = readHarness(harness.stdout ?? '', harness.status ?? harness.error?.message);
  if (said.kind === 'notMeasured') {
    console.error(`k3: ${said.reason}`);
    process.exit(recordNotMeasured(repoRoot, today(), stepTag(repoRoot), said.reason));
  }
  if (said.kind === 'noReading') noReading(said.reason);
  const r = said.result;
  const pass = r.listP95Ms <= LIST_P95_MAX_MS && r.totalMs <= TOTAL_MAX_MS;
  const records = Number(r.records).toLocaleString('en-US');
  const paths = Object.entries(r.paths ?? {})
    .map(([n, v]) => `${n} ${v}`)
    .join(', ');
  const parts = [
    ...Object.entries(r.list).map(([n, v]) => `${n} p95 ${v.p95Ms} ms`),
    ...Object.entries(r.totals).map(([n, v]) => `${n} ${v.maxMs} ms`),
  ];
  const detail = `list p95 ${r.listP95Ms} ms, grouped total ${r.totalMs} ms (${records} records in the split layout, index ready: ${r.index.readyFields} of ${r.index.fields} fields, ${r.index.entries} entries; page ${r.pageSize}; ${r.conditionApplied ? 'with' : 'WITHOUT'} the read condition; ${parts.join('; ')}${paths ? `; pages found by ${paths}` : ''})`;
  const { exitCode } = record('K3', { value: r.listP95Ms, pass, detail });
  logRow(
    repoRoot,
    `| ${today()} | ${stepTag(repoRoot)} | K3 | list p95 ${r.listP95Ms} ms; total ${r.totalMs} ms | ${pass ? 'target met' : 'target missed'}; ${r.conditionApplied ? 'with' : 'WITHOUT'} the read condition; ${records} records, split layout, page ${r.pageSize} |`,
  );
  console.log(`K3: ${detail}; target ${pass ? 'met' : 'missed'}`);
  process.exitCode = exitCode;
}
