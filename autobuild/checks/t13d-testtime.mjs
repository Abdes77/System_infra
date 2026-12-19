// Track T13D, the test-time budget (plan review C2): `pnpm verify` runs at about 967 of its
// 1,000 s, so the test files this track adds must stay small. Reads vitest's JSON report of the
// last verify (.tmp/verify/vitest.json, written by `node tools/verify.mjs`; the gate runs verify
// before a step's checks) and sums the file times of the test files added since the track's
// start. Usage: node autobuild/checks/t13d-testtime.mjs <max summed seconds>. Prints the added
// files by time. Slow files (*.slow.test.*) are not part of verify and are not counted.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { addedSince, bad, finish, ok } from './t13d-lib.mjs';

const max = Number(process.argv[2]);
ok(Number.isFinite(max) && max > 0, 'usage: t13d-testtime.mjs <max summed seconds>');
const REPORT = '.tmp/verify/vitest.json';
ok(existsSync(REPORT), `${REPORT} is missing: run pnpm verify (or node tools/verify.mjs --only test) first`);
if (existsSync(REPORT)) {
  const added = new Set(
    addedSince(['packages', 'apps', 'tools']).filter((f) => /\.test\.(ts|tsx|mjs)$/.test(f) && !/\.slow\.test\./.test(f)),
  );
  const report = JSON.parse(readFileSync(REPORT, 'utf8'));
  const rows = [];
  for (const r of report.testResults ?? []) {
    const file = relative(process.cwd(), r.name);
    if (!added.has(file)) continue;
    rows.push({ file, s: Math.max(0, (r.endTime ?? 0) - (r.startTime ?? 0)) / 1000 });
  }
  rows.sort((a, b) => b.s - a.s);
  for (const r of rows) console.log(`${r.s.toFixed(1)} s  ${r.file}`);
  const missing = [...added].filter((f) => !rows.some((r) => r.file === f));
  ok(missing.length === 0, `added test files not in the verify report (did they run?): ${missing.join(', ')}`);
  const sum = rows.reduce((t, r) => t + r.s, 0);
  console.log(`added test files: ${rows.length}, summed ${sum.toFixed(1)} s, budget ${max} s`);
  ok(sum <= max, `the track's added test files take ${sum.toFixed(1)} s in verify, more than ${max} s`);
}
finish('t13d test time');
