#!/usr/bin/env node
// Checks of the gates of track TUI19 (autobuild/plan.json). Plain Node, no dependency.
//   start <step> [review]      prints the shell command that runs the full verify once, with its log and test record
//   report <step> [--if-code]  the one "Verify:" line of the report agrees with .tmp/<step>-verify.log and the test record
//                              .tmp/<step>-vitest.json. Two forms: "Verify: exit 0" and "Verify: exit 1, time limits under
//                              load only: <path>, <path>": then every failed case is a time limit of the test runner, the
//                              paths are exactly the failed files, and docs/DECISIONS.md has for each a line with the step,
//                              the path and "3 of 3 alone" or "known cause: ...". A failed assertion never passes.
//                              With a review report: the reviewer's lines too (reviewed()). --if-code: a step that changed
//                              nothing under apps, packages and tools may write "Verify: not run, no code changed"
//   seconds <max> <json> [spec file...]  the durations of all tests of a Playwright record, or of the tests of these files;
//                              each file has one at least, and none failed or was skipped
//   scans <json> <name>...     the record holds a passed test.step "scan: <name>" for each name
//   pictures <max kB> <name>.. docs/pictures/TUI19/<name>-desktop.jpg (1600 px) and -phone.jpg (390 px) for each name
//   shell <step> <more kB>     first load of apps/client now and at the commit the step began from; ceiling 350 kB
//   lazy <mark>...             "care-page:<mark>" (or a mark with its own "x:") is in a chunk of apps/admin outside the first load
//   views <dir>...             *-view.tsx files get data by props: no api, router, query or oRPC import, by any way
//   catalog                    gzip size of en.json now and where the branch left origin/main
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const [what, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`tui19-checks: ${message}`);
  process.exit(1);
};
const readOr = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : stop(`${file} is missing`));
const jsonOf = (file) => {
  try {
    return JSON.parse(readOr(file));
  } catch (error) {
    return stop(`${file} does not parse: ${error.message}`);
  }
};
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const kb = (bytes) => Math.round(bytes / 10) / 100;

// ---------- the verify line ----------

const TIME_LIMIT = /^(?:(?:Test|Hook)?(?:Timeout)?Error: )?(?:Test|Hook) timed out in \d+ms/;
const SECOND_FORM = /^Verify: exit 1, /m;
const NOT_RUN = 'Verify: not run, no code changed';
const LOG_READ = /^Log read: no red case is an assertion\.?\s*$/m;
const CODE = ['.', ':!autobuild', ':!docs', ':!*.md', ':!tools/accept'];

/** Changed and new code files that are not committed yet: in a review, what the reviewer changed. */
const dirty = () =>
  git('status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--', ...CODE)
    .split('\0')
    .filter(Boolean)
    .map((l) => l.slice(3));

const inCode = (f) => /^(apps|packages|tools)\//.test(f);

/** The commit the step began from: the run's state knows it, else the last commit before the step's own. */
function baseOf(step) {
  const state = existsSync('autobuild/state.json') ? jsonOf('autobuild/state.json') : {};
  if (state.current?.id === step && state.current.base) return state.current.base;
  let ref = 'HEAD';
  while (git('log', '-1', '--format=%s', ref).startsWith(`${step}:`)) ref += '^';
  return git('rev-parse', ref).trim();
}

/** The full run of `name` (.tmp/<name>-verify.log and -vitest.json), as `{ code, seconds, failed }`. */
function runOf(name) {
  const file = `.tmp/${name}-verify.log`;
  const log = readOr(file);
  const start = /^start (\d+)$/m.exec(log);
  const end = /^exit (\d+) in (\d+) s$/.exec(log.trimEnd().split('\n').at(-1));
  if (!start || !end) stop(`${file} is not a whole run: it needs "start <time>" first and "exit <n> in <n> s" last`);
  for (const f of dirty()) {
    if (existsSync(f) && statSync(f).mtimeMs > (Number(start[1]) + 1) * 1000) {
      stop(`${f} was changed after ${file} began: run the full verify again`);
    }
  }
  const record = `.tmp/${name}-vitest.json`;
  const r = jsonOf(record);
  if (!(r.startTime >= Number(start[1]) * 1000) || !(r.numTotalTests > 0)) stop(`${record} is not the record of that run`);
  const failed = new Map(); // file -> messages of its failed cases, or of the file when no case failed
  for (const t of r.testResults) {
    const cases = t.assertionResults.filter((a) => a.status === 'failed');
    if (t.status !== 'failed' && cases.length === 0) continue;
    const messages = cases.flatMap((a) => (a.failureMessages.length > 0 ? a.failureMessages : ['no message']));
    failed.set(relative(process.cwd(), t.name), messages.length > 0 ? messages : [t.message || 'no message']);
  }
  const code = Number(end[1]);
  if (code === 0 && (r.success !== true || failed.size > 0)) stop(`${record} has a failure although the log says exit 0`);
  if (code !== 0) {
    if (!/^verify: failed in [\d.]+ s at "pnpm test"$/m.test(log)) stop(`${file}: something else than the tests failed`);
    if (/⎯ Unhandled (?:Errors?|Rejection)/.test(log)) stop(`${file} has an unhandled error: that is no time limit`);
    if (failed.size === 0) stop(`${file} says exit ${code}, but ${record} names no failed case`);
    for (const [f, messages] of failed) {
      const other = messages.find((m) => !TIME_LIMIT.test(m.replaceAll(/\u001b\[[\d;]*m/g, '')));
      if (other) stop(`${f}: "${other.split('\n')[0].slice(0, 160)}" is no time limit of the test runner`);
    }
  }
  return { code, seconds: end[2], failed: [...failed.keys()].sort() };
}

/** Holds the one verify line of `text` against the run `name`. Answers whether it is the second form. */
function verified(file, text, name, step) {
  const lines = text.split('\n').filter((l) => /^\W*Verify\b/i.test(l));
  if (lines.length !== 1) stop(`${file} needs exactly one line that begins with "Verify:", it has ${lines.length}`);
  const run = runOf(name);
  const line = lines[0].trimEnd();
  if (run.code === 0) {
    if (line === 'Verify: exit 0' || line === `Verify: exit 0 in ${run.seconds} s`) return false;
    stop(`${file}: "${line}" does not agree with the log: exit 0 in ${run.seconds} s`);
  }
  const named = /^Verify: exit 1, time limits under load only: (\S+(?:, \S+)*)$/.exec(line)?.[1].split(', ').sort();
  if (!named) stop(`${file}: the log says exit ${run.code}, so the line is "Verify: exit 1, time limits under load only: <path>, <path>" and nothing after it`);
  if (named.join() !== run.failed.join()) stop(`${file} names ${named.join(', ')}; the red files are ${run.failed.join(', ')}`);
  const decisions = readOr('docs/DECISIONS.md').split('\n').filter((l) => l.includes(step));
  for (const f of named) {
    if (!existsSync(f)) stop(`${f} does not exist`);
    const proven = decisions.some(
      (l) => l.split(/[\s`,;()]+/).some((w) => w.replace(/[.:]$/, '') === f) && /\b3 of 3 alone\b|\bknown cause: \S/.test(l),
    );
    if (!proven) stop(`docs/DECISIONS.md has no line with ${step}, ${f} and "3 of 3 alone" or "known cause: ..."`);
  }
  return true;
}

/** The reviewer's lines: the log was read when the build had the second form; a new full run after a change. */
function reviewed(step, second, ifCode) {
  const file = `autobuild/reports/${step}.review.md`;
  const text = readFileSync(file, 'utf8');
  if (second && !LOG_READ.test(text)) stop(`${file} needs the line "Log read: no red case is an assertion"`);
  const counts = ifCode ? dirty().filter(inCode) : dirty();
  if (counts.length > 0) verified(file, text, `${step}-review`, step);
}

/** Verifies the build's own line; in a review the changed files are the reviewer's, not the build's. */
function report(step, ifCode) {
  if (!step) stop('report needs a step id');
  const file = `autobuild/reports/${step}.md`;
  const text = readOr(file);
  const inReview = existsSync(`autobuild/reports/${step}.review.md`);
  let second = false;
  if (ifCode && text.split('\n').some((l) => l.trimEnd() === NOT_RUN)) {
    const changed = git('diff', '--name-only', baseOf(step), 'HEAD', '--', 'apps', 'packages', 'tools', ...CODE.slice(1))
      .split('\n')
      .filter(Boolean);
    const now = inReview ? [] : dirty().filter(inCode);
    if (changed.length + now.length > 0) stop(`${file} says no code changed, but ${[...changed, ...now][0]} did`);
  } else if (inReview && dirty().length > 0) {
    // The reviewer's new run covers the build's too; the build's line was proven at its own gate.
    second = SECOND_FORM.test(text);
  } else second = verified(file, text, step, step);
  if (inReview) reviewed(step, second, ifCode);
}

// ---------- browser records ----------

function resultsOf(file, only = [], lenient = false) {
  const all = [];
  const files = new Set();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      if (only.length > 0 && !only.some((f) => f.endsWith(`/${spec.file}`))) continue;
      files.add(spec.file);
      for (const t of spec.tests) all.push(...t.results.map((r) => ({ title: spec.title, ...r })));
    }
    for (const s of suite.suites ?? []) walk(s);
  };
  const record = jsonOf(file);
  for (const s of record.suites ?? []) walk(s);
  if (all.length === 0 || (record.errors ?? []).length > 0) stop(`${file} holds no test, or an error outside the tests`);
  const none = only.find((f) => ![...files].some((x) => f.endsWith(`/${x}`)));
  if (none) stop(`${file} holds no test of ${none}`);
  const bad = all.find((r) => r.status !== 'passed');
  if (bad && !lenient) stop(`${file}: "${bad.title}" is ${bad.status}`);
  return all.filter((r) => r.status === 'passed');
}

// ---------- pictures ----------

/** The pixel width in the frame header of a JPEG, or null. */
function jpegWidth(b) {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) return b.readUInt16BE(i + 7);
  }
  return null;
}

// ---------- bundles ----------

function sh(command, options = {}) {
  const r = spawnSync('bash', ['-c', command], { encoding: 'utf8', maxBuffer: 1 << 28, ...options });
  if (r.status !== 0) stop(`${command} failed\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
}
const shellKb = (root) => jsonOf(join(root, 'apps/client/dist/bundle-report.json')).shellKb;

if (what === 'start') {
  const [step, review] = args;
  if (!step || (review && review !== 'review')) stop('start needs a step id, and "review" for a reviewer');
  const n = `.tmp/${step}${review ? '-review' : ''}`;
  console.log(
    `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f ${n}-verify.log ${n}-vitest.json && setsid nohup bash -c 's=$(date +%s); echo "start $s" > ${n}-verify.log; pnpm verify >> ${n}-verify.log 2>&1; c=$?; cp .tmp/verify/vitest.json ${n}-vitest.json; echo "exit $c in $(( $(date +%s) - s )) s" >> ${n}-verify.log' >/dev/null 2>&1 &`,
  );
} else if (what === 'report') {
  report(args[0], args[1] === '--if-code');
} else if (what === 'seconds') {
  const [max, file, ...only] = args;
  if (!(Number(max) > 0) || !file) stop('seconds needs a limit and a record');
  const all = resultsOf(file, only);
  for (const r of all) console.log(`${(r.duration / 1000).toFixed(1)} s  ${r.title}`);
  const sum = Math.ceil(all.reduce((ms, r) => ms + r.duration, 0) / 100) / 10;
  console.log(`Browser seconds: ${sum} (at most ${max})`);
  if (sum > Number(max)) stop('the browser tests take too long');
} else if (what === 'scans') {
  const [file, ...names] = args;
  if (names.length === 0) stop('scans needs a record and names');
  const done = new Set();
  const walk = (s) => {
    if (!s.error) done.add(s.title);
    for (const x of s.steps ?? []) walk(x);
  };
  for (const r of resultsOf(file, [], true)) for (const s of r.steps ?? []) walk(s);
  const missing = names.filter((n) => !done.has(`scan: ${n}`));
  if (missing.length > 0) stop(`not scanned: ${missing.join(', ')}`);
  console.log(`${names.length} states scanned`);
} else if (what === 'pictures') {
  const [maxKb, ...names] = args;
  if (!(Number(maxKb) > 0) || names.length === 0) stop('pictures needs a limit in kB and names');
  const seen = new Map();
  let bytes = 0;
  for (const name of names) {
    for (const [form, width] of [['desktop', 1600], ['phone', 390]]) {
      const file = `docs/pictures/TUI19/${name}-${form}.jpg`;
      if (!existsSync(file)) stop(`${file} is missing`);
      const b = readFileSync(file);
      if (jpegWidth(b) !== width) stop(`${file} is no JPEG of ${width} px (${jpegWidth(b)})`);
      const hash = createHash('sha256').update(b).digest('hex');
      if (seen.has(hash)) stop(`${file} is the same picture as ${seen.get(hash)}`);
      seen.set(hash, file);
      bytes += b.length;
    }
  }
  console.log(`${seen.size} pictures, ${kb(bytes)} kB`);
  if (bytes > Number(maxKb) * 1000) stop(`the pictures are larger than ${maxKb} kB`);
} else if (what === 'shell') {
  const [step, more] = args;
  if (!(Number(more) >= 0)) stop('shell needs a step id and the kB it may add');
  const base = baseOf(step);
  const dir = `.tmp/${step}-before`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  sh(`git archive ${base} | tar -x -C ${dir}`);
  sh('pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm bundle:report', { cwd: dir });
  const before = shellKb(dir);
  rmSync(dir, { recursive: true, force: true });
  sh('pnpm bundle:report');
  const now = shellKb('.');
  console.log(`first load ${before} kB at ${base.slice(0, 9)}, ${now} kB now, at most ${more} kB more and 350 kB`);
  if (!(now <= before + Number(more)) || !(now <= 350)) stop('the first load of the client app is too large');
} else if (what === 'lazy') {
  if (args.length === 0) stop('lazy needs marks');
  sh('pnpm --filter @erp/admin build');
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
    for (const m of text.get(f).matchAll(/(?:\bfrom|\bimport)\s*["'`](\.{1,2}\/[^"'`]+\.js)["'`]/g)) {
      queue.push(posix.join(posix.dirname(f), m[1]));
    }
  }
  if (first.size === 0) stop(`${dist}/index.html loads no script`);
  for (const mark of args.map((a) => (a.includes(':') ? a : `care-page:${a}`))) {
    const holders = chunks.filter((f) => new RegExp(`${mark}(?![\\w-])`).test(text.get(f)));
    if (holders.length === 0) stop(`no chunk of apps/admin holds ${mark}`);
    const early = holders.filter((f) => first.has(f));
    if (early.length > 0) stop(`${early.join(', ')} is in the first load and holds ${mark}`);
  }
  const gz = [...first].reduce((sum, f) => sum + gzipSync(text.get(f), { level: 9 }).length, 0);
  console.log(`${args.length} marks outside the first load; first load of the console: ${first.size} files, ${kb(gz)} kB gzip`);
} else if (what === 'views') {
  if (args.length === 0) stop('views needs folders');
  const BANNED = /^(@tanstack\/|@orpc\/|@erp\/api-contract-admin$|@erp\/server)/;
  const API = resolve('apps/admin/src/api');
  const seen = new Set();
  const check = (file, from) => {
    if (seen.has(file) || /\/views\/page-parts\.tsx$/.test(file)) return;
    seen.add(file);
    // Type-only imports are erased. Comments go, so that a word in one is no import.
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of text.matchAll(/(?:^|[;\n])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1] ?? m[2];
      const at = `${relative('.', file)}${from ? ` (by ${from})` : ''}`;
      if (BANNED.test(spec)) stop(`${at} imports ${spec}: a view gets data, callbacks and link targets by props`);
      if (!spec.startsWith('.')) continue;
      const path = resolve(dirname(file), spec).replace(/\.tsx?$/, '');
      if (path === API) stop(`${at} imports the staff API`);
      const target = [`${path}.tsx`, `${path}.ts`, `${path}/index.tsx`, `${path}/index.ts`].find((p) => existsSync(p));
      if (target) check(target, from ?? relative('.', file));
    }
  };
  let views = 0;
  for (const dir of args) {
    const found = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('-view.tsx'));
    if (found.length === 0) stop(`${dir} has no *-view.tsx`);
    views += found.length;
    for (const f of found) check(resolve(dir, f));
  }
  console.log(`${views} views get everything by props`);
} else if (what === 'catalog') {
  const file = 'packages/i18n/locales/en.json';
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  const before = gzipSync(git('show', `${base}:${file}`), { level: 9 }).length;
  const now = gzipSync(readOr(file), { level: 9 }).length;
  console.log(`Catalog growth: ${kb(before)} kB to ${kb(now)} kB gzip, ${kb(now - before)} kB more (every customer loads it)`);
} else {
  stop('usage: start | report | seconds | scans | pictures | shell | lazy | views | catalog (see the head of this file)');
}
