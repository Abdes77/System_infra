// Gate checks of track TADF2, taken over from autobuild/archive/TADF/steps/tadf-checks.mjs. Owned by the
// plan: agents run it, never edit it. From the repository root: node autobuild/steps/tadf2-checks.mjs <command>
//   req <id...>              prints requirements of autobuild/SPEC.md, or one point: req Q41.1546 Q41.1519.4
//   fixtures <operation...>  prints the wire's fixtures of these operations, short (reading aid)
//   free                     nothing of the track names a missing need or adds a file where one will build
//   needs [track...]         these needs (none named: all) are in origin/main and in this checkout
//   untouched                wire.ts, registry.ts and account-of.ts of the wire equal origin/main
//   scope <step>             only the paths under "## Owns" of the step's brief changed
//   tests <file...>          each file exists, is collected, and every test in it passes
//   types                    tsc over the track's own code and tests in packages/server (no other gate types tests)
//   report <step> <label...> the report has each label at the start of a line, with an answer
//   paper <step> [<file>]    all the gate asks of the report, by plan.json; <file>: a copy, before it is handed in
//   verified <step>          the report has the one line "Verify: exit 0", and .tmp/tadf2-verify-<step>.log ends so
//   fullrun <step>           the record of that full run: every test file passed, and it is newer than the code
//   kpis <step> <KPI...>     the readings this step recorded in kpi.json and KPI_LOG.md passed; after --if-core the
//                            KPIs are asked for only when the step changed a file of the core
//   deleted                  no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const WIRE = 'packages/ads-wire-meta';
const P = 'packages/server/src/advertising/platforms/meta';
const PT = 'packages/server/test/advertising/platforms/meta';
const NEEDS = {
  TADS: 'packages/server/src/advertising/binding.ts',
  TADR: 'packages/server/src/advertising/platforms/index.ts',
  TADM: 'packages/server/src/advertising/managed/settings.ts',
  TADH: 'packages/server/src/advertising/transport/reach.ts',
  TADK: 'packages/ads/src/index.ts',
};

const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (text) => text.split('\n').filter(Boolean);
/** Changed since the last commit: the step while it is built, the repairs while it is reviewed. */
const uncommitted = () => lines(git('status', '--porcelain', '-uall', '--no-renames')).map((l) => l.slice(3).replace(/^"|"$/g, ''));
/** Changed by the track: against the merge base with origin/main, the working tree included. */
const ofTrack = () => {
  const base = git('merge-base', 'HEAD', 'origin/main').trim();
  return [...new Set([...lines(git('diff', '--name-only', '--no-renames', base)), ...uncommitted()])].sort();
};

/** Set by `paper`: a copy that is looked at in the place of the report. */
let draft;
const reportOf = (step) => draft ?? `autobuild/reports/${step}.md`;
const reviewed = (step) => existsSync(`autobuild/reports/${step}.review.md`);
const isCode = (f) => !/^(autobuild|docs)\//.test(f) && !f.endsWith('.md');
/** The instant of the newest change of code: the last commit that holds some, or a file not committed yet. */
const newestCode = () => Math.max(
  Number(git('log', '-1', '--no-merges', '--format=%ct', '--', '.', ':!autobuild', ':!docs', ':!*.md').trim()) * 1000,
  ...uncommitted().filter((f) => isCode(f) && existsSync(f)).map((f) => statSync(f).mtimeMs),
);
/** All files of a step, also while its review runs: since the commit it began on. */
const ofStep = (step) => {
  const { current } = existsSync('autobuild/state.json') ? JSON.parse(read('autobuild/state.json')) : {};
  const base = current?.id === step && current.base ? current.base : 'HEAD';
  return [...new Set([...lines(git('diff', '--name-only', '--no-renames', base)), ...uncommitted()])];
};
/** JSON on one line, with Meta's 44 switches of an ad left out. */
const short = (value) => JSON.stringify(value, (k, v) => (k === 'creative_features_spec' ? '...' : v));

/** The text behind a label: the rest of its line and what follows, up to the next label or heading. */
function under(text, label) {
  const out = [];
  let on = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^[\s>*_-]+/, '');
    if (line.startsWith(label)) out.push(line.slice(label.length));
    if (line.startsWith(label)) { on = true; continue; }
    if (/^#/.test(raw) || /^[A-Z][A-Za-z0-9 ()]*:/.test(raw)) on = false;
    if (on) out.push(raw);
  }
  return out.join('\n').replace(/[*_`\s]/g, '');
}

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const asked of ids) {
      const [, id, point] = /^(Q41\.\d{4})(?:\.(\d+))?$/.exec(asked) ?? [];
      const whole = text.split(/\n(?=\*\*Q41\.\d{4} |#{2,3} )/).find((p) => p.startsWith(`**${id} `));
      const part = point ? whole?.split(/\n(?=\d+\. )/).find((p) => p.startsWith(`${point}. `)) : whole;
      if (part) console.log(`${point ? `${id}, point ` : ''}${part.trim()}\n`);
      else bad.push(`${asked} is not in autobuild/SPEC.md`);
    }
  },

  fixtures(...names) {
    for (const name of names) {
      const dir = `${WIRE}/test/fixtures/${name}`;
      if (!existsSync(dir)) { bad.push(`${dir} does not exist`); continue; }
      for (const f of readdirSync(dir).sort()) {
        const { page, read: day, confirmed, note, ctx, input, request, response, value, error } = JSON.parse(read(`${dir}/${f}`));
        console.log(`== ${name}/${f} (confirmed ${confirmed}, ${day}) ${page}\n   note: ${note}\n   input: ${short(input)}${ctx ? ` ctx: ${short(ctx)}` : ''}`);
        if (request) console.log(`   ${request.method} ${request.url}\n   body: ${short(request.body)}`);
        else console.log(`   ${response.status} ${short(response.body ?? response.bodyText)}\n   -> ${short(value ?? error)}`);
      }
    }
  },

  free() {
    // What stands in origin/main is no missing need any more (TADH and TADK since fccd63fb6).
    const inMain = (f) => spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status === 0;
    const doorStep = /^packages\/server\/(src|test)\/advertising\/transport\/(accounts|meta-lead-id\.test|reach\.test|reduces\.test)\.ts$/;
    const kernel = /@erp\/ads(?![\w-])/;
    const folder = /(?:src|test)\/advertising\/(?!platforms\/meta(?:\/|['"`]))([\w-]*)/g;
    for (const f of ofTrack()) {
      if (/^(autobuild|docs)\//.test(f) || !existsSync(f)) continue;
      if (doorStep.test(f) && inMain(NEEDS.TADH)) continue;
      const others = /^packages\/server\/(src|test)\/advertising\//.test(f) && !f.startsWith(`${P}/`) && !f.startsWith(`${PT}/`);
      if (others || /^(packages\/ads|packages\/ads-text|tools\/ads|tools\/kpi)\//.test(f)) bad.push(`${f} stands where a need builds`);
      if (!/\.([cm]?[jt]sx?|json)$/.test(f)) continue;
      const text = read(f);
      if ((kernel.test(text) && !inMain(NEEDS.TADK)) || (f === '.dependency-cruiser.cjs' && /T\('ads'\)/.test(text))) bad.push(`${f} names @erp/ads, which is not in main`);
      if (/\.json$/.test(f)) continue;
      for (const [, name] of text.matchAll(folder)) if (!name || !inMain(`packages/server/src/advertising/${name}`)) bad.push(`${f} names advertising/${name}, which is not in main`);
      for (const [, to] of text.matchAll(/\b(?:from|import|require)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const at = join(dirname(f), to);
        if (/^packages\/server\/(src|test)\/advertising\//.test(at) && !at.startsWith(`${P}/`) && !at.startsWith(`${PT}/`) && !inMain(at)) bad.push(`${f} imports ${to}, which is not in main`);
      }
    }
  },

  needs(...tracks) {
    for (const t of tracks) if (!Object.hasOwn(NEEDS, t)) bad.push(`${t} is no need`);
    for (const [track, f] of Object.entries(NEEDS)) {
      if (tracks.length && !tracks.includes(track)) continue;
      if (spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status !== 0) bad.push(`${track}: ${f} is not in origin/main, so this step may not start`);
      else if (!existsSync(f)) bad.push(`${track}: ${f} is not in this checkout: merge origin/main first`);
    }
  },

  untouched() {
    for (const f of ['wire', 'registry', 'account-of'].map((n) => `${WIRE}/src/${n}.ts`)) {
      if (read(f) !== git('show', `origin/main:${f}`)) bad.push(`${f} differs from origin/main`);
    }
  },

  scope(step) {
    const owns = read(`autobuild/steps/${step}.md`).split(/^## /m).find((p) => p.startsWith('Owns')) ?? '';
    const globs = [...owns.matchAll(/`([^`\s]+)`/g)].map((m) => m[1].replace(/^PT\//, `${PT}/`).replace(/^P\//, `${P}/`));
    if (globs.length === 0) bad.push(`autobuild/steps/${step}.md names no path under "## Owns"`);
    const run = [`autobuild/reports/${step}.md`, `autobuild/reports/${step}.review.md`, 'autobuild/state.json'];
    // Shared documents: every step may add lines at the end, none may change a line that is there.
    const added = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md'];
    for (const f of uncommitted()) {
      if (run.includes(f) || f.startsWith('autobuild/failed/')) continue;
      if (!added.includes(f) && !globs.some((g) => f === g || matchesGlob(f, g))) bad.push(`changed outside the step: ${f}`);
      if (/^docs\/.*\.md$|^autobuild\/(FINDINGS|FABLE_OWED)\.md$/.test(f)) {
        const removed = git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] ?? '0';
        if (removed !== '0') bad.push(`${f}: ${removed} lines removed or changed; only add lines`);
      }
    }
  },

  tests(...files) {
    if (files.length === 0) return bad.push('tests <file...>');
    const missing = files.filter((f) => !existsSync(f));
    if (missing.length) return bad.push(`missing: ${missing.join(', ')}`);
    const out = `.tmp/tadf2-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const ran = existsSync(out) ? JSON.parse(read(out)).testResults : [];
    rmSync(out, { force: true });
    if (r.status !== 0) bad.push(`vitest ended with ${r.status}`);
    for (const f of files) {
      const found = ran.find((x) => relative(root, x.name) === f);
      if (!found?.assertionResults.length) bad.push(`${f}: no test was collected`);
      for (const t of found?.assertionResults ?? []) if (t.status !== 'passed') bad.push(`${f}: "${t.fullName}" is ${t.status}`);
    }
  },

  types() {
    mkdirSync('.tmp', { recursive: true });
    const config = { extends: '../tsconfig.base.json', compilerOptions: { types: ['node'], typeRoots: ['../node_modules/@types', '../packages/server/node_modules/@types'] }, include: [`../${P}/**/*.ts`, `../${PT}/**/*.ts`] };
    writeFileSync('.tmp/tadf2.tsconfig.json', JSON.stringify(config));
    const r = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '-p', '.tmp/tadf2.tsconfig.json'], { encoding: 'utf8' });
    const mine = lines(r.stdout).filter((l) => /error TS/.test(l));
    if (r.status !== 0) bad.push(...(mine.length ? mine.slice(0, 30) : [`tsc ended with ${r.status}: ${r.stdout}${r.stderr}`]));
  },

  report(step, ...labels) {
    const file = reportOf(step);
    const text = read(file);
    for (const l of labels) if (!under(text, l)) bad.push(`${file} has no "${l}" with an answer (write "none")`);
  },

  paper(step, copy) {
    const found = JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === step);
    if (!found) return bad.push(`${step} is no step of autobuild/plan.json`);
    draft = copy;
    if (!existsSync(reportOf(step))) return bad.push(`${reportOf(step)} does not exist`);
    if (!/^STATUS: (DONE|BLOCKED)$/.test(read(reportOf(step)).split('\n')[0])) bad.push(`${reportOf(step)}: line 1 must be STATUS: DONE or STATUS: BLOCKED`);
    for (const check of found.checks) {
      const [, name, rest] = /^node autobuild\/steps\/tadf2-checks\.mjs (report|verified|fullrun) \S+(.*)$/.exec(check.cmd ?? check) ?? [];
      if (name) commands[name](step, ...[...rest.matchAll(/'([^']+)'/g)].map((m) => m[1]));
    }
  },

  verified(step) {
    const file = reportOf(step);
    const found = read(file).split('\n').filter((l) => l.startsWith('Verify:'));
    if (found.length !== 1 || found[0].trimEnd() !== 'Verify: exit 0') bad.push(`${file} needs the one line "Verify: exit 0" (found: ${found.join(' / ') || 'none'})`);
    // The log is the builder's. After the review it may be older than the code, or gone with the container.
    if (reviewed(step)) return;
    const log = `.tmp/tadf2-verify-${step}.log`;
    if (read(log).trimEnd().split('\n').at(-1) !== 'TADF2-EXIT 0') bad.push(`${log} does not end with "TADF2-EXIT 0"`);
    else if (statSync(log).mtimeMs < newestCode()) bad.push(`code changed after ${log}: run the full verify again`);
  },

  fullrun(step) {
    // A copy: every "verify.mjs --only" empties .tmp/verify, the gate's own three phases too.
    const file = `.tmp/tadf2-full-${step}.json`;
    if (!existsSync(file)) { if (!reviewed(step)) bad.push(`${file} is missing: copy .tmp/verify/vitest.json there right after the full run`); return; }
    const { startTime, testResults } = JSON.parse(read(file));
    if (!reviewed(step) && startTime < newestCode()) bad.push('the full run is older than the newest change of code');
    for (const f of testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${relative(root, f.name)}`);
    if (testResults.length < 1200) bad.push(`only ${testResults.length} test files ran; main has about 1,300`);
    for (const dir of [WIRE, PT]) if (!testResults.some((f) => relative(root, f.name).startsWith(`${dir}/`))) bad.push(`the full run holds no test below ${dir}`);
  },

  kpis(step, ...ids) {
    if (ids[0] === '--if-core') {
      const core = /^packages\/server\/src\/advertising\/(?!platforms\/meta\/|capacity\/)/;
      if (!ofStep(step).some((f) => core.test(f))) return console.log('no file of the core changed');
      ids.shift();
    }
    const now = JSON.parse(read('autobuild/kpi.json'));
    const log = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes(`| ${step} |`));
    for (const id of ids) {
      // A reading of one platform may carry its name behind the id (KAD26:meta); then that one counts.
      const keys = Object.keys(now).filter((k) => k === id || (k.startsWith(`${id}:`) && k.includes('meta')));
      const key = keys.find((k) => k !== id) ?? keys[0];
      if (!key) { bad.push(`autobuild/kpi.json has no reading ${id}`); continue; }
      if (now[key].pass !== true) bad.push(`${key}: ${short(now[key].value)} misses ${now[key].target}`);
      if (!log.some((l) => l.split('|').some((cell) => cell.trim() === id || cell.trim() === key))) bad.push(`docs/KPI_LOG.md has no row of ${step} for ${id}`);
    }
    if (ids.includes('K6')) {
      const start = JSON.parse(git('show', 'origin/main:autobuild/kpi.json')).K6.value.shellKb;
      if (!(now.K6?.value?.shellKb <= start + 1)) bad.push(`K6: the shell has ${now.K6?.value?.shellKb} kB, ${start} kB on origin/main`);
    }
  },

  deleted() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    if (gone) bad.push(`deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadf2-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadf2-checks ${name} ${args.join(' ')} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
if (name !== 'req' && name !== 'fixtures') console.log(`tadf2-checks ${name}: ok`);
