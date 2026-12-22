// Track T13F, planner's check of the attack cases of the AI step (T13FS02b; design part 13, 5.2,
// T13F cases 1 and 2; Q13.86). Run with `node autobuild/checks/t13f-runner.mjs` after
// `pg_ctlcluster 16 main start`. Runs packages/server/test/workflows/ai-step.test.ts once with the
// JSON reporter and requires at least two passed tests whose title starts `T13F 1:` (the limited
// member and the service role), at least one passed test whose title starts `T13F 2:`, and no
// failed, skipped or todo test in the file. Not product code; builders never edit it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = 'packages/server/test/workflows/ai-step.test.ts';
const bad = [];
const ok = (cond, message) => {
  if (!cond) bad.push(message);
};
if (!existsSync(FILE)) {
  console.error(`t13f-runner: ${FILE} does not exist`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), 't13f-runner-'));
const out = join(tmp, 'report.json');
try {
  const run = spawnSync('pnpm', ['test', FILE, '--reporter=json', `--outputFile=${out}`], {
    stdio: ['ignore', 'ignore', 'inherit'],
    timeout: 600_000,
  });
  let report = null;
  try {
    report = JSON.parse(readFileSync(out, 'utf8'));
  } catch {
    bad.push(`${FILE} gave no report (exit ${run.status})`);
  }
  if (report) {
    const files = report.testResults ?? [];
    ok(files.length > 0, `${FILE} ran no file`);
    for (const f of files) ok(f.status !== 'failed' || (f.assertionResults ?? []).length > 0, `${FILE} failed to load`);
    const tests = files.flatMap((f) => f.assertionResults ?? []);
    for (const t of tests) ok(t.status === 'passed', `"${t.title}" is ${t.status}`);
    const passed = (prefix) => tests.filter((t) => t.status === 'passed' && t.title.startsWith(prefix)).length;
    ok(passed('T13F 1:') >= 2, `${passed('T13F 1:')} passed tests titled "T13F 1: …", at least 2 required`);
    ok(passed('T13F 2:') >= 1, `${passed('T13F 2:')} passed tests titled "T13F 2: …", at least 1 required`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (bad.length) {
  console.error(`t13f-runner: ${bad.length} problem(s)`);
  for (const m of bad) console.error(`- ${m}`);
  process.exit(1);
}
console.log('t13f-runner: ok');
