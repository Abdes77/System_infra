// Track TVSP2, planner's check of a step report (not a builder file; protected in every step).
// node autobuild/checks/report-lines.mjs <step> [--repaired <max>] [<line prefix> …]
// Fails unless autobuild/reports/<step>.md:
// - has a line starting with each prefix given;
// - with --repaired: has 1 to <max> lines `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s`,
//   each <file> changed by this step, or one line `Repaired: none: …`;
// - has `Changed product files:` naming every product source file this step changed
//   (packages/*/src/**, apps/**, templates/**), or `none` when it changed none;
// - has `Changed sensitive files:` naming every file this step changed that tenant isolation,
//   sign-in or permissions lean on (product source; isolation, permission, records, database,
//   request-path and sign-in tests and helpers; vitest.config.ts), or `none`.
// "This step changed": since the parent of the step's first commit (`<step>: …`), or HEAD before it
// has one, working tree and untracked files included. A file named in the step's review report
// (`<step>.review.md`) counts as named too, since a reviewer may not edit the builder's report.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { changedSince } from './base.mjs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const argv = process.argv.slice(2);
const step = argv.shift();
if (!step || !/^TVSP2S\d+[a-z]*$/.test(step)) {
  console.error('usage: node autobuild/checks/report-lines.mjs <TVSP2S..> [--repaired <max>] [<prefix> …]');
  process.exit(2);
}
let maxRepaired = null;
const prefixes = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--repaired') maxRepaired = Number(argv[++i]);
  else prefixes.push(argv[i]);
}
const file = `autobuild/reports/${step}.md`;
const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
const review = existsSync(`autobuild/reports/${step}.review.md`) ? readFileSync(`autobuild/reports/${step}.review.md`, 'utf8') : '';
const lines = text.split('\n');
const bad = [];
if (!text) bad.push(`${file} not found`);

const firstCommit = git(['log', '--reverse', '--format=%H', `--grep=^${step}: `]).split('\n').filter(Boolean)[0];
const start = firstCommit ? git(['rev-parse', `${firstCommit}^`]).trim() : git(['rev-parse', 'HEAD']).trim();
const changed = changedSince(start, ['**']).filter((f) => !f.startsWith('autobuild/') && !f.startsWith('.tmp/'));

for (const p of [...prefixes, 'Changed product files:', 'Changed sensitive files:'])
  if (!lines.some((l) => l.startsWith(p))) bad.push(`no line starting "${p}"`);

if (maxRepaired !== null) {
  const rep = lines.filter((l) => l.startsWith('Repaired: '));
  const none = rep.filter((l) => l.startsWith('Repaired: none'));
  const real = rep.filter((l) => !l.startsWith('Repaired: none'));
  if (!real.length && !none.length) bad.push('no "Repaired:" line (or "Repaired: none: …")');
  if (real.length > maxRepaired) bad.push(`${real.length} repaired files, the brief allows at most ${maxRepaired}`);
  for (const l of real) {
    const m = /^Repaired: ([^\s:]+): .+ -> .+, (\d+(?:\.\d+)?) s -> (\d+(?:\.\d+)?) s\s*$/.exec(l);
    if (!m) bad.push(`not in the form "Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s": ${l.slice(0, 120)}`);
    else if (!changed.includes(m[1])) bad.push(`"Repaired: ${m[1]}" but this step did not change that file`);
  }
}

const named = (prefix, f) =>
  [text, review].some((t) => t.split('\n').some((l) => l.startsWith(prefix) && l.includes(f)));
const product = changed.filter((f) => /^(packages\/[^/]+\/src\/|apps\/|templates\/)/.test(f) && !/\/test\//.test(f));
const SENSITIVE_RE =
  /^(packages\/[^/]+\/src\/|apps\/client\/server\/|packages\/server\/test\/(isolation|permissions|request-path|auth)\/|packages\/server-admin\/test\/(auth|gate)\/|packages\/(permissions|records|db)\/test\/|vitest\.config\.ts$)/;
const sensitive = changed.filter((f) => SENSITIVE_RE.test(f));
for (const f of product) if (!named('Changed product files:', f)) bad.push(`"Changed product files:" does not name ${f}`);
for (const f of sensitive) if (!named('Changed sensitive files:', f)) bad.push(`"Changed sensitive files:" does not name ${f}`);

if (bad.length) {
  console.error(`report ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${step} ok: ${changed.length} files changed since ${start.slice(0, 12)}, ${product.length} product, ${sensitive.length} sensitive`);
