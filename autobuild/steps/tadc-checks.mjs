// The plan's checks of track TADC. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadc-checks.mjs <command> [arguments]
// req <id>...            prints these requirements from autobuild/SPEC.md (reading aid)
// part <n|4.n|5.name>... prints parts of autobuild/steps/TADC-common.md (reading aid)
// names                  prints only the section "TADC: names that differ from the spec" of docs/DECISIONS.md (reading aid)
// provides [<step>...]   prints only Provides: and Deviations: of the step reports (reading aid)
// steps                  ids and titles, * where the gate runs `attacks <step>` (reading aid)
// free                   nothing the track changed uses what is not in main (free steps only)
// needs <what>...        tadk tadh tads tadi tadg tadb consent-event tie-call are in origin/main and in this checkout
// scope <step>           the uncommitted files are those under "Owns" of the brief; others only when the report names them
// tests <path>...        vitest runs these files or folders: each exists and ran, nothing failed, nothing skipped
// attacks <step> | --free | --all   runs the test files that name these cases as resultAttack('<id>') and compares which cases were served
// attacks --complete     the set itself: groups, size, and a step for each case that runs `attacks`
// report <step> <label>...  the step report has text under each label
// save <step> [<step>...]   (track session) one full `pnpm verify` to its end, recorded for each step with a hash of that step's code,
//                        and the line `Verify:` written into each report
// verified <step>        that record says exit 0 and is of the step's code as it is now (or as the reviewer left it)
// reviewer <step>        after the review: it ran on Fable, or on Opus with its line in autobuild/FABLE_OWED.md
// since-review           what changed after the three Fable reviews in the files they named, and correct.ts (a list, no gate)
// late-review            the late Fable review was made when that list is not empty, and nothing in it changed afterwards
// kpi <name>             KAD5 KAD5-planted KAD36 KAD36-planted KAD37 KAD38: a record on the same results/, simulator, migrations and
//                        KPI tool counts, else it is measured now and recorded
// clean                  no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// The checkout this copy of the script lies in, so that a worktree checks itself.
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const ADS = 'packages/server/src/advertising';
const SRC = `${ADS}/results`;
const TESTS = 'packages/server/test/advertising/results';
const CASE_FOLDERS = [`${TESTS}/attacks`, `${TESTS}/attacks-added`];
const GROUPS = ['consent', 'twice', 'wrong-place', 'leaks', 'shape', 'same-person', 'erasure', 'lying-platform'];
const MIN_CASES = 110;
const ADDED_CASES = 12;
const LAST_ATTACK_STEP = 'TADCS15';
/** Written before the code: changed by nobody but the builder and the reviewer of the step that made them. */
const FROZEN = [
  ['TADCS02a', new RegExp(`^${TESTS}/attacks/`)],
  ['TADCS02b', new RegExp(`^${TESTS}/(oracle\\.ts$|oracle\\.test\\.ts$|oracle/|planted\\.json$)`)],
];
/** The files each Fable review was asked about; the same names as in the briefs. */
const FABLE = {
  TADCS06: [`${SRC}/binding.ts`, `${SRC}/role.ts`],
  TADCS12b: [...['claim', 'look', 'account', 'send', 'record', 'payload', 'match', 'scan', 'order', 'targets', 'ties', 'bidding'].map((f) => `${SRC}/${f}.ts`),
    'packages/db/migrations/tenant/4160_ads_results.sql', 'packages/db/migrations/platform/4161_ads_results.sql'],
  TADCS14b: ['packages/api-contract-admin/src/advertising/results.ts', 'packages/server-admin/src/procedures/advertising/results.ts', `${SRC}/staff.ts`, `${SRC}/targets.ts`],
};
/** `pnpm verify` takes 1,000 s and more here; one phase alone never takes this long. */
const SHORTEST_FULL_RUN_S = 600;
const STEP = /^TADCS\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
const steps = () => json('autobuild/plan.json')?.steps ?? [];
const place = (id) => steps().findIndex((s) => s.id === id);
const cmds = (s) => (s.checks ?? []).map((c) => c.cmd ?? c);
const reportOf = (id) => read(`autobuild/reports/${id}.md`);
const reviewOf = (id) => read(`autobuild/reports/${id}.review.md`);
const plain = (l) => l.replace(/^[\s>#*_`-]+/, '');

/** The files of the step that is open now: a step is committed only after its gate. */
const uncommitted = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames')).map((l) => l.slice(3).replace(/^"|"$/g, '')).sort();
/** All files of the track: what differs from the commit of main this branch stands on. */
const changed = () => {
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  return [...new Set([...lines(git('diff', '--name-only', '--no-renames', base, '--')), ...uncommitted()])].filter((f) => !f.startsWith('autobuild/')).sort();
};
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const openPhase = (id) => {
  const c = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
  return c?.id === id ? c.phase : null;
};
const inReview = (id) => openPhase(id) === 'review' || reviewOf(id) !== '';

/** The paths in backquotes below "## Owns" of the brief. */
const ownsOf = (id) => {
  const part = read(`autobuild/steps/${id}.md`).split(/^## Owns\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  return [...part.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((p) => p.includes('/') || /\.\w+$/.test(p));
};
const fits = (f, list) => list.some((p) => p === f || matchesGlob(f, p));
const also = (id) => `${reportOf(id)}\n${reviewOf(id)}`.split('\n').map(plain).filter((l) => /^(Also changed|Changed after the full run):/.test(l)).join('\n');
/** Never by a step whose brief does not name the file. */
const NEVER = [
  /^packages\/ads[a-z-]*\//, /^packages\/server\/src\/advertising\/(transport|changes|leads|planner|policies|funds|managed)\//,
  /^packages\/server\/src\/origins\//, /^packages\/records\//, /^packages\/server\/src\/connectors\//, /^packages\/config\/src\/features\.ts$/,
  /^templates\//, /^tools\/checks\//, /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^\.claude\//, /^autobuild\//,
  /^packages\/db\/migrations\/(?!(tenant\/4160|platform\/4161)_)/,
];
const ONLY_ADDED = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md'];

/** What is not in main yet. Read in code without its comments. */
const MISSING = [
  [/@erp\/ads(?:\/|['"`]|-text|-wire-)/, 'a package of advertising'],
  [/\b(?:parseLanding|objectMarker|sameId)\b/, 'TADK'],
  [/\b(?:sendWire\w*|noteRate|ads_pace\w*|ads_alarm\w*|ads_holds|ads_managers)\b/, 'TADH'],
  [/\bads_(?!result)[a-z_]+/, 'a table or function of another track'],
  [/\b(?:adsNow|adsAlarm|mirrorOf|readWire|callWire|adsBinding|noteAsset|noteConversion|registerOutcomeFigures|outcomesOf)\b/, 'TADS'],
  [/\b(?:originsForResults|setOriginConsent|recordOrigin|eraseOrigins|readLeadTarget|record_origins)\b/, 'TADI'],
  [/['"`]advertising\.(?:results|core|leads|google|meta|microsoft|tiktok|linkedin)['"`]/, 'a feature key advertising.*'],
];
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/^\s*--.*$/gm, '');

const NEEDS = {
  tadk: [['packages/ads/src/index.ts', '']],
  tadh: [[`${ADS}/transport/index.ts`, 'sendWire']],
  tads: [[`${ADS}/core/send.ts`, 'callWire'], [`${ADS}/index.ts`, '']],
  tadi: [['packages/server/src/origins/record.ts', 'originsForResults'], [`${ADS}/leads/binding.ts`, '']],
  'tie-call': [[`${ADS}/core/send.ts`, 'tieConversion']],
  tadg: [['packages/ads-wire-google/src/index.ts', '']],
  tadb: [['packages/ads-wire-microsoft/src/index.ts', '']],
};

const KPIS = Object.fromEntries(['KAD5', 'KAD36'].flatMap((k) => [[k, `node tools/kpi/ads-results.mjs --only ${k} --gate`], [`${k}-planted`, `node tools/kpi/ads-results.mjs --only ${k} --plant all --gate`]])
  .concat(['KAD37', 'KAD38'].map((k) => [k, `node tools/kpi/ads-results.mjs --only ${k} --gate`])));

/** Per Fable step: the commit of its review and which of its files changed afterwards. */
const changedSinceReviews = () => Object.fromEntries(Object.entries(FABLE).map(([id, files]) => {
  const seen = git('log', '-1', '--format=%H', `--grep=^${id}: review`).trim() || git('log', '-1', '--format=%H', `--grep=^${id}:`).trim();
  return [id, { seen, files: seen ? lines(git('diff', '--name-only', '--no-renames', seen, 'HEAD', '--', ...files)) : [] }];
}));

const cases = () => CASE_FOLDERS.flatMap(walk).filter((f) => f.endsWith('.json')).map(json).filter(Boolean)
  .flatMap((x) => (x.cases ?? []).map((c) => ({ ...c, group: x.group })));
/** Steps whose gate asks for its own attack cases. */
const starred = () => new Set(steps().filter((s) => cmds(s).some((c) => c.endsWith(`attacks ${s.id}`))).map((s) => s.id));
/** Cases a report handed on: `Moved case: <id> to <step>: <why>`. The last report wins. */
const moved = () => {
  const to = new Map();
  for (const { id } of steps()) {
    for (const m of reportOf(id).matchAll(/^[-*\s]*Moved case: (\S+) to (TADCS\w+): \S/gm)) {
      const later = place(m[2]) > place(id) && place(m[2]) <= place(LAST_ATTACK_STEP) && starred().has(m[2]);
      need(later, `${id} moves case ${m[1]} to ${m[2]}, which is no later step up to ${LAST_ATTACK_STEP} whose gate runs "attacks"`);
      if (later) to.set(m[1], m[2]);
    }
  }
  return to;
};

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

  part(...names) {
    const text = read('autobuild/steps/TADC-common.md');
    const sections = new Map(text.split(/\n(?=## \d\. )/).slice(1).map((t) => [t[3], t.trim()]));
    for (const name of names) {
      const n = name.split('.')[0];
      const sub = name.includes('.') ? name.slice(name.indexOf('.') + 1) : null;
      let out = sections.get(n);
      if (out && sub && n === '4') out = out.split(/\n(?=\d+\. )/).find((t) => t.startsWith(`${sub}. `));
      else if (out && sub) out = out.replace(/\n```\s*$/, '').split(/\n(?=\/\/ [a-z-]+\.ts)/).slice(1).find((t) => t.split('(')[0].includes(`${sub}.ts`));
      if (out) console.log(`${out.trim()}\n`); else bad.push(`TADC-common.md has no part ${name}`);
    }
  },

  names() {
    const t = read('docs/DECISIONS.md').split('\n');
    const at = t.findIndex((l) => /^#+ .*TADC: names that differ from the spec/.test(l));
    if (at < 0) { console.log('docs/DECISIONS.md has no section "TADC: names that differ from the spec" yet: TADCS01 writes it'); return; }
    const end = t.findIndex((l, i) => i > at && /^#+ /.test(l));
    console.log(t.slice(at, end < 0 ? undefined : end).join('\n').trim());
  },

  provides(...ids) {
    for (const id of ids.length ? ids : steps().map((s) => s.id)) {
      if (reportOf(id) === '') continue;
      console.log(`## ${id}`);
      let on = false;
      for (const l of reportOf(id).split('\n')) {
        if (/^[A-Z][\w' ]{1,40}:/.test(plain(l)) || /^#+ /.test(l)) on = /^(Provides|Deviations):?/.test(plain(l));
        if (on && l.trim() !== '') console.log(l);
      }
    }
  },

  steps() {
    for (const s of steps()) console.log(`${s.id}${starred().has(s.id) ? ' *' : ''} ${s.title}`);
  },

  free() {
    const mine = changed().filter((f) => existsSync(f) && /\.(ts|mjs|sql)$/.test(f) && isCode(f)
      && (f.startsWith(`${SRC}/`) || f.startsWith(`${TESTS}/`) || /\/416\d_|ads-result/.test(f)));
    for (const f of mine) {
      const t = bare(read(f));
      for (const [pattern, whose] of MISSING) { const hit = pattern.exec(t); need(!hit, `${f} uses "${hit?.[0]}": ${whose}, which is not in main`); }
      for (const m of t.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const to = relative(process.cwd(), join(process.cwd(), dirname(f), m[1]));
        need(!to.startsWith(`${ADS}/`) || to.startsWith(`${SRC}/`), `${f} imports ${to}, which another track brings`);
      }
      if (f.startsWith(`${SRC}/`)) need(!/Date\.now\b|new Date\(\s*\)|\bnow\(\)/.test(t), `${f} reads a clock: take "now" as an argument`);
    }
    for (const p of ['ads', 'ads-wire-google', 'ads-wire-microsoft', 'server/src/advertising/transport', 'server/src/advertising/core', 'server/src/origins']) {
      const merged = spawnSync('git', ['cat-file', '-e', `origin/main:packages/${p}`]).status === 0;
      need(merged || !existsSync(`packages/${p}`), `packages/${p} is here and not in main: a free step never builds or copies it`);
    }
    need(!uncommitted().includes('packages/config/src/features.ts'), 'features.ts was changed (TADCS07 does it)');
    console.log(`free: ${mine.length} files read`);
  },

  needs(...what) {
    need(what.length > 0, `needs ${Object.keys(NEEDS).join('|')}|consent-event`);
    for (const w of what) {
      if (w === 'consent-event') {
        const there = spawnSync('git', ['grep', '-l', 'origin\\.consent\\.changed', 'origin/main', '--', 'packages/server/src/origins'], { encoding: 'utf8' });
        need(there.status === 0, 'TADI\'s code in origin/main never sends origin.consent.changed: STATUS: BLOCKED, the chain session has to be told');
        need(walk('packages/server/src/origins').some((f) => read(f).includes('origin.consent.changed')), 'origin.consent.changed is not in this checkout: merge origin/main first');
        continue;
      }
      if (!Object.hasOwn(NEEDS, w)) { bad.push(`needs: unknown "${w}"`); continue; }
      for (const [f, text] of NEEDS[w]) {
        const there = spawnSync('git', ['show', `origin/main:${f}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
        need(there.status === 0 && there.stdout.includes(text), `${f}${text && ` with ${text}`} is not in origin/main: ${w.toUpperCase()} is not merged, or uses another name (TADCS01)`);
        need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
      }
    }
  },

  scope(step) {
    if (!STEP.test(step ?? '')) throw new Error('scope <step id>');
    const owns = ownsOf(step);
    need(owns.length > 0, `the brief of ${step} names no path under "Owns"`);
    const said = also(step);
    for (const f of uncommitted()) {
      const frozen = FROZEN.find(([, re]) => re.test(f));
      if (frozen) { need(frozen[0] === step, `${f} is frozen: only ${frozen[0]} may change it`); continue; }
      if (/^autobuild\/(reports|failed|logs)\/|^autobuild\/(state|kpi)\.json$|^docs\/KPI_LOG\.md$/.test(f)) continue;
      if (ONLY_ADDED.includes(f)) { need(git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] === '0', `${f}: only new lines at its end`); continue; }
      if (fits(f, owns)) continue;
      if (NEVER.some((re) => re.test(f))) bad.push(`${f} may not be changed by this step`);
      else need(said.includes(f), `${f} is not under "Owns" of ${step}, and the report has no line "Also changed:" that names it with its reason`);
    }
  },

  tests(...paths) {
    need(paths.length > 0, 'tests <path>...');
    const out = `.tmp/tadc-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const j = existsSync(out) ? json(out) : null;
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    const ran = (j?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    for (const p of paths) need(existsSync(p) && ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test file ran' : 'does not exist'}`);
    for (const x of ran.filter((x) => /advertising|ads-/.test(x.file))) {
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  attacks(which) {
    const all = cases();
    const ids = new Set(all.map((c) => c.id));
    need(all.length > 0, `no attack case in ${CASE_FOLDERS[0]}`);
    need(ids.size === all.length, 'an id of an attack case stands twice');
    const asks = starred();
    if (which === '--complete') {
      need(all.length >= MIN_CASES, `${all.length} attack cases, at least ${MIN_CASES} are asked for`);
      for (const g of GROUPS) need(all.some((c) => c.group === g), `the group ${g} has no case`);
      for (const id of asks) need(id === LAST_ATTACK_STEP || all.some((c) => c.step === id), `${id} asks for its attack cases and has none`);
      for (const c of all) need(asks.has(c.step), `${c.id}: the checks of step "${c.step}" have no "attacks ${c.step}"`);
      return;
    }
    if (which === LAST_ATTACK_STEP) {
      const added = walk(CASE_FOLDERS[1]).filter((f) => f.endsWith('.json')).flatMap((f) => json(f)?.cases ?? []);
      need(added.length >= ADDED_CASES, `${added.length} cases in ${CASE_FOLDERS[1]}, at least ${ADDED_CASES} are asked for`);
    }
    need(['--all', '--free'].includes(which) || asks.has(which), `attacks <step>|--free|--all|--complete: "${which}"`);
    const free = new Set(steps().filter((s) => s.title.startsWith('[free]')).map((s) => s.id));
    const to = moved();
    const stepOf = (c) => to.get(c.id) ?? c.step;
    const wanted = all.filter((c) => which === '--all' || (which === '--free' ? free.has(stepOf(c)) : stepOf(c) === which)).map((c) => c.id);
    // Code only: a call in a comment is no call. Whether it really runs is seen below.
    const roots = ['packages/server/test', 'packages/db/test', 'packages/permissions/test', 'packages/server-admin/test', 'packages/api-contract-admin/test', 'tools/test', 'tools/kpi/test'];
    const calls = new Map(roots.flatMap(walk).filter((f) => f.endsWith('.test.ts') && !CASE_FOLDERS.some((d) => f.startsWith(`${d}/`)))
      .map((f) => [f, [...bare(read(f)).matchAll(/resultAttack\(\s*'([^']+)'/g)].map((m) => m[1])]));
    for (const [f, named] of calls) for (const id of named) need(ids.has(id), `${f}: resultAttack('${id}') names no case`);
    const files = [...calls].filter(([, named]) => named.some((id) => wanted.includes(id))).map(([f]) => f);
    for (const id of wanted) need([...calls.values()].some((named) => named.includes(id)), `attack case ${id} is run by no test`);
    if (bad.length || files.length === 0) return;
    const log = join(process.cwd(), '.tmp', `tadc-attacks-${process.pid}.txt`);
    mkdirSync('.tmp', { recursive: true });
    rmSync(log, { force: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files], { stdio: 'inherit', env: { ...process.env, TADC_ATTACK_LOG: log } });
    need(r.status === 0, `the tests of the attack cases ended with ${r.status}`);
    const served = new Set(lines(read(log)));
    rmSync(log, { force: true });
    for (const id of wanted) need(served.has(id), `attack case ${id} was never served: its test is skipped or never reached`);
  },

  report(step, ...labels) {
    const file = `autobuild/reports/${step}.md`;
    const t = reportOf(step).split('\n').map((l) => plain(l).trimEnd());
    const isLabel = (l) => /^[A-Z][\w' ]{1,40}:/.test(l);
    for (const label of labels) {
      const at = t.findIndex((l) => l.startsWith(label));
      const next = at < 0 ? '' : t.slice(at + 1).find((l) => /\w/.test(l)) ?? '';
      need(at >= 0 && (/\w/.test(t[at].slice(label.length)) || (/\w/.test(next) && !isLabel(next))), `${file} says nothing under "${label}"`);
    }
  },

  save(...ids) {
    if (ids.length === 0 || !ids.every((id) => STEP.test(id) && place(id) >= 0)) throw new Error('save <step id> [<step id>...]');
    const many = ids.length > 1;
    for (const id of ids) need(/^STATUS: DONE/.test(reportOf(id)), `autobuild/reports/${id}.md is missing or not DONE: the builder writes it first`);
    const hashes = () => Object.fromEntries(uncommitted().filter(isCode).map((f) => [f, existsSync(f) ? sum(f) : null]));
    const before = hashes();
    const codeOf = (id) => (many ? Object.fromEntries(Object.entries(before).filter(([f]) => fits(f, ownsOf(id)) || also(id).includes(f))) : before);
    if (many) for (const f of Object.keys(before)) need(ids.some((id) => f in codeOf(id)), `${f} belongs to none of ${ids.join(', ')}`);
    if (bad.length) return;
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const vitest = '.tmp/verify/vitest.json';
    rmSync(vitest, { force: true });
    for (const id of ids) rmSync(`autobuild/reports/${id}.verify.json`, { force: true });
    const log = `.tmp/tadc-verify-${ids.join('-')}.log`;
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (${log})`);
    const same = hashOf(hashes()) === hashOf(before);
    need(same, 'code changed while it ran: run it again');
    const head = git('rev-parse', 'HEAD').trim();
    const line = `Verify: exit 0 in ${seconds} s (${j?.testResults?.length ?? 0} test files, ${j?.numTotalTests ?? 0} tests${many ? `; joined run of ${ids.join(', ')}` : ''})`;
    for (const id of ids) {
      if (!same) break;
      const code = codeOf(id);
      writeFileSync(`autobuild/reports/${id}.verify.json`, `${JSON.stringify({ step: id, joined: ids, at: new Date(at).toISOString(), head, exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(code), code }, null, 1)}\n`);
      if (bad.length === 0) writeFileSync(`autobuild/reports/${id}.md`, `${reportOf(id).split('\n').filter((l) => !plain(l).startsWith('Verify:')).join('\n').trimEnd()}\n\n${line}\n`);
    }
    if (bad.length === 0) console.log(line);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: run "node autobuild/steps/tadc-checks.mjs save ${step}" (TADC-common.md section 1)`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: step ${x.step}, exit ${x.exit}, failed tests ${x.failedTests}`);
    need(x.seconds >= SHORTEST_FULL_RUN_S, `${f}: ${x.seconds} s is no full pnpm verify`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const said = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in (\d+) s/m.exec(reportOf(step));
    need(said && Number(said[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = Object.fromEntries([...new Set([...Object.keys(x.code), ...uncommitted().filter(isCode)])].map((k) => [k, existsSync(k) ? sum(k) : null]));
    const differs = Object.keys(now).filter((k) => now[k] !== x.code[k]).sort();
    if (differs.length === 0) return;
    if (!inReview(step)) { bad.push(`the code is not the one of the full run (${differs.join(', ')}): run save again`); return; }
    const review = reviewOf(step);
    need(/^[\s>*_`-]*Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of differs) need(review.includes(k), `the review report of ${step} does not name ${k}`);
  },

  reviewer(step) {
    if (!inReview(step)) { console.log(`reviewer ${step}: asked for after the review`); return; }
    const model = /^[\s>#*_`-]*Reviewed on:[\s*_`]*(\w+)/m.exec(reviewOf(step))?.[1]?.toLowerCase();
    need(model === 'fable' || model === 'opus', `autobuild/reports/${step}.review.md has no line "Reviewed on: fable" or "Reviewed on: opus"`);
    if (model === 'opus') need(read('autobuild/FABLE_OWED.md').split('\n').some((l) => l.startsWith(`| TADC | ${step} |`)), `autobuild/FABLE_OWED.md has no line "| TADC | ${step} | ..."`);
  },

  'since-review'() {
    const out = changedSinceReviews();
    for (const [id, x] of Object.entries(out)) console.log(`${id}: ${x.seen ? `reviewed at ${x.seen.slice(0, 9)}; ${x.files.length ? `read git diff ${x.seen.slice(0, 9)} HEAD -- ${x.files.join(' ')}` : 'nothing changed since'}` : 'not reviewed yet'}`);
    if (existsSync(`${SRC}/correct.ts`)) console.log(`${SRC}/correct.ts: read by no Fable review yet`);
  },

  'late-review'() {
    const file = 'autobuild/reports/late.review.md';
    const todo = existsSync(`${SRC}/correct.ts`) || Object.values(changedSinceReviews()).some((x) => x.files.length > 0);
    if (!todo) { console.log('late-review: nothing to read'); return; }
    const model = /^[\s>#*_`-]*Reviewed on:[\s*_`]*(\w+)/m.exec(read(file))?.[1]?.toLowerCase();
    need(model === 'fable' || model === 'opus', `${file} has no line "Reviewed on: fable" or "Reviewed on: opus" (TADC-common.md section 6)`);
    if (model === 'opus') need(read('autobuild/FABLE_OWED.md').split('\n').some((l) => l.startsWith('| TADC | late |')), 'autobuild/FABLE_OWED.md has no line "| TADC | late | ..."');
    const at = /^[\s>#*_`-]*At commit:[\s*_`]*([0-9a-f]{7,40})/m.exec(read(file))?.[1];
    need(at, `${file} has no line "At commit: <the commit it read>"`);
    if (!at) return;
    const files = [...new Set([...Object.values(FABLE).flat(), `${SRC}/correct.ts`])].filter((f) => existsSync(f));
    for (const f of lines(git('diff', '--name-only', '--no-renames', at, '--', ...files))) need(read(file).includes(f), `${f} changed after the late review, which does not name it as its own change`);
  },

  kpi(name) {
    if (!Object.hasOwn(KPIS, name ?? '')) throw new Error(`kpi ${Object.keys(KPIS).join('|')}`);
    const file = `autobuild/reports/kpi/${name}.json`;
    const own = `tools/kpi/ads-results-${name.split('-')[0].toLowerCase()}.ts`;
    const hash = () => hashOf([SRC, 'packages/server/test/advertising/sim', `${TESTS}/oracle`].flatMap(walk)
      .concat([`${TESTS}/oracle.ts`, `${TESTS}/planted.json`, `${ADS}/jobs.ts`, 'tools/kpi/ads-results.mjs', 'tools/kpi/ads-results-run.ts', own],
        walk('packages/db/migrations').filter((f) => /\/416\d_/.test(f))).filter((f) => existsSync(f)).sort().map((f) => [f, sum(f)]));
    const before = hash();
    const old = existsSync(file) ? json(file) : null;
    if (old?.name === name && old.exit === 0 && old.hash === before) { console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} on the same code`); return; }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', KPIS[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    need(r.status === 0, `${KPIS[name]} ended with ${r.status} after ${seconds} s`);
    need(hash() === before, 'code changed while it ran: measure again');
    if (bad.length) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ name, at: new Date(at).toISOString(), exit: 0, seconds, hash: before }, null, 1)}\n`);
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadc-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadc-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (!['req', 'part', 'steps', 'names', 'provides', 'since-review'].includes(name)) console.log(`tadc-checks ${name}: ok`);
