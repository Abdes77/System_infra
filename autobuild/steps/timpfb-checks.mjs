// Gate checks of track TIMPFB, written by the planning agent (form: autobuild/archive/T11E/steps/
// t11e-checks.mjs). Builders do not edit files under autobuild/ except their report, so these
// checks are fixed for the whole run. Each subcommand exits 1 with one line per problem.
//
//   scope                    only the track's own files changed since the merge base with
//                            origin/main; shared documents, the isolation world and its id types only
//                            gained lines; a shared list at most one line
//   frozen                   the isolation test, the world and the isolation inputs are as the newest
//                            commit of TIMPFBS02 left them (main merged since does not count)
//   report <id> <label>...   autobuild/reports/<id>.md has each label at the start of a line (leading
//                            #, *, -, > and spaces, and any * or backtick, do not count)
//   verified <id>            that report has the line `Verify: exit 0`, and .tmp/verify-<id>.log is a
//                            whole run (`start <epoch seconds>` first, `exit 0` last) that began after
//                            the last change of every file the track changed under packages/
//   cases red <label>...     every case of the isolation file is collected and none is skipped; every
//                            case of these labels fails, and only because the part is not built;
//                            every other case passes
//   cases green <label>...   the cases of these labels exist and all pass (others are not judged)
//   cases green all          every label of the track exists and the whole file passes
//   neighbours               the whole isolation folder without the track's own file, and the folders
//                            ai-eval and branding, which stand on the same worlds (vitest's --exclude
//                            does not reach this repository's projects, so the files are listed)
//   tests <file>... [title=<prefix>]...
//                            each test file has tests, all pass, none is skipped or todo; each prefix
//                            starts the title of at least one of them
//   built                    no contract stub of TIMPFBS02 is left
//   docs                     the documents of TIMPFBS08 name what was built
//   kpi-log                  docs/KPI_LOG.md has a row of step TIMPFBS08 for each KPI of the track
//   kpi                      reads the merged report of the two halves (.tmp/verify/vitest.json) and
//                            writes the readings KTIMPFB1 and KTIMPFB2 into autobuild/kpi.json
//   together [<command>]...  typecheck, lint and check in turn in one lane, the commands in turn in
//                            the other; every command runs to its end, each failure is shown
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const SRC = 'packages/server/src/kept-files';
const CASES = 'packages/server/test/isolation/kept-files.test.ts';
const LABELS = ['59', '60', '61a', '61b', '62', '63', '75', '76', '77a', '77b', '78', '79', '80'];
const TESTS = 'packages/server/test/kept-files';
const CUT = ['keepBytes', 'scanKept', 'dropKept', 'releaseForAttach', 'takeBack'];
const FROZEN = [
  CASES,
  'packages/server/test/isolation/world.ts',
  'packages/server/test/isolation-inputs',
];
const NOT_BUILT = 'kept-files: not built';
const read = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : null);

function done(label) {
  if (bad.length > 0) {
    console.error(`${label}: ${bad.length} problem(s)\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${label}: ok`);
  process.exit(0);
}

function git(...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    bad.push(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
    done(cmd);
  }
  return r.stdout.split('\n').filter(Boolean);
}

/** A line without its markdown dress: `- **Verify:** exit 0` reads `Verify: exit 0`. */
const plain = (line) => line.replace(/[*`]/g, '').replace(/^[\s#>-]+/, '');
const reportLines = (id) => (read(`autobuild/reports/${id}.md`) ?? '').split('\n').map(plain);

/** What the track changed under `path` since the merge base, committed or not. */
function changedUnder(path) {
  const [base] = git('merge-base', 'origin/main', 'HEAD');
  return [
    ...new Set([
      ...git('diff', '--no-renames', '--name-only', base, '--', path),
      ...git('diff', '--no-renames', '--name-only', 'HEAD', '--', path),
      ...git('ls-files', '--others', '--exclude-standard', '--', path),
    ]),
  ];
}

/** `commit` with the `main` merged into this branch since (as t11e-checks.mjs does it). */
function withMain(commit) {
  const [main] = git('merge-base', 'origin/main', 'HEAD');
  const has = spawnSync('git', ['merge-base', '--is-ancestor', main, commit], { cwd: root });
  if (has.status === 0) return commit;
  return git('merge-tree', '--write-tree', '-X', 'ours', commit, main)[0];
}

/** The tests of a run, by file. */
function vitest(files) {
  const out = `.tmp/timpfb-${process.pid}.json`;
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const r = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`],
    {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, ERP_CONTRACT: '1' },
    },
  );
  const text = read(out);
  rmSync(join(root, out), { force: true });
  if (text === null) {
    bad.push(`vitest wrote no report (exit ${r.status})`);
    done(cmd);
  }
  return JSON.parse(text).testResults.map((f) => ({
    file: isAbsolute(f.name) ? relative(root, f.name) : f.name,
    failed: f.status === 'failed',
    message: f.message ?? '',
    tests: f.assertionResults ?? [],
  }));
}

if (cmd === 'scope') {
  const [base] = git('merge-base', 'origin/main', 'HEAD');
  const own = [
    /^packages\/server\/src\/kept-files\/[a-z-]+\.ts$/,
    /^packages\/server\/test\/kept-files\/[a-z-]+(?:\.test)?\.ts$/,
    /^packages\/server\/test\/isolation\/kept-files\.test\.ts$/,
    /^autobuild\//,
    /^docs\/acceptance\//,
    /^docs\/design\/part-40/,
  ];
  // Added lines only.
  const added = [
    'packages/server/test/isolation-inputs/types.ts',
    'packages/server/test/isolation/world.ts',
  ];
  const oneLine = ['.dependency-cruiser.cjs', 'tools/checks/layout.mjs'];
  const untracked = git('ls-files', '--others', '--exclude-standard').map((p) => [0, 0, p]);
  const changed = git('diff', '--no-renames', '--numstat', base).map((l) => l.split('\t'));
  for (const [plus, minus, path] of [...changed, ...untracked]) {
    if (own.some((re) => re.test(path))) continue;
    if (added.includes(path) || /^docs\/[A-Za-z_/]+\.md$/.test(path)) {
      if (/^docs\/contracts\//.test(path)) bad.push(`${path}: a frozen contract changed`);
      if (Number(minus) > 0) bad.push(`${path}: ${minus} line(s) removed or changed, only added lines are allowed`);
    } else if (oneLine.includes(path)) {
      if (Number(plus) > 1 || Number(minus) > 0) bad.push(`${path}: more than one added line`);
    } else bad.push(`${path}: not a file of this track`);
  }
  done('scope');
} else if (cmd === 'frozen') {
  // The newest of: TIMPFBS02's last commit, and a merge of main by the orchestrator (a step is
  // never a merge commit). Such a merge may settle a conflict in these files that git cannot.
  const [commit] = git(
    'log',
    '-1',
    '--first-parent',
    '--format=%H',
    '--extended-regexp',
    "--grep=^TIMPFBS02[a-z]*: |^Merge remote-tracking branch 'origin/main' into claude/final-build-timpfb$",
  );
  if (!commit) bad.push('no commit of TIMPFBS02');
  else {
    const changed = git('diff', '--no-renames', '--name-only', withMain(commit), '--', ...FROZEN);
    const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...FROZEN);
    for (const f of [...changed, ...untracked]) {
      bad.push(`${f}: changed after TIMPFBS02 or the last merge of main (${commit.slice(0, 8)}) left it`);
    }
  }
  done('frozen');
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const lines = reportLines(id);
  for (const label of labels) {
    if (!lines.some((l) => l.startsWith(label))) {
      bad.push(`autobuild/reports/${id}.md has no line that starts with "${label}"`);
    }
  }
  done('report');
} else if (cmd === 'verified') {
  const [id] = rest;
  if (!reportLines(id).some((l) => /^Verify: exit 0(?![0-9])/.test(l))) {
    bad.push(`autobuild/reports/${id}.md has no line "Verify: exit 0" from a full pnpm verify`);
  }
  const path = `.tmp/verify-${id}.log`;
  const log = (read(path) ?? '').trim().split('\n');
  const start = Number(/^start (\d{10})$/.exec(log[0])?.[1] ?? Number.NaN);
  if (Number.isNaN(start)) bad.push(`${path}: missing, or its first line is not "start <epoch seconds>"`);
  else {
    if (log.at(-1) !== 'exit 0') bad.push(`${path}: its last line is "${log.at(-1)}", not "exit 0"`);
    for (const f of changedUnder('packages')) {
      // A deleted file shows in the time of the nearest folder that is left.
      let at = join(root, f);
      while (!existsSync(at)) at = dirname(at);
      if (Math.floor(statSync(at).mtimeMs / 1000) > start) {
        bad.push(`${path}: ${f} changed after that run began; run the full verify again`);
      }
    }
  }
  done('verified');
} else if (cmd === 'cases') {
  const [colour, ...asked] = rest;
  const [file] = vitest([CASES]);
  if (!file || file.tests.length === 0) {
    bad.push(`${CASES} collected no test: ${file?.message.slice(0, 600) ?? ''}`);
    done('cases');
  }
  const labelOf = (t) => /^case (\d+[ab]?):/.exec(t.title)?.[1] ?? null;
  const all = asked[0] === 'all';
  const expected = colour === 'red' || all ? LABELS : asked;
  for (const label of expected) {
    if (!LABELS.includes(label)) bad.push(`unknown label ${label}`);
    if (!file.tests.some((t) => labelOf(t) === label)) bad.push(`no test titled "case ${label}: …"`);
  }
  if ((colour === 'red' || all) && !file.tests.some((t) => t.title.startsWith('importers:'))) {
    bad.push('no test titled "importers: …"');
  }
  for (const t of file.tests) {
    const label = labelOf(t);
    const at = `"${t.title}"`;
    const why = (t.failureMessages ?? []).join('\n');
    if (colour === 'red') {
      if (t.status !== 'passed' && t.status !== 'failed') bad.push(`${at} is ${t.status}`);
      else if (asked.includes(label)) {
        if (t.status === 'passed') bad.push(`${at} passes although its part is not built`);
        else if (!why.includes(NOT_BUILT)) bad.push(`${at} fails for another reason: ${why.slice(0, 300)}`);
      } else if (t.status === 'failed') bad.push(`${at} fails: ${why.slice(0, 300)}`);
    } else if ((all || asked.includes(label)) && t.status !== 'passed') {
      bad.push(`${at} is ${t.status}: ${why.slice(0, 300)}`);
    }
  }
  if (all && file.failed) bad.push(`${CASES} failed as a file: ${file.message.slice(0, 300)}`);
  done(`cases ${rest.join(' ')} (${file.tests.length} tests)`);
} else if (cmd === 'neighbours') {
  const folder = 'packages/server/test/isolation';
  const files = readdirSync(join(root, folder))
    .filter((f) => f.endsWith('.test.ts') && `${folder}/${f}` !== CASES)
    .map((f) => `${folder}/${f}`);
  if (files.length < 40) bad.push(`only ${files.length} test files in ${folder}`);
  const r = spawnSync(
    'pnpm',
    ['test:contract', ...files, 'packages/server/test/ai-eval/', 'packages/server/test/branding/'],
    { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  if (r.status !== 0) bad.push(`vitest ended with exit ${r.status}`);
  done(`neighbours (${files.length} isolation files)`);
} else if (cmd === 'tests') {
  const titles = rest.filter((a) => a.startsWith('title=')).map((a) => a.slice(6));
  const named = rest.filter((a) => !a.startsWith('title='));
  for (const f of named) if (!existsSync(join(root, f))) bad.push(`${f} does not exist`);
  if (named.length === 0) bad.push('no test file named');
  if (bad.length > 0) done('tests');
  const files = vitest(named);
  for (const want of named) {
    const f = files.find((x) => x.file === want);
    if (!f || f.tests.length === 0) bad.push(`${want} ran no test: ${f?.message.slice(0, 400) ?? ''}`);
    else if (f.failed && f.tests.every((t) => t.status !== 'failed')) {
      bad.push(`${want} failed as a file: ${f.message.slice(0, 400)}`);
    }
  }
  for (const f of files) {
    for (const t of f.tests) {
      if (t.status !== 'passed') {
        bad.push(`${f.file} "${t.title}" is ${t.status}: ${(t.failureMessages ?? []).join(' ').slice(0, 300)}`);
      }
    }
  }
  for (const title of titles) {
    if (!files.some((f) => f.tests.some((t) => t.title.startsWith(title)))) {
      bad.push(`no test titled "${title} …"`);
    }
  }
  done(`tests (${files.reduce((n, f) => n + f.tests.length, 0)} tests of ${files.length} files)`);
} else if (cmd === 'built') {
  const files = existsSync(join(root, SRC)) ? readdirSync(join(root, SRC)) : [];
  for (const f of ['keep.ts', 'attach.ts', 'storage.ts', 'fetch-link.ts']) {
    if (!files.includes(f)) bad.push(`${SRC}/${f} is missing`);
  }
  for (const f of files) {
    if (read(`${SRC}/${f}`).includes('not built')) bad.push(`${SRC}/${f} still holds a stub`);
  }
  done('built');
} else if (cmd === 'docs') {
  const words = {
    'docs/ARCHITECTURE.md': ['keepBytes', 'scanKept', 'releaseForAttach', 'takeBack', 'dropKept', 'storageLeft', 'fetchLink', 'intake_file'],
    'docs/HOWTO.md': ['Attach a file from a job', 'releaseForAttach', 'takeBack'],
    'docs/BUILD_REPORT.md': ['## Final build, track TIMPFB', 'KTIMPFB1', 'KTIMPFB2'],
    'docs/DECISIONS.md': ['TIMPFBS08'],
  };
  for (const [path, list] of Object.entries(words)) {
    const text = read(path) ?? '';
    for (const w of list) if (!text.includes(w)) bad.push(`${path} does not name "${w}"`);
  }
  done('docs');
} else if (cmd === 'kpi-log') {
  const rows = (read('docs/KPI_LOG.md') ?? '')
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  // Columns: date, step, KPI, reading, note.
  for (const id of ['K1', 'KTIMPFB1', 'KTIMPFB2']) {
    if (!rows.some((c) => c[1] === 'TIMPFBS08' && c[2] === id && c[3])) {
      bad.push(`docs/KPI_LOG.md has no row of step TIMPFBS08 with a reading for ${id}`);
    }
  }
  done('kpi-log');
} else if (cmd === 'kpi') {
  const { writeReading } = await import('../../tools/kpi/lib.mjs');
  const text = read('.tmp/verify/vitest.json');
  if (text === null) {
    bad.push('no .tmp/verify/vitest.json: run the two halves and the merge first');
    done('kpi');
  }
  const files = JSON.parse(text).testResults.map((f) => ({
    file: isAbsolute(f.name) ? relative(root, f.name) : f.name,
    tests: f.assertionResults ?? [],
  }));
  const own = files.filter((f) => f.file.startsWith(`${TESTS}/`)).flatMap((f) => f.tests);
  const fetches = files.find((f) => f.file === `${TESTS}/fetch-link.test.ts`)?.tests ?? [];
  const reading = (id, target, wanted, tests, what) => {
    const failed = tests.filter((t) => t.status !== 'passed');
    const missing = wanted.filter((w) => !tests.some((t) => t.title.startsWith(w)));
    const pass = tests.length > 0 && failed.length === 0 && missing.length === 0;
    for (const w of missing) bad.push(`${id}: no test titled "${w} …" in the halves' report`);
    for (const t of failed) bad.push(`${id}: "${t.title}" is ${t.status}`);
    const detail = pass
      ? `${what}; ${tests.length} tests passed`
      : `${failed.length} of ${tests.length} tests not passed; missing: ${missing.join(', ') || 'none'}`;
    writeReading(id, { value: pass ? 0 : null, target, pass, detail });
  };
  reading(
    'KTIMPFB1',
    '0 requests to a host not allowed over 500 generated addresses',
    ['KTIMPFB1:'],
    fetches,
    'the test asserts 0 lookups and 0 connections for every refused address',
  );
  reading(
    'KTIMPFB2',
    '0 states after a cut that break Q40.556',
    CUT.map((f) => `cut ${f}:`),
    own,
    `cut at every step of ${CUT.join(', ')}`,
  );
  done('kpi');
} else if (cmd === 'together') {
  const failed = [];
  const lane = async (commands) => {
    for (const command of commands) {
      const t0 = Date.now();
      const { code, text } = await new Promise((settle) => {
        const child = spawn(command, { cwd: root, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let text = '';
        for (const stream of [child.stdout, child.stderr]) {
          stream.setEncoding('utf8').on('data', (chunk) => {
            text = (text + chunk).slice(-40_000);
          });
        }
        child.on('close', (code) => settle({ code, text }));
      });
      const ms = `${((Date.now() - t0) / 1000).toFixed(1)} s`;
      console.log(`together: ${code === 0 ? 'ok' : `FAILED (exit ${code})`} in ${ms}: ${command}`);
      if (code !== 0) {
        failed.push(command);
        console.log(text.trimEnd().split('\n').slice(-80).join('\n'));
      }
    }
  };
  await Promise.all([
    lane(['typecheck', 'lint', 'check'].map((p) => `node tools/verify.mjs --only ${p}`)),
    lane(rest),
  ]);
  for (const command of failed) bad.push(`failed: ${command}`);
  done('together');
} else {
  console.error('usage: see the head of autobuild/steps/timpfb-checks.mjs');
  process.exit(2);
}
