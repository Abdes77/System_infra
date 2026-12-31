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
//   apart <path...>          `phases` first, then `tests <path...>` alone: for gates whose tests fail on a busy machine
//   start <step> [name...]   begins the full `pnpm verify`, or the named long commands one after another, in the background and alone;
//                            names: packages (order 1263: all tests of the packages the step touches and of those that use them) KAD2 KAD3 KAD17 KAD48 K1 K2 K4 K6, sample-KAD26 (28, 29, ...), sample-KAD26-plant, KAD48-plant
//   wait <step>              waits up to 9 minutes and says how they stand; run it again until all have ended; red when the run died
//   verified <step>          the full verify of this step passed over exactly the code that stands here. In a review: when the review changed code
//   packaged <step>          as `verified`, for the run `packages`; a passed full verify over the same code counts as well
//   kpis <step> <KPI...>     as `verified` for each named command, and its reading in kpi.json and docs/KPI_LOG.md passed;
//                            `--if <path>` before the KPIs: only when the step changed something below that path
//   deleted                  no file outside autobuild/archive was deleted since origin/main
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const isCode = (f) => !/^(autobuild|docs)\//.test(f) && !f.endsWith('.md');
/** The step's phase, from the orchestrator's state: 'build' or 'review'. */
const phaseOf = (step) => {
  const current = JSON.parse(read('autobuild/state.json') || '{}').current;
  return current?.id === step ? current.phase : 'build';
};
const changedCode = () => uncommitted().filter(isCode);
/** One text for all code as it stands here, committed or not: what a run was made over. Documents and autobuild/ do not count. */
function codeNow() {
  const files = new Map(lines(git('ls-tree', '-r', 'HEAD')).map((l) => { const [meta, f] = l.split('\t'); return [f, meta.split(' ')[2]]; }).filter(([f]) => isCode(f)));
  for (const f of changedCode()) {
    // Git's own hash, so that committing a file changes nothing here.
    if (existsSync(f)) files.set(f, git('hash-object', '--', f).trim());
    else files.delete(f);
  }
  return createHash('sha256').update([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map((e) => e.join(' ')).join('\n')).digest('hex');
}
const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])) : []);
const logOf = (step, name) => `.tmp/tadr-run-${step}-${name}.log`;
const recordOf = (step) => `.tmp/tadr-full-${step}.json`;
const runsOf = (step) => JSON.parse(read(`.tmp/tadr-runs-${step}.json`) || '{}');
const backgroundOf = (step) => `.tmp/tadr-background-${step}.json`;
const BINDINGS = 'node tools/kpi/ads-bindings.mjs';
const LONG = {
  verify: 'pnpm verify',
  KAD2: 'node tools/kpi/ads-server.mjs --only KAD2 --gate',
  KAD3: 'node tools/kpi/ads-server.mjs --only KAD3 --gate',
  KAD17: 'node tools/kpi/ads-managed.mjs --only KAD17 --gate',
  KAD48: `${BINDINGS} --only KAD48 --gate`,
  'KAD48-plant': `${BINDINGS} --only KAD48 --plant all --gate`,
  K1: 'pnpm kpi:k1 --gate', K2: 'pnpm kpi:k2 --gate', K4: 'pnpm kpi:k4 --gate', K6: 'pnpm kpi:k6 --gate',
};
/**
 * The folders whose tests belong to a step (board order 1263): the packages of its changed code and of its "## Owns",
 * every workspace package that depends on one of them, directly or through another, and always `tools/`, whose tests
 * read packages by path without a dependency that would say so.
 */
function foldersOf(step) {
  const owns = read(`autobuild/steps/${step}.md`).split(/^## /m).find((p) => p.startsWith('Owns')) ?? '';
  const touched = [...changedCode(), ...[...owns.matchAll(/`([^`\s]+)`/g)].map((m) => long(m[1]))];
  const all = new Map(lines(git('ls-files', 'packages/*/package.json', 'apps/*/package.json')).map((f) => {
    const j = JSON.parse(read(f));
    return [j.name, { dir: `${dirname(f)}/`, uses: Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }) }];
  }));
  const found = new Set([...all].filter(([, p]) => touched.some((f) => f.startsWith(p.dir))).map(([n]) => n));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [n, p] of all) if (!found.has(n) && p.uses.some((u) => found.has(u))) { found.add(n); grew = true; }
  }
  const tested = (dir) => lines(git('ls-files', dir)).some((f) => /\.test\.tsx?$/.test(f) && !/\.(slow|replica)\.test\./.test(f));
  return [...[...found].map((n) => all.get(n).dir), 'tools/'].filter(tested).sort();
}
const packagesOf = (step) => `.tmp/tadr-packages-${step}.json`;
const commandOf = (name, step) => {
  if (name === 'packages') return `pnpm exec vitest run ${foldersOf(step).join(' ')} --reporter=default --reporter=json --outputFile.json=${packagesOf(step)}`;
  const [, kpi, plant] = /^sample-(KAD\d+)(-plant)?$/.exec(name) ?? [];
  return kpi ? `${BINDINGS} --platform sample --only ${kpi}${plant ? ' --plant all' : ''} --gate` : Object.hasOwn(LONG, name) ? LONG[name] : null;
};
/** The runner of `start` still works; a process that ended and was not reaped does not count. */
const works = (pid) => /tadr-checks\.mjs/.test(read(`/proc/${pid}/cmdline`)) && !/^\d+ \(.*\) Z/s.test(read(`/proc/${pid}/stat`));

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

const processes = () => lines(spawnSync('ps', ['-A', '-o', 'pid=,args='], { encoding: 'utf8' }).stdout ?? '').filter((l) => !/\bps -A\b/.test(l));
/** The other heavy commands that run on this machine: a full verify and a long command have the container to themselves. */
const others = () => processes().filter((l) => /(tools\/verify\.mjs|vitest\/vitest\.mjs|vitest run|playwright test|node tools\/kpi\/|turbo run|tools\/checks\/run\.mjs|tadr-checks\.mjs __run)/.test(l));
/** Said by every command that would work beside a full verify: it empties .tmp/verify and takes the CPUs. */
function notBesideVerify() {
  const full = processes().filter((l) => (/node tools\/verify\.mjs/.test(l) && !/--only/.test(l)) || /tadr-checks\.mjs __run/.test(l));
  if (full.length) throw new Error(`refused: a full verify or a long command runs and has the container to itself:\n  ${full.join('\n  ')}`);
}
/** Whether the run `name` of the step passed over the code as it stands. In a review: only when the review changed code. */
function ranHere(step, name) {
  if (phaseOf(step) === 'review' && changedCode().length === 0) return true;
  const run = runsOf(step)[name];
  const again = `node autobuild/steps/tadr-checks.mjs start ${step}${name === 'verify' ? '' : ` ${name}`}`;
  if (!run) bad.push(`${name}: no run of ${step} is recorded: ${again}`);
  else if (run.code !== 0) bad.push(`${name}: ended with ${run.code ?? 'no exit code'} (${logOf(step, name)})`);
  else if (run.before !== run.after || run.after !== codeNow()) bad.push(`${name}: code changed after its run of ${run.startedAt} began: ${again}`);
  else return true;
  return false;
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
    notBesideVerify();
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
    notBesideVerify();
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

  async apart(...paths) {
    await commands.phases();
    if (!bad.length) await commands.tests(...paths);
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

  async free() {
    const { parseSync } = await import('@swc/core');
    /** The sources of real imports, not of texts that look like one. */
    const sourcesOf = (text, tsx) => {
      const out = [];
      const visit = (node) => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (node === null || typeof node !== 'object') return;
        if (/^(Import|ExportNamed|ExportAll)Declaration$/.test(node.type) && typeof node.source?.value === 'string') out.push(node.source.value);
        if (node.type === 'CallExpression' && (node.callee?.type === 'Import' || node.callee?.value === 'require') && typeof node.arguments?.[0]?.expression?.value === 'string') out.push(node.arguments[0].expression.value);
        Object.values(node).forEach(visit);
      };
      visit(parseSync(text, { syntax: 'typescript', tsx, decorators: true }).body);
      return out;
    };
    for (const f of ofTrack()) {
      if (/^(autobuild|docs)\//.test(f) || !existsSync(f) || !/\.[cm]?[jt]sx?$/.test(f)) continue;
      for (const to of sourcesOf(read(f), f.endsWith('x'))) {
        if (/^@erp\/ads(\/|$)/.test(to)) bad.push(`${f} imports @erp/ads: the server does not depend on it before TADS; a test takes it by relative path`);
        const at = join(dirname(f), to);
        if (to.startsWith('.') && extname(at) !== '' && !existsSync(at)) bad.push(`${f} imports ${to}, which does not exist`);
      }
    }
  },

  needs() {
    for (const [track, files] of Object.entries(NEEDS)) for (const f of files) {
      if (spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status !== 0) bad.push(`${track}: ${f} is not in origin/main (or has another name there: then the track session corrects NEEDS in this file during the pause, from git ls-tree -r origin/main)`);
      else if (!existsSync(f)) bad.push(`${track}: ${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope(step) {
    const owns = read(`autobuild/steps/${step}.md`).split(/^## /m).find((p) => p.startsWith('Owns')) ?? '';
    const globs = [...owns.matchAll(/`([^`\s]+)`/g)].map((m) => long(m[1]));
    if (globs.length === 0) bad.push(`autobuild/steps/${step}.md names no path under "## Owns"`);
    const inReview = phaseOf(step) === 'review';
    const run = [`autobuild/reports/${step}.md`, 'autobuild/state.json', ...(inReview ? [`autobuild/reports/${step}.review.md`] : [])];
    // A reviewer may correct a frozen file that is wrong; the orchestrator's gate names it.
    if (inReview) globs.push(...(JSON.parse(read('autobuild/plan.json')).steps.find((x) => x.id === step)?.protect ?? []).filter((x) => !/^autobuild\//.test(x)).flatMap((x) => [x, `${x}/**`]));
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

  async start(step, ...given) {
    const names = given.length ? given : ['verify'];
    if (!/^TADRS\d\d[a-z]?$/.test(step ?? '')) return bad.push('start <step id> [name...]');
    const unknown = names.filter((n) => commandOf(n, step) === null);
    if (unknown.length) return bad.push(`no such command: ${unknown.join(', ')}; there are packages, ${Object.keys(LONG).join(', ')}, sample-KAD<nn>, sample-KAD<nn>-plant`);
    const busy = others();
    if (busy.length) return bad.push(`not started, these runs have the container to themselves; now there are:\n  ${busy.slice(0, 8).join('\n  ')}`);
    mkdirSync('.tmp', { recursive: true });
    rmSync(backgroundOf(step), { force: true });
    spawn('node', [self, '__run', step, ...names], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 50 && !existsSync(backgroundOf(step)); i++) await new Promise((r) => setTimeout(r, 200));
    if (!existsSync(backgroundOf(step))) return bad.push('the run did not begin');
    console.log(`started: ${names.join(', ')}; next: node autobuild/steps/tadr-checks.mjs wait ${step} (again and again until it says how they ended)`);
  },

  __run(step, ...names) {
    const say = (more) => writeFileSync(backgroundOf(step), JSON.stringify({ pid: process.pid, names, ...more }));
    say({});
    for (const name of names) {
      const file = `.tmp/tadr-runs-${step}.json`;
      const note = (entry) => writeFileSync(file, `${JSON.stringify({ ...runsOf(step), [name]: entry }, null, 1)}\n`);
      const entry = { command: commandOf(name, step), pid: process.pid, startedAt: new Date().toISOString(), before: codeNow(), code: null };
      if (name === 'verify') rmSync(recordOf(step), { force: true });
      if (name === 'packages') rmSync(packagesOf(step), { force: true });
      note(entry);
      const log = openSync(logOf(step, name), 'w');
      const env = { ...process.env, K4_STEP: step, K6_STEP: step, KAD_STEP: step };
      const r = spawnSync('sh', ['-c', entry.command], { stdio: ['ignore', log, log], env });
      if (name === 'verify' && existsSync('.tmp/verify/vitest.json')) copyFileSync('.tmp/verify/vitest.json', recordOf(step));
      note({ ...entry, code: r.status ?? 1, endedAt: new Date().toISOString(), after: codeNow() });
    }
    say({ ended: true });
  },

  async wait(step) {
    if (!existsSync(backgroundOf(step))) return bad.push(`nothing was started for ${step}`);
    const state = () => JSON.parse(read(backgroundOf(step)));
    const until = Date.now() + 540_000;
    while (!state().ended && works(state().pid) && Date.now() < until) await new Promise((r) => setTimeout(r, 3000));
    const { names, pid, ended } = state();
    const runs = runsOf(step);
    for (const name of names) {
      const run = runs[name];
      if (!run?.endedAt) { console.log(`${name}: ${run ? `began ${run.startedAt}, not ended` : 'not begun'}`); continue; }
      console.log(`${name}: exit ${run.code} after ${Math.round((Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000)} s; log ${logOf(step, name)}`);
      const log = lines(read(logOf(step, name)));
      const tests = name === 'verify' ? recordOf(step) : name === 'packages' ? packagesOf(step) : null;
      console.log((tests ? log.filter((l) => /^\s*FAIL\s|FAILED at|Test Files|^\s+Tests |Test timed out/.test(l)) : log).slice(tests ? -60 : -8).join('\n'));
      if (tests && existsSync(tests)) for (const f of JSON.parse(read(tests)).testResults) if (f.status !== 'passed') console.log(`red: ${relative(root, f.name)}: ${f.assertionResults.filter((t) => t.status === 'failed').map((t) => `"${t.fullName}"`).join(', ') || f.message}`);
    }
    if (ended) return;
    if (works(pid)) console.log('STILL RUNNING: run this command again');
    else bad.push(`the run of ${step} died before it ended: start it again`);
  },

  verified(step) {
    if (phaseOf(step) !== 'review') {
      const found = read(`autobuild/reports/${step}.md`).split('\n').filter((l) => l.startsWith('Verify:'));
      if (found.length !== 1 || found[0].trimEnd() !== 'Verify: exit 0') bad.push(`autobuild/reports/${step}.md needs the one line "Verify: exit 0" (found: ${found.join(' / ') || 'none'})`);
    } else if (changedCode().length === 0) return console.log('the review changed no code: the run of the build stands');
    if (!ranHere(step, 'verify')) return;
    if (!existsSync(recordOf(step))) return bad.push(`${recordOf(step)} is missing: the full verify is started with "start"`);
    const { testResults } = JSON.parse(read(recordOf(step)));
    for (const f of testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${relative(root, f.name)}`);
    if (testResults.length < LEAST_FILES) bad.push(`only ${testResults.length} test files ran in the full run`);
  },

  packaged(step) {
    if (phaseOf(step) === 'review' && changedCode().length === 0) return console.log('the review changed no code: the run of the build stands');
    if (runsOf(step).verify?.code === 0 && runsOf(step).verify.after === codeNow()) return commands.verified(step);
    if (phaseOf(step) !== 'review') {
      const found = read(`autobuild/reports/${step}.md`).split('\n').filter((l) => l.startsWith('Packages:'));
      if (found.length !== 1 || found[0].trimEnd() !== 'Packages: exit 0') bad.push(`autobuild/reports/${step}.md needs the one line "Packages: exit 0" (found: ${found.join(' / ') || 'none'})`);
    }
    if (!ranHere(step, 'packages')) return;
    if (!existsSync(packagesOf(step))) return bad.push(`${packagesOf(step)} is missing: the run is started with "start ${step} packages"`);
    const { testResults } = JSON.parse(read(packagesOf(step)));
    const ran = new Set(testResults.map((x) => relative(root, x.name)));
    for (const f of testResults) if (f.status !== 'passed') bad.push(`failed in the run of the packages: ${relative(root, f.name)}`);
    const pending = JSON.parse(read('tools/contract-pending.json'));
    for (const dir of foldersOf(step)) {
      const left = lines(git('ls-files', dir)).filter((f) => /\.test\.tsx?$/.test(f) && !/\.(slow|replica)\.test\./.test(f) && !pending.some((p) => f === p || f.startsWith(`${p}/`)) && existsSync(f) && !ran.has(f));
      // Fixture trees hold files that only look like tests; vitest names what it leaves out in its own configuration.
      const real = left.filter((f) => !/\/fixtures?\//.test(f));
      if (real.length) bad.push(`${dir}: ${real.length} test files did not run, the first: ${real.slice(0, 3).join(', ')}`);
    }
  },

  kpis(step, ...ids) {
    if (ids[0] === '--if') {
      const [, path] = ids.splice(0, 2);
      const { current } = JSON.parse(read('autobuild/state.json') || '{}');
      const base = current?.id === step && current.base ? current.base : 'HEAD';
      const files = [...lines(git('diff', '--name-only', '--no-renames', base)), ...uncommitted()];
      if (!files.some((f) => f.startsWith(path))) return console.log(`nothing below ${path} changed in this step`);
    }
    const now = JSON.parse(read('autobuild/kpi.json'));
    const rows = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes(`| ${step} |`));
    for (const id of ids) {
      ranHere(step, id);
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
try { await commands[name](...args); } catch (e) { bad.push(/^refused/.test(e.message) ? e.message : e.stack ?? e.message); }
if (bad.length) {
  console.error(`tadr-checks ${name} ${args.join(' ')} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
if (!['req', '__run', 'start', 'wait'].includes(name)) console.log(`tadr-checks ${name}: ok`);
