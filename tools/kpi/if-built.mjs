// `node tools/kpi/if-built.mjs <KPI id> <step id>`: measures the KPI when the step is built,
// otherwise records a null reading with notBuilt. Passes on the exit code of the measurement.
import { spawnSync } from 'node:child_process';
import { isBuilt, isMain, repoRoot, targets, writeReading } from './lib.mjs';

function defaultRun(kpi) {
  const r = spawnSync('pnpm', [`kpi:${kpi.toLowerCase()}`], { cwd: repoRoot, stdio: 'inherit' });
  return r.status ?? 1;
}

// `run` is a seam for the tests; it receives the KPI id and returns an exit code.
export function ifBuilt(kpi, step, { root = repoRoot, run = defaultRun } = {}) {
  if (!targets[kpi]) throw new Error(`ifBuilt: ${kpi} is not a KPI`);
  if (isBuilt(step, root)) return run(kpi);
  writeReading(
    kpi,
    { value: null, pass: false, detail: `step ${step} is not built`, notBuilt: step },
    root,
  );
  return 0;
}

if (isMain(import.meta.url)) {
  const [kpi, step] = process.argv.slice(2);
  if (!kpi || !step) {
    console.error('usage: node tools/kpi/if-built.mjs <KPI id> <step id>');
    process.exit(1);
  }
  process.exit(ifBuilt(kpi, step));
}
