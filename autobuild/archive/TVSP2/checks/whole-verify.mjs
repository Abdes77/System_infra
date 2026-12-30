// Track TVSP2, planner's check of the acceptance step (not a builder file; protected in every step).
// The whole of `pnpm verify`, under its unchanged limit of 1,000 s. When the slowest of the three
// `Verify run` lines of TVSP2S08's report is at most 950 s, `pnpm verify` runs as one command. When
// it is not, one command cannot end within the limit on this machine (the report and the KPI row
// say `missed`), and the same phases and every test file run through autobuild/verify-split.mjs in
// four commands, each under the same 1,000 s; when a half is still too long the split fails here,
// as it should. Either way every phase and every test runs and must pass, and the count compare
// that follows reads .tmp/verify/vitest.json.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';

const LIMIT_S = 1000;
const report = readFileSync('autobuild/reports/TVSP2S08.md', 'utf8');
const runs = [...report.matchAll(/^Verify run \d+: (\d+(?:\.\d+)?) s \|/gm)].map((m) => Number(m[1]));
if (runs.length !== 3) {
  console.error(`whole-verify: ${runs.length} "Verify run" lines in the report, want 3`);
  process.exit(1);
}
const run = (cmd, args) => {
  const t0 = Date.now();
  const r = spawnSync('timeout', ['--kill-after=20', String(LIMIT_S), cmd, ...args], { stdio: 'inherit' });
  const s = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`whole-verify: ${cmd} ${args.join(' ')} ${r.status === 0 ? 'ok' : `failed (${r.status === 124 ? `over ${LIMIT_S} s` : r.status})`} in ${s} s`);
  if (r.status !== 0) process.exit(1);
};
if (Math.max(...runs) <= 950) run('pnpm', ['verify']);
else {
  console.log(`whole-verify: the measured runs took ${runs.join(', ')} s, so verify is run in parts, each within ${LIMIT_S} s`);
  for (const args of [['phases'], ['test', '1'], ['test', '2'], ['merge']]) run('node', ['autobuild/verify-split.mjs', ...args]);
  for (const h of [1, 2]) rmSync(`.tmp/verify/vitest.${h}.json`, { force: true }); // the merged report stays
}
