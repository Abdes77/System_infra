// Gate check of T21CS12a: the repaired test files pass with the processor busy, and prove what they
// proved before the repair.
//   node autobuild/steps/T21CS12a.check.mjs <base commit> <runs> <test file>...
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [base, runs, ...files] = process.argv.slice(2);
const count = (text) => {
  const m = new Map();
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};
const bad = [];
for (const file of files) {
  const was = count(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' }));
  const is = count(readFileSync(file, 'utf8'));
  for (const [line, n] of was) {
    if (/expect\(|^it\(|^it\.each|^describe\(/.test(line) && (is.get(line) ?? 0) < n) bad.push(`assertion or title gone: ${line.slice(0, 140)}`);
  }
  for (const [line, n] of is) {
    if (n > (was.get(line) ?? 0) && !/^(\/\/|\*)/.test(line) && /\bretry\b|setConfig|testTimeout|\bskip\(|\.only\(/.test(line)) bad.push(`a retry, limit or skip was added: ${line.slice(0, 140)}`);
  }
}
const load = Array.from({ length: 8 }, () => spawn(process.execPath, ['-e', 'while (1);'], { stdio: 'ignore' }));
try {
  for (const file of files) {
    let failed = 0;
    for (let i = 1; i <= Number(runs); i++) {
      const r = spawnSync('pnpm', ['test', file], { encoding: 'utf8' });
      if (r.status === 0) continue;
      failed++;
      console.log(`run ${i} failed: ${(`${r.stdout}${r.stderr}`.match(/.*(×|Error:).*/g) ?? []).slice(0, 4).join(' | ')}`);
    }
    console.log(`${file}: ${Number(runs) - failed} of ${runs} runs passed with the processor busy`);
    if (failed) bad.push(`${file}: ${failed} of ${runs} runs failed under load`);
  }
} finally {
  for (const p of load) p.kill('SIGKILL');
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
