// Track TVSP2, planner's check of TVSP2S02 (not a builder file; protected in every step).
// Proves the `--limit-ms` option of tools/test/under-load.mjs on its own functions, as TVSP2S02's
// brief specifies them: `LIMIT_MS` stays 5,000; `parseArgs` returns `limitMs` (LIMIT_MS when the
// option is absent, the given whole number above 0 otherwise, refused for anything else); `judge(
// report, name, exitCode, limitMs = LIMIT_MS)` counts a passed run only under the limit.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const h = await import(pathToFileURL(resolve('tools/test/under-load.mjs')).href);
const bad = [];
const ok = (cond, what) => {
  if (!cond) bad.push(what);
};
ok(h.LIMIT_MS === 5000, `LIMIT_MS is ${h.LIMIT_MS}, want 5000`);
const base = ['--runs', '20', '--file', 'a.test.ts', '--name', 'n'];
let p;
try {
  p = h.parseArgs(base);
  ok(p.limitMs === 5000, `without --limit-ms, limitMs is ${p.limitMs}, want 5000`);
  ok(p.runs === 20 && p.file === 'a.test.ts' && p.name === 'n', 'runs, file and name are not parsed as before');
} catch (e) {
  bad.push(`parseArgs refused the plain arguments: ${e.message}`);
}
try {
  p = h.parseArgs([...base, '--limit-ms', '90000']);
  ok(p.limitMs === 90000, `--limit-ms 90000 gives ${p.limitMs}`);
} catch (e) {
  bad.push(`parseArgs refused --limit-ms 90000: ${e.message}`);
}
for (const v of ['0', '-1', '1.5', 'abc', '']) {
  let threw = false;
  try {
    h.parseArgs([...base, '--limit-ms', v]);
  } catch {
    threw = true;
  }
  ok(threw, `--limit-ms "${v}" was not refused`);
}
const report = (duration) => ({
  testResults: [
    {
      name: resolve('a.test.ts'),
      status: 'passed',
      startTime: 0,
      endTime: duration + 10,
      assertionResults: [{ ancestorTitles: ['d'], title: 'n', fullName: 'd n', status: 'passed', duration }],
    },
  ],
});
const counted = (d, limit) => (limit === undefined ? h.judge(report(d), 'n', 0) : h.judge(report(d), 'n', 0, limit)).counted;
ok(counted(4999) === true, 'a passed run of 4,999 ms with the default limit is not counted');
ok(counted(5000) === false, 'a run of 5,000 ms with the default limit is counted');
ok(counted(5000, 90000) === true, 'a run of 5,000 ms with --limit-ms 90000 is not counted');
ok(counted(90000, 90000) === false, 'a run of 90,000 ms with --limit-ms 90000 is counted');
ok(h.judge(report(100), 'n', 1).counted === false, 'a run whose vitest exited 1 is counted');
if (bad.length) {
  console.error(`harness check failed:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log('harness ok: LIMIT_MS 5000 by default, --limit-ms parsed, judged and refused as specified');
