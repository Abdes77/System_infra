#!/usr/bin/env node
// Checks of the gates of track TUI19 (autobuild/plan.json). Plain Node, no dependency.
//   report <step>          the builder's report has a verify line in one of two forms, "Verify: exit 0" or
//                          "Verify: exit 1, time limits under load only: <files>" (then docs/DECISIONS.md has a line
//                          that names the step and every file), and the line "Browser seconds: <n>"; a review report
//                          either begins with "No changes needed." or has a verify line too
//   accepted <step>        the acceptance: only "Verify: exit 0", and .tmp/<step>-verify.log ends with "exit 0 in"
//   seconds <max> <step>…  the browser seconds of these reports together are at most <max>
//   shell <max kB>         apps/client/dist/bundle-report.json (after pnpm bundle:report)
//   lazy <page>…           builds apps/admin; "care-page:<page>" is in a chunk that index.html does not load at first
//   pictures <min> <max kB>  docs/pictures/TUI19 holds that many .jpg files and no more kB
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const [what, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`tui19-checks: ${message}`);
  process.exit(1);
};
const readOr = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : stop(`${file} is missing`));
const GREEN = /^Verify: exit 0(?: in \d+ s)?\s*$/m;
const LOADED = /^Verify: exit 1, time limits under load only: (\S.*)$/m;
const SECONDS = /^Browser seconds: (\d+(?:\.\d+)?)\s*$/m;

/** Stops unless `text` has a verify line; for the second form DECISIONS must name step and files. */
function verified(file, text, step) {
  if (GREEN.test(text)) return;
  const loaded = LOADED.exec(text);
  if (!loaded) {
    stop(`${file} has no line "Verify: exit 0" or "Verify: exit 1, time limits under load only: <files>"`);
  }
  const files = loaded[1].match(/[\w./-]+\.test\.tsx?/g) ?? [];
  if (files.length === 0) stop(`${file}: the verify line names no test file`);
  const lines = readOr('docs/DECISIONS.md').split('\n').filter((l) => l.includes(step));
  const missing = files.filter((f) => !lines.some((l) => l.includes(f)));
  if (missing.length > 0) stop(`docs/DECISIONS.md has no line of ${step} that names ${missing.join(', ')}`);
}

if (what === 'report') {
  const [step] = args;
  if (!step) stop('report needs a step id');
  const file = `autobuild/reports/${step}.md`;
  const text = readOr(file);
  verified(file, text, step);
  if (!SECONDS.test(text)) stop(`${file} has no line "Browser seconds: <n>"`);
  const review = `autobuild/reports/${step}.review.md`;
  if (existsSync(review)) {
    const body = readFileSync(review, 'utf8');
    const head = body.split('\n').find((l) => l.trim() !== '' && !l.startsWith('#')) ?? '';
    if (!head.trim().startsWith('No changes needed.')) verified(review, body, step);
  }
} else if (what === 'accepted') {
  const [step] = args;
  if (!step) stop('accepted needs a step id');
  if (!GREEN.test(readOr(`autobuild/reports/${step}.md`))) stop('the acceptance needs the line "Verify: exit 0"');
  const last = readOr(`.tmp/${step}-verify.log`).trimEnd().split('\n').at(-1);
  if (!/^exit 0 in \d+ s$/.test(last)) stop(`.tmp/${step}-verify.log ends with "${last}"`);
} else if (what === 'seconds') {
  const [max, ...steps] = args;
  if (!(Number(max) > 0) || steps.length === 0) stop('seconds needs a limit and step ids');
  const each = steps.map((s) => {
    const found = SECONDS.exec(readOr(`autobuild/reports/${s}.md`));
    return found ? Number(found[1]) : stop(`the report of ${s} has no line "Browser seconds: <n>"`);
  });
  const sum = each.reduce((a, b) => a + b, 0);
  console.log(`${steps.map((s, i) => `${s} ${each[i]} s`).join(', ')}: ${sum} s, at most ${max}`);
  if (sum > Number(max)) stop('the browser tests of this track take too long');
} else if (what === 'shell') {
  const max = Number(args[0]);
  if (!(max > 0)) stop('shell needs a limit in kB');
  const { shellKb } = JSON.parse(readOr('apps/client/dist/bundle-report.json'));
  console.log(`first load ${shellKb} kB, at most ${max}`);
  if (!(shellKb <= max)) stop('the first load of the client app is too large');
} else if (what === 'lazy') {
  if (args.length === 0) stop('lazy needs page names');
  const built = spawnSync('pnpm', ['--filter', '@erp/admin', 'build'], { encoding: 'utf8' });
  if (built.status !== 0) stop(`apps/admin does not build\n${built.stdout}${built.stderr}`);
  const dist = 'apps/admin/dist';
  const chunks = readdirSync(dist, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
  const text = new Map(chunks.map((f) => [f, readFileSync(join(dist, f), 'utf8')]));
  // The first load: what index.html names, and everything those files import statically.
  const first = new Set();
  const queue = [...readOr(`${dist}/index.html`).matchAll(/(?:src|href)="\/([^"]+\.js)"/g)].map((m) => m[1]);
  while (queue.length > 0) {
    const f = queue.pop();
    if (first.has(f) || !text.has(f)) continue;
    first.add(f);
    for (const m of text.get(f).matchAll(/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) {
      queue.push(posix.join(posix.dirname(f), m[1]));
    }
  }
  if (first.size === 0) stop(`${dist}/index.html loads no script`);
  for (const page of args) {
    const mark = new RegExp(`care-page:${page}(?![\\w-])`);
    const holders = chunks.filter((f) => mark.test(text.get(f)));
    if (holders.length === 0) stop(`no chunk of apps/admin holds care-page:${page}`);
    const early = holders.filter((f) => first.has(f));
    if (early.length > 0) stop(`${early.join(', ')} is in the first load and holds care-page:${page}`);
  }
  console.log(`${args.length} pages in chunks of their own; first load: ${first.size} files`);
} else if (what === 'pictures') {
  const [min, maxKb] = args.map(Number);
  if (!(min > 0) || !(maxKb > 0)) stop('pictures needs a least number and a limit in kB');
  const dir = 'docs/pictures/TUI19';
  if (!existsSync(dir)) stop(`${dir} is missing`);
  const files = readdirSync(dir).filter((f) => f.endsWith('.jpg'));
  const kb = Math.ceil(files.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0) / 1024);
  console.log(`${files.length} pictures, ${kb} kB`);
  if (files.length < min || kb > maxKb) stop(`needs at least ${min} pictures and at most ${maxKb} kB`);
} else {
  stop('usage: report <step> | accepted <step> | seconds <max> <step>… | shell <max kB> | lazy <page>… | pictures <min> <max kB>');
}
