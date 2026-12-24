// Track TVSP2, planner's check (not a builder file; protected in every step). From the K1/K2 check
// of TVSPS05a (autobuild/archive/TVSP/plan.json), with untracked files counted too.
// node autobuild/checks/sensitive-k.mjs [--always | --step <step>]
// Runs `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate` (tenant isolation K1, permission matrix K2) when,
// since the last merged main (with `--step`: by that step alone), anything changed that tenant isolation, sign-in or permissions lean on:
// product source of any package, the isolation, permission, records, database, request-path and
// sign-in tests, the vitest configuration (it decides how those suites run), the database tools
// and the test environment files. Otherwise prints why it did not run them. `--always` runs them.
// When it runs them it also refuses any drop of coverage below the last `K coverage:` line of the
// measuring steps' reports, TVSP2S05b's once it exists, else TVSP2S01's (K1 cases, tenant tables, procedures and jobs covered and their totals; K2 matrix cases).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { changedSince, planBase, stepChanged } from './base.mjs';

const TRIGGERS = [
  'packages/*/src/**',
  'packages/server/test/isolation/**',
  'packages/server/test/permissions/**',
  'packages/server/test/request-path/**',
  'apps/client/server/**',
  'packages/server/test/auth/**',
  'packages/server-admin/test/auth/**',
  'packages/server-admin/test/gate/**',
  'packages/permissions/test/**',
  'packages/records/test/**',
  'packages/db/test/**',
  'vitest.config.ts',
  'tools/db/**',
  '.env.test*',
];
const base = planBase();
const at = process.argv.indexOf('--step');
const step = at > 0 ? process.argv[at + 1] : null;
const hit = step
  ? stepChanged(step).filter((f) => TRIGGERS.some((g) => matchesGlob(f, g)))
  : changedSince(base, TRIGGERS);
const since = step ? `by ${step}` : `since ${base.slice(0, 12)}`;
if (!hit.length && !process.argv.includes('--always')) {
  console.log(`sensitive-k: nothing K1 or K2 leans on changed ${since}; not run`);
  process.exit(0);
}
console.log(
  `sensitive-k: ${hit.length ? `${hit.length} file(s) changed ${since} (${hit.slice(0, 5).join(', ')}${hit.length > 5 ? ', …' : ''})` : '--always'}; running K1 and K2`,
);
const K1 = /K1: 0 leaks \((\d+) cases, 0 failed; tenant tables covered (\d+) of (\d+); tenant procedures covered (\d+) of (\d+); tenant jobs covered (\d+) of (\d+)\)/;
const K2 = /K2: 100% \((\d+) of (\d+) matrix cases pass/;
const NAMES = {
  K1: ['cases', 'tables covered', 'tables', 'procedures covered', 'procedures', 'jobs covered', 'jobs'],
  K2: ['cases passing', 'cases'],
};
const out = {};
for (const k of ['kpi:k1', 'kpi:k2']) {
  const r = spawnSync('pnpm', [k, '--gate'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  if (r.status !== 0) {
    console.error(`sensitive-k: pnpm ${k} --gate failed (exit ${r.status})`);
    process.exit(1);
  }
  out[k] = `${r.stdout}${r.stderr}`;
}
// The coverage the last measuring step recorded (TVSP2S01's report sorts before TVSP2S05b's).
const reports = existsSync('autobuild/reports')
  ? readdirSync('autobuild/reports').filter((x) => /^TVSP2S(01[a-z]*|05b)\.md$/.test(x)).sort()
  : [];
const line = reports
  .map((x) => readFileSync(`autobuild/reports/${x}`, 'utf8').split('\n').find((l) => l.startsWith('K coverage: ')))
  .filter(Boolean)
  .at(-1);
if (!line) {
  console.error('sensitive-k: no "K coverage:" line in the reports of the measuring steps to compare with');
  process.exit(1);
}
const drops = [];
for (const [id, re, k] of [['K1', K1, 'kpi:k1'], ['K2', K2, 'kpi:k2']]) {
  const was = re.exec(line);
  const now = re.exec(out[k]);
  if (!was || !now) {
    drops.push(`${id}: summary line not found (${!was ? 'the measuring report' : `pnpm ${k}`})`);
    continue;
  }
  NAMES[id].forEach((n, i) => {
    if (Number(now[i + 1]) < Number(was[i + 1])) drops.push(`${id} ${n}: ${was[i + 1]} -> ${now[i + 1]}`);
  });
}
if (drops.length) {
  console.error(`sensitive-k: coverage dropped below the measured one: ${drops.join('; ')}`);
  process.exit(1);
}
console.log('sensitive-k ok: K1 and K2 at target, coverage not below the measured one');
