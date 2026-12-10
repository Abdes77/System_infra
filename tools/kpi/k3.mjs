// K3: speed at volume. Seeds database `erp_perf` when needed, always migrates it and runs the
// online steps, then times a filtered, sorted list page and grouped totals through the record
// store (tools/perf/k3-run.ts). Writes autobuild/kpi.json and a row of docs/KPI_LOG.md, and
// exits 0 whether or not the target is met; with `--gate` it exits 1 when the target is missed.
// Every run leaves a trace: when it cannot measure (a failed seed, migration or online step, no
// result line, an unreadable result) it appends a "no reading: <reason>" row to docs/KPI_LOG.md
// and exits 1, recording no reading. The step tag is `K3_STEP`, else the current step id of
// autobuild/state.json, else `manual`.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, record, repoRoot } from './lib.mjs';

export const LIST_P95_MAX_MS = 300;
export const TOTAL_MAX_MS = 1000;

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
  step('pnpm', ['db:online', '--target', 'perf']);
  const out = step('pnpm', ['exec', 'tsx', 'tools/perf/k3-run.ts'], true);
  const line = out.split('\n').find((l) => l.startsWith('K3_RESULT '));
  if (!line) noReading('the harness printed no K3_RESULT line (it refused the measurement)');
  let r;
  try {
    r = JSON.parse(line.slice('K3_RESULT '.length));
    if (![r.listP95Ms, r.totalMs, r.records, r.pageSize].every(Number.isFinite)) {
      throw new Error('a number is missing');
    }
  } catch (e) {
    noReading(`the K3_RESULT line cannot be read (${e.message})`);
  }
  const pass = r.listP95Ms <= LIST_P95_MAX_MS && r.totalMs <= TOTAL_MAX_MS;
  const parts = [
    ...Object.entries(r.list).map(([n, v]) => `${n} p95 ${v.p95Ms} ms`),
    ...Object.entries(r.totals).map(([n, v]) => `${n} ${v.maxMs} ms`),
  ];
  const detail = `list p95 ${r.listP95Ms} ms, grouped total ${r.totalMs} ms (${r.records} records, page ${r.pageSize}; ${r.conditionApplied ? 'with' : 'WITHOUT'} the read condition; ${parts.join('; ')})`;
  const { exitCode } = record('K3', { value: r.listP95Ms, pass, detail });
  logRow(
    repoRoot,
    `| ${today()} | ${stepTag(repoRoot)} | K3 | list p95 ${r.listP95Ms} ms; total ${r.totalMs} ms | ${pass ? 'target met' : 'target missed'}; ${r.conditionApplied ? 'with' : 'WITHOUT'} the read condition; ${r.records} records, page ${r.pageSize} |`,
  );
  console.log(`K3: ${detail}; target ${pass ? 'met' : 'missed'}`);
  process.exitCode = exitCode;
}
