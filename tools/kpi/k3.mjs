// K3: speed at volume. Seeds database `erp_perf` when needed, always migrates it and runs the
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// online steps, then times a filtered, sorted list page and grouped totals through the record
// store (tools/perf/k3-run.ts). Writes autobuild/kpi.json and a row of docs/KPI_LOG.md, and
// exits 0 whether or not the target is met; exits 1 and records nothing when the measurement
// cannot be trusted (a short page, a wrong count, a failed step).
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, record, repoRoot } from './lib.mjs';

export const LIST_P95_MAX_MS = 300;
export const TOTAL_MAX_MS = 1000;

function step(cmd, args, capture = false) {
  const r = spawnSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error(`k3: \`${cmd} ${args.join(' ')}\` failed (${r.status}); no reading recorded`);
    process.exit(1);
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

if (isMain(import.meta.url)) {
  step('pnpm', ['perf:seed']);
  step('pnpm', ['db:migrate', '--target', 'perf']);
  step('pnpm', ['db:online', '--target', 'perf']);
  const out = step('pnpm', ['exec', 'tsx', 'tools/perf/k3-run.ts'], true);
  const line = out.split('\n').find((l) => l.startsWith('K3_RESULT '));
  if (!line) {
    console.error('k3: the harness printed no result; no reading recorded');
    process.exit(1);
  }
  const r = JSON.parse(line.slice('K3_RESULT '.length));
  const pass = r.listP95Ms <= LIST_P95_MAX_MS && r.totalMs <= TOTAL_MAX_MS;
  const parts = [
    ...Object.entries(r.list).map(([n, v]) => `${n} p95 ${v.p95Ms} ms`),
    ...Object.entries(r.totals).map(([n, v]) => `${n} ${v.maxMs} ms`),
  ];
  const detail = `list p95 ${r.listP95Ms} ms, grouped total ${r.totalMs} ms (${r.records} records, page ${r.pageSize}; ${r.conditionApplied ? 'with' : 'WITHOUT'} the read condition; ${parts.join('; ')})`;
  const { exitCode } = record('K3', { value: r.listP95Ms, pass, detail });
  const step_ = process.env.K3_STEP || 'S025';
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${step_} | K3 | list p95 ${r.listP95Ms} ms; total ${r.totalMs} ms | ${pass ? 'target met' : 'target missed'}; ${r.conditionApplied ? 'with' : 'without (store refuses it until S022)'} the read condition; ${r.records} records, page ${r.pageSize} |`,
  );
  console.log(`K3: ${detail}; target ${pass ? 'met' : 'missed'}`);
  process.exitCode = exitCode;
}
