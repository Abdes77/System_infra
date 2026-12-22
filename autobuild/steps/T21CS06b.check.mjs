// Gate check of T21CS06b: the repaired test file proves everything it proved before.
//   node autobuild/steps/T21CS06b.check.mjs <base commit> <test file> <vitest json report>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [base, file, report] = process.argv.slice(2);
const before = execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' });
const after = readFileSync(file, 'utf8');
const bad = [];

const count = (text) => {
  const m = new Map();
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};
const was = count(before);
const is = count(after);
// Every line that asserts something, names a case or belongs to an assertion's text is still there.
for (const [line, n] of was) {
  if (!/expect|toEqual|toBe|toMatch|^it\(|^describe\(/.test(line)) continue;
  if ((is.get(line) ?? 0) < n) bad.push(`assertion or title gone: ${line.slice(0, 140)}`);
}
// No limit, retry or skip arrives.
for (const [line, n] of is) {
  if (n <= (was.get(line) ?? 0) || line.startsWith('//') || line.startsWith('*')) continue;
  if (/timeout|retry|setConfig|\bskip|\btodo\b|\.only|\d_000|\b\d{4,}\)/i.test(line)) {
    bad.push(`a limit, retry or skip was added: ${line.slice(0, 140)}`);
  }
}
// Both cases of the jobs pass with room under the 5 s limit, nothing else running.
const all = JSON.parse(readFileSync(report, 'utf8')).testResults.flatMap((t) => t.assertionResults);
if (all.length < 17) bad.push(`${all.length} tests ran, 17 before`);
for (const a of all) {
  if (a.status !== 'passed') bad.push(`${a.status}: ${a.title}`);
  if (/^T10A case 8:/.test(a.title)) console.log(`${Math.round(a.duration)} ms  ${a.title.slice(0, 60)}`);
  if (a.duration > 2500) bad.push(`${Math.round(a.duration)} ms, over 2,500 ms alone: ${a.title}`);
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
