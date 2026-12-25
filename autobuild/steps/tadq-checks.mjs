// The plan's checks of track TADQ, from the repository root, for the step gates and the builders:
//   node autobuild/steps/tadq-checks.mjs <command> [arguments]
// needs tads            autobuild/archive/TADS is in origin/main and in this checkout (every step from TADQS07 on)
// cases                 the case files of TADQS01 are whole: ids, steps, counts, a source for every fixture
// tests <step|all|-> <path>...  vitest runs these files or folders: each ran, all green, nothing skipped, and every case of the step
//                       (`all`: of every step; `-`: none is asked for) stands as `[<id>]` in the title of a test that passed
// scope <step>          the uncommitted files are those under "Owns" of the brief; others only when the report names them with a reason
// report <step> <l>...  the step report has a line that starts with each given text and says something after it
// full <step>           runs `pnpm verify` to its end (20 to 60 minutes, alone) and records it in autobuild/reports/<step>.verify.json
// verified <step>       that record says exit 0, is a whole run of the step's code as it is now, and the report has its line `Verify: exit 0`
// planner <step>        advertising/planner/brief.ts is there, or the report has the line `planner: waits for TADA`; never both or neither
// fable <step>          the report says `Ran on: fable|opus` and `Fable usage: <n> %`; on opus autobuild/FABLE_OWED.md has the line
// clean                 no file outside autobuild/archive was deleted since origin/main, but for our own spec folder
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

if (!existsSync('pnpm-workspace.yaml')) { console.error('tadq-checks: run it from the repository root'); process.exit(2); }
const TESTS = 'packages/server/test/advertising/business-profile';
const CASES = `${TESTS}/cases`;
const PLANNER = 'packages/server/src/advertising/planner/brief.ts';
const STEP = /^TADQS\d\d[a-z]?$/;
/** The steps that must have cases, and the least number of cases of each file. */
const CASE_STEPS = ['TADQS02', 'TADQS03a', 'TADQS03b', 'TADQS05', 'TADQS06', 'TADQS08', 'TADQS09'];
const LEAST = { profiles: 12, attacks: 16, states: 30 };
/** What each case of a file holds besides id, step, title and expect. */
const HOLDS = { profiles: ['answer'], attacks: ['given'], states: ['line', 'row', 'now', 'answers'] };
const COMMON = 'autobuild/steps/TADQ-common.md';

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); return !!ok; };
const read = (f) => (existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is missing or not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (x) => createHash('sha256').update(x).digest('hex');
const stepOf = (s) => { if (!STEP.test(s ?? '')) throw new Error(`"${s}" is no step id`); return s; };
/** What this step changed: a step is committed only after its gate. */
const uncommitted = () => lines(git('-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all', '--no-renames')).map((l) => l.slice(3)).sort();
const codeNow = () => Object.fromEntries(uncommitted().filter((f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md')).map((f) => [f, existsSync(f) ? sum(readFileSync(f)) : null]));
const reportOf = (step) => read(`autobuild/reports/${step}.md`);
const reviewOf = (step) => read(`autobuild/reports/${step}.review.md`);
/** A line without the marks of Markdown before it. */
const plain = (t) => t.split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));

/** `a/{b,c}/*.ts` and `a/**` as an expression. */
const globOf = (g) => {
  let depth = 0;
  return new RegExp(`^${g.replace(/\*\*|[*{},.+?^$()|[\]\\]/g, (c) => {
    if (c === '**') return '.*';
    if (c === '*') return '[^/]*';
    if (c === '{') { depth++; return '(?:'; }
    if (c === '}') { depth--; return ')'; }
    if (c === ',') return depth > 0 ? '|' : ',';
    return `\\${c}`;
  })}$`);
};
const ownsOf = (step) => [...(read(`autobuild/steps/${step}.md`).split(/^## Owns\s*$/m)[1]?.split(/^## /m)[0] ?? '').matchAll(/`([^`\s]+)`/g)]
  .map((m) => m[1]).filter((p) => p.includes('/') || /^\.env/.test(p));
/** Not even with a reason in the report. */
const NEVER = [
  /^packages\/(ads|ads-[a-z-]+|records)\//, /^packages\/server\/src\/advertising\/(transport|funds)\//, /^packages\/db\/migrations\/(?!tenant\/4195_ads_business_profiles\.sql$)/,
  /^tools\/(checks|verify|accept)/, /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^\.claude\//, /^autobuild\//, /^CLAUDE\.md$/, /^vitest\.config\.ts$/,
];
const ONLY_ADDED = ['docs/DECISIONS.md', 'docs/HUMAN_TODO.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md', 'autobuild/UI_DEFERRED.md'];
/** The keeper's repair of two known time-outs: exactly these files with the content (git blob) they have in commit 9bd16328a. */
const KEEPER_FILES = {
  'packages/records/test/rollup/store-answer.test.ts': 'c95257ff4ccc383ab304db88e02bfc71083d3f39',
  'packages/records/test/owner/stored-totals.test.ts': 'ce832db96c62092d21eaeed0167b216c3f55134e',
};

function allCases() {
  const files = existsSync(CASES) ? readdirSync(CASES).filter((f) => f.endsWith('.json')).sort() : [];
  return files.flatMap((f) => {
    const list = json(join(CASES, f))?.cases;
    return Array.isArray(list) ? list.map((c) => ({ ...c, file: f.replace(/\.json$/, '') })) : [];
  });
}

const commands = {
  needs(...tracks) {
    need(tracks.length > 0, 'needs <track>...');
    for (const t of tracks) {
      const dir = `autobuild/archive/${t.toUpperCase()}`;
      need(git('ls-tree', '--name-only', 'origin/main', dir).trim() === dir, `${dir} is not in origin/main: ${t.toUpperCase()} is not merged. Stop here: pause the run and wait`);
      need(git('ls-tree', '--name-only', 'HEAD', dir).trim() === dir, `${dir} is not in this branch: merge origin/main first`);
    }
  },

  cases() {
    const all = allCases();
    for (const [file, least] of Object.entries(LEAST)) {
      const n = all.filter((c) => c.file === file).length;
      need(n >= least, `${CASES}/${file}.json has ${n} cases, at least ${least} expected`);
    }
    const seen = new Set();
    for (const c of all) {
      need(/^[a-z][a-z0-9-]{2,60}$/.test(c.id ?? ''), `${c.file}: "${c.id}" is no case id`);
      need(!seen.has(c.id), `${c.file}: ${c.id} stands twice`);
      seen.add(c.id);
      need(CASE_STEPS.includes(c.step), `${c.id}: step "${c.step}" is none of ${CASE_STEPS.join(', ')}`);
      need(typeof c.title === 'string' && c.title.length > 9, `${c.id}: no title`);
      need(c.expect !== undefined && c.expect !== null, `${c.id}: no "expect"`);
      for (const m of HOLDS[c.file] ?? []) need(c[m] !== undefined && c[m] !== null, `${c.file}: ${c.id} has no "${m}"`);
      // A case with "needs" is left out while TADA is missing: only where the planner is the subject.
      need(c.needs === undefined || (c.needs === 'tada' && c.step === 'TADQS09'), `${c.id}: "needs" may only be "tada", and only in a case of TADQS09`);
    }
    need(all.some((c) => c.step === 'TADQS09' && c.needs === undefined), 'every case of TADQS09 needs TADA: at least one must run without it');
    const numbers = [...read(COMMON).matchAll(/^\| ([LRCT]\d) \|/gm)].map((m) => m[1]);
    need(numbers.length >= 20, `${COMMON}: the table "States" was not found`);
    const named = new Set(all.filter((c) => c.file === 'states').map((c) => c.line));
    for (const n of numbers) need(named.has(n), `no case of states.json is for line ${n} of the table "States"`);
    for (const n of named) need(numbers.includes(n), `states.json: line "${n}" is not in the table "States"`);
    for (const s of CASE_STEPS) need(all.some((c) => c.step === s), `no case is for ${s}`);
    const answers = json(`${CASES}/answers.json`)?.answers;
    need(Array.isArray(answers) && answers.length >= 6, `${CASES}/answers.json: at least 6 answers expected`);
    for (const a of answers ?? []) {
      const where = `answers.json: ${a.id}`;
      need(['list_accounts', 'list_locations', 'get_location', 'error'].includes(a.operation), `${where}: operation "${a.operation}"`);
      need(/^https:\/\/(developers|support|docs\.cloud)\.google\.com\//.test(a.page ?? ''), `${where}: "page" is no page of Google's documentation`);
      need(/^\d{4}-\d\d-\d\d$/.test(a.read ?? ''), `${where}: "read" is no date`);
      need(typeof a.confirmed === 'boolean' && (a.confirmed || (a.note ?? '').length > 9), `${where}: "confirmed" is missing, or false without a note`);
      need(a.body !== undefined && Number.isInteger(a.status), `${where}: no status or body`);
    }
    console.log(`cases: ${all.length} (${CASE_STEPS.map((s) => `${s} ${all.filter((c) => c.step === s).length}`).join(', ')}), ${answers?.length ?? 0} answers`);
  },

  tests(step, ...paths) {
    if (step !== 'all' && step !== '-') stepOf(step);
    if (!need(paths.length > 0, 'tests <step|all|-> <path>...')) return;
    for (const p of paths) need(existsSync(p), `${p} does not exist`);
    const out = `.tmp/tadq-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const ran = ((existsSync(out) ? json(out) : null)?.testResults ?? []).map((x) => ({ file: relative(process.cwd(), x.name), tests: x.assertionResults ?? [] }));
    rmSync(out, { force: true });
    need(r.status === 0, `vitest ended with ${r.status}`);
    for (const p of paths) need(ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: no test file of it ran`);
    const ours = ran.filter((x) => x.file.startsWith(`${TESTS}/`) || /business-profile|google-business/.test(x.file) || paths.includes(x.file));
    for (const x of ran) need(x.tests.length > 0, `${x.file} has no test`);
    for (const x of ours) for (const t of x.tests) need(t.status === 'passed', `${x.file}: "${t.fullName}" is ${t.status}`);
    if (step === '-') return;
    const waits = !existsSync(PLANNER);
    const wanted = allCases().filter((c) => (step === 'all' || c.step === step) && !(waits && c.needs === 'tada'));
    need(wanted.length > 0, `no case is for ${step}: this check would prove nothing`);
    // The test of the case files names every id without running a case: it proves nothing here.
    const passed = ran.filter((x) => !x.file.startsWith(`${CASES}/`)).flatMap((x) => x.tests).filter((t) => t.status === 'passed').map((t) => t.fullName).join('\n');
    for (const c of wanted) need(passed.includes(`[${c.id}]`), `case ${c.id} (${c.file}.json): no passed test has "[${c.id}]" in its title`);
    console.log(`cases asked for: ${wanted.length}${waits ? ' (those that need TADA left out)' : ''}`);
  },

  scope(step) {
    const owns = ownsOf(stepOf(step));
    const patterns = owns.map(globOf);
    if (!need(owns.length > 0, `the brief of ${step} names no path under "Owns"`)) return;
    /** A step that owns nothing but its report (TADQS12) changes nothing else. */
    const readsOnly = owns.every((p) => p.startsWith('autobuild/reports/'));
    const own = (f) => f.startsWith(`autobuild/reports/${step}.`) || /^autobuild\/(state\.json$|kpi\.json$|failed\/|logs\/)|^docs\/(KPI_LOG\.md$|acceptance\/)/.test(f);
    const changed = uncommitted().filter((f) => !own(f));
    const said = plain(`${reportOf(step)}\n${reviewOf(step)}`);
    // None of its own files is only right in a review, or where the report says that there was nothing to do.
    need(changed.some((f) => patterns.some((re) => re.test(f))) || readsOnly || reviewOf(step) !== '' || said.some((l) => /^Nothing to change: \S/.test(l)), `no file under "Owns" of ${step} is changed: there is nothing to look at`);
    let base;
    const also = said.filter((l) => /^(Also changed|Changed after the full run):/.test(l)).join('\n');
    for (const f of changed) {
      if (Object.hasOwn(KEEPER_FILES, f)) {
        need(existsSync(f) && git('hash-object', '--', f).trim() === KEEPER_FILES[f], `${f} is not as in commit 9bd16328a`);
        need(/^\+.*9bd16328a/m.test(git('diff', 'HEAD', '--', 'docs/DECISIONS.md')), `${f} was taken from 9bd16328a without a line in docs/DECISIONS.md`);
        continue;
      }
      if (ONLY_ADDED.includes(f)) {
        // Against main, not HEAD: a line this branch wrote may be corrected, a line of others may not.
        base ??= git('merge-base', 'origin/main', 'HEAD').trim();
        need(git('diff', '--numstat', base, '--', f).split('\t')[1] === '0', `${f}: a line that is in main was changed or removed; only new lines and lines of this track`);
        if (/DECISIONS|FINDINGS|FABLE_OWED/.test(f)) continue;
      }
      if (patterns.some((re) => re.test(f))) continue;
      if (readsOnly || NEVER.some((re) => re.test(f))) bad.push(`${f} may not be changed by this step`);
      else need(also.includes(f), `${f} is not under "Owns" of ${step}, and no line "Also changed:" of the report names it with its reason`);
    }
    console.log(`scope: ${changed.length} changed files looked at`);
  },

  report(step, ...starts) {
    const t = plain(reportOf(stepOf(step)));
    need(starts.length > 0, 'report <step> <line start>...');
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s.]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer`);
  },

  full(step) {
    stepOf(step);
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    for (const f of [out, vitest]) rmSync(f, { force: true });
    for (const d of ['.tmp', 'autobuild/reports']) mkdirSync(d, { recursive: true });
    const code = codeNow();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadq-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed test files: ${failed.join(', ') || 'none, see the log'} (.tmp/tadq-verify-${step}.log)`);
    need(JSON.stringify(codeNow()) === JSON.stringify(code), 'code changed while it ran: run it again');
    if (bad.length) return;
    writeFileSync(out, `${JSON.stringify({ step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failed: j?.numFailedTests ?? null, head: git('rev-parse', 'HEAD').trim(), code }, null, 1)}\n`);
    console.log(`Verify: exit 0 in ${seconds} s (${j?.testResults?.length ?? 0} test files, ${j?.numTotalTests ?? 0} tests)`);
  },

  verified(step) {
    const f = `autobuild/reports/${stepOf(step)}.verify.json`;
    if (!need(existsSync(f), `${f} is missing: the builder runs "node autobuild/steps/tadq-checks.mjs full ${step}"`)) return;
    const x = json(f);
    if (!x) return;
    need(x.step === step && x.exit === 0 && x.failed === 0, `${f}: step ${x.step}, exit ${x.exit}, failed tests ${x.failed}`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it was not a whole run`);
    need(plain(reportOf(step)).some((l) => l.replace(/[*`]/g, '').startsWith(`Verify: exit 0 in ${x.seconds} s`)), `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const inReview = reviewOf(step) !== '';
    const now = codeNow();
    // In the review the builder's files are committed: only what the reviewer changed is uncommitted.
    const changed = [...new Set([...Object.keys(now), ...(inReview ? [] : Object.keys(x.code))])].filter((k) => now[k] !== x.code[k]).sort();
    if (inReview) for (const k of changed) need(plain(reviewOf(step)).some((l) => l.startsWith('Changed after the full run:') && l.includes(k)), `the review report has no line "Changed after the full run:" that names ${k}`);
    else need(changed.length === 0, `the code changed after the full run (${changed.join(', ')}): run it again`);
    console.log(`verified: ${x.files} test files in ${x.seconds} s${inReview && changed.length ? `; changed by the review since: ${changed.join(', ')}` : ''}`);
  },

  planner(step) {
    const line = plain(reportOf(stepOf(step))).some((l) => l.replace(/`/g, '').startsWith('planner: waits for TADA'));
    const there = existsSync(PLANNER);
    need(there !== line, there ? `${PLANNER} exists: "planner: waits for TADA" is no longer true` : `${PLANNER} does not exist and the report lacks the line "planner: waits for TADA"`);
    if (!there) need(spawnSync('git', ['cat-file', '-e', `origin/main:${PLANNER}`]).status !== 0, `${PLANNER} is in origin/main: merge it first`);
  },

  fable(step) {
    const said = plain(reportOf(stepOf(step)));
    const ran = said.map((l) => /^Ran on: (fable|opus)\s*$/.exec(l)?.[1]).find(Boolean);
    const usage = said.map((l) => /^Fable usage: (?:(\d{1,3}) %|unreadable)\s*$/.exec(l)).find(Boolean);
    need(ran, `the report of ${step} lacks the whole line "Ran on: fable" or "Ran on: opus"`);
    need(usage, `the report of ${step} lacks the whole line "Fable usage: <n> %" or "Fable usage: unreadable"`);
    if (ran === 'fable') need(usage?.[1] !== undefined && Number(usage[1]) < 70, `${step} ran on Fable although the usage was not read as under 70 %`);
    if (ran === 'opus') need(lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith(`| TADQ | ${step} |`)), `${step} ran on Opus: autobuild/FABLE_OWED.md needs a line "| TADQ | ${step} | ..."`);
  },

  clean() {
    const gone = lines(git('diff', '--no-renames', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive')).filter((l) => !/\tautobuild\/specs\/TADQ\//.test(l));
    need(gone.length === 0, `files deleted since origin/main:\n${gone.join('\n')}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadq-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadq-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
// The output of `full` ends with its line `Verify: exit 0 …`.
if (name !== 'full') console.log(`tadq-checks ${name}: ok`);
