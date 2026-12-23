// The plan's own checks of track TADI, run from the repository root by the gates and by builders:
//   node autobuild/steps/tadi-checks.mjs <command> [arguments]
// req <id>...         prints requirements from autobuild/SPEC.md (a reading aid, checks nothing)
// report <step> [--no-verify] [<label>...]  the step report says `Verify: exit 0 (<seconds> s)`, from a run long enough
//                     to be a full `pnpm verify`, or `Verify: exit 0 (joined run of 05a, 06a)` with this step among
//                     them; and it has text under each further label
// scope [<step>]      every file changed against origin/main is owned by a step of the plan ("Owns" of the briefs); with
//                     a step: what it changed now is its own, or named under "Deviations:" of its report
// free                nothing the track changed names what only TADK, TADH or TADS has (free steps only)
// needs <track>...    these tracks are in origin/main, or finished and held (`HELD`), and merged into this checkout
// attacks <step>      every attack case given to this step is run by a test: `leadAttack('<id>')`
// attacks --complete  the set itself: groups, size, and a step for each case that runs `attacks`
// attacks --all       every case is run by a test
// fable <step>        after the review: its report says on which model it ran, and a review not on Fable has its line
//                     in autobuild/FABLE_OWED.md
// since-review        for each step of the Fable list, which of the files of its review changed afterwards (a list, no gate)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';

const LEADS = 'packages/server/test/advertising/leads';
const CASE_FOLDERS = [`${LEADS}/attacks`, `${LEADS}/attacks-added`];
const GROUPS = ['moves', 'page-proof', 'bells', 'answers', 'landing', 'foreign-ids', 'leaks', 'role'];
const LAST_ATTACK_STEP = 'TADIS16';
const ADDED_CASES = 12;
/** `pnpm verify` takes 1,000 s and more here; one phase alone never takes this long. */
const SHORTEST_FULL_RUN_S = 600;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.split('\n').filter(Boolean);
};
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
const steps = () => JSON.parse(readFileSync('autobuild/plan.json', 'utf8')).steps;
const place = (id) => steps().findIndex((s) => s.id === id);

/**
 * Work of another branch taken in on the order of the chain session before it is in main. A file it changed is not the
 * track's own only while it is, byte for byte, the file of that commit; any other change to it counts as the track's. Of a merged
 * branch (`HELD`) the files are those it changed against main, as the merge left them.
 */
const TAKEN_IN = [
  '43b7ef9c69dd107545e998d27e6c803ab162d694', // tools/kpi/test: repair of "runSuite" (claude/final-build-tvsp2-b-a)
];
/** Finished tracks whose branch was merged here before it landed in main: the head of the branch and our merge. */
const HELD = {
  tadg: { head: '497b3b3271d884d0ec848173f88870fe39d3e776', merge: 'cdfa900d1a4a574d3a8d2b0171547b2533be9e57' },
};
const blobAt = (rev, file) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${rev}:${file}`], { encoding: 'utf8' }).stdout.trim();
const isMerged = (commit) => spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD']).status === 0;
const takenIn = (file) => {
  if (!existsSync(file)) return false;
  const [ours] = git('hash-object', '--', file);
  const picked = TAKEN_IN.some((commit) => blobAt(commit, file) === ours && blobAt(`${commit}^`, file) !== ours);
  return picked || Object.values(HELD).some(({ head, merge }) => isMerged(merge) && blobAt(merge, file) === ours
    && git('diff', '--name-only', '--no-renames', `origin/main...${head}`, '--', file).length > 0);
};

/** Files that differ from the commit of main this branch stands on, the working tree included. */
function changed() {
  const [base] = git('merge-base', 'origin/main', 'HEAD');
  const files = new Set(git('diff', '--name-only', '--no-renames', base, '--'));
  for (const f of git('ls-files', '--others', '--exclude-standard')) files.add(f);
  return [...files].filter((f) => !f.startsWith('autobuild/') && !takenIn(f)).sort();
}

/** Files changed since the last commit: the work of the step that is open now. */
const changedNow = () => [...new Set([...git('diff', '--name-only', '--no-renames', 'HEAD', '--'), ...git('ls-files', '--others', '--exclude-standard')])]
  .filter((f) => !f.startsWith('autobuild/')).sort();
const short = (id) => id.replace(/^TADIS/, '');
const phaseOf = (id) => {
  const current = existsSync('autobuild/state.json') ? JSON.parse(readFileSync('autobuild/state.json', 'utf8')).current : null;
  return current?.id === id ? current.phase : null;
};
/** The files a brief lists under "Files of this review". */
const reviewFiles = (id) => [...(read(`autobuild/steps/${id}.md`).split('**Files of this review**')[1] ?? '').split('\nThis step is on')[0].matchAll(/^- `([^`]+)`$/gm)].map((m) => m[1]);

/** The paths in backticks below "## Owns" of the briefs of these steps. */
function owned(ids = steps().map((s) => s.id)) {
  return ids.flatMap((id) => {
    const part = read(`autobuild/steps/${id}.md`).split(/^## Owns$/m)[1]?.split(/^## /m)[0] ?? '';
    return [...part.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((p) => p.includes('/') || /\.\w+$/.test(p));
  });
}

/** What only an unmerged track has. Event topics, audit actions and file names are other names. */
const MISSING = [
  [/@erp\/ads(?:\/|['"`]|-text|-wire-google|-wire-tiktok|-wire-microsoft)/, 'a package of an unmerged track'],
  [/\b(?:parseLanding|ClickIdName|landingUrl\()/, 'TADK'],
  [/\b(?:sendWire\w*|ads_pace\w*|ads_alarm\w*|ads_holds|ads_managers)\b/, 'TADH'],
  [/\bads_(?:settings|accounts|objects|assets|changes|plans?|limits|months|routes?|route_\w+|routes_of|due\w*|platforms?|platform_state|exposure\w*|failures?)\b/, 'a table or function of TADS'],
  [/\b(?:adsNow|adsAlarm|mirrorOf|readWire|callWire|adsBinding|registerNeeds|registerOutcomeFigures|advertisingText)\b/, 'a function of TADS'],
  [/from\s+['"][^'"]*advertising\/(?:core|sync|accounts|changes|report|limits|plans|transport|managed|reach|index|wire|binding|text)\b/, 'a file of TADS, TADH, TADM or TADV'],
  [/\bfeature\s*:\s*['"`]advertising\./, 'a feature key advertising.*'],
];

const cases = () => CASE_FOLDERS.flatMap(walk).filter((f) => f.endsWith('.json'))
  .flatMap((f) => { const x = JSON.parse(readFileSync(f, 'utf8')); return (x.cases ?? []).map((c) => ({ ...c, group: x.group })); });

/** Cases a report handed on: `Moved case: <id> to <step>: <why>`. The last report wins. */
function moved() {
  const to = new Map();
  for (const { id } of steps()) {
    for (const m of read(`autobuild/reports/${id}.md`).matchAll(/^[-*\s]*Moved case: (\S+) to (TADIS\w+): \S/gm)) {
      const later = place(m[2]) > place(id) && place(m[2]) <= place(LAST_ATTACK_STEP);
      need(later, `${id} moves case ${m[1]} to ${m[2]}, which is no later step up to ${LAST_ATTACK_STEP}`);
      if (later) to.set(m[1], m[2]);
    }
  }
  return to;
}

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
  report(step, ...args) {
    const file = `autobuild/reports/${step}.md`;
    const labels = args.filter((a) => a !== '--no-verify');
    const lines = read(file).split('\n').map((l) => l.replace(/^[\s>#*_`-]+/, '').trimEnd());
    if (!args.includes('--no-verify')) {
      const said = lines.map((l) => /^Verify:[\s*_`]*exit 0 \((.*?)\)/.exec(l)?.[1]).find((x) => x !== undefined);
      const seconds = /^(\d+) s\b/.exec(said ?? '');
      const joined = /^joined run of ([\w, ]+)/.exec(said ?? '');
      need(seconds || joined, `${file} has no line "Verify: exit 0 (<seconds> s)" or "Verify: exit 0 (joined run of <steps>)"`);
      need(!seconds || Number(seconds[1]) >= SHORTEST_FULL_RUN_S, `a run of ${seconds?.[1]} s is not a full pnpm verify`);
      if (joined) {
        const ids = joined[1].split(/[,\s]+/).filter(Boolean).map(short);
        need(ids.includes(short(step)), `the joined run does not name ${short(step)}`);
        for (const id of ids) need(place(`TADIS${id}`) >= 0, `the joined run names ${id}, which is no step`);
      }
    }
    const isLabel = (l) => /^[A-Z][\w' ]{1,40}:/.test(l);
    for (const label of labels) {
      const at = lines.findIndex((l) => l.startsWith(label));
      const here = at < 0 ? '' : lines[at].slice(label.length);
      const next = at < 0 ? '' : lines.slice(at + 1).find((l) => /\w/.test(l)) ?? '';
      need(/\w/.test(here) || (/\w/.test(next) && !isLabel(next)), `${file} says nothing under "${label}"`);
    }
  },
  scope(step) {
    const paths = owned();
    const fits = (f, list) => list.some((p) => p === f || matchesGlob(f, p));
    need(paths.length > 0, 'no brief owns a path');
    for (const f of changed()) need(fits(f, paths), `${f} is owned by no step of the plan`);
    if (step === undefined) return;
    need(place(step) >= 0, `no step ${step}`);
    const own = owned([step]);
    const said = `${read(`autobuild/reports/${step}.md`).split(/^[\s>#*_`-]*Deviations:/m)[1] ?? ''}\n${read(`autobuild/reports/${step}.review.md`)}`;
    for (const f of changedNow()) need(fits(f, own) || said.includes(f), `${f} is not owned by ${step} and is not named under "Deviations:"`);
  },
  fable(step) {
    const report = `autobuild/reports/${step}.review.md`;
    if (phaseOf(step) !== 'review' && !existsSync(report)) { console.log(`fable ${step}: asked for after the review`); return; }
    const model = /^[\s>#*_`-]*Reviewed on:[\s*_`]*(\w+)/m.exec(read(report))?.[1]?.toLowerCase();
    need(model === 'fable' || model === 'opus', `${report} has no line "Reviewed on: fable" or "Reviewed on: opus"`);
    if (model === 'opus') need(read('autobuild/FABLE_OWED.md').split('\n').some((l) => l.startsWith(`| TADI | ${step} |`)), `autobuild/FABLE_OWED.md has no line "| TADI | ${step} | ..."`);
  },
  'since-review'() {
    for (const { id } of steps()) {
      const files = reviewFiles(id);
      if (files.length === 0) continue;
      const [seen] = git('log', '-1', '--format=%H', `--grep=^${id}: review`);
      if (!seen) { console.log(`${id}: not reviewed`); continue; }
      const later = git('diff', '--name-only', '--no-renames', seen, 'HEAD', '--').filter((f) => files.some((p) => p === f || matchesGlob(f, p)));
      console.log(`${id}: reviewed at ${seen.slice(0, 9)}; ${later.length ? `changed since: ${later.join(', ')}` : 'nothing changed since'}`);
    }
  },
  free() {
    for (const f of changed()) {
      if (!existsSync(f) || !/\.(ts|tsx|mjs|sql|json)$/.test(f) || CASE_FOLDERS.some((d) => f.startsWith(`${d}/`))) continue;
      const text = readFileSync(f, 'utf8');
      for (const [pattern, whose] of MISSING) {
        const hit = pattern.exec(text);
        need(!hit, `${f} names "${hit?.[0]}": ${whose}, which is not in main`);
      }
      if (!f.startsWith('packages/server/src/advertising/')) continue;
      need(!/from\s+['"]\.\.\/(?!leads\/|\.\.\/)/.test(text), `${f} imports a neighbour in advertising/ that is not in main`);
      need(!/Date\.now\b|new Date\(\s*\)/.test(text), `${f} reads the clock: take "now" as an argument`);
    }
    for (const name of ['ads', 'server/src/advertising/transport', 'server/src/advertising/core']) {
      const merged = spawnSync('git', ['cat-file', '-e', `origin/main:packages/${name}`]).status === 0;
      need(merged || !existsSync(`packages/${name}`), `packages/${name} is here and not in main: a free step never builds or copies it`);
    }
  },
  needs(...tracks) {
    const proof = {
      tadk: 'packages/ads/src/index.ts', tadh: 'packages/server/src/advertising/transport/index.ts',
      tads: 'packages/server/src/advertising/index.ts', tadm: 'packages/server/src/advertising/managed/index.ts',
      tadv: 'packages/server/src/advertising/reach/meters.ts',
      tadg: 'packages/ads-wire-google/src/index.ts', tadt: 'packages/ads-wire-tiktok/src/index.ts',
    };
    need(tracks.length > 0, 'needs <track>...');
    for (const t of tracks) {
      if (!Object.hasOwn(proof, t)) { bad.push(`no such track: ${t}`); continue; }
      const inMain = spawnSync('git', ['cat-file', '-e', `origin/main:${proof[t]}`]).status === 0;
      const held = Object.hasOwn(HELD, t) && isMerged(HELD[t].head);
      need(inMain || held, `${t.toUpperCase()} is not in origin/main (${proof[t]}), nor merged here as a held branch`);
      need(existsSync(proof[t]), `${proof[t]} is not in this checkout: merge origin/main first`);
    }
  },
  attacks(which) {
    const all = cases();
    const ids = new Set(all.map((c) => c.id));
    need(all.length > 0, `no attack case in ${CASE_FOLDERS[0]}`);
    need(ids.size === all.length, 'an id of an attack case stands twice');
    const roots = ['packages/server/test', 'packages/db/test', 'packages/permissions/test', 'packages/server-admin/test', 'tools/test', 'tools/kpi'];
    const run = new Set(roots.flatMap(walk)
      .filter((f) => /\.ts$/.test(f) && !CASE_FOLDERS.some((d) => f.startsWith(`${d}/`)))
      .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/leadAttack\(\s*'([^']+)'/g)].map((m) => m[1])));
    for (const id of run) need(ids.has(id), `leadAttack('${id}') names no case`);
    const to = moved();
    const stepOf = (c) => to.get(c.id) ?? c.step;
    if (which === '--complete') {
      need(all.length >= 80, `${all.length} attack cases, at least 80 are asked for`);
      for (const g of GROUPS) need(all.some((c) => c.group === g), `the group ${g} has no case`);
      const asks = new Set(steps().filter((s) => s.checks.some((c) => (c.cmd ?? c).includes(`attacks ${s.id}`))).map((s) => s.id));
      for (const id of asks) need(id === LAST_ATTACK_STEP || all.some((c) => c.step === id), `${id} asks for its attack cases and has none`);
      for (const c of all) need(asks.has(c.step) && place(c.step) <= place(LAST_ATTACK_STEP), `${c.id}: no step "${c.step}" up to ${LAST_ATTACK_STEP} asks for its cases`);
      return;
    }
    if (which === LAST_ATTACK_STEP) {
      const added = walk(CASE_FOLDERS[1]).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).cases ?? []);
      need(added.length >= ADDED_CASES, `${added.length} cases in ${CASE_FOLDERS[1]}, at least ${ADDED_CASES} are asked for`);
    }
    need(which === '--all' || place(which) >= 0, `attacks <step>|--complete|--all: "${which}"`);
    for (const c of all) if (which === '--all' || stepOf(c) === which) need(run.has(c.id), `attack case ${c.id} is run by no test`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadi-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadi-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (name !== 'req' && name !== 'since-review') console.log(`tadi-checks ${name}: ok`);
