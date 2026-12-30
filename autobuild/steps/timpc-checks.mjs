// Gate checks of track TIMPC. Read by builders, edited by nobody during the run.
// node autobuild/steps/timpc-checks.mjs <command>:
//   paths <regex>...             no changed file outside the step's paths
//   lines <n> <file>...          at most n lines added and n removed in each shared file
//   tests <files> <min> <text>.. the test files (comma between) pass, none skipped, and passed tests are named with each
//                                text, at the start of a title or after a space; 'text>=n' for n of them
//   static                       typecheck, lint and check side by side; fails when one fails, with the output of that one
//   red                          with INTAKE_SETUP_CASES=all every case fails, because the owner's valid call is not
//                                answered yet; a plain test passes; the switch is named in the mount file only
//   mounted <file>...            intake-setup.test.ts mounts these files of intake-setup-cases/ and filters nothing
//   cases <n>...                 without the switch the cases run and pass
//   owed                         autobuild/FABLE_OWED.md has the row of the review
//   report <id> <text>...        the step report holds each text
//   whole <id>                   the whole `pnpm verify` in GitHub's parts into /tmp/<id>-verify.log, which ends in `exit <n>`
//   verify <id>                  that log ends in `exit 0` and began after the last change of code, and the report says
//                                `Verify: exit 0`; of a review that changed code, what the reviewer ran and changed.
//                                With `Verify: github` in the report (board order 1031) the review's gate wants every job
//                                of ci.yml green on the commit of the build, or a local log that is green on the tree as it is
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const CASES = 'packages/server/test/isolation/intake-setup.test.ts';
const CASE_DIR = 'packages/server/test/isolation/intake-setup-cases';
const WORLD = 'packages/server/test/isolation/world.ts';
const SWITCH = 'INTAKE_SETUP_CASES';
/** What the whole verify proves; documents are proven by `check`. */
const PRODUCT = ['packages', 'apps', 'templates', 'tools'];
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
/** Every file the working tree adds, changes, moves or deletes against HEAD. */
const changed = () => {
  const z = (...a) => git(...a).split('\0').filter(Boolean);
  return [...z('diff', '--name-only', '--no-renames', '-z', 'HEAD'), ...z('ls-files', '--others', '--exclude-standard', '-z')];
};
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : (bad.push(`missing ${p}`), ''));
/** Runs test files and answers every test with its full name and status. */
const run = (files, env = {}) => {
  const out = join(root, '.tmp', `timpc-${process.pid}.json`);
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  if (!existsSync(out)) {
    bad.push(`vitest wrote no report: ${(r.stderr || r.stdout || '').slice(-1500)}`);
    return { status: r.status, files: [], all: [] };
  }
  const j = JSON.parse(readFileSync(out, 'utf8'));
  rmSync(out, { force: true });
  return { status: r.status, files: j.testResults, all: j.testResults.flatMap((f) => f.assertionResults) };
};
const CASE = /TIMPC case (\d+):/;
/** The jobs of .github/workflows/ci.yml that together are the whole verify and the browser suite. */
const JOBS = [
  'static',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`),
  ...[1, 2, 3].map((n) => `browser (${n})`),
  'second-factor',
  'verify',
  'e2e',
];
/** What of GitHub's run on this commit is missing or not green. */
const githubLacks = (sha) => {
  const r = spawnSync('gh', ['api', `repos/Abdes77/System_infra/commits/${sha}/check-runs?per_page=100&filter=latest`], { encoding: 'utf8' });
  if (r.status !== 0) return [`GitHub did not answer: ${(r.stderr || '').slice(0, 300)}`];
  const runs = JSON.parse(r.stdout).check_runs.filter((c) => c.app?.slug === 'github-actions');
  return JOBS.flatMap((name) => {
    const mine = runs.filter((c) => c.name === name);
    if (mine.length === 0) return [`${name}: no run`];
    return mine.filter((c) => c.conclusion !== 'success').map((c) => `${name}: ${c.conclusion ?? c.status}`);
  });
};
/** What a case says while its procedure does not exist (TIMPCS03): the call that must work was answered 404. */
const NOT_BUILT = /the owner's valid call[^\n]*\b(404|NOT_FOUND)\b/;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const logOf = (id) => `/tmp/${id}-verify.log`;
/** The part of a red log that says what failed, for the next builder. */
const failing = (text) => {
  const lines = text.split('\n');
  const named = lines.filter((l) => /^\s*(FAIL|×|✗)\s|AssertionError|error TS\d+|check failed|FAILED|Test timed out/.test(l));
  return [...new Set(named)].slice(0, 40).concat('--- the end of the log', lines.slice(-40)).join('\n');
};
/** All must pass, and none may be skipped. */
const green = ({ status, files, all }) => {
  for (const t of all) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
  for (const f of files) if (f.status !== 'passed') bad.push(`failed file: ${f.name}`);
  if (status !== 0 && bad.length === 0) bad.push(`vitest ended with ${status}`);
  return all.filter((t) => t.status === 'passed').map((t) => t.fullName);
};

if (cmd === 'paths') {
  // Of autobuild/ only what an agent or the gate itself writes; the plan, briefs and this file never.
  const allowed = [/^autobuild\/(reports|failed)\//, /^autobuild\/(state|kpi)\.json$/, /^docs\/DECISIONS\.md$/, ...args.map((a) => new RegExp(a))];
  for (const file of changed()) {
    if (!allowed.some((r) => r.test(file))) bad.push(`changed outside the step's paths: ${file}`);
  }
} else if (cmd === 'lines') {
  const [max, ...files] = args;
  for (const row of git('diff', '--numstat', 'HEAD', '--', ...files).split('\n').filter(Boolean)) {
    const [added, removed, file] = row.split('\t');
    if (Number(added) > Number(max) || Number(removed) > Number(max)) {
      bad.push(`${file} is shared with other tracks: ${added} lines added, ${removed} removed, at most ${max} each`);
    }
  }
} else if (cmd === 'tests') {
  const [files, min, ...want] = args;
  const list = files.split(',');
  for (const f of list) if (!existsSync(join(root, f))) bad.push(`missing ${f}`);
  const passed = bad.length ? [] : green(run(list));
  if (passed.length < Number(min)) bad.push(`${passed.length} tests passed, at least ${min} expected`);
  for (const w of want) {
    const [, text, n] = /^(.*?)(?:>=(\d+))?$/s.exec(w);
    const found = passed.filter((name) => new RegExp(`(^|\\s)${escaped(text)}`).test(name)).length;
    if (found < Number(n ?? 1)) bad.push(`${found} passed tests named "${text}", at least ${n ?? 1} expected`);
  }
  if (bad.length === 0) console.log(`${passed.length} tests passed`);
} else if (cmd === 'static') {
  // Once, before the three: `check` makes a scratch database on the same server.
  const db = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, encoding: 'utf8' });
  if (db.status !== 0) bad.push(`ensure.mjs: ${db.stderr || db.stdout}`);
  const one = (name) =>
    new Promise((done) => {
      const began = Date.now();
      const child = spawn('pnpm', [name], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => (out += text));
      child.on('error', (error) => done({ name, status: String(error), out, ms: Date.now() - began }));
      child.on('close', (status) => done({ name, status, out, ms: Date.now() - began }));
    });
  if (bad.length === 0) {
    for (const { name, status, out, ms } of await Promise.all(['typecheck', 'lint', 'check'].map(one))) {
      if (status === 0) console.log(`pnpm ${name}: exit 0 in ${Math.round(ms / 1000)} s`);
      else bad.push(`pnpm ${name}: exit ${status}\n${out.split('\n').slice(-120).join('\n')}`);
    }
  }
} else if (cmd === 'red') {
  const dir = join(root, CASE_DIR);
  const quiet = existsSync(dir) ? readdirSync(dir).map((f) => `${CASE_DIR}/${f}`) : [];
  if (quiet.length === 0) bad.push(`${CASE_DIR} holds no file`);
  for (const f of [...quiet, WORLD]) if (read(join(root, f)).includes(SWITCH)) bad.push(`${f} names ${SWITCH}: only ${CASES} and .env.example may`);
  const { all } = run([CASES], { INTAKE_SETUP_CASES: 'all' });
  const plain = all.filter((t) => !CASE.test(t.fullName));
  if (!plain.some((t) => t.status === 'passed')) bad.push('no plain test passed: the world is not set up');
  for (const t of plain) if (t.status !== 'passed') bad.push(`${t.status}, a plain test: ${t.fullName}`);
  for (const n of ['53', '54', '55', '56', '57', '58']) {
    if (!all.some((t) => CASE.exec(t.fullName)?.[1] === n)) bad.push(`no test of case ${n}`);
  }
  for (const t of all.filter((one) => CASE.test(one.fullName))) {
    if (t.status !== 'failed') bad.push(`${t.status}, not failed: ${t.fullName}`);
    else if (!NOT_BUILT.test(t.failureMessages.join('\n'))) {
      bad.push(`fails for another reason than "the owner's valid call was answered 404 NOT_FOUND": ${t.fullName}: ${t.failureMessages.join(' ').slice(0, 200)}`);
    }
  }
} else if (cmd === 'mounted') {
  const text = read(join(root, CASES)).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const built = /\bBUILT\b[^=]*=\s*\[([^\]]*)\]/.exec(text)?.[1] ?? '';
  for (const f of args) {
    const name = new RegExp(`import \\{ cases as (\\w+) \\} from '\\./intake-setup-cases/${f}\\.ts'`).exec(text)?.[1];
    if (!name) bad.push(`${CASES} does not import the cases of ./intake-setup-cases/${f}.ts`);
    else if (!new RegExp(`\\b${name}\\b`).test(built)) bad.push(`BUILT in ${CASES} lacks ${name}`);
  }
  if (/TIMPC case/.test(text)) bad.push(`${CASES} declares a case of its own: cases stand in ${CASE_DIR} only`);
  const cut = /\.(filter|skip|skipIf|runIf|only|todo|slice)\b/.exec(text);
  if (cut) bad.push(`${CASES} uses ${cut[0]}: it mounts whole files`);
} else if (cmd === 'cases') {
  const passed = green(run([CASES]));
  for (const n of args) if (!passed.some((name) => CASE.exec(name)?.[1] === n)) bad.push(`case ${n} did not run`);
} else if (cmd === 'owed') {
  if (!/^\|\s*TIMPC\s*\|\s*TIMPCS08/m.test(read(join(root, 'autobuild/FABLE_OWED.md')))) {
    bad.push('autobuild/FABLE_OWED.md has no row `| TIMPC | TIMPCS08 ...`');
  }
} else if (cmd === 'report') {
  const [id, ...want] = args;
  const text = read(join(root, 'autobuild/reports', `${id}.md`));
  for (const w of want) if (!text.includes(w)) bad.push(`the report of ${id} lacks "${w}"`);
} else if (cmd === 'whole') {
  // The parts of ci.yml, one after another: typecheck, lint and check side by side, then the tests in the same 8 shards. Of
  // these a red one is run once more when none of its failing files is of this track's ground (COORDINATION section 3, point 4);
  // the log names it either way, for the report.
  // `whole <id> resume` goes on after the last green part, as GitHub's "re-run failed jobs": only when nothing changed since.
  // `whole <id> resume <test folder>`: only test files of that folder changed, which nothing outside it uses (looked up by hand
  // and said in PLAN_REVIEW.md): static, all tests of the folder and every part not green yet run on the new files.
  const [id, resume, folder] = args;
  if (folder && !/^packages\/[\w-]+\/test$/.test(folder)) {
    console.error(`timpc-checks whole failed: ${folder} is no test folder of a package`);
    process.exit(1);
  }
  const outside = folder ? [...PRODUCT, `:(exclude)${folder}`] : PRODUCT;
  const old = resume === 'resume' ? read(logOf(id)) : '';
  const began = old ? Date.parse(/^start (\S+)$/m.exec(old)?.[1] ?? '') : Date.now();
  if (old) {
    const later = changed().filter((f) => PRODUCT.includes(f.split('/')[0]) && !(folder && f.startsWith(`${folder}/`)) && (!existsSync(join(root, f)) || statSync(join(root, f)).mtimeMs > began));
    const at = Number(git('log', '--first-parent', '-1', '--format=%ct', '--', ...outside).trim()) * 1000;
    if (!(began > 0) || later.length > 0 || at > began) {
      console.error(`timpc-checks whole failed: the code changed since ${logOf(id)} began (${later.join(', ') || 'a commit'}): run it anew`);
      process.exit(1);
    }
  }
  const greenBefore = (part) => old.split('\n').some((l) => l === `part ${part}: exit 0` || l === `part ${part}, run again once: exit 0`);
  const againBefore = (part) => old.includes(`part ${part}, run again once:`);
  const fd = openSync(logOf(id), old ? 'a' : 'w');
  const say = (text) => writeSync(fd, `${text}\n`);
  say(old ? `resumed ${new Date().toISOString()}` : `start ${new Date(began).toISOString()}`);
  const report = join(root, '.tmp', 'verify', 'vitest.json');
  const own = new Set(git('diff', '--name-only', 'origin/main...HEAD').split('\n').concat(changed()));
  const ours = (file) => own.has(file) || /^packages\/(db|intake|api-contract)\/|^packages\/server\/test\/(intake|isolation)/.test(file);
  let exit = 0;
  if (folder || !greenBefore('static')) {
    exit = spawnSync(process.execPath, [import.meta.filename, 'static'], { cwd: root, stdio: ['ignore', fd, fd] }).status ?? 1;
    say(`part static: exit ${exit}`);
  }
  if (folder && exit === 0) {
    exit = spawnSync('pnpm', ['exec', 'vitest', 'run', `${folder}/`], { cwd: root, stdio: ['ignore', fd, fd] }).status ?? 1;
    say(`part tests of ${folder}: exit ${exit}`);
  }
  for (let n = 1; n <= 8 && exit === 0; n += 1) {
    if (greenBefore(`tests (${n})`)) continue;
    const part = () => spawnSync('node', ['tools/verify.mjs', '--only', 'test', '--shard', `${n}/8`], { cwd: root, stdio: ['ignore', fd, fd] }).status ?? 1;
    // A part that was red before the resume has had its first run.
    const red = () => JSON.parse(readFileSync(report, 'utf8')).testResults.filter((f) => f.status !== 'passed').map((f) => f.name.replace(`${root}/`, ''));
    let failed = /^RED: (.*)$/gm;
    failed = !folder && old.includes(`part tests (${n}): exit 1`) ? [...old.matchAll(failed)].at(-1)[1].split(', ') : null;
    if (failed === null) {
      exit = part();
      say(`part tests (${n}): exit ${exit}`);
      if (exit === 0) continue;
      failed = existsSync(report) ? red() : [];
      say(`RED: ${failed.join(', ')}`);
    }
    if (failed.length === 0 || failed.some(ours) || (!folder && againBefore(`tests (${n})`))) {
      exit = 1;
      continue;
    }
    exit = part();
    say(`part tests (${n}), run again once: exit ${exit}`);
  }
  say(`\nseconds ${Math.round((Date.now() - began) / 1000)}\nexit ${exit}`);
  closeSync(fd);
  if (exit !== 0) bad.push(`the whole verify ended with ${exit}: ${logOf(id)}`);
} else if (cmd === 'verify') {
  const [id] = args;
  const has = (text, line) => text.split('\n').some((l) => l.trim() === line);
  const report = read(join(root, 'autobuild/reports', `${id}.md`));
  const onGithub = has(report, 'Verify: github');
  const log = onGithub ? (existsSync(logOf(id)) ? readFileSync(logOf(id), 'utf8') : '') : read(logOf(id));
  const last = log.trimEnd().split('\n').at(-1);
  const start = Date.parse(/^start (\S+)$/m.exec(log)?.[1] ?? '');
  if (!onGithub) {
    if (log && !/^exit \d+$/.test(last)) bad.push(`${logOf(id)} has no last line "exit <n>": the run has not ended, or was killed`);
    else if (log && last !== 'exit 0') bad.push(`the whole verify ended with "${last}":\n${failing(log)}`);
    if (log && Number.isNaN(start)) bad.push(`${logOf(id)} has no line "start <time>": start the run with "timpc-checks.mjs whole ${id}"`);
  }

  const state = join(root, 'autobuild/state.json');
  const now = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')).current : null;
  // The builder's work is committed before the review, so what the working tree changes then is the reviewer's.
  const inReview = now?.id === id && now.phase === 'review';
  const files = changed().filter((f) => !f.startsWith('autobuild/'));
  if (!inReview && onGithub) {
    console.log('the whole run is made on GitHub, on the commit of this gate; the gate of the review reads it');
  } else if (!inReview) {
    const FULL = 'Verify: exit 0';
    if (!has(report, FULL)) bad.push(`the report of ${id} lacks the line: ${FULL}`);
    for (const f of files.filter((one) => PRODUCT.includes(one.split('/')[0]))) {
      const path = join(root, f);
      if (existsSync(path) && statSync(path).mtimeMs > start) bad.push(`${f} changed after the whole verify began: run it again`);
    }
    // Of earlier steps too, with what their reviewers changed after the run of that step.
    const at = Number(git('log', '--first-parent', '-1', '--format=%ct', '--', ...PRODUCT).trim()) * 1000;
    if (at > start) bad.push('a commit changed code after the whole verify began: run it again');
  }
  if (inReview && onGithub) {
    // The head that was run may hold a merge of main on top of the build.
    const head = git('rev-parse', 'HEAD').trim();
    execFileSync('git', ['merge-base', '--is-ancestor', now.built, head], { cwd: root });
    const onHead = head === now.built ? ['the same commit'] : githubLacks(head);
    const lacks = onHead.length === 0 ? [] : githubLacks(now.built);
    // Or a local whole run that began after the commit and after everything changed since.
    const since = Math.max(
      Number(git('log', '-1', '--format=%ct', now.built).trim()) * 1000,
      ...files.filter((f) => existsSync(join(root, f))).map((f) => statSync(join(root, f)).mtimeMs),
    );
    const local = last === 'exit 0' && start > since;
    if (lacks.length > 0 && !local) bad.push(`no green whole run of ${now.built}: ${lacks.join('; ')}; and no green local run after it`);
    else console.log(local ? 'the local whole run is green' : `GitHub's run is green on ${now.built}`);
  }
  if (inReview && files.length > 0) {
    const review = read(join(root, 'autobuild/reports', `${id}.review.md`));
    const code = files.filter((f) => !f.startsWith('docs/'));
    const line = code.length > 0 ? 'Verify: tests of the changed parts, typecheck, lint, check exit 0' : 'Verify: documents only, check exit 0';
    if (!has(review, line)) bad.push(`the review of ${id} changed ${(code[0] ?? files[0])} and lacks the line: ${line}`);
    // Nobody ran the whole verify over these: said in the review, and proven by the whole run of the next step.
    if (code.length > 0) {
      const named = /^Changed after the whole run:([\s\S]*)/m.exec(review)?.[1] ?? '';
      for (const f of code) if (!named.includes(f)) bad.push(`the review does not name ${f} under "Changed after the whole run:"`);
      console.log(`changed by the reviewer after the whole verify, which the next step's run covers: ${code.join(', ')}`);
    }
  }
} else {
  bad.push(`unknown command "${cmd ?? ''}"`);
}

if (bad.length) {
  console.error(`timpc-checks ${cmd} failed:\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`timpc-checks ${cmd} ok`);
