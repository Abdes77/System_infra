// Gate checks of track TADR. Owned by the plan: agents run it, never edit it. From the repository root:
//   node autobuild/steps/tadr-checks.mjs <command> [arguments]
//   req <id...>              prints requirements of autobuild/SPEC.md, or one point: req Q41.1509 Q41.1519.4 (reading aid)
//   phases                   the three phases of verify (typecheck, lint, check) side by side; red when one is red
//   tests <path...>          one vitest process over files and folders: each named file is collected, every test passes
//   quick <path...>          `phases` and `tests <path...>` side by side (measured together: 89 s; one after the other: 190 s)
//   types                    tsc over the track's own tests and pure files (no gate of the repository types tests)
//   free                     no file of the track names or imports what is not in main yet (steps marked [free])
//   needs                    TADS and TADM (and the kernel, TADK) are in origin/main and in this checkout (steps after the pause)
//   scope <step>             only the paths under "## Owns" of the step's brief changed; shared documents only grew
//   report <step> <label...> the report has each label at the start of a line, with an answer
//   start <step>             begins the full `pnpm verify` in the background, alone; its log is .tmp/tadr-verify-<step>.log
//   wait <step>              waits up to 9 minutes for its end and says how it stands; run it again until it has ended
//   verified <step>          the report has the one line "Verify: exit 0", and the log and the record of the run say so
//   kpis <step> <KPI...>     the readings this step recorded in kpi.json and docs/KPI_LOG.md passed
//   deleted                  no file outside autobuild/archive was deleted since origin/main
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = join(dirname(self), '..', '..');
process.chdir(root);
const A = 'packages/server/src/advertising';
const AT = 'packages/server/test/advertising';
/** Short forms of the briefs. */
const SHORT = { 'P/': `${A}/platforms/`, 'PS/': `${AT}/platforms/shared/`, 'CAP/': `${A}/capacity/`, 'CT/': `${AT}/capacity/`, 'KB/': 'tools/kpi/ads-bindings/' };
const NEEDS = {
  TADK: ['packages/ads/src/index.ts'],
  TADS: ['binding.ts', 'core/steps.ts', 'core/send.ts', 'changes/claim.ts', 'accounts/connect.ts'].map((f) => `${A}/${f}`),
  TADM: ['managed/settings.ts', 'managed/create.ts', 'managed/deposit-job.ts'].map((f) => `${A}/${f}`),
};
/** Test files of one full run; it had 2,489 on 25 December 2026. */
const LEAST_FILES = 2300;

const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const lines = (text) => text.split('\n').filter(Boolean);
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const uncommitted = () => lines(git('status', '--porcelain', '-uall', '--no-renames')).map((l) => l.slice(3).replace(/^"|"$/g, ''));
/** Changed by the track: against the merge base with origin/main, the working tree included. */
const ofTrack = () => {
  const base = git('merge-base', 'HEAD', 'origin/main').trim();
  return [...new Set([...lines(git('diff', '--name-only', '--no-renames', base)), ...uncommitted()])].sort();
};
const long = (path) => {
  const short = Object.keys(SHORT).find((s) => path.startsWith(s));
  return short ? SHORT[short] + path.slice(short.length) : path;
};
const reviewed = (step) => existsSync(`autobuild/reports/${step}.review.md`);
const isCode = (f) => !/^(autobuild|docs)\//.test(f) && !f.endsWith('.md');
/** The instant of the newest change of code: the last commit that holds some, or a file not committed yet. */
const newestCode = () => Math.max(
  Number(git('log', '-1', '--no-merges', '--format=%ct', '--', '.', ':!autobuild', ':!docs', ':!*.md').trim()) * 1000,
  ...uncommitted().filter((f) => isCode(f) && existsSync(f)).map((f) => statSync(f).mtimeMs),
);
const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])) : []);
const logOf = (step) => `.tmp/tadr-verify-${step}.log`;
const recordOf = (step) => `.tmp/tadr-full-${step}.json`;
const ended = (step) => /^TADR-EXIT (\d+)$/m.exec(read(logOf(step)))?.[1] ?? null;

/** The text behind a label: the rest of its line and what follows, up to the next label or heading. */
function under(text, label) {
  const out = [];
  let on = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^[\s>*_#-]+/, '');
    if (line.startsWith(label)) { out.push(line.slice(label.length)); on = true; continue; }
    if (/^#/.test(raw) || /^[A-Z][A-Za-z0-9 ()]*:/.test(raw)) on = false;
    if (on) out.push(raw);
  }
  return out.join('\n').replace(/[*_`\s]/g, '');
}

/** The other heavy commands that run on this machine: a full verify has the container to itself. */
function others() {
  const r = spawnSync('ps', ['-A', '-o', 'pid=,args='], { encoding: 'utf8' });
  return lines(r.stdout ?? '').filter((l) => /(tools\/verify\.mjs|vitest\/vitest\.mjs|vitest run|playwright test|tools\/kpi\/|turbo run|tools\/checks\/run\.mjs)/.test(l) && !l.includes('tadr-checks.mjs') && !/\bps -A\b/.test(l));
}

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md') || read('autobuild/archive/TADR/SPEC.md');
    for (const asked of ids) {
      const [, id, point] = /^(Q41\.\d{4})(?:\.(\d+))?$/.exec(asked) ?? [];
      const whole = text.split(/\n(?=\*\*Q41\.\d{4} |#{2,3} |<!-- )/).find((p) => p.startsWith(`**${id} `));
      const part = point ? whole?.split(/\n(?=\d+\. )/).find((p) => p.startsWith(`${point}. `)) : whole;
      if (part) console.log(`${point ? `${id}, point ` : ''}${part.trim()}\n`);
      else bad.push(`${asked} is not in autobuild/SPEC.md`);
    }
  },

  async phases() {
    // `--only` runs `ensure` and one phase; the three write nothing the others read (measured: 101 s together).
    const names = ['typecheck', 'lint', 'check'];
    const done = await Promise.all(names.map((name) => new Promise((resolve) => {
      let out = '';
      const child = spawn('node', ['tools/verify.mjs', '--only', name], { stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
      child.on('close', (code) => resolve({ name, code, out }));
      child.on('error', (e) => resolve({ name, code: 1, out: e.message }));
    })));
    for (const { name, code, out } of done) {
      if (code === 0) { console.log(`${name}: exit 0`); continue; }
      console.log(out.split('\n').filter((l) => !/fails as expected/.test(l)).slice(-80).join('\n'));
      bad.push(`node tools/verify.mjs --only ${name} ended with ${code}`);
    }
  },

  async tests(...given) {
    const paths = given.map(long);
    if (paths.length === 0) return bad.push('tests <path...>');
    const missing = paths.filter((f) => !existsSync(f));
    if (missing.length) return bad.push(`missing: ${missing.join(', ')}`);
    const out = `.tmp/tadr-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const code = await new Promise((resolve) => {
      const child = spawn('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: ['ignore', 'inherit', 'inherit'] });
      child.on('close', resolve);
      child.on('error', () => resolve(1));
    });
    const ran = existsSync(out) ? JSON.parse(read(out)).testResults : [];
    rmSync(out, { force: true });
    if (code !== 0) bad.push(`vitest ended with ${code}`);
    for (const p of paths) {
      const found = ran.map((x) => ({ name: relative(root, x.name), all: x.assertionResults })).filter(({ name }) => name === p || name.startsWith(`${p.replace(/\/$/, '')}/`));
      if (!found.some(({ all }) => all.length)) bad.push(`${p}: no test was collected`);
      for (const { name, all } of found) for (const t of all) if (t.status !== 'passed') bad.push(`${name}: "${t.fullName}" is ${t.status}`);
    }
  },

  async quick(...paths) {
    const phases = commands.phases();
    // The phases look at the databases in their first second; vitest may rebuild grown test databases, so it comes after.
    await new Promise((r) => setTimeout(r, 5000));
    await Promise.all([phases, commands.tests(...paths)]);
  },

  types() {
    // Only files that exist: before the first step there is nothing to type.
    const include = [`${A}/platforms`, `${A}/capacity`, `${AT}/platforms/shared`, `${AT}/capacity`].filter((d) => walk(d).some((f) => f.endsWith('.ts')));
    if (include.length === 0) return console.log('no TypeScript file of the track yet');
    mkdirSync('.tmp', { recursive: true });
    const config = { extends: '../tsconfig.base.json', compilerOptions: { noEmit: true, types: ['node'], typeRoots: ['../node_modules/@types', '../packages/server/node_modules/@types'] }, include: include.map((d) => `../${d}/**/*.ts`) };
    writeFileSync('.tmp/tadr.tsconfig.json', JSON.stringify(config));
    const r = spawnSync('pnpm', ['exec', 'tsc', '-p', '.tmp/tadr.tsconfig.json'], { encoding: 'utf8' });
    const found = lines(r.stdout).filter((l) => /error TS/.test(l));
    if (r.status !== 0) bad.push(...(found.length ? found.slice(0, 30) : [`tsc ended with ${r.status}: ${r.stdout}${r.stderr}`]));
  },

  free() {
    for (const f of ofTrack()) {
      if (/^(autobuild|docs)\//.test(f) || !existsSync(f) || !/\.([cm]?[jt]sx?|json)$/.test(f)) continue;
      const text = read(f);
      if (/['"]@erp\/ads(\/[^'"]*)?['"]/.test(text)) bad.push(`${f} imports @erp/ads: the server does not depend on it before TADS; a test takes it by relative path`);
      for (const [, to] of text.matchAll(/\b(?:from|import|require)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const at = join(dirname(f), to);
        if (extname(at) !== '' && !existsSync(at)) bad.push(`${f} imports ${to}, which does not exist`);
      }
    }
  },

  needs() {
    for (const [track, files] of Object.entries(NEEDS)) for (const f of files) {
      if (spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status !== 0) bad.push(`${track}: ${f} is not in origin/main (or has another name there: then TADRS04 says so and the plan is corrected)`);
      else if (!existsSync(f)) bad.push(`${track}: ${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope(step) {
    const owns = read(`autobuild/steps/${step}.md`).split(/^## /m).find((p) => p.startsWith('Owns')) ?? '';
    const globs = [...owns.matchAll(/`([^`\s]+)`/g)].map((m) => long(m[1]));
    if (globs.length === 0) bad.push(`autobuild/steps/${step}.md names no path under "## Owns"`);
    const run = [`autobuild/reports/${step}.md`, `autobuild/reports/${step}.review.md`, 'autobuild/state.json'];
    // Shared documents: every step may add lines, none may change a line that is there.
    const grows = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md'];
    // The two test files with known time-outs, only as the keeper repaired them (TADR-common.md, section 3).
    const kept = ['packages/records/test/rollup/store-answer.test.ts', 'packages/records/test/owner/stored-totals.test.ts'];
    const keepers = (f) => kept.includes(f) && spawnSync('git', ['show', `9bd16328a:${f}`], { encoding: 'utf8' }).stdout === read(f);
    for (const f of uncommitted()) {
      if (run.includes(f) || f.startsWith('autobuild/failed/') || keepers(f)) continue;
      if (!grows.includes(f) && !globs.some((g) => f === g || matchesGlob(f, g))) bad.push(`changed outside the step: ${f}`);
      if (/^docs\/.*\.md$|^autobuild\/(FINDINGS|FABLE_OWED)\.md$/.test(f)) {
        const removed = git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] ?? '0';
        if (removed !== '0') bad.push(`${f}: ${removed} lines removed or changed; only add lines`);
      }
    }
  },

  report(step, ...labels) {
    const text = read(`autobuild/reports/${step}.md`);
    for (const l of labels) if (!under(text, l)) bad.push(`autobuild/reports/${step}.md has no "${l}" with an answer (write "none")`);
  },

  start(step) {
    if (!/^TADRS\d\d[a-z]?$/.test(step ?? '')) return bad.push('start <step id>');
    const busy = others();
    if (busy.length) return bad.push(`not started, a full verify runs alone; these run now:\n  ${busy.slice(0, 8).join('\n  ')}`);
    mkdirSync('.tmp', { recursive: true });
    for (const f of [logOf(step), recordOf(step)]) rmSync(f, { force: true });
    const log = openSync(logOf(step), 'a');
    spawn('node', [self, '__run', step], { detached: true, stdio: ['ignore', log, log] }).unref();
    console.log(`started; next: node autobuild/steps/tadr-checks.mjs wait ${step} (again and again until it says how it ended)`);
  },

  __run(step) {
    const from = Date.now();
    const r = spawnSync('pnpm', ['verify'], { stdio: 'inherit' });
    if (existsSync('.tmp/verify/vitest.json')) copyFileSync('.tmp/verify/vitest.json', recordOf(step));
    console.log(`\nverify took ${Math.round((Date.now() - from) / 1000)} s\nTADR-EXIT ${r.status ?? 1}`);
  },

  async wait(step) {
    if (!existsSync(logOf(step))) return bad.push(`${logOf(step)} does not exist: run start first`);
    const until = Date.now() + 540_000;
    while (ended(step) === null && Date.now() < until) await new Promise((r) => setTimeout(r, 3000));
    if (ended(step) === null) return console.log('STILL RUNNING: run this command again');
    console.log(lines(read(logOf(step))).filter((l) => /^\s*FAIL\s|FAILED at|Test Files|^\s+Tests |^verify took|^TADR-EXIT|Test timed out/.test(l)).slice(-60).join('\n'));
    if (existsSync(recordOf(step))) for (const f of JSON.parse(read(recordOf(step))).testResults) if (f.status !== 'passed') console.log(`red: ${relative(root, f.name)}: ${f.assertionResults.filter((t) => t.status === 'failed').map((t) => `"${t.fullName}"`).join(', ') || f.message}`);
  },

  verified(step) {
    const found = read(`autobuild/reports/${step}.md`).split('\n').filter((l) => l.startsWith('Verify:'));
    if (found.length !== 1 || found[0].trimEnd() !== 'Verify: exit 0') bad.push(`autobuild/reports/${step}.md needs the one line "Verify: exit 0" (found: ${found.join(' / ') || 'none'})`);
    // Log and record are the builder's. After the review they may be older than the code, or gone with the container.
    if (reviewed(step)) return;
    if (ended(step) !== '0') bad.push(`${logOf(step)} does not end with "TADR-EXIT 0"`);
    if (!existsSync(recordOf(step))) return bad.push(`${recordOf(step)} is missing: the full verify is started with "start"`);
    const { startTime, testResults } = JSON.parse(read(recordOf(step)));
    if (startTime < newestCode()) bad.push(`code changed after the full verify began: run it again`);
    for (const f of testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${relative(root, f.name)}`);
    if (testResults.length < LEAST_FILES) bad.push(`only ${testResults.length} test files ran in the full run`);
  },

  kpis(step, ...ids) {
    const now = JSON.parse(read('autobuild/kpi.json'));
    const rows = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes(`| ${step} |`));
    for (const id of ids) {
      if (now[id] === undefined) { bad.push(`autobuild/kpi.json has no reading ${id}`); continue; }
      if (now[id].pass !== true) bad.push(`${id}: ${JSON.stringify(now[id].value)} misses ${now[id].target}`);
      if (!rows.some((l) => l.split('|').some((cell) => cell.trim() === id))) bad.push(`docs/KPI_LOG.md has no row of ${step} for ${id}`);
    }
  },

  deleted() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive', ':!autobuild/specs/TADR').trim();
    if (gone) bad.push(`deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadr-checks.mjs ${Object.keys(commands).filter((c) => c !== '__run').join('|')} [arguments]`);
  process.exit(2);
}
try { await commands[name](...args); } catch (e) { bad.push(e.stack ?? e.message); }
if (bad.length) {
  console.error(`tadr-checks ${name} ${args.join(' ')} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
if (!['req', '__run', 'start', 'wait'].includes(name)) console.log(`tadr-checks ${name}: ok`);
