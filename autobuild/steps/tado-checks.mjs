// The checks of track TADO that no command of the repository makes. Plain Node.
//   node autobuild/steps/tado-checks.mjs <command>
// req <Q41.19xx>...   prints requirements of autobuild/SPEC.md in full (reading aid)
// needs <track>...    what tadh tads tadm tadg tadb bring is in origin/main and in this checkout
// scope [cases]       the track changed no file it may never change; the step left briefs, spec and (without "cases") the cases alone
// protected <step>    every path under `protect` of the plan is in HEAD: with one unknown path the guard of ab.mjs protects nothing
// tests <path>...     `pnpm test` of these paths: each one exists and ran, all green, nothing skipped in our folder
// answers             TADOS01's report answers every question of TADO-names.md with a file:line that exists, or MISSING
// save <step>         a full `pnpm verify` to its end; only after exit 0: autobuild/reports/<step>.verify.json and, in the
//                     report when it is there, the line `Verify: exit 0 in <s> s (...)`
// verified <step>     that record is of a green full run on all code as it is now, and the report carries its line
// once <step> "<cmd>" runs a slow command; a green record for the same command on exactly the same code counts instead
// since [closed]      what changed in money and permission files after the reviews of TADOS11 and TADOS14: TADOS18's report names each
//                     file; closed: a Fable review of it or its line in FABLE_OWED.md is there
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const gitEnv = (env, ...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const git = (...a) => gitEnv({}, ...a);
const lines = (t) => t.split('\n').filter(Boolean);
const uncommitted = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))
  .map((l) => l.slice(3).replace(/^"|"$/g, '')).sort();
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const isTest = (f) => /(^|\/)test\/|\.test\.[a-z]+$/.test(f);
const blobs = (text, at) => Object.fromEntries(lines(text).map((l) => { const [meta, f] = l.split('\t'); return [f, meta.split(' ')[at]]; }).filter(([f]) => isCode(f)));
/** Every code file of the checkout with its blob id, committed or not. */
const tree = () => {
  mkdirSync('.tmp', { recursive: true });
  const index = `${process.cwd()}/.tmp/tado-index-${process.pid}`;
  copyFileSync(git('rev-parse', '--git-path', 'index').trim(), index);
  try {
    gitEnv({ GIT_INDEX_FILE: index }, 'add', '-A', '--', '.');
    return blobs(gitEnv({ GIT_INDEX_FILE: index }, 'ls-files', '-s'), 1);
  } finally { rmSync(index, { force: true }); rmSync(`${index}.lock`, { force: true }); }
};
const committed = (at) => blobs(git('ls-tree', '-r', at), 2);
const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();
const hashOf = (x) => createHash('sha256').update(JSON.stringify(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex');
const stepOf = (s) => { if (!/^TADOS\d\d[a-z]?$/.test(s ?? '')) throw new Error('a step id is needed, such as TADOS03'); return s; };
const LINE = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s/m;

const NEEDS = {
  tadh: /^packages\/db\/migrations\/platform\/410[01]_/, tads: /^packages\/db\/migrations\/(platform|tenant)\/411\d_/,
  tadm: /^packages\/db\/migrations\/platform\/412\d_/, tadg: /^packages\/ads-wire-google\/src\/wire\.ts$/,
  tadb: /^packages\/ads-wire-microsoft\/src\/wire\.ts$/,
};
/** "Never edited" of the spec, and what builder rules and chain E's difference 3 forbid. */
const NEVER = [
  /^packages\/server\/src\/advertising\//, /^packages\/ads(-[a-z-]+)?\//, /^apps\/client\//, /^templates\//, /^tools\/checks\//,
  /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^packages\/db\/migrations\/(?!(platform|tenant)\/418\d_)/,
  /^autobuild\/(specs|kit|tracks|archive)\//, /^autobuild\/(CHAIN[A-Z_]*|COORDINATION|RULES|PLANNING|ORCHESTRATOR)\.md$/, /^autobuild\/(ab|coord|tracks)\.(mjs|json)$/,
];

const CASES = /^packages\/server-admin\/test\/advertising\/overview\/cases(\/|[a-z-]*\.test\.ts$)/;
/** What the two Fable reviews read, and the review after which a change counts. */
const JUDGED = {
  TADOS11: ['packages/server-admin/src/advertising/{switch,stop-progress,write-tenant,read-tenant}.ts', 'packages/server-admin/src/fleet/ads-overview.ts', 'tools/ads/platform-switch.mjs'],
  TADOS14: ['packages/server-admin/src/procedures/advertising/{overview,platforms,tenant}.ts', 'packages/api-contract-admin/src/advertising/{overview,platforms}.ts', 'packages/server-admin/src/advertising/{read-tenant,write-tenant,change-index,improve}.ts', 'packages/server-admin/src/fleet/ads-overview.ts', 'packages/server-admin/src/audit.ts'],
};
const spread = (g) => { const m = /^(.*)\{(.*)\}(.*)$/.exec(g); return m ? m[2].split(',').map((x) => m[1] + x + m[3]) : [g]; };

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      const at = text.indexOf(`**${id} `);
      if (at < 0) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const end = text.slice(at + 4).search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  needs(...what) {
    need(what.length > 0, `needs ${Object.keys(NEEDS).join('|')}`);
    const main = lines(git('ls-tree', '-r', '--name-only', 'origin/main'));
    for (const w of what) {
      if (!Object.hasOwn(NEEDS, w)) { bad.push(`needs: unknown "${w}"`); continue; }
      const found = main.filter((f) => NEEDS[w].test(f));
      need(found.length > 0, `${w.toUpperCase()} is not in origin/main (no file like ${NEEDS[w].source})`);
      for (const f of found) need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope(what) {
    const base = git('merge-base', 'origin/main', 'HEAD').trim();
    // The branch began at the chain session's commit, whose files under autobuild/ are not the track's.
    const mine = new Set([...lines(git('diff', '--name-only', '--no-renames', base, '--', '.', ':!autobuild')), ...uncommitted()]);
    for (const f of mine) need(!NEVER.some((re) => re.test(f)), `${f} may not be changed by this track`);
    for (const f of uncommitted()) {
      need(!/^autobuild\/(steps\/|SPEC\.md$|plan\.json$)/.test(f), `${f} belongs to the session: put it back and say in the report what is wrong with it`);
      need(what === 'cases' || !CASES.test(f), `${f} is a case: put it back; a wrong case is STATUS: BLOCKED`);
    }
    console.log(`scope: ${mine.size} files read`);
  },

  protected(id) {
    const step = json('autobuild/plan.json')?.steps.find((s) => s.id === stepOf(id));
    need(step, `${id} is not in the plan`);
    for (const p of step?.protect ?? []) need(spawnSync('git', ['cat-file', '-e', `HEAD:${p}`]).status === 0, `protect of ${id}: ${p} is not in HEAD`);
  },

  answers() {
    const report = read('autobuild/reports/TADOS01.md');
    const ids = [...read('autobuild/steps/TADO-names.md').matchAll(/^- (N\d\d):/gm)].map((m) => m[1]);
    need(ids.length >= 20, 'autobuild/steps/TADO-names.md has no list');
    for (const id of ids) {
      const line = new RegExp(`^[\\s>*-]*${id}: *(.+)$`, 'm').exec(report)?.[1] ?? '';
      if (/^MISSING\b/.test(line)) { need(/^Missing:/m.test(report), `${id} is missing, and the report has no "Missing:"`); continue; }
      const places = [...line.matchAll(/([\w./-]+\.(?:ts|sql|mjs|json|cjs|md)):(\d+)/g)];
      need(places.length > 0, `${id} has no answer with file:line`);
      for (const [, f, n] of places) need(existsSync(f) && statSync(f).isFile() && Number(n) >= 1 && read(f).split('\n').length >= Number(n), `${id}: ${f}:${n} does not exist`);
    }
  },

  tests(...paths) {
    need(paths.length > 0, 'tests <path>...');
    const out = `.tmp/tado-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['test', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const ran = (json(out)?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    for (const p of paths) {
      need(ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test file ran' : 'does not exist'}`);
    }
    for (const x of ran.filter((y) => y.file.includes('/advertising/overview/'))) {
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  save(id) {
    const step = stepOf(id);
    const out = `autobuild/reports/${step}.verify.json`;
    const report = `autobuild/reports/${step}.md`;
    const log = `.tmp/tado-verify-${step}.log`;
    rmSync(out, { force: true });
    if (existsSync(report)) writeFileSync(report, read(report).split('\n').filter((l) => !LINE.test(l)).join('\n'));
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const before = tree();
    const at = new Date();
    const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
    const seconds = Math.round((Date.now() - at.getTime()) / 1000);
    const j = json('.tmp/verify/vitest.json');
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (${log})`);
    need(differ(before, tree()).length === 0, 'code changed while it ran: run it again');
    if (bad.length) return;
    const record = { step, at: at.toISOString(), exit: 0, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, hash: hashOf(before), head: git('rev-parse', 'HEAD').trim() };
    // What the step had uncommitted, so that a later look can name what changed; null: deleted.
    record.code = Object.fromEntries(differ(committed(record.head), before).map((k) => [k, before[k] ?? null]));
    writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    const line = `Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`;
    if (existsSync(report)) writeFileSync(report, `${read(report).trimEnd()}\n\n${line}\n`);
    console.log(line);
  },

  verified(id) {
    const step = stepOf(id);
    const f = `autobuild/reports/${step}.verify.json`;
    const x = json(f);
    if (!x) { bad.push(`${f} is missing: run "node autobuild/steps/tado-checks.mjs save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(Number(LINE.exec(read(`autobuild/reports/${step}.md`))?.[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = tree();
    if (hashOf(now) === x.hash) return;
    if (spawnSync('git', ['cat-file', '-e', `${x.head}^{commit}`]).status !== 0) { bad.push('the code is not that of the full run, and its commit is unknown here: run save again'); return; }
    const then = committed(x.head);
    for (const [k, v] of Object.entries(x.code)) { if (v === null) delete then[k]; else then[k] = v; }
    need(hashOf(then) === x.hash, `${f} was edited`);
    const changed = differ(then, now);
    const review = `autobuild/reports/${step}.review.md`;
    const product = changed.filter((k) => !isTest(k));
    need(product.length === 0, `code changed after the full run (${product.join(', ')}): run save again`);
    const said = /^Changed after the full run:.*$/m.exec(read(review))?.[0] ?? '';
    for (const k of changed.filter(isTest)) need(said.includes(k), `${k} changed after the full run: run save again, or, in a review, name it in ${review} on the line "Changed after the full run:"`);
  },
};

commands.once = (id, cmd) => {
  const step = stepOf(id);
  if (!cmd) throw new Error('once <step> "<command>"');
  const file = `autobuild/reports/proof/${createHash('sha256').update(cmd).digest('hex').slice(0, 12)}.json`;
  const before = tree();
  const old = json(file);
  if (old?.cmd === cmd && old.exit === 0 && old.hash === hashOf(before)) {
    console.log(`${cmd}: exit 0 in ${old.seconds} s, recorded ${old.at} in ${old.step} on exactly this code`);
    return;
  }
  rmSync(file, { force: true });
  const at = new Date();
  const r = spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  const seconds = Math.round((Date.now() - at.getTime()) / 1000);
  need(r.status === 0, `${cmd} ended with ${r.status} after ${seconds} s`);
  need(differ(before, tree()).length === 0, 'code changed while it ran: run it again');
  if (bad.length) return;
  mkdirSync('autobuild/reports/proof', { recursive: true });
  writeFileSync(file, `${JSON.stringify({ step, cmd, at: at.toISOString(), exit: 0, seconds, hash: hashOf(before) }, null, 1)}\n`);
};

commands.since = (what) => {
  const changed = new Set();
  const now = tree();
  for (const [step, globs] of Object.entries(JUDGED)) {
    const at = git('log', '-1', '--format=%H', `--grep=^${step}: review$`).trim();
    if (!at) { bad.push(`no commit "${step}: review" is here`); continue; }
    const then = committed(at);
    const files = globs.flatMap(spread).filter((f) => then[f] !== now[f]);
    for (const f of files) changed.add(f);
    if (files.length) console.log(`since the review of ${step}: git diff ${at.slice(0, 12)} -- ${files.join(' ')}`);
  }
  console.log(changed.size ? '' : 'since the Fable reviews: nothing');
  const line = /^[\s>*-]*Since the Fable reviews:.*$/m.exec(read('autobuild/reports/TADOS18.md'))?.[0];
  need(line, 'autobuild/reports/TADOS18.md has no line "Since the Fable reviews:"');
  for (const f of changed) need(line?.includes(f), `the line "Since the Fable reviews:" does not name ${f}`);
  if (what !== 'closed' || changed.size === 0) return;
  need(read('autobuild/reports/TADOS18.fable.md').trim() || /^\| TADO \| TADOS18 \|/m.test(read('autobuild/FABLE_OWED.md')), 'no Fable review of these changes (autobuild/reports/TADOS18.fable.md) and no line "| TADO | TADOS18 |" in autobuild/FABLE_OWED.md');
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) { console.error(`tado-checks: ${Object.keys(commands).join(' | ')}`); process.exit(2); }
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) { console.error(bad.map((b) => `tado-checks ${name}: ${b}`).join('\n')); process.exit(1); }
