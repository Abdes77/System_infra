// Gate checks of track TADF2, taken over from autobuild/archive/TADF/steps/tadf-checks.mjs. Owned by the
// plan: agents run it, never edit it. From the repository root: node autobuild/steps/tadf2-checks.mjs <command>
//   req <id...>              prints requirements of autobuild/SPEC.md (reading aid): req Q41.1546 Q41.1548
//   free                     nothing of the track names a missing need or adds a file where one will build
//   needs                    the needs are in origin/main and in this checkout (steps after the pause)
//   untouched                wire.ts, registry.ts and account-of.ts of the wire equal origin/main
//   scope <step>             only the paths under "## Owns" of the step's brief changed
//   tests <file...>          each file exists, is collected, and every test in it passes
//   types                    tsc over the track's own code and tests in packages/server (no other gate types tests)
//   report <step> <label...> the report has each label at the start of a line, with an answer
//   verified <step>          the report has the one line "Verify: exit 0"
//   deleted                  no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    for (const id of ids) {
      const part = text.split(/\n(?=\*\*Q41\.\d{4} |#{2,3} )/).find((p) => p.startsWith(`**${id} `));
      if (part) console.log(`${part.trim()}\n`);
      else bad.push(`${id} is not in autobuild/SPEC.md`);
    }
  },

  free() {
    const kernel = /@erp\/ads(?![\w-])/;
    const folder = /(?:src|test)\/advertising\/(?!platforms\/meta(?:\/|['"`]))/;
    for (const f of ofTrack()) {
      if (/^(autobuild|docs)\//.test(f) || !existsSync(f)) continue;
      const others = /^packages\/server\/(src|test)\/advertising\//.test(f) && !f.startsWith(`${P}/`) && !f.startsWith(`${PT}/`);
      if (others || /^(packages\/ads|packages\/ads-text|tools\/ads|tools\/kpi)\//.test(f)) bad.push(`${f} stands where a need builds`);
      if (!/\.([cm]?[jt]sx?|json)$/.test(f)) continue;
      const text = read(f);
      if (kernel.test(text) || (f === '.dependency-cruiser.cjs' && /T\('ads'\)/.test(text))) bad.push(`${f} names @erp/ads, which is not in main`);
      if (/\.json$/.test(f)) continue;
      if (folder.test(text)) bad.push(`${f} names a folder below advertising/ that is not in main`);
      for (const [, to] of text.matchAll(/\b(?:from|import|require)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const at = join(dirname(f), to);
        if (/^packages\/server\/(src|test)\/advertising\//.test(at) && !at.startsWith(`${P}/`) && !at.startsWith(`${PT}/`)) bad.push(`${f} imports ${to}, which is not in main`);
      }
    }
  },

  needs() {
    for (const [track, f] of Object.entries(NEEDS)) {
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
    const text = read(`autobuild/reports/${step}.md`);
    for (const l of labels) if (!under(text, l)) bad.push(`autobuild/reports/${step}.md has no "${l}" with an answer (write "none")`);
  },

  verified(step) {
    const found = read(`autobuild/reports/${step}.md`).split('\n').filter((l) => l.startsWith('Verify:'));
    if (found.length !== 1 || found[0].trimEnd() !== 'Verify: exit 0') bad.push(`autobuild/reports/${step}.md needs the one line "Verify: exit 0" (found: ${found.join(' / ') || 'none'})`);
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
if (name !== 'req') console.log(`tadf2-checks ${name}: ok`);
