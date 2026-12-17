// Track TVSP, planner's check of TVSPS05's report (not a builder file; protected in every step).
// `Verify run <n>: <s> s | log .tmp/tvsp/<file>.log | tenants <t> | db <mb> MB` lines: at least 2,
// at most 8, each under 1,000 s, the last two at most 900 s, each matched against the
// `verify: ok in <s> s` line of the log it cites. `Repaired:` lines: 1 to 12. The lines
// `Changed sensitive files:`, `Changed product files:` and `test:split:` exist.
import { existsSync, readFileSync } from 'node:fs';

const lines = readFileSync('autobuild/reports/TVSPS05.md', 'utf8').split('\n');
const bad = [];
const runs = lines.filter((l) => /^Verify run \d+:/.test(l));
if (runs.length < 2) bad.push(`${runs.length} "Verify run" lines, want at least 2`);
if (runs.length > 8) bad.push(`${runs.length} "Verify run" lines, the brief allows at most 8 full runs`);
runs.forEach((l, i) => {
  const m = /^Verify run \d+: (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp\/\S+) \| tenants (\d+) \| db (\d+(?:\.\d+)?) MB/.exec(l);
  if (!m) return bad.push(`not in the form "Verify run <n>: <s> s | log .tmp/tvsp/<file> | tenants <t> | db <mb> MB": ${l}`);
  const s = Number(m[1]);
  if (!(s < 1000)) bad.push(`over 1,000 s: ${l}`);
  if (i >= runs.length - 2 && s > 900) bad.push(`one of the last two runs is over 900 s: ${l}`);
  if (!existsSync(m[2])) return bad.push(`log not found: ${m[2]}`);
  const okLines = [...readFileSync(m[2], 'utf8').matchAll(/verify: ok in (\d+(?:\.\d+)?) s/g)];
  if (!okLines.length) return bad.push(`${m[2]} has no "verify: ok in <s> s" line`);
  const logged = Number(okLines[okLines.length - 1][1]);
  if (Math.abs(logged - s) > 1) bad.push(`${m[2]} says ${logged} s, the report ${s} s`);
});
const repaired = lines.filter((l) => l.startsWith('Repaired: '));
if (repaired.length < 1) bad.push('no "Repaired:" line');
if (repaired.filter((l) => !l.startsWith('Repaired: none')).length > 12) bad.push('more than 12 repaired files (the brief bounds the loop)');
for (const w of ['Changed sensitive files:', 'Changed product files:', 'test:split:'])
  if (!lines.some((l) => l.startsWith(w))) bad.push(`no line "${w}"`);
if (bad.length) {
  console.error(`report TVSPS05: ${bad.join('; ')}`);
  process.exit(1);
}
console.log(`report TVSPS05 ok: ${runs.length} verify runs, ${repaired.length} Repaired lines`);
