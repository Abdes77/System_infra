// Track T13D, the acceptance suites list (T13DS10; autobuild/CHAIN.md, "Room in the acceptance
// time budget"). Plain node. Compares tools/accept/suites.json with the track's start: no suite
// dropped, no command, `extras` or `minPassed` changed except a `minPassed` raised by
// `node tools/accept/run.mjs --floor --raise`, no timeout raised, the caps (core 12,600 s; core and
// extras together 16,200 s, as tools/accept/run.mjs adds them) held; the two new suites of this track present (KX5 `ai:conversations`, KX4
// `blocks:chat`), each with a line "<id>: new <T> s (measured <x> s)" and every lowered timeout
// with a line "<id>: <old> -> <new> s (measured <x> s)" in docs/DECISIONS.md, new >= 1.5 x measured.
import { atBase, bad, finish, ok, read } from './t13d-lib.mjs';

const start = JSON.parse(atBase('tools/accept/suites.json') ?? '{"suites":[]}').suites;
const now = JSON.parse(read('tools/accept/suites.json')).suites;
const byId = new Map(now.map((s) => [s.id, s]));
const decisions = read('docs/DECISIONS.md');
// The wall times the last acceptance runs recorded (docs/acceptance/suites.json, at the start).
const recordedList = JSON.parse(atBase('docs/acceptance/suites.json') ?? '[]');
const recorded = new Map((Array.isArray(recordedList) ? recordedList : []).map((e) => [e.id, Number(e.seconds)]));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

for (const s of start) {
  const n = byId.get(s.id);
  if (!n) {
    bad.push(`suite ${s.id} was dropped`);
    continue;
  }
  ok(n.command === s.command && Boolean(n.extras) === Boolean(s.extras), `suite ${s.id}: command or extras changed`);
  ok((n.minPassed ?? 0) >= (s.minPassed ?? 0) && (s.minPassed === undefined) === (n.minPassed === undefined), `suite ${s.id}: minPassed lowered or removed (${s.minPassed} -> ${n.minPassed})`);
  ok(n.timeout <= s.timeout, `suite ${s.id}: timeout raised from ${s.timeout} to ${n.timeout}`);
  if (n.timeout < s.timeout) {
    const m = decisions.match(new RegExp(`${esc(s.id)}: (\\d+) -> (\\d+) s \\(measured ([\\d.]+) s\\)`));
    if (!m) bad.push(`suite ${s.id}: timeout lowered without the line "${s.id}: ${s.timeout} -> ${n.timeout} s (measured <x> s)" in docs/DECISIONS.md`);
    else ok(Number(m[2]) === n.timeout && n.timeout >= 1.5 * Number(m[3]), `suite ${s.id}: the DECISIONS line does not match the file or the new timeout is below 1.5 x measured`);
    const was = recorded.get(s.id);
    ok(n.timeout >= 30, `suite ${s.id}: a lowered timeout must stay at least 30 s (${n.timeout})`);
    if (Number.isFinite(was)) ok(n.timeout >= 1.5 * was, `suite ${s.id}: new timeout ${n.timeout} s is below 1.5 x its recorded ${was} s in docs/acceptance/suites.json`);
  }
}

const wanted = [
  { id: 'ai:conversations', command: 'pnpm test packages/server/test/ai/conversations.test.ts', step: 'T13DS04' },
  { id: 'blocks:chat', command: 'pnpm test packages/blocks/test/chat', step: 'T13DS07' },
];
for (const w of wanted) {
  const s = byId.get(w.id);
  ok(Boolean(s), `suite ${w.id} (${w.command}) is missing`);
  if (!s) continue;
  ok(s.command === w.command && s.step === w.step && !s.extras && Number.isInteger(s.timeout) && s.timeout > 0, `suite ${w.id} is ${JSON.stringify(s)}; expected command "${w.command}", step ${w.step}, core, an integer timeout`);
  const m = decisions.match(new RegExp(`${esc(w.id)}: new (\\d+) s \\(measured ([\\d.]+) s\\)`));
  if (!m) bad.push(`no line "${w.id}: new <T> s (measured <x> s)" in docs/DECISIONS.md`);
  else ok(Number(m[1]) === s.timeout && s.timeout >= 1.5 * Number(m[2]), `${w.id}: the DECISIONS line says ${m[1]} s (measured ${m[2]} s), the suite ${s.timeout} s; it must match and be at least 1.5 x measured`);
}
const core = now.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
const all = now.reduce((n, s) => n + s.timeout, 0);
// tools/accept/run.mjs: the core suites at most 12,600 s; with --extras every suite, at most 16,200 s.
ok(core <= 12600, `core suites add up to ${core} s, more than 12600 s`);
ok(all <= 16200, `all suites (core and extras) add up to ${all} s, more than 16200 s`);
console.log(`core ${core} s, all ${all} s`);
finish('t13d suites');
