// Plan tooling of track T08E (not product code; archived with the briefs when the track closes).
//
//   node autobuild/steps/k1-count.mjs [tables=<n>] [procedures=<n>] [jobs=<n>] [names=<job>,<job>]
//                                      [procs=<group.name>,<group.name>]
//
// Reads the K1 entry that `pnpm kpi:k1` wrote into autobuild/kpi.json and fails unless it passes
// with 0 leaks, and, for each kind named, its detail says "tenant <kind> covered <a> of <b>" with
// a = b and b at least <n>. `names=` lists job names that tools/kpi/job-names.ts must register
// (so a step's own job is really counted); `procs=` lists procedures the tenant contract must hold
// (so a step's own procedures are really counted). At the start of the track (commit ad8ceb6b) K1 read:
// tenant tables covered 39 of 39; tenant procedures covered 88 of 88; tenant jobs covered 15 of 15.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const errors = [];
let k1;
try {
  k1 = JSON.parse(readFileSync(join(root, 'autobuild/kpi.json'), 'utf8')).K1;
} catch (e) {
  console.error(`k1-count: cannot read autobuild/kpi.json: ${e.message}`);
  process.exit(1);
}
if (!k1 || k1.pass !== true || k1.value !== 0) errors.push(`K1 does not pass with 0 leaks: ${JSON.stringify(k1)}`);
const detail = String(k1?.detail ?? '');
let wantJobs = [];
let wantProcs = [];
for (const arg of process.argv.slice(2)) {
  const [kind, value] = arg.split('=');
  if (kind === 'names') {
    wantJobs = value.split(',').filter(Boolean);
    continue;
  }
  if (kind === 'procs') {
    wantProcs = value.split(',').filter(Boolean);
    continue;
  }
  if (!['tables', 'procedures', 'jobs'].includes(kind) || !/^\d+$/.test(value ?? '')) {
    console.error(`k1-count: bad argument "${arg}"`);
    process.exit(2);
  }
  const m = new RegExp(`tenant ${kind} covered (\\d+) of (\\d+)`).exec(detail);
  if (!m) errors.push(`K1 detail names no "tenant ${kind} covered": ${detail}`);
  else if (m[1] !== m[2] || Number(m[2]) < Number(value)) {
    errors.push(`K1 must cover every tenant ${kind}, at least ${value}: ${m[0]}`);
  }
}
if (wantJobs.length) {
  const { tsImport } = await import('tsx/esm/api');
  const mod = await tsImport(pathToFileURL(join(root, 'tools/kpi/job-names.ts')).href, import.meta.url);
  const names = mod.jobNames();
  for (const j of wantJobs) if (!names.includes(j)) errors.push(`job ${j} is not registered by registerServerJobs()`);
}
if (wantProcs.length) {
  const { currentContracts } = await import(pathToFileURL(join(root, 'tools/contract/current.mjs')).href);
  const { tenant } = await currentContracts(root);
  const paths = new Set(tenant.procedures.map((p) => String(p.path).replaceAll('/', '.')));
  for (const p of wantProcs) if (!paths.has(p)) errors.push(`procedure ${p} is not in the tenant contract`);
}
if (errors.length) {
  for (const e of errors) console.error(`k1-count: ${e}`);
  process.exit(1);
}
console.log(`k1-count ok: ${detail}`);
