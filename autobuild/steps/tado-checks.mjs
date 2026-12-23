// The checks of track TADO that no command of the repository makes. Plain Node.
//   node autobuild/steps/tado-checks.mjs <command>
// req <Q41.19xx>...   prints requirements of autobuild/SPEC.md in full (reading aid)
// needs <track>...    what tadh tads tadm tadg tadb bring is in origin/main and in this checkout
// scope               the track changed no file it may never change
// tests <path>...     `pnpm test` of these paths: each one exists and ran, all green, nothing skipped in our folder
// save <step>         a full `pnpm verify` to its end; only after exit 0: autobuild/reports/<step>.verify.json and, in the
//                     report when it is there, the line `Verify: exit 0 in <s> s (...)`
// verified <step>     that record is of a green full run on the code as it is now, and the report carries its line
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => (existsSync(f) ? createHash('sha256').update(readFileSync(f)).digest('hex') : null);
const uncommitted = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))
  .map((l) => l.slice(3).replace(/^"|"$/g, '')).sort();
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const isTest = (f) => /(^|\/)test\/|\.test\.[a-z]+$/.test(f);
/** The code files the step has uncommitted: a step is committed only after its gate. */
const codeNow = () => Object.fromEntries(uncommitted().filter(isCode).map((f) => [f, sum(f)]));
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const stepOf = (s) => { if (!/^TADOS\d\d$/.test(s ?? '')) throw new Error('a step id is needed, such as TADOS03'); return s; };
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

  scope() {
    const base = git('merge-base', 'origin/main', 'HEAD').trim();
    // The branch began at the chain session's commit, whose files under autobuild/ are not the track's.
    const mine = new Set([...lines(git('diff', '--name-only', '--no-renames', base, '--', '.', ':!autobuild')), ...uncommitted()]);
    for (const f of mine) need(!NEVER.some((re) => re.test(f)), `${f} may not be changed by this track`);
    console.log(`scope: ${mine.size} files read`);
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
    const code = codeNow();
    const at = new Date();
    const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
    const seconds = Math.round((Date.now() - at.getTime()) / 1000);
    const j = json('.tmp/verify/vitest.json');
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (${log})`);
    need(hashOf(codeNow()) === hashOf(code), 'code changed while it ran: run it again');
    if (bad.length) return;
    const record = { step, at: at.toISOString(), exit: 0, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, hash: hashOf(code), code };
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
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    need(Number(LINE.exec(read(`autobuild/reports/${step}.md`))?.[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = { ...Object.fromEntries(Object.keys(x.code).map((k) => [k, sum(k)])), ...codeNow() };
    const changed = Object.keys(now).filter((k) => now[k] !== x.code[k]).sort();
    if (changed.length === 0) return;
    const review = `autobuild/reports/${step}.review.md`;
    const product = changed.filter((k) => !isTest(k));
    need(product.length === 0, `code changed after the full run (${product.join(', ')}): run save again`);
    const said = /^Changed after the full run:.*$/m.exec(read(review))?.[0] ?? '';
    for (const k of changed.filter(isTest)) need(said.includes(k), `${k} changed after the full run: run save again, or, in a review, name it in ${review} on the line "Changed after the full run:"`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) { console.error(`tado-checks: ${Object.keys(commands).join(' | ')}`); process.exit(2); }
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) { console.error(bad.map((b) => `tado-checks ${name}: ${b}`).join('\n')); process.exit(1); }
