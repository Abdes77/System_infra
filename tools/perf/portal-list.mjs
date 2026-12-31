// KP7 (spec Q20.31), report only: times a portal user's list on the K3 data set
// (portal-list-run.ts) and appends one row to docs/KPI_LOG.md. It exits 0 whenever it measured,
// met or missed; 1, without a row, when it did not. The data set is not seeded here
// (`node autobuild/steps/t20b-checks.mjs k3seed`, or `pnpm kpi:k3`).
import { spawnSync } from 'node:child_process';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { isMain, repoRoot } from '../kpi/lib.mjs';

export const TARGET_MS = 300;

/** The KPI_LOG row of a result; the reading is the slower of the two pages. */
export function kp7Row(date, tag, result) {
  const { records, customers, page1P95Ms, latePageP95Ms } = result;
  const worst = Math.max(page1P95Ms, latePageP95Ms);
  const verdict = worst <= TARGET_MS ? 'met' : 'missed';
  return `| ${date} | ${tag} | KP7 | p95 ${worst} ms (page 1 ${page1P95Ms} ms, late page ${latePageP95Ms} ms) | target ${TARGET_MS} ms ${verdict}; report only; ${records} records, one of ${customers} customers |`;
}

/** The result of the run's `KP7_RESULT` line, or null when there is none with all its numbers. */
export function resultOfRun(stdout) {
  const line = String(stdout)
    .split('\n')
    .find((l) => l.startsWith('KP7_RESULT '));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice('KP7_RESULT '.length));
    const numbers = [r.records, r.customers, r.page1P95Ms, r.latePageP95Ms];
    return numbers.every(Number.isFinite) ? r : null;
  } catch {
    return null;
  }
}

if (isMain(import.meta.url)) {
  const run = spawnSync('pnpm', ['exec', 'tsx', 'tools/perf/portal-list-run.ts'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(run.stdout ?? '');
  const result = run.status === 0 ? resultOfRun(run.stdout) : null;
  if (!result) {
    console.error(`kp7: no reading (the run ended with ${run.status ?? run.error?.message})`);
    process.exit(1);
  }
  const row = kp7Row(new Date().toISOString().slice(0, 10), stepTag(repoRoot), result);
  logRow(repoRoot, row);
  console.log(row);
}
