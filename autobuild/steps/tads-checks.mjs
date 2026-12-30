// The plan's checks of track TADS. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tads-checks.mjs <command> [arguments]
// req <id>...           prints the paragraphs of these requirements from autobuild/SPEC.md (reading aid)
// free                  no file of the track imports @erp/ads or advertising/transport (free steps only)
// needs <tadk|tadh>...  the named tracks are in origin/main and in this checkout (steps that need them)
// scope                 only files the track may touch were changed since the plan commit
// only <step>           a step that can land on main alone changed nothing but its own files
// contract              advertising/wire.ts is autobuild/specs/part-41/wire.ts.txt byte for byte
// tests <path>...       `pnpm test` of these files or folders: each exists and ran, all green; nothing skipped in a file that
//                       is named here or belongs to the track
// attacks [--complete|--step <id>|--all|<id>...]  the attack cases: without an argument, the list of what runs; --complete, the
//                       set itself (60 cases, nine groups, each step runs `attacks --step` and is no later than TADSS28); --step, --all or ids, those run as `attackCase('<id>')`
// proof <name> [<step>] a long proof (KAD1, KAD2, KAD2-planted, KAD3, KAD11, KAD12): a recorded run on exactly this code
//                       counts, with <step> only one made in that step; else it runs now and is recorded
// report <step> <l>...  the step report has a line that starts with each given text
// save <step>           (session) runs the full `pnpm verify` to its end and records exit, time, counts and a hash of
//                       the changed code in autobuild/reports/<step>.verify.json
// github <step> <sha>   (session) the same record from GitHub's run of that pushed commit: every job there, ended and green, on the
//                       code as it is now. Self-test: node autobuild/steps/tads-checks-github.selftest.mjs
//                       Both put the line `Verify: exit 0 in <s> s ...` in the place of the report's `Full run: left to the session`
// verified <step>       that record says exit 0 and is of the code as it is now (or as the reviewer left it)
// owed <step>           after the review: a review planned on fable says which model it ran on (`Review model:`), and one that ran on
//                       Opus has its line in autobuild/FABLE_OWED.md; any other review asked here says `Fable owed:`, `none` or files
//                       with that line
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const SERVER = 'packages/server/src/advertising';
const TESTS = 'packages/server/test/advertising';
const STEP = /^TADSS\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
/** Every file below a folder. */
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);

/** The commit `ab.mjs init` made for this plan. */
const base = () => {
  const all = lines(git('log', '--format=%H', '--grep=^autobuild: plan for erp-final-TADS'));
  if (all.length === 0) throw new Error('no commit "autobuild: plan for erp-final-TADS" found (a shallow clone? git fetch --unshallow origin)');
  return all[all.length - 1];
};
/** Files the track itself changed since the plan: its own commits and the working tree, no merges. */
const changedFiles = () => {
  const files = new Set(lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${base()}..HEAD`)));
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) files.add(l.slice(3));
  return [...files].sort();
};
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
/** SHA-256 per changed code file; documents and the run's own files do not count. */
const codeFiles = () => {
  const out = {};
  for (const f of changedFiles()) {
    if (!isCode(f)) continue;
    out[f] = existsSync(f) && statSync(f).isFile() ? sum(f) : null;
  }
  return out;
};
/** One hash of all code of the checkout, whoever wrote it: tracked blobs, with changed and new files as they are now. */
const treeHash = () => {
  const roots = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
  const files = {};
  for (const l of lines(git('ls-files', '-s', '--', ...roots))) { const [meta, f] = l.split('\t'); files[f] = meta.split(' ')[1]; }
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames', '--', ...roots))) {
    const f = l.slice(3);
    if (existsSync(f) && statSync(f).isFile()) files[f] = git('hash-object', '--', f).trim(); else delete files[f];
  }
  return hashOf(Object.entries(files).filter(([f]) => !f.endsWith('.md')).sort(([a], [b]) => (a < b ? -1 : 1)));
};
/** The same record of `files` as they are in a commit. */
const codeFilesAt = (sha, files) => Object.fromEntries(files.map((f) => {
  const r = spawnSync('git', ['cat-file', 'blob', `${sha}:${f}`], { maxBuffer: 64 * 1024 * 1024 });
  return [f, r.status === 0 ? createHash('sha256').update(r.stdout).digest('hex') : null];
}));
const hashOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex');

const REPO = 'Abdes77/System_infra';
/** Jobs a pull request must have run, and those ci.yml itself leaves out there (they run on a push to `main` alone). */
const JOBS = ['static', 'tests', 'verify', 'browser', 'second-factor', 'e2e'];
const LEFT_OUT = ['migrate', 'deploy'];
/** The names of GitHub's check runs that commit must have: each job of its ci.yml, one name per part of a job in parts. */
const jobsOf = (sha) => {
  const text = git('show', `${sha}:.github/workflows/ci.yml`);
  const blocks = text.slice(text.search(/^jobs:/m)).split(/^ {2}(?=[a-z][a-z0-9-]*:$)/m).slice(1);
  const jobs = Object.fromEntries(blocks.map((b) => [b.slice(0, b.indexOf(':')), b]));
  for (const j of JOBS) need(jobs[j], `ci.yml of ${sha} has no job ${j}: this check no longer knows the workflow`);
  return Object.entries(jobs).filter(([j]) => !LEFT_OUT.includes(j)).flatMap(([j, b]) => {
    if (!/^ {6}matrix:/m.test(b)) return [j];
    const parts = /^ {8}shard: \[([0-9, ]+)\]$/m.exec(b)?.[1].split(',').map((x) => x.trim()) ?? [];
    need(parts.length > 0, `ci.yml of ${sha}: the parts of job ${j} cannot be read`);
    return parts.map((n) => `${j} (${n})`);
  });
};
/** Every check run GitHub has for a commit. */
const checkRuns = (sha) => {
  const all = [];
  for (let page = 1; ; page += 1) {
    const r = spawnSync('gh', ['api', `repos/${REPO}/commits/${sha}/check-runs?per_page=100&page=${page}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`GitHub does not answer for ${sha} (is it pushed?): ${(r.stderr || r.error?.message || '').trim()}`);
    const x = JSON.parse(r.stdout);
    all.push(...x.check_runs);
    if (all.length >= x.total_count) return all;
    if (x.check_runs.length === 0) throw new Error(`GitHub gave ${all.length} of ${x.total_count} check runs of ${sha}`);
  }
};
/** The line of the full run, in the place where the builder left it to the session. */
const tellReport = (step, line) => {
  const f = `autobuild/reports/${step}.md`;
  const t = read(f);
  const open = /^[ >*_`-]*Full run:[ *_`]*left to the session.*$/m;
  if (open.test(t)) writeFileSync(f, t.replace(open, () => line));
  else if (!t.split('\n').includes(line)) console.log(`${f} has no line "Full run: left to the session": put the next line in it by hand`);
  console.log(line);
};

// What the track may touch (autobuild/SPEC.md, "Existing files the track edits", and the plan's additions).
const ALLOWED = [
  /^packages\/server\/src\/advertising\/(?!transport\/|funds\/|platforms\/)/,
  /^packages\/server\/src\/advertising\/transport\/wire-types\.ts$/,
  /^packages\/server\/test\/advertising\/(?!transport\/|funds\/|platforms\/)/,
  /^packages\/server\/test\/advertising\/transport\/wire-types\.test\.ts$/,
  // TADSS07e alone, held to its files by `only`: the two reads without the features (docs/DECISIONS.md, replan of 29 December 2026).
  /^packages\/server\/(src\/advertising\/transport\/(index|connected|read-back|figures-read)|test\/advertising\/transport\/(send-wire|managed|read-back|figures-read)\.test)\.ts$/,
  // The assistant's rule rows for the procedures TADSS25c mounts (check `assistant-actions`).
  /^packages\/server\/src\/assistant\/rules\//,
  // The line of each schedule of ours (check `automations-registered`).
  /^packages\/server\/src\/automations\/exceptions\.json$/,
  /^packages\/server\/src\/procedures\/(advertising\/|index\.ts$)/,
  /^packages\/server\/src\/(index|testing)\.ts$/, /^packages\/server\/src\/jobs\/index\.ts$/,
  /^packages\/server\/src\/connectors\/uses\.ts$/,
  /^packages\/server\/src\/notifications\/locales\/en\.json$/,
  /^packages\/server\/test\/(isolation|isolation-inputs|isolation-jobs|permissions|billing-stage|notifications|jobs)\//,
  /^packages\/server\/package\.json$/, /^\.dependency-cruiser\.cjs$/, /^pnpm-lock\.yaml$/, /^\.env\.example$/,
  /^packages\/api-contract\/src\/(contract\/(advertising\/|index\.ts$)|schemas\/(advertising|index)\.ts$|index\.ts$)/,
  /^packages\/api-contract\/test\//, /^contracts\//,
  /^packages\/api-contract-admin\/(src\/(advertising\/|contract\.ts$|roles\.ts$|index\.ts$)|test\/)/,
  /^packages\/server-admin\/src\/(advertising\/|index\.ts$|procedures\/(advertising\/|index\.ts$|tenants\.ts$|delete\.ts$|reopen\.ts$)|lifecycle\/delete\.ts$|auth\/(names|index)\.ts$|audit\.ts$|fleet\/|restore\/outside\.ts$)/,
  // What a workspace gets of a new table or column, and the test that decides on its names.
  /^packages\/server-admin\/src\/lifecycle\/export-columns\.ts$/, /^packages\/server\/test\/export\/export-secrets\.test\.ts$/,
  /^packages\/server-admin\/test\//,
  /^packages\/jobs\/(src\/(registry|schedules|index)\.ts$|test\/)/,
  /^packages\/db\/migrations\/((tenant|platform)\/411\d_[a-z_]+|platform\/4177_ads_alarm_codes)\.sql$/,
  /^packages\/db\/src\/(tenant-tables|platform-api|contract|ads-lists|index)\.ts$/, /^packages\/db\/src\/schema\/(tenant|platform)\.ts$/,
  /^packages\/db\/test\//, /^packages\/permissions\/test\/matrix\//, /^packages\/i18n\/locales\/(en|ar-XB)\.json$/,
  // TADSS02c and TADSS02d, each held to its own files by `only`. No other step touches the kernel (plan.json protects it).
  /^packages\/ads\/(src\/(capabilities|plan-rules|guard|index)|test\/(capabilities|plan-rules|spend-effect|exports|hostile)\.test)\.ts$/,
  /^tools\/(ads|kpi|seed|accept)\//, /^tools\/test\//, /^vitest\.config\.ts$/, /^package\.json$/,
  /^tools\/contract-(frozen|pending)\.json$/, /^THIRD_PARTY\.md$/,
  /^docs\/(ARCHITECTURE|HOWTO|RUNBOOK|THREAT_MODEL|DECISIONS|BUILD_REPORT|HUMAN_TODO|KPI_LOG)\.md$/, /^docs\/acceptance\/suites\.json$/,
  /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_REVIEW\.md|LANE_2\.md|FABLE_OWED\.md|FINDINGS\.md|UI_DEFERRED\.md|steps\/|reports\/|failed\/|handoff\/TADS\/HANDOVER\.md$)/,
];

/** Files of another track that one step may touch, and nobody of ours before it: the kind `country_fee` of TADY's ledger (contract section 11). */
const FROM_STEP = {
  TADSS22e: /^packages\/server\/(src\/advertising\/funds\/(country-fee|ledger|types|book|index|staff)|test\/advertising\/funds\/((country-fee|shared|ledger|ledger\.selftest)\.test|ledger\.(cases|properties|reference)))\.ts$/,
  TADSS22f: /^packages\/server\/(src\/advertising\/funds\/(fee-back|refund|sync)|test\/advertising\/funds\/(fee-back|dispute|refund)\.test)\.ts$/,
};
/** The step is under way, or has a commit. */
const begun = (step) => (existsSync('autobuild/state.json') && json('autobuild/state.json')?.current?.id === step)
  || lines(git('log', '--first-parent', '--no-merges', '--format=%H', `--grep=^${step}\\b`, `${base()}..HEAD`)).length > 0;

/** Steps held to their own files (all but 07e can land on `main` alone, contract section 16), reports and FINDINGS.md aside. */
const ONLY = {
  TADSS07e: /^(packages\/server\/(src\/advertising\/transport\/(index|connected|read-back|figures-read)|test\/advertising\/transport\/(send-wire|managed|read-back|figures-read)\.test)\.ts|docs\/(ARCHITECTURE|DECISIONS)\.md|packages\/server\/test\/advertising\/attacks\/door\.json|tools\/test\/count-baseline\.json)$/,
  TADSS02c: /^packages\/ads\/(src\/(capabilities|plan-rules)|test\/(capabilities|plan-rules)\.test)\.ts$/,
  TADSS02d: /^packages\/ads\/(src\/(guard|index)|test\/(spend-effect|exports|hostile)\.test)\.ts$/,
  TADSS25a: /^(packages\/api-contract\/(src\/(schemas\/(advertising|index)|contract\/advertising\/core|index)|test\/advertising-schemas\.test)|packages\/api-contract-admin\/(src\/(advertising\/(schemas|tenant|plans|changes)|index)|test\/advertising-schemas\.test))\.ts$/,
};

const commands = {
  /** The step changed nothing but its own files: its commits and what is not committed yet. */
  only(step) {
    const mine = ONLY[step];
    if (!mine) { bad.push(`${step} is no step held to its own files`); return; }
    const files = new Set(lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `--grep=^${step}\\b`, `${base()}..HEAD`)));
    // Under way, every commit since the step was issued is its work, whatever its first line says (contract section 1, "By GitHub").
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    if (current?.id === step && current.base) for (const f of lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${current.base}..HEAD`))) files.add(f);
    for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) files.add(l.slice(3));
    const code = [...files].filter((f) => !f.startsWith('autobuild/')).sort();
    for (const f of code) need(mine.test(f), `${step} may not change ${f}`);
    if (bad.length === 0) console.log(`only ${step}: ${code.length} files, all its own`);
  },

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
    // Everything the track changed, wherever it is, and its own folders.
    const mine = [...new Set([...changedFiles(), ...walk(SERVER), ...walk(TESTS)])]
      .filter((f) => /\.(ts|tsx|mjs|cjs)$/.test(f) && !/^(autobuild|docs)\//.test(f) && !/advertising\/(transport|funds)\//.test(f) && existsSync(f));
    for (const f of mine) {
      need(!/from\s+['"]@erp\/ads(\/simulate)?['"]|import\(\s*['"]@erp\/ads(\/simulate)?['"]|from\s+['"][./]*[^'"]*advertising\/transport|from\s+['"]\.{1,2}\/(\.\.\/)*transport\//.test(read(f)),
        `${f} imports @erp/ads or advertising/transport: a free step may not`);
      // Feature keys only: event topics, audit actions and the staff right advertising.manage are other names.
      need(!/\bfeature\s*:\s*['"`]advertising\./.test(read(f)), `${f} names a feature key advertising.*: TADH brings them`);
      if (f === 'packages/config/src/features.ts') need(!/['"]advertising\./.test(read(f)), `${f} adds a feature key advertising.*`);
    }
    if (!existsSync('packages/ads')) need(!read('packages/server/package.json').includes('"@erp/ads"'), 'packages/server/package.json names @erp/ads');
  },

  needs(...tracks) {
    const files = {
      tadk: ['packages/ads/src/index.ts', 'packages/ads/src/budget.ts', 'packages/ads/src/simulate/index.ts', 'packages/ads/test/kad1/pipeline.ts'],
      tadh: ['packages/server/src/advertising/transport/index.ts', 'packages/server/src/advertising/transport/fake.ts', 'packages/db/migrations/platform/4101_ads_managers.sql'],
    };
    need(tracks.length > 0 && tracks.every((t) => Object.hasOwn(files, t)), 'needs tadk|tadh');
    for (const t of tracks) for (const f of files[t] ?? []) {
      need(spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status === 0, `${f} is not in origin/main: ${t.toUpperCase()} is not merged, so this step may not start`);
      need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope() {
    const open = Object.entries(FROM_STEP).filter(([step]) => begun(step)).map(([, re]) => re);
    for (const f of changedFiles()) need([...ALLOWED, ...open].some((re) => re.test(f)), `${f} is not a file of this track`);
  },

  contract() {
    need(sum('autobuild/specs/part-41/wire.ts.txt') === SUM, 'the contract file changed: stop and report');
    need(existsSync(`${SERVER}/wire.ts`) && sum(`${SERVER}/wire.ts`) === SUM, `${SERVER}/wire.ts is not the contract file`);
  },

  tests(...paths) {
    const out = `.tmp/tads-tests-${process.pid}.json`;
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

  attacks(...args) {
    const dir = `${TESTS}/attacks`;
    const files = walk(dir).filter((f) => f.endsWith('.json'));
    const cases = files.flatMap((f) => json(f)?.cases ?? []);
    need(cases.length > 0, `${dir} holds no case`);
    const known = new Set(cases.map((c) => c.id));
    const roots = [TESTS, 'packages/server/test/isolation', 'packages/server/test/isolation-jobs', 'packages/server/test/billing-stage', 'packages/permissions/test/matrix', 'packages/server-admin/test', 'packages/db/test', 'tools/ads', 'tools/test'];
    const text = roots.flatMap(walk).filter((f) => /\.tsx?$/.test(f) && !f.startsWith(`${dir}/`)).map(read).join('\n');
    const run = new Set([...text.matchAll(/attackCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    for (const id of run) need(known.has(id), `attackCase('${id}') names no case`);
    const steps = json('autobuild/plan.json')?.steps ?? [];
    const plan = steps.map((x) => x.id);
    const asks = new Set(steps.filter((x) => x.checks?.some((c) => (c.cmd ?? '').includes(`attacks --step ${x.id}`))).map((x) => x.id));
    let wanted = args.filter((x) => !x.startsWith('--'));
    if (args[0] === '--complete') {
      need(cases.length >= 60, `only ${cases.length} attack cases, at least 60 expected`);
      need(known.size === cases.length, 'an id stands twice');
      for (const g of ['routes', 'foreign-ids', 'claim', 'door', 'people', 'lying-platform', 'clock', 'others-money', 'leaks'])
        need(files.some((f) => { const x = json(f); return x?.group === g && x.cases?.length > 0; }), `group ${g} is missing or empty`);
      for (const c of cases) {
        const at = plan.indexOf(c.step);
        need(at > plan.indexOf('TADSS02a'), `${c.id}: step "${c.step}" is no later step of the plan`);
        need(at <= plan.indexOf('TADSS28'), `${c.id}: step "${c.step}" stands after TADSS28`);
        need(at < 0 || asks.has(c.step), `${c.id}: the checks of step "${c.step}" have no attacks --step ${c.step}`);
      }
    } else if (args[0] === '--all') wanted = [...known];
    else if (args[0] === '--step') {
      need(plan.includes(args[1]), `attacks --step: "${args[1]}" is no step of the plan`);
      wanted = cases.filter((c) => c.step === args[1]).map((c) => c.id);
    }
    for (const id of wanted) { need(known.has(id), `no attack case ${id}`); need(run.has(id), `attack case ${id} is run by no test`); }
    console.log(`attack cases: ${cases.length}, asked for ${wanted.length}, run ${[...known].filter((id) => run.has(id)).length}, not yet: ${[...known].filter((id) => !run.has(id)).join(' ') || 'none'}`);
  },

  proof(name, step) {
    const server = 'node tools/kpi/ads-server.mjs --only';
    const runs = {
      KAD1: 'node tools/kpi/ads-kernel.mjs --gate', KAD2: `${server} KAD2 --gate`, 'KAD2-planted': `${server} KAD2 --plant all --histories 100 --gate`,
      KAD3: `${server} KAD3 --gate`, KAD11: `${server} KAD11 --gate`, KAD12: `${server} KAD12 --gate`,
    };
    if (!Object.hasOwn(runs, name ?? '')) throw new Error(`proof ${Object.keys(runs).join('|')} [<step>]`);
    const file = `autobuild/reports/proof/${name}.json`;
    const hash = treeHash();
    const old = existsSync(file) ? json(file) : null;
    if (old?.name === name && old.exit === 0 && old.hash === hash && (step === undefined || old.step === step)) {
      console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} in ${old.step} on exactly this code`);
      return;
    }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', runs[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    need(r.status === 0, `${runs[name]} ended with ${r.status} after ${seconds} s`);
    need(treeHash() === hash, 'code changed while it ran: run it again');
    rmSync(file, { force: true });
    if (bad.length) return;
    mkdirSync('autobuild/reports/proof', { recursive: true });
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current?.id : null;
    writeFileSync(file, `${JSON.stringify({ name, step: step ?? current ?? null, at: new Date(at).toISOString(), exit: 0, seconds, hash }, null, 1)}\n`);
  },

  report(step, ...starts) {
    const t = read(`autobuild/reports/${step}.md`).split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer`);
  },

  save(step) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id>');
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    rmSync(out, { force: true });
    rmSync(vitest, { force: true });
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const before = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tads-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    const same = hashOf(before) === hashOf(codeFiles());
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tads-verify-${step}.log)`);
    need(same, 'code changed while it ran: run it again');
    const record = { step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(before), code: before };
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (!bad.length) tellReport(step, `Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`);
  },

  github(step, ref) {
    if (!STEP.test(step ?? '') || !/^[0-9a-f]{40}$/.test(ref ?? '')) throw new Error('github <step id> <the full 40 characters of the pushed commit>');
    const out = `autobuild/reports/${step}.verify.json`;
    git('cat-file', '-e', `${ref}^{commit}`);
    // The same code: what we changed, by its hash, and nothing else that differs, such as a merge of `main` made since.
    const code = codeFiles();
    const there = codeFilesAt(ref, Object.keys(code));
    const differ = new Set(Object.keys(code).filter((f) => code[f] !== there[f]));
    for (const f of lines(git('-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', ref))) if (isCode(f)) differ.add(f);
    for (const f of lines(git('-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard'))) if (isCode(f)) differ.add(f);
    need(differ.size === 0 && hashOf(code) === hashOf(there), `the code of ${ref} is not the code here (${differ.size} files): ${[...differ].sort().slice(0, 20).join(', ')}`);
    // Every job, its newest run (GitHub's ids grow).
    const newest = new Map();
    for (const c of checkRuns(ref)) {
      if (c.head_sha !== ref) { bad.push(`check run "${c.name}" is of ${c.head_sha}, not of ${ref}`); continue; }
      if (!newest.has(c.name) || c.id > newest.get(c.name).id) newest.set(c.name, c);
    }
    const asked = jobsOf(ref);
    for (const n of asked) need(newest.get(n)?.app?.slug === 'github-actions', `job "${n}" is missing`);
    for (const [n, c] of newest) {
      if (c.status !== 'completed') bad.push(`job "${n}" has not ended: ${c.status}`);
      else need(c.conclusion === 'success' || (c.conclusion === 'skipped' && LEFT_OUT.includes(n)), `job "${n}" ended with ${c.conclusion}`);
    }
    if (bad.length) return;
    const ran = [...newest.values()].filter((c) => c.conclusion === 'success');
    const from = Math.min(...ran.map((c) => Date.parse(c.started_at)));
    const seconds = Math.round((Math.max(...ran.map((c) => Date.parse(c.completed_at))) - from) / 1000);
    const jobs = Object.fromEntries([...newest].sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, c]) => [n, c.conclusion]));
    mkdirSync('autobuild/reports', { recursive: true });
    writeFileSync(out, `${JSON.stringify({ step, source: 'github', sha: ref, at: new Date(from).toISOString(), exit: 0, seconds, jobs, failedTests: 0, failedFiles: [], hash: hashOf(code), code }, null, 1)}\n`);
    tellReport(step, `Verify: exit 0 in ${seconds} s (GitHub, ${ref}, ${ran.length} jobs)`);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the session runs "node autobuild/steps/tads-checks.mjs save ${step}" or "github ${step} <sha>" (contract section 1)`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    const line = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s.*/m.exec(read(`autobuild/reports/${step}.md`));
    if (x.source === 'github') {
      if (!/^[0-9a-f]{40}$/.test(x.sha ?? '')) { bad.push(`${f} names no commit`); return; }
      for (const n of jobsOf(x.sha)) need(x.jobs?.[n] === 'success', `${f}: job "${n}" is ${x.jobs?.[n] ?? 'missing'}`);
      need(hashOf(codeFilesAt(x.sha, Object.keys(x.code))) === x.hash, `${f}: the code it names is not that of ${x.sha}`);
      need(line?.[0].includes('GitHub') && line[0].includes(x.sha), `the report of ${step} does not say that the full run is GitHub's, of ${x.sha}`);
    } else need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = codeFiles();
    if (hashOf(now) === x.hash) return;
    const changed = [...new Set([...Object.keys(now), ...Object.keys(x.code)])].filter((k) => now[k] !== x.code[k]).sort();
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    if (current?.id !== step || current?.phase !== 'review') {
      bad.push(`the code changed after the full run (${changed.join(', ')}): a new full run is needed (contract section 1)`);
      return;
    }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run (the next step's full run covers it): ${changed.join(', ')}`);
  },

  owed(step) {
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    const has = lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith(`| TADS | ${step} |`));
    const planned = json('autobuild/plan.json')?.steps?.find((x) => x.id === step)?.review?.model;
    if (current?.id !== step || current?.phase !== 'review') {
      console.log(`owed ${step}: ${has ? 'line present' : 'asked for after the review'}`);
      return;
    }
    const file = `autobuild/reports/${step}.review.md`;
    const answer = (label) => new RegExp(`^[\\s>*_\`-]*${label}:[\\s*_\`]*(\\S.*)$`, 'im').exec(read(file))?.[1];
    const line = `autobuild/FABLE_OWED.md has no line "| TADS | ${step} | ..." (the reviewer adds it)`;
    if (planned === 'fable') {
      const model = answer('Review model');
      need(/^(fable|opus)\b/i.test(model ?? ''), `${file} has no line "Review model: Fable" or "Review model: Opus" with the reason`);
      if (/^opus\b/i.test(model ?? '')) need(has, line);
    } else {
      const owed = answer('Fable owed');
      need(owed !== undefined, `${file} has no line "Fable owed: none" or "Fable owed:" with the files`);
      if (owed !== undefined && !/^none\b/i.test(owed)) need(has, line);
    }
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tads-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tads-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (name !== 'req') console.log(`tads-checks ${name}: ok`);
