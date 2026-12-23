// The plan's checks of track TADT2, after those of TADS and TADM. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadt2-checks.mjs <command> [arguments]
// req <id>...           prints the paragraphs of these requirements from autobuild/SPEC.md, TADS:<id> from TADS's spec (reading aid)
// part <n|5.n|6.n>...   prints parts of TADT2-contract.md (reading aid)
// steps                 ids and titles of the steps, * where the gate runs `cases --step` (reading aid)
// free                  our folder uses nothing another track brings, and nothing outside it but the wire (free steps only)
// needs <track>...      tads tadm tadh tadr tadk tadi tadc are in origin/main and in this checkout (steps that need them)
// scope <step>          the uncommitted files are those under "Owns" of the step's brief; others only when the report names them
// contract              every copy of the wire contract is autobuild/specs/part-41/wire.ts.txt byte for byte
// types                 our test folder and our tools pass the type checker (the repository's typecheck reads src only)
// tests <path>...       `vitest run` of these files or folders: each exists and ran, all green, nothing skipped
// cases --complete | --step <id> | --all   the cases of platforms/tiktok/{order,attacks,errors}: each is run as `tiktokCase('<id>')`
// kinds                 the last list of kinds of tenant.ads_assets holds every kind of every migration
// proof <name> [<step>] a long proof: a recorded run on exactly this code counts, with <step> only one made in that step
// waits                 (step 16) leads and results: the tests ran, or the report has the line "waits for"
// fable <step>          whole lines `Ran on: fable|opus` and `Fable usage: <n> %|unreadable`; under 70 % for Fable, else a line in autobuild/FABLE_OWED.md
// report <step> <l>...  the step report has a line that starts with each given text and has an answer
// save <step> [--report]  runs the full `pnpm verify` to its end and records it in autobuild/reports/<step>.verify.json; --report (the
//                       orchestrator, contract sections 1 and 3) also writes the line `Verify:` into the finished report
// verified <step>       that record says exit 0 and is of the step's code as it is now (or as the reviewer left it)
// archived              autobuild/specs/TADT2 is gone, the archive has the spec, and nothing points to the old place (closing)
// clean                 no file outside autobuild/archive was deleted since origin/main, but for our own spec folder
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// The checkout this copy of the script lies in, so that a worktree checks itself.
let root = dirname(fileURLToPath(import.meta.url));
while (!existsSync(join(root, 'pnpm-workspace.yaml')) && dirname(root) !== root) root = dirname(root);
process.chdir(root);
const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const ADS = 'packages/server/src/advertising';
const SERVER = `${ADS}/platforms/tiktok`;
const TESTS = 'packages/server/test/advertising/platforms/tiktok';
const WIRE = 'packages/ads-wire-tiktok';
const STEP = /^TADT2S\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
/** Every file below a folder. */
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
/** The files this step changed: a step is committed only after its gate. */
const uncommitted = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames')).map((l) => l.slice(3).replace(/^"|"$/g, '')).sort();
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const codeFiles = () => Object.fromEntries(uncommitted().filter(isCode).map((f) => [f, existsSync(f) ? sum(f) : null]));
/** One hash of all code of the checkout, whoever wrote it. */
const treeHash = () => {
  const roots = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
  const files = {};
  for (const l of lines(git('ls-files', '-s', '--', ...roots))) { const [meta, f] = l.split('\t'); files[f] = meta.split(' ')[1]; }
  for (const f of uncommitted().filter((x) => roots.some((r) => x === r || x.startsWith(`${r}/`)))) {
    if (existsSync(f)) files[f] = git('hash-object', '--', f).trim(); else delete files[f];
  }
  return hashOf(Object.entries(files).filter(([f]) => !f.endsWith('.md')).sort(([a], [b]) => (a < b ? -1 : 1)));
};
const inReview = (step) => existsSync(`autobuild/reports/${step}.review.md`);
/** Whether the step is still being built: only then its files must lie uncommitted in this checkout. */
const inBuild = (step) => {
  const c = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
  return c?.id === step ? c.phase === 'build' : !inReview(step);
};
const ofStep = () => uncommitted().filter((f) => !/^autobuild\/(reports|failed|logs)\/|^autobuild\/(state|kpi)\.json$|^docs\/KPI_LOG\.md$/.test(f));
const needWork = (step) => need(!inBuild(step) || ofStep().length > 0, `no file of ${step} is uncommitted here: was it applied (contract section 3)?`);
const reportsOf = (step) => `${read(`autobuild/reports/${step}.md`)}\n${read(`autobuild/reports/${step}.review.md`)}`;

/** `a/{b,c}/*.ts` and `a/**` as an expression; a path that ends in `/` means everything below it. */
const globOf = (g) => {
  let depth = 0;
  const re = g.replace(/\/$/, '/**').replace(/\*\*|[*{},.+?^$()|[\]\\]/g, (c) => {
    if (c === '**') return '.*';
    if (c === '*') return '[^/]*';
    if (c === '{') { depth++; return '(?:'; }
    if (c === '}') { depth--; return ')'; }
    if (c === ',') return depth > 0 ? '|' : ',';
    return `\\${c}`;
  });
  return new RegExp(`^${re}$`);
};
/** The paths in backquotes of the bullets under "## Owns". */
const ownsOf = (step) => {
  const part = read(`autobuild/steps/${step}.md`).split(/^## Owns\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  return [...part.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((p) => p.includes('/') || /\.(ts|cjs|json|yaml|md)$/.test(p));
};
/** Never by a step whose brief does not own the file by name. */
const NEVER = [
  /^packages\/(ads|ads-signals|ads-text|ads-wire-[a-z]+)\//, /^packages\/server\/src\/advertising\/(transport|funds)\//,
  /^packages\/server\/src\/connectors\//, /^packages\/server\/src\/inbox\//, /^packages\/config\/src\/features\.ts$/,
  /^templates\//, /^packages\/records\//, /^tools\/checks\//, /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^\.claude\//,
  /^autobuild\//, /^packages\/db\/migrations\/(?!tenant\/4198_)/,
];
/** FABLE_OWED.md: a line of the orchestrator for a review step. */
const ONLY_ADDED = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md'];

const NEEDS = {
  tads: [[`${ADS}/binding.ts`, 'registerAdsBinding'], [`${ADS}/core/steps.ts`, 'defaultStep'], [`${ADS}/changes/claim.ts`, ''],
    ...['waitWhen', 'readBack', 'onError', 'namedAs', 'identityRefusal', 'pauseAfterFailedCheck'].map((x) => [`${ADS}/binding.ts`, x]),
    [`${ADS}/core/refuse.ts`, 'export function refuse'], [ADS, 'pauseCampaign'], [ADS, 'budgetNeeds']],
  tadh: [[`${ADS}/transport/accounts.ts`, 'MANAGER_CALLS'], [`${ADS}/transport/reach.ts`, 'staysInAccount']],
  tadk: [['packages/ads/src/guard.ts', 'unknown_budget']],
  tadm: [[`${ADS}/managed/extras.ts`, 'registerManagedExtras'], [`${WIRE}/src/transactions.ts`, 'managedExtras']],
  tadr: [[`${ADS}/platforms/index.ts`, 'startAdsBindings'], ['packages/server/test/advertising/platforms/shared/speaker-check.ts', ''], ['tools/kpi/ads-bindings.mjs', '--platform']],
  tadi: [[`${ADS}/leads/read.ts`, '']],
  tadc: [[`${ADS}/results`, null]],
  // A folder as place: the text stands in one of its files.
};
const B = 'node tools/kpi/ads-bindings.mjs --platform tiktok --only';
const PROOFS = {
  KAD2: 'node tools/kpi/ads-server.mjs --only KAD2 --gate', KAD3: 'node tools/kpi/ads-server.mjs --only KAD3 --gate',
  KAD17: 'node tools/kpi/ads-managed.mjs --only KAD17 --gate',
  ...Object.fromEntries(['KAD22', 'KAD26', 'KAD27', 'KAD28', 'KAD29', 'KAD30', 'KAD31', 'KAD43'].map((k) => [k, `${B} ${k} --gate`])),
  ...Object.fromEntries(['KAD22', 'KAD26', 'KAD28'].map((k) => [`${k}-planted`, `${B} ${k} --plant all --gate`])),
  ...Object.fromEntries(['k1', 'k2', 'k4', 'k6'].map((k) => [k.toUpperCase(), `pnpm kpi:${k} --gate`])),
};
/** Code without comments, so that a comment may name what the code may not use. */
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
/** Steps that get cases only when somebody before them finds something. */
const MAY_BE_EMPTY = ['TADT2S19', 'TADT2S20r', 'TADT2S21r'];
const caseFiles = () => ['order', 'attacks', 'errors'].flatMap((d) => walk(`${TESTS}/${d}`)).filter((f) => f.endsWith('.json'));
const checksOf = (s) => (s.checks ?? []).map((c) => c.cmd ?? c);

const commands = {
  req(...ids) {
    for (const name of ids) {
      const [, track, id] = /^(?:([A-Z0-9]+):)?(Q[\d.]+)$/.exec(name) ?? [];
      const file = track ? `autobuild/specs/${track}/SPEC.md` : 'autobuild/SPEC.md';
      const text = read(file) || (track ? read(`autobuild/archive/${track}/SPEC.md`) : '');
      const at = text.indexOf(`**${id} `);
      if (id === undefined || at < 0) { bad.push(`${name} is not in ${file}`); continue; }
      const rest = text.slice(at + 4);
      const end = rest.search(/\n\*\*Q41\.\d{4} |\n#{2,3} |\n<!-- shared:end/);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  part(...names) {
    const sections = new Map(read('autobuild/steps/TADT2-contract.md').split(/\n(?=## \d+\. )/).slice(1).map((t) => [/^## (\d+)/.exec(t)[1], t.trim()]));
    for (const name of names) {
      const [n, sub] = name.split('.');
      const section = sections.get(n);
      const out = sub === undefined ? section : section?.split(/\n(?=\d+\. |## )/).find((t) => t.startsWith(`${sub}. `));
      if (out) console.log(`${out.trim()}\n`); else bad.push(`the contract file has no part ${name}`);
    }
  },

  steps() {
    for (const s of json('autobuild/plan.json').steps) console.log(`${s.id}${checksOf(s).some((c) => c.includes(`cases --step ${s.id}`)) ? ' *' : ''} ${s.title}`);
  },

  free() {
    need(!uncommitted().some((f) => f.startsWith('packages/') && !f.startsWith(`${TESTS}/`)), `a free step changes nothing in packages/ outside ${TESTS}`);
    const mine = walk(TESTS).filter((f) => /\.(ts|mjs)$/.test(f));
    need(mine.length > 0, `${TESTS} holds no code`);
    for (const f of mine) {
      const t = bare(read(f));
      const speaks = /\/speaker[a-z-]*\.ts$/.test(f) && !f.endsWith('.test.ts');
      for (const m of t.matchAll(/(\b(?:import|export)\s+type\b[^'"]*?)?(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const [, onlyType, spec] = m;
        if (spec.startsWith('node:') || spec === 'vitest') continue;
        if (!spec.startsWith('.')) { bad.push(`${f} imports ${spec}: a free step uses node:, vitest, its own folder and the wire by path`); continue; }
        const to = relative(process.cwd(), join(process.cwd(), dirname(f), spec));
        if (to.startsWith(`${TESTS}/`)) continue;
        need([`${WIRE}/src/index.ts`, `${WIRE}/src/wire.ts`].includes(to), `${f} imports ${to}: only the wire's index.ts and wire.ts`);
        need(!speaks || onlyType !== undefined, `${f} imports ${to} not with "import type": a speaker takes nothing but types from the wire (Q41.1504)`);
      }
      need(!/\bfeature\s*:\s*['"`]advertising\./.test(t), `${f} names a feature key advertising.*`);
    }
    console.log(`free: ${mine.length} files read`);
  },

  needs(...what) {
    need(what.length > 0, 'needs tads|tadh|tadk|tadm|tadr|tadi|tadc');
    for (const w of what) {
      if (!Object.hasOwn(NEEDS, w)) { bad.push(`needs: unknown "${w}"`); continue; }
      for (const [f, text] of NEEDS[w]) {
        if (existsSync(f) ? statSync(f).isDirectory() : !/\.[a-z]+$/.test(f)) {
          const found = (...where) => spawnSync('git', ['grep', '-qF', text ?? '', ...where, '--', f]).status === 0;
          need(found('origin/main'), `${f}/ with ${text ?? 'a file'} is not in origin/main: ${w.toUpperCase()} is not merged, or it uses another name (TADT2S05)`);
          need(found(), `${f}/ with ${text ?? 'a file'} is not in this checkout: merge origin/main first`);
          continue;
        }
        const there = spawnSync('git', ['show', `origin/main:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        need(there.status === 0 && (text === null || there.stdout.includes(text)), `${f}${text ? ` with ${text}` : ''} is not in origin/main: ${w.toUpperCase()} is not merged, or it uses another name (TADT2S05)`);
        need(existsSync(f) && (text === null || read(f).includes(text)), `${f} is not in this checkout: merge origin/main first`);
      }
    }
  },

  scope(step) {
    if (!STEP.test(step ?? '')) throw new Error('scope <step id>');
    const owns = ownsOf(step);
    need(owns.length > 0, `the brief of ${step} names no path under "Owns"`);
    needWork(step);
    const patterns = owns.map(globOf);
    const said = lines(reportsOf(step)).filter((l) => /^[\s>*_`-]*(Also changed:|Changed after the full run:)/.test(l)).join('\n');
    for (const f of uncommitted()) {
      if (f.startsWith(`autobuild/reports/${step}.`) || /^autobuild\/(state\.json|kpi\.json|failed\/|logs\/|reports\/proof\/)/.test(f) || f === 'docs/KPI_LOG.md') continue;
      if (ONLY_ADDED.includes(f)) {
        need(git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] === '0', `${f}: only new lines at its end`);
        continue;
      }
      if (patterns.some((re) => re.test(f))) continue;
      if (NEVER.some((re) => re.test(f))) bad.push(`${f} may not be changed by this step`);
      else need(said.includes(f), `${f} is not under "Owns" of ${step}, and the report has no line "Also changed:" that names it with its reason`);
    }
  },

  contract() {
    need(sum('autobuild/specs/part-41/wire.ts.txt') === SUM, 'the contract file changed: stop and report');
    const copies = [...readdirSync('packages').filter((p) => p.startsWith('ads-wire-')).map((p) => `packages/${p}/src/wire.ts`), `${ADS}/wire.ts`].filter((f) => existsSync(f));
    for (const f of copies) need(sum(f) === SUM, `${f} is not the contract file`);
    console.log(`contract: ${copies.length} copies`);
  },

  types() {
    const include = [TESTS, 'tools/ads/live-tiktok.ts'].filter((p) => existsSync(p)).map((p) => `../${p}`);
    if (include.length === 0) { console.log('types: nothing yet'); return; }
    mkdirSync('.tmp', { recursive: true });
    const config = `.tmp/tadt2-types-${process.pid}.json`;
    const typeRoots = ['../packages/server/node_modules/@types', '../node_modules/@types'];
    writeFileSync(config, JSON.stringify({ extends: '../tsconfig.base.json', compilerOptions: { types: ['node'], typeRoots, allowJs: false }, include }));
    const r = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '--pretty', 'false', '-p', config], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    rmSync(config, { force: true });
    // Files of other tracks that ours import are theirs to mend.
    const found = lines(`${r.stdout}\n${r.stderr}`).filter((l) => /error TS/.test(l));
    const ours = found.filter((l) => !/^\S+\(\d+,\d+\)/.test(l) || l.replace(/^(\.\.\/)+/, '').startsWith(`${TESTS}/`) || l.includes('live-tiktok'));
    for (const l of ours) bad.push(l);
    need(r.status === 0 || found.length > 0, `tsc ended with ${r.status}: ${r.stderr.slice(0, 400)}`);
    console.log(`types: ${ours.length} errors in our files, ${found.length - ours.length} in files of others`);
  },

  tests(...paths) {
    const out = `.tmp/tadt2-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const j = existsSync(out) ? json(out) : null;
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    const ran = (j?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    for (const p of paths) need(existsSync(p) && ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test file ran' : 'does not exist'}`);
    for (const x of ran) {
      if (!paths.includes(x.file) && !/advertising|ads-|\/ads/.test(x.file)) continue;
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  cases(...args) {
    const files = caseFiles();
    const all = files.flatMap((f) => (json(f)?.cases ?? []).map((c) => ({ ...c, file: f })));
    need(all.length > 0, `${TESTS} holds no case`);
    const known = new Set(all.map((c) => c.id));
    const roots = [TESTS, 'packages/server/test/isolation', 'packages/server/test/advertising/transport', 'packages/db/test', 'tools/test', 'tools/kpi/ads-bindings'];
    // Not in comments, and not in the test of the reader itself, which asks for unknown ids.
    const text = roots.flatMap(walk).filter((f) => /\.(ts|mjs)$/.test(f) && f !== `${TESTS}/cases.test.ts`).map((f) => bare(read(f))).join('\n');
    const run = new Set([...text.matchAll(/tiktokCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    for (const id of run) need(known.has(id), `tiktokCase('${id}') names no case`);
    const steps = json('autobuild/plan.json')?.steps ?? [];
    const asks = new Set(steps.filter((x) => checksOf(x).some((c) => c.includes(`cases --step ${x.id}`))).map((x) => x.id));
    let wanted = [];
    if (args[0] === '--complete') {
      need(known.size === all.length, 'an id stands twice');
      for (const [d, n] of [['order', 34], ['attacks', 44], ['errors', 48]]) {
        const has = all.filter((c) => c.file.startsWith(`${TESTS}/${d}/`)).length;
        need(has >= n, `${d}: ${has} cases, at least ${n} expected`);
      }
      for (const c of all) need(asks.has(c.step), `${c.id}: the checks of step "${c.step}" have no cases --step ${c.step}`);
    } else if (args[0] === '--all') wanted = [...known];
    else if (args[0] === '--step') {
      need(steps.some((x) => x.id === args[1]), `cases --step: "${args[1]}" is no step of the plan`);
      wanted = all.filter((c) => c.step === args[1]).map((c) => c.id);
      need(wanted.length > 0 || MAY_BE_EMPTY.includes(args[1]), `no case names ${args[1]}: the check would prove nothing`);
    } else throw new Error('cases --complete | --step <id> | --all');
    for (const id of wanted) need(run.has(id), `case ${id} is run by no test`);
    console.log(`cases: ${all.length}, asked for ${wanted.length}, not yet run: ${[...known].filter((id) => !run.has(id)).join(' ') || 'none'}`);
  },

  kinds() {
    // The migrator runs by number, so on a fresh database the last file with the check decides.
    const lists = walk('packages/db/migrations/tenant').sort().flatMap((f) => {
      const t = read(f).replace(/^\s*--.*$/gm, '');
      if (!/ads_assets/.test(t)) return [];
      return [...t.matchAll(/\bkind\b[^;()]{0,80}\bin\s*\(([^)]*)\)/gi)].map((m) => ({ f, kinds: [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]) })).filter((x) => x.kinds.includes('image'));
    });
    need(lists.length > 1, 'fewer than two lists of kinds of tenant.ads_assets found: mend this check in the report, or 4198 is missing');
    const last = lists.at(-1);
    for (const k of new Set(lists.flatMap((x) => x.kinds))) need(last?.kinds.includes(k), `the last list (${last?.f}) lacks "${k}"`);
    need(last?.kinds.includes('call_to_action'), `the last list (${last?.f}) lacks "call_to_action"`);
  },

  proof(name, step) {
    if (!Object.hasOwn(PROOFS, name ?? '')) throw new Error(`proof ${Object.keys(PROOFS).join('|')} [<step>]`);
    const file = `autobuild/reports/proof/${name}.json`;
    const hash = treeHash();
    const old = existsSync(file) ? json(file) : null;
    if (old?.name === name && old.exit === 0 && old.hash === hash && (step === undefined || old.step === step)) {
      console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} in ${old.step} on exactly this code`);
      return;
    }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', PROOFS[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    need(r.status === 0, `${PROOFS[name]} ended with ${r.status} after ${seconds} s`);
    need(treeHash() === hash, 'code changed while it ran: run it again');
    rmSync(file, { force: true });
    if (bad.length) return;
    mkdirSync('autobuild/reports/proof', { recursive: true });
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current?.id : null;
    writeFileSync(file, `${JSON.stringify({ name, step: step ?? current ?? null, at: new Date(at).toISOString(), exit: 0, seconds, hash }, null, 1)}\n`);
  },

  waits() {
    const report = read('autobuild/reports/TADT2S16.md');
    for (const [dir, line, test] of [['leads', 'leads: waits for TADI', 'leads.test.ts'], ['results', 'results: waits for TADC', 'results.test.ts']]) {
      const here = walk(`${ADS}/${dir}`).some((f) => f.endsWith('.ts'));
      need(existsSync(`${TESTS}/${test}`), `${TESTS}/${test} is missing`);
      if (here) need(!report.includes(line), `${ADS}/${dir}/ exists: "${line}" is no longer true, the cases must run`);
      else need(report.includes(line), `${ADS}/${dir}/ does not exist and the report lacks the line "${line}"`);
      const theirs = `packages/server/test/advertising/${dir}`;
      if (here && existsSync(theirs)) need(spawnSync('pnpm', ['exec', 'vitest', 'run', theirs], { stdio: 'inherit' }).status === 0, `${theirs} fails`);
    }
  },

  fable(step) {
    const said = read(`autobuild/reports/${step}.md`).split('\n');
    const ran = said.map((l) => /^Ran on: (fable|opus)$/.exec(l)?.[1]).find(Boolean);
    const usage = said.map((l) => /^Fable usage: (?:(\d{1,3}) %|(unreadable))$/.exec(l)).find(Boolean);
    need(ran, `the report of ${step} lacks the whole line "Ran on: fable" or "Ran on: opus"`);
    need(usage, `the report of ${step} lacks the whole line "Fable usage: <n> %" or "Fable usage: unreadable" (the orchestrator gives it in the prompt)`);
    if (ran === 'fable') need(usage?.[1] !== undefined && Number(usage[1]) < 70, `${step} ran on Fable at ${usage?.[1] ?? 'unreadable'} %: only under 70 %`);
    if (ran === 'opus') need(lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith(`| TADT2 | ${step} |`)), `${step} ran on opus: autobuild/FABLE_OWED.md needs a line "| TADT2 | ${step} | ..." (written by the orchestrator)`);
  },

  report(step, ...starts) {
    const t = read(`autobuild/reports/${step}.md`).split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer`);
  },

  save(step, flag) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id> [--report]');
    const report = `autobuild/reports/${step}.md`;
    if (flag === '--report') need(existsSync(report), `${report} is missing: the step's agent writes it first`);
    needWork(step);
    if (bad.length) return;
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    rmSync(out, { force: true });
    rmSync(vitest, { force: true });
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const before = treeHash();
    const code = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadt2-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tadt2-verify-${step}.log)`);
    const same = treeHash() === before;
    need(same, 'code changed while it ran: run it again');
    const record = { step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(code), code };
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (bad.length) return;
    const line = `Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`;
    if (flag === '--report') writeFileSync(report, `${read(report).split('\n').filter((l) => !/^[\s>*_`-]*Verify:/.test(l)).join('\n').trimEnd()}\n\n${line}\n`);
    console.log(line);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the builder runs "node autobuild/steps/tadt2-checks.mjs save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    needWork(step);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const line = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s/m.exec(read(`autobuild/reports/${step}.md`));
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    // The step's own files only: what another worktree's step added meanwhile is covered by that step's run and the next one.
    const now = { ...Object.fromEntries(Object.keys(x.code).map((k) => [k, existsSync(k) ? sum(k) : null])), ...codeFiles() };
    const changed = Object.keys(now).filter((k) => now[k] !== x.code[k]).sort();
    if (changed.length === 0) return;
    if (!inReview(step)) { bad.push(`the code changed after the full run (${changed.join(', ')}): run save again`); return; }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run (the next step's full run covers it): ${changed.join(', ')}`);
  },

  archived() {
    need(!existsSync('autobuild/specs/TADT2'), 'autobuild/specs/TADT2 is still there (order 13 of the owner)');
    need(existsSync('autobuild/archive/TADT2/SPEC.md'), 'autobuild/archive/TADT2/SPEC.md is missing');
    need(!existsSync('autobuild/archive/TADT2/failed'), 'autobuild/archive/TADT2/failed holds patches of failed attempts: delete them');
    const r = spawnSync('git', ['grep', '-l', 'specs/TADT2', '--', '.', ':!autobuild/archive'], { encoding: 'utf8' });
    for (const f of lines(r.stdout)) bad.push(`${f} still points to autobuild/specs/TADT2`);
  },

  clean() {
    const gone = lines(git('diff', '--no-renames', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive')).filter((l) => !/\tautobuild\/specs\/TADT2\//.test(l));
    need(gone.length === 0, `files deleted since origin/main:\n${gone.join('\n')}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadt2-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadt2-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
// The log of `save` ends with its line `Verify: exit 0 …`: the orchestrator waits for that.
if (!['req', 'part', 'steps', 'save'].includes(name)) console.log(`tadt2-checks ${name}: ok`);
