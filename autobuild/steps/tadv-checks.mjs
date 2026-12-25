// The plan's checks of track TADV. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadv-checks.mjs <command> [arguments]
// req <id>...            prints these requirements from autobuild/SPEC.md (reading aid)
// free                   no code of the track names a piece of advertising that is not in main (free steps only)
// needs                  what TADS brings is in origin/main and in this checkout
// scope                  no file was changed that the track never edits
// tests <path>...        vitest runs these files or folders: each exists and ran, nothing failed, nothing skipped
// save <step>            (builder) the full `pnpm verify` to its end, recorded with a hash of all code
// verified <step>        that record says exit 0 and is of the code as it is now (or as the reviewer left it)
// proof <name> <step>    a long measurement (KAD20, KAD20-planted, KAD21-events, KAD21-rest): a recorded run on the same
//                        product source, migrations and tool counts (tests do not), else it runs now and is recorded
// reviewer <step>        after the review of a step that changed who may read the report: it ran on Fable, or on Opus with
//                        the usage reading (70 % or more) in a line of autobuild/FABLE_OWED.md
// reviewed               the same of every step committed so far, whatever step runs now; a dropped review fails
// screens <step>         the section "## For the screens" of its report names, for each track that builds the screens, what
//                        they must offer or link to
// clean                  no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const lines = (t) => t.split('\n').filter(Boolean);
const REPORTS = 'autobuild/reports';
const STEP = /^TADVS\d\d[A-Za-z0-9]*$/;
const git = (args, env = {}) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const inMain = (pattern, path) =>
  spawnSync('git', ['grep', '-q', '-e', pattern, 'origin/main', '--', path]).status === 0 &&
  spawnSync('git', ['grep', '-q', '-e', pattern, '--', path]).status === 0;
/** Where the run is: `{ id, phase }` of autobuild/state.json. */
const current = () => json('autobuild/state.json')?.current ?? {};

/** Files the track changed since its plan: its own commits (no merges) and the working tree. */
const changed = () => {
  const plan = lines(git(['log', '--format=%H', '--grep=^autobuild: plan for erp-final-TADV'])).at(-1);
  if (!plan) throw new Error('no commit "autobuild: plan for erp-final-TADV" (a shallow clone? git fetch --unshallow origin)');
  const files = new Set(lines(git(['log', '--first-parent', '--no-merges', '--format=', '--name-only', `${plan}..HEAD`])));
  for (const l of lines(git(['status', '--porcelain', '--untracked-files=all', '--no-renames']))) files.add(l.slice(3));
  return [...files].sort();
};

const CODE = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
/** Every code file of the checkout with the hash of its content as it is now; documents do not count. */
const tree = () => {
  mkdirSync('.tmp', { recursive: true });
  const index = `${process.cwd()}/.tmp/tadv-index-${process.pid}`;
  copyFileSync(git(['rev-parse', '--git-path', 'index']).trim(), index);
  try {
    const env = { GIT_INDEX_FILE: index };
    git(['add', '-A', '--', ...CODE], env);
    const all = lines(git(['ls-files', '-s', '--', ...CODE], env)).filter((l) => !l.endsWith('.md'));
    return Object.fromEntries(all.map((l) => { const [meta, f] = l.split('\t'); return [f, meta.split(' ')[1]]; }));
  } finally { rmSync(index, { force: true }); rmSync(`${index}.lock`, { force: true }); }
};
/** The same of the last commit: during a review, the build that passed. */
const committed = () => Object.fromEntries(lines(git(['ls-tree', '-r', 'HEAD', '--', ...CODE])).filter((l) => !l.endsWith('.md'))
  .map((l) => { const [meta, f] = l.split('\t'); return [f, meta.split(' ')[2]]; }));
/** What a measurement depends on: product source, migrations and its tool; no test and no document. */
const measured = () => Object.fromEntries(Object.entries(tree()).filter(([f]) => /^packages\/([^/]+\/src|db\/migrations)\/|^tools\/kpi\/ads-reach/.test(f)));
const hashOf = (files) => createHash('sha256').update(JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex');
/** `a` and `b` are two results of `tree`: the files that differ. */
const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();

// Files no step of this track edits (autobuild/SPEC.md, "Never edited", and the rules of the run).
const NEVER = [
  /^packages\/ads/, /^packages\/workflow\/src\/editor\//, /^packages\/server\/src\/connectors\//,
  /^packages\/server\/src\/jobs\/workflows-trigger\.ts$/, /^packages\/server\/src\/usage\.ts$/,
  /^packages\/server\/src\/advertising\/(?!reach\/|jobs\.ts$|index\.ts$|report\/report\.ts$)/,
  /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^tools\/checks\//, /^templates\//,
  /^autobuild\/(specs|kit|archive|tracks)\//, /^autobuild\/(RULES|CHAIN\w*|COORDINATION|PLANNING|ORCHESTRATOR)\.md$/, /^autobuild\/(ab|coord)\.mjs$/,
  /^autobuild\/UI_DEFERRED\.md$/,
];

const KPI = 'node tools/kpi/ads-reach.mjs --only';
const PROOFS = {
  KAD20: `${KPI} KAD20 --gate`, 'KAD20-planted': `${KPI} KAD20 --plant all --gate`,
  'KAD21-events': `${KPI} KAD21 --part events --gate`, 'KAD21-rest': `${KPI} KAD21 --part rest --gate`,
};

// The function that decides who may read the report, and the handler that asks it. The rule holds from the commit that brings
// the function on, for every step that changes one of the two, also one a rescue split off.
const DECIDES = 'packages/server/src/advertising/reach/may-read-report.ts';
const PERMISSION = [DECIDES, 'packages/server/src/procedures/advertising/public.ts'];
/** What is wrong with the review of a step that changed a permission. */
const checkReview = (step) => {
  const found = /^Reviewed on: (fable|opus), high\s*$/m.exec(read(`${REPORTS}/${step}.review.md`))?.[1];
  need(found, `the review report of ${step} lacks the line "Reviewed on: fable, high"`);
  if (found !== 'opus') return;
  const usage = lines(read('autobuild/FABLE_OWED.md')).filter((l) => l.startsWith(`| TADV | ${step} |`))
    .map((l) => /Fable usage: (\d+(?:\.\d+)?) %/.exec(l)?.[1]).find(Boolean);
  need(Number(usage) >= 70, `${step} was reviewed on Opus, which is allowed only from 70 % of the week's Fable usage on: autobuild/FABLE_OWED.md needs a line "| TADV | ${step} | ..." with "Fable usage: <70 or more> %" (reading: ${usage ?? 'none'})`);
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
  free() {
    // A word that the same file has in origin/main came with a merge of main and is not ours.
    const foreign = /@erp\/ads\b|\bads_[a-z]\w*|\badsReport\b|\bfeature:\s*'advertising\.(?!workflows')[^']*'|'advertising\.(?:core|public)'|\bTAD[A-UW-Z]\b/g;
    for (const f of changed().filter((x) => /\.(ts|tsx|mjs|sql)$/.test(x) && !/^(autobuild|docs)\//.test(x) && existsSync(x))) {
      const main = spawnSync('git', ['show', `origin/main:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout ?? '';
      const hits = [...new Set((read(f).match(foreign) ?? []).filter((w) => !main.includes(w)))];
      need(hits.length === 0, `${f} names ${hits.join(', ')}, which is not in main: a free step may not`);
    }
  },
  needs() {
    need(inMain('adsReport', 'packages/server/src/advertising'), 'adsReport is not in origin/main and this checkout: TADS is not merged here, so this step may not start');
    need(inMain('ads_platforms', 'packages/db/migrations/platform'), 'the table platform.ads_platforms is not in origin/main and this checkout');
    need(inMain("'advertising.core'", 'packages/config/src/features.ts'), 'the feature key advertising.core is not in origin/main and this checkout');
    // The first two come from free steps of TADS, and its contracts (TADSS25a) may land on main alone: its later half must be
    // there too, the events, the exports and the handlers.
    for (const topic of ['advertising.started', 'advertising.stopped', 'advertising.change.applied', 'advertising.limit.near']) {
      need(inMain(topic.replaceAll('.', '\\.'), 'packages/server/src/advertising'), `nothing in origin/main writes the event ${topic}: only a part of TADS is merged`);
    }
    need(inMain('adsReport', 'packages/server/src/advertising/index.ts'), 'packages/server/src/advertising/index.ts of origin/main does not export adsReport: only a part of TADS is merged');
    need(inMain('results:', 'packages/api-contract/src/contract/advertising'), 'the procedure advertising.results is not in the contract of origin/main: only a part of TADS is merged');
    need(inMain('results', 'packages/server/src/procedures/advertising'), 'advertising.results has no handler in origin/main: only a part of TADS is merged');
    need(inMain('platformSwitch', 'packages/server-admin/src/advertising/switch.ts'), 'the switch for all platforms (platformSwitch) is not in origin/main');
  },
  scope() { for (const f of changed()) need(!NEVER.some((re) => re.test(f)), `${f} is not a file this track may change`); },
  tests(...paths) {
    const out = `.tmp/tadv-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const ran = (json(out)?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    rmSync(out, { force: true });
    need(paths.length > 0 && r.status === 0, `the tests ended with ${r.status}`);
    for (const p of paths) need(ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: no test file ran`);
    for (const x of ran.filter((y) => paths.includes(y.file) || y.file.includes('advertising/reach'))) {
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },
  save(step) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id>');
    rmSync('.tmp/verify/vitest.json', { force: true });
    mkdirSync('.tmp', { recursive: true });
    const log = `.tmp/tadv-verify-${step}.log`;
    const before = tree();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = json('.tmp/verify/vitest.json');
    const red = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0 && j?.numFailedTests === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${red.join(', ') || 'see the log'} (${log})`);
    need(differ(before, tree()).length === 0, 'code changed while it ran: run it again');
    if (bad.length) return;
    mkdirSync(REPORTS, { recursive: true });
    writeFileSync(`${REPORTS}/${step}.verify.json`, `${JSON.stringify({ step, at: new Date(at).toISOString(), exit: 0, seconds, files: j.testResults.length, tests: j.numTotalTests, hash: hashOf(before) })}\n`);
    console.log(`Verify: exit 0 in ${seconds} s (${j.testResults.length} test files, ${j.numTotalTests} tests)`);
  },
  verified(step) {
    const x = json(`${REPORTS}/${step}.verify.json`);
    if (!x) throw new Error(`no record of a full run: the builder runs "node autobuild/steps/tadv-checks.mjs save ${step}"`);
    need(x.step === step && x.exit === 0 && x.files > 1000, `${REPORTS}/${step}.verify.json is not the record of a full green run`);
    need(new RegExp(`^[\\s>*_\`-]*Verify: exit 0 in ${x.seconds} s`, 'm').test(read(`${REPORTS}/${step}.md`)), `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = tree();
    if (hashOf(now) === x.hash) return;
    const built = committed();
    if (current().id !== step || current().phase !== 'review' || hashOf(built) !== x.hash) { bad.push('code changed after the full run: run save again'); return; }
    const moved = differ(built, now);
    const review = read(`${REPORTS}/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const f of moved) need(review.includes(f), `the review report of ${step} does not name ${f}`);
  },
  proof(name, step) {
    if (!Object.hasOwn(PROOFS, name ?? '') || !STEP.test(step ?? '')) throw new Error(`proof ${Object.keys(PROOFS).join('|')} <step id>`);
    const file = `${REPORTS}/proof/${name}.json`;
    const hash = hashOf(measured());
    const old = json(file);
    if (old?.name === name && old.exit === 0 && old.hash === hash) { console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} in ${old.step} on the same product code`); return; }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', PROOFS[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    need(r.status === 0, `${PROOFS[name]} ended with ${r.status} after ${seconds} s`);
    need(hashOf(measured()) === hash, 'code changed while it ran: run it again');
    if (bad.length) return;
    mkdirSync(`${REPORTS}/proof`, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ name, step, at: new Date(at).toISOString(), exit: 0, seconds, hash })}\n`);
  },
  reviewer(step) {
    const c = current();
    if (c.id !== step || c.phase !== 'review') { console.log(`reviewer ${step}: asked for after the review`); return; }
    const touched = c.base && existsSync(DECIDES) ? lines(git(['diff', '--name-only', c.base, '--', ...PERMISSION])) : [];
    if (touched.length === 0 && step !== 'TADVS07') { console.log(`reviewer ${step}: no permission changed`); return; }
    checkReview(step);
  },
  reviewed() {
    const steps = new Set();
    let from = false;
    let step;
    for (const line of lines(git(['log', '--reverse', '--first-parent', '--no-merges', '--format=commit %s', '--name-only', '--', ...PERMISSION]))) {
      if (line.startsWith('commit ')) { step = /^commit (TADVS\w+): /.exec(line)?.[1]; continue; }
      from ||= line === DECIDES;
      if (from && step) steps.add(step);
    }
    need(steps.size > 0, `no step has committed ${DECIDES}`);
    for (const id of steps) {
      if (id === current().id) continue;
      need(json('autobuild/state.json')?.steps?.[id]?.review === 'applied', `${id} changed who may read the report and its review was not applied`);
      checkReview(id);
    }
    console.log(`permission changes: ${[...steps].join(', ') || 'none'}`);
  },
  screens(step) {
    const report = `${REPORTS}/${step}.md`;
    const section = /^## For the screens\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(read(report))?.[1];
    if (section === undefined) { bad.push(`${report} has no section "## For the screens"`); return; }
    // Each track's part starts on a line that begins with its id and ends where the other one starts.
    const parts = { TUI04: ['WORKFLOW_EVENTS', '`where`', '`run_as_required`', '`builder.', '`workflows.'], TADU1: ['`advertising.public.report`', '`advertising.public`', '`advertising.results`', 'docs/API.md'] };
    const at = Object.keys(parts).map((track) => [section.search(new RegExp(`^[-*# ]*${track}\\b`, 'm')), track]).sort(([a], [b]) => a - b);
    at.forEach(([from, track], i) => {
      const part = from < 0 ? '' : section.slice(from, at[i + 1]?.[0]);
      need(part !== '', `the section "For the screens" of ${report} has no part that starts a line with ${track}`);
      if (part !== '') for (const word of parts[track]) need(part.includes(word), `the section "For the screens" of ${report} says nothing of ${word} for ${track}`);
    });
  },
  clean() {
    const gone = git(['diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive']).trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadv-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadv-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (name !== 'req') console.log(`tadv-checks ${name}: ok`);
