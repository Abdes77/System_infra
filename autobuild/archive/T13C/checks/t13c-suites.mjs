// Track T13C, check of the acceptance suites list (T13CS07; autobuild/CHAIN.md, "Room in the
// acceptance time budget"). Plain node. Compares tools/accept/suites.json with origin/main's:
// no suite dropped, no `minPassed` changed, no timeout raised, the caps (core 12,600 s, all
// 16,200 s) held, the new suite `kpi:ai` present (timeout at least 120 s and 1.5 x its measured
// time, line "kpi:ai: new <T> s (measured <x> s)"), and every lowered timeout recorded in the
// T13C section of docs/DECISIONS.md as "<id>: <old> -> <new> s (measured <x> s)" with new at
// least 1.5 x measured.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const bad = [];
const ok = (c, m) => {
  if (!c) bad.push(m);
};
const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
try {
  git(['rev-parse', '-q', '--verify', 'origin/main']);
} catch {
  git(['fetch', '-q', 'origin', 'main']);
}
const main = JSON.parse(git(['show', 'origin/main:tools/accept/suites.json'])).suites;
const now = JSON.parse(readFileSync('tools/accept/suites.json', 'utf8')).suites;
const byId = new Map(now.map((s) => [s.id, s]));
const decisions = readFileSync('docs/DECISIONS.md', 'utf8');
const section = decisions.split(/^## Final build, track T13C\s*$/m)[1]?.split(/^## /m)[0] ?? '';
ok(section.length > 0, 'docs/DECISIONS.md has no section "## Final build, track T13C"');
for (const s of main) {
  const n = byId.get(s.id);
  if (!n) {
    bad.push(`suite ${s.id} was dropped`);
    continue;
  }
  ok(n.minPassed === s.minPassed, `suite ${s.id}: minPassed changed from ${s.minPassed} to ${n.minPassed}`);
  ok(n.command === s.command && Boolean(n.extras) === Boolean(s.extras), `suite ${s.id}: command or extras changed`);
  ok(n.timeout <= s.timeout, `suite ${s.id}: timeout raised from ${s.timeout} to ${n.timeout}`);
  if (n.timeout < s.timeout) {
    const esc = s.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = section.match(new RegExp(`${esc}: (\\d+) -> (\\d+) s \\(measured ([\\d.]+) s\\)`));
    if (!m) bad.push(`suite ${s.id}: timeout lowered (${s.timeout} -> ${n.timeout}) without the line "${s.id}: ${s.timeout} -> ${n.timeout} s (measured <x> s)" in the T13C section of docs/DECISIONS.md`);
    else {
      ok(Number(m[1]) === s.timeout && Number(m[2]) === n.timeout, `suite ${s.id}: the DECISIONS line says ${m[1]} -> ${m[2]}, the file ${s.timeout} -> ${n.timeout}`);
      ok(n.timeout >= 1.5 * Number(m[3]), `suite ${s.id}: new timeout ${n.timeout} s is below 1.5 x the measured ${m[3]} s`);
    }
  }
}
const ai = byId.get('kpi:ai');
ok(ai && ai.command === 'pnpm kpi:ai --gate' && !ai.extras && ai.step === 'T13CS07' && Number.isInteger(ai.timeout) && ai.timeout > 0, `suite kpi:ai is ${JSON.stringify(ai)}`);
if (ai) {
  const m = section.match(/kpi:ai: new (\d+) s \(measured ([\d.]+) s\)/);
  if (!m) bad.push('no line "kpi:ai: new <T> s (measured <x> s)" in the T13C section of docs/DECISIONS.md');
  else {
    ok(Number(m[1]) === ai.timeout, `kpi:ai: the DECISIONS line says ${m[1]} s, the suite ${ai.timeout} s`);
    ok(ai.timeout >= 120 && ai.timeout >= 1.5 * Number(m[2]), `kpi:ai: timeout ${ai.timeout} s must be at least 120 s and 1.5 x the measured ${m[2]} s`);
  }
}
const core = now.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
const all = now.reduce((n, s) => n + s.timeout, 0);
ok(core <= 12600, `core suites add up to ${core} s, more than 12600 s`);
ok(all <= 16200, `all suites add up to ${all} s, more than 16200 s`);
if (bad.length) {
  console.error(`T13C suites check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`T13C suites check ok: core ${core} s, all ${all} s`);
