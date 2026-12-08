// K6: navigation speed and client shell size. Runs the browser test e2e/perf/navigation.spec.ts
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// (`pnpm test:perf`, a production build of the client app), reads the line `K6_NAV_RESULT {...}`
// it prints, then runs `pnpm bundle:report` and reads apps/client/dist/bundle-report.json. Writes
// K6 as `{ navP95Ms, shellKb }` to autobuild/kpi.json, with `pass` true only when both targets
// are met, appends a row to docs/KPI_LOG.md and exits 0 whether or not the targets are met. It
// exits 1 and records nothing when the test or the report fails or prints no result.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const NAV_P95_MAX_MS = 150;
export const SHELL_MAX_KB = 350;
const MARKER = 'K6_NAV_RESULT ';

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

// The result line of the test's output, or null when there is none or it is incomplete.
export function parseResult(output) {
  const line = output.split('\n').find((l) => l.includes(MARKER));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(line.indexOf(MARKER) + MARKER.length));
    return finite(r?.visited?.p95Ms) && finite(r?.hovered?.p95Ms) ? r : null;
  } catch {
    return null;
  }
}

// The reading of one run. `navP95Ms` is the slower of the p95 between visited pages and the p95
// to pages that were only hovered; `shellKb` is the gzip size of the shell.
export function k6Reading(nav, shellKb) {
  const navP95Ms = Math.max(nav.visited.p95Ms, nav.hovered.p95Ms);
  const pass = navP95Ms <= NAV_P95_MAX_MS && shellKb <= SHELL_MAX_KB;
  return {
    value: { navP95Ms, shellKb },
    pass,
    detail: `navigation p95 ${navP95Ms} ms (visited ${nav.visited.p95Ms} ms over ${nav.visited.count}, hovered ${nav.hovered.p95Ms} ms over ${nav.hovered.count}, ${nav.pages} pages); shell ${shellKb} kB gzip (production build)`,
  };
}

function run(args) {
  const r = spawnSync('pnpm', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  if (r.status !== 0) throw new Error(`\`pnpm ${args.join(' ')}\` failed (${r.status})`);
  return r.stdout ?? '';
}

export function measureK6(runCommand = run, readReport = readShellKb) {
  // The browser test builds the client app into dist; the report builds it again, after the test.
  const nav = parseResult(runCommand(['test:perf']));
  if (!nav) throw new Error('the navigation test printed no K6_NAV_RESULT line');
  runCommand(['bundle:report']);
  const reading = k6Reading(nav, readReport());
  const { exitCode } = record('K6', {
    value: reading.value,
    pass: reading.pass,
    detail: reading.detail,
  });
  const { navP95Ms, shellKb } = reading.value;
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.K6_STEP || 'S081'} | K6 | navigation p95 ${navP95Ms} ms; shell ${shellKb} kB gzip | ${reading.pass ? 'target met' : 'target missed'}; visited p95 ${nav.visited.p95Ms} ms, hovered p95 ${nav.hovered.p95Ms} ms; browser test e2e/perf/navigation.spec.ts |`,
  );
  return { ...reading, exitCode };
}

function readShellKb() {
  const file = join(repoRoot, 'apps', 'client', 'dist', 'bundle-report.json');
  const { shellKb } = JSON.parse(readFileSync(file, 'utf8'));
  if (!finite(shellKb)) throw new Error('bundle-report.json has no shellKb');
  return shellKb;
}

if (isMain(import.meta.url)) {
  try {
    const r = measureK6();
    console.log(`K6: ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    process.exitCode = r.exitCode;
  } catch (error) {
    console.error(`k6: ${error instanceof Error ? error.message : error}; no reading recorded`);
    process.exit(1);
  }
}
