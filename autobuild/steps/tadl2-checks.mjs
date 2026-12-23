// The plan's checks of track TADL2. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadl2-checks.mjs <command> [arguments]
// req <id>...            prints these requirements from autobuild/SPEC.md (reading aid)
// free                   no file of the track names a module that is not in main yet (free steps only)
// needs <track>...       the named tracks (tads tadk tadh tadm tadr tadi tadc) are in origin/main and in this checkout
// scope                  only files the track may touch were changed since the plan; src/wire.ts is the contract file
// cases <step>|--all     the cases of cases/*.json that name this step are asked for by a test as casesFor('<step>')
// casefiles              the seven case files of TADL2S01 are there, and each step whose gate asks for cases has one
// extras <name>...       each name is a member of linkedinAds in src/extras.ts and has build*, answer* and error* fixtures
// fixtures <step>        no fixture of the wire was changed or deleted since the step began: new files only
// report <step> <l>...   the step report has a line that starts with each given text, with an answer behind it
// verified <step>        the step report has the builder's line "Verify: exit 0"
// clean                  no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const WIRE = 'packages/ads-wire-linkedin';
const SRC = 'packages/server/src/advertising/platforms/linkedin';
const TESTS = 'packages/server/test/advertising/platforms/linkedin';

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const run = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const git = (...a) => {
  const r = run(...a);
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
/** The commit the plan was written on: what stands before it is the chain session's. */
const START = 'e51596c8';
/** Files the track itself changed since then: its own commits and the working tree, no merges. */
const changed = () => {
  const files = new Set(lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${START}..HEAD`)));
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) files.add(l.slice(3));
  return [...files].sort();
};

const ALLOWED = [
  /^packages\/ads-wire-linkedin\/(src|test)\//,
  /^packages\/server\/(src|test)\/advertising\/platforms\/linkedin\//,
  /^packages\/server\/src\/advertising\/platforms\/index\.ts$/, /^packages\/server\/src\/advertising\/capacity\/defaults\.ts$/,
  /^packages\/server\/src\/advertising\/changes\/(effect|apply-job|outside|pause-job|refused)\.ts$/,
  /^packages\/server\/src\/advertising\/limits\/guard-input\.ts$/,
  /^packages\/server\/src\/advertising\/transport\/(reach|request|accounts)\.ts$/,
  /^packages\/server\/src\/advertising\/locales\/en\.json$/,
  /^packages\/server\/test\/advertising\//, /^packages\/server\/test\/isolation/,
  /^packages\/server\/package\.json$/, /^\.dependency-cruiser\.cjs$/, /^pnpm-lock\.yaml$/,
  /^tools\/ads\/live-linkedin\.mjs$/, /^tools\/ads\/live\/linkedin/, /^tools\/test\/ads-live-linkedin/,
  /^tools\/kpi\/ads-bindings\//,
  /^THIRD_PARTY\.md$/, /^docs\/acceptance\/suites\.json$/,
  /^docs\/(ARCHITECTURE|HOWTO|RUNBOOK|THREAT_MODEL|DECISIONS|BUILD_REPORT|HUMAN_TODO|KPI_LOG)\.md$/,
  /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_REVIEW\.md|FABLE_OWED\.md|FINDINGS\.md|UI_DEFERRED\.md|steps\/|reports\/|failed\/|archive\/TADL2\/)/,
  /^\.gitignore$/, /^\.claude\/agents\//,
];

const MERGED = {
  tads: ['packages/server/src/advertising/binding.ts', 'packages/server/src/advertising/core/steps.ts', 'packages/server/src/advertising/changes/claim.ts'],
  tadk: ['packages/ads/src/index.ts'],
  tadh: ['packages/server/src/advertising/transport/index.ts', 'packages/server/src/advertising/transport/reach.ts'],
  tadm: ['packages/server/src/advertising/managed'],
  tadr: ['packages/server/src/advertising/platforms/index.ts', 'packages/server/test/advertising/platforms/shared', 'tools/kpi/ads-bindings.mjs'],
  tadi: ['packages/server/src/advertising/leads'],
  tadc: ['packages/server/src/advertising/results'],
};

const cases = () => walk(`${TESTS}/cases`).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(read(f)).cases ?? []);

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      const at = text.indexOf(`**${id} `);
      if (at < 0) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const rest = text.slice(at + 4);
      const end = rest.search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  free() {
    for (const f of [...walk(SRC), ...walk(TESTS), ...walk(`${WIRE}/src`), ...walk(`${WIRE}/test`)].filter((x) => /\.tsx?$/.test(x))) {
      for (const [, spec] of read(f).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const inside = spec.startsWith('.') ? join(f, '..', spec) : null;
        if (spec === '@erp/ads' || spec.startsWith('@erp/ads/')) bad.push(`${f} imports ${spec}: not in main yet`);
        if (inside?.startsWith('packages/server/') && ![SRC, TESTS].some((d) => inside.startsWith(`${d}/`)))
          need(run('cat-file', '-e', `origin/main:${inside}`).status === 0, `${f} imports ${spec}: ${inside} is not in main`);
      }
    }
  },

  needs(...tracks) {
    need(tracks.length > 0 && tracks.every((t) => Object.hasOwn(MERGED, t)), `needs ${Object.keys(MERGED).join('|')}`);
    for (const t of tracks) for (const f of MERGED[t] ?? []) {
      need(run('cat-file', '-e', `origin/main:${f}`).status === 0, `${f} is not in origin/main: ${t.toUpperCase()} is not merged, so this step may not start`);
      need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope() {
    for (const f of changed()) need(ALLOWED.some((re) => re.test(f)), `${f} is not a file of this track`);
    need(createHash('sha256').update(readFileSync(`${WIRE}/src/wire.ts`)).digest('hex') === SUM, `${WIRE}/src/wire.ts is not the contract file`);
  },

  cases(step) {
    const all = cases();
    need(all.length > 0, `${TESTS}/cases holds no case`);
    const asked = new Set(walk(TESTS).filter((f) => f.endsWith('.test.ts')).flatMap((f) => [...read(f).matchAll(/casesFor\(\s*'([^']+)'/g)].map((m) => m[1])));
    const steps = [...new Set(all.map((c) => c.step))].filter((s) => step === '--all' || s === step);
    need(step === '--all' || steps.length > 0, `no case names the step ${step}`);
    for (const s of steps) need(asked.has(s), `no test asks for casesFor('${s}')`);
    console.log(`${all.length} cases; ${steps.map((s) => `${s}: ${all.filter((c) => c.step === s).length}`).join(', ')}`);
  },

  casefiles() {
    for (const f of ['order', 'start', 'killed', 'end-days', 'bids', 'errors', 'attacks']) need(existsSync(`${TESTS}/cases/${f}.json`), `${TESTS}/cases/${f}.json is missing`);
    const named = new Set(cases().map((c) => c.step));
    for (const s of ['06a', '07', '08', '09', '10', '11', '12', '14']) need(named.has(`TADL2S${s}`), `no case names the step TADL2S${s}`);
  },

  extras(...names) {
    need(names.length > 0, 'extras <name>...');
    const members = /linkedinAds[^=]*=\s*Object\.freeze\(\{([\s\S]*?)\}/.exec(read(`${WIRE}/src/extras.ts`))?.[1] ?? '';
    for (const n of names) {
      need(new RegExp(`(^|[\\s,{])${n}\\s*(,|:|$)`).test(members), `${n} is no member of linkedinAds in ${WIRE}/src/extras.ts`);
      const files = walk(`${WIRE}/test/fixtures/${n}`).map((f) => f.split('/').at(-1));
      for (const kind of ['build', 'answer', 'error']) need(files.some((f) => f.startsWith(kind) && f.endsWith('.json')), `${n} has no ${kind}* fixture`);
    }
  },

  fixtures(step) {
    const current = existsSync('autobuild/state.json') ? JSON.parse(read('autobuild/state.json')).current : null;
    const base = current?.id === step && current.base ? current.base : 'HEAD';
    const touched = git('diff', '--name-status', '--no-renames', '--diff-filter=MD', base, '--', `${WIRE}/test/fixtures`).trim();
    need(touched === '', `existing fixtures were changed or deleted (only new files are allowed):\n${touched}`);
  },

  report(step, ...starts) {
    const t = read(`autobuild/reports/${step}.md`).split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer on it`);
  },

  verified(step) {
    need(/^[\s>*_`-]*Verify:[\s*_`]*exit 0\b/m.test(read(`autobuild/reports/${step}.md`)), `autobuild/reports/${step}.md lacks the line "Verify: exit 0 in <s> s"`);
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadl2-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadl2-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (name !== 'req') console.log(`tadl2-checks ${name}: ok`);
