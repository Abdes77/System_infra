// node autobuild/steps/tws9-verified.mjs <step>: the builder's full verify ran to its end, was
// green, was a whole run, and no code changed after it started (until the review report exists).
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const step = process.argv[2];
const bad = [];
const read = (file) => readFileSync(file, 'utf8');
if (!/^Verify: exit 0/m.test(read(`autobuild/reports/${step}.md`))) {
  bad.push('the report lacks the line Verify: exit 0');
}
const base = `.tmp/tws9/verify-${step}`;
if (!/^VERIFY-END exit 0 in/m.test(read(`${base}.log`))) {
  bad.push('the log does not end with VERIFY-END exit 0');
}
const run = JSON.parse(read(`${base}.json`));
if (!run.success || run.numFailedTests || run.numFailedTestSuites) {
  bad.push(`failed tests in the full verify: ${run.numFailedTests}`);
}
if (run.testResults.length < 1300) bad.push(`not a full run: ${run.testResults.length} test files`);
if (!existsSync(`autobuild/reports/${step}.review.md`)) {
  const changed = execSync('git status --porcelain -uall -- packages apps tools', { encoding: 'utf8' });
  for (const line of changed.split('\n').filter(Boolean)) {
    const file = line.slice(3).split(' -> ').pop().replaceAll('"', '');
    if (existsSync(file) && statSync(file).mtimeMs > run.startTime) {
      bad.push(`${file} changed after the full verify started: run it again (--new)`);
    }
  }
}
if (bad.length > 0) {
  console.error(bad.join('; '));
  process.exit(1);
}
