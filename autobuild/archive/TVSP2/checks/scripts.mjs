// Track TVSP2, planner's check (not a builder file; protected in every step).
// Every script of package.json other than `test` and `verify` is the last merged main's (`base.mjs`), none added or
// removed: `test:split`, `test:legacy`, `test:contract`, `test:collect`, `check*`, `kpi*` and the
// rest keep their exact command, so no gate or acceptance suite can be made to do less.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { planBase } from './base.mjs';

const base = planBase();
const before = JSON.parse(execFileSync('git', ['show', `${base}:package.json`], { encoding: 'utf8' })).scripts ?? {};
const now = JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {};
const free = new Set(['test', 'verify']);
const bad = [];
for (const k of new Set([...Object.keys(before), ...Object.keys(now)])) {
  if (free.has(k)) continue;
  if (!(k in now)) bad.push(`script "${k}" removed`);
  else if (!(k in before)) bad.push(`script "${k}" added`);
  else if (before[k] !== now[k]) bad.push(`script "${k}" changed: ${JSON.stringify(before[k])} -> ${JSON.stringify(now[k])}`);
}
if (bad.length) {
  console.error(`scripts check failed against ${base.slice(0, 12)}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`scripts ok: ${Object.keys(now).length} scripts, all but test and verify as at ${base.slice(0, 12)}`);
