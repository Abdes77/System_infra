// The plan's checks of track TADA. Owned by the plan: agents run it, never edit it. From the repository root:
//   node autobuild/steps/tada-checks.mjs <command> [arguments]
// req <id>...           prints these requirements from autobuild/SPEC.md (reading aid); `req kpis` prints the KPI table
// gate <step>           prints the commands of that step's gate from autobuild/plan.json (reading aid)
// names                 (TADAS01) every name and path the waiting briefs use, and whether the code has it: found, MISSING (another track's
//                       spec names it), or `ours?` (a waiting step of this track makes it)
// free                  (free steps) nothing the track changed uses @erp/ads*, another folder of advertising/, a feature key
//                       advertising.*, a type of the kernel written anew, or a budget. The strings of imports.test.ts, which
//                       plants such imports, are not read as imports
// needs <what>...       tadk | tads | tadw: merged in origin/main and in this checkout; budget: the list of part 39 stands in
//                       autobuild/steps/TADA-budget.md, and TADS brought the port and `shareMonths` it rests on
// scope                 only files the track may touch were changed since the plan commit
// tests <path>...       these test files or folders exist, ran and passed; nothing skipped in them
// covered <step> <path>...  the builder's full run (save) was made on exactly this code, so it holds these tests; else (a review
//                       changed code) they run now
// only <prefix>...      the uncommitted changes lie below these paths (reports, FINDINGS and DECISIONS aside)
// report <step> <l>...  the step report has a line that starts with each given text, with an answer behind it or below it
// save <step>           (builder) runs the full `pnpm verify` to its end; writes autobuild/reports/<step>.verify.json
// verified <step>       that record says exit 0 and is of the code as it is now (or as the reviewer left it)
// proof <name> [<step>] a measurement of tools/kpi/ads-planner.mjs: a recorded run on exactly this code counts, with <step>
//                       only one made in that step; else it runs now and is recorded
// readings              every KPI of the plan passed, and docs/BUILD_REPORT.md has a row with the reading the tool wrote
// docs                  the documents of TADAS18a have their headings and lines
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const SELF = 'node autobuild/steps/tada-checks.mjs';
const PLANNER = 'packages/server/src/advertising/planner';
const TESTS = 'packages/server/test/advertising/planner';
/** The commit the track was started on; what it already held is not the track's. */
const START = '25db34e2';
const STEP = /^TADAS\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is missing or not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const isFile = (f) => existsSync(f) && statSync(f).isFile();
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
/** The paths a text with one or more {a,b} stands for. */
const expand = (t) => {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(t);
  return m ? m[2].split(',').flatMap((x) => expand(`${m[1]}${x}${m[3]}`)) : [t];
};
const stateNow = () => (existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current ?? null : null);

/** The commit `ab.mjs init` made for this plan; before it, the commit the track was started on. */
const base = () => lines(git('log', '--format=%H', '--grep=^autobuild: plan for erp-final-TADA')).pop() ?? START;
/** Files the track itself changed since then: its own commits and the working tree, no merges. */
const changedFiles = () => {
  const files = new Set(lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${base()}..HEAD`)));
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) files.add(l.slice(3).replace(/^"|"$/g, ''));
  return [...files].sort();
};
/** SHA-256 per changed code file; documents and the run's own files do not count. */
const codeFiles = () => {
  const out = {};
  for (const f of changedFiles()) if (!/^(docs|autobuild)\//.test(f) && !f.endsWith('.md')) out[f] = isFile(f) ? sum(f) : null;
  return out;
};
/** One hash of all code of the checkout, whoever wrote it. */
const treeHash = () => {
  const roots = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
  const files = {};
  for (const l of lines(git('ls-files', '-s', '--', ...roots))) { const [meta, f] = l.split('\t'); files[f] = meta.split(' ')[1]; }
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames', '--', ...roots))) {
    const f = l.slice(3);
    if (isFile(f)) files[f] = git('hash-object', '--', f).trim(); else delete files[f];
  }
  return hashOf(Object.entries(files).filter(([f]) => !f.endsWith('.md')).sort(([a], [b]) => (a < b ? -1 : 1)));
};

// What the track may touch: autobuild/SPEC.md, "Its own folders" and "Existing files the track edits", and what those edits
// make necessary (schema files, pinned lists, feature lists of tests).
const ALLOWED = [
  /^packages\/server\/src\/advertising\/(planner\/|(pace|refresh-port|category-rules|jobs|index)\.ts$|plans\/|limits\/(budget|split|share)\.ts$|accounts\/|watch\/sweep\.ts$)/,
  /^packages\/server\/test\/advertising\/(planner\/|(pace|refresh-port|category-rules|exports)\.test\.ts$|plans\/|limits\/(budget|split|share)\.test\.ts$|accounts\/|managed\/)/,
  /^packages\/server\/src\/ai\/(tasks|ask-once)\.ts$/, /^packages\/server\/src\/ai\/ads-text\/index\.ts$/,
  /^packages\/server\/src\/(index|testing)\.ts$/, /^packages\/server\/src\/jobs\/index\.ts$/,
  /^packages\/server\/test\/ai\/(tasks|ask-once|model-callers)\.test\.ts$/,
  // The registers a feature key and a caller of the model stand in, and the edge server -> @erp/ads (main of 31 December 2026).
  /^packages\/server\/test\/connectors\/ads-connectors\.test\.ts$/, /^packages\/server\/src\/automations\/exceptions\.json$/,
  /^tools\/checks\/neutral-words-allow\.json$/, /^packages\/server-admin\/src\/lifecycle\/export-columns\.ts$/, /^packages\/server\/test\/export\/export-secrets\.test\.ts$/,
  /^\.dependency-cruiser\.cjs$/, /^packages\/server\/package\.json$/, /^pnpm-lock\.yaml$/,
  /^packages\/server\/test\/ai-eval\/(ads-plan\/|ads-plan[a-z-]*\.test\.ts$|cases\/ads\.plan\/|cli\.ts$|args\.ts$)/,
  /^packages\/server\/test\/(isolation|isolation-inputs|isolation-jobs|billing-stage)\//, /^packages\/server\/test\/billing\/support\.ts$/,
  /^packages\/config\/src\/(features|feature-keys)\.ts$/, /^packages\/api-contract\/test\/contract\.test\.ts$/,
  /^packages\/api-contract-admin\/(src\/(advertising\/|contract\.ts$|index\.ts$)|test\/)/,
  /^packages\/server-admin\/(src\/(procedures\/(advertising\/|index\.ts$)|audit\.ts$|restore\/outside\.ts$)|test\/)/,
  /^packages\/db\/migrations\/tenant\/4140_[a-z_]+\.sql$/, /^packages\/db\/migrations\/platform\/414[12]_[a-z_]+\.sql$/,
  /^packages\/db\/src\/(tenant-tables|platform-api|contract|ads-lists)\.ts$/, /^packages\/db\/src\/schema\/(tenant|platform)\.ts$/,
  /^packages\/db\/test\//, /^packages\/jobs\/test\//, /^packages\/permissions\/test\/matrix\//, /^contracts\//,
  /^tools\/kpi\/(ads-planner[a-z-]*\.(mjs|ts)|test\/ads-planner[a-z-]*\.test\.ts)$/, /^tools\/contract-(frozen|pending)\.json$/,
  /^vitest\.config\.ts$/, /^package\.json$/, /^THIRD_PARTY\.md$/,
  /^docs\/(ARCHITECTURE|HOWTO|RUNBOOK|THREAT_MODEL|DECISIONS|BUILD_REPORT|HUMAN_TODO|KPI_LOG)\.md$/,
  /^docs\/acceptance\/suites\.json$/, /^docs\/ai-eval\//,
  /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_REVIEW\.md|FABLE_OWED\.md|FINDINGS\.md|UI_DEFERRED\.md|steps\/|reports\/|failed\/|handoff\/TADA\/)/,
];

// Names of types only @erp/ads may define (packages/ads/src/index.ts on origin/claude/final-build-tadk).
const KERNEL = 'AccountOrigin|AdPlan|AdsPlatform|CampaignKind|Category|Goal|Plan(?:Ad|AdGroup|Campaign|LeadForm|Media|Place|Targeting|Context|Problem)|Capability|WorstCase|AdBrief';
const withoutComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      if (id === 'kpis') { console.log(text.slice(text.indexOf('## KPIs of this track'), text.indexOf('## What changes for people'))); continue; }
      const at = text.indexOf(`\n**${id} `) + 1;
      if (at < 1) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const end = text.slice(at + 4).search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  free() {
    const mine = [...new Set([...changedFiles(), ...walk(PLANNER), ...walk(TESTS)])].filter((f) => !/^(autobuild|docs)\//.test(f) && isFile(f));
    for (const f of mine) {
      const code = withoutComments(read(f));
      if (/\.(ts|tsx|mjs|cjs)$/.test(f)) {
        // That test proves itself with planted import lines; what it imports itself stands at the start of a line.
        const planted = f === `${TESTS}/imports.test.ts`;
        const imports = planted ? code.split('\n').filter((l) => /^(import|export|\} from) ?/.test(l)).join('\n') : code;
        need(!/['"]@erp\/ads[a-z-]*(\/[a-z-]+)?['"]/.test(imports), `${f} uses a package @erp/ads*: a free step may not`);
        if (/\/advertising\/planner\//.test(f)) {
          for (const m of imports.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
            const to = join(dirname(f), m[1]);
            need(!/\/advertising\//.test(to) || /\/advertising\/planner\//.test(to), `${f} imports ${m[1]}: another folder of advertising/ is not in main`);
          }
          need(!new RegExp(`\\b(?:type|interface)\\s+(?:${KERNEL})\\b`).test(code), `${f} defines a type that belongs to @erp/ads or to a later step`);
        }
        need(!/\bfeature\s*:\s*['"\`]advertising\./.test(code), `${f} names a feature key advertising.*`);
        if (f.startsWith(`${PLANNER}/`)) {
          need(!/budget/i.test(code), `${f} names a budget: no free step reads or splits one`);
          need(!/Date\.now|new Date\(\s*\)/.test(code), `${f} reads the clock: the time is an argument`);
        }
      }
      if (f.startsWith(`${TESTS}/cases/`) && f.endsWith('.json')) need(!/"budget/i.test(code), `${f} holds a budget: those cases wait`);
    }
    need(!mine.includes('packages/config/src/features.ts'), 'packages/config/src/features.ts: a free step adds no feature key');
  },

  needs(...what) {
    const files = {
      tadk: ['packages/ads/src/index.ts', 'packages/ads/src/budget.ts'],
      tads: ['packages/server/src/advertising/index.ts', 'packages/server/src/advertising/plans/launch.ts', 'packages/server/src/advertising/core/clock.ts'],
      tadw: ['packages/ads-text/src/index.ts', 'packages/server/src/ai/ads-text/index.ts'],
    };
    need(what.length > 0 && what.every((t) => t === 'budget' || Object.hasOwn(files, t)), 'needs tadk|tads|tadw|budget');
    for (const t of what) {
      if (t === 'budget') {
        const list = read('autobuild/steps/TADA-budget.md');
        need(/^Source: \S/m.test(list) && ['Q41.1409', 'Q41.1410', 'Q41.1424'].every((id) => list.includes(id)),
          'autobuild/steps/TADA-budget.md is missing or lacks "Source:", Q41.1409, Q41.1410 or Q41.1424');
        const port = 'packages/server/src/advertising/share-port.ts';
        const main = spawnSync('git', ['cat-file', '-e', `origin/main:${port}`]).status === 0 && existsSync(port);
        const months = spawnSync('git', ['grep', '-qE', 'export (async )?(function|const) shareMonths', 'origin/main', '--', 'packages/server/src/advertising']).status === 0;
        need(main && months, `${port} or shareMonths is not in origin/main and here: the planner cannot know lead finding's share, so no step that reads the budget may start`);
        continue;
      }
      for (const f of files[t] ?? []) {
        need(spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status === 0, `${f} is not in origin/main: ${t.toUpperCase()} is not merged, so this step may not start`);
        need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
      }
    }
  },

  scope() {
    for (const f of changedFiles()) need(ALLOWED.some((re) => re.test(f)), `${f} is not a file of this track`);
  },

  tests(...paths) {
    need(paths.length > 0, 'tests <path>...');
    const out = `.tmp/tada-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const j = existsSync(out) ? json(out) : null;
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    const ran = (j?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    for (const p of paths) need(existsSync(p) && ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test file ran' : 'does not exist'}`);
    for (const x of ran) {
      if (!paths.includes(x.file) && !/advertising\/planner|ads-plan|ads-briefs|ads-planner/.test(x.file)) continue;
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  report(step, ...starts) {
    const raw = read(`autobuild/reports/${step}.md`).split('\n');
    const t = raw.map((l) => l.replace(/^[\s>*_`#-]+/, ''));
    const labels = [...starts, 'STATUS:', 'Verify:', 'Size:', 'Rule 14:', 'Deviations:', 'Provides:', 'Skipped:', 'Changed after'];
    for (const s of starts) {
      const at = t.findIndex((l) => l.startsWith(s));
      // The answer stands behind the label or on the first line below it that is no heading; another label is no answer.
      const next = t.findIndex((l, i) => i > at && l.trim() !== '' && !/^\s*#/.test(raw[i]));
      const below = next < 0 || t.slice(at + 1, next + 1).some((x) => labels.some((l) => x.startsWith(l))) ? '' : t[next];
      const answer = at < 0 ? '' : `${t[at].slice(s.length)} ${below}`;
      need(at >= 0 && answer.replace(/[*_`\s]/g, '') !== '', `autobuild/reports/${step}.md has no line "${s} ..." with an answer (write "none")`);
    }
  },

  save(step) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id>');
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    for (const f of [out, vitest]) rmSync(f, { force: true });
    for (const d of ['.tmp', 'autobuild/reports']) mkdirSync(d, { recursive: true });
    const before = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tada-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    const same = hashOf(before) === hashOf(codeFiles());
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tada-verify-${step}.log)`);
    need(same, 'code changed while it ran: run it again');
    const record = { step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(before), code: before };
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (!bad.length) console.log(`Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the builder runs "${SELF} save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const line = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s/m.exec(read(`autobuild/reports/${step}.md`));
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = codeFiles();
    if (hashOf(now) === x.hash) return;
    const changed = [...new Set([...Object.keys(now), ...Object.keys(x.code)])].filter((k) => now[k] !== x.code[k]).sort();
    const current = stateNow();
    if (current?.id !== step || current?.phase !== 'review') {
      bad.push(`the code changed after the full run (${changed.join(', ')}): run save again`);
      return;
    }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^[\s>*_`-]*Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run (the next step's full run covers it): ${changed.join(', ')}`);
  },

  covered(step, ...paths) {
    need(paths.length > 0, 'covered <step> <path>...');
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (x?.step === step && x.exit === 0 && x.failedTests === 0 && x.files > 1000 && hashOf(x.code) === x.hash && hashOf(codeFiles()) === x.hash) {
      console.log(`covered by the full run of ${step} (${x.files} test files) on exactly this code: ${paths.join(' ')}`);
      return;
    }
    console.log('no full run on exactly this code: the tests run now');
    commands.tests(...paths);
  },

  only(...prefixes) {
    need(prefixes.length > 0, 'only <prefix>...');
    for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) {
      const f = l.slice(3).replace(/^"|"$/g, '');
      if (/^autobuild\/(reports|failed)\/|^autobuild\/(state\.json|FINDINGS\.md)$|^docs\/DECISIONS\.md$/.test(f)) continue;
      need(prefixes.some((p) => f.startsWith(p)), `${f} was changed; this step changes only ${prefixes.join(', ')}`);
    }
  },

  gate(step) {
    const s = json('autobuild/plan.json')?.steps?.find((x) => x.id === step);
    if (!s) { bad.push(`no step ${step}`); return; }
    for (const c of s.checks) console.log(typeof c === 'string' ? c : c.cmd);
  },

  names() {
    const used = new Map();
    for (const f of readdirSync('autobuild/steps').filter((x) => /^TADAS.*\.md$/.test(x)).sort()) {
      const t = read(`autobuild/steps/${f}`);
      if (!/^- Mark: after/m.test(t)) continue;
      const own = t.split('## Owns')[1]?.split('\n## ')[0] ?? '';
      const words = [...t.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).concat([...t.matchAll(/(?<![\w/])(?:packages|tools|docs)\/[\w./{},*-]+[\w}]/g)].map((m) => m[0]));
      for (const w of words) {
        const path = /^(packages|tools|docs)\/[^\s*]+$/.test(w);
        const id = path ? w : /^([A-Za-z_][A-Za-z0-9_]{3,})(\(.*)?$/.exec(w)?.[1];
        // Names only: camelCase, snake_case, CONSTANTS and types; plain words are prose.
        if (path && /advertising\/(planner|pace|refresh-port|category-rules)/.test(id)) continue;
        if (!id || (!path && !/[a-z][A-Z]|_|^[A-Z]{4}/.test(id)) || own.includes(id)) continue;
        for (const one of path ? expand(id) : [id]) used.set(one, new Set([...(used.get(one) ?? []), f.slice(0, -3)]));
      }
    }
    const out = [];
    for (const [w, where] of [...used].sort(([a], [b]) => (a < b ? -1 : 1))) {
      let at = '';
      if (w.includes('/')) at = existsSync(w) ? w : '';
      else {
        const r = spawnSync('git', ['grep', '-nw', '-m1', '-e', w, '--', 'packages/*/src/**', 'packages/db/migrations/**', 'packages/server/test/**', 'tools/**'], { encoding: 'utf8', maxBuffer: 1 << 26 });
        const hits = lines(r.stdout);
        at = (hits.find((h) => /export|create (table|function)/.test(h)) ?? hits[0] ?? '').slice(0, 150);
      }
      // A name no other track's spec and no design names is most likely one a step of ours makes.
      const theirs = w.includes('/') || spawnSync('git', ['grep', '-qw', '-e', w, '--', ...['TADK', 'TADS', 'TADW', 'TADH', 'TADM'].map((t) => `autobuild/specs/${t}/**`), 'docs/design/part-41.md']).status === 0;
      out.push(`${at ? 'found  ' : theirs ? 'MISSING' : 'ours?  '} ${w}  [${[...where].join(' ')}]${at && at !== w ? `  ${at}` : ''}`);
    }
    const rank = (l) => ['MISSING', 'found', 'ours?'].findIndex((k) => l.startsWith(k));
    console.log(out.sort((a, b) => rank(a) - rank(b)).join('\n'));
    console.log(`${out.length} names, ${out.filter((l) => rank(l) === 0).length} missing, ${out.filter((l) => rank(l) === 2).length} probably made by a waiting step`);
  },

  proof(name, step) {
    const tool = 'node tools/kpi/ads-planner.mjs --only';
    const runs = Object.fromEntries(['KAD7', 'KAD8', 'KAD8a', 'KAD7a', 'KAD7b', 'KAD7c', 'KAD7d'].map((k) => [k, `${tool} ${k} --gate`]));
    runs['KAD8-planted'] = `${tool} KAD8 --plant all --gate`;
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
    writeFileSync(file, `${JSON.stringify({ name, step: step ?? stateNow()?.id ?? null, at: new Date(at).toISOString(), exit: 0, seconds, hash }, null, 1)}\n`);
  },

  readings() {
    const kpi = json('autobuild/kpi.json') ?? {};
    const report = lines(read('docs/BUILD_REPORT.md').split('## Final build, track TADA')[1]?.split('\n## ')[0] ?? '');
    for (const { id } of json('autobuild/plan.json')?.kpis ?? []) {
      const entry = kpi[id];
      if (entry?.pass !== true || entry.value === null || entry.value === undefined) { bad.push(`${id}: autobuild/kpi.json has no reading that passed`); continue; }
      const value = JSON.stringify(entry.value);
      const cells = report.find((l) => l.startsWith(`| ${id} |`))?.split('|').map((c) => c.trim()) ?? [];
      const reading = cells[3] ?? '';
      need(reading.startsWith(value) && !/^[\w.]/.test(reading.slice(value.length)) && cells[4] === 'pass',
        `docs/BUILD_REPORT.md, our section: want the row "| ${id} | <target> | ${value}; <words> | pass |"`);
    }
  },

  docs() {
    const want = {
      'docs/ARCHITECTURE.md': ['## Advertising: the planner (track TADA)'],
      'docs/HOWTO.md': ["## Change the planner's instruction", '## Swap the way knowledge is read'],
      'docs/RUNBOOK.md': ['Switch the planner off'],
      'docs/BUILD_REPORT.md': ['## Final build, track TADA'],
      'docs/HUMAN_TODO.md': ['41-TADA-1', '41-TADA-2'],
      'autobuild/UI_DEFERRED.md': ['TADAS13'],
    };
    for (const [f, texts] of Object.entries(want)) for (const t of texts) need(read(f).includes(t), `${f} lacks "${t}"`);
    need(/Deploy:.*4140/.test(read('docs/BUILD_REPORT.md').replace(/\n/g, ' ')), 'docs/BUILD_REPORT.md lacks the "Deploy:" line');
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: ${SELF} ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tada-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (!['req', 'gate', 'names'].includes(name)) console.log(`tada-checks ${name}: ok`);
