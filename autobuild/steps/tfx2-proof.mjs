// The proof and guard commands of track TFX2 (autobuild/plan.json). Run from the repository root.
// Builders and reviewers run them as they are and never edit this file (every step protects it).
// Adapted from autobuild/archive/TFX1/steps/tfx1-proof.mjs.
//
//   proof <name> [--runs N] [--load] [--skipped N] [--exclude <file>]... -- <command...>
//       Runs <command> N times in a row (default 20) and stops at the first failure. Each run's
//       vitest summary must show 0 failed and at most N skipped or todo cases (default 0). With
//       --load, the whole vitest suite (`pnpm test`, every project) runs in the background the
//       whole time, restarted whenever it ends, its exit code ignored: the condition the flakes
//       were seen in. The load leaves out the test files named in <command> (and --exclude): the
//       CLI --exclude of vitest does not reach its projects, so the load is started as
//       `vitest run <every other test file>`. A failure leaves a marker keyed to the state of the
//       working tree, so a second run of the same proof on the same tree fails at once: a pass on
//       a rerun is not 20 in a row. Summary lines go to .tmp/tfx2-<name>.log, the last run's
//       output to .tmp/tfx2-<name>.out, the load's output to .tmp/tfx2-load.out.
//   loosen <step>|--track  Refuses added lines that wait a fixed time, wait longer, set a limit,
//       retry or skip.
//   kept <step>|--track    Refuses a kept test file with fewer cases, titles or expect calls than
//       before, more weak matchers (toBeGreaterThan..., toContain, toMatchObject, .not, ...) than
//       before, or without a fact that must stay (limits, sentinel, shape assertions).
//   owned <step>           Refuses a changed file outside the paths the step owns.
//   report <step>          Refuses a step report without the per-test lines (Reproduced, Cause,
//       Product bug, Proof; Not reproduced with its 100-run command), or a test file changed
//       although its test was not reproduced.
//   flaky                  Refuses when autobuild/state.json lists a flaky check (other than
//       pnpm verify) for a TFX2 step.
//   sensitive [--owed]     Lists the TFX2 steps whose commits changed tenant-isolation, sign-in or
//       permissions code; with --owed, refuses when autobuild/FABLE_OWED.md has no row
//       `| TFX2 | <step> |` for one of them.
// <step> mode reads the step's own work: the working tree (untracked files included) against the
// parent of the step's first commit (`<step>: ...`), or against HEAD before that commit exists.
// --track reads the track's own non-merge commits since the plan commit plus the working tree.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const TMP = '.tmp';
fs.mkdirSync(TMP, { recursive: true });

// What any step may change: its report and the build's own files (written by the orchestrator),
// the KPI readings, and lines at the end of docs/DECISIONS.md.
const ALWAYS = ['autobuild/reports/**', 'autobuild/kpi.json', 'autobuild/state.json', 'autobuild/logs/**',
  'autobuild/failed/**', 'autobuild/FABLE_OWED.md', 'docs/KPI_LOG.md', 'docs/DECISIONS.md'];
const FROZEN = [
  'packages/*/test/contract/**',
  'docs/contracts/**',
  'tools/contract-baseline.json',
  'tools/contract-frozen.json',
  'tools/contract-pending.json',
  'packages/db/migrations/**',
  'vitest.config.ts',
  'playwright*.config.ts',
  'package.json',
  'pnpm-lock.yaml',
  '.env*',
  'autobuild/steps/**',
];
// Tenant isolation, sign-in and permissions code (docs/REQUIREMENTS.md section 12): a change here
// needs the independent review, and its row in autobuild/FABLE_OWED.md.
const SENSITIVE = [
  'packages/db/src/**',
  'packages/permissions/src/**',
  'packages/records/src/**',
  'packages/server/src/auth/**',
  'packages/server/src/middleware/**',
  'packages/server/src/context.ts',
  'packages/server/src/staff-access.ts',
  'packages/server/src/routes/handoff.ts',
  'packages/server/src/routes/files.ts',
  'packages/server-admin/src/auth/**',
  'packages/server-admin/src/gate.ts',
  'packages/server-admin/src/audit.ts',
  'packages/server-admin/src/staff-roles.ts',
  'packages/server-admin/src/staff-rules.ts',
  'packages/server-admin/src/procedures/base.ts',
  'packages/server-admin/src/procedures/support.ts',
];

const NRD = 'packages/server-admin/test/overrides/no-record-data.test.ts';
const QT = 'packages/db/test/queue-tables.test.ts';
const JOBS = 'packages/server-admin/test/jobs.test.ts';
const SEARCH = 'packages/server/test/search/search.test.ts';
const F14 = 'packages/server/test/security/F-14-logo-only.test.ts';
const SUPPORT = 'packages/server/test/support/support-signin.test.ts';
const CORPUS_B = 'packages/formula/test/corpus-browser.test.ts';
const CORPUS = 'packages/formula/test/corpus.test.ts';
const CORPUS_RUN = 'packages/formula/test/corpus-run.ts';
const CORPUS_FORMAT = 'packages/formula/test/corpus-format.ts';
const FORMULA_TYPES = 'packages/formula/src/types.ts';
const CORPUS_DATA = ['packages/formula/test/corpus/**', 'packages/formula/test/corpus-corrections.json',
  'packages/formula/test/envs.json'];

// The tests of each repair step: the report key and the file of each.
const TESTS = {
  TFX2S01: { 'no-record-data': NRD, 'queue-stats': QT, 'jobs-overview': JOBS },
  TFX2S02: { search: SEARCH, f14: F14, 'support-audit': SUPPORT },
  TFX2S03: { 'corpus-browser': CORPUS_B },
};

const STEPS = {
  TFX2S01: {
    allow: ['packages/server-admin/test/**', 'packages/server-admin/src/**', QT, 'packages/db/test/queue*.test.ts',
      'packages/db/src/queue.ts', 'packages/db/src/queue/**', 'packages/db/src/testing.ts', 'packages/jobs/src/**',
      'packages/jobs/test/**', 'tools/db/global-setup.mjs', 'tools/db/*.test.ts', 'tools/db/test/**'],
    deny: [SEARCH, F14, SUPPORT, CORPUS_B],
    kept: [NRD, QT, JOBS],
  },
  TFX2S02: {
    allow: ['packages/server/test/**', 'packages/server/src/**', 'packages/db/src/testing.ts', 'packages/db/test/**',
      'packages/records/src/**', 'packages/records/test/**', 'packages/permissions/src/**', 'packages/permissions/test/**',
      'tools/seed/templates.mjs', 'tools/seed/test/**', 'tools/seed/*.test.ts', 'tools/db/global-setup.mjs',
      'tools/db/*.test.ts', 'tools/db/test/**', 'tools/search/**'],
    deny: [NRD, QT, JOBS, CORPUS_B, 'packages/server/test/contract/**'],
    kept: [SEARCH, F14, SUPPORT],
  },
  TFX2S03: {
    allow: ['packages/formula/test/*.ts', 'packages/formula/src/**'],
    deny: [...CORPUS_DATA, NRD, QT, JOBS, SEARCH, F14, SUPPORT],
    kept: [CORPUS_B, CORPUS, CORPUS_RUN, CORPUS_FORMAT, 'packages/formula/test/limits.test.ts'],
  },
  TFX2S04: { allow: [], deny: [], kept: [] },
  TFX2S05: {
    allow: ['docs/BUILD_REPORT.md', 'docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'autobuild/FABLE_OWED.md'],
    deny: [],
    kept: [],
  },
};

// Texts that must stay in a file as they are (QFX2.1: never a weaker assertion or a longer limit).
const FACTS = {
  [NRD]: [
    "const SENTINEL = 'zq9sentinel7x4k';",
    'expect(Object.keys(inputs).sort()).toEqual([...paths].sort());',
    'expect(JSON.stringify(res.data).toLowerCase(), name).not.toContain(SENTINEL);',
    'expect(archive).toContain(SENTINEL);',
    'expect(actions.has(name), name).toBe(changesSomething(name));',
  ],
  [QT]: ["expect(Object.keys(after).sort()).toEqual(['due', 'openFailures', 'queues', 'workers']);"],
  [JOBS]: ["expect(pdf).toEqual({ name: 'pdf', queued: 1, active: 0, oldestQueuedSeconds: 0 });"],
  [SUPPORT]: ['[admin.userId, staffId],', '[admin.userId, null],'],
  [F14]: ['expect(withCookie.status).toBe(404);'],
  [CORPUS_B]: [
    'expect(corpus.length).toBeGreaterThanOrEqual(300);',
    'expect(failed).toEqual([]);',
    'expect(passed).toBe(corpus.length);',
  ],
  [CORPUS_RUN]: ['if (!sameResult(result, again)) {', 'the JSON copy of the plan gave'],
  [CORPUS_FORMAT]: ['deadlineMs: 50,'],
  [FORMULA_TYPES]: ['stepsMax: 10000,', 'deadlineServerMs: 50,', 'deadlineBrowserMs: 20,', 'checkEvery: 256,'],
};
const FACT_ONLY = [FORMULA_TYPES];

const die = (msg) => {
  console.error(`tfx2-proof: ${msg}`);
  process.exit(1);
};
const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : '';
};
const exists = (f) => fs.existsSync(f);
const read = (f) => (exists(f) ? fs.readFileSync(f, 'utf8') : null);
const head = () => git('rev-parse', 'HEAD').trim();
const planCommit = () =>
  git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TFX2').split('\n')[0] || head();
const stepCommits = (step) => git('log', '--format=%H', `--grep=^${step}: `).split('\n').filter(Boolean);
// The parent of the step's first commit, or HEAD while the step has no commit yet.
const stepBase = (step) => {
  const all = stepCommits(step);
  const first = all[all.length - 1];
  return first ? git('rev-parse', `${first}^`).trim() || head() : head();
};
const baseOf = (mode) => (mode === '--track' ? planCommit() : stepBase(mode));
const untracked = () => git('ls-files', '-o', '--exclude-standard').split('\n').filter(Boolean);
const globRe = (g) =>
  new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
const matches = (file, globs) => globs.some((g) => globRe(g).test(file));
const stamp = () => new Date().toISOString();
const stripAnsi = (t) => t.replace(/\u001b\[[0-9;]*m/g, '');

function treeKey() {
  const h = createHash('sha1');
  h.update(head());
  h.update(git('diff', 'HEAD', '--binary', '--', '.', ':(exclude)autobuild'));
  for (const f of untracked().filter((x) => !x.startsWith(`${TMP}/`) && !x.startsWith('autobuild/')).sort()) {
    h.update(f);
    try {
      h.update(fs.readFileSync(f));
    } catch {}
  }
  return h.digest('hex').slice(0, 16);
}

function summary(name, line) {
  fs.appendFileSync(`${TMP}/tfx2-${name}.log`, `${stamp()} ${line}\n`);
  console.log(line);
}

function markerGuard(name) {
  const marker = `${TMP}/tfx2-${name}-${treeKey()}.failed`;
  if (exists(marker)) {
    summary(name, `${name}: this proof already failed on this exact working tree (${read(marker).trim()}); a pass on a rerun is not 20 runs in a row`);
    process.exit(1);
  }
  return (why) => {
    fs.writeFileSync(marker, `${stamp()} ${why}\n`);
    summary(name, `${name}: FAILED: ${why}`);
    process.exit(1);
  };
}

// ---------- the background load: the whole suite but the files under proof ----------

function suiteFiles() {
  const json = `${TMP}/tfx2-suite-files.json`;
  fs.rmSync(json, { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', `--json=${json}`], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  let list;
  try {
    list = JSON.parse(read(json));
  } catch {
    die(`vitest list gave no file list (exit ${r.status}): ${(r.stderr || '').slice(-500)}`);
  }
  const root = `${process.cwd()}/`;
  return [...new Set(list.map((x) => (x.file.startsWith(root) ? x.file.slice(root.length) : x.file)))].sort();
}

function startLoad(exclude) {
  const all = suiteFiles();
  const files = all.filter((f) => !exclude.some((e) => f === e || f.endsWith(`/${e}`)));
  const left = all.length - files.length;
  if (left < exclude.length) die(`the load could not leave out ${exclude.join(', ')} (only ${left} of them are test files of the suite)`);
  let child = null;
  let stopping = false;
  let rounds = 0;
  const log = fs.openSync(`${TMP}/tfx2-load.out`, 'a');
  const run = () => {
    if (stopping) return;
    rounds += 1;
    child = spawn('pnpm', ['exec', 'vitest', 'run', ...files], { detached: true, stdio: ['ignore', log, log] });
    child.on('exit', () => {
      child = null;
      run();
    });
  };
  run();
  const stop = () => {
    stopping = true;
    if (child) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {}
      const pid = child.pid;
      setTimeout(() => {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {}
      }, 5000).unref();
    }
    return rounds;
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stop(); process.exit(1); });
  return { stop, files: files.length, left };
}

function runOnce(cmd, out) {
  return new Promise((resolve) => {
    const fd = fs.openSync(out, 'w');
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', fd, fd] });
    child.on('exit', (code) => {
      fs.closeSync(fd);
      resolve(code ?? 1);
    });
    child.on('error', () => resolve(127));
  });
}

const tail = (file, n = 40) => (read(file) || '').trimEnd().split('\n').slice(-n).join('\n');

// The vitest summary of a run: 0 failed, at most `skipped` skipped or todo, at least one passed.
function assertVitest(out, skipped) {
  const text = stripAnsi(read(out) || '');
  const line = [...text.matchAll(/^\s*Tests\s+(.+)$/gm)].at(-1);
  if (!line) return 'no vitest "Tests" summary line in the output';
  const n = (word) => Number((line[1].match(new RegExp(`(\\d+) ${word}`)) || [0, 0])[1]);
  if (n('failed') > 0) return `vitest reported "${line[1].trim()}"`;
  if (n('skipped') + n('todo') > skipped) return `vitest reported "${line[1].trim()}" (at most ${skipped} skipped allowed)`;
  if (n('passed') < 1) return `vitest reported "${line[1].trim()}" (no case passed)`;
  return null;
}

async function cmdProof(argv) {
  const sep = argv.indexOf('--');
  if (sep < 0) die('proof needs "-- <command>"');
  const opts = argv.slice(0, sep);
  const cmd = argv.slice(sep + 1);
  const name = opts[0];
  if (!name || name.startsWith('--')) die('proof needs a name');
  const opt = (k) => {
    const i = opts.indexOf(k);
    return i >= 0 ? opts[i + 1] : undefined;
  };
  const runs = Number(opt('--runs') ?? 20);
  const skipped = Number(opt('--skipped') ?? 0);
  const load = opts.includes('--load');
  const exclude = [
    ...cmd.filter((a) => /\.test\.tsx?$/.test(a)),
    ...opts.flatMap((o, i) => (o === '--exclude' ? [opts[i + 1]] : [])),
  ];
  const failed = markerGuard(name);
  const out = `${TMP}/tfx2-${name}.out`;
  const loadInfo = load ? startLoad(exclude) : null;
  const t0 = Date.now();
  let why = null;
  let last = '';
  for (let i = 1; i <= runs && !why; i += 1) {
    const code = await runOnce(cmd, out);
    const problem = code === 0 ? assertVitest(out, skipped) : `exit code ${code}`;
    if (problem) why = `run ${i} of ${runs}: ${problem}`;
    else last = ([...stripAnsi(read(out) || '').matchAll(/^\s*Tests\s+(.+)$/gm)].at(-1) || ['', ''])[1].trim();
  }
  const rounds = loadInfo ? loadInfo.stop() : 0;
  const where = loadInfo
    ? ` under load (${rounds} background runs of the whole vitest suite, ${loadInfo.files} files, the ${loadInfo.left} under proof left out)`
    : '';
  if (why) {
    console.error(tail(out));
    failed(`${cmd.join(' ')}${where}: ${why}`);
  }
  summary(name, `${name}: ${runs} runs in a row passed${where}: ${cmd.join(' ')} (${Math.round((Date.now() - t0) / 1000)} s; last run: Tests ${last})`);
}

// ---------- the step's own work ----------

function changedFiles(mode) {
  const base = baseOf(mode);
  const files = new Set(git('diff', base, '--name-only').split('\n').filter(Boolean));
  if (mode === '--track') {
    for (const f of git('log', '--no-merges', '--format=', '--name-only', `${base}..HEAD`).split('\n')) if (f) files.add(f);
  }
  for (const f of untracked()) files.add(f);
  return [...files].filter((f) => !f.startsWith(`${TMP}/`));
}

function addedLines(mode) {
  const diffs = [];
  if (mode === '--track') {
    diffs.push(git('log', '-p', '-U0', '--no-color', '--no-merges', '--format=', `${planCommit()}..HEAD`));
    diffs.push(git('diff', 'HEAD', '-U0', '--no-color'));
  } else {
    diffs.push(git('diff', stepBase(mode), '-U0', '--no-color'));
  }
  const lines = [];
  let file = null;
  for (const d of diffs) {
    for (const l of d.split('\n')) {
      if (l.startsWith('+++ ')) file = l.startsWith('+++ b/') ? l.slice(6) : null;
      else if (file && l.startsWith('+') && !l.startsWith('+++')) lines.push({ file, text: l.slice(1) });
    }
  }
  for (const f of untracked()) {
    if (f.startsWith(`${TMP}/`) || f.startsWith('autobuild/')) continue;
    for (const text of (read(f) || '').split('\n')) lines.push({ file: f, text });
  }
  return lines;
}

const TEST_RULE =
  /\.(skip|only|todo|fails|skipIf|runIf)\b|\bretry\b|\bretries\b|\brepeats\b|testTimeout|hookTimeout|teardownTimeout|setConfig|setDefaultTimeout|(^|[^\w])timeout\s*:|[{,]\s*timeout\s*[,}]|setTimeout\(|setInterval\(|(^|[^\w])sleep\(|pg_sleep\(|^\s*\}\)?\s*,\s*\d[\d_]*\s*\)|(waitFor|waitUntil)\(.*,\s*(\d[\d_]*|\{[^}]*\})\s*\)\s*;?\s*$|deadlineMs\s*:\s*(?!0\b)(\d|Infinity|Number\.MAX)/;
const SRC_RULE =
  /(^|[^\w])sleep\(|pg_sleep|\bretry\b|\bretries\b|\bdelay(Ms)?\b|new Promise\(\s*\(?\s*\w*\s*\)?\s*=>\s*setTimeout|statement_timeout|lock_timeout/;
const CODE = /\.(ts|tsx|mjs|js|cjs)$/;

function cmdLoosen(mode) {
  const bad = [];
  for (const { file, text } of addedLines(mode)) {
    if (!CODE.test(file) || file.startsWith('autobuild/')) continue;
    let rule;
    if (/(^|\/)test\//.test(file) || /\.test\.tsx?$/.test(file)) rule = TEST_RULE;
    else if (/^(packages|apps)\/[^/]+\/src\//.test(file) || file.startsWith('tools/')) rule = SRC_RULE;
    else continue;
    if (!rule.test(text)) continue;
    if (/\.end\(\{\s*timeout/.test(text)) continue;
    bad.push(`${file}: ${text.trim()}`);
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('the added lines above wait a fixed time, wait longer, set a limit, retry or skip (QFX2.1); remove the race instead');
  }
  console.log(`loosen: no added line waits a fixed time, waits longer, sets a limit, retries or skips (${mode})`);
}

const WEAK =
  /\.(toBeGreaterThan|toBeGreaterThanOrEqual|toBeLessThan|toBeLessThanOrEqual|toContain|toContainEqual|toMatchObject|toBeDefined|toBeTruthy|toBeFalsy|toHaveProperty|toBeCloseTo)\s*\(|expect\.(arrayContaining|objectContaining|any|anything|stringContaining|stringMatching)\s*\(|\.not\./g;

function counts(text) {
  const titles = [...text.matchAll(/(?<![.\w$])(?:it|test|describe)(?:\.each\([\s\S]*?\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
  const cases = (text.match(/(?<![.\w$])(?:it|test)(?:\.each\([\s\S]*?\))?\s*\(/g) || []).length;
  const expects = (text.match(/\bexpect(?:\.poll|\.soft)?\s*\(/g) || []).length;
  const weak = (text.match(WEAK) || []).length;
  return { titles, cases, expects, weak };
}

function cmdKept(mode) {
  const ref = baseOf(mode);
  const steps = mode === '--track' ? Object.values(STEPS) : [STEPS[mode]];
  if (!steps[0]) die(`unknown step ${mode}`);
  const files = [...new Set(steps.flatMap((s) => s.kept))];
  const factFiles = [...new Set([...files, ...FACT_ONLY.filter(() => mode === '--track' || mode === 'TFX2S03')])];
  const bad = [];
  for (const f of factFiles) {
    const now = read(f);
    if (now === null) {
      bad.push(`${f} is gone`);
      continue;
    }
    for (const fact of FACTS[f] || []) if (!now.includes(fact)) bad.push(`${f} no longer holds ${JSON.stringify(fact)}`);
    if (FACT_ONLY.includes(f)) continue;
    const was = git('show', `${ref}:${f}`);
    if (!was) continue;
    const a = counts(was);
    const b = counts(now);
    if (b.cases < a.cases) bad.push(`${f}: ${b.cases} cases, ${a.cases} before`);
    if (b.expects < a.expects) bad.push(`${f}: ${b.expects} expect calls, ${a.expects} before`);
    if (b.weak > a.weak) bad.push(`${f}: ${b.weak} weak matchers (toBeGreaterThan..., toContain, toMatchObject, .not, ...), ${a.weak} before; put a new case in a new file if it needs one`);
    for (const t of a.titles) if (!b.titles.includes(t)) bad.push(`${f}: the case or block "${t}" is gone or renamed`);
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('a test lost a case, an assertion or a fact it must keep, or gained a weaker matcher (QFX2.1)');
  }
  console.log(`kept: every case, title, expect call and fact of ${factFiles.join(', ') || 'no file'} is still there, no weak matcher added`);
}

function cmdOwned(step) {
  const s = STEPS[step];
  if (!s) die(`unknown step ${step}`);
  const changed = changedFiles(step);
  const bad = changed.filter(
    (f) => !matches(f, ALWAYS) && (!matches(f, s.allow) || matches(f, s.deny) || matches(f, FROZEN)),
  );
  if (bad.length) {
    console.error(bad.join('\n'));
    die(`${step} changed the files above, which are outside the paths it owns (see its brief, "Owns")`);
  }
  console.log(`owned: every changed file of ${step} is within its paths (${changed.length} files)`);
}

function cmdReport(step) {
  const tests = TESTS[step];
  if (!tests) die(`report: ${step} has no tests`);
  const file = `autobuild/reports/${step}.md`;
  const text = read(file);
  if (text === null) die(`${file} is missing`);
  const lines = text.split('\n').map((l) => l.trim());
  const line = (re) => lines.find((l) => re.test(l));
  const esc = (k) => k.replace(/[-]/g, '\\-');
  const base = stepBase(step);
  const bad = [];
  for (const [key, testFile] of Object.entries(tests)) {
    const rep = line(new RegExp(`^Reproduced ${esc(key)}: (natural|forced|no)$`));
    if (!rep) bad.push(`the line "Reproduced ${key}: natural", "... forced" or "... no" is missing`);
    if (!line(new RegExp(`^Product bug ${esc(key)}: (yes|no)\\b`))) bad.push(`the line "Product bug ${key}: yes" or "... no" is missing`);
    if (!line(new RegExp(`^Proof ${esc(key)}: .*20 runs in a row passed under load`))) {
      bad.push(`the line "Proof ${key}: <the proof's summary line, with '20 runs in a row passed under load'>" is missing`);
    }
    if (rep && rep.endsWith(': no')) {
      const nr = line(new RegExp(`^Not reproduced ${esc(key)}: `));
      if (!nr || !/--runs 100\b/.test(nr) || !/--load\b/.test(nr)) {
        bad.push(`"Reproduced ${key}: no" needs the line "Not reproduced ${key}: <the command, with --runs 100 and --load>, <what it printed>"`);
      }
      const touched = git('diff', base, '--name-only', '--', testFile).trim() || untracked().includes(testFile);
      if (touched) bad.push(`"Reproduced ${key}: no", so ${testFile} stays as it was: leave a test that cannot be made to fail (remove every temporary aid)`);
    } else if (rep && !line(new RegExp(`^Cause ${esc(key)}: .{20,}`))) {
      bad.push(`the line "Cause ${key}: <what the test raced against, in one sentence>" is missing`);
    }
  }
  if (bad.length) {
    console.error(bad.map((b) => `${file}: ${b}`).join('\n'));
    die('the step report lacks the per-test lines of its brief ("Done when")');
  }
  console.log(`report: ${file} has the per-test lines of ${Object.keys(tests).join(', ')}`);
}

function cmdFlaky() {
  let s;
  try {
    s = JSON.parse(read('autobuild/state.json'));
  } catch {
    die('autobuild/state.json cannot be read');
  }
  // A rerun pass of the whole-repository "pnpm verify" is reported, not refused: it runs the very
  // suites this track repairs, before their steps were done. Every other check must have passed
  // on its first run.
  const isVerify = (c) => /^pnpm verify\b/.test(c);
  for (const [id, x] of Object.entries(s.steps || {}))
    if (id.startsWith('TFX2') && (x.flaky_checks || []).some(isVerify))
      console.log(`flaky (reported, not refused): ${id}: pnpm verify passed on its rerun`);
  const bad = Object.entries(s.steps || {})
    .map(([id, x]) => [id, (x.flaky_checks || []).filter((c) => !isVerify(c))])
    .filter(([id, list]) => id.startsWith('TFX2') && list.length);
  if (bad.length) {
    for (const [id, list] of bad) console.error(`${id}: ${list.join(' | ')}`);
    die('a check of a TFX2 step passed only on its rerun: that is a flaky result, not a repair');
  }
  console.log('flaky: no TFX2 step has a check that passed only on its rerun');
}

function cmdSensitive(owed) {
  const found = [];
  for (const step of Object.keys(STEPS)) {
    const files = new Set();
    for (const c of stepCommits(step)) for (const f of git('show', '--name-only', '--format=', c).split('\n')) if (f) files.add(f);
    const hit = [...files].filter((f) => matches(f, SENSITIVE));
    if (hit.length) found.push([step, hit]);
  }
  for (const [step, hit] of found) console.log(`sensitive: ${step} changed ${hit.join(', ')}`);
  if (!found.length) console.log('sensitive: no TFX2 commit changed tenant-isolation, sign-in or permissions code');
  if (!owed) return;
  const table = read('autobuild/FABLE_OWED.md') || '';
  const missing = found.filter(([step]) => !table.includes(`| TFX2 | ${step} |`));
  if (missing.length) die(`autobuild/FABLE_OWED.md has no row "| TFX2 | <step> |" for ${missing.map(([s]) => s).join(', ')}`);
  if (found.length) console.log(`sensitive: autobuild/FABLE_OWED.md has a row for ${found.map(([s]) => s).join(', ')}`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'proof') await cmdProof(rest);
else if (cmd === 'loosen') cmdLoosen(rest[0] || die('loosen <step>|--track'));
else if (cmd === 'kept') cmdKept(rest[0] || die('kept <step>|--track'));
else if (cmd === 'owned') cmdOwned(rest[0] || die('owned <step>'));
else if (cmd === 'report') cmdReport(rest[0] || die('report <step>'));
else if (cmd === 'flaky') cmdFlaky();
else if (cmd === 'sensitive') cmdSensitive(rest.includes('--owed'));
else die('commands: proof, loosen, kept, owned, report, flaky, sensitive');
