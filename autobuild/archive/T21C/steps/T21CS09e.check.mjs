// Gate check of T21CS09e: boot-offline.test.tsx passes with the processor busy, and proves what it
// proved before the repair.
//   node autobuild/steps/T21CS09e.check.mjs <base commit> [runs]
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [base, runs = '10'] = process.argv.slice(2);
const file = 'packages/runtime/test/device/boot-offline.test.tsx';
const count = (text) => {
  const m = new Map();
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};
const was = count(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' }));
const is = count(readFileSync(file, 'utf8'));
const bad = [];
for (const [line, n] of was) {
  if (/expect\(|^it\(|^it\.each|^describe\(/.test(line) && (is.get(line) ?? 0) < n) bad.push(`assertion or title gone: ${line.slice(0, 140)}`);
}
for (const [line, n] of is) {
  if (n > (was.get(line) ?? 0) && !/^(\/\/|\*)/.test(line) && /\bretry\b|setConfig|testTimeout|\bskip\(|\.only\(/.test(line)) bad.push(`a retry, limit or skip was added: ${line.slice(0, 140)}`);
}
const load = Array.from({ length: 6 }, () => spawn(process.execPath, ['-e', 'while (1);'], { stdio: 'ignore' }));
let failed = 0;
try {
  for (let i = 1; i <= Number(runs); i++) {
    const r = spawnSync('pnpm', ['test', file], { encoding: 'utf8' });
    if (r.status !== 0) {
      failed++;
      console.log(`run ${i} failed: ${(`${r.stdout}${r.stderr}`.match(/.*(×|Error:).*/g) ?? []).slice(0, 4).join(' | ')}`);
    }
  }
} finally {
  for (const p of load) p.kill('SIGKILL');
}
console.log(`${file}: ${Number(runs) - failed} of ${runs} runs passed with the processor busy`);
if (failed) bad.push(`${failed} of ${runs} runs failed under load`);
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
